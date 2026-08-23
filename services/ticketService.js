const crypto = require('crypto');
const jwt = require('jsonwebtoken');

// The single place tickets get created, regardless of which payment method triggered it.
// Must be called from inside a transaction that already confirmed payment.
async function generateTicketsForOrder(tx, order) {
  const existing = await tx.ticket.findMany({
    where: { attendee: { orderId: order.id } },
  });
  if (existing.length > 0) {
    return existing; // already generated — never duplicate
  }

  const attendees = await tx.attendee.findMany({ where: { orderId: order.id } });
  const tickets = [];

  for (const attendee of attendees) {
    const ticketCode = `TKT-${order.id}-${attendee.id}-${crypto.randomBytes(3).toString('hex')}`;
    const qrPayload = jwt.sign(
      { ticketCode, attendeeId: attendee.id, eventId: order.eventId },
      process.env.JWT_SECRET,
      { expiresIn: '90d' }
    );

    const ticket = await tx.ticket.create({
      data: { attendeeId: attendee.id, ticketCode, qrPayload, status: 'VALID' },
    });
    tickets.push(ticket);
  }

  return tickets;
}

module.exports = { generateTicketsForOrder };

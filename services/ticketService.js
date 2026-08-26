const jwt = require('jsonwebtoken');
const crypto = require('crypto');

async function generateTicketsForOrder(tx, order) {
  const attendees = await tx.attendee.findMany({
    where: { orderId: order.id },
  });

  if (!attendees || attendees.length === 0) {
    return [];
  }

  const attendeeIds = attendees.map((attendee) => attendee.id);
  const existingTickets = await tx.ticket.findMany({
    where: { attendeeId: { in: attendeeIds } },
  });

  if (existingTickets.length === attendees.length) {
    return existingTickets;
  }

  const existingAttendeeIds = new Set(existingTickets.map((ticket) => ticket.attendeeId));
  const missingAttendees = attendees.filter((attendee) => !existingAttendeeIds.has(attendee.id));
  const newTickets = [];

  for (const attendee of missingAttendees) {
    const ticketCode = `TKT-${order.id}-${attendee.id}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    let qrPayload;

    try {
      if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET missing');
      qrPayload = jwt.sign(
        { ticketCode, attendeeId: attendee.id, eventId: order.eventId },
        process.env.JWT_SECRET,
        { expiresIn: '90d' }
      );
    } catch (error) {
      console.warn('[TicketService] Using fallback unsigned QR payload:', error.message);
      qrPayload = JSON.stringify({ ticketCode, attendeeId: attendee.id, eventId: order.eventId });
    }

    const created = await tx.ticket.create({
      data: { attendeeId: attendee.id, ticketCode, qrPayload, status: 'VALID' },
    });
    newTickets.push(created);
  }

  return [...existingTickets, ...newTickets];
}

module.exports = { generateTicketsForOrder };

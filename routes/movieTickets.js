const express = require('express');
const router = express.Router();
const prisma = require('../config/database');
const crypto = require('crypto');
const { initializeTransaction: initMonnify } = require('../services/monnify');
const { initializeTransaction: initPaystack } = require('../services/paystack');


const OPAY_DETAILS = {
  accountName: process.env.OPAY_ACCOUNT_NAME,
  accountNumber: process.env.OPAY_ACCOUNT_NUMBER,
  bankName: process.env.OPAY_BANK_NAME || 'OPay',
};


// POST /api/movie-tickets — create a pending order before payment
router.post('/', async (req, res) => {
  const { eventId, buyerName, buyerEmail, buyerPhone, attendees, paymentMethod } = req.body;
  const method = paymentMethod || 'MONNIFY';

  // 1. Basic input validation
  if (!eventId || !buyerName || !buyerEmail || !Array.isArray(attendees) || attendees.length === 0) {
    return res.status(400).json({ error: 'Missing required fields or empty attendees list' });
  }

  for (const a of attendees) {
    if (!a.fullName || !a.ticketTierId) {
      return res.status(400).json({ error: 'Each attendee needs fullName and ticketTierId' });
    }
  }

  try {
    const order = await prisma.$transaction(async (tx) => {
      // 2. Confirm the event exists and is actually on sale
      const event = await tx.event.findUnique({
        where: { id: eventId },
        include: { ticketTiers: true },
      });

      if (!event) throw new Error('EVENT_NOT_FOUND');
      if (event.status !== 'UPCOMING') throw new Error('EVENT_NOT_ON_SALE');

      // 3. Validate every attendee's tier belongs to this event,
      //    and count how many of each tier are being requested
      const tierCounts = {};
      for (const a of attendees) {
        const tier = event.ticketTiers.find(t => t.id === a.ticketTierId);
        if (!tier) throw new Error(`INVALID_TIER:${a.ticketTierId}`);
        tierCounts[tier.id] = (tierCounts[tier.id] || 0) + 1;
      }

      // 4. Capacity check per tier — count existing attendees on non-dead orders
      for (const tierId of Object.keys(tierCounts)) {
        const tier = event.ticketTiers.find(t => t.id === Number(tierId));
        if (tier.capacity == null) continue; // unlimited

        const alreadySold = await tx.attendee.count({
          where: {
            ticketTierId: tier.id,
            order: { status: { in: ['PENDING', 'PAID'] } }, // PENDING held briefly to prevent overselling during checkout
          },
        });

        if (alreadySold + tierCounts[tierId] > tier.capacity) {
          throw new Error(`TIER_SOLD_OUT:${tier.name}`);
        }
      }

      // 5. Calculate total server-side — never trust a client-sent amount
      const totalRaw = attendees.reduce((sum, a) => {
        const tier = event.ticketTiers.find(t => t.id === a.ticketTierId);
        if (!tier) throw new Error(`INVALID_TIER:${a.ticketTierId}`);
        return sum + Number(tier.price);
      }, 0);

      const totalAmount = parseFloat(Number(totalRaw).toFixed(2));

      if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
        throw new Error('INVALID_TOTAL_AMOUNT');
      }

      // 6. Generate a unique reference for Monnify
      const reference = `SVP-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

      // 7. Create the order + attendees together
      return tx.order.create({
        data: {
          reference,
          eventId,
          buyerName,
          buyerEmail,
          buyerPhone,
          quantity: attendees.length,
          totalAmount,
          paymentMethod: method,
          status: 'PENDING',
          expiresAt: new Date(Date.now() + 30 * 60 * 1000), // 30-minute checkout window
          attendees: {
            create: attendees.map(a => ({
              fullName: a.fullName,
              phone: a.phone || null,
              email: a.email || null,
              ticketTierId: a.ticketTierId,
            })),
          },
        },
        include: { attendees: true },
      });
    });

    const responseBody = { order };
    if (order.paymentMethod === 'OPAY_TRANSFER') responseBody.opayDetails = OPAY_DETAILS;
    res.status(201).json(responseBody);
  } catch (err) {
    if (err.message === 'EVENT_NOT_FOUND') return res.status(404).json({ error: 'Event not found' });
    if (err.message === 'EVENT_NOT_ON_SALE') return res.status(400).json({ error: 'Tickets are not currently on sale for this event' });
    if (err.message.startsWith('INVALID_TIER')) return res.status(400).json({ error: 'One or more selected ticket tiers are invalid for this event' });
    if (err.message.startsWith('TIER_SOLD_OUT')) return res.status(409).json({ error: err.message.split(':')[1] + ' is sold out' });
    if (err.message === 'INVALID_TOTAL_AMOUNT') return res.status(400).json({ error: 'Invalid total amount calculated' });

    console.error('Order creation failed:', err);
    res.status(500).json({ error: 'Something went wrong creating your order' });
  }
});

// GET /api/movie-tickets/:reference/status — frontend polls this after redirect back from Monnify
router.get('/:reference/status', async (req, res) => {
  const order = await prisma.order.findUnique({
    where: { reference: req.params.reference },
    select: { status: true, reference: true },
  });

  if (!order) return res.status(404).json({ error: 'Order not found' });
  res.json(order);
});

// unified pay endpoint — initializes Paystack or Monnify depending on order.paymentMethod
router.post('/:reference/pay', async (req, res) => {
  const order = await prisma.order.findUnique({ where: { reference: req.params.reference } });

  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.status !== 'PENDING') return res.status(400).json({ error: 'Order is not pending payment' });
  if (order.expiresAt && new Date() > order.expiresAt) {
    return res.status(410).json({ error: 'This order has expired, please start a new one' });
  }

  try {
    const amountNum = Number(order.totalAmount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) return res.status(400).json({ error: 'INVALID_ORDER_AMOUNT' });

    if (order.paymentMethod === 'PAYSTACK') {
      const { authorization_url } = await initPaystack({
        amount: amountNum,
        email: order.buyerEmail,
        reference: order.reference,
        callbackUrl: `${process.env.FRONTEND_URL}/movie-tickets/confirm`,
      });
      return res.json({ checkoutUrl: authorization_url });
    }

    const { checkoutUrl } = await initMonnify({
      amount: amountNum,
      customerName: order.buyerName,
      customerEmail: order.buyerEmail,
      paymentReference: order.reference,
    });
    res.json({ checkoutUrl });
  } catch (err) {
    console.error('Payment init failed:', err);
    res.status(502).json({ error: 'Could not start payment, please try again' });
  }
});

// POST /api/movie-tickets/:reference/opay/claim
router.post('/:reference/opay/claim', async (req, res) => {
  const order = await prisma.order.findUnique({ where: { reference: req.params.reference } });

  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.paymentMethod !== 'OPAY_TRANSFER') {
    return res.status(400).json({ error: 'This order is not using OPay transfer' });
  }
  if (order.status !== 'PENDING') {
    return res.status(400).json({ error: 'This order cannot be claimed in its current state' });
  }

  await prisma.payment.upsert({
    where: { orderId: order.id },
    create: {
      orderId: order.id,
      provider: 'opay_transfer',
      transactionRef: order.reference, // no real gateway ref exists for a manual transfer
      amount: order.totalAmount,
      status: 'MANUAL_REVIEW',
    },
    update: { status: 'MANUAL_REVIEW' },
  });

  res.json({ message: 'Thanks — your payment is pending verification. You will receive your ticket once confirmed.' });
});
router.get('/:reference/tickets', async (req, res) => {
  try {
    const { reference } = req.params;

    const order = await prisma.order.findUnique({
      where: { reference },
      include: {
        attendees: {
          include: { ticket: true },
        },
        event: true,
      },
    });

    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    if (order.status !== 'PAID') {
      return res.status(400).json({ error: 'Order has not been marked as PAID yet', status: order.status });
    }

    const tickets = order.attendees
      .map((attendee) => {
        if (!attendee.ticket) return null;
        return {
          id: attendee.ticket.id,
          ticketCode: attendee.ticket.ticketCode,
          qrPayload: attendee.ticket.qrPayload,
          status: attendee.ticket.status,
          createdAt: attendee.ticket.createdAt,
          attendeeName: attendee.fullName || 'Valued Guest',
          attendeeEmail: attendee.email,
          eventTitle: order.event?.title || 'Event Ticket',
        };
      })
      .filter(Boolean);

    return res.json({
      reference: order.reference,
      tickets,
      ticketsCount: tickets.length,
      purchasedQuantity: order.attendees.length,
    });
  } catch (error) {
    console.error('Error fetching tickets for reference:', error);
    return res.status(500).json({ error: 'Failed to retrieve tickets' });
  }
});

module.exports = router;

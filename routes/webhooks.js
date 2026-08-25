const express = require('express');
const router = express.Router();
const prisma = require('../config/database');
const { verifyWebhookSignature } = require('../services/monnify');
const { generateTicketsForOrder } = require('../services/ticketService');
const { verifyWebhookSignature: verifyPaystack } = require('../services/paystack');


// IMPORTANT: this route needs the RAW request body (not JSON-parsed) to compute the signature correctly.
// Mount it with express.raw() before your global express.json() middleware reaches it — see server.js note below.

router.post('/monnify', express.raw({ type: 'application/json' }), async (req, res) => {
  const signature = req.headers['monnify-signature'];
  const rawBody = req.body.toString('utf8');

  if (!signature || !verifyWebhookSignature(rawBody, signature)) {
    console.warn('Rejected webhook: invalid signature');
    return res.status(401).json({ error: 'Invalid signature' });
  }

  const event = JSON.parse(rawBody);
  const { eventType, eventData } = event;

  // Acknowledge fast, then do the real work — Monnify retries if you're slow to respond
  res.status(200).json({ received: true });

  if (eventType !== 'SUCCESSFUL_TRANSACTION') return; // ignore other event types for now

  const paymentReference = eventData.paymentReference; // this is your Order.reference

  try {
    await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { reference: paymentReference },
        include: { attendees: true, payment: true },
      });

      if (!order) {
        console.error('Webhook for unknown order:', paymentReference);
        return;
      }

      // Idempotency check: if this order is already PAID, this is a duplicate/retried webhook — do nothing
      if (order.status === 'PAID') {
        console.log('Duplicate webhook ignored for', paymentReference);
        return;
      }

      // Reject a webhook for an order that already expired its checkout window
      if (order.expiresAt && new Date(eventData.paidOn || Date.now()) > order.expiresAt) {
        console.warn('Webhook arrived after order expiry:', paymentReference);
        await tx.order.update({ where: { id: order.id }, data: { status: 'EXPIRED' } });
        return;
      }

      // Record/update the payment
      await tx.payment.upsert({
        where: { orderId: order.id },
        create: {
          orderId: order.id,
          provider: 'monnify',
          transactionRef: eventData.transactionReference,
          amount: eventData.amountPaid,
          status: 'SUCCESS',
          rawWebhookPayload: event,
          paidAt: new Date(),
        },
        update: {
          status: 'SUCCESS',
          rawWebhookPayload: event,
          paidAt: new Date(),
        },
      });

      // Flip the order to PAID
      await tx.order.update({ where: { id: order.id }, data: { status: 'PAID' } });

      await generateTicketsForOrder(tx, order);
    });

    console.log('Tickets generated for order:', paymentReference);
    // TODO next step: trigger email delivery here
  } catch (err) {
    console.error('Failed to process webhook for', paymentReference, err);
    // Don't re-throw — you already sent 200. Log this somewhere you'll actually check,
    // since a failure here means a buyer paid but got no ticket.
  }
});

router.post('/paystack', express.raw({ type: 'application/json' }), async (req, res) => {
  const signature = req.headers['x-paystack-signature'];
  const rawBody = req.body.toString('utf8');

  if (!signature || !verifyPaystack(rawBody, signature)) {
    console.warn('Rejected Paystack webhook: invalid signature');
    return res.status(401).json({ error: 'Invalid signature' });
  }

  const event = JSON.parse(rawBody);
  res.status(200).json({ received: true });

  if (event.event !== 'charge.success') return;

  const paymentReference = event.data.reference;

  try {
    await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { reference: paymentReference },
        include: { attendees: true, payment: true },
      });
      if (!order) return console.error('Paystack webhook for unknown order:', paymentReference);
      if (order.status === 'PAID') return console.log('Duplicate Paystack webhook ignored for', paymentReference);
      if (order.expiresAt && new Date() > order.expiresAt) {
        await tx.order.update({ where: { id: order.id }, data: { status: 'EXPIRED' } });
        return;
      }

      await tx.payment.upsert({
        where: { orderId: order.id },
        create: {
          orderId: order.id,
          provider: 'paystack',
          transactionRef: String(event.data.id),
          amount: event.data.amount / 100,
          status: 'SUCCESS',
          rawWebhookPayload: event,
          paidAt: new Date(),
        },
        update: { status: 'SUCCESS', rawWebhookPayload: event, paidAt: new Date() },
      });
      await tx.order.update({ where: { id: order.id }, data: { status: 'PAID' } });
      await generateTicketsForOrder(tx, order);
    });
    console.log('Tickets generated (Paystack) for order:', paymentReference);
  } catch (err) {
    console.error('Failed to process Paystack webhook for', paymentReference, err);
  }
});

module.exports = router;

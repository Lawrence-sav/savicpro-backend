const express = require('express');
const router = express.Router();
const prisma = require('../config/database');
const { generateTicketsForOrder } = require('../services/ticketService');
const { authenticateToken } = require('../middleware/auth');

router.use(authenticateToken);

router.get('/manual-review', async (req, res) => {
  const payments = await prisma.payment.findMany({
    where: { status: 'MANUAL_REVIEW' },
    include: { order: { include: { event: true, attendees: true } } },
    orderBy: { createdAt: 'asc' },
  });
  res.json({ payments });
});

router.post('/:reference/confirm', async (req, res) => {
  try {
    const result = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { reference: req.params.reference },
        include: { attendees: true },
      });
      if (!order) throw new Error('NOT_FOUND');
      if (order.status === 'PAID') return { alreadyConfirmed: true };

      await tx.payment.update({
        where: { orderId: order.id },
        data: { status: 'SUCCESS', paidAt: new Date() },
      });
      await tx.order.update({ where: { id: order.id }, data: { status: 'PAID' } });
      const tickets = await generateTicketsForOrder(tx, order);
      return { tickets };
    });

    if (result.alreadyConfirmed) {
      return res.json({ message: 'Already confirmed previously - no changes made.' });
    }
    res.json({ message: 'Payment confirmed, tickets generated', tickets: result.tickets });
  } catch (err) {
    if (err.message === 'NOT_FOUND') return res.status(404).json({ error: 'Order not found' });
    console.error('Manual confirm failed:', err);
    res.status(500).json({ error: 'Could not confirm payment' });
  }
});

router.post('/:reference/reject', async (req, res) => {
  const order = await prisma.order.findUnique({ where: { reference: req.params.reference } });
  if (!order) return res.status(404).json({ error: 'Order not found' });
  await prisma.payment.update({ where: { orderId: order.id }, data: { status: 'FAILED' } });
  await prisma.order.update({ where: { id: order.id }, data: { status: 'FAILED' } });
  res.json({ message: 'Payment rejected' });
});

module.exports = router;

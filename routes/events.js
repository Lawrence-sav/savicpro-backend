const express = require('express');
const router = express.Router();
const prisma = require('../config/database');

// GET /api/events/upcoming-featured — returns the next event that's actually on sale
router.get('/upcoming-featured', async (req, res) => {
  try {
    const event = await prisma.event.findFirst({
      where: { status: 'UPCOMING' },
      orderBy: { eventDate: 'asc' }, // the soonest upcoming event
      include: { ticketTiers: true },
    });

    if (!event) {
      return res.status(404).json({ error: 'No upcoming event found' });
    }

    res.json({ event });
  } catch (err) {
    console.error('Failed to fetch featured event:', err);
    res.status(500).json({ error: 'Could not load event' });
  }
});

// GET /api/events — list all events (admin use, or future "browse all events" page)
router.get('/', async (req, res) => {
  const events = await prisma.event.findMany({
    include: { ticketTiers: true },
    orderBy: { eventDate: 'asc' },
  });
  res.json({ events });
});

// GET /api/events/:id — single event by ID
router.get('/:id', async (req, res) => {
  const event = await prisma.event.findUnique({
    where: { id: Number(req.params.id) },
    include: { ticketTiers: true },
  });
  if (!event) return res.status(404).json({ error: 'Event not found' });
  res.json({ event });
});

module.exports = router;

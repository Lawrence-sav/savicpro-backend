// backend/scripts/seedEvent.js
const prisma = require('../config/database');

async function main() {
  const event = await prisma.event.create({
    data: {
      title: 'Your Movie Night Title',
      venue: 'Your Venue',
      eventDate: new Date('2026-09-15T19:00:00Z'), // adjust
      status: 'UPCOMING',
      ticketTiers: {
        create: [
          { name: 'Regular', price: 1000, capacity: 100 },
          { name: "Couple's Ticket", price: 5000, capacity: 50 },
          { name: 'VIP', price: 2000, capacity: 30 },
        ],
      },
    },
  });
  console.log('Created event:', event);
}

main().finally(() => prisma.$disconnect());

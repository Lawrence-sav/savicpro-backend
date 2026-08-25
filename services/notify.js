// services/notify.js
async function notifyAdmin(message) {
  if (!process.env.NOTIFY_WEBHOOK_URL) return;
  try {
    await fetch(process.env.NOTIFY_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: message }),
    });
  } catch (err) {
    console.error('Notify failed:', err);
  }
}
module.exports = { notifyAdmin };
// services/activityLog.js
async function logActivity(client, { action, reference, detail }) {
  try {
    await client.activityLog.create({ data: { action, reference, detail } });
  } catch (err) {
    console.error('Failed to write activity log:', err);
  }
}
module.exports = { logActivity };
// services/paystack.js
const crypto = require('crypto');

const PAYSTACK_SECRET = process.env.PAYSTACK_SECRET_KEY;
const PAYSTACK_BASE = 'https://api.paystack.co';

async function initializeTransaction({ amount, email, reference, callbackUrl }) {
  const res = await fetch(`${PAYSTACK_BASE}/transaction/initialize`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${PAYSTACK_SECRET}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: Math.round(amount * 100), // Paystack wants kobo
      email,
      reference,
      callback_url: callbackUrl,
    }),
  });
  const data = await res.json();
  if (!data.status) throw new Error('Paystack init failed: ' + data.message);
  return data.data; // { authorization_url, access_code, reference }
}

function verifyWebhookSignature(rawBody, signatureHeader) {
  const hash = crypto.createHmac('sha512', PAYSTACK_SECRET).update(rawBody).digest('hex');
  return hash === signatureHeader;
}

module.exports = { initializeTransaction, verifyWebhookSignature };
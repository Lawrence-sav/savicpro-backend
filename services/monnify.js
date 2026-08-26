const crypto = require('crypto');

const MONNIFY_BASE = process.env.MONNIFY_BASE_URL; // sandbox: https://sandbox.monnify.com, live: from your Monnify dashboard
const API_KEY = process.env.MONNIFY_API_KEY;
const SECRET_KEY = process.env.MONNIFY_SECRET_KEY || process.env.MONNIFY_API_SECRET;
const CONTRACT_CODE = process.env.MONNIFY_CONTRACT_CODE;

let cachedToken = null;
let tokenExpiresAt = 0;

async function getAccessToken() {
  // Reuse the token until it's close to expiring, instead of fetching one per request
  if (cachedToken && Date.now() < tokenExpiresAt) {
    return cachedToken;
  }

  const basicAuth = Buffer.from(`${API_KEY}:${SECRET_KEY}`).toString('base64');
  const res = await fetch(`${MONNIFY_BASE}/api/v1/auth/login`, {
    method: 'POST',
    headers: { Authorization: `Basic ${basicAuth}`, 'Content-Type': 'application/json' },
  });
  const data = await res.json();

  if (!data.requestSuccessful) throw new Error('Monnify auth failed: ' + data.responseMessage);

  cachedToken = data.responseBody.accessToken;
  tokenExpiresAt = Date.now() + 55 * 60 * 1000; // refresh 5 min early, don't cut it exactly at 1hr
  return cachedToken;
}

async function initializeTransaction({ amount, customerName, customerEmail, paymentReference }) {
  const token = await getAccessToken();

  const numAmount = Number(amount);
  if (!Number.isFinite(numAmount) || numAmount <= 0) {
    throw new Error('Invalid amount passed to Monnify initializeTransaction');
  }

  const res = await fetch(`${MONNIFY_BASE}/api/v1/merchant/transactions/init-transaction`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: numAmount,
      customerName,
      customerEmail,
      paymentReference, // this MUST be your Order.reference — the link between Monnify and your DB
      paymentDescription: 'SavicPro Movie Ticket',
      currencyCode: 'NGN',
      contractCode: CONTRACT_CODE,
      redirectUrl: `${process.env.FRONTEND_URL}/movie-tickets/confirm`,
      paymentMethods: ['CARD', 'ACCOUNT_TRANSFER'],
    }),
  });

  const data = await res.json();
  if (!data.requestSuccessful) throw new Error('Monnify init failed: ' + data.responseMessage);

  return data.responseBody; // contains checkoutUrl, transactionReference
}

function verifyWebhookSignature(rawBody, signatureHeader) {
  const computedHash = crypto
    .createHash('sha512')
    .update(SECRET_KEY + rawBody)
    .digest('hex');

  return computedHash === signatureHeader;
}

async function queryTransactionStatus(paymentReference) {
  const token = await getAccessToken();
  const res = await fetch(
    `${MONNIFY_BASE}/api/v1/merchant/transactions/query?paymentReference=${paymentReference}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  return res.json();
}

module.exports = { initializeTransaction, verifyWebhookSignature, queryTransactionStatus };

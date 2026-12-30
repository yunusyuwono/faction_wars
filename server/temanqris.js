const crypto = require('crypto');
const { getAppSetting, setAppSetting } = require('./db');

const TEMANQRIS_BASE_URL = 'https://temanqris.com';
const SETTING_API_KEY = 'temanqris_api_key';
const SETTING_WEBHOOK_SECRET = 'temanqris_webhook_secret';

function verifyTemanQrisSignature(rawBody, signatureHeader, secret) {
  if (!rawBody || !signatureHeader || !secret) return false;
  const sig = String(signatureHeader).trim();
  const expectedHex = crypto.createHmac('sha256', String(secret)).update(rawBody).digest('hex');
  const expected = `sha256=${expectedHex}`;
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function getTemanQrisConfig() {
  const apiKey = (await getAppSetting(SETTING_API_KEY)) || process.env.TEMANQRIS_API_KEY || '';
  const webhookSecret = (await getAppSetting(SETTING_WEBHOOK_SECRET)) || process.env.TEMANQRIS_WEBHOOK_SECRET || '';
  return { apiKey, webhookSecret };
}

async function saveTemanQrisConfig({ apiKey, webhookSecret }) {
  if (apiKey) await setAppSetting(SETTING_API_KEY, apiKey.trim());
  if (webhookSecret) await setAppSetting(SETTING_WEBHOOK_SECRET, webhookSecret.trim());
}

async function createGatewayPayment({ orderId, amount, title, description, webhookUrl, idempotencyKey, metadata = {} }) {
  const { apiKey } = await getTemanQrisConfig();
  if (!apiKey) {
    throw new Error('TemanQRIS API key belum dikonfigurasi di database (app_settings).');
  }
  const body = {
    order_id: String(orderId),
    amount: Math.round(Number(amount)),
    metadata,
  };
  if (title) body.title = String(title).slice(0, 120);
  if (description) body.description = String(description).slice(0, 240);
  if (webhookUrl) body.webhook_url = String(webhookUrl);
  const resp = await fetch(`${TEMANQRIS_BASE_URL}/api/payment-gateway/payments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': apiKey,
      'Idempotency-Key': idempotencyKey || `${orderId}_${Date.now()}`,
    },
    body: JSON.stringify(body),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data.error || data.message || `TemanQRIS HTTP ${resp.status}`);
  }
  return data;
}

async function checkGatewayOrder(orderId) {
  const { apiKey } = await getTemanQrisConfig();
  if (!apiKey || !orderId) return null;
  const resp = await fetch(`${TEMANQRIS_BASE_URL}/api/qris/orders/${encodeURIComponent(String(orderId))}`, {
    method: 'GET',
    headers: { 'X-API-Key': apiKey },
  });
  if (!resp.ok) return null;
  const data = await resp.json().catch(() => null);
  return data?.order || null;
}

module.exports = {
  TEMANQRIS_BASE_URL,
  SETTING_API_KEY,
  SETTING_WEBHOOK_SECRET,
  verifyTemanQrisSignature,
  getTemanQrisConfig,
  saveTemanQrisConfig,
  createGatewayPayment,
  checkGatewayOrder,
};

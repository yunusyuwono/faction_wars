const fs = require('fs');
const path = require('path');

// Load local .env if present (never overwrites existing process.env)
const envPath = path.join(__dirname, '..', '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
}

const { initDb, getDbMode, closeDb } = require('../server/db');
const { saveTemanQrisConfig } = require('../server/temanqris');

async function run() {
  await initDb();
  const apiKey = (process.env.TEMANQRIS_API_KEY || '').trim();
  const webhookSecret = (process.env.TEMANQRIS_WEBHOOK_SECRET || '').trim();
  if (!apiKey && !webhookSecret) {
    console.log(`[MIGRATE] Schema app_settings siap (mode: ${getDbMode()}). Set TEMANQRIS_API_KEY & TEMANQRIS_WEBHOOK_SECRET di env untuk mengisi nilainya.`);
  } else {
    await saveTemanQrisConfig({ apiKey, webhookSecret });
    console.log(`[MIGRATE] TemanQRIS settings disimpan ke DB (mode: ${getDbMode()}). apiKey=${apiKey ? 'OK' : '-'}, webhookSecret=${webhookSecret ? 'OK' : '-'}`);
  }
  await closeDb();
}

run().catch((err) => {
  console.error('[MIGRATE] Gagal:', err.message);
  process.exit(1);
});

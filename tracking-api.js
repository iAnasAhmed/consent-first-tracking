// Tracking API: builds Meta Conversions API + GA4 Measurement Protocol events on the server.
// Used by the portfolio server (../server.js) and by ./server.js when run alone.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Read this project's .env into its own object (other projects keep their own settings)
function loadEnv(file) {
  const env = {};
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
      if (m) env[m[1]] = m[2].replace(/\s+#.*$/, '').trim();
    }
  }
  return env;
}
const env = { ...loadEnv(path.join(__dirname, '.env')) };
const LOG = path.join(__dirname, 'logs', 'events.jsonl');

// GA4 / dataLayer names → Meta standard event names
const META_NAMES = { page_view: 'PageView', view_item: 'ViewContent', add_to_cart: 'AddToCart', begin_checkout: 'InitiateCheckout', purchase: 'Purchase' };

const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');
const norm = (v) => (v || '').toString().trim().toLowerCase();
// Egypt numbers: 01xxxxxxxxx → 201xxxxxxxxx (Meta wants country code, digits only)
const normPhone = (v) => { let d = (v || '').replace(/\D/g, ''); if (d.startsWith('0') && d.length === 11) d = '20' + d.slice(1); return d; };

function cookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((c) => { const i = c.indexOf('='); if (i > 0) out[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1).trim()); });
  return out;
}

function buildCapiEvent(body, req) {
  const c = cookies(req);
  const u = body.user || {};
  const user_data = {
    client_ip_address: (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(),
    client_user_agent: req.headers['user-agent'] || '',
  };
  if (u.email) user_data.em = [sha256(norm(u.email))];
  if (u.phone) user_data.ph = [sha256(normPhone(u.phone))];
  if (u.first_name) user_data.fn = [sha256(norm(u.first_name))];
  if (u.city) user_data.ct = [sha256(norm(u.city).replace(/\s/g, ''))];
  if (u.email || u.phone) user_data.country = [sha256('eg')];
  if (u.external_id) user_data.external_id = [sha256(norm(u.external_id))];
  if (c._fbp) user_data.fbp = c._fbp;
  if (c._fbc) user_data.fbc = c._fbc;

  const p = body.params || {};
  const custom_data = {};
  if (p.value != null) custom_data.value = Number(p.value);
  if (p.currency) custom_data.currency = p.currency;
  if (p.transaction_id) custom_data.order_id = p.transaction_id;
  if (Array.isArray(p.items)) {
    custom_data.content_type = 'product';
    custom_data.content_ids = p.items.map((i) => String(i.item_id));
    custom_data.contents = p.items.map((i) => ({ id: String(i.item_id), quantity: i.quantity || 1, item_price: i.price }));
    custom_data.num_items = p.items.reduce((s, i) => s + (i.quantity || 1), 0);
  }
  return {
    event_name: META_NAMES[body.event_name] || body.event_name,
    event_time: Math.floor(Date.now() / 1000),
    event_id: body.event_id, // same ID as the browser pixel → Meta keeps one copy
    event_source_url: body.page_url,
    action_source: 'website',
    user_data,
    custom_data,
  };
}

// Rough match-quality score: which customer keys we could send (mirrors what Meta grades on)
function matchKeys(event) {
  const keys = ['em', 'ph', 'fn', 'ct', 'country', 'external_id', 'fbp', 'fbc', 'client_ip_address', 'client_user_agent'];
  return keys.filter((k) => event.user_data[k]);
}

async function sendToMeta(event) {
  if (!env.META_PIXEL_ID || !env.META_ACCESS_TOKEN) return { mode: 'dry-run' };
  const payload = { data: [event] };
  if (env.META_TEST_EVENT_CODE) payload.test_event_code = env.META_TEST_EVENT_CODE;
  const url = `https://graph.facebook.com/${env.META_API_VERSION || 'v21.0'}/${env.META_PIXEL_ID}/events?access_token=${encodeURIComponent(env.META_ACCESS_TOKEN)}`;
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    return { mode: env.META_TEST_EVENT_CODE ? 'test' : 'live', status: r.status, response: await r.json().catch(() => null) };
  } catch (e) { return { mode: 'error', error: e.message }; }
}

async function sendToGa4(body) {
  if (body.event_name !== 'purchase') return null;
  if (!env.GA4_MEASUREMENT_ID || !env.GA4_API_SECRET) return { mode: 'dry-run' };
  const url = `https://www.google-analytics.com/mp/collect?measurement_id=${env.GA4_MEASUREMENT_ID}&api_secret=${env.GA4_API_SECRET}`;
  try {
    const r = await fetch(url, { method: 'POST', body: JSON.stringify({ client_id: body.ga_client_id || body.event_id, events: [{ name: 'purchase', params: { ...body.params, source: 'server' } }] }) });
    return { mode: 'sent', status: r.status };
  } catch (e) { return { mode: 'error', error: e.message }; }
}

// Public IDs only. The access token never reaches the browser.
function configJs() {
  const cfg = {
    GTM_ID: env.GTM_ID || '', GA4_MEASUREMENT_ID: env.GA4_MEASUREMENT_ID || '', META_PIXEL_ID: env.META_PIXEL_ID || '',
    SERVER_MODE: env.META_PIXEL_ID && env.META_ACCESS_TOKEN ? (env.META_TEST_EVENT_CODE ? 'test' : 'live') : 'dry-run',
  };
  return `window.TRACKING_CONFIG = ${JSON.stringify(cfg)};`;
}

function handleTrack(req, res) {
  let raw = '';
  req.on('data', (d) => { raw += d; if (raw.length > 1e5) req.destroy(); });
  req.on('end', async () => {
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    try {
      const body = JSON.parse(raw);
      if (body.consent !== 'granted') return send(200, { skipped: 'no consent' });
      if (!body.event_id || !body.event_name) return send(400, { error: 'event_name and event_id are required' });
      const event = buildCapiEvent(body, req);
      const [meta, ga4] = await Promise.all([sendToMeta(event), sendToGa4(body)]);
      const record = { at: new Date().toISOString(), event, meta, ga4, match_keys: matchKeys(event) };
      fs.mkdirSync(path.dirname(LOG), { recursive: true });
      fs.appendFileSync(LOG, JSON.stringify(record) + '\n');
      send(200, record);
    } catch (e) { send(400, { error: e.message }); }
  });
}

module.exports = { configJs, handleTrack, buildCapiEvent, normPhone };

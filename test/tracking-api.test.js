// node --test test/  (no accounts needed: with no .env the server runs in dry-run mode and sends nothing)
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const { buildCapiEvent, normPhone, configJs } = require('../tracking-api');
const server = require('../server');

const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');
const fakeReq = { headers: { 'user-agent': 'test-agent', cookie: '_fbp=fb.1.123.456' }, socket: { remoteAddress: '10.0.0.1' } };

test('server event keeps the browser event_id, so Meta deduplicates', () => {
  const ev = buildCapiEvent({ event_name: 'purchase', event_id: 'abc-123', params: { value: 450, currency: 'EGP', transaction_id: 'T-1', items: [{ item_id: 'P-101', quantity: 1, price: 450 }] } }, fakeReq);
  assert.equal(ev.event_id, 'abc-123');
  assert.equal(ev.event_name, 'Purchase');
  assert.equal(ev.custom_data.value, 450);
  assert.equal(ev.custom_data.currency, 'EGP');
  assert.equal(ev.custom_data.order_id, 'T-1');
  assert.equal(ev.user_data.fbp, 'fb.1.123.456');
});

test('customer data is normalised and SHA-256 hashed, never sent raw', () => {
  const ev = buildCapiEvent({ event_name: 'purchase', event_id: 'x', user: { email: ' Test@Example.com ', phone: '01012345678' } }, fakeReq);
  assert.deepEqual(ev.user_data.em, [sha('test@example.com')]);
  assert.deepEqual(ev.user_data.ph, [sha('201012345678')]);
  assert.ok(!JSON.stringify(ev).includes('Example.com'));
});

test('Egyptian mobile numbers get the 20 country code', () => {
  assert.equal(normPhone('010 1234 5678'), '201012345678');
  assert.equal(normPhone('+201012345678'), '201012345678');
});

test('browser config exposes public IDs only, never the access token', () => {
  assert.ok(!/ACCESS_TOKEN|API_SECRET/.test(configJs()));
});

function post(port, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({ port, path: '/api/track', method: 'POST', headers: { 'Content-Type': 'application/json' } }, (res) => {
      let raw = ''; res.on('data', (d) => (raw += d)); res.on('end', () => resolve(JSON.parse(raw)));
    });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });
}

test('/api/track: nothing is sent without consent, dry-run without keys', async (t) => {
  await new Promise((r) => server.listen(0, r));
  t.after(() => server.close());
  const { port } = server.address();

  const denied = await post(port, { event_name: 'purchase', event_id: 'e1', consent: 'denied' });
  assert.equal(denied.skipped, 'no consent');

  const granted = await post(port, { event_name: 'purchase', event_id: 'e2', consent: 'granted', params: { value: 100, currency: 'EGP' } });
  assert.equal(granted.event.event_id, 'e2');
  if (!configJs().includes('"dry-run"')) return t.skip('a .env with real keys is present');
  assert.equal(granted.meta.mode, 'dry-run');
});

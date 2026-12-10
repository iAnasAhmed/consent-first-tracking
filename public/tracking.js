// Browser tracking layer: Consent Mode v2, dataLayer (GA4 ecommerce), GTM / gtag, Meta Pixel,
// and a server copy of each Meta event (Conversions API) that shares the browser's event_id.
(function () {
  const cfg = window.TRACKING_CONFIG || {};
  window.dataLayer = window.dataLayer || [];
  function gtag() { dataLayer.push(arguments); }
  window.gtag = gtag;

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  };

  // 1) Consent Mode v2: everything denied until the visitor chooses
  gtag('consent', 'default', { ad_storage: 'denied', analytics_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', wait_for_update: 500 });

  let tagsLoaded = false;
  const loadScript = (src) => { const s = document.createElement('script'); s.async = true; s.src = src; document.head.appendChild(s); };

  // 2) Tags load only after consent
  function loadTags() {
    if (tagsLoaded) return;
    tagsLoaded = true;
    if (cfg.GTM_ID) {
      dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
      loadScript('https://www.googletagmanager.com/gtm.js?id=' + cfg.GTM_ID);
    } else if (cfg.GA4_MEASUREMENT_ID) {
      loadScript('https://www.googletagmanager.com/gtag/js?id=' + cfg.GA4_MEASUREMENT_ID);
      gtag('js', new Date());
      gtag('config', cfg.GA4_MEASUREMENT_ID);
    }
    if (cfg.META_PIXEL_ID) {
      !function (f, b, e, v, n, t, s) { if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); }; if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = []; t = b.createElement(e); t.async = !0; t.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s); }(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
      fbq('init', cfg.META_PIXEL_ID);
    }
  }

  const listeners = [];
  const emit = (rec) => listeners.forEach((fn) => fn(rec));

  function setConsent(value) {
    store.set('consent', value);
    const g = value === 'granted' ? 'granted' : 'denied';
    gtag('consent', 'update', { ad_storage: g, analytics_storage: g, ad_user_data: g, ad_personalization: g });
    dataLayer.push({ event: 'consent_update', consent: value });
    if (value === 'granted') loadTags();
    emit({ type: 'consent', value, time: Date.now() });
  }

  // GA4 event name → Meta standard event (events without a match stay GA-only)
  const META = { page_view: 'PageView', view_item: 'ViewContent', add_to_cart: 'AddToCart', begin_checkout: 'InitiateCheckout', add_payment_info: 'AddPaymentInfo', purchase: 'Purchase' };

  // 3) One call fires dataLayer (→ GTM/GA4), Meta Pixel and the server, with the SAME event_id
  function track(name, params, user) {
    const consent = store.get('consent') || 'unset';
    const event_id = crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(16).slice(2);
    const layer = { event: name, event_id, ecommerce: params || {} };
    dataLayer.push({ ecommerce: null }); // clear the previous ecommerce object (GA4 recommendation)
    dataLayer.push(layer);
    const rec = { type: 'event', name, meta: META[name] || null, event_id, time: Date.now(), consent, dataLayer: layer, browser: [], server: null };

    if (consent !== 'granted') { rec.blocked = true; emit(rec); return rec; }
    if (!cfg.GTM_ID && cfg.GA4_MEASUREMENT_ID) { gtag('event', name, { ...(params || {}), event_id }); rec.browser.push('ga4'); }
    if (cfg.GTM_ID) rec.browser.push('gtm');
    if (META[name] && window.fbq) { fbq('track', META[name], toMeta(params), { eventID: event_id }); rec.browser.push('pixel'); }
    emit(rec);

    if (META[name]) {
      rec.server = { state: 'pending' };
      fetch('/api/track', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
        body: JSON.stringify({ event_name: name, event_id, params, user, consent, page_url: location.href }),
      }).then((r) => r.json()).then((r) => { rec.server = { state: 'done', ...r }; emit(rec); })
        .catch(() => { rec.server = { state: 'error' }; emit(rec); });
    }
    return rec;
  }

  function toMeta(p) {
    if (!p) return {};
    const out = { currency: p.currency, value: p.value };
    if (p.items) { out.content_type = 'product'; out.content_ids = p.items.map((i) => String(i.item_id)); out.contents = p.items.map((i) => ({ id: String(i.item_id), quantity: i.quantity })); }
    return out;
  }

  window.Tracking = { track, setConsent, consent: () => store.get('consent'), onEvent: (fn) => listeners.push(fn), config: cfg };
  if (store.get('consent') === 'granted') loadTags();
})();

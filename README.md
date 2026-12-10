# Consent-first tracking (demo store)

Case study: https://anasahmed-portfolio.pages.dev/projects/consent-tracking/

A small store (Nour Home, wall prints) that tracks the full purchase journey in the browser and on the server.

## What it shows
- **Consent first:** Google Consent Mode v2 starts denied. Nothing fires until the visitor accepts.
- **GA4 ecommerce dataLayer:** view_item_list, select_item, view_item, add_to_cart, remove_from_cart, view_cart, begin_checkout, add_payment_info, purchase, page_view.
- **Meta Pixel + Conversions API** with the same `event_id`, so Meta keeps one copy.
- **Hashed customer data** (SHA-256: email, phone with +20, first name, city, country, external ID) sent server-side.
- **GA4 Measurement Protocol** server copy of purchase.
- **Tracking inspector** panel: every event, where it went, the dataLayer push and the hashed server payload.

## Run
From the portfolio root: `node server.js`, then open http://localhost:3000/store/
The store page is `web/src/app/store/page.tsx`; it loads `public/tracking.js`, the tracking layer itself.

## Connect real (test) accounts
Copy `.env.example` to `.env` and fill in the IDs. Set `META_TEST_EVENT_CODE` so events land in Events Manager > Test events, not in real reports.
Without IDs it runs in dry-run mode: payloads are built and shown, nothing is sent.

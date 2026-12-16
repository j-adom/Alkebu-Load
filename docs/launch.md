# Launch and Operations Board

**Updated:** December 16, 2026  
**Storefront:** https://alkebulanimages.com  
**Payload/Admin:** https://payload.alkebulanimages.com  
**Health:** https://payload.alkebulanimages.com/api/health

Online ordering is live. The current work is production confidence: catalog quality, staff workflow verification, webhook confidence, and speed/security polish.

## December 8, 2026 — Status check

Merged and deployed since the November round (PRs #17–#28):

- [x] **Davidson County tax is 9.75%, matched by ZIP** (#27, Dec 7) — was 9.5% for "Nashville"
  and 9.25% for Antioch, Madison, Hermitage and other Metro city lines. ZIP list checked
  against the Census 2020 ZCTA-to-county file. **Not yet confirmed on a live checkout:** a
  $100.00 taxable order to a Nashville address should preview $9.75 tax.
- [x] **Stripe `payment_intent` events only move orders forward** (#17, Dec 7) — a resent or
  late event no longer drags a shipped order back to Needs Attention or cancels a paid one.
- [x] **Wellness and home-goods tag pages no longer 500** (#28, Dec 7) — verified live: unknown
  tags 404, `/shop/books/tags` redirects to `/shop/books`. No live wellness/oils product has a
  tag yet, so the tag match itself is untested with real data.
- [x] **Cart locked while a Stripe payment page is open** (#26), **order hook deadlock** (#25),
  **catalog writes restricted to back-office users** (#24), **shop collection/category/tag
  pages** (#23), **Ingram enrichment** (#18, #22), **terms clause** (#19).

Dependency cleanup (Dec 9), after trial-merging each Dependabot PR onto main:

- [x] #12 `tsx` 4.23 — merged.
- [x] #14 `@sanity/image-url` — closed; the package was not imported anywhere and is removed (#30).
- [x] #15 `zod` 4 — closed; it breaks the build (`src/plugins/mcp/index.ts` type error). Revisit
  when the Payload MCP plugin supports zod 4.
- [x] `pnpm check:scripts` exits 0 again (#30). It had 7 type errors; two scripts
  (`import-square-to-payload.ts`, `test-checkout-flow.ts`) were writing data the schema
  rejects and were corrected, but neither has been run since.

Dependency updates (Dec 16), each trial-merged onto main first (install, type checks, lint,
876 tests, production build) and merged one at a time:

- [x] #33 `rate-limiter-flexible` 11.7 — limits and rejects identically under old and new versions.
- [x] #34 `square` 46.1 (replaces #13) — stock sync retested live afterwards: Square 11 → 12 at
  20:30:28 UTC, storefront 12 at 20:31:00; back to 11 at 20:31:59, storefront 11 at 20:33:00.
  The catalog-edit path was not re-run on the new SDK.
- [x] #32 Payload 3.96.0 / Next 16.5.1 — generated types identical before and after, so no
  database patch was applied. For 21 minutes after the merge, health (`schema: ok`), search,
  admin, a catalog read and the storefront all stayed OK; the owner confirmed the logged-in
  admin and order dashboard load. A checkout has not been run on these versions.

Open:

- #11 `typescript` 6 — app type check passes; adds one error in `scripts/bulk-isbn-import.ts`.
- `src/app/lib/payments/squareAdapter.ts` calls `checkout.createPaymentLink`, which does not
  exist in `square` 43 or 46 (the method is `checkout.paymentLinks.create`). Square hosted
  checkout would fail there; Stripe is unaffected.
- `src/app/utils/squareSync.ts` is imported nowhere and uses six method names the SDK no
  longer has. Safe to delete.

## July 3, 2026 — P0 Revenue & SEO Fixes (deployed and verified against production)

Branch `fix/p0-revenue-seo` merged to main. Business context: current goals are $5-10k/month
online sales, B2B inquiry capture (schools/nonprofits), community-driven repeat purchase,
and long-term data ownership independent of Square.

- [x] **Stripe webhook order loss fixed** — `checkout.session.completed` now throws on
  cart-not-found so Stripe retries delivery (was: silent 200 acknowledgment that
  permanently dropped a paid order with no alert). `src/app/utils/stripeHelpers.ts`.
- [x] **Hourly Stripe reconciliation cron** — new `recover-stripe-orders` job (hourly at :15)
  recreates any order the webhook missed and emails staff a "Missed Orders Recovered"
  alert (recovery deliberately skips customer emails — a human follows up). Skips sessions
  <30 min old; dismissed sessions stay excluded via their stub orders.
- [x] **Quote-request emails wired** — the customer-confirmation, staff-notification, and
  follow-up senders in `quoteRequestSystem.ts` were `console.log` stubs; B2B/quote
  inquiries created rows but notified no one. Now send via `emailService.sendRawEmail`.
- [x] **Sitemap restored (1 URL → ~5,032)** — Payload's REST API ignores comma select
  syntax (`select=slug,updatedAt` returns id-only docs); the missing `updatedAt` threw and
  the route served its 1-URL fallback. Now uses bracket syntax (`select[slug]=true`),
  tolerates missing dates, and the static list drops the 404ing `/returns`, `/terms`,
  `/shipping` in favor of real routes.
- [x] **robots.txt unshadowed** — removed `static/robots.txt`, which overrode the dynamic
  route on Cloudflare; live robots now has the sitemap pointer and cart/checkout/api disallows.
- [x] **JSON-LD structured data renders** — Product/Breadcrumb (and event/business) schema
  was computed server-side but never injected into the HTML. `Meta.svelte` now renders it;
  verified live on book pages (Product with price/availability/ISBN + BreadcrumbList).
- [x] **/login 500 removed** — orphan route (form action, no page component) deleted;
  now 404s. A route-integrity test fails if any route exports actions without a page.
- [x] **Homepage images optimized** — 7 R2 objects overwritten in place at their original
  keys (16.3 MB → 1.34 MB total; hero 3.2 MB → 305 KB) with 1-year Cache-Control headers.
  Originals backed up at `~/Coding/optimized-homepage-images/originals-backup/`. Media
  cache rule active on `media.alkebulanimages.com` (verified MISS → HIT). Note: the Media
  collection has no `imageSizes` — new uploads store raw originals; pre-optimize until
  responsive sizes/edge transforms land (P1).
- [x] **Search Console** — domain property was already verified (~3 months of data:
  2.83K clicks / 164K impressions / avg position 9.8; non-brand traffic is book-title
  queries). Sitemap submitted July 3; "Couldn't fetch" placeholder expected to flip to
  Success within ~48h.

**Monitoring cadence:** Sitemaps status (next day) → Pages indexed count weekly (baseline
11.4K indexed / 20.5K not; was ~14K before a June dip) → Search Appearance → Product
results (2-3 weeks, rich-results payoff) → staff inbox for recovery alerts.

**Resolved July 13, 2026:** `feat/staff-agent-mcp-foundation` is fully merged into `main`.
Email XSS hardening (`a9c6074`, `d68b8f0`), web vitals for Rybbit (`9d366a9`), and the docs
refresh (`f12d364`, `e023280`) are all in production; `escapeHtml` is applied across the
transactional templates and `ctaButton` hrefs are validated as `http(s)`. Nothing outstanding.

## Source of Truth

Use this file for launch readiness, smoke tests, and near-term operational priorities. Historical Phase 1 setup notes have been folded into the development, deployment, cart/checkout, book operations, and staff workflow docs.

## P0 - Launch Blockers

- [x] **Deploy the latest backend hardening**
  - The local patch redacts /api/health, verifies Square catalog webhook signatures, and removes sensitive token-prefix logging.
  - May 29 public check: https://payload.alkebulanimages.com/api/health returns only status, timestamp, and database state.
  - Square webhook behavior still needs the dashboard-level sync verification below.

- [X] **Verify production environment values**
  - May 29 note: public checks confirm the Payload database is connected; private secrets remain operator-verified.
  - PAYLOAD_SECRET is set and non-empty.
  - PAYLOAD_PUBLIC_SERVER_URL=https://payload.alkebulanimages.com.
  - PAYLOAD_PUBLIC_SITE_URL=https://alkebulanimages.com.
  - DATABASE_URI points to production PostgreSQL, not local SQLite.
  - Stripe live keys and webhook secret are configured.
  - SQUARE_ACCESS_TOKEN and SQUARE_WEBHOOK_SIGNATURE_KEY are configured.
  - The Square catalog webhook notification URL exactly matches https://payload.alkebulanimages.com/api/webhooks/square-catalog.
  - SES SMTP credentials are valid.
  - Shippo credentials are present if live carrier rates are expected.

- [X] **Run a controlled production checkout smoke test**
  - Recorded complete. Rerun after payment, shipping, tax, or checkout deploy changes.
  - Add a known in-stock book to cart.
  - Preview shipping and Tennessee tax.
  - Complete Stripe checkout with a real controlled payment path.
  - Confirm success page, cart clearing, order record, payment status, line items, tax, shipping, customer email, and staff notification.
  - Process that order in /admin/order-dashboard, add tracking, mark shipped, and verify shipping email.

- [X] **Verify production catalog data**
  - Recorded complete. Recheck after bulk imports, enrichment runs, or Square sync changes.
  - Books have covers, authors, descriptions, prices, ISBNs, weights, and stock.
  - Apparel and other product categories have correct variants, images, prices, and stock.
  - Product statuses are published.
  - Out-of-stock and unavailable book behavior matches staff expectations.

- [X] **Verify staff workflow**
  - Recorded complete. Recheck after admin role, order dashboard, or fulfillment-email changes.
  - Staff accounts exist with the correct roles.
  - Staff can access https://payload.alkebulanimages.com/admin/order-dashboard.
  - Staff can move paid orders through processing, shipped, and delivered states.
  - Staff cannot access admin-only refund actions unless intended.

- [x] **Verify Square inventory sync** (Dec 9, 2026)
  - Recorded complete. Recheck after Square SDK upgrades (#13), webhook route changes, or job
    runner changes.
  - Test item: one in-stock book, changed through the Square API and restored afterwards.
  - **Stock:** Square count 11 → 12 at 06:56:37 UTC, storefront record 12 by 06:57:00; 12 → 11
    at 07:05:01, storefront 11 by 07:06:00.
  - **Catalog:** item edited at 15:35:15 UTC; `squareSyncState.lastRunAt` moved to 15:36:00.
    The edit (POS abbreviation) is not a field Payload stores, so the book record was
    correctly left untouched. A Square title or price change reaching an existing book was
    **not** exercised.
  - Not read: the Square Developer Dashboard delivery log (the API token lacks the webhook
    scope) and the Coolify container log. The result is inferred from the data changing.
  - `squareSyncState` is hidden from the admin UI; read it logged in at
    `/api/globals/squareSyncState`.
  - Follow-up, not a launch blocker: the Square Catalog Staging queue holds 771 rows, some
    "Ready to Promote", and non-book items (essential oil, cough syrup, flag) are being staged
    as books instead of skipped.

## P1 - Speed, Security, Reliability

- [x] Backend production builds fail on type/lint errors.
  - May 28 local verification: `pnpm run build` exits 0 and runs Next compile, lint, and type checks; warnings remain non-blocking.
  - Local verification: `pnpm run check:scripts`, `pnpm test`, and `pnpm run lint` exit 0 (re-run `pnpm test` for the current pass count rather than trusting a snapshot).
- [x] Frontend production builds now run svelte-check before vite build.
  - May 28 local verification: `npm run build` exits 0 after `svelte-check` reports 0 errors and 9 warnings.
  - May 28 local verification: `npm run lint` exits 0.
- [x] Public health response removes email configuration details.
  - May 29 live check: `/api/health` returns only liveness-safe fields.
- [x] Square catalog webhook has a local patch for HMAC signature verification.
  - May 28 local verification: webhook signature unit tests cover valid, missing, mismatched, and configured URL cases.
- [x] Cart and checkout routes use private/no-store caching.
  - May 29 verification: code sets `Cache-Control: private, no-store`; live `/cart` and `/checkout` headers match.
- [x] Baseline security headers are present.
  - May 29 verification: storefront and Payload send HSTS, `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy`.
- [x] Run Lighthouse/PageSpeed on the homepage.
  - July 3 PageSpeed (pre-image-fix): mobile Performance 70 / Accessibility 96 / Best
    Practices 100 / SEO 92; desktop Performance 80. Mobile LCP was 19.9s, caused entirely
    by unoptimized images (3.2 MB hero, ~16 MB homepage total) — fixed same day via R2
    overwrite + media cache rule. Rerun after a few days to capture the improved score;
    /shop/books, book detail, /cart, /checkout still unmeasured.
- [x] Continue legacy CSS/asset cleanup until global template CSS can be removed safely.
  - May 29 local development: removed the unused Agrikol icon-font load from `alkebu-web/src/app.html`; pruned unreferenced legacy vendor CSS/JS and retired icon fonts from `alkebu-web/static/assets`; added `npm test` guard coverage for the app shell and retired assets.
  - May 29 local verification: `npm test`, `npm run lint`, `npm run check:svelte`, and `npm run build` exit 0. `svelte-check` still reports the existing 9 warnings.
  - The remaining global CSS is intentional for now: current routes still use Font Awesome plus template selectors such as `.page-header`, `.product`, and `.single-sidebar`.
- [ ] Audit all transactional emails: checkout confirmation, staff notification, shipping update, refund notification, daily digest, contact form.
  - Still requires controlled checkout/admin/contact-form coverage plus inbox verification; no local-only code check can confirm delivery.
  - Dec 8: the staff "New Order" notification is confirmed arriving (order of Dec 3, via SES).
    Customer confirmation is verified per the note above; shipping update, refund, daily digest
    and contact form remain unchecked.
- [x] Confirm SPF, DKIM, and DMARC for production sending domains.
  - Dec 8: headers of a production order email show `dkim=pass` for `alkebulanimages.com` (SES
    selector), `spf=pass` via the custom MAIL FROM `bounce.alkebulanimages.com`, and
    `dmarc=pass`. DNS has SPF on `bounce.` and `mail.` (`include:amazonses.com`) and on the
    root (Google Workspace only, which is correct given the custom MAIL FROM).
  - Follow-ups: DMARC policy is still `p=none` (monitoring only; move to `quarantine` once the
    aggregate reports are clean), and SES click tracking rewrites links in order emails to
    `awstrack.me` URLs — turn it off in the SES configuration set unless it is wanted.

## P1.5 - Growth Engine (queued from the July 3 holistic review)

- [x] Crawlable pagination on /shop/books (July 3, `feat/p1.5-seo-growth`) — paginated
  pages are indexable with self-referencing `?p=N` canonicals and per-page titles; the
  real blocker was `noindex, nofollow` on pages ≥ 2, now `noindex, follow` where noIndex
  remains (genre/tag/author listings).
- [x] Canonical URL consolidation (July 3) — `/shop/books/<slug>` is canonical (matches
  the sitemap). Cards, related-books, and search results link slug-only;
  `/<slug>/<isbn>` pages still resolve but canonicalize to the slug URL. Note: the
  FlexSearch index stores book slugs as `slug/isbn`; the storefront normalizes on
  render — the local September 7 search repair normalizes the index shape; production verification is pending.
- [x] Book covers as og:image + Product JSON-LD image (July 3) — JSON-LD now reads the
  populated `images[0].image.url` Media shape; hosted covers preferred over scraped URLs.
- [x] Meta descriptions from synopsis (July 3) — the rich Lexical `description` object
  no longer shadows `synopsis` in the fallback chain; Lexical text is extracted as a
  last resort before the "Title by Author" fallback.
- [x] Fix blog post detail page (July 3) — `/blog/[slug]` loader added (published-only,
  404s drafts), template moved off Sanity-era fields (`body`→`content`,
  `mainImage`→`featuredImage`, `publishedAt`→`publishDate`), Article JSON-LD + meta head
  wired. NB: production has zero published posts — verified against a synthetic post.
- [ ] Media collection `imageSizes` (or Cloudflare edge transforms) + real responsive
  srcset so future uploads don't ship raw originals.
- [x] B2B front door — SHIPPED July 8 (deployed & verified live). Three landing pages
  `/wholesale`, `/institutional-contracts`, `/non-profit-projects` (editorial design:
  per-track Adinkra symbol + accent, Lora subhead, evidence photos reusing the homepage
  card images). Backed by a new `PartnershipInquiries` collection + `/api/partnership-inquiries`
  endpoint, branded staff + acknowledgement emails, Turnstile + honeypot + min-time-to-submit
  anti-spam, Rybbit funnel events, and a11y form (fieldset/legend, aria-live). Homepage
  business-service cards now link to the three routes (were all `/contact`), with `/contact`
  fallback. Deploy carried a Payload schema change (new collection) — `/admin` stayed 200
  throughout. NB: an inquiry-type selector was NOT added to the generic contact form; B2B
  leads are captured via the dedicated pages/collection instead. ~~schedule
  `processQuoteFollowups`~~ — done July 3: `quote-followups` cron, daily 15:00 UTC.
- [x] Check Search Console → Pages → "Excluded by noindex" (3,591 pages) — checked July 7:
  they are storefront `/search?q=` internal-search URLs (legacy subject-heading queries,
  first detected 8/16/22), not payload.* URLs. Noindex on internal search is correct;
  no action. Sitemap status flipped to Success. Watch instead: "Duplicate, Google chose
  different canonical" (1,635 — should shrink from the July 7 canonical consolidation)
  and "Server error (5xx)" (734 — example URLs not yet investigated).
- [ ] Explore Google Merchant Center free listings once Product structured data is picked up.

## P2 - UX and Content Polish

- [ ] Deploy and smoke-test the search repair (Dec 7: deployed; `jochannan` and `jochanan` both return the Ben-Jochannan titles in production in ~0.2 s warm. Cold start, index build time and memory are still unmeasured) (local implementation September 7, 2026): supported Map retrieval, full-catalog pagination, ready-state gating, five-minute background refresh with the previous snapshot retained, dollar prices, normalized author/title fields, unique cards, and canonical links. Validate warm/cold behavior, index build time/memory, and both `jochannan`/`jochanan` in production before checking this off.
- [x] Implement real newsletter signup.
  - Footer form POSTs to `/api/newsletter`, which proxies to the listmonk instance with
    server-only credentials; 409 (already subscribed) treated as success. Working in production.
- [ ] Add related-product rendering for health-and-beauty and home-goods once those collections contain enough real products to verify the UI.
- [ ] Clean up home-goods taxonomy: decide whether oils/incense remains the backend home-goods collection or split art/imports/home decor into dedicated collections.
- [ ] Replace the placeholder return-policy banner.

## P3 - Post-Launch Enhancements

- [ ] Keep Square hosted checkout behind a feature flag until sandbox and production checkout are verified.
- [ ] Add Shippo label creation, tracking webhooks, and fulfillment automation when order volume justifies it.
- [ ] Improve search UI: filters, analytics display, typo-handling, barcode/voice search, author cards, and author bibliography pages.
- [ ] Finish blog/reviews/comments editorial workflows and moderation screens.
- [ ] Build the business directory growth workflow for collecting, verifying, and updating listings.

## Production Smoke Test

Run after every meaningful backend/frontend deploy:

1. Open https://alkebulanimages.com.
2. Search for a known in-stock book.
3. Open the book detail page and add it to cart.
4. Confirm cart drawer count and totals.
5. Enter a Tennessee shipping address and confirm tax/shipping preview.
6. Complete Stripe checkout.
7. Confirm redirect to success page.
8. Confirm cart is cleared.
9. In Payload admin, confirm order record, payment status, line items, tax, shipping, and customer email.
10. Confirm customer and staff emails arrived.
11. Process order in /admin/order-dashboard.
12. Add tracking and confirm shipping email.
13. Issue a per-item refund from the Order Dashboard RefundPanel; confirm the Stripe refund, the per-line refund records on the order, and the customer refund email.

## Public Smoke Test

For a safe unauthenticated check:

~~~bash
curl -I https://alkebulanimages.com/
curl -I https://alkebulanimages.com/shop
curl -I https://alkebulanimages.com/cart
curl -I https://alkebulanimages.com/checkout
curl -s https://payload.alkebulanimages.com/api/health
curl -I https://payload.alkebulanimages.com/admin
~~~

Public smoke verifies availability only. It does not replace a real checkout, admin, email, or webhook test.

## Related Docs

- [Development Guide](development-guide.md)
- [Deployment Guide](deployment.md)
- [Cart and Checkout](cart-checkout.md)
- [Book Operations](book-operations.md)
- [Staff Workflows](staff-workflows.md)
- [Architecture](architecture.md)

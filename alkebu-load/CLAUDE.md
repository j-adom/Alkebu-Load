# CLAUDE.md — alkebu-load (Payload CMS Backend)

This file provides guidance to Claude Code (claude.ai/code) when working in `alkebu-load/`. The repo-level [../CLAUDE.md](../CLAUDE.md) covers cross-project context; this file focuses on the Payload backend.

## Project Overview

Payload CMS 3.x (on Next.js 16) backend for Alkebu-Lan Images, the Nashville-based Black-owned bookstore. **The site is in production** at [payload.alkebulanimages.com](https://payload.alkebulanimages.com), serving the SvelteKit storefront at [alkebulanimages.com](https://alkebulanimages.com).

This single Payload instance handles:
- **E-commerce** — cart, checkout (Stripe primary, Square adapter under validation), tax/shipping, refunds, abandoned-cart recovery
- **Inventory** — Square POS sync via webhooks, multi-location stock, edition management
- **Catalog** — Books with auto-categorization + auto-enrichment (ISBNdb / Google Books / Open Library)
- **Content** — blog posts, events, business directory, comments, reviews
- **Order operations** — staff dashboard, branded emails (SES SMTP), daily digest, refund API
- **Search** — server-side FlexSearch, Payload database fallback, separate external book APIs

> **Note**: Older docs may mention "MedusaJS in a separate repository" — that plan was dropped. All commerce lives in this Payload instance.

## Development Commands

**Package manager**: `pnpm` (required; `engines: pnpm ^9 || ^10`)

### Core
- `pnpm dev` — dev server on `:3000`
- `pnpm devsafe` — clean restart (removes `.next`)
- `pnpm build` / `pnpm start` — production build / serve
- `pnpm lint` — ESLint (strict types/lint enforced in build per `985dbcb`)
- `pnpm test` — Node test runner against `tests/**/*.test.ts`. Script auto-injects `STRIPE_SECRET_KEY=sk_test_dummy` because Stripe SDK init runs at module load.
- `pnpm check:scripts` — type-check `scripts/*.ts` against `tsconfig.scripts.json` (separate from the Next build).

### Payload
- `pnpm payload` — Payload CLI passthrough
- `pnpm generate:types` — regenerate `src/payload-types.ts` after collection changes
- `pnpm generate:importmap` — regenerate admin UI import map (needed when admin custom components change)

### Operational scripts (`tsx scripts/<name>.ts`)
~25 scripts, grouped by purpose:

- **Catalog import**: `import-books.ts`, `import-square-csv.ts`, `import-square-to-payload.ts`, `import-reconciled-books.ts`, `bulk-isbn-import.ts`, `reconcile-book-data.ts`
- **Enrichment & backfill**: `enrich-books-isbndb.ts`, `enrich-books-batch-fast.ts`, `enrich-books-metadata.ts`, `backfill-book-images.ts`, `backfill-book-shipping-weights.ts`, `set-books-stock-by-isbn.ts`
- **Square sync**: `square-integration.ts` (test/debug), `square-payload-sync.ts`, `update-square-inventory.ts` (supports dry-run via CSV in `data/`)
- **Search**: `initialize-search.ts` (add `--sample-data` to seed)
- **Ops/QA**: `test-checkout-flow.ts`, `send-manual-order-notifications.ts`, `check-image-stats.ts`, `check-import-stats.ts`, `check-apparel-variants.ts`
- **Schema patches** (SQL, not TS): `scripts/fix-carts-schema.sql`, `scripts/fix-orders-schema.sql`

## Architecture

### Database
- **Local dev**: SQLite (`alkebulanimages.db` in this directory; `better-sqlite3` + `libsql`)
- **Production**: PostgreSQL via `DATABASE_URI`; Drizzle ORM under the hood (`drizzle-orm` is a direct dep — added in `a2cada5` for migrations)

### Collections (`src/collections/`)

#### Commerce
- **Carts** + **CartItems** — Local API optimized (<50 ms ops), session-based guest carts, abandoned-cart cleanup every 2h
- **Orders** — Stripe + Square integration, fulfillment tracking, internal notes, refunds, manual notification re-send
- **Customers** — extended user profiles with shipping addresses + tax status
- **InstitutionalAccounts** — B2B / tax-exempt accounts (Phase 2)

#### Products
- **Books** (`Books.tsx` — uses JSX for admin UI custom field) — main inventory with edition management, auto-categorization to curated collections, auto-enrichment, request-only availability flag
- **WellnessLifestyle**, **FashionJewelry**, **OilsIncense** — non-book inventory with variants
- **ExternalBooks** — cached external API results (separate from sellable inventory)

#### Content
- **BlogPosts** (slug: `blogPosts`, NOT `blog-posts`), **Events**, **Businesses** (with `businessType` + `directoryCategory` distinctions), **Comments** (with Perspective API moderation), **Reviews**

#### System
- **Users** (roles: admin, staff, editor, customer), **Authors**, **Publishers**, **Vendors**, **Media**, **BookQuotes**, **SearchAnalytics**

### E-Commerce Flow
1. **Browse** → SvelteKit storefront fetches from Payload REST/GraphQL
2. **Add to cart** → `/api/cart` creates/updates cart via Local API
3. **Checkout preview** → `POST /api/checkout/preview` calculates and **persists** tax + shipping quote (this is the key insight: the preview is the authoritative price source, not the Stripe session)
4. **Pay** → `POST /api/checkout` reuses persisted quote to create the Stripe hosted Checkout session — no recalculation
5. **Webhook** → `/api/stripe-webhook` (or `/api/payment-webhook` for adapter-routed events) creates the Order, clears the cart, sends confirmation + staff notification
6. **Fulfill** → staff use `/admin/order-dashboard` (tablet-friendly tabs: Needs Attention / Shipped / All Orders)

### Tax & Shipping
- **TN destination tax**: TN ship-to is taxed; out-of-state is not. Rates are constants in `taxShippingCalculations.ts`: 7% state plus a local rate. Davidson County is 2.75% local (9.75% combined, owner-confirmed 2026-11-17) and is matched by ZIP with a city-name fallback, so Antioch, Madison, Hermitage etc. get the same rate as Nashville.
- **Shipping**: Shippo for live carrier rates (USPS, UPS, FedEx). Book-only carts default to USPS Media Mail. Orders ≥ `FREE_SHIPPING_THRESHOLD` (cents) ship free. Falls back to internal flat rates when Shippo is unavailable.
- **Quote locking**: shipping quotes carry expiry + fingerprint; stale quotes are suppressed in cart summaries and refreshed before payment.

### Email (SES SMTP)
- Transport: `@payloadcms/email-nodemailer` → Amazon SES SMTP, with generic SMTP fallback
- Templates (`src/app/utils/emailTemplates.ts`) — Afrocentric branded (Kente Gold, Forest Green): order confirmation, staff notification, status updates, daily digest, abandoned cart
- Payload job queue (`src/payload.config.ts`), run only when `ENABLE_JOB_AUTORUN=true` (set in production Coolify, confirmed 2026-11-03). **The Square webhook only queues `square-catalog-sync` / `square-inventory-sync`; nothing executes them unless that flag is on**, so with it unset Square changes never reach Payload.
  - `cleanup-abandoned-carts` every 2 hours — one reminder per guest cart idle 1–48 h (status `active` or `checkout`, i.e. left at Stripe), skipping opt-outs and shoppers who ordered since; deletes abandoned/checkout carts idle 30 days. The link is a signed 7-day `/cart/recover?t=` token (`marketingEmail.ts`, `POST /api/cart-recovery/claim`). **Also needs `ENABLE_CUSTOMER_EMAIL_JOBS=true`.**
  - `quote-followups` daily at 15:00 UTC — branded follow-up on open quotes, at most two a week apart, never after the quote's `validUntil`. **Also needs `ENABLE_CUSTOMER_EMAIL_JOBS=true`.**
  - Both carry an unsubscribe link and RFC 8058 `List-Unsubscribe` headers. Opt-outs set `customers.preferences.marketingEmails = false` (creating a ghost customer if needed) via `POST /api/email/unsubscribe`; storefront page `/unsubscribe`.
  - `daily-order-digest` at 12:00 UTC (7 AM CT) — emails staff a digest
  - `recover-stripe-orders` hourly at :15 — recreates orders the webhook missed (`stripeRecovery.ts`), emails staff via `sendRecoveryAlert`; recovery skips customer emails by design. Preview first with `POST /api/admin/recover-stripe-orders?dryRun=true`.
  - `square-catalog-sync`, `square-inventory-sync` — queued by the Square webhook, not scheduled
  - `ingram-stock-fetch` / `ingram-stock-apply` — also need `INGRAM_STOCK_REFRESH_ENABLED=true`
- Quote-request emails (customer confirmation / staff notification / follow-up) send for real via `emailService.sendRawEmail` as of July 3, 2026 — they were `console.log` stubs before

### Search
- Server-side FlexSearch in `/api/search`; no browser index. Uses the supported `Document.get(id)` API. Stored results are dollar-priced; Books and wellness/oils source prices are cents, fashion prices are dollars.
- Paginated atomic bootstrap (500 docs/page), explicit ready state, and request-triggered rebuild after five minutes. Cold requests await initialization; refreshes retain the complete prior snapshot. On initialization failure or no matches, Payload uses literal `contains` queries, not PostgreSQL FTS.
- Additional normalized book title/author fields handle hyphens and doubled consonants; no general spelling correction. Search returns unique collection/document cards and canonical book slugs.
- Every result is rechecked for current catalog visibility. Search pages use `no-store`; snapshots refresh in the background and there are no push-based updates.
- External book discovery exists separately; storefront search does not automatically invoke it.
- `initialize-search.ts` only exercises the calling process; it cannot warm a running server's in-memory index.
- Regression tests: `tests/search/searchEngine.test.ts`. See `docs/architecture.md` for the current flow.

### Storage
- **Cloudflare R2** via `@payloadcms/storage-s3` (S3-compatible). Recent enrichment scripts upload covers directly to R2.
- Older docs mention Cloudinary — code currently uses R2.

## Key Files

### Configuration
- `src/payload.config.ts` — main config: collections, jobs, plugins, email, storage, admin
- `.env` — environment (see below)
- `tsconfig.json` (Next/Payload), `tsconfig.scripts.json` (standalone tsx scripts)
- `next.config.mjs`, `eslint.config.mjs`

### Checkout / Payments / Shipping
- `src/app/utils/cartOperations.ts` — Local API cart CRUD
- `src/app/utils/stripeHelpers.ts` — Stripe session + webhook handling
- `src/app/utils/taxShippingCalculations.ts` — TN tax + shipping math
- `src/app/utils/shippingQuotes.ts` — Shippo normalization + quote lock/expiry
- `src/app/utils/taxExemptValidation.ts` — institutional/tax-exempt logic
- `src/app/utils/cartProductDetails.ts`, `getTotal.ts`, `getTotalWeight.ts`
- `src/app/api/checkout/route.ts`, `src/app/api/checkout/preview/route.ts`
- `src/app/api/stripe-webhook/route.ts`, `src/app/api/payment-webhook/route.ts`
- `src/app/api/refund/route.ts`

### Order Management
- `src/app/components/OrderDashboard.tsx` — staff dashboard (tablet-friendly)
- `src/app/utils/emailService.ts`, `emailTemplates.ts`, `emailConfig.ts`
- `src/app/utils/orderDigest.ts` — daily digest builder

### Search & Enrichment
- `src/app/utils/searchEngine.ts` — FlexSearch + bootstrap
- `src/app/utils/externalBookAPI.ts`
- `src/app/utils/quoteRequestSystem.ts`
- `src/app/utils/productEnrichment.ts`, `autoEnrichBook.ts`, `imageManager.ts`
- `src/app/utils/authorManager.ts`, `authorMatching.ts`, `publisherManager.ts`, `vendorManager.ts`
- `src/app/utils/bookAvailabilityExceptions.ts` — request-only book availability
- `src/app/components/EnrichBookButton.tsx` — admin UI refresh
- `src/app/api/search/route.ts`, `src/app/api/external-books/route.ts`, `src/app/api/quote-request/route.ts`, `src/app/api/books/route.ts`

### Square (inventory only)
- `src/app/utils/squareSync.ts`, `squareVendorExtractor.ts`
- `src/app/api/webhooks/square-catalog/route.ts`

### Content moderation
- `src/app/utils/toxicityCheck.ts` (Perspective API for Comments)

## API Endpoints

- **Checkout**: `POST /api/checkout`, `POST /api/checkout/preview`, `POST /api/refund`, `POST /api/stripe-webhook`, `POST /api/payment-webhook`
- **Cart**: `POST /api/cart`, `POST /api/cart-recovery`
- **Search**: `GET|POST /api/search`, `GET /api/external-books?q=…|isbn=…`, `POST /api/quote-request` (staff-only until a storefront form exists; per-recipient rate limit), `GET /api/quote-request?id=…&email=…`
- **Orders**: `GET /api/stripe-orders`, `GET /api/payment-methods`
- **Webhooks**: `POST /api/webhooks/square-catalog`, others under `/api/webhooks/*`
- **Health & contact**: `GET /api/health`, `POST /api/contact` (Cloudflare Turnstile-protected)
- **Payload built-ins**: `/api/graphql`, REST under `/api/<collection-slug>` (use camelCase: `/api/blogPosts` not `/api/blog-posts`)
- **Admin**: `/admin`, `/admin/order-dashboard`

## Environment Variables

### Required
- `DATABASE_URI` — `file:./alkebulanimages.db` for dev, `postgresql://…` for prod
- `PAYLOAD_SECRET` — 32+ char encryption secret
- `PAYLOAD_PUBLIC_SERVER_URL` — `http://localhost:3000` dev, `https://payload.alkebulanimages.com` prod

### Stripe (required for checkout)
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`
- For tests, the `pnpm test` script injects `sk_test_dummy`

### Square (required for inventory sync)
- `SQUARE_ACCESS_TOKEN`, `SQUARE_WEBHOOK_SIGNATURE_KEY`, `SQUARE_APPLICATION_ID`, `SQUARE_ENVIRONMENT` (`sandbox` | `production`)

### Email (SES SMTP)
- `FROM_EMAIL`, `FROM_NAME`, `SES_SMTP_USER`, `SES_SMTP_PASSWORD`, `SMTP_HOST` (e.g. `email-smtp.us-east-2.amazonaws.com`), `SMTP_PORT`
- `STAFF_NOTIFICATION_EMAIL`, `ORDER_ADMIN_BASE_URL`

### Storage (Cloudflare R2 via S3 SDK)
- R2/S3 access key + secret + bucket + endpoint URL

### Tax / Shipping
- `TENNESSEE_STATE_TAX_RATE` — listed in `.env.example` but **not read by the code**; tax rates are constants in `taxShippingCalculations.ts`
- `FREE_SHIPPING_THRESHOLD` (cents, e.g. `7500` = $75)
- Shippo API token (when live carrier rates are needed)

### Optional
- `ISBNDB_API_KEY`, `GOOGLE_BOOKS_API_KEY` — book enrichment & external search
- Perspective API key — comment moderation
- `ENABLE_JOB_AUTORUN` — opt-in, production-only. Set to exactly `"true"` to enable Payload's
  job queue runner (`autoRun`, resolved by `src/app/utils/jobRunnerConfig.ts`). Required for Square
  sync, Stripe recovery and the staff digest. Set to `true` in production (confirmed 2026-11-03).
  Never set it on a dev machine.
- `ENABLE_CUSTOMER_EMAIL_JOBS` — second opt-in for the two customer-emailing jobs (abandoned cart,
  quote follow-ups). Unset means they are never queued, even with the runner on.

## Gotchas

- **Stripe webhook must fail loudly.** `handleCheckoutCompleted` throws on cart-not-found / no-items so the route 500s and Stripe retries (July 3, 2026). Never restore the old silent `return` — it acknowledged the event and permanently dropped paid orders. The `recover-stripe-orders` cron is the backstop, not a substitute.

- **A cart with an open Stripe session is locked.** The webhook builds the order from the cart, not from Stripe's line items, so the cart must not change while a session can still be paid. Every route that writes to a cart (add/update/remove/clear, checkout preview, checkout) calls `releaseCheckoutLock` (`src/app/utils/checkoutLock.ts`) first: it expires the open session in Stripe, refuses the change if the session is already paid (409 `cart_paid`), and fails closed if Stripe is unreachable (503). Any new cart-writing route must do the same. As a backstop, the webhook and recovery job write a `PAYMENT MISMATCH` note to `internalNotes` (and the webhook emails staff) when the order total differs from `session.amount_total`.

- **REST `select` uses bracket syntax** — `select[field]=true`. The comma form is silently ignored (returns id-only docs); it broke the storefront sitemap in production.

- **Media has no `imageSizes`** — uploads store the raw original in R2; the `cloudflareImageId` field is unwired. Pre-optimize before upload. Payload dedupes filenames on re-upload (`name-1.jpg`), so "replacing" a file via admin changes the filename — overwrite the R2 object directly when the URL must stay stable.

- **Search is brittle.** When touching search code:
  - Use `authorsText.name` in PostgreSQL fallbacks, not the nested `authors[]` relationship array (silently fails in `OR` queries — see `381e6db`)
  - Query plain-text fields like `synopsis` and `shortDescription`, NOT the rich `description` (which is Lexical JSON, not text — see `f8b8803`)
  - The collection slug is `blogPosts` (camelCase), not `blog-posts` (see `9890d0a`)
  - Use `scrapedImageUrls` for book card images and strip HTML from excerpts (`f017907`)
  - Run `tsx scripts/initialize-search.ts` after any schema change that affects searchable fields

- **Lexical rich text**: rendered correctly only via Lexical-aware renderers. Treating it as a string yields garbage — see `4cd7e3f` (`render event description as Lexical rich text`).

- **Schema sync**: when changing `Carts` or `Orders`, run `pnpm generate:types` AND check `scripts/fix-carts-schema.sql` / `fix-orders-schema.sql` — there have been cases where Drizzle-generated migrations didn't fully match the collection (commits `4cab2ac`, `effa8cf`).

- **Strict build mode**: type errors fail production builds (`985dbcb`). Next 16 removed lint from `next build`, so run `pnpm lint` (`eslint src`) separately before pushing.

- **`console.log` never reaches production logs.** `next.config.mjs` `compiler.removeConsole` strips `log`/`debug` from production builds and keeps only `error`/`warn`/`info`. Use `console.info` for any line that must appear in the Coolify container log (job summaries, order/email outcomes, webhook receipts), and keep customer email addresses out of it. `payload.logger` (pino) is unaffected.

- **Payload upgrades need prod DDL.** Production Postgres doesn't auto-migrate on boot. After bumping `payload`, diff `pnpm generate:types` output for new stored fields and apply a guarded SQL patch (e.g. `scripts/fix-payload-3-90-schema.sql`) before deploying, or reads of those collections fail with 42703.

- **Books collection is `Books.tsx`**, not `Books.ts` — it has admin UI custom JSX. Don't rename without updating Payload registration.

- **`InstitutionalAccounts`, `Reviews`** exist as collections but are Phase 2 and may not be wired into all storefront flows yet.

- **Quote-locked checkout**: the `/api/checkout/preview` route persists a quote on the cart. Don't recalculate tax/shipping in `/api/checkout` — reuse the persisted quote, otherwise the customer can be charged a different total than what they confirmed.

- **Stripe SDK init runs at module load**, so almost any test that imports a util touching Stripe needs an env var present. The test script handles this; standalone `tsx` invocations may not.

- **`add_access.sh`, `drop-users.sh`, `drop-users-table.sql`** are operational/dangerous scripts in the root of this directory — don't run without understanding what they do (they reset auth state).

- **Backup `.db` files** (`alkebulanimages.db.backup-*`) sit in the repo root for convenience; treat them as throwaway local snapshots, not source of truth.

## Production Deployment

- **Host**: Coolify-managed deployment to `payload.alkebulanimages.com`
- **Auto-deploy**: webhook-triggered on `main` push (verified `d2b6387`)
- **Health check**: `GET /api/health` → `https://payload.alkebulanimages.com/api/health`. The check itself is the `HEALTHCHECK` in `Dockerfile`, which only applies while Coolify's dashboard health check is **Disabled** (enabled, Coolify's generated check overrides the image's). Keep `curl --max-time` on it; see `docs/vps-hardening.md` §3. Docker never restarts an unhealthy container on its own; the `autoheal` container on the VPS restarts anything with the Dockerfile's `LABEL autoheal=true`.
- **Resource log**: `src/instrumentation.ts` starts `memoryLogger.ts`, which writes a `[resources]` line every 10 min. It uses `process.stdout.write`, so `compiler.removeConsole` in `next.config.mjs` (which strips `console.log`/`debug` in production) can never silence it.
- See [../docs/deployment.md](../docs/deployment.md)

## Reference Docs

- [./SYSTEM_GUIDE.md](SYSTEM_GUIDE.md) — backend deep-dive
- [../docs/deployment.md](../docs/deployment.md) — deployment specifics
- [../docs/PRD.md](../docs/PRD.md) — authoritative product spec
- [../docs/launch.md](../docs/launch.md) — production readiness board
- [../docs/staff-workflows.md](../docs/staff-workflows.md), [../docs/cart-checkout.md](../docs/cart-checkout.md), [../docs/book-operations.md](../docs/book-operations.md)

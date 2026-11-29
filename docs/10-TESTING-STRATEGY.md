# `docs/10-TESTING-STRATEGY.md`

**Document:** `docs/10-TESTING-STRATEGY.md`
**Project:** Craftique — Single-Vendor E-Commerce (Handcrafted + Custom)
**Version:** 1.1 (Production-Hardened · 20 Canonical Suites, Real PG/Redis Harness, Local HTTPS E2E & Staging Sandboxes)
**Status:** Locked — Foundational Quality & Verification Specification
**Owner:** Shaghaf
**Purpose:** Single source of truth for Craftique's testing pyramid, ephemeral PostgreSQL/Redis harness, static CI gates, 20 canonical verification suites, Playwright/axe-core accessibility checks, k6 latency/concurrency load tests, Lighthouse CI budgets, and pre-release staging sandboxes. A feature is not "done" until its canonical suite and coverage gates pass in CI.

> **Derives from:** `00-DECISION-LOG.md` v2.0 (`ADR-001`–`ADR-012`), `02-REQUIREMENTS.md` v1.2, `03-SYSTEM-ARCHITECTURE.md` v1.0, `04-ACTORS-ROLES-PERMISSIONS.md` v1.3, `05-DOMAIN-MODEL.md` v1.1, `06-DATABASE-SCHEMA.md` v1.2, `07-API-AND-REALTIME-CONTRACTS.md` v1.2, `08-WORKFLOWS.md` v1.1, `09-SECURITY-AND-PLATFORM-RULES.md` v1.2.
>
> **Referenced by:** `ops/CI-CD.md`, `ops/DEPLOYMENT-AND-DEMO.md`, `.github/workflows/ci.yml`, `apps/api/tests/**`, `apps/storefront/tests/**`, `apps/admin/tests/**`.

---

## 1. Purpose and Scope

### 1.1 What This Document Owns
*   The **60 / 30 / 10 Testing Pyramid** plus Static CI, k6 Load, Lighthouse CI, `@axe-core/playwright`, and Pre-Release Staging Sandboxes.
*   Ephemeral real `postgres:16-alpine` + `redis:7-alpine` test harness rules (dual-role clean-room migrations, sequential isolation, `TRUNCATE ... CASCADE` teardown, deterministic BullMQ draining).
*   All **20 canonical verification suites** referenced verbatim in `08-WORKFLOWS.md` §9 and `09-SECURITY-AND-PLATFORM-RULES.md` §10.
*   Concrete per-path Vitest coverage thresholds and Three-Tier CI execution cadence.

### 1.2 What This Document Does NOT Cover
*   Test source file implementations (live under `apps/*/tests/` and `tests/e2e/`).
*   Production infrastructure provisioning and incident runbooks (See `ops/DEPLOYMENT-AND-DEMO.md` and `ops/RUNBOOK.md`).

---

## 2. Testing Pyramid, Ephemeral Harness & Test Doubles

### 2.1 Pyramid & Tooling Matrix

| Layer | Share | Tooling | Purpose |
| :--- | :---: | :--- | :--- |
| **Static & Supply-Chain Gates** | Pre-Test | `gitleaks`, ESLint, `pnpm audit`, Next.js build bundle analyzer | Blocks secrets, unsafe raw SQL, `next < 15.2.3`, Prisma leakage into Next.js, and `> 15 KB` Popup chunks before tests run. |
| **Unit** | **60%** | Vitest (`packages/shared`, `apps/api`) | Pure INR math, Zod `.strict()` schemas, WCAG AA luminance boundaries, split DOMPurify profiles, `safeEqual()`, `RS256` `kid` rotation, AES-256-GCM. |
| **Integration** | **30%** | Vitest + Fastify `app.inject()` + Real HTTP Proxy Harness + Real PG 16 / Redis 7 | Next.js `/api/v1/[...path]` proxy fencing, all 7 SQL triggers, partial unique indexes, Redis Lua locks, BullMQ worker pipelines, L3 crons, CLI break-glass scripts. |
| **E2E & Accessibility** | **10%** | Playwright (Local Loopback HTTPS) + `@axe-core/playwright` | Cross-browser `__Host-` cookie isolation, Creative Popup triggers/suppression, `#code=` impersonation, `207` cache fallback, interactive WCAG 2.1 AA audits. |
| **Load & Core Web Vitals** | Nightly | k6 + Lighthouse CI (`pnpm build && pnpm start`) | 100-VU Lua lock race, `< 50ms` GIN queries, `< 100ms` webhook ack, `< 200ms` TTFB, `CLS === 0`, Perf/A11y `>= 90`. |
| **Staging Sandboxes** | Pre-Release | Playwright + API Smoke vs. Stripe/Razorpay Test Mode & Staging R2 | Catches real gateway SDK, `x-razorpay-event-id`, and Cloudflare R2 SigV4 CORS drift prior to production promotion. |

### 2.2 Ephemeral CI Test Topology & Isolation Rules

```mermaid
flowchart TB
    subgraph CI["GitHub Actions Runner (fileParallelism: false)"]
        PRE["1. Clean-Room Pre-Flight<br/>craftique_migrator -> prisma migrate deploy<br/>Verify 0 Drift + Audit craftique_app Catalog Grants"]
        APP["2. Integration Suites (craftique_app)<br/>Fastify API + BullMQ Worker + Next.js Proxy Harness<br/>Deterministic drainQueue() via QueueEvents"]
        RST["3. Per-Case Teardown (craftique_migrator)<br/>TRUNCATE ... RESTART IDENTITY CASCADE<br/>+ REDIS FLUSHDB + Close All Handles in afterAll"]
    end

    PG[("Real postgres:16-alpine<br/>Dual Roles · All 7 SQL Triggers Active")]
    RD[("Real redis:7-alpine<br/>--maxmemory-policy noeviction")]
    DI["DI Mock Adapters Only at SaaS Edge<br/>MockPaymentProvider · MockR2Client ·<br/>MockTurnstile · MockResend"]

    PRE --> PG
    APP --> PG
    APP --> RD
    APP --> DI
    RST --> PG
    RST --> RD
```

1.  **Zero Fake Engines:** `pg-mem` and `ioredis-mock` are **permanently banned** because they skip PL/pgSQL triggers, partial unique indexes, `Decimal(10, 2)` constraints, and Redis 7 Lua `EVAL` atomicity.
2.  **Clean-Room Migration & Privilege Audit:** CI creates a blank PostgreSQL database, runs `prisma migrate deploy` as `craftique_migrator` (`TEST_ADMIN_DATABASE_URL`), asserts `prisma migrate status` reports zero drift, and runs a PostgreSQL `information_schema` / `pg_catalog` check proving `craftique_app` holds DML + sequence `USAGE` on all 24 tables/sequences and **zero** `DDL`/`TRIGGER` privileges.
3.  **Trigger-Safe Teardown & Sequential Execution:** Because append-only triggers block `DELETE` on `AuditLog`, `Order`, `Quote`, and `WebhookEvent`, integration suites run sequentially (`fileParallelism: false`) under `craftique_app`, while the harness connects as `craftique_migrator` between cases to run `TRUNCATE TABLE ... RESTART IDENTITY CASCADE` + `REDIS FLUSHDB`. Every suite closes Fastify, BullMQ Workers/Queues, Prisma, and Redis in `afterAll` so CI never hangs.
4.  **Deterministic BullMQ Draining:** Arbitrary `setTimeout` sleeps are banned. Every webhook/email test awaits `job.waitUntilFinished(queueEvents, 5000)` via a shared `drainQueue()` helper.
5.  **Auth vs. Domain Suite Split:** Auth & Rate-Limit suites exercise real Argon2id `/v1/admin/login`, 2FA, and Redis rate caps. Non-auth Domain suites use a test-only fixture helper that seeds `Admin` + `admin:sess:{jti}` and signs a test `RS256` JWT directly—zero production test backdoors and zero Argon2id CPU bottleneck.
6.  **Real SQL Clocks Only:** Vitest `vi.useFakeTimers()` is **never** used to test PostgreSQL `NOW(3)` predicates. Time-dependent cron tests seed past timestamps (`expiresAt = NOW() - INTERVAL '1 minute'`, `createdAt = NOW() - INTERVAL '25 hours'`) so unmodified production SQL executes faithfully.

---

## 3. Static Analysis, Supply-Chain & Build CI Gates

Every PR must pass all 8 static gates before Vitest starts:

| Gate ID | Command / Check | Failure Condition |
| :--- | :--- | :--- |
| **`GATE-01`** | `gitleaks detect` (Husky pre-commit + CI) | Any secret, private key, or token pattern in git diff or history. |
| **`GATE-02`** | `pnpm install --frozen-lockfile` + `.npmrc` audit | Unpinned lockfile or missing `@craftique/*` private registry scoping. |
| **`GATE-03`** | `package.json` version floor check | `apps/storefront` or `apps/admin` resolves `next < 15.2.3` (`CVE-2025-29927`). |
| **`GATE-04`** | ESLint security & boundary rules | Any use of `Prisma.$queryRawUnsafe`, `Prisma.$executeRawUnsafe`, `Prisma.raw`, or `@prisma/client` imported inside `apps/storefront` / `apps/admin` (`ADR-011`). |
| **`GATE-05`** | `pnpm audit --audit-level=high` | Any unresolved High or Critical production dependency CVE. |
| **`GATE-06`** | `.next/static` post-build secret grep | Presence of `sk_live_`, `whsec_`, `rzp_live_`, `BEGIN PRIVATE KEY`, or `CRAFTIQUE_PROXY_SECRET` in client chunks. |
| **`GATE-07`** | Storefront Popup Engine bundle check | Lazy-loaded `popup-engine` client chunk exceeds **`15 KB` gzipped** (`NFR-P-06`). |
| **`GATE-08`** | Boot env guard unit test (`env.ts`) | Fastify or Worker fails to abort startup when any symmetric secret is empty or `< 32` bytes (`09` §3.1). |

---

## 4. Unit Suites (Crypto, WCAG Boundaries, Sanitization & Zod)

Located under `packages/shared/tests/` and `apps/api/tests/unit/`.

*   **Crypto & Key Rotation (`crypto_and_key_rotation.unit.test.ts`):**
    *   Verifies `RS256` `kid` rollover: accepts tokens signed by `JWT_PUBLIC_KEY_CURRENT` and `JWT_PUBLIC_KEY_PREVIOUS`; rejects unknown `kid`, `alg: none`, and `HS256` key-confusion payloads (`401`).
    *   Verifies `safeEqual(a, b)` handles mismatched lengths and empty strings without throwing `RangeError`.
    *   Verifies AES-256-GCM `v1:{iv}:{authTag}:{ciphertext}` decryption rejects tampered ciphertexts or auth tags.
*   **WCAG 2.1 AA Luminance Boundaries (`wcag_contrast.unit.test.ts`):**
    *   Tests exact sRGB linearization boundaries for `ThemeSetting` and `PopupCampaign`: `4.49:1` rejected vs. `4.51:1` accepted for text/surface; `2.99:1` rejected vs. `3.01:1` accepted for UI/accent controls.
*   **Split DOMPurify Profiles (`dompurify_profiles.unit.test.ts`):**
    *   `POPUP_SANITIZE_PROFILE` strips `<a>`, `style=""`, `class`, `id`, `<svg>`, `<iframe>`, and `data-*` attributes completely.
    *   `CMS_SANITIZE_PROFILE` permits `<a href>` exclusively for `https:` and `/` paths, forces `rel="noopener noreferrer"`, and strips `javascript:` / `style=""`.
*   **Zod `.strict()` Edge Schemas (`schemas.unit.test.ts`):**
    *   Verifies `PopupCampaignSchema` rejects `//evil.com`, `\evil`, `https://evil.com`, and `/checkout` or `/payment` inside `targetRoutesJson.include`.
    *   Verifies `CheckoutInitiateSchema` rejects any client-supplied `price`, `taxAmount`, or `totalAmount` fields.
    *   Verifies server INR Decimal arithmetic (`subtotalAmount + taxAmount === totalAmount` and `depositAmount + balanceAmount === totalAmount`) across rounding edge cases.

---

## 5. Security, Proxy, Auth & Media Suites (8 Canonical Suites)

| Canonical Suite Name | File Path (`apps/api/tests/security/`) | Mandatory Assertions |
| :--- | :--- | :--- |
| **`proxy_bypass_and_surface_fence`** | `proxy-surface-fence.int.test.ts` | Spins up real Storefront & Admin `/api/v1/[...path]` HTTP handlers: rejects `..`, `%2e`, `\` path traversal (`400`); strips client-injected `X-Craftique-Proxy-Secret`, `X-Craftique-Client-IP`, `X-System-API-Key`, `x-middleware-subrequest`; blocks `/admin/*`, `/system/*`, `/webhooks/*` on Storefront proxy (`403`); verifies `redirect: 'manual'` on `/auth/google/start` and multi-cookie `headers.getSetCookie()`; rejects direct public calls to Fastify (`403`); rejects JSON `__proto__` poisoning (`400`), depth `> 10` (`400`), and `Content-Encoding: gzip` on standard routes (`413`). |
| **`cookie_isolation_and_csrf`** | `cookie-csrf.int.test.ts` | Asserts all session cookies emit `__Host-`, `HttpOnly`, `Secure`, `Path=/`, and zero `Domain=`; rejects forged/tampered `__Host-craftique_gsid` signature; blocks L1 mutations missing or mismatched `X-CSRF-Token` (`403`); blocks L2 mutations missing `X-Requested-With: XMLHttpRequest` or wrong `Origin` (`403`); verifies Google OAuth state cookie uses `SameSite=Lax`. |
| **`csp_and_security_headers`** | `csp-and-ssr-cache.int.test.ts` | Verifies pure SAQ-A CSP headers (zero Stripe/Razorpay JS on Storefront, R2-only `connect-src` on Admin, `frame-ancestors 'none'`), HSTS `preload`, `COOP` split (`same-origin` Admin vs. `same-origin-allow-popups` Storefront), `Referrer-Policy: no-referrer` + `X-Robots-Tag: noindex, nofollow` on `/auth/verify`, `/impersonate`, `/track`, and **SSR Cacheability Contract** proving `GET /`, `/products`, `/portfolio` return `s-maxage=60` and zero PII even when requested with `__Host-craftique_cus`. |
| **`god_mode_2fa_atomic_lockout`** | `admin-2fa-lockout.int.test.ts` | Exercises real Argon2id `/admin/login` (dummy hash timing parity on unknown email, concurrency semaphore `max = 4`, global `20 req/min` cap); Step 1 `__Host-craftique_adm_pre`; first-run `/2fa/enroll` staged in Redis (`totp:enroll:*`) and permanently locked (`403`) once enabled; single-use 90s TOTP replay rejection (`totp:used:*`); 3 failed attempts across `/verify` + `/recovery` triggering 30m `403 LOCKED_OUT` scoped to `IP + Account ID` + wiping pre-auth cookie; concurrent `AdminBackupCode` double-spend (`1 × 200` + `1 × 401/403`); 15m sliding `admin:sess:{jti}` expiry; instant `/admin/logout` `DEL`; and **CLI Break-Glass Test** running `cli:admin-recover` & `cli:admin-update-email` (verifying `CLI_OPERATOR` `AuditLog` + active session revocation). |
| **`impersonation_readonly_audit`** | `impersonation.int.test.ts` | `POST /admin/impersonate` writes `AuditLog(SECURITY_IMPERSONATION)` + 30s Redis code; `POST /auth/impersonate/exchange` consumes via `GETDEL` (2nd replay fails `401`) and mints `readOnly: true` `HttpOnly` cookie; Fastify rejects any `POST`, `PUT`, or `DELETE` carrying `readOnly: true` (`403 FORBIDDEN`). |
| **`custom_url_ssrf_allowlist`** | `custom-request-security.int.test.ts` | Rejects file buffers (`400`/`413`), `http://169.254.169.254`, `https://user:pass@drive.google.com:8443/x`, non-allowlisted domains, `> 2048`-char URLs, duplicate HPP query params (`?category=a&category=b` → `400`), invalid Turnstile hostname/action or `3s` timeout (fail closed), and spoofed `X-Forwarded-For` (`429` tracks verified proxy IP); verifies `NEEDS_INFO` email + Magic Link update flow. |
| **`r2_presign_magic_byte_verification`** | `r2-magic-bytes.int.test.ts` | Verifies server-minted UUID keys (`{folder}/{uuid}.{ext}` ignoring client filename), SigV4 bound `ContentLength` + `ContentType`, `4 KB` ranged GET accepting valid JPEG/PNG/compound WebP (`RIFF`+`WEBP`)/compound AVIF (`ftyp`+brand), rejecting disguised `.exe`/`.svg`/`.html` files AND `> 6000×6000` pixel-flood images with `400 INVALID_MEDIA_SIGNATURE` + immediate `MockR2Client.deleteObject(key)`. |
| **`guest_lookup_cancel_and_refund_guard`** | `orders-lookup-refund.int.test.ts` | Verifies `POST /v1/orders/lookup` body-token constant-time check + dummy-hash anti-enumeration (`404`, zero street address/gateway ID leaked), IDOR isolation (`Customer A` fetching `Customer B` order → `404`), concurrent `Promise.all` race of `L1` pre-shipment cancel vs. `L2` `SHIPPED` (`1 × 200` + `1 × 409 INVALID_STATE_TRANSITION`), and concurrent `Promise.all` of two `60%` manual refunds (distinct `Idempotency-Key`s) proving `trg_prevent_over_refund` (`SELECT ... FOR UPDATE`) allows exactly one and blocks the second. |

---

## 6. Concurrency, Redis Lua & Circuit Breaker Suites (2 Canonical Suites)

| Canonical Suite Name | File Path (`apps/api/tests/concurrency/`) | Mandatory Assertions |
| :--- | :--- | :--- |
| **`redis_lock_concurrency_race`** | `redis-lua-race.int.test.ts` | 1. **1-of-1 Race (`inventoryCount = 1`):** `Promise.all` of 2 buyers → exact `1 × 201` + `1 × 409 ITEM_LOCKED`.<br/>2. **Small-Batch Math (`inventoryCount = 3`):** Buyer A locks `2` (`201`) → Buyer B requests `2` (`409 ITEM_LOCKED`) → Buyer C requests `1` (`201`).<br/>3. **Multi-Item Compensating Rollback:** Buyer A locks Item 2; Buyer B checks out `[Item 1, Item 2]` → fails `409` AND releases Item 1 cleanly.<br/>4. **Adversarial Unlock Guard:** Buyer B calls `DELETE /v1/checkout/lock` on Buyer A's variant → `lock-release.lua` preserves Buyer A's lock untouched. |
| **`stockout_autorefund_and_redis_503`** | `stockout-circuit-breaker.int.test.ts` | 1. **Fail-Closed Circuit Breaker:** Simulating 3 consecutive Redis timeouts (`> 150ms`) trips breaker to `OPEN` → `POST /v1/checkout/initiate` returns `503 SERVICE_UNAVAILABLE` (never bypasses lock).<br/>2. **PostgreSQL `CHECK >= 0` Failsafe:** Bypassing Redis lock in test, two paid webhooks race the last unit (including a multi-item order where item 2 hits `0`) → atomic conditional `UPDATE` rolls back the entire transaction cleanly, calls `MockPaymentProvider.createRefund(fullAmount)`, inserts `Refund(OUT_OF_STOCK)`, and sets `Order: REFUNDED_OUT_OF_STOCK`.<br/>3. **Late Webhook After 30m Sweep:** Paid webhook arriving on an already `CANCELLED` order auto-refunds with `RefundReason.LOCK_EXPIRED`. |

---

## 7. Financial, Webhook, Quote & Trigger Integrity Suites (4 Canonical Suites)

| Canonical Suite Name | File Path (`apps/api/tests/finance/`) | Mandatory Assertions |
| :--- | :--- | :--- |
| **`webhook_replay_idempotency_dispute`** | `webhooks-and-idempotency.int.test.ts` | 1. **Dual Gateways:** Stripe rejects timestamp `> 5m` & non-allowlisted IP; Razorpay verifies raw `Buffer` HMAC + persists `x-razorpay-event-id` PK (accepting legitimate 24h retry without false drop); 5 identical webhooks insert exactly `1` `WebhookEvent` row.<br/>2. **Amount/INR Mismatch:** Tampered webhook amount/currency aborts to `FAILED_DLQ` without marking `Payment: SUCCEEDED`.<br/>3. **Dispute Priority:** `charge.dispute.created` saves `preDisputeStatus` & blocks stale `payment_intent.succeeded`; `WON` restores `preDisputeStatus`; `LOST` moves to `REFUNDED`/`EXPIRED` + `Refund(CHARGEBACK_LOST)`.<br/>4. **Resend Outage, PII-Free BullMQ & Log/Email Hygiene:** `MockResend` `500` still acks webhook `200 OK` & marks Order `PAID`; asserts enqueued BullMQ job payloads contain **zero raw PII**; verifies `Idempotency-Key` caches `2xx` only (never `5xx`) and returns `409 IDEMPOTENCY_CONFLICT` on mismatched body hash; verifies `\r\n` email header stripping, HTML escaping, email cap (`1/min/email`, `5/hr/IP`), and Pino stdout capture containing zero raw PII/tokens/newlines. |
| **`tax_rate_lock_immutability`** | `quote-tax-lock.int.test.ts` | Generates Quote (`subtotalAmount`, `taxRateLocked = 18.00`, `depositPct = 50`), updates global tax to `20.00`, executes `POST /admin/quotes/:id/revise` (`QuoteRevision` created, `18.00%` preserved), and asserts raw SQL `UPDATE "Quote" SET "taxRateLocked" = 20` or post-`ACCEPTED` price edit raises PostgreSQL trigger exception. |
| **`quote_terms_and_deposit_flow`** | `quote-deposit-lifecycle.int.test.ts` | Verifies `POST /quotes/:id/accept` rejects `acceptedNonRefundableTerms: false` at both Zod and PG `chk_quote_terms_accepted`; verifies `lock:quote:{id}:DEPOSIT` & `FINAL_BALANCE` prevent concurrent double-checkout; runs full webhook-driven sequence `ACCEPTED → DEPOSIT_PAID → IN_PRODUCTION → FINAL_PAYMENT_PENDING → COMPLETED` + `CustomRequest: CLOSED`. |
| **`optimistic_lock_409_and_audit_trigger`** | `db-triggers-and-concurrency.int.test.ts` | 1. **Table-Driven 11-Resource `ETag`/`If-Match` Sweep:** Iterates all 11 Admin-editable tables (`Category`, `Product`, `Variant`, `PackagingOption`, `Order`, `CustomRequest`, `Quote`, `ThemeSetting`, `PortfolioItem`, `PopupCampaign`, `CmsPage`) verifying `.000Z` `ETag`, stale `If-Match` → `409 STALE_DATA`, missing `If-Match` → `400`.<br/>2. **Dual Role & 7 Triggers:** Asserts `craftique_app` receives permission denied on `ALTER TABLE "AuditLog" DISABLE TRIGGER ALL`; proves `UPDATE`/`DELETE` fails on `AuditLog`, `InventoryHistory`, `QuoteRevision`; proves `WebhookEvent` blocks `DELETE`/ingress edits while allowing status updates; proves `Order`/`OrderItem` block post-`PENDING` financial/line-item edits.<br/>3. **Partial Uniques, Snapshots, Sequences & Keyset Cursors:** Concurrent `Promise.all` verifies `uidx_custom_req_single_active_quote`, `uidx_customer_single_default_addr`, and `uidx_payment_one_succeeded_*`; verifies `CRQ-ORD-000001` / `CRQ-QTE-000001` sequence triggers; verifies INR price & soft-deleted variant snapshots remain immutable; verifies soft-deleted slug reuse and deleted packaging returning `400 INVALID_PACKAGING`; verifies identical-price `(price, id)` keyset cursor tie-breaking and sort-mismatch `400`. |

---

## 8. Time-Based L3 Crons, Claiming & DPDP Privacy Suites (3 Canonical Suites)

All cron tests seed past UTC timestamps directly in PostgreSQL so unmodified `NOW(3)` predicates execute deterministically.

```mermaid
sequenceDiagram
    autonumber
    participant Test as Vitest Integration Suite
    participant PG as Real PostgreSQL 16
    participant API as Fastify /v1/system/cron/*
    participant R2 as MockR2Client

    Test->>PG: Seed Quote (expiresAt = NOW() - 1m) & Order (createdAt = NOW() - 25h)
    Test->>API: POST /v1/system/cron/expire-quotes (Wrong Key -> 401/403)
    Test->>API: POST /v1/system/cron/expire-quotes (Valid X-System-API-Key -> 200)
    API->>PG: Real SQL WHERE expiresAt <= NOW(3) -> Quote = EXPIRED
    Test->>API: POST /v1/system/cron/abandoned-checkouts (Run Twice)
    API->>PG: Sends Exactly 1 Reminder Email & Stamps abandonedEmailSentAt
    Test->>API: POST /v1/system/cron/cleanup-r2
    API->>R2: Deletes > 24h Unreferenced Keys Only (Keeps Active & Soft-Deleted DB Keys)
```

| Canonical Suite Name | File Path (`apps/api/tests/system/`) | Mandatory Assertions |
| :--- | :--- | :--- |
| **`cron_constant_time_key_auth`** | `crons-and-key-auth.int.test.ts` | Rejects missing/invalid `X-System-API-Key` (`401`/`403`) and browser `Origin` headers; verifies `expire-quotes` moves expired `QUOTED` & `ACCEPTED` quotes to `EXPIRED` and reopens `CustomRequest` to `UNDER_REVIEW`; verifies `abandoned-checkouts` cancels `> 30m` `PENDING` orders and sends **exactly 1** email on `> 24h` `CANCELLED` orders across repeated hourly runs (`abandonedEmailSentAt` guard); verifies `cleanup-r2` deletes `> 24h` unreferenced objects while preserving keys referenced by **both active and soft-deleted** `Product`, `PortfolioItem`, and `PopupCampaign` rows. |
| **`guest_order_claiming_and_cart_merge`** | `claiming-and-refresh.int.test.ts` | Verifies Magic Link (`/magic-link/verify` via `GETDEL`) and Google OAuth PKCE callback atomically flip `Customer(isGuest: true → false)` claiming all prior Orders & CustomRequests, merge `__Host-craftique_gsid` Redis cart into `cart:{customerId}` (quantity capped at `10`, guest key deleted), and rotate `CustomerRefreshToken` (reusing an already-rotated token revokes the entire `tokenFamilyId`). |
| **`dpdp_anonymization_cron`** | `dpdp-erasure.int.test.ts` | Covers both `DELETE /v1/auth/me` and Admin `POST /admin/customers/:id/anonymize` (`AuditLog: ADMIN_FORCE_ANONYMIZE`): verifies synchronous `CustomerAddress` hard delete, token revocation, and cart wipe; verifies grace-window anti-enumeration (`POST /magic-link` returns uniform `200`, while `/magic-link/verify` & OAuth return `409 ACCOUNT_DELETION_PENDING`); runs `anonymize-customers` cron and asserts `Customer` (`deleted_{id}@craftique.com`, `name = 'Deleted User'`, `googleSub = NULL`) and unpaid `CANCELLED` order PII snapshots are scrubbed while `trg_protect_order_snapshots` throws an exception if anything attempts to scrub `PAID`/`SHIPPED`/`REFUNDED` tax-ledger orders. |

---

## 9. Storefront Experience, Creative Popups, PDFs & Local-HTTPS Playwright E2E (3 Canonical Suites)

Playwright runs against **local loopback HTTPS** (`https://storefront.localhost:3000` and `https://admin.localhost:3001`, `ignoreHTTPSErrors: true`) so `__Host-`, `Secure`, and `SameSite=Strict` cookies behave identically across Chromium, Firefox, and WebKit.

| Canonical Suite Name | File Path (`tests/e2e/`) | Mandatory Assertions |
| :--- | :--- | :--- |
| **`design_token_wcag_and_207_fallback`** | `design-studio-207.spec.ts` | Admin Design Studio edits structured tokens + live preview, blocks `< 4.5:1` contrast, publishes via `PUT /api/v1/admin/theme` (`If-Match`), verifies Storefront CSS variables update immediately (`200`), verifies `/api/revalidate` rejects timestamps `> 60s` old & `GET` (`405`), and verifies simulated revalidation failure returns `207 Multi-Status` showing the non-blocking amber warning toast. |
| **`popup_crud_relative_cta_revalidate`** | `popup-admin-crud.spec.ts` | Admin creates & edits a `PopupCampaign` with mocked R2 artwork, verifies UI/API rejects `//evil.com` & `/checkout` targets, publishes campaign, and confirms Storefront `/api/v1/popups/active` serves the sanitized campaign with zero `<a>` tags inside `bodyHtmlSanitized`. |
| **`popup_trigger_checkout_suppression`** | `popup-storefront-engine.spec.ts` | 1. **Hard Checkout Suppression:** Active landing popup renders on `/`, is **never mounted** on `/checkout` or `/payment`.<br/>2. **Caps, Motion & A11y:** Verifies `localStorage` `ONCE_PER_SESSION` / `ONCE_EVER` cap, max 1 modal per session, `prefers-reduced-motion: reduce` fallback, keyboard focus trap + `Esc` returning focus to trigger.<br/>3. **Interactive `@axe-core/playwright` Audit:** Runs axe-core *after* opening the Creative Popup modal, Checkout error banner, and Admin `409 STALE_DATA` conflict modal — fails CI on any `critical` or `serious` WCAG 2.1 AA violation. |

**Additional Critical Playwright & PDF Smoke Scenarios (`tests/e2e/critical-flows.spec.ts` & `apps/api/tests/finance/react-pdf.int.test.ts`):**
*   **Impersonation DOM & Hash Strip:** Admin opens `https://storefront.localhost:3000/impersonate#code=...`; verifies hash stripped via `history.replaceState`, persistent `"READ-ONLY IMPERSONATION"` banner rendered, and `"Add to Cart"` / `"Checkout"` controls disabled.
*   **Lock Expiry Modal & Guest Claim E2E:** Checkout `15s` cart poll detects expired lock and displays `"Session Expired — Refresh Cart"`; guest checks out, signs in via Magic Link (`#token=`), and sees the historical order in `/account/orders`.
*   **React-PDF Smoke & DoS Guard:** Generates real `@react-pdf/renderer` buffers for `/orders/:id/receipt` and `/quotes/:id/invoice`, asserts `%PDF-` header, enforces `5 req / min / user` rate cap and concurrency semaphore (`max = 2`), and fails if any outbound HTTP request is attempted during PDF render.

---

## 10. Load (k6), Lighthouse CI & Pre-Release Staging Sandboxes

### 10.1 k6 Load & NFR Latency Budgets (`tests/load/`)

| Load Test ID | Scenario | Exact Pass Criteria (NFR Budgets) |
| :--- | :--- | :--- |
| **`TEST-LOAD-01`** | **100-VU Lua Checkout Race:** Seed **100 distinct `L1` customers** (separate auth cookies & proxy IPs so they do not trip `L0`'s `10 req/min/IP` cap) with pre-populated carts racing a single 1-of-1 variant. | Exactly **`1 × 201 Created`** and **`99 × 409 ITEM_LOCKED`** (zero `429`, zero `5xx`); p95 Lua lock `< 20ms`; Redis CPU `< 50%`; PG pool (`max 7`) unexhausted. |
| **`TEST-LOAD-02`** | **Catalog & GIN Material Filter Load:** 50 concurrent VUs querying `GET /v1/products?material=brass&sort=price_asc` + SSR `/`. | p95 PostgreSQL query `< 50ms`; p95 Storefront SSR TTFB `< 200ms`. |
| **`TEST-LOAD-03`** | **Webhook Burst & Argon2id OOM Guard:** 100 signed webhooks/sec + concurrent `/admin/login` flood. | p95 webhook Ack+Queue `< 100ms`; Argon2id semaphore (`max = 4`) + `20 req/min` global cap keeps API container RSS flat (zero OOM). |

### 10.2 Lighthouse CI (Production Build Only)
Runs strictly against compiled production builds (`pnpm build && pnpm start`) with active modal and `ANNOUNCEMENT_RIBBON` `PopupCampaign` rows seeded:
*   **Storefront (`/`, `/products/[slug]`, `/portfolio`):** `Performance >= 90`, `Accessibility >= 90`, **`CLS === 0`** (including post-hydration delayed popup/ribbon mount), `popup-engine` `< 15 KB` gzipped.

### 10.3 Pre-Release Staging Sandbox Verification
Triggered manually or on `v*` release tags against Staging Railway + Staging R2 + **Stripe Test Mode** + **Razorpay Test Mode**:
1.  Completes one real Stripe Checkout Test-Mode payment and one real Razorpay Test-Mode Payment Link, verifying live webhook delivery (`Stripe-Signature` & `x-razorpay-event-id`) transitions Orders/Quotes cleanly to `PAID`/`DEPOSIT_PAID`.
2.  Uploads a real WebP image from Staging Admin to Staging R2 via SigV4 PUT, proving live bucket CORS (`admin.craftique.com`), `ContentLength` binding, and `4 KB` magic-byte verification.

---

## 11. Coverage Thresholds, Three-Tier CI Matrix & 20-Suite Traceability

### 11.1 Concrete Vitest Per-Path Coverage Gates

| Scope / Glob Pattern | Lines | Branches | Rationale |
| :--- | :---: | :---: | :--- |
| **Global Monorepo Baseline** | `>= 80%` | `>= 75%` | Production baseline across UI helpers, services, and routes. |
| `apps/api/src/modules/{checkout,payments,quotes,webhooks}/**` | **`100%`** | **`>= 95%`** | Zero untested money paths (accounts for exhaustive TypeScript `never` guards). |
| `apps/api/src/plugins/{proxyAuth,auth,csrf,rateLimit,circuitBreaker}.ts` | **`100%`** | **`>= 95%`** | Every proxy, auth, CSRF, rate-limit, and fail-closed branch proven. |
| `packages/shared/src/schemas/**` | **`100%`** | **`>= 95%`** | Every Zod `.strict()`, URL allowlist, CTA regex, and WCAG refinement proven. |

### 11.2 Three-Tier CI Cadence (`ops/CI-CD.md`)

| CI Tier | Trigger | Suites Executed | Target Runtime |
| :--- | :--- | :--- | :---: |
| **Tier 1 — PR CI** | Every Pull Request | All 8 Static Gates + Unit + Clean-Room Migration Audit + All 17 API/DB/Redis Integration Suites + Chromium Critical Playwright Smoke | `< 8 minutes` |
| **Tier 2 — Main / Nightly** | Merge to `main` & `04:00 IST` Cron | Full Tier 1 + Cross-Browser Local-HTTPS Playwright (Chromium, Firefox, WebKit) + `@axe-core/playwright` + k6 (`TEST-LOAD-01`–`03`) + Production Lighthouse CI | `< 20 minutes` |
| **Tier 3 — Pre-Release** | `v*` Tag / Release Dispatch | Real Stripe Test Mode + Razorpay Test Mode + Staging R2 CORS & SigV4 Smoke | `< 5 minutes` |

### 11.3 Complete 20-Suite Traceability Matrix (`08` §9 & `09` §10 — 1-to-1)

| # | Canonical Suite Name | Layer | Traces To (`00`–`09`) |
| :---: | :--- | :--- | :--- |
| 1 | **`proxy_bypass_and_surface_fence`** | Integration (HTTP Proxy) | `ADR-001`, `ADR-011`, `03` §4.1, `09` §2.1 |
| 2 | **`cookie_isolation_and_csrf`** | Integration + E2E | `ADR-001`, `04` §3, `07` §3.1, `09` §2.2 |
| 3 | **`csp_and_security_headers`** | Integration (SSR) | `ADR-007`, `03` §5.2, `09` §2.3 |
| 4 | **`god_mode_2fa_atomic_lockout`** | Integration + CLI | `ADR-001`, `ADR-012`, `WF-AUTH-02`, `09` §3.2 |
| 5 | **`impersonation_readonly_audit`** | Integration + E2E | `FR-AD-012`, `04` §8.3, `WF-ADM-02`, `09` §3.3 |
| 6 | **`custom_url_ssrf_allowlist`** | Integration | `ADR-003`, `ADR-006`, `WF-CUS-01`, `09` §4 |
| 7 | **`r2_presign_magic_byte_verification`** | Integration | `ADR-010`, `FR-AD-013`, `WF-ADM-04`, `09` §5.2 |
| 8 | **`guest_lookup_cancel_and_refund_guard`** | Integration | `FR-SF-012`, `WF-ORD-01`, `06` `trg_prevent_over_refund` |
| 9 | **`redis_lock_concurrency_race`** | Integration + k6 | `ADR-004`, `FR-SF-003`, `WF-CHK-01`, `NFR-SC-01` |
| 10 | **`stockout_autorefund_and_redis_503`** | Integration | `ADR-004`, `FR-XC-009`, `WF-CHK-02`, `09` §7.2 |
| 11 | **`webhook_replay_idempotency_dispute`** | Integration + k6 | `ADR-007`, `FR-XC-004/007`, `WF-SYS-02`, `09` §6 |
| 12 | **`tax_rate_lock_immutability`** | Integration | `FR-AD-007`, `WF-QTE-01`, `06` `trg_protect_quote_financials` |
| 13 | **`quote_terms_and_deposit_flow`** | Integration | `ADR-006`, `FR-SF-011`, `WF-QTE-02`, `06` `chk_quote_terms_accepted` |
| 14 | **`optimistic_lock_409_and_audit_trigger`** | Integration | `FR-AD-017`, `WF-ADM-05`, `06` §7 (7 Triggers), `09` §7.1 |
| 15 | **`cron_constant_time_key_auth`** | Integration | `ADR-008`, `FR-XC-001/002/006/010`, `WF-SYS-01` |
| 16 | **`guest_order_claiming_and_cart_merge`** | Integration + E2E | `ADR-012`, `FR-SF-016`, `FR-XC-012`, `WF-PRV-01` |
| 17 | **`dpdp_anonymization_cron`** | Integration | `ADR-009`, `FR-SF-013`, `WF-PRV-02`, `09` §8.1 |
| 18 | **`design_token_wcag_and_207_fallback`** | Unit + E2E | `ADR-002`, `ADR-005`, `FR-AD-008/010`, `WF-ADM-03` |
| 19 | **`popup_crud_relative_cta_revalidate`** | Integration + E2E | `ADR-002`, `ADR-005`, `FR-AD-018`, `WF-POP-02` |
| 20 | **`popup_trigger_checkout_suppression`** | E2E + axe + Lighthouse | `FR-SF-014`, `BR-10`, `NFR-P-05/06`, `WF-POP-01` |

---

**End of Document `10-TESTING-STRATEGY.md` v1.1.**
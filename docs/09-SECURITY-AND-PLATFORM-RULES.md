# `docs/09-SECURITY-AND-PLATFORM-RULES.md`

**Document:** `docs/09-SECURITY-AND-PLATFORM-RULES.md`
**Project:** Craftique — Single-Vendor E-Commerce (Handcrafted + Custom)
**Version:** 1.2 (Production-Hardened · Proxy Fencing, DPDP Rules 2025, Dual DB Roles & Popup Security)
**Status:** Locked — Foundational Security & Compliance Specification
**Owner:** Shaghaf
**Purpose:** Single source of truth for Craftique's security controls, cryptographic standards, proxy/cookie hardening, input/media sanitization, payment/webhook defenses, database role/trigger enforcement, India DPDP Act & DPDP Rules 2025 compliance, supply-chain gates, and alerting/rotation SLAs. If any service, frontend route, or deployment config weakens a rule in this document, this document wins.

> **Derives from:** `00-DECISION-LOG.md` v2.0 (`ADR-001`–`ADR-012`), `02-REQUIREMENTS.md` v1.2, `03-SYSTEM-ARCHITECTURE.md` v1.0, `04-ACTORS-ROLES-PERMISSIONS.md` v1.3, `05-DOMAIN-MODEL.md` v1.1, `06-DATABASE-SCHEMA.md` v1.2, `07-API-AND-REALTIME-CONTRACTS.md` v1.2, `08-WORKFLOWS.md` v1.1.
>
> **Referenced by:** `10-TESTING-STRATEGY.md`, `ops/CI-CD.md`, `ops/RUNBOOK.md`, `ops/DEPLOYMENT-AND-DEMO.md`, `storefront/STOREFRONT-SPEC.md`, `admin/ADMIN-SPEC.md`, `shared/EMAIL-AND-PDF-SPEC.md`.

---

## 1. Purpose, Scope & Security Posture

### 1.1 Compliance & Threat Standards
Craftique operates under four binding security baselines:
1.  **OWASP Top 10 & ASVS Level 2 Controls:** Defense-in-depth across proxy, API edge, domain service, Redis, and PostgreSQL.
2.  **PCI DSS SAQ-A (Pure Redirect Boundary):** Zero cardholder data touches Craftique servers, logs, or Storefront JavaScript (`ADR-007`).
3.  **India DPDP Act, 2023 & DPDP Rules, 2025 (`G.S.R. 846(E)`):** India data residency (`ADR-009`), 1-year minimum security log retention, encrypted backups, dual breach reporting clocks, and complete PII erasure preserving 8-year tax ledgers.
4.  **Fail-Closed Default:** Whenever Redis, Turnstile, proxy auth, or database pools fail, Craftique rejects sensitive operations (`400`/`403`/`503`) rather than degrading into unguarded execution.

### 1.2 Trust-Zone Threat Model

```mermaid
flowchart TB
    subgraph UNTRUSTED["Untrusted Internet"]
        ATT["Attacker / Bot / Browser"]
        GW["Stripe / Razorpay Webhooks"]
    end

    subgraph EDGE["Vercel Edge — Surface-Fenced Proxies (Next.js >= 15.2.3)"]
        SF["[craftique.com/api/v1/](https://craftique.com/api/v1/)*<br/>Blocks /admin, /system, /webhooks<br/>Strips Internal Headers"]
        AD["[admin.craftique.com/api/v1/](https://admin.craftique.com/api/v1/)*<br/>Blocks /system, /webhooks<br/>Strict CSP + COOP same-origin"]
    end

    subgraph CORE["Railway India Private Network"]
        API["Fastify Security Choke Point<br/>safeEqual(ProxySecret) · Zod .strict() ·<br/>Argon2id Semaphore · Lua Locks"]
        WRK["BullMQ Worker<br/>UUID-Only Payloads · Amount/INR Check"]
        CRON["L3A Native Crons<br/>X-System-API-Key"]
        RD[("Redis 7 (noeviction)<br/>Authenticated Private/TLS")]
        PG[("PostgreSQL 16 (sslmode=require)<br/>craftique_app (No DDL/Trigger Rights)<br/>7 Hardened SQL Triggers")]
    end

    ATT -->|"HTTPS"| SF
    ATT -->|"HTTPS + 2FA"| AD
    ATT -.->|"Direct /v1/* -> 403 Rejected"| API
    GW -->|"Raw Buffer HMAC + IP/EventID"| API
    SF -->|"Trusted Proxy Secret + Verified IP"| API
    AD -->|"Trusted Proxy Secret + Verified IP"| API
    CRON -->|"Private HTTP"| API
    API --> RD
    API --> PG
    WRK --> RD
    WRK --> PG
```

---

## 2. Transport, Proxy, Cookie & HTTP Security Header Rules

### 2.1 Next.js `>= 15.2.3` Floor & Proxy Hardening (`CVE-2025-29927`)
*   **Framework Floor:** Both `apps/storefront` and `apps/admin` must pin **`next >= 15.2.3`** (patching `CVE-2025-29927`). Untrusted incoming `x-middleware-subrequest` headers are stripped at the edge/proxy layer.
*   **Zero Trust in Next.js Middleware (`ADR-011`):** Next.js Middleware is used solely for UX redirects—**never** as an authorization boundary. Fastify enforces every authentication, RBAC, and IDOR check.
*   **Stateless `/api/v1/[...path]` Proxy Rules:**
    1.  **Path Normalization:** Reject any path containing `..`, `%2e`, `%2f`, or `\` with `400`.
    2.  **Header Stripping:** Before forwarding, strip all untrusted client-supplied internal headers: `X-Craftique-Proxy-Secret`, `X-Craftique-Surface`, `X-Craftique-Client-IP`, `X-SSR-Internal-Key`, `X-System-API-Key`, `X-Forwarded-For`, and `x-middleware-subrequest`.
    3.  **Surface Fencing:** Storefront proxy rejects `/admin/*`, `/system/*`, and `/webhooks/*` (`403`); Admin proxy rejects `/system/*` and `/webhooks/*` (`403`). Fastify duplicates this check against `X-Craftique-Surface`.
    4.  **Redirect & Cookie Safety:** Pin upstream exclusively to server env `FASTIFY_INTERNAL_ORIGIN`, pass **`redirect: 'manual'`** on `fetch()` (preventing server-side OAuth redirect following and secret header leakage), forward upstream cookies exclusively via **`headers.getSetCookie()`**, and drop/fail any upstream `Set-Cookie` containing a `Domain=` attribute.
*   **Direct-to-API Rejection:** Fastify rejects direct public internet requests (`403 FORBIDDEN`) on every `/v1/*` route except `/v1/webhooks/*` and `/v1/health`. `X-SSR-Internal-Key` is permitted exclusively on cacheable public `GET` routes and rejected on all mutations.

### 2.2 Host-Only Cookie & Browser Storage Hygiene

| Rule | Mandatory Enforcement |
| :--- | :--- |
| **Host-Only Cookies Only** | Wildcard `Domain=.craftique.com` is permanently banned. Every session cookie uses the `__Host-` prefix (`Secure; Path=/; HttpOnly`). |
| **Signed Guest Session Cookie** | `__Host-craftique_gsid` (`SameSite=Lax`, 7d) is HMAC-SHA256 signed with dedicated `COOKIE_SIGNING_SECRET` (separate from JWT and proxy secrets) to prevent guest cart forging. |
| **OAuth State Cookie** | Google OAuth 2.0 `state` + PKCE verifier cookie uses `HttpOnly; Secure; Path=/; SameSite=Lax; Max-Age=300` (`SameSite=Strict` would drop on cross-site top-level redirect from Google). |
| **L1 vs. L2 CSRF** | L1 mutations verify `X-CSRF-Token` against `craftique_csrf` via `safeEqual()`. L2 mutations require `SameSite=Strict` `__Host-craftique_adm`, `X-Requested-With: XMLHttpRequest`, and strict `Origin: https://admin.craftique.com`. |
| **Browser Storage Hygiene** | `localStorage` is permitted **only** for non-sensitive Creative Popup frequency-cap timestamps. Storing JWTs, CSRF tokens, `GuestAccessToken`s, or PII in `localStorage` or `sessionStorage` is strictly forbidden. |

### 2.3 Production HTTP Security Headers & Strict SAQ-A CSPs

All responses across Storefront, Admin, and API enforce TLS 1.3 and emit:
*   `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`
*   `X-Content-Type-Options: nosniff`
*   `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`
*   `Referrer-Policy: strict-origin-when-cross-origin` (overridden to **`no-referrer`** on `/auth/verify`, `/impersonate`, `/track`, and Admin external reference views)
*   `Cross-Origin-Opener-Policy`: **`same-origin`** on Admin (`admin.craftique.com`); **`same-origin-allow-popups`** on Storefront (`craftique.com`)

| Surface | Content-Security-Policy (Pure PCI DSS SAQ-A — Zero Payment JS) |
| :--- | :--- |
| **Storefront (`craftique.com`)** | `default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' https://cdn.craftique.com data:; font-src 'self'; frame-src https://challenges.cloudflare.com; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none';` |
| **Admin (`admin.craftique.com`)** | `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https://cdn.craftique.com blob: data:; font-src 'self'; connect-src 'self' https://*.r2.cloudflarestorage.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none';` |
| **API (`api.craftique.com`)** | `default-src 'none'; frame-ancestors 'none';` |

---

## 3. Cryptography, Authentication & Session Hardening

### 3.1 Core Cryptographic Primitives & Boot Validation
*   **Fail-Fast Env Boot Guard (`apps/api/src/config/env.ts`):** Fastify and the BullMQ worker validate all required secrets via Zod on startup, asserting **`>= 32` bytes of entropy** for `CRAFTIQUE_PROXY_SECRET`, `SSR_INTERNAL_KEY`, `SYSTEM_CRON_KEY`, `REVALIDATE_SECRET`, `COOKIE_SIGNING_SECRET`, and `TOTP_ENCRYPTION_KEY`. Missing or blank secrets abort process boot immediately (preventing `safeEqual("", "") === true`).
*   **Safe Constant-Time Comparison (`safeEqual`):** Direct calls to `crypto.timingSafeEqual()` throw a `RangeError` on unequal buffer lengths. All secret, HMAC, CSRF, and token-hash checks must use a shared `safeEqual(a, b)` helper that SHA-256 digests both inputs into fixed 32-byte buffers before invoking `crypto.timingSafeEqual()`.
*   **CSPRNG Entropy Floor:** All Magic Links, `GuestAccessToken`s, Refresh Tokens, Impersonation Handoff Codes, and CSRF tokens are minted via `crypto.randomBytes(32)` (256-bit entropy). Admin Backup Codes carry `>= 50` bits of CSPRNG entropy.
*   **Hardcoded `RS256` JWT & Zero-Downtime `kid` Rotation:** JWT verification hardcodes `algorithms: ['RS256']` (explicitly blocking `alg: none` and `HS256` key-confusion attacks) and selects the public key by `kid` from `{ JWT_PUBLIC_KEY_CURRENT, JWT_PUBLIC_KEY_PREVIOUS }`.

### 3.2 Password Hashing, TOTP Encryption & Anti-Enumeration
*   **OWASP Argon2id Floor + OOM Semaphore:** Admin passwords and Backup Codes hash exclusively via Argon2id (`memoryCost: 19456` [19 MiB], `timeCost: 2`, `parallelism: 1`). To prevent memory-exhaustion OOM DoS on starter containers, Argon2id calls run inside an in-process **concurrency semaphore (`max = 4`)**, paired with a global route cap (`20 req/min` across all IPs) on `/v1/admin/login`.
*   **Uniform Anti-Enumeration:**
    *   `/v1/admin/login`: Runs a dummy Argon2id verification against a constant hash when the email is unknown.
    *   `/v1/auth/magic-link`: Always returns a uniform `200 OK` message (`409 ACCOUNT_DELETION_PENDING` is surfaced only *after* verified token/OAuth proof in `/magic-link/verify` or Google callback).
    *   `/v1/orders/lookup`: Runs `safeEqual()` against a dummy 64-char SHA-256 hash when `orderNumber` is absent and returns uniform `404 NOT_FOUND`.
*   **Versioned TOTP Encryption & Replay Guard:**
    *   First-run `/v1/admin/2fa/enroll` stages the new secret in Redis (`totp:enroll:{adminId}`, `EX 600`), persists `totpSecretEncrypted` (`v1:{iv}:{authTag}:{ciphertext}` via AES-256-GCM + `TOTP_ENCRYPTION_KEY`) and 10 Argon2id backup codes *only after* a valid 6-digit confirmation code passes, and permanently locks `/2fa/enroll` to `403 FORBIDDEN` once `totpEnabled === true`.
    *   Every accepted TOTP code writes `SET totp:used:{adminId}:{code} 1 NX EX 90` in Redis to block 30–90s replay attacks.
    *   `/v1/admin/login/verify` and `/v1/admin/login/recovery` share the same atomic `lockout:admin:{ip}:{accountId}` counter (`>= 3` fails = `30m` lockout + immediate `__Host-craftique_adm_pre` cookie wipe). Backup codes consume atomically via `UPDATE "AdminBackupCode" SET "usedAt" = CURRENT_TIMESTAMP(3) WHERE "id" = $1 AND "usedAt" IS NULL` (`rowCount === 1`).
*   **Sliding Idle Admin Session & Break-Glass:** `__Host-craftique_adm` carries a 4-hour absolute cap (zero refresh tokens) backed by Redis `admin:sess:{jti}` (`EX 900`, refreshed on every valid request; `DEL` on logout). Lost 2FA recovery (`cli:admin-recover`) and Admin email changes (`cli:admin-update-email`) exist strictly as Railway private CLI scripts—zero HTTP endpoints.

### 3.3 Zero-URL-Token Handoff Rule (Hash Fragments Only)
Passing tokens or handoff codes in URL query strings (`?token=...`, `?code=...`) leaks credentials into Vercel edge access logs and `Referer` headers.
*   All browser handoff links—Magic Link (`/auth/verify#token=...`), Read-Only Impersonation (`/impersonate#code=...`), and Guest Order Tracking (`/track#order=...&token=...`)—must use **URL hash fragments (`#...`)**, which browsers never transmit in HTTP requests.
*   These three routes execute strictly as **Client Components**, emit `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, and `Referrer-Policy: no-referrer`, strip `window.location.hash` via `history.replaceState` on mount, and submit the value in a `POST` JSON body.
*   Fastify auth middleware rejects any `POST`, `PUT`, or `DELETE` request whose JWT carries `readOnly: true` with `403 FORBIDDEN`.

---

## 4. Input Validation, Injection & DoS Controls

```mermaid
flowchart LR
    REQ["Proxied Request"] --> RID["UUIDv4 X-Request-Id<br/>(Mint Fresh if Invalid)"]
    RID --> CAP["Reject Gzip/Br Client JSON +<br/>10 KB Cap (1 MB Webhooks)"]
    CAP --> PROTO["Proto/Constructor Poisoning Error +<br/>Max JSON Depth (10 / 20)"]
    PROTO --> ZOD["Zod .strict() + Reject HPP<br/>Duplicate Query Params"]
    ZOD --> SAN["Split DOMPurify Profiles /<br/>new URL() Allowlist / Turnstile"]
    SAN --> SVC["Domain Service"]
```

| Control | Exact Enforcement Rule |
| :--- | :--- |
| **Strict Schema & HPP** | Every route validates body, params, and query via `@craftique/shared` Zod `.strict()` schemas. Duplicate query params fail immediately (`400 VALIDATION_ERROR`). |
| **Prototype & Depth Guards** | Fastify enables `onProtoPoisoning: 'error'` and `onConstructorPoisoning: 'error'`. A pre-validation hook rejects JSON nesting deeper than `10` levels on standard `/v1/*` routes (`20` on `/v1/webhooks/*`). |
| **Body Caps & Anti-Gzip-Bomb** | Standard JSON routes enforce a `10 KB` body limit and reject `Content-Encoding: gzip/br/deflate` (`413 PAYLOAD_TOO_LARGE`). Scoped `/v1/webhooks/*` routes allow `1 MB` raw bodies. |
| **ReDoS-Free URL Allowlist** | `CustomRequest.referenceUrl` (`<= 2048` chars) is parsed exclusively via Node.js `new URL()` (never complex regex): requires `protocol === 'https:'`, exact ASCII host in `{drive.google.com, www.dropbox.com, dropbox.com, imgur.com, i.imgur.com}`, and `username === '' && password === '' && port === ''`. Server-side unfurling is banned; Admin UI renders links with `target="_blank" rel="noopener noreferrer nofollow"` + `Referrer-Policy: no-referrer`. |
| **Cloudflare Turnstile** | `/v1/custom-requests` verifies `siteverify` (`3s` timeout, fail closed): `success === true`, `hostname === 'craftique.com'` (prod), and `action === 'custom_request'`. |
| **Split DOMPurify Profiles** | **`POPUP_SANITIZE_PROFILE`:** `ALLOWED_TAGS: ['p', 'br', 'strong', 'em']`, `ALLOWED_ATTR: []`, `ALLOW_DATA_ATTR: false` (blocks `<a>`, `style`, `class`, `svg`, `iframe`).<br/>**`CMS_SANITIZE_PROFILE`:** `ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'ul', 'ol', 'li', 'a', 'h2', 'h3', 'blockquote']`, `ALLOWED_ATTR: ['href', 'rel', 'target']`, `ALLOW_DATA_ATTR: false`, enforcing `https:` or `/` `href` and `rel="noopener noreferrer"`. |
| **Idempotency Replay Guard** | `Idempotency-Key` caches `2xx` responses only (`24h`, never `5xx`). Reusing a key with a mismatched SHA-256 request body hash returns `409 IDEMPOTENCY_CONFLICT`. |
| **`X-Request-Id` Hygiene** | Accepted from incoming headers only when arriving via authenticated proxy AND matching strict UUIDv4 regex; otherwise discarded and replaced with `crypto.randomUUID()`. |

---

## 5. Design Controls, Creative Popups & R2 Media Security

### 5.1 Design Controls, Popups & Cache Revalidation (`ADR-002`, `ADR-005`)
*   **Zero Raw Code:** `ThemeSetting` and `PopupCampaign` reject raw CSS, `<style>`, `<script>`, and `style` attributes. Server-side Zod refinements enforce WCAG 2.1 AA contrast (`>= 4.5:1` text, `>= 3:1` UI controls).
*   **Open-Redirect & Checkout Immunity (`BR-10`):** Popup CTA paths must satisfy `^\/(?!\/)[^\s\\]*$` (blocking `//evil.com`, `https://`, and backslashes). Popup copy strips `<a>` tags (`POPUP_SANITIZE_PROFILE`). `targetRoutesJson.include` rejects `/checkout*` and `/payment*` at Zod validation AND the lazy Storefront Popup Engine hard-suppresses rendering on those routes.
*   **Signed `/api/revalidate` Replay Defense:** Storefront's `POST /api/revalidate` verifies `X-Revalidate-Secret` (`safeEqual`), checks `X-Revalidate-Timestamp` is within `<= 60 seconds` of UTC now, validates tags strictly against `["theme", "popups", "products", "portfolio", "cms"]`, and returns `405` for non-`POST` methods.

### 5.2 Direct-to-R2 Uploads, `4 KB` Magic-Byte & Dimension Defense (`ADR-010`)

```mermaid
sequenceDiagram
    autonumber
    participant AD as Admin Panel (admin.craftique.com)
    participant API as Fastify R2Service
    participant R2 as Private Cloudflare R2 Bucket

    AD->>API: POST /api/v1/admin/media/presign {folder, contentType, sizeBytes <= 10MB}
    API->>API: Mint UUID Key {folder}/{uuid}.{ext} + Sign SigV4 PUT Bound to Exact ContentLength & ContentType
    API-->>AD: {uploadUrl (5m TTL), objectKey, previewUrl}
    AD->>R2: Direct PUT (CORS Locked Strictly to admin.craftique.com)
    AD->>API: Save Product / Portfolio / Popup with objectKey
    API->>R2: GET objectKey (Range: bytes=0-4099 — Max 4 KB in RAM)
    API->>API: Verify Exact Compound Magic Bytes + Parse Pixel Dimensions <= 6000x6000
    alt Valid Signature & Dimensions
        API-->>AD: Persist objectKey -> 200 OK
    else Spoofed File or Pixel-Flood Bomb
        API->>R2: DELETE objectKey Immediately
        API-->>AD: 400 INVALID_MEDIA_SIGNATURE
    end
```

*   **Exact Verified Binary Signatures:** `JPEG` (`FF D8 FF`), `PNG` (`89 50 4E 47 0D 0A 1A 0A`), `WebP` (`RIFF` at byte `0` + `WEBP` at byte `8`), `AVIF` (`ftyp` at byte `4` + brand `avif`/`avis`/`mif1`). Any image exceeding `6000×6000` pixels is rejected to neutralize decompression/pixel-flood bombs.
*   **Edge Delivery & Resize DoS Guard:** The raw R2 bucket stays private (CORS locked strictly to `https://admin.craftique.com` `PUT` only); public assets serve through `cdn.craftique.com` via Cloudflare Image Resizing (or `Content-Disposition: attachment` on raw paths), and `next.config.ts` restricts `deviceSizes` and `imageSizes` to a fixed allowlist.

---

## 6. Payment, Webhook & Financial Integrity Rules (`ADR-007`)

*   **Pure SAQ-A Boundary:** Both Stripe Checkout and Razorpay Payment Links run via hosted browser redirects; zero payment SDKs load in Storefront CSP.
*   **Server-Side INR Pricing:** All subtotals, taxes, packaging fees, and quote splits are computed server-side in PostgreSQL `Decimal(10, 2)` (`INR`). Client-supplied prices are rejected by Zod `.strict()`.
*   **Dual Webhook Verification Rules:**
    *   Signature HMAC is computed strictly over the **untouched raw request `Buffer`** (never re-serialized JSON) and verified via `safeEqual()`.
    *   **Stripe (`/v1/webhooks/stripe`):** Enforces Stripe official egress IP allowlist, `Stripe-Signature` HMAC, `<= 5 minute` timestamp replay tolerance, and persists `event.id` as `WebhookEvent.id` PK.
    *   **Razorpay (`/v1/webhooks/razorpay`):** Enforces route ingress rate limit (+ optional env CIDR allowlist), `X-Razorpay-Signature` HMAC, and persists the **`x-razorpay-event-id`** header as `WebhookEvent.id` PK (preserving idempotency across Razorpay's legitimate 24-hour exponential retries and 7-day Dashboard self-service replays without false timestamp drops).
*   **Worker Amount & Currency Verification:** Before marking any `Payment` `SUCCEEDED`, the BullMQ worker verifies that the webhook's paid minor-unit amount and currency (`INR`) match the PostgreSQL `Payment.amount` row exactly; mismatches abort to `FAILED_DLQ` and trigger an urgent Ops alert.
*   **Dispute Priority & Over-Refund Shield:** `charge.dispute.created` saves `preDisputeStatus` and immediately moves the Order/Quote to `DISPUTED` (halting shipping/production). Cumulative refunds are bounded by PostgreSQL's `trg_prevent_over_refund`.

---

## 7. Database, Redis, BullMQ & PDF Platform Rules

### 7.1 Dual PostgreSQL Roles, Parameterized Queries & 7 SQL Triggers
*   **Least-Privilege Role Separation:**
    *   `craftique_migrator` (`MIGRATION_DATABASE_URL`): Table owner used **exclusively** during Railway's pre-deploy `prisma migrate deploy` step. (`prisma db push` is permanently banned.)
    *   `craftique_app` (`DATABASE_URL`): Runtime credential used by Fastify and Worker granting **DML (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) and sequence `USAGE` only** — zero `DDL`, `ALTER TABLE`, or `DISABLE TRIGGER` permissions, so even a compromised runtime role cannot bypass the 7 SQL triggers.
*   **Transport Encryption:** PostgreSQL enforces `sslmode=require`; Redis runs over authenticated Railway private/TLS transport.
*   **Static SQL Injection Ban:** ESLint/CI permanently bans `Prisma.$queryRawUnsafe`, `Prisma.$executeRawUnsafe`, and `Prisma.raw` across `apps/api`.
*   **Database-Layer Invariant Summary (`06` §7):** `CHECK ("inventoryCount" >= 0)`, `Payment` XOR + single-`SUCCEEDED` partial unique indexes, `chk_quote_terms_accepted`, `trg_prevent_audit_mutation`, `trg_prevent_inventory_history_mutation`, `trg_prevent_quote_revision_mutation`, `trg_protect_webhook_event`, `trg_protect_quote_financials`, `trg_protect_order_snapshots`, `trg_protect_paid_order_items`, and `trg_prevent_over_refund`.

### 7.2 Redis Circuit Breaker, PII-Free BullMQ & Safe React-PDF
*   **Redis `noeviction` & Fail-Closed Circuit Breaker:** Redis enforces `maxmemory-policy noeviction` so locks, `admin:sess:{jti}`, and BullMQ jobs are never silently evicted. Three consecutive timeouts (`> 150ms`) trip the breaker to `OPEN` (returning `503 SERVICE_UNAVAILABLE` on checkout, rate limits, and Admin auth) before probing `HALF_OPEN` after 15 seconds.
*   **PII-Free BullMQ Payloads:** Jobs enqueued into Redis (`webhooks`, `emails`, `refunds`, `maintenance`) carry **UUIDs and operational metadata only** (`{ orderId, quoteId, webhookEventId, requestId }`)—never raw customer names, emails, addresses, tokens, or PDF buffers. Workers hydrate fresh data from PostgreSQL at runtime, with bounded queue retention (`removeOnComplete: 24h`, `removeOnFail: 7d`) so DLQs never retain orphaned PII post-DPDP erasure.
*   **Zero-Puppeteer `@react-pdf/renderer` Guardrails:** Headless browsers are permanently banned (`03` §9.2). On-demand PDF routes (`/orders/:id/receipt`, `/quotes/:id/invoice`) enforce `5 req / min / user`, run inside an API **concurrency semaphore (`max = 2`)**, strip control characters from props, and load static fonts + brand logo locally from disk/bundle (zero outbound network fetches = zero SSRF).

---

## 8. Privacy (DPDP Act & DPDP Rules, 2025), Logging & Email Security

### 8.1 India DPDP Act, 2023 & DPDP Rules, 2025 (`G.S.R. 846(E)`) Compliance
*   **India Residency (`ADR-009`):** PostgreSQL 16, Redis 7, Fastify API, and BullMQ Worker run exclusively inside Railway's India region.
*   **Complete Account Erasure (`WF-PRV-02`):** Synchronous revocation of `jti` + `CustomerRefreshToken`s + hard deletion of `CustomerAddress` rows + Redis cart wipe, followed by nightly `02:00 IST` scrubbing of `Customer` (`email`, `name`, `googleSub = NULL`) and unpaid `CANCELLED` order PII snapshots. Paid/refunded orders retain snapshots strictly for 8-year Indian statutory tax compliance.
*   **Rule 6 — 1-Year Minimum Security Log Retention & Encrypted Backups:** Retain `AuditLog` and access/processing logs for **at least 1 year** (longer where 8-year tax law applies). PostgreSQL runs automated **encrypted daily backups** with documented quarterly restore drills (`ops/RUNBOOK.md`).
*   **Rule 7 & CERT-In — Dual Breach Notification Clocks:**
    *   **CERT-In (IT Act §70B(6)):** Report qualifying cybersecurity incidents to CERT-In within **6 hours** of detection.
    *   **DPDP Rules (Rule 7):** Notify affected customers without delay; submit initial notice to the Data Protection Board without delay and a detailed incident report within **72 hours**.
*   **Rules 9 & 14 — Transparency, Consent & Grievance SLA:** Publish an explicit privacy contact person on `craftique.com/policies`, enforce a **`<= 90`-day grievance resolution SLA**, and present itemized stand-alone consent notices with frictionless withdrawal (`DELETE /api/v1/auth/me`).

### 8.2 Structured Log Hygiene & Resend Denial-of-Wallet Defense
*   **Pino Log Sanitizer:** Every logged field strips `\n`, `\r`, and ANSI escape codes (anti-log-injection), masks PII (`j***@gmail.com`, `+91-*****1234`), and redacts `Authorization`, `Cookie`, `X-Craftique-Proxy-Secret`, `password`, `token`, and `accessToken`.
*   **Transactional Email Security:** Domain DNS enforces **SPF + DKIM + DMARC (`p=reject`)**. Redis caps outbound emails at **`1 / min / email address`** and **`5 / hr / IP`** (Denial-of-Wallet protection). All Resend subjects strip `\r`/`\n` (anti-header-injection), and all dynamic template fields are HTML-escaped.

---

## 9. Supply-Chain, Secrets, Alerting & Key Rotation SLAs

### 9.1 Supply-Chain & CI Build Gates

```mermaid
flowchart LR
    DEV["Local Commit"] --> HUS["Husky Pre-Commit:<br/>gitleaks Secret Scan"]
    HUS --> CI["CI Pipeline:<br/>1. pnpm --frozen-lockfile + .npmrc @craftique/* Scope<br/>2. ESLint Ban: Prisma.*Unsafe & Next.js Prisma Imports<br/>3. pnpm audit --audit-level=high<br/>4. Grep .next/static for sk_live_ · whsec_ · rzp_live_ · PRIVATE KEY"]
    CI -->|"Any Violation"| FAIL["BLOCK MERGE & DEPLOY"]
    CI -->|"Clean"| DEP["Pre-Deploy: craftique_migrator -> prisma migrate deploy"]
```

### 9.2 Environment Variable Isolation Matrix

| Secret / Variable | `storefront` (Server) | `admin` (Server) | `api` + `worker` | Pre-Deploy Only | Client Bundle |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `MIGRATION_DATABASE_URL` (`craftique_migrator`) | ❌ | ❌ | ❌ | ✅ | ❌ |
| `DATABASE_URL` (`craftique_app` — No DDL) | ❌ | ❌ | ✅ | ❌ | ❌ |
| `REDIS_URL`, `TOTP_ENCRYPTION_KEY`, `COOKIE_SIGNING_SECRET` | ❌ | ❌ | ✅ | ❌ | ❌ |
| `JWT_PRIVATE_KEY`, `JWT_PUBLIC_KEY_CURRENT/PREVIOUS` | ❌ | ❌ | ✅ | ❌ | ❌ |
| `STRIPE_*`, `RAZORPAY_*`, `R2_*`, `RESEND_*`, `TURNSTILE_SECRET_KEY`, `GOOGLE_OAUTH_SECRET` | ❌ | ❌ | ✅ | ❌ | ❌ |
| `SYSTEM_CRON_KEY` | ❌ | ❌ | ✅ (+ Cron) | ❌ | ❌ |
| `CRAFTIQUE_PROXY_SECRET` | ✅ | ✅ | ✅ | ❌ | ❌ |
| `SSR_INTERNAL_KEY`, `REVALIDATE_SECRET` | ✅ | ❌ | ✅ | ❌ | ❌ |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `NEXT_PUBLIC_CDN_URL` | ✅ | ✅ (CDN) | ❌ | ❌ | ✅ |

### 9.3 Security Alerting Triggers & Key Rotation SLAs (Handoff to `ops/RUNBOOK.md`)

| Alert Event | Severity | Immediate Operator Action |
| :--- | :---: | :--- |
| `AuditLog.action = SECURITY_IMPERSONATION` | **Info / Audit** | Logged with Admin IP + `requestId`; verify authorized support session. |
| `400 INVALID_MEDIA_SIGNATURE` (Spoofed R2 Upload) | **High** | File already purged from R2; audit Admin session & revoke `admin:sess:{jti}` if unauthorized. |
| `>= 5` Admin 2FA Lockouts in 1 Hour | **High** | Inspect source IPs; verify password wasn't compromised; rotate Admin password if suspicious. |
| `WebhookEvent.status = FAILED_DLQ` or Amount Mismatch | **Critical** | Inspect `lastError` & gateway dashboard; replay only after verifying payment legitimacy. |
| Redis Circuit Breaker `OPEN` (`> 60s`) | **Critical** | Check Railway Redis health & `noeviction` memory ceiling; checkout stays fail-closed until healthy. |

| Secret / Key | Rotation Cadence | Zero-Downtime Rotation Method |
| :--- | :--- | :--- |
| `RS256` JWT Keypair (`kid`) | Every 180 days (or on incident) | Publish new key as `CURRENT`, shift old to `PREVIOUS`, remove `PREVIOUS` after `> 4h`. |
| `TOTP_ENCRYPTION_KEY` | Annually (or on incident) | Re-encrypt `v1:` rows to `v2:` via CLI migration script, then retire `v1` key. |
| `CRAFTIQUE_PROXY_SECRET`, `SYSTEM_CRON_KEY`, `REVALIDATE_SECRET` | Every 90 days | Dual-accept window (`CURRENT` + `PREVIOUS` in Fastify/Next.js) during rollout, then drop `PREVIOUS`. |

---

## 10. Consolidated Platform Rules & OWASP / NFR Traceability Matrix

| Security / Platform Rule | OWASP / Standard | Traces To (`00`–`08`) | Verification Test (`10`) |
| :--- | :--- | :--- | :--- |
| Proxy Secret + Surface Fencing + `next >= 15.2.3` (§2.1) | A01 Broken Access Control | `ADR-001`, `ADR-011`, `03` §4.1 | `proxy_bypass_and_surface_fence` |
| Host-Only `__Host-` Cookies + Zero `localStorage` Tokens (§2.2) | A07 Auth Failures | `ADR-001`, `04` §3, `07` §3.1 | `cookie_isolation_and_csrf` |
| Pure SAQ-A CSP & Strict Security Headers (§2.3) | PCI DSS SAQ-A / A05 | `ADR-007`, `03` §5.2 | `csp_and_security_headers` |
| `RS256` `kid` + Argon2id Semaphore + TOTP Replay + Sliding Session (§3) | A02 / A07 | `ADR-012`, `04` §6.2, `WF-AUTH-02` | `god_mode_2fa_atomic_lockout` |
| Hash-Fragment Handoffs & Read-Only Impersonation (§3.3) | A01 / A09 | `FR-AD-012`, `04` §8.3, `WF-ADM-02` | `impersonation_readonly_audit` |
| Zod `.strict()`, Anti-Gzip, Depth Cap, `new URL()`, Split DOMPurify (§4) | A03 Injection / A10 SSRF | `ADR-003`, `07` §10, `WF-CUS-01` | `custom_url_ssrf_allowlist` |
| Popup Relative CTA `^\/(?!\/)` + Checkout Suppression + `/api/revalidate` (§5.1) | A01 / A03 / `BR-10` | `ADR-002`, `ADR-005`, `WF-POP-01/02` | `popup_trigger_checkout_suppression` |
| SigV4 Bound R2 PUT + `4 KB` Magic-Byte & Dimension Check (§5.2) | A04 Insecure Design | `ADR-010`, `03` §8.1, `WF-ADM-04` | `r2_presign_magic_byte_verification` |
| Raw-Buffer Webhook HMAC (`x-razorpay-event-id`) + Amount/INR Check (§6) | A08 Integrity Failures | `ADR-007`, `07` §8.1, `WF-SYS-02` | `webhook_replay_idempotency_dispute` |
| Dual PG Roles (`craftique_app`) + 7 SQL Triggers + No `$queryRawUnsafe` (§7.1) | A01 / A03 / A09 | `06` §7, `INV-01`–`INV-14` | `optimistic_lock_409_and_audit_trigger` |
| Redis `noeviction` Breaker + PII-Free BullMQ + Safe React-PDF (§7.2) | A04 / A05 / A10 | `ADR-004`, `03` §6.3, `WF-CHK-02` | `stockout_autorefund_and_redis_503` |
| India Residency + DPDP Rules 2025 + Pino Sanitizer + Email Caps (§8) | DPDP 2025 / CERT-In / A09 | `ADR-009`, `FR-SF-013`, `WF-PRV-02` | `dpdp_anonymization_cron` |
| `.npmrc` Scope + `gitleaks` + `.next` Secret Scan + Rotation SLAs (§9) | A06 / A08 Supply Chain | `03` §10.2, `ops/CI-CD.md` | CI Pipeline Gates |

---

**End of Document `09-SECURITY-AND-PLATFORM-RULES.md` v1.2.**
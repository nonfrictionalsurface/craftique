# `docs/07-API-AND-REALTIME-CONTRACTS.md`

**Document:** `docs/07-API-AND-REALTIME-CONTRACTS.md`
**Project:** Craftique — Single-Vendor E-Commerce (Handcrafted + Custom)
**Version:** 1.2 (Reconciled · Same-Origin Proxy, Unified Checkout, 24-Model CRUD, Creative Popups & Strict Zod)
**Status:** Locked — Foundational Integration Contract
**Owner:** Shaghaf
**Purpose:** Definitive REST API, security header, cookie, error envelope, polling realtime, and `@craftique/shared` Zod `.strict()` contract binding `apps/storefront`, `apps/admin`, `apps/api`, and L3 automation. If a frontend screen or backend handler expects a route, header, status code, or field that contradicts this document, this document wins.

> **Derives from:** `00-DECISION-LOG.md` v2.0 (`ADR-001`–`ADR-012`), `02-REQUIREMENTS.md` v1.2, `03-SYSTEM-ARCHITECTURE.md` v1.0, `04-ACTORS-ROLES-PERMISSIONS.md` v1.3, `05-DOMAIN-MODEL.md` v1.1, `06-DATABASE-SCHEMA.md` v1.2.
>
> **Referenced by:** `08-WORKFLOWS.md`, `09-SECURITY-AND-PLATFORM-RULES.md`, `10-TESTING-STRATEGY.md`, `shared/UI-COMPONENTS.md`, `storefront/STOREFRONT-SPEC.md`, `admin/ADMIN-SPEC.md`.

---

## 1. Purpose and Scope

### 1.1 What This Document Owns
*   Same-origin proxy base paths, response envelopes, `ETag` / `If-Match` concurrency formatting, and sort-aware keyset Cursor Pagination.
*   Mandatory security headers (`X-Craftique-Proxy-Secret`, `X-SSR-Internal-Key`, CSRF, `Idempotency-Key`, `X-Request-Id`), `Cache-Control` rules, and body size caps.
*   Canonical Error Envelope, `207 Multi-Status` partial-success contract, and exact HTTP status / sub-error codes.
*   Complete endpoint tables for Auth (`L0`/`L1`/`L2`), Storefront (`L0`/`L1`), Admin (`L2`), and System / Webhooks / Health (`L3`).
*   Stateless polling realtime contract (`15s` checkout lock / `30s` Admin dashboard).
*   Canonical `@craftique/shared` Zod `.strict()` validation schemas aligned 1-to-1 with `06-DATABASE-SCHEMA.md` v1.2 enums.

### 1.2 What This Document Does NOT Cover
*   PostgreSQL schema DDL and SQL triggers (See `06-DATABASE-SCHEMA.md` v1.2).
*   End-to-end user journey orchestration (See `08-WORKFLOWS.md`).
*   UI wireframes and component interaction states (See `storefront/STOREFRONT-SPEC.md` and `admin/ADMIN-SPEC.md`).
*   Infrastructure deployment and runbooks (See `ops/DEPLOYMENT-AND-DEMO.md` and `ops/RUNBOOK.md`).

---

## 2. Global Conventions, Envelopes & Cursor Pagination

### 2.1 Base URLs & Proxy Routing (`03` §4.1)

| Caller | Base Path | Upstream Target | Notes |
| :--- | :--- | :--- | :--- |
| **Storefront Browser (`L0`/`L1`)** | `https://craftique.com/api/v1/*` | `https://api.craftique.com/v1/*` | Thin Next.js HTTP proxy; injects `X-Craftique-Proxy-Secret`, `X-Craftique-Surface: storefront`, `X-Craftique-Client-IP`. |
| **Admin Browser (`L2`)** | `https://admin.craftique.com/api/v1/*` | `https://api.craftique.com/v1/*` | Thin Next.js HTTP proxy; injects `X-Craftique-Proxy-Secret`, `X-Craftique-Surface: admin`, `X-Craftique-Client-IP`. |
| **Storefront SSR (Server)** | `https://api.craftique.com/v1/*` | Direct | Public cacheable `GET`s only; sends `X-SSR-Internal-Key` (never mutates, never carries user cookies). |
| **L3A Private Cron** | `http://api.railway.internal/v1/system/*` | Private Network | Sends constant-time `X-System-API-Key`; rejects public internet & CORS. |
| **L3B Payment Webhooks** | `https://api.craftique.com/v1/webhooks/*` | Public Direct | Scoped `1 MB` raw-body parser + IP/CIDR + HMAC + `< 5m` replay check. |

*   **Content-Type:** `application/json; charset=utf-8` (except direct browser-to-R2 presigned PUTs and `application/pdf` React-PDF streams).
*   **Timestamps:** ISO 8601 UTC with exact millisecond precision (`2026-11-29T03:30:00.000Z`), matching PostgreSQL `@db.Timestamptz(3)`.
*   **Money:** INR decimal strings (`"1499.00"`) serialized from Prisma `Decimal(10, 2)` to eliminate IEEE-754 floating-point drift in JavaScript.
*   **Request Tracing (`X-Request-Id`):** Every response returns a UUID `X-Request-Id` header. UI error banners must display this ID for instant log correlation.

### 2.2 Uniform Response Envelopes

*   **Single Resource (`200` / `201`):**
    ```json
    {
      "data": { "id": "uuid", "..." : "..." }
    }
    ```
*   **Cursor-Paginated List (`200`):**
    ```json
    {
      "data": [ { "id": "uuid" } ],
      "meta": {
        "nextCursor": "eyJjcmVhdGVkQXQiOiIyMDI2LTExLTI5VDAzOjMwOjAwLjAwMFoiLCJpZCI6IjEyMyJ9",
        "hasMore": true,
        "limit": 20
      }
    }
    ```
*   **No Content (`204`):** Empty body (e.g., `DELETE /v1/checkout/lock`, `DELETE /v1/cart/items/:variantId`).

### 2.3 Deterministic Keyset Cursor Pagination

Offset pagination (`?page=2`) is **permanently banned**. Every list endpoint accepts:
*   `limit`: integer `1`–`50` (default `20`).
*   `cursor`: optional opaque `base64url`-encoded JSON tuple matching the active sort key:
    *   Default / `sort=newest`: `{"createdAt":"<ISO .000Z>","id":"<uuid>"}` indexed on `(createdAt, id)`.
    *   `sort=price_asc` / `sort=price_desc` (Catalog): `{"price":"<decimal>","id":"<uuid>"}` so sorting by price never skips or duplicates rows across pages.
*   Malformed or sort-mismatched cursors immediately return `400 VALIDATION_ERROR`.

---

## 3. Security Headers, Cookies, Cache-Control & Boundaries

### 3.1 Host-Only Cookie Catalog

Wildcard `Domain=.craftique.com` cookies are forbidden.

| Cookie Name | Surface | Attributes | Purpose |
| :--- | :--- | :--- | :--- |
| `__Host-craftique_gsid` | `craftique.com` | `HttpOnly; Secure; Path=/; SameSite=Lax; Max-Age=604800` | Signed guest session ID minted on first cart write (`cart:{gsid}`). |
| `__Host-craftique_cus` | `craftique.com` | `HttpOnly; Secure; Path=/; SameSite=Lax` | L1 Customer `RS256` Access JWT (`15m`) + paired `__Host-craftique_cus_rt` (`7d` refresh). |
| `craftique_csrf` | `craftique.com` | `Secure; Path=/; SameSite=Lax` (JS-readable) | Double-submit token echoed by client in `X-CSRF-Token`. |
| `__Host-craftique_adm_pre` | `admin.craftique.com` | `HttpOnly; Secure; Path=/; SameSite=Strict; Max-Age=300` | Signed 5-minute Step 1 password-verified token required for `/admin/login/verify`, `/recovery`, and `/2fa/enroll`. |
| `__Host-craftique_adm` | `admin.craftique.com` | `HttpOnly; Secure; Path=/; SameSite=Strict` | L2 Admin `RS256` JWT (4h cap, no refresh) backed by 15m Redis sliding key `admin:sess:{jti}`. |

### 3.2 Mandatory Request & Response Headers

| Header | Direction | Required On | Behavior |
| :--- | :---: | :--- | :--- |
| `X-Craftique-Proxy-Secret` | Internal Req | All proxied `/v1/*` | Verified via `crypto.timingSafeEqual()`; direct public calls rejected (`403`). |
| `X-SSR-Internal-Key` | Internal Req | Storefront SSR public `GET`s | Bypasses L0 IP rate limit on cacheable public reads only; rejected on mutations. |
| `X-CSRF-Token` | Client Req | L1 mutating (`POST`/`PUT`/`DELETE`) | Must match `craftique_csrf` cookie in constant time. |
| `X-Requested-With` | Client Req | L2 mutating (`/v1/admin/*`) | Must equal `XMLHttpRequest` alongside valid `admin.craftique.com` `Origin`. |
| `Idempotency-Key` | Client Req | `POST /checkout/initiate`, `POST /admin/payments/:paymentId/refund` | UUIDv4 cached in Redis (`24h`). Caches **`2xx` responses only** (`5xx` never cached). Reusing a key with a different SHA-256 request body hash returns `409 IDEMPOTENCY_CONFLICT`. |
| `ETag` / `If-Match` | Res / Req | All 11 Admin-editable resources (`GET` emits `ETag`, `PUT` requires `If-Match`) | Exact `updatedAt` ISO-8601 `.000Z` timestamp. Mismatch returns `409 STALE_DATA` (prevents two-tab overwrites). |
| `Cache-Control` | Res | Public GETs vs. L1/L2 routes | Public catalog/portfolio/theme/popups/cms: `public, s-maxage=60, stale-while-revalidate=30`. All L1/L2/cart/order/quote/admin routes: `private, no-store, max-age=0`. |

*(The 11 Admin-editable resources enforcing `ETag` / `If-Match` are: `Category`, `Product`, `Variant`, `PackagingOption`, `Order`, `CustomRequest`, `Quote`, `ThemeSetting`, `PortfolioItem`, `PopupCampaign`, `CmsPage`.)*

### 3.3 Payload Limits, HPP & Next.js Boundary (`ADR-011`)
*   **Body Size & Anti-Gzip-Bomb:** Standard JSON endpoints enforce a hard `10 KB` limit and reject `Content-Encoding: gzip/br/deflate` on untrusted client requests (`413 PAYLOAD_TOO_LARGE`). Scoped `/v1/webhooks/*` routes permit `1 MB` raw payloads.
*   **HTTP Parameter Pollution (HPP):** Any duplicate query parameter (`?category=a&category=b`) where a primitive is expected fails immediately with `400 VALIDATION_ERROR`.
*   **Next.js Architectural Boundary:** Next.js Server Actions contain **zero** Prisma clients and **zero** DB mutation logic. Every write flows through Fastify `/v1/*`.

---

## 4. Standard Error Envelope & `207 Multi-Status` Contract

### 4.1 Canonical Error Envelope (All `4xx` / `5xx`)

```json
{
  "error": "VALIDATION_ERROR",
  "message": "referenceUrl must be an https:// URL on an allowlisted domain.",
  "requestId": "9f2c1b7a-8e31-4f4e-9a4b-65d902c7e1a2",
  "details": [
    { "field": "referenceUrl", "issue": "Domain not in allowlist" }
  ]
}
```

| HTTP | Error Code(s) | Exact Trigger |
| :---: | :--- | :--- |
| `400` | `VALIDATION_ERROR`, `INVALID_MEDIA_SIGNATURE` | Zod `.strict()` failure, HPP duplicate param, non-allowlisted URL/CTA, invalid Turnstile, or R2 `4 KB` magic-byte mismatch. |
| `401` | `UNAUTHORIZED` | Missing, expired, non-`RS256`, blocklisted (`jti`) JWT, or expired `admin:sess:{jti}` sliding session. |
| `403` | `FORBIDDEN`, `LOCKED_OUT` | Invalid proxy secret, wrong CORS/Origin, non-Admin on `/admin/*`, `readOnly: true` impersonation mutation, or 3 failed 2FA attempts (`IP + Account ID` 30m lock). |
| `404` | `NOT_FOUND` | Missing, soft-deleted, or non-owned (`L1` IDOR-masked) resource. |
| `409` | `ITEM_LOCKED`, `STALE_DATA`, `INVALID_STATE_TRANSITION`, `IDEMPOTENCY_CONFLICT`, `ACCOUNT_DELETION_PENDING`, `CONFLICT` | Redis Lua lock busy, `If-Match` mismatch, illegal FSM move, `Idempotency-Key` payload mismatch, email awaiting nightly DPDP scrub, or active slug collision. |
| `413` | `PAYLOAD_TOO_LARGE` | Body exceeds `10 KB` (or `1 MB` webhook) or disallowed compressed client body. |
| `429` | `RATE_LIMITED` | Sliding-window rate limit or email Denial-of-Wallet cap exceeded (includes `Retry-After` seconds). |
| `500` | `INTERNAL_ERROR` | Unhandled server exception (stack trace never exposed to client). |
| `503` | `SERVICE_UNAVAILABLE` | Redis circuit breaker `OPEN`, Prisma connection pool exhausted, or failed health dependency. |

### 4.2 `207 Multi-Status` Partial Success Contract (NOT an Error)

Returned exclusively by Admin catalog/experience mutations when PostgreSQL commits successfully but Next.js `/api/revalidate` times out or returns non-2xx (`ADR-005`). Admin UI treats `207` as a saved success with a non-blocking warning toast:

```json
{
  "data": { "id": "ACTIVE_THEME", "updatedAt": "2026-11-29T03:30:00.000Z" },
  "meta": {
    "cacheSync": "FAILED",
    "warning": "Saved to database, but instant storefront revalidation failed. Public cache will refresh within 60 seconds."
  }
}
```

---

## 5. Authentication & Session API (`L0` / `L1` / `L2`)

| Method | Route | Actor | Purpose & Side Effects |
| :--- | :--- | :---: | :--- |
| `GET` | `/v1/auth/me` | `L0`/`L1` | Hydrates Customer session `{ customer, readOnly }`; returns `{ data: null }` if unauthenticated (`private, no-store`). |
| `POST` | `/v1/auth/magic-link` | `L0` | Validates email (lowercased), stores `SHA-256(token)` in Redis (`15m`), emails verification link (rate-limited `1/min/email`, `5/hr/IP`). |
| `POST` | `/v1/auth/magic-link/verify` | `L0` | Body `{ token }`. Atomically consumes `magic:{hash}` (`GETDEL`), upserts `Customer(isGuest=false)`, claims guest Orders/CustomRequests, merges guest Redis cart (`__Host-craftique_gsid`) into `cart:{customerId}` (qty capped at 10), and sets `__Host-craftique_cus` + refresh cookie + `craftique_csrf`. |
| `GET` | `/v1/auth/google/start` | `L0` | Generates PKCE `S256` verifier + `state` in 5m `HttpOnly` cookie and redirects to Google OAuth 2.0. |
| `GET` | `/v1/auth/google/callback` | `L0` | Verifies `state` + PKCE, upserts `Customer` with `googleSub`, claims guest orders/requests, merges guest cart, sets L1 cookies. |
| `POST` | `/v1/auth/refresh` | `L1` only | Rotates `CustomerRefreshToken` (`7d`) via `HttpOnly` cookie and mints fresh 15m `RS256` Access JWT. Reuse of a rotated token revokes the entire `tokenFamilyId`. *(L2 Admin has zero refresh tokens.)* |
| `POST` | `/v1/auth/logout` | `L1` | Pushes `jti` to Redis `blocklist:jti:{jti}`, revokes `CustomerRefreshToken`, clears `__Host-craftique_cus` & refresh cookie. |
| `POST` | `/v1/auth/impersonate/exchange` | `L0` (Handoff) | Body `{ code }`. Atomically consumes 30s `impersonate:code:{id}` (`GETDEL`) and sets read-only Storefront `HttpOnly` cookie (`readOnly: true`, 15m TTL). |
| `DELETE` | `/v1/auth/me` | `L1` | Marks `Customer.deletedAt = NOW(3)`, blocklists `jti`, revokes refresh tokens, hard-deletes all `CustomerAddress` rows, clears Redis cart. Nightly cron scrubs remaining PII (`ADR-009`). |
| `GET` | `/v1/admin/me` | `L2` | Hydrates Admin session `{ admin, idleExpiresAt, sessionHardExpiresAt }` and slides `admin:sess:{jti}` TTL to `900s`. |
| `POST` | `/v1/admin/login` | `L0` (Admin) | Step 1: Verifies email + Argon2id password (dummy Argon2id on unknown email). Sets 5m `__Host-craftique_adm_pre` and returns `{ requires2FA: true, totpEnrolled: boolean }`. |
| `POST` | `/v1/admin/2fa/enroll` | Pre-Auth | First-run only (`totpEnabled === false` + valid `__Host-craftique_adm_pre`): returns TOTP QR URI + 10 single-use backup codes (shown once) and enables `totpEnabled = true` upon code confirmation. |
| `POST` | `/v1/admin/login/verify` | Pre-Auth | Step 2: Verifies 6-digit TOTP against `__Host-craftique_adm_pre`. Atomic Redis `INCR` lockout (`IP + Account ID`, 3 fails = 30m `403 LOCKED_OUT`). On success, sets `__Host-craftique_adm` (4h cap) + Redis `admin:sess:{jti}` (`EX 900`). |
| `POST` | `/v1/admin/login/recovery` | Pre-Auth | Consumes one Argon2id-hashed `AdminBackupCode`, writes `AuditLog`, and issues `__Host-craftique_adm` + `admin:sess:{jti}`. |
| `POST` | `/v1/admin/logout` | `L2` | Executes Redis `DEL admin:sess:{jti}` (instant revocation) and clears `__Host-craftique_adm`. |

---

## 6. Storefront API Contracts (`L0` / `L1`)

### 6.1 Public Catalog, Storefront Experience & Creative Popups (`Cache-Control: public, s-maxage=60`)

All public DTOs expand stored R2 `imageKey` / `imageKeys` into `https://cdn.craftique.com/{key}`.

| Method | Route | Query / Notes |
| :--- | :--- | :--- |
| `GET` | `/v1/products` | Cursor-paginated published products. Exact allowed query params: `limit` (`1..50`), `cursor`, `category` (slug), `material` (tag hitting GIN `materialTags`), `sort` (`newest` \| `price_asc` \| `price_desc`). Unknown/duplicate params → `400`. |
| `GET` | `/v1/products/:slug` | Single published product with active `variants`, `handmadeSpecsJson`, expanded `imageUrls`, and category. |
| `GET` | `/v1/categories` | Active categories ordered by `displayOrder`. |
| `GET` | `/v1/packaging-options` | Active packaging upsell options (`id`, `name`, `description`, `price` INR). |
| `GET` | `/v1/portfolio` | Cursor-paginated published masonry portfolio items (`imageUrl`, `linkedProductSlug`). |
| `GET` | `/v1/theme` | Active singleton `ThemeSetting` (`layoutStyle`, `headerVariant`, `heroVariant`, `tokensJson`). |
| `GET` | `/v1/popups/active` | Active, non-deleted `PopupCampaign` rows within current UTC `startsAt`/`endsAt` window, ordered by `priority DESC`. Zero PII, zero DB writes. |
| `GET` | `/v1/cms/:slug` | Published DOMPurify-sanitized CMS page (`about`, `care-guide`, `policies`). |

### 6.2 Redis Cart & Unified Checkout (`L0` / `L1`, `private, no-store`)

*   **`GET /v1/cart`:** Returns current Redis cart items enriched with live PostgreSQL titles/prices, server-calculated INR subtotal, and **`activeLocks: [{ variantId, quantity, expiresAt, remainingSeconds }]`** for the 15-second checkout countdown.
*   **`POST /v1/cart/items`:** Body `{ variantId, quantity }` (`1..10`). Mints `__Host-craftique_gsid` if caller is `L0` without a session cookie. Does **not** acquire an inventory lock.
*   **`PUT /v1/cart/items/:variantId`:** Body `{ quantity }` (`1..10`).
*   **`DELETE /v1/cart/items/:variantId`:** Removes line item (`204 No Content`).
*   **`POST /v1/checkout/initiate` (`Idempotency-Key` required):** Discriminated union supporting all 3 payment types (server computes every INR total):
    *   `kind: "STANDARD_ORDER"`: Reads line items atomically from caller's Redis `cart:{ownerId}`, accepts `{ packagingOptionId?, gateway?, customerEmail?, shippingAddress? | addressId? }`, runs sorted `lock-acquire.lua` (`600s`), creates `PENDING` `Order` + `OrderItem` snapshots + `GuestAccessToken` (if `L0`), calls `PaymentProvider.createCheckout()`, and returns `201 Created`:
        ```json
        {
          "data": {
            "orderId": "uuid",
            "orderNumber": "CRQ-ORD-000042",
            "paymentUrl": "[https://checkout.stripe.com/](https://checkout.stripe.com/)...",
            "gateway": "STRIPE",
            "lockExpiresAt": "2026-11-29T03:40:00.000Z"
          }
        }
        ```
    *   `kind: "QUOTE_DEPOSIT"` or `"QUOTE_FINAL_BALANCE"` (`L1` owner only): Accepts `{ quoteId, gateway? }`, acquires `lock:quote:{quoteId}:{type}` (`SET NX EX 600`), verifies `Quote` state (`ACCEPTED` or `FINAL_PAYMENT_PENDING`), creates hosted checkout for `depositAmount` or `balanceAmount`, and returns `201 Created { quoteId, quoteNumber, paymentUrl, gateway, lockExpiresAt }`.
*   **`DELETE /v1/checkout/lock`:** Body `{ kind, quoteId? }`. Runs owner-verified `lock-release.lua` (standard cart variants) or owner-verified `DEL` on `lock:quote:{quoteId}:{type}`. Returns `204 No Content`.

```mermaid
sequenceDiagram
    autonumber
    actor C as Customer (L0 / L1)
    participant API as Fastify /v1/checkout/initiate
    participant RD as Redis (Lua Engine)
    participant PG as PostgreSQL
    participant GW as Stripe / Razorpay

    C->>API: POST /api/v1/checkout/initiate (Idempotency-Key + kind)
    API->>API: Zod .strict() + Check Idempotency Cache (SHA-256 Body Match)
    alt STANDARD_ORDER
        API->>RD: Read cart:{ownerId} -> Sort variantIds
        API->>PG: Fetch Live Prices, Tax Rate & Inventory Counts
        API->>RD: EVAL lock-acquire.lua (600s TTL, Compensating Rollback on 409)
        API->>PG: Create PENDING Order + OrderItem Snapshots + Payment (INITIATED)
    else QUOTE_DEPOSIT / QUOTE_FINAL_BALANCE (L1 Owner)
        API->>PG: Verify Quote Ownership & Eligible Status
        API->>RD: SET lock:quote:{id}:{type} {customerId} NX EX 600
        API->>PG: Create Payment (INITIATED)
    end
    API->>GW: PaymentProvider.createCheckout(Server INR Amount + Metadata)
    alt Gateway Error
        API->>RD: Compensating Lock Release
        API-->>C: 503 SERVICE_UNAVAILABLE (Not Cached in Idempotency)
    else Success
        API->>RD: Cache 201 Response under idem:{route}:{key} (24h)
        API-->>C: 201 Created {orderId/quoteId, number, paymentUrl, gateway, lockExpiresAt}
    end
```

### 6.3 Orders, Guest Lookup, Saved Addresses & Receipts

| Method | Route | Actor | Purpose & Contract Notes |
| :--- | :--- | :---: | :--- |
| `POST` | `/v1/orders/lookup` | `L0`/`L1` | Body `{ orderNumber, accessToken }` (never query string). Constant-time SHA-256 check against `GuestAccessToken`. Returns `{ orderNumber, status, trackingNumber, carrierName, totalAmount, createdAt, items }` only (no street address or gateway IDs). |
| `GET` | `/v1/orders` | `L1` | Cursor-paginated own orders (`WHERE customerId = jwt.sub`). |
| `GET` | `/v1/orders/:id` | `L1` | Own order detail including snapshots, items, payments, tracking (`404` if not owner). |
| `POST` | `/v1/orders/:id/cancel` | `L1` | Pre-shipment cancel only when `status === 'PAID'` AND `trackingNumber IS NULL`. Triggers gateway refund (`RefundReason.CUSTOMER_CANCELLED`) and transitions order to `REFUNDED`. |
| `GET` | `/v1/orders/:id/receipt` | `L1` | Streams `application/pdf` generated via `@react-pdf/renderer` (zero Puppeteer). |
| `GET` | `/v1/addresses` | `L1` | Lists own `CustomerAddress` records. |
| `POST` | `/v1/addresses` | `L1` | Creates saved address (setting `isDefault: true` clears prior default atomically). |
| `PUT` | `/v1/addresses/:id` | `L1` | Updates own saved address (`404` if not owner). |
| `DELETE` | `/v1/addresses/:id` | `L1` | Hard-deletes own saved address (`204 No Content`). |

### 6.4 Custom Commissions & Quotes

| Method | Route | Actor | Purpose & Contract Notes |
| :--- | :--- | :---: | :--- |
| `POST` | `/v1/custom-requests` | `L0`/`L1` | Requires valid `turnstileToken`, `referenceUrl` (`https://` on `drive.google.com`, `dropbox.com`, `imgur.com`, `<= 2048` chars), `description`, optional `portfolioItemId`, and `customerEmail`/`customerName` (required when `L0`). Rate-limited `3/hr/IP`. |
| `GET` | `/v1/custom-requests` | `L1` | Cursor-paginated own custom requests with active quote summaries. |
| `PUT` | `/v1/custom-requests/:id` | `L1` | Updates `referenceUrl` / `description` strictly when `status === 'NEEDS_INFO'`; transitions back to `UNDER_REVIEW`. |
| `GET` | `/v1/quotes/:id` | `L1` | Own quote detail with tax breakdown (`subtotalAmount`, `taxRateLocked`, `taxAmount`, `totalAmount`, `depositAmount`, `balanceAmount`), `revisions`, and `expiresAt`. |
| `POST` | `/v1/quotes/:id/request-revision` | `L1` | Body `{ reason, requestedChanges? }`. Valid only in `QUOTED`; transitions quote to `REVISION_REQUESTED` without changing amounts. |
| `POST` | `/v1/quotes/:id/accept` | `L1` | Body `{ acceptedNonRefundableTerms: true }` (strictly literal `true`). Valid only in `QUOTED`; stamps `acceptedAt`, sets `expiresAt = +48h`, transitions to `ACCEPTED`. |
| `GET` | `/v1/quotes/:id/invoice` | `L1` | Streams `application/pdf` quote/deposit/final invoice generated via `@react-pdf/renderer`. |

---

## 7. Admin API Contracts (`L2` — `admin.craftique.com`)

Every `PUT` route below requires `If-Match` matching the record's `ETag` (`updatedAt` `.000Z`). Every mutating Admin action writes an immutable `AuditLog` entry. Catalog, Portfolio, Theme, Popup, and CMS mutations trigger Next.js On-Demand Revalidation (`200` on sync success, `207 Multi-Status` on revalidation fallback).

### 7.1 Dashboard, Audit Logs & R2 Media Presign

| Method | Route | Purpose & Contract Notes |
| :--- | :--- | :--- |
| `GET` | `/v1/admin/dashboard` | Polled every 30s. Returns `{ revenueTodayInr, pendingOrdersCount, activeQuotesCount, lowStockVariants, disputedOrdersCount, disputedQuotesCount }`. |
| `GET` | `/v1/admin/audit-logs` | Cursor-paginated immutable `AuditLog` viewer filterable by `action`, `entityType`, `from`, `to`. |
| `POST` | `/v1/admin/media/presign` | Body `{ folder: "products" \| "portfolio" \| "popups", contentType, sizeBytes }`. Mints server-side UUID key `{folder}/{uuid}.{ext}` (never uses raw client filename). Returns `{ uploadUrl (5m SigV4 PUT), objectKey, previewUrl }`. Persisting `objectKey` on any entity triggers Fastify's `4 KB` R2 magic-byte check (`400 INVALID_MEDIA_SIGNATURE` + immediate R2 delete on spoof). |

### 7.2 Catalog, Categories, Variants, Inventory & Packaging

| Method | Route | Purpose & Contract Notes |
| :--- | :--- | :--- |
| `GET` / `POST` | `/v1/admin/categories` | Cursor list / Create category (revalidates `products`). |
| `PUT` / `DELETE` | `/v1/admin/categories/:id` | Update (`If-Match`) / Soft-delete category. |
| `GET` / `POST` | `/v1/admin/products` | Cursor list / Create product with `materialTags`, `handmadeSpecsJson`, and verified R2 `imageKeys`. |
| `GET` / `PUT` / `DELETE` | `/v1/admin/products/:id` | Detail (emits `ETag`) / Update (`If-Match`) / Soft-delete (frees slug for reuse via partial unique index). |
| `POST` | `/v1/admin/products/bulk-action` | Body `{ ids: uuid[], action: "PUBLISH" \| "UNPUBLISH" \| "SOFT_DELETE" }` (max 50 IDs). |
| `POST` / `PUT` / `DELETE` | `/v1/admin/products/:id/variants` (`/variants/:vid`) | Create / Update (`If-Match`) / Soft-delete variant. |
| `PUT` | `/v1/admin/variants/:id/inventory` | Body `{ newCount, reason: "MANUAL_ADJUST" \| "RESTOCK", note? }` (`If-Match`). Updates `Variant` and appends `InventoryHistory` atomically. |
| `GET` / `POST` / `PUT` / `DELETE` | `/v1/admin/packaging-options` (`/:id`) | Full CRUD + soft-delete for Eco / Luxury packaging upsells (`If-Match` on `PUT`). |

### 7.3 Orders, Refunds & Custom Commissions

| Method | Route | Purpose & Contract Notes |
| :--- | :--- | :--- |
| `GET` / `GET` | `/v1/admin/orders` & `/v1/admin/orders/:id` | Cursor list (filterable by `status`) / Detail with `ETag`, payments, refunds, and items. |
| `PUT` | `/v1/admin/orders/:id/status` | Body `{ status, trackingNumber?, carrierName? }` (`If-Match`). Enforces `Order` FSM; blocks shipping `DISPUTED` orders without override flag. |
| `GET` | `/v1/admin/orders/:id/packing-slip` | Streams React-PDF printable order receipt / packing slip. |
| `POST` | `/v1/admin/payments/:paymentId/refund` | **`Idempotency-Key` required.** Body `{ amount, reason: "ADMIN_MANUAL" \| "CUSTOMER_CANCELLED" }`. Unified manual refund across Orders and Quotes; guarded by PG `trg_prevent_over_refund`. |
| `GET` / `GET` | `/v1/admin/custom-requests` (`/:id`) | Cursor-paginated Custom Inbox (filterable by `status`) / Detail (`ETag`). |
| `PUT` | `/v1/admin/custom-requests/:id/status` | Body `{ status: "UNDER_REVIEW" \| "NEEDS_INFO" \| "REJECTED", adminNote? }` (`If-Match`). Triggers `NEEDS_INFO` email with 1-click Magic Link. |
| `GET` / `POST` | `/v1/admin/quotes` | Cursor list / Generate Quote: body `{ requestId, subtotalAmount, taxRateLocked, depositPct }` (`10..100`). Server computes `taxAmount`, `totalAmount`, `depositAmount`, `balanceAmount`, sets `expiresAt = +48h`, emails buyer. |
| `GET` | `/v1/admin/quotes/:id` & `/:id/invoice` | Quote detail (`ETag`) & React-PDF printable quote invoice. |
| `POST` | `/v1/admin/quotes/:id/revise` | Body `{ subtotalAmount, depositPct, reason }` (`If-Match`). Valid only in `QUOTED` / `REVISION_REQUESTED`. Reuses immutable `taxRateLocked`, computes exact INR math server-side, appends `QuoteRevision`, resets `expiresAt = +48h`, moves to `QUOTED`. |
| `PUT` | `/v1/admin/quotes/:id/status` | Body `{ status: "IN_PRODUCTION" \| "COMPLETED", trackingNumber?, carrierName? }` (`If-Match`). |
| `POST` | `/v1/admin/quotes/:id/final-invoice` | Transitions `IN_PRODUCTION → FINAL_PAYMENT_PENDING` (`If-Match`) and emails final balance link. |

### 7.4 Storefront Design Studio, Creative Popups, Portfolio, CMS & Customers

| Method | Route | Revalidation Tag | Purpose & Contract Notes |
| :--- | :--- | :---: | :--- |
| `GET` / `PUT` | `/v1/admin/theme` | `theme` | Fetches (`ETag`) / Updates singleton `ThemeSetting` (`If-Match`). Validates WCAG 2.1 AA contrast (`>= 4.5:1` text, `>= 3:1` UI) and zero raw CSS/HTML. |
| `GET` / `POST` | `/v1/admin/popups` | `popups` | Cursor list / Create `PopupCampaign` (DOMPurify on `bodyHtml`, relative-only CTA path `^\/(?!\/)`, WCAG contrast check, `4 KB` R2 magic-byte check if `imageKey` provided). |
| `GET` / `PUT` / `DELETE` | `/v1/admin/popups/:id` | `popups` | Detail (`ETag`) / Update (`If-Match`) / Soft-delete campaign. |
| `GET` / `POST` / `PUT` / `DELETE` | `/v1/admin/portfolio` (`/:id`) | `portfolio` | Full CRUD + soft-delete for masonry Portfolio items (`4 KB` R2 magic-byte check, `If-Match` on `PUT`). |
| `GET` / `POST` / `PUT` / `DELETE` | `/v1/admin/cms` (`/:id`) | `cms` | Full CRUD + soft-delete for Tiptap CMS pages (DOMPurify server-side, `If-Match` on `PUT`). |
| `GET` | `/v1/admin/customers` | — | Cursor-paginated Customer list (filterable by `isGuest`, `deletedAt`). |
| `POST` | `/v1/admin/impersonate` | — | Body `{ customerId }`. Writes `AuditLog (SECURITY_IMPERSONATION)`, stores 30s single-use code in Redis, returns `{ handoffCode, storefrontPath: "/impersonate" }`. |
| `POST` | `/v1/admin/customers/:id/anonymize` | — | Audited DPDP force-anonymization (`AuditLog: ADMIN_FORCE_ANONYMIZE`). Synchronously revokes tokens & wipes `CustomerAddress` rows; schedules nightly PII scrub. |

---

## 8. System, Webhook & Health Contracts (`L3`)

### 8.1 Dual Payment Webhooks (`L3B` — Ack+Queue `< 100ms`)

*   **`POST /v1/webhooks/stripe`**: Verifies Stripe egress IP allowlist, `Stripe-Signature` HMAC (`crypto.timingSafeEqual()`), and timestamp `< 5 minutes`.
*   **`POST /v1/webhooks/razorpay`**: Verifies rate limit (+ optional env CIDR allowlist), `X-Razorpay-Signature` HMAC (`crypto.timingSafeEqual()`), and event timestamp `< 5 minutes`.

```mermaid
sequenceDiagram
    autonumber
    participant GW as Stripe / Razorpay
    participant API as Fastify /v1/webhooks/:gw<br/>(1 MB Raw Body Scope)
    participant PG as PostgreSQL (WebhookEvent)
    participant Q as Redis BullMQ
    participant WRK as Co-located Worker

    GW->>API: POST Signed Event
    API->>API: IP / CIDR Check -> timingSafeEqual(HMAC) -> Replay < 5m
    API->>PG: INSERT INTO WebhookEvent (id, gateway, eventType) ON CONFLICT DO NOTHING
    alt Duplicate Event ID
        API-->>GW: 200 OK (Idempotent No-Op)
    else New Event ID
        API->>Q: Enqueue Normalized Job (5x Backoff -> DLQ)
        API-->>GW: 200 OK (Ack < 100ms)
        WRK->>PG: Execute Order Stock Decrement / Auto-Refund / Quote Update / DISPUTED Override
    end
```

### 8.2 Private Network Cron Jobs (`L3A` — Constant-Time `X-System-API-Key`)

| Method | Route | Schedule | Behavior |
| :--- | :--- | :--- | :--- |
| `POST` | `/v1/system/cron/expire-quotes` | Hourly (`0 * * * *`) | Transitions `QUOTED` and `ACCEPTED` quotes past `expiresAt` to `EXPIRED`. |
| `POST` | `/v1/system/cron/abandoned-checkouts` | Hourly (`15 * * * *`) | (1) Cancels `PENDING` orders `> 30m` old; (2) sends 1 reminder email for `CANCELLED` orders `> 24h` old where `abandonedEmailSentAt IS NULL` and stamps `abandonedEmailSentAt = NOW(3)`. |
| `POST` | `/v1/system/cron/anonymize-customers` | Nightly (`0 2 * * *` IST) | Scrubs `Customer` (`email`, `name`, `googleSub = NULL`) and unpaid `CANCELLED` order PII snapshots for soft-deleted customers (`deletedAt IS NOT NULL`). |
| `POST` | `/v1/system/cron/cleanup-r2` | Weekly (`0 3 * * 0` IST) | Lists R2 objects `> 24h` old unreferenced across all active and soft-deleted `Product.imageKeys`, `PortfolioItem.imageKey`, and `PopupCampaign.imageKey`, and deletes orphans. |

### 8.3 Revalidation & Health Endpoints

*   **Storefront Internal Revalidation (`POST https://craftique.com/api/revalidate`):** Called by Fastify with `X-Revalidate-Secret` (constant-time verified) and `{ tags: ["theme" | "popups" | "products" | "portfolio" | "cms"] }`. Failure degrades Fastify's Admin response cleanly to `207 Multi-Status`.
*   **Health Check (`GET /v1/health`):** Public unauthenticated probe checking PostgreSQL (`SELECT 1`) and Redis (`PING`). Returns `200 OK { data: { status: "ok" } }` when healthy or `503 SERVICE_UNAVAILABLE { error: "SERVICE_UNAVAILABLE", message: "Dependency degraded", requestId }` if either is down.

---

## 9. Stateless Realtime Strategy (Polling — `ADR-011`)

WebSockets are intentionally excluded in Phase 1 to keep the API stateless and free-tier friendly:

| Surface | Polled Route | Cadence | Purpose |
| :--- | :--- | :---: | :--- |
| **Storefront Checkout Page** | `GET /api/v1/cart` | Every `15 seconds` | Refreshes `activeLocks[].remainingSeconds` countdown and detects expired locks. |
| **Admin Dashboard** | `GET /api/v1/admin/dashboard` | Every `30 seconds` | Refreshes daily INR revenue, new orders, active quotes, low-stock items, and `DISPUTED` alerts. |

---

## 10. Canonical Zod `.strict()` Schemas (`packages/shared`)

All schemas live in `@craftique/shared`, are enforced at Fastify's request boundary, and match `06-DATABASE-SCHEMA.md` v1.2 enums verbatim.

```typescript
import { z } from "zod";

const ALLOWED_REFERENCE_HOSTS = new Set([
  "drive.google.com",
  "[www.dropbox.com](https://www.dropbox.com)",
  "dropbox.com",
  "imgur.com",
  "i.imgur.com",
]);

const HexColorSchema = z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Must be a 6-digit hex color");

// Rejects protocol-relative //evil.com, backslashes, and external URLs
const RelativeStorefrontPathSchema = z
  .string()
  .min(1)
  .max(200)
  .regex(/^\/(?!\/)[^\s\\]*$/, "Must be a relative Storefront path starting with a single '/'");

// 1. Custom Commission Request (ReDoS-free new URL() allowlist, zero files)
export const CustomRequestSchema = z.object({
  referenceUrl: z
    .string()
    .max(2048)
    .refine((val) => {
      try {
        const parsed = new URL(val);
        return parsed.protocol === "https:" && ALLOWED_REFERENCE_HOSTS.has(parsed.hostname.toLowerCase());
      } catch {
        return false;
      }
    }, "Must be an https:// URL from Google Drive, Dropbox, or Imgur"),
  description: z.string().trim().min(10).max(2000),
  portfolioItemId: z.string().uuid().optional(),
  customerEmail: z.string().trim().toLowerCase().email().max(320).optional(),
  customerName: z.string().trim().min(2).max(120).optional(),
  turnstileToken: z.string().min(1),
  file: z.undefined(),
}).strict();

// 2. Unified Checkout Initiate (Server calculates all INR prices & taxes)
const ShippingAddressInputSchema = z.object({
  recipientName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(8).max(20),
  line1: z.string().trim().min(4).max(200),
  line2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80),
  postalCode: z.string().trim().min(4).max(20),
  country: z.literal("IN").default("IN"),
}).strict();

export const CheckoutInitiateSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("STANDARD_ORDER"),
    packagingOptionId: z.string().uuid().optional(),
    gateway: z.enum(["STRIPE", "RAZORPAY"]).optional(),
    addressId: z.string().uuid().optional(),
    customerEmail: z.string().trim().toLowerCase().email().max(320).optional(),
    shippingAddress: ShippingAddressInputSchema.optional(),
  }).strict(),
  z.object({
    kind: z.literal("QUOTE_DEPOSIT"),
    quoteId: z.string().uuid(),
    gateway: z.enum(["STRIPE", "RAZORPAY"]).optional(),
  }).strict(),
  z.object({
    kind: z.literal("QUOTE_FINAL_BALANCE"),
    quoteId: z.string().uuid(),
    gateway: z.enum(["STRIPE", "RAZORPAY"]).optional(),
  }).strict(),
]);

export const CheckoutLockReleaseSchema = z.object({
  kind: z.enum(["STANDARD_ORDER", "QUOTE_DEPOSIT", "QUOTE_FINAL_BALANCE"]),
  quoteId: z.string().uuid().optional(),
}).strict();

// 3. Structured Store Design Settings (Zero raw CSS/HTML; WCAG AA checked in refinement)
export const ThemeSettingSchema = z.object({
  layoutStyle: z.enum(["CLASSIC", "MINIMAL", "GRID"]),
  headerVariant: z.enum(["CENTERED", "SPLIT", "MINIMAL"]),
  heroVariant: z.enum(["FULL_BLEED", "EDITORIAL_SPLIT", "TYPOGRAPHIC"]),
  tokensJson: z.object({
    primaryColor: HexColorSchema,
    secondaryColor: HexColorSchema,
    surfaceColor: HexColorSchema,
    textColor: HexColorSchema,
    mutedColor: HexColorSchema,
    borderColor: HexColorSchema,
    accentColor: HexColorSchema,
    displayFont: z.enum(["Playfair Display", "Inter", "Roboto"]),
    bodyFont: z.enum(["Inter", "Roboto", "Playfair Display"]),
    radiusScale: z.enum(["SHARP", "SOFT", "PILL"]),
    elevationStyle: z.enum(["FLAT", "SUBTLE", "EDITORIAL"]),
  }).strict(),
}).strict();

// 4. Admin Creative Popup Campaign (Zero raw CSS/HTML, relative CTAs, checkout-safe)
export const PopupCampaignSchema = z.object({
  name: z.string().trim().min(2).max(100),
  archetype: z.enum([
    "SPLIT_EDITORIAL_MODAL",
    "FULL_BLEED_SPOTLIGHT",
    "FLOATING_CORNER_CARD",
    "COUNTDOWN_DROP_REVEAL",
    "ANNOUNCEMENT_RIBBON",
    "CUSTOM_COMMISSION_PROMPT",
  ]),
  motionPreset: z.enum(["FADE_SCALE", "SLIDE_UP", "CURTAIN_REVEAL", "BLUR_GLASS", "SPRING_CARD"]),
  headline: z.string().trim().min(3).max(140),
  bodyHtml: z.string().trim().min(1).max(1500), // Sanitized server-side via isomorphic-dompurify
  badgeText: z.string().trim().max(40).optional(),
  imageKey: z.string().regex(/^popups\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|avif)$/i).optional(),
  primaryCtaLabel: z.string().trim().min(1).max(50),
  primaryCtaPath: RelativeStorefrontPathSchema,
  secondaryCtaLabel: z.string().trim().min(1).max(50).optional(),
  secondaryCtaPath: RelativeStorefrontPathSchema.optional(),
  styleTokensJson: z.object({
    surfaceColor: HexColorSchema,
    textColor: HexColorSchema,
    accentColor: HexColorSchema,
    backdropBlur: z.enum(["NONE", "SUBTLE", "HEAVY"]),
    radiusScale: z.enum(["SHARP", "SOFT", "PILL"]),
  }).strict(),
  triggerRulesJson: z.object({
    type: z.enum(["LANDING", "DELAY_SECONDS", "SCROLL_PERCENT", "EXIT_INTENT"]),
    value: z.number().int().min(0).max(300).optional(),
    countdownTargetUtc: z.string().datetime().optional(),
  }).strict(),
  targetRoutesJson: z.object({
    include: z.array(RelativeStorefrontPathSchema).min(1).max(20),
    exclude: z.array(RelativeStorefrontPathSchema).max(20).default([]),
  }).strict().refine(
    (r) => r.include.every((p) => !p.startsWith("/checkout") && !p.startsWith("/payment")),
    "Popups cannot target /checkout or /payment routes"
  ),
  audience: z.enum(["ALL", "GUEST_ONLY", "REGISTERED_ONLY"]),
  frequencyCap: z.enum(["ONCE_PER_SESSION", "ONCE_EVERY_N_DAYS", "ONCE_EVER"]),
  frequencyDays: z.number().int().min(1).max(90).optional(),
  priority: z.number().int().min(0).max(1000),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  isActive: z.boolean(),
}).strict().refine(
  (d) => !d.startsAt || !d.endsAt || new Date(d.endsAt) > new Date(d.startsAt),
  { message: "endsAt must be strictly after startsAt", path: ["endsAt"] }
);

// 5. Admin Quote Generation & Revision (Server computes tax, total, deposit & balance)
export const QuoteCreateSchema = z.object({
  requestId: z.string().uuid(),
  subtotalAmount: z.string().regex(/^\d{1,8}(\.\d{1,2})?$/),
  taxRateLocked: z.string().regex(/^\d{1,2}(\.\d{1,2})?$/),
  depositPct: z.number().int().min(10).max(100),
}).strict();

export const QuoteReviseSchema = z.object({
  subtotalAmount: z.string().regex(/^\d{1,8}(\.\d{1,2})?$/),
  depositPct: z.number().int().min(10).max(100),
  reason: z.string().trim().min(5).max(1000),
}).strict();

// 6. R2 Presign Request (Server generates UUID key; never trusts raw client filename)
export const MediaPresignSchema = z.object({
  folder: z.enum(["products", "portfolio", "popups"]),
  contentType: z.enum(["image/jpeg", "image/png", "image/webp", "image/avif"]),
  sizeBytes: z.number().int().min(1).max(10 * 1024 * 1024),
}).strict();
```

---

## 11. Traceability Matrix

| API Contract Element | Traces To (`00`, `02`, `03`, `04`, `06`) |
| :--- | :--- |
| Same-Origin Proxy & `__Host-` Cookies (§2.1, §3.1) | `ADR-001`, `ADR-011`, `03` §4.1, `04` §3 |
| Sort-Aware Keyset Cursor Pagination & `X-Request-Id` (§2.2–§2.3) | `FR-XC-013`, `06` §6 |
| `Idempotency-Key` (2xx-only + SHA-256 hash) & `If-Match` / `ETag` (§3.2) | `ADR-007`, `FR-XC-004`, `FR-AD-017`, `06` §2 |
| `207 Multi-Status` Partial-Success Fallback (§4.2, §8.3) | `ADR-005`, `FR-AD-010` |
| L1 Magic Link / OAuth PKCE / Refresh Rotation / Cart Merge (§5) | `ADR-012`, `FR-SF-016`, `FR-XC-012`, `04` §6.1 |
| L2 Pre-Auth 2FA / Sliding Idle Session / Atomic Lockout (§5) | `ADR-001`, `ADR-012`, `FR-AD-011`, `04` §6.2 |
| Unified Lua Checkout & Owner-Verified Lock Release (§6.2) | `ADR-004`, `FR-SF-003`, `FR-SF-015`, `FR-SF-020` |
| Body-Token `POST /orders/lookup` & React-PDF Receipts (§6.3) | `FR-SF-012`, `FR-SF-019`, `04` §5, `09` §4.5 |
| Custom Request `new URL()` Allowlist & Tax-Locked Quotes (§6.4, §7.3, §10) | `ADR-003`, `ADR-006`, `FR-SF-009`, `FR-SF-011`, `FR-AD-007` |
| Structured Design Studio & Creative Popup CRUD (`^\/(?!\/)`) (§7.4, §10) | `ADR-002`, `FR-SF-014`, `FR-AD-008`, `FR-AD-018`, `BR-10` |
| R2 UUID Presign + `4 KB` Magic-Byte Verification (§7.1, §10) | `ADR-010`, `FR-AD-013`, `03` §8.1 |
| Dual Ack+Queue Webhooks & 4 Private L3 Crons (§8) | `ADR-007`, `ADR-008`, `ADR-009`, `FR-XC-001`–`010` |

---

**End of Document `07-API-AND-REALTIME-CONTRACTS.md` v1.2.**
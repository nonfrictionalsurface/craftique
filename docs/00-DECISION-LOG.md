# `docs/00-DECISION-LOG.md`

**Document:** `docs/00-DECISION-LOG.md`
**Project:** Craftique — Single-Vendor E-Commerce (Handcrafted + Custom)
**Version:** 2.0 (Relocated to Root · ADR-010 to ADR-012 Added)
**Status:** Locked — Root Architectural Governance
**Owner:** Shaghaf
**Purpose:** Single source of truth for every Architecture Decision Record (ADR) in Craftique. Every structural, security, storage, and commerce decision is locked here with its context, decision, and trade-offs. If any downstream doc or code contradicts a locked ADR, the ADR wins until formally amended via `01-PLAN-AND-SCOPE.md` §12.

> **Relocated from:** `03-DECISION-LOG.md` (moved to `00` so `03-SYSTEM-ARCHITECTURE.md` owns system topology).
> **Referenced by:** All documents (`01` through Wave 4) and all source code.

---

## 1. Purpose & Format

Each **ADR (Architecture Decision Record)** locks one foundational decision:
*   **Context:** The business, security, or technical constraint.
*   **Decision:** The chosen architecture or rule.
*   **Consequences:** What becomes simpler, what becomes harder, and the mandatory mitigations.

Once marked **LOCKED**, modifying an ADR requires a formal scope change under `01-PLAN-AND-SCOPE.md` §12.

---

## 2. ADR Index

| ID | Title | Status | Impact | Primary Surface |
| :--- | :--- | :---: | :---: | :--- |
| **ADR-001** | Single "God Mode" Admin (No RBAC) | LOCKED | High | Admin / API |
| **ADR-002** | No CSS/HTML Injection (Structured Design Tokens) | LOCKED | High | Admin / Storefront |
| **ADR-003** | External Reference URLs Only (No Customer File Uploads) | LOCKED | Medium | Storefront / API |
| **ADR-004** | Redis Inventory Lock + PostgreSQL Failsafe for 1-of-1 Stock | LOCKED | High | API / Redis / DB |
| **ADR-005** | Next.js On-Demand Cache Revalidation (`207` Fallback) | LOCKED | Medium | API / Storefront |
| **ADR-006** | Hybrid Commerce Separation (Standard Orders vs. Custom Commissions) | LOCKED | High | Full Stack |
| **ADR-007** | Payment Abstraction Layer & Ack+Queue Idempotent Webhooks | LOCKED | High | API / Worker |
| **ADR-008** | L3 System Actor via Internal API Keys & Webhook Signatures | LOCKED | High | API / Cron |
| **ADR-009** | DPDP PII Anonymization & Soft-Delete Strategy | LOCKED | Medium | DB / Cron |
| **ADR-010** | Direct-to-R2 Presigned Uploads for Admin Media | LOCKED | High | Admin / API / R2 |
| **ADR-011** | Zero Business Logic / Mutations in Next.js + Polling Realtime | LOCKED | High | Storefront / Admin / API |
| **ADR-012** | Custom JWT (`RS256`) + Argon2id + TOTP Auth Standardization | LOCKED | High | Full Stack |

---

## 3. ADR-001: Single "God Mode" Admin (No RBAC)

**Context:**
Craftique is operated by a single artisan/owner. Implementing multi-role RBAC (Fulfilment, Designer, Support) adds schema, UI, and testing complexity with zero Phase 1 value.

**Decision:**
Phase 1 supports exactly **one** `Admin` account with full access to catalog, orders, custom commissions, PII, audit logs, and theme settings. No admin sub-roles exist in Phase 1.

**Consequences:**
*   **Positive:** Minimal permission surface; streamlined single-operator dashboard.
*   **Negative:** Single point of failure if credentials or sessions are compromised.
*   **Mandatory Mitigations:**
    1. Hosted on an isolated subdomain (`admin.craftique.com`) with strict CSP and `SameSite=Strict` cookies.
    2. Mandatory TOTP 2FA (`FR-AD-011`) + hashed single-use Backup Codes + CLI break-glass recovery (`admin:recover`).
    3. Absolute 15-minute idle timeout, no refresh tokens, and immediate `jti` revocation via Redis Blocklist.
    4. Atomic IP + Account lockout (3 failed 2FA attempts = 30-minute lock) to prevent DoS lockouts.
    5. Immutable `AuditLog` protected by PostgreSQL `BEFORE UPDATE OR DELETE` triggers; Read-Only Customer Impersonation (`FR-AD-012`) writes `SECURITY_IMPERSONATION`.

---

## 4. ADR-002: No CSS/HTML Injection (Structured Design Tokens)

**Context:**
The Admin needs to refresh brand colors, typography, and layout feel across seasons without risking broken layouts, Stored XSS, or CSS data exfiltration.

**Decision:**
Raw CSS and HTML inputs are permanently banned in the Admin Panel. Visual customization is restricted to structured JSON **Design Tokens** validated by strict Zod schemas (hex color codes, approved font enum, and pre-built layout enum).

```mermaid
flowchart LR
    Admin[Admin Token Controls] -->|PUT /v1/admin/theme| API[Fastify Zod Validation]
    API --> DB[(PostgreSQL theme_settings JSONB)]
    DB -->|GET /v1/theme| SF[Next.js SSR]
    SF --> Vars[Inline :root CSS Variables]
```

**Consequences:**
*   **Positive:** Eliminates CSS injection attack surface and guarantees visual craft quality.
*   **Negative:** Adding an entirely new structural layout requires a frontend code deployment.
*   **Mandatory Mitigations:** Any rich text fields (e.g., CMS story pages via Tiptap) must be sanitized server-side with DOMPurify before database persistence.

---

## 5. ADR-003: External Reference URLs Only (No Customer File Uploads)

**Context:**
Bespoke commissions require reference visuals from customers. Accepting customer file uploads introduces malware execution risks, polyglot image attacks, antivirus complexity, and unbounded R2 storage costs.

**Decision:**
Customer custom-request forms accept **only** an external `https://` URL (`referenceUrl`) pointing to an allowlisted domain (`drive.google.com`, `dropbox.com`, `imgur.com`). Direct customer file uploads are permanently banned.

**Consequences:**
*   **Positive:** Zero customer storage cost, zero file-parsing attack surface on public routes.
*   **Negative:** Slight friction for customers who must generate a shareable link.
*   **Mandatory Mitigations:**
    1. Validate URLs with Node.js's built-in `new URL()` (no ReDoS-prone regex).
    2. Strictly allowlist domains and block internal/private IP ranges (SSRF defense) and non-HTTPS schemes (`javascript:`, `data:`).
    3. Protect `POST /v1/custom-requests` with Cloudflare Turnstile and L0 rate limiting (3 req/hr/IP).

---

## 6. ADR-004: Redis Inventory Lock + PostgreSQL Failsafe for 1-of-1 Stock

**Context:**
Handcrafted items frequently have `inventoryCount = 1`. Two concurrent checkouts against PostgreSQL alone risk overselling or lock contention during the 10-minute payment window.

**Decision:**
Use a **two-layer concurrency shield**:
1. **Speed Layer (Redis):** On `POST /v1/checkout/initiate`, acquire `SET lock:variant:{variantId} {userId} NX EX 600` (10-minute TTL). Concurrent buyers receive `409 ITEM_LOCKED`.
2. **Durability Failsafe (PostgreSQL):** Enforce `CHECK ("inventoryCount" >= 0)` on `Variant` and execute an atomic conditional decrement (`WHERE id = $1 AND "inventoryCount" >= $qty`) inside the payment-confirmation transaction.

**Consequences:**
*   **Positive:** Sub-20ms lock contention handling while guaranteeing zero oversells even if Redis restarts or a webhook arrives after lock expiry.
*   **Negative:** Redis becomes a hard dependency for checkout.
*   **Mandatory Mitigations:**
    1. Fail closed (`503 Service Unavailable`) via circuit breaker if Redis is unreachable.
    2. If a late payment webhook succeeds after stock hits `0`, immediately trigger an automatic gateway refund and transition the order to `REFUNDED_OUT_OF_STOCK`.

---

## 7. ADR-005: Next.js On-Demand Cache Revalidation (`207` Fallback)

**Context:**
Next.js 15 SSR aggressively caches catalog, portfolio, and theme responses to achieve `< 200ms` TTFB. Waiting for passive TTL expiration after an Admin edits a price or theme color creates a broken operator experience.

**Decision:**
After committing Admin mutations to products, portfolio items, or theme tokens, Fastify sends a signed internal revalidation webhook to Next.js to purge the affected cache tags immediately.

**Consequences:**
*   **Positive:** Instant storefront updates alongside high public cache hit rates.
*   **Negative:** Introduces an API-to-Frontend synchronous notification step that could fail during frontend deployments.
*   **Mandatory Mitigations:**
    1. If Next.js revalidation fails or times out, Fastify does **not** roll back the DB write; it returns `207 Multi-Status` informing the Admin that the change is saved and public cache (`s-maxage=60`) will refresh within 60 seconds.
    2. Authenticated L1/L2 endpoints always emit `Cache-Control: private, no-store, max-age=0` to prevent CDN cache poisoning.

---

## 8. ADR-006: Hybrid Commerce Separation (Standard Orders vs. Custom Commissions)

**Context:**
Ready-to-ship handcrafted items follow a deterministic cart-to-payment pipeline, whereas bespoke commissions involve scoping, quoting, revisions, tax-rate locking, deposits, production, and final balance collection.

**Decision:**
Maintain two strictly isolated domain pipelines:
1. **Standard Commerce:** Redis Cart → Redis Lock → `Order` / `OrderItem` → Single Payment → Shipping.
2. **Custom Commissions:** `CustomRequest` (Drive URL) → `Quote` (+ `QuoteRevision`, `taxRateLocked`, `depositPct`) → Deposit Payment → Production → Final Balance Payment → Completion.

**Consequences:**
*   **Positive:** Clean state machines, clear tax compliance (locked rates), and zero cart-logic pollution.
*   **Negative:** Separate database tables, Admin inbox views, and transactional email templates.
*   **Mandatory Mitigations:** Checkout UI for deposits/custom items enforces explicit acknowledgment that bespoke items are non-refundable once production begins.

---

## 9. ADR-007: Payment Abstraction Layer & Ack+Queue Idempotent Webhooks

**Context:**
Craftique targets Indian and international buyers (Razorpay + Stripe) while requiring strict SAQ-A PCI compliance and resilience against webhook retries, timeouts, and payment disputes.

**Decision:**
1. Wrap gateways behind a `PaymentProvider` adapter interface (`createCheckout`, `createRefund`, `verifyWebhook`, `normalizeEvent`) with server-side INR price calculation only.
2. Require `Idempotency-Key` headers (cached 24h) on all money-mutating client `POST` routes.
3. Process webhooks via an **Ack+Queue** pipeline: verify IP allowlist + cryptographic signature + `< 5 min` timestamp replay window, insert `WebhookEvent.id` (PK idempotency), return `200 OK` in `< 100ms`, and process asynchronously.

**Consequences:**
*   **Positive:** Zero vendor lock-in, zero double-charging, zero raw card data touching Craftique servers.
*   **Negative:** Requires a background job queue/worker and event normalization per gateway.
*   **Mandatory Mitigations:** `charge.dispute.created` events override `PAID` status, transitioning the order to `DISPUTED` and halting shipment.

---

## 10. ADR-008: L3 System Actor via Internal API Keys & Webhook Signatures

**Context:**
Scheduled jobs (48h quote expiration, abandoned cart emails, DPDP anonymization, weekly R2 orphan cleanup) and external payment webhooks must mutate state without using human Admin credentials.

**Decision:**
Establish an **L3 System Actor** restricted strictly to `/v1/system/*` and `/v1/webhooks/*`. Cron jobs authenticate using internal cryptographic API keys compared in constant time (`crypto.timingSafeEqual()`); payment gateways authenticate via HMAC signatures + IP allowlists.

**Consequences:**
*   **Positive:** Zero human password/2FA exposure in automation; strict route isolation from L0/L1/L2 traffic.
*   **Negative:** Requires periodic rotation of internal API keys and secret management.
*   **Mandatory Mitigations:** L3 endpoints reject browser CORS origins and log all PII in masked format only.

---

## 11. ADR-009: DPDP PII Anonymization & Soft-Delete Strategy

**Context:**
India's DPDP Act 2023 grants customers the Right to Erasure, while tax regulations require retaining financial invoices and order ledgers for 8 years. Hard-deleting `Customer` or `Product` rows breaks referential integrity and financial audits.

**Decision:**
1. **Customer Erasure:** `DELETE /v1/auth/me` sets `deletedAt = NOW()` and immediately revokes active sessions. A nightly L3 cron scrubs PII (`email = deleted_{id}@craftique.com`, `name = 'Deleted User'`, `passwordHash = NULL`) while preserving `Order` rows.
2. **Catalog Soft Deletes:** `Product`, `Variant`, and `PortfolioItem` use `deletedAt` timestamps with `ON DELETE RESTRICT` on historical `OrderItem` references.

**Consequences:**
*   **Positive:** Full DPDP + tax compliance without corrupting order history.
*   **Negative:** Queries must consistently filter `deletedAt IS NULL`; product slugs require partial unique indexes (`WHERE "deletedAt" IS NULL`) to allow slug reuse after deletion.

---

## 12. ADR-010: Direct-to-R2 Presigned Uploads for Admin Media

**Context:**
The Admin needs to upload high-resolution product and portfolio photography, but Fastify enforces a strict `10kb` JSON body limit (`09-SECURITY-AND-PLATFORM-RULES.md`) and must never buffer large binaries or write files to local disk.

**Decision:**
Admin media uploads bypass Fastify's data path using **short-lived Cloudflare R2 Presigned PUT URLs** (`POST /v1/admin/media/presign`).

```mermaid
sequenceDiagram
    autonumber
    participant AP as Admin Panel
    participant API as Fastify API
    participant R2 as Cloudflare R2

    AP->>API: POST /v1/admin/media/presign {filename, contentType}
    API-->>AP: {uploadUrl (TTL 5m), publicUrl}
    AP->>R2: PUT uploadUrl (Direct Binary Upload)
    R2-->>AP: 200 OK
    AP->>API: Save Product/Portfolio with publicUrl
    API->>R2: HEAD publicUrl (Verify Content-Type)
    API-->>AP: 200 OK (Record Persisted)
```

**Consequences:**
*   **Positive:** Zero memory bloat or disk writes on the API server; faster uploads via Cloudflare edge.
*   **Negative:** Abandoned uploads can leave orphaned files in R2.
*   **Mandatory Mitigations:**
    1. API performs a `HEAD` check verifying `Content-Type` before saving URLs.
    2. R2 bucket enforces `Content-Disposition: attachment` or routes delivery through Cloudflare Image Resizing (magic-byte verification).
    3. Weekly L3 cron (`POST /v1/system/cron/cleanup-r2`) deletes unreferenced R2 objects older than 24 hours.

---

## 13. ADR-011: Zero Business Logic / Mutations in Next.js + Polling Realtime

**Context:**
Next.js 15 Server Actions tempt developers to call Prisma directly from the frontend, bypassing Fastify's CORS, rate limiting, Zod `.strict()` schemas, Redis blocklist, and audit logging. Meanwhile, WebSockets add stateful scaling overhead on serverless/free-tier hosting.

**Decision:**
1. **Strict API Boundary:** Next.js (`apps/storefront` and `apps/admin`) contains **zero** Prisma clients, **zero** database credentials, and **zero** mutating business logic in Server Actions. All `POST`/`PUT`/`DELETE` requests route exclusively to Fastify `/v1/*`.
2. **Polling Realtime:** Phase 1 uses lightweight HTTP polling (`15s` on checkout lock countdown, `30s` on Admin dashboard) instead of WebSockets.

**Consequences:**
*   **Positive:** One unified security choke point (Fastify defense-in-depth pipeline); stateless, serverless-friendly infrastructure.
*   **Negative:** Slight latency on dashboard refreshes compared to WebSockets; extra network hop on SSR reads.
*   **Mandatory Mitigations:** CI pipeline greps compiled `.next` bundles to guarantee zero backend secrets (`DATABASE_URL`, `sk_live_`, `whsec_`) leak into `NEXT_PUBLIC_*` client code.

---

## 14. ADR-012: Custom JWT (`RS256`) + Argon2id + TOTP Auth Standardization

**Context:**
Earlier drafts contained conflicting authentication references (`Lucia Auth` in `02-REQUIREMENTS.md` vs. stateless JWT + Redis blocklist in `04`/`07`, and `Argon2id` in `04` vs. dummy `bcrypt.compare()` in `09`). Ambiguous auth primitives create subtle security bugs.

**Decision:**
Standardize all authentication across Craftique on one explicit stack:
*   **Tokens:** Asymmetric JWT signed with hardcoded `RS256` (middleware rejects `alg: none` or any non-`RS256` token), delivered exclusively via `HttpOnly`, `Secure` cookies (`SameSite=Lax` for L1, `SameSite=Strict` for L2).
*   **Revocation:** Short-lived Access Tokens (15m) paired with a Redis `jti` Blocklist for instant logout/revocation. Refresh Tokens (7d, rotated on use) apply to L1 only; L2 has no refresh tokens.
*   **Password Hashing:** **Argon2id** exclusively (including the dummy constant-time hash verification performed when an email does not exist, preventing account enumeration).
*   **Login Flows:** L1 uses Email Magic Link or Google OAuth; L2 uses Email + Password (Argon2id) + TOTP 2FA.

**Consequences:**
*   **Positive:** Single unambiguous security implementation across all docs, tests, and middleware.
*   **Negative:** Requires managing asymmetric RSA key pairs (`JWT_PRIVATE_KEY` / `JWT_PUBLIC_KEY`) across environments.
*   **Mandatory Mitigations:** All secret/token comparisons use `crypto.timingSafeEqual()`; `Lucia Auth` and `bcrypt` references are purged from all downstream specs.

---

**End of Document `00-DECISION-LOG.md` v2.0.**
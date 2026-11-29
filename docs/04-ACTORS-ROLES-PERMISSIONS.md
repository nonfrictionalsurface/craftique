# `docs/04-ACTORS-ROLES-PERMISSIONS.md`

**Document:** `docs/04-ACTORS-ROLES-PERMISSIONS.md`
**Project:** Craftique — Single-Vendor E-Commerce (Handcrafted + Custom)
**Version:** 1.3 (Reconciled · Proxy Isolation, Sliding Admin Session, IDOR Matrix & Popup Controls)
**Status:** Locked — Foundational Security & Access Control Specification
**Owner:** Shaghaf
**Purpose:** Single source of truth for Craftique's trust boundaries, actor tiers (`L0`–`L3`), permission matrix, object-level authorization (IDOR) rules, authentication and session lifecycles, rate limits, PII anonymization, and read-only impersonation. If an API middleware, route handler, or UI guard contradicts this document, this document wins.

> **Derives from:** `00-DECISION-LOG.md` v2.0 (`ADR-001`, `ADR-008`, `ADR-009`, `ADR-011`, `ADR-012`), `01-PLAN-AND-SCOPE.md` v1.2, `02-REQUIREMENTS.md` v1.2 (`FR-AD-011`, `FR-AD-012`, `FR-SF-013`, `FR-SF-016`), `03-SYSTEM-ARCHITECTURE.md` v1.0.
>
> **Referenced by:** `05-DOMAIN-MODEL.md`, `06-DATABASE-SCHEMA.md`, `07-API-AND-REALTIME-CONTRACTS.md`, `08-WORKFLOWS.md`, `09-SECURITY-AND-PLATFORM-RULES.md`, `10-TESTING-STRATEGY.md`, `storefront/STOREFRONT-SPEC.md`, `admin/ADMIN-SPEC.md`.

---

## 1. Purpose and Scope

### 1.1 What This Document Owns
*   The 4 Actor Tiers (`L0` Guest, `L1` Registered Customer, `L2` God Mode Admin, `L3` System Actor).
*   Network, proxy, and host-only cookie isolation boundaries (`craftique.com` vs. `admin.craftique.com` vs. `api.craftique.com`).
*   The complete categorized CRUD Permission Matrix across all Phase 1 capabilities.
*   The **Object-Level Authorization (IDOR) Matrix** preventing cross-user data access and lock hijacking.
*   Authentication and session lifecycles (`RS256` JWT, Argon2id, TOTP 2FA, 15m Redis sliding idle sessions, `jti` revocation, CSRF).
*   Rate limiting, bot protection, and Email Denial-of-Wallet tiers.
*   PII log masking, DPDP account anonymization (including `CustomerAddress` erasure), and Read-Only Impersonation via 30s single-use opaque handoff codes.
*   The 11 absolute "Never" permissions.

### 1.2 What This Document Does NOT Cover
*   Database table definitions and raw SQL triggers (See `06-DATABASE-SCHEMA.md`).
*   Exact JSON request/response schemas and Zod definitions (See `07-API-AND-REALTIME-CONTRACTS.md`).
*   Full threat model, CSP headers, and supply-chain rules (See `09-SECURITY-AND-PLATFORM-RULES.md`).

---

## 2. The Four Actor Tiers (`L0` – `L3`)

Craftique enforces strict tiered trust across human users and automated system channels.

| Tier | Actor | Surface / Entry Channel | Auth Mechanism | Trust Level |
| :---: | :--- | :--- | :--- | :--- |
| **L0** | **Guest Customer** | Storefront (`craftique.com`) | Anonymous + Cloudflare Turnstile (custom forms) + Hashed `GuestAccessToken` (`POST` lookup) | **Zero Trust** |
| **L1** | **Registered Customer** | Storefront (`craftique.com`) | Magic Link or Google OAuth 2.0 (PKCE) → `RS256` JWT (15m) + Rotating Refresh (7d) | **Low Trust** |
| **L2** | **God Mode Admin** | Admin Panel (`admin.craftique.com`) | Email + Argon2id Password + Mandatory TOTP 2FA → `RS256` JWT (4h cap) + 15m Redis Sliding Idle Session | **High Trust** |
| **L3A** | **System Actor (Private Cron)** | Railway Private Network → `/v1/system/cron/*` | Constant-time `X-System-API-Key` (`crypto.timingSafeEqual()`); zero browser CORS | **Internal Trust** |
| **L3B** | **System Actor (Webhooks)** | Public Internet → `/v1/webhooks/:gateway` | Stripe IP Allowlist / Razorpay Rate-Limit + Env CIDR + Constant-time HMAC + `< 5m` Replay Guard | **Verified External Trust** |

### 2.1 Why `L3` Is Split Into `L3A` (Private Cron) and `L3B` (Public Webhooks)
Cron jobs run inside Railway's private internal network and are never reachable from the public internet. Stripe and Razorpay webhooks must arrive over public HTTPS, so they enter a dedicated scoped Fastify route (`/v1/webhooks/*`) with a `1 MB` raw-body parser, IP/CIDR filtering, constant-time HMAC signature verification, `< 5 minute` timestamp replay rejection, and `WebhookEvent` PK deduplication (`ADR-007`, `ADR-008`).

---

## 3. Network, Proxy & Cookie Trust Boundaries

Browser traffic never calls `api.craftique.com` directly. Both frontends forward `/api/v1/*` through thin, stateless Next.js HTTP reverse proxies (`03-SYSTEM-ARCHITECTURE.md` §4.1) containing zero business logic or Prisma access (`ADR-011`). This guarantees:
1.  **Zero Cookie Cross-Contamination:** `__Host-craftique_cus` lives strictly on `craftique.com` (`SameSite=Lax`) and `__Host-craftique_adm` lives strictly on `admin.craftique.com` (`SameSite=Strict`). Wildcard `Domain=.craftique.com` cookies are banned.
2.  **Native Double-Submit CSRF:** `craftique.com` reads its own `craftique_csrf` cookie to populate `X-CSRF-Token`.
3.  **Zero `X-Forwarded-For` Spoofing:** Fastify verifies `X-Craftique-Proxy-Secret` via `crypto.timingSafeEqual()` before accepting `X-Craftique-Client-IP` and rejects direct public internet requests to non-webhook `/v1/*` routes (`403 Forbidden`).

```mermaid
flowchart TB
    subgraph L0L1["Public Internet — Storefront Surface (craftique.com)"]
        G["L0 Guest / L1 Customer Browser"]
        SF["Next.js 15 Storefront Proxy<br/>/api/v1/* · Host Cookie: __Host-craftique_cus<br/>SameSite=Lax + craftique_csrf"]
    end

    subgraph L2ZONE["Isolated Admin Surface (admin.craftique.com)"]
        A["L2 God Mode Admin Browser"]
        AD["Next.js 15 Admin Proxy<br/>/api/v1/* · Host Cookie: __Host-craftique_adm<br/>SameSite=Strict + Strict CSP"]
    end

    subgraph L3PUB["Public Verified Webhook Ingress"]
        GW["L3B Stripe / Razorpay<br/>HMAC + IP/CIDR + < 5m Replay"]
    end

    subgraph RAIL["Railway India Private Network"]
        CRON["L3A Railway Native Crons<br/>Private HTTP + X-System-API-Key"]
        API["Fastify API (api.craftique.com)<br/>Single Security Choke Point"]
        RD[("Redis 7<br/>Locks · admin:sess · jti Blocklist")]
        PG[("PostgreSQL 16<br/>RLS / Ownership + SQL Triggers")]
    end

    G -->|"HTTPS"| SF
    A -->|"HTTPS + 2FA"| AD
    SF -->|"X-Craftique-Proxy-Secret + Verified IP"| API
    AD -->|"X-Craftique-Proxy-Secret + Verified IP"| API
    GW -->|"POST /v1/webhooks/:gw"| API
    CRON -->|"POST /v1/system/cron/*"| API
    API --> RD
    API --> PG
```

---

## 4. Complete Categorized Permission Matrix

### 4.1 Storefront & Standard Commerce

| Action | L0 Guest | L1 Customer | L2 Admin | L3 System |
| :--- | :---: | :---: | :---: | :---: |
| Browse catalog, handmade specs, portfolio, active theme & popups | ✅ | ✅ | ✅ | ❌ |
| Manage Redis shopping cart (`GET/POST/PUT/DELETE /v1/cart/items`) | ✅ (Session) | ✅ (Own) | ❌ | ❌ |
| Initiate standard checkout & acquire Redis Lua lock (`POST /v1/checkout/initiate`) | ✅ | ✅ | ❌ | ❌ |
| Release own checkout lock (`DELETE /v1/checkout/lock`) | ✅ (Own) | ✅ (Own) | ❌ | ✅ (Worker on Paid) |
| Track guest order (`POST /v1/orders/lookup` with body token) | ✅ (Token) | ✅ (Own) | ✅ (All) | ❌ |
| View own order history & download React-PDF receipts | ❌ *(Claim via Magic Link)* | ✅ (Own) | ✅ (All) | ❌ |
| Cancel `PAID` order prior to tracking number (`POST /v1/orders/:id/cancel`) | ❌ *(Claim to L1 first)* | ✅ (Own) | ✅ (All) | ❌ |
| Manage Saved Shipping Addresses (`CustomerAddress` CRUD) | ❌ | ✅ (Own) | ✅ (Read) | ❌ |

### 4.2 Custom Commissions & Quotes

| Action | L0 Guest | L1 Customer | L2 Admin | L3 System |
| :--- | :---: | :---: | :---: | :---: |
| Submit Custom Request (Allowlisted HTTPS URL + Turnstile) | ✅ | ✅ | ❌ | ❌ |
| Update `NEEDS_INFO` reference URL on own request | ❌ *(1-Click Magic Link → L1)* | ✅ (Own) | ❌ | ❌ |
| View Quote, request revision, accept terms, pay Deposit & Final Balance | ❌ *(1-Click Magic Link → L1)* | ✅ (Own) | ❌ | ❌ |
| Review Custom Inbox, set `NEEDS_INFO` / `REJECTED`, issue Quote (`taxRateLocked`) | ❌ | ❌ | ✅ | ❌ |
| Issue `QuoteRevision`, move to `IN_PRODUCTION`, send Final Balance Invoice | ❌ | ❌ | ✅ | ❌ |

*(Access Rule: Guests submit custom requests with zero login friction; when Admin sends a `NEEDS_INFO` email or Quote, the email contains a 1-click Magic Link that promotes the buyer to `L1` and claims their request/quote automatically—eliminating unauthenticated quote-token attack surfaces.)*

### 4.3 Design Controls, Creative Popups, Catalog & R2 Media

| Action | L0 Guest | L1 Customer | L2 Admin | L3 System |
| :--- | :---: | :---: | :---: | :---: |
| Update Structured Store Design Tokens (`PUT /v1/admin/theme`) | ❌ | ❌ | ✅ | ❌ |
| CRUD Creative Popup Campaigns (`/v1/admin/popups`) | ❌ | ❌ | ✅ | ❌ |
| Trigger Next.js On-Demand Cache Revalidation (`products`, `portfolio`, `theme`, `popups`) | ❌ | ❌ | ✅ (via API) | ❌ |
| CRUD Categories, Products, Variants, Packaging Options, Portfolio & Bulk Soft-Delete | ❌ | ❌ | ✅ | ❌ |
| Adjust inventory with `InventoryHistory` reason codes | ❌ | ❌ | ✅ | ✅ (Order Paid) |
| Request R2 Presigned PUT URL & persist verified media (`4 KB` magic-byte check) | ❌ | ❌ | ✅ | ❌ |

### 4.4 Operations, Audit, Privacy & Automation

| Action | L0 Guest | L1 Customer | L2 Admin | L3 System |
| :--- | :---: | :---: | :---: | :---: |
| Manage Orders, input tracking numbers, issue manual refunds (`Idempotency-Key`) | ❌ | ❌ | ✅ | ❌ |
| View raw customer PII (Name, Email, Shipping Address) | ❌ | ✅ (Own) | ✅ (All) | ❌ (Masked in logs) |
| View immutable `AuditLog` (`GET /v1/admin/audit-logs`) | ❌ | ❌ | ✅ (Read-Only) | ❌ |
| Launch Read-Only Customer Impersonation (`POST /v1/admin/impersonate`) | ❌ | ❌ | ✅ (Read-Only) | ❌ |
| Request DPDP Account Anonymization (`DELETE /v1/auth/me` or Admin force-anonymize) | ❌ | ✅ (Own) | ✅ (Audited Force) | ❌ |
| Process Stripe/Razorpay webhooks, `DISPUTED` overrides & stockout auto-refunds | ❌ | ❌ | ❌ | ✅ (`L3B` + Worker) |
| Run 48h quote expiry, 30m pending cancel + 24h abandoned email, DPDP scrub, R2 cleanup | ❌ | ❌ | ❌ | ✅ (`L3A` Cron) |

---

## 5. Object-Level Authorization (IDOR Defense Matrix)

Every route accepting a resource ID enforces **server-side ownership validation** using the authenticated `sub` claim (or verified body token)—never trusting client-supplied `customerId` fields.

| Resource / Endpoint | Authorized Caller | Mandatory Server-Side Ownership Check | Failure Response |
| :--- | :--- | :--- | :---: |
| `GET/PUT/DELETE /v1/addresses/:id` | `L1` | `WHERE id = :id AND customerId = jwt.sub` | `404 NOT_FOUND` |
| `GET /v1/orders/:id`, `GET /v1/orders/:id/receipt`, `POST /v1/orders/:id/cancel` | `L1` | `WHERE id = :id AND customerId = jwt.sub` (plus `status = PAID && trackingNumber IS NULL` for cancel) | `404` / `409` |
| `POST /v1/orders/lookup` | `L0` | Verify `SHA-256(body.accessToken)` matches `GuestAccessToken.tokenHash` for `body.orderId` using `crypto.timingSafeEqual()`; returns order status & tracking only (no cancel/edit). | `404 NOT_FOUND` |
| `PUT /v1/custom-requests/:id` | `L1` | `WHERE id = :id AND customerId = jwt.sub AND status = 'NEEDS_INFO'` | `404` / `409` |
| `GET/POST /v1/quotes/:id/*` | `L1` | Join `Quote -> CustomRequest` verifying `CustomRequest.customerId = jwt.sub` | `404 NOT_FOUND` |
| `DELETE /v1/checkout/lock` | `L0` / `L1` | Redis `lock-release.lua` verifies entry key matches caller's verified `sessionId` or `jwt.sub` before removing reservation. | `204` (No-op if not owner) |
| `/v1/cart/*` | `L0` / `L1` | Key derived strictly server-side from signed `HttpOnly` guest session ID or `jwt.sub` (`cart:{ownerId}`). | `401` / `403` |
| `PUT /v1/admin/*` | `L2` | Verify `jwt.role === 'SUPER_ADMIN'`, active `admin:sess:{jti}`, and `If-Match === record.updatedAt`. | `401` / `409 STALE_DATA` |

*(Note: Returning `404 NOT_FOUND` instead of `403 FORBIDDEN` on unauthorized `L1` resource IDs prevents attackers from enumerating valid Order or Quote UUIDs.)*

---

## 6. Session Lifecycles & Authentication Architecture (`ADR-012`)

All JWTs are signed asymmetrically with **hardcoded `RS256`**; middleware explicitly rejects `alg: none` or any unexpected algorithm.

### 6.1 L1: Registered Customer Session
*   **Entry Methods:**
    *   **Email Magic Link:** `POST /api/v1/auth/magic-link` creates a 32-byte random token, stores `SHA-256(token)` in Redis (`magic:{hash}`, `EX 900`), and emails a Storefront verification link. `/auth/verify` redeems the token once in a `POST` body (`GETDEL`).
    *   **Google OAuth 2.0:** Authorization Code + **PKCE (`S256`)** + cryptographic `state` stored in a 5-minute `HttpOnly` cookie to defeat login CSRF.
*   **Tokens & Rotation:** Access Token (`RS256`, `15m`) + Rotating Refresh Token (`7d`, invalidated on reuse detection). Session IDs regenerate cleanly on login (anti-session-fixation).
*   **Cookies:** Host-only `__Host-craftique_cus` (`HttpOnly; Secure; Path=/; SameSite=Lax`) on `craftique.com`.
*   **CSRF Protection:** Double-submit cookie (`craftique_csrf`) matched against the `X-CSRF-Token` header on all `POST`, `PUT`, `DELETE` mutations.
*   **Instant Revocation:** `POST /api/v1/auth/logout` extracts `jti` from the JWT, writes `blocklist:jti:{jti}` to Redis for the remaining TTL (`<= 900s`), and invalidates the Refresh Token.
*   **Guest Claiming:** On first registration/login with verified email `E`, Fastify atomically links historical guest `Order` and `CustomRequest` rows where `customerEmail = E` to the new `Customer.id`.

```mermaid
sequenceDiagram
    autonumber
    actor G as Guest / Customer
    participant SF as Storefront (craftique.com)
    participant API as Fastify API
    participant RD as Redis
    participant PG as PostgreSQL

    alt Email Magic Link
        G->>SF: Request Login / Click Quote Email Link
        SF->>API: POST /api/v1/auth/magic-link {email}
        API->>RD: SET magic:{sha256(token)} {email} EX 900
        G->>SF: Open /auth/verify -> Submit Token in POST Body
        SF->>API: POST /api/v1/auth/magic-link/verify {token}
        API->>RD: GETDEL magic:{sha256(token)} (Single-Use)
    else Google OAuth 2.0 (PKCE)
        G->>SF: Click "Continue with Google"
        API->>API: Verify PKCE S256 + HttpOnly state Cookie
    end

    API->>PG: Upsert Customer + Claim Guest Orders & CustomRequests by Email
    API-->>SF: Set __Host-craftique_cus (RS256 15m + Refresh 7d) + craftique_csrf
```

### 6.2 L2: God Mode Admin Session (Sliding Idle Timeout & Break-Glass)
Because one account controls inventory, orders, quotes, design controls, and PII, Admin auth enforces five extra security layers:
*   **Password Hashing:** **Argon2id** exclusively. If an unknown email is entered, Fastify executes a **dummy Argon2id verification** against a constant hash to neutralize timing-based account enumeration.
*   **Mandatory TOTP 2FA + Atomic Lockout:** After password verification, Step 2 validates a 6-digit RFC 6238 TOTP code. Failed attempts increment an atomic Redis key `lockout:admin:{ip}:{accountId}` (`INCR` + `EXPIRE 1800`). At 3 failures, only that `(IP + Account ID)` pair is locked for 30 minutes—preventing attackers from locking the real owner out of their home IP.
*   **15-Minute Sliding Idle Timeout (No Refresh Tokens):** Fastify issues an `RS256` JWT with a **4-hour absolute session cap** (zero refresh tokens) paired with a mandatory Redis session key `admin:sess:{jti}` (`EX 900`). Every authenticated Admin request verifies `admin:sess:{jti}` exists and resets its TTL to `900s` (true 15-minute idle logout). Clicking Logout or revoking sessions runs `DEL admin:sess:{jti}`, killing stolen sessions instantly.
*   **Cookies & CSRF:** Host-only `__Host-craftique_adm` (`HttpOnly; Secure; Path=/; SameSite=Strict`) on `admin.craftique.com`, paired with mandatory `X-Requested-With: XMLHttpRequest` + strict `Origin` header check.
*   **Disaster Recovery:**
    1.  **Backup Codes:** Single-use Argon2id-hashed recovery codes via `POST /api/v1/admin/login/recovery`.
    2.  **CLI Break-Glass:** If both phone and backup codes are lost, run `pnpm --filter @craftique/api cli:admin-recover` over Railway private CLI to reset TOTP secret (zero HTTP exposure).
    3.  **Immutable Email:** Admin **cannot** change their login email from the web UI; requires private CLI `cli:admin-update-email`.

```mermaid
flowchart TD
    START([Admin Login on admin.craftique.com]) --> PW["Step 1: Email + Argon2id Password<br/>(Dummy Argon2id on Unknown Email)"]
    PW -->|"Invalid"| ERR1["401 Generic Invalid Credentials"]
    PW -->|"Valid"| TOTP["Step 2: Enter 6-Digit TOTP Code<br/>or Click Use Backup Code"]

    TOTP -->|"Invalid TOTP"| INCR["Atomic Redis INCR<br/>lockout:admin:IP:accountId"]
    INCR -->|"< 3 Fails"| TOTP
    INCR -->|">= 3 Fails"| LOCK["403 LOCKED_OUT (30m)<br/>Scoped to IP + Account ID"]

    TOTP -->|"Backup Code"| BKP["POST /api/v1/admin/login/recovery<br/>Consume Single-Use Hashed Code"]
    LOCK -->|"Lost 2FA + Backup Codes"| CLI["Railway Private CLI<br/>admin:recover (Zero HTTP Route)"]
    CLI --> TOTP

    TOTP -->|"Valid TOTP"| MINT["Issue RS256 JWT (4h Cap, No Refresh)<br/>+ Redis SET admin:sess:jti EX 900<br/>+ Cookie __Host-craftique_adm"]
    BKP -->|"Valid Backup Code"| MINT

    MINT --> ACTIVE["Active Admin Session"]
    ACTIVE -->|"Each Authenticated Request"| SLIDE{"admin:sess:jti Exists<br/>& JWT < 4h Cap?"}
    SLIDE -->|"Yes"| EXTEND["Slide TTL: EXPIRE admin:sess:jti 900"] --> ACTIVE
    SLIDE -->|"No (15m Idle or 4h Cap)"| EXPIRE["401 Session Expired -> Force Re-Login"]
    ACTIVE -->|"Admin Clicks Logout"| DEL["Redis DEL admin:sess:jti<br/>(Instant Revocation)"] --> END([Logged Out])
```

---

## 7. Rate Limiting, Bot Protection & Abuse Prevention

Rate limits run on Redis sliding windows using verified client IPs (`X-Craftique-Client-IP` from the authenticated Next.js proxy) or authenticated user IDs. **If Redis is unreachable, rate-limited endpoints fail closed (`503 Service Unavailable`).**

| Tier / Channel | Route / Action | Limit | Extra Guard |
| :--- | :--- | :--- | :--- |
| **L0 Guest** | `GET /v1/products`, `/portfolio`, `/popups/active` | `100 req / min / IP` | SSR reads bypass via `X-SSR-Internal-Key` (public `GET` only) |
| **L0 Guest** | `POST /v1/custom-requests` | `3 req / hour / IP` | Mandatory Cloudflare Turnstile token |
| **L0 Guest** | `POST /v1/checkout/initiate` | `10 req / min / IP` | `Idempotency-Key` required |
| **L0 Guest** | `POST /v1/orders/lookup` | `15 req / min / IP` | Prevents token brute-forcing |
| **L1 Customer** | All authenticated Customer routes | `300 req / min / user` | `X-CSRF-Token` on mutations |
| **L2 Admin** | All `/v1/admin/*` routes | `1000 req / min / user` | `X-Requested-With` + `Origin` + sliding session |
| **Email Dispatch (All)** | Magic Link / Notification sends | `1 / min / email` & `5 / hr / IP` | Denial-of-Wallet protection for Resend quota |
| **L3A Private Cron** | `/v1/system/cron/*` | Internal Private Network Only | Constant-time `X-System-API-Key`; rejects public/CORS traffic |
| **L3B Webhooks** | `/v1/webhooks/stripe` & `/razorpay` | Gateway Ingress Cap (`120 req / min / IP`) | Stripe IP allowlist / Razorpay env CIDR + HMAC + `< 5m` replay check |

---

## 8. PII Masking, DPDP Anonymization & Read-Only Impersonation

### 8.1 Log Hygiene & PII Masking
*   **Log Injection Defense:** Fastify's Pino serializer strips `\n`, `\r`, and ANSI escape codes from every logged field.
*   **PII Visibility:** `L1` sees own raw PII; `L2` sees all raw PII (for shipping and bespoke quoting); server logs and `L3` worker logs mask all PII (`j***@gmail.com`, `+91-*****1234`) and never log tokens, passwords, or `GuestAccessToken` values.

### 8.2 DPDP Account Anonymization (`ADR-009`)
Customer deletion scrubs all personal identifiers—including saved street addresses in `CustomerAddress`—while retaining financial `Order`, `Payment`, and `Quote` ledgers for 8-year tax auditing.

```mermaid
flowchart TD
    ACT([Active Customer Account]) -->|"L1: DELETE /api/v1/auth/me"| REQ["Mark Customer.deletedAt = NOW()"]
    ACT -->|"L2: Admin Force-Anonymize<br/>(Written Support Request)"| REQ_ADM["Write AuditLog: ADMIN_FORCE_ANONYMIZE<br/>+ Mark Customer.deletedAt = NOW()"]

    REQ --> IMM["Immediate Actions (Synchronous):<br/>1. Blocklist L1 jti + Revoke Refresh Tokens<br/>2. Hard-Delete all CustomerAddress rows<br/>3. Clear Redis cart:{customerId}"]
    REQ_ADM --> IMM

    IMM --> CRON["Nightly L3A Cron (02:00 IST):<br/>anonymize-customers"]
    CRON --> SCRUB["Scrub Customer Row:<br/>1. email = 'deleted_{id}@craftique.com'<br/>2. name = 'Deleted User'<br/>3. passwordHash = NULL<br/>4. Keep Order / Payment / Quote Ledgers (8y Tax)"]
    SCRUB --> DONE([Anonymized])
```

### 8.3 Admin Read-Only Impersonation (`FR-AD-012`)
To inspect a customer's order history or custom quote UI without violating the **"No Tokens in URLs"** rule (`09` §4.5), impersonation uses a **30-second single-use opaque handoff code**:

```mermaid
sequenceDiagram
    autonumber
    actor A as God Mode Admin (L2)
    participant AD as Admin Panel (admin.craftique.com)
    participant API as Fastify API
    participant RD as Redis
    participant SF as Storefront (craftique.com)

    A->>AD: Click "Impersonate Customer"
    AD->>API: POST /api/v1/admin/impersonate {customerId}
    API->>API: Write Immutable AuditLog (SECURITY_IMPERSONATION + IP)
    API->>RD: SET impersonate:code:{opaqueId} {customerId, adminId} EX 30
    API-->>AD: {handoffCode: opaqueId}
    AD->>SF: Open /impersonate?code=opaqueId (Short-Lived Opaque Code, NOT a JWT)
    SF->>SF: Strip code from URL via history.replaceState
    SF->>API: POST /api/v1/auth/impersonate/exchange {code: opaqueId}
    API->>RD: GETDEL impersonate:code:{opaqueId} (Single-Use)
    API-->>SF: Set __Host-craftique_cus (RS256 JWT with readOnly: true, 15m TTL)
    SF-->>A: Render Storefront + Persistent "READ-ONLY IMPERSONATION" Banner
    Note over SF,API: All mutating UI buttons disabled AND Fastify rejects any POST/PUT/DELETE carrying readOnly: true with 403
```

---

## 9. The Eleven "Never" Permissions (Absolute Security Rules)

No feature, Admin action, or Next.js route may ever bypass these prohibitions:

| # | Absolute Rule | Reason |
| :---: | :--- | :--- |
| **N1** | **Admin can NEVER inject raw CSS, HTML, or JS** in Design Controls or Creative Popups. | Eliminates Stored XSS and CSS exfiltration (`ADR-002`). |
| **N2** | **Creative Popups can NEVER link to external URLs or render on `/checkout/*`.** | Blocks Open Redirects and prevents interrupting 10-minute locks (`BR-10`). |
| **N3** | **Customers can NEVER upload files directly to the server or R2.** | Eliminates public malware ingestion; allowlisted HTTPS URLs only (`ADR-003`). |
| **N4** | **Fastify can NEVER write uploaded files to local disk.** | Admin uploads go direct-to-R2 presigned PUTs with `4 KB` RAM magic-byte checks (`ADR-010`). |
| **N5** | **Next.js (`storefront` / `admin`) can NEVER import Prisma or mutate PostgreSQL.** | Prevents bypassing Fastify CORS, rate limits, Zod, and audit logs (`ADR-011`). |
| **N6** | **Tokens, JWTs, or `GuestAccessToken`s can NEVER be passed to Fastify in URL query strings.** | Prevents leakage in reverse-proxy logs and browser history (`09` §4.5). |
| **N7** | **Clients can NEVER dictate prices, taxes, roles, or inventory counts.** | All INR totals and ownership checks are computed server-side (`BR-08`). |
| **N8** | **No actor (not even L2 Admin) can EVER `UPDATE` or `DELETE` `AuditLog` or mutate an `ACCEPTED` `Quote`.** | Enforced by PostgreSQL `BEFORE UPDATE OR DELETE` SQL triggers (`06` §7). |
| **N9** | **Admin can NEVER change their own login email via HTTP/UI.** | Prevents full account takeover if an active session is compromised; CLI only. |
| **N10** | **No actor or server can EVER capture or store raw payment card data.** | PCI DSS SAQ-A boundary via Stripe Checkout & Razorpay Hosted Links (`ADR-007`). |
| **N11** | **Read-Only Impersonation sessions can NEVER execute a state-changing request.** | Enforced in Fastify auth middleware (`403 FORBIDDEN`) and UI banner (`FR-AD-012`). |

---

## 10. Traceability Matrix

| Section in `04` | Traces To (`00`, `02`, `03`) |
| :--- | :--- |
| Proxy & Host-Only Cookie Isolation (§3) | `ADR-001`, `ADR-011`, `03` §4.1, `NFR-S-01` |
| Categorized Permission Matrix (§4) | `FR-SF-001`–`020`, `FR-AD-001`–`018`, `FR-XC-001`–`013` |
| Object-Level IDOR Matrix (§5) | `03` §5.3, `03` §6.2, `NFR-S-05` |
| L1 Magic Link / OAuth PKCE / Refresh / `jti` Blocklist (§6.1) | `ADR-012`, `FR-SF-016`, `FR-XC-012` |
| L2 Argon2id / 2FA / Sliding Idle Session / CLI Recovery (§6.2) | `ADR-001`, `ADR-012`, `FR-AD-011`, `03` §5.3 |
| Tiered Rate Limits, Email Caps & Fail-Closed `503` (§7) | `NFR-S-04`, `NFR-D-04`, `FR-XC-009`, `FR-XC-011` |
| DPDP Anonymization + `CustomerAddress` Erasure (§8.2) | `ADR-009`, `FR-SF-013`, `FR-XC-010` |
| Read-Only Impersonation 30s Opaque Handoff (§8.3) | `FR-AD-012`, `03` §5.3, `09` §4.5 |
| Eleven "Never" Permissions (§9) | `ADR-002`, `ADR-003`, `ADR-007`, `ADR-010`, `ADR-011`, `BR-01`–`BR-10` |

---

**End of Document `04-ACTORS-ROLES-PERMISSIONS.md` v1.3.**
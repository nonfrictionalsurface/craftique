# `docs/03-SYSTEM-ARCHITECTURE.md`

**Document:** `docs/03-SYSTEM-ARCHITECTURE.md`
**Project:** Craftique — Single-Vendor E-Commerce (Handcrafted + Custom)
**Version:** 1.0 (Production Architecture Baseline)
**Status:** Locked — Foundational Architecture Specification
**Owner:** Shaghaf
**Purpose:** Single source of truth for Craftique's physical monorepo layout, runtime container topology, network and cookie isolation, Fastify defense-in-depth pipeline, Redis Lua concurrency engine, BullMQ Ack+Queue worker, R2 media verification, Next.js 15 caching/revalidation mechanics, secret boundaries, and failure degradation rules. If deployment config or application plumbing contradicts this document, this document wins.

> **Derives from:** `00-DECISION-LOG.md` (`ADR-001`–`ADR-012`), `01-PLAN-AND-SCOPE.md` v1.2, `02-REQUIREMENTS.md` v1.2.
>
> **Referenced by:** `04-ACTORS-ROLES-PERMISSIONS.md`, `06-DATABASE-SCHEMA.md`, `07-API-AND-REALTIME-CONTRACTS.md`, `08-WORKFLOWS.md`, `09-SECURITY-AND-PLATFORM-RULES.md`, `10-TESTING-STRATEGY.md`, `ops/DEPLOYMENT-AND-DEMO.md`, `ops/CI-CD.md`, `ops/RUNBOOK.md`, `report/DFD-AND-UML-DIAGRAMS.md`.

---

## 1. Purpose & Non-Negotiable Architectural Principles

This document translates Craftique's functional and security mandates into concrete infrastructure and module boundaries. It does not duplicate Prisma model definitions (`06-DATABASE-SCHEMA.md`) or per-endpoint JSON shapes (`07-API-AND-REALTIME-CONTRACTS.md`).

### 1.1 The Eight Architectural Principles

| # | Principle | Structural Enforcement | Governs |
| :---: | :--- | :--- | :---: |
| **P1** | **Single API Choke Point** | Next.js (`apps/storefront`, `apps/admin`) holds zero Prisma clients and zero mutating Server Actions. All writes flow through Fastify `/v1/*`. | `ADR-011` |
| **P2** | **Hard Subdomain & Cookie Isolation** | Browser traffic routes via same-origin Next.js HTTP proxies (`/api/v1/*`) with `X-Craftique-Proxy-Secret`, giving each surface isolated host-only `__Host-` cookies. | `ADR-001` |
| **P3** | **Fail Closed on Security & Concurrency** | Redis or PostgreSQL pool outages immediately return `503 Service Unavailable` for checkout locking, rate limiting, and Admin session checks. | `ADR-004` |
| **P4** | **Zero Raw Code Injection** | Storefront Design Tokens and Creative Popup Campaigns are pure Zod-validated JSON rendered into `:root` CSS variables and curated React components. | `ADR-002` |
| **P5** | **Zero Server Disk Writes** | Customer custom references use allowlisted HTTPS URLs; Admin media uploads direct-to-R2 via presigned PUTs and Fastify validates binary magic bytes in `< 4 KB` RAM. | `ADR-003`, `ADR-010` |
| **P6** | **Pure PCI DSS SAQ-A Boundary** | Both Stripe Checkout and Razorpay Payment Links use hosted redirect flows; zero third-party payment scripts run inside Storefront CSP. | `ADR-007` |
| **P7** | **DPDP India Data Residency** | Fastify API, BullMQ Worker, PostgreSQL 16, and Redis 7 run inside **Railway India Region** over a private internal network. | `ADR-009` |
| **P8** | **Stateless Polling & Deterministic Migrations** | HTTP polling (`15s`/`30s`) replaces WebSockets; `prisma migrate deploy` (never `db push`) preserves raw SQL triggers, `CHECK` constraints, and partial indexes. | `ADR-011`, `06` §7 |

### 1.2 Architecture Specification Map

```mermaid
flowchart LR
    ADR["00-DECISION-LOG<br/>ADR-001 to ADR-012"] --> ARCH["03-SYSTEM-ARCHITECTURE<br/>You Are Here"]
    SCOPE["01-PLAN-AND-SCOPE<br/>v1.2"] --> ARCH
    REQ["02-REQUIREMENTS<br/>v1.2 (51 FRs / 27 NFRs)"] --> ARCH

    ARCH --> CODE["Monorepo Build<br/>storefront · admin · api · shared"]
    ARCH --> OPS["Wave 3 Ops<br/>DEPLOYMENT · CI-CD · RUNBOOK"]
    ARCH --> UML["Wave 4 Academic<br/>DFD-AND-UML-DIAGRAMS"]
```

---

## 2. System Context & Container Topology (C4 Level 1–2)

Craftique deploys across three cloud zones: **Vercel Edge** (two isolated Next.js 15 web apps), **Railway India Private Network** (Fastify API + co-located BullMQ Worker, PostgreSQL 16, Redis 7, private L3 Cron triggers), and **Cloudflare / Managed SaaS** (R2, Turnstile, Stripe/Razorpay, Resend).

```mermaid
flowchart TB
    subgraph USERS["Internet Clients"]
        CUS["Customer Browser<br/>L0 Guest / L1 Registered"]
        ADM["Owner Browser + TOTP App<br/>L2 God Mode Admin"]
    end

    subgraph VERCEL["Vercel Edge — 2 Isolated Next.js 15 Apps"]
        SF["Storefront App<br/>craftique.com<br/>SSR + /api/v1/* Proxy<br/>__Host-craftique_cus"]
        AD["Admin App<br/>admin.craftique.com<br/>Strict CSP + /api/v1/* Proxy<br/>__Host-craftique_adm"]
    end

    subgraph RAILWAY["Railway — India Region (Private Network)"]
        API["Fastify API Server<br/>api.craftique.com<br/>REST + Scoped Webhook Raw Parser"]
        WRK["Co-located BullMQ Worker<br/>Webhook Jobs · Auto-Refunds · Emails · PDFs"]
        CRON["Railway Native Cron Triggers<br/>L3 Private Network Only"]
        PG[("PostgreSQL 16<br/>Prisma ORM · Pool 7 API / 3 Worker<br/>SQL Triggers + CHECK Constraints")]
        RD[("Redis 7 (noeviction)<br/>Lua Locks · Carts · Rate Limits<br/>Admin Sliding Sessions · BullMQ")]
    end

    subgraph EXT["Cloudflare & External SaaS"]
        R2["Cloudflare R2 + Image Resizing<br/>cdn.craftique.com"]
        TS["Cloudflare Turnstile<br/>Bot Verification"]
        PAY["Stripe Checkout &<br/>Razorpay Payment Links"]
        MAIL["Resend Email API<br/>SPF · DKIM · DMARC"]
    end

    CUS -->|"HTTPS"| SF
    CUS -->|"Bot Challenge"| TS
    CUS -->|"Hosted Payment Redirect"| PAY
    ADM -->|"HTTPS + 2FA"| AD
    ADM -->|"Direct Presigned PUT (5m)"| R2

    SF -->|"Proxy + X-Craftique-Proxy-Secret<br/>SSR Read + X-SSR-Internal-Key"| API
    AD -->|"Proxy + X-Craftique-Proxy-Secret"| API
    API -->|"Signed POST /api/revalidate"| SF

    PAY -->|"Direct Signed HTTPS Webhooks"| API
    CRON -->|"Private HTTP + X-System-API-Key"| API

    API --> PG
    API --> RD
    API -->|"Enqueue Jobs"| RD
    API -->|"Create Checkout / Refund"| PAY
    API -->|"Presign + 4KB Magic-Byte GET"| R2
    API -->|"siteverify"| TS

    WRK <-->|"Consume / Retry / DLQ"| RD
    WRK --> PG
    WRK -->|"Auto-Refund API"| PAY
    WRK -->|"Transactional Emails + PDFs"| MAIL
```

---

## 3. Monorepo & Package Boundary Architecture

Craftique lives in a single **pnpm workspace** monorepo (`pnpm install --frozen-lockfile` enforced everywhere). The physical directory structure guarantees `ADR-011` at compile time: **Prisma exists strictly inside `apps/api`**, making it impossible for `apps/storefront` or `apps/admin` to import `@prisma/client` or read `DATABASE_URL`.

### 3.1 Workspace Directory Layout

```text
craftique/
├── .npmrc                          # Scopes @craftique/* privately (anti-dependency confusion)
├── .husky/pre-commit               # Runs gitleaks + lint-staged
├── package.json                    # Root pnpm scripts & pinned toolchain
├── pnpm-workspace.yaml             # Declares apps/* and packages/*
├── pnpm-lock.yaml                  # Frozen lockfile
├── docs/                           # 23-doc specification tree
├── packages/
│   └── shared/                     # @craftique/shared (ZERO DB / ZERO secrets)
│       └── src/
│           ├── schemas/            # Zod .strict() DTOs (Checkout, CustomRequest, Theme, Popup)
│           ├── tokens/             # Approved fonts, layout enums, WCAG contrast calculator
│           ├── enums/              # OrderStatus, QuoteStatus, PopupArchetype, MotionPreset
│           └── errors/             # Canonical ErrorCode union & API error envelope type
└── apps/
    ├── api/                        # Fastify API + BullMQ Worker + Prisma + CLI
    │   ├── prisma/
    │   │   ├── schema.prisma       # 22 models (strictly private to apps/api)
    │   │   └── migrations/         # Versioned SQL (triggers, CHECK, partial unique slug index)
    │   └── src/
    │       ├── server.ts           # Fastify HTTP entrypoint
    │       ├── worker.ts           # BullMQ worker entrypoint (co-located process)
    │       ├── cli/                # Break-glass scripts (admin-recover.ts, admin-email.ts)
    │       ├── plugins/            # ProxyAuth, CORS, RateLimit, RedisCircuitBreaker, JWT, CSRF
    │       ├── modules/            # auth, catalog, cart, checkout, orders, custom, quotes,
    │       │                       # theme, popups, portfolio, admin, webhooks, system
    │       ├── adapters/           # PaymentProvider (StripeAdapter, RazorpayAdapter)
    │       ├── services/           # R2Service (magic bytes), PdfService (React-PDF), EmailService
    │       └── lua/                # Atomic Redis Lua scripts (lock-acquire, lock-release)
    ├── storefront/                 # Next.js 15 App Router (craftique.com)
    │   ├── next.config.ts          # Strict deviceSizes/imageSizes + /api/v1/* rewrite/proxy
    │   └── src/
    │       ├── app/                # Cookie-free SSR routes + /api/revalidate + /api/v1/[...path]
    │       ├── components/         # PDP JSON specs, Cart, Lock countdown, Turnstile form
    │       └── popup-engine/       # Lazy-loaded (< 15 KB) Creative Popup renderer
    └── admin/                      # Next.js 15 App Router (admin.craftique.com)
        ├── next.config.ts          # Strict CSP + /api/v1/* proxy
        └── src/
            ├── app/                # 2FA Login, Dashboard, Catalog, Orders, Custom Inbox, Studio
            └── components/         # Design Token Editor, Creative Popup Builder, R2 Uploader
```

### 3.2 Compile-Time Import Boundary Graph

```mermaid
flowchart TB
    SF["apps/storefront<br/>Next.js 15"]
    AD["apps/admin<br/>Next.js 15"]
    API["apps/api<br/>Fastify + Worker + CLI"]
    SH["packages/shared<br/>@craftique/shared<br/>Zod · Types · WCAG · Enums"]
    PR["@prisma/client<br/>+ PostgreSQL"]

    SF -->|"Allowed"| SH
    AD -->|"Allowed"| SH
    API -->|"Allowed"| SH
    API -->|"Exclusive Owner"| PR

    SF -.->|"FORBIDDEN (Compile + CI Guard)"| PR
    AD -.->|"FORBIDDEN (Compile + CI Guard)"| PR
    SH -.->|"FORBIDDEN"| PR
```

---

## 4. Same-Origin Proxy, Cookie Isolation & Defense-in-Depth Pipeline

### 4.1 Solving Cross-Subdomain Cookie & Proxy Spoofing

Exposing `api.craftique.com` directly to browser `fetch()` calls breaks either double-submit CSRF cookie readability or same-site cookie isolation between `craftique.com` and `admin.craftique.com`. Craftique routes all browser API calls through thin, stateless **Next.js HTTP reverse-proxy route handlers** (`/api/v1/[...path]`) containing zero business logic or database access:

1. **Isolated Host-Only Cookies:**
   * Storefront sets `__Host-craftique_cus` (`HttpOnly; Secure; Path=/; SameSite=Lax`) and `craftique_csrf` (readable for `X-CSRF-Token` double-submit) strictly scoped to `craftique.com`.
   * Admin sets `__Host-craftique_adm` (`HttpOnly; Secure; Path=/; SameSite=Strict`) strictly scoped to `admin.craftique.com` and enforces `X-Requested-With: XMLHttpRequest` + `Origin` verification.
   * Neither surface ever sets a wildcard `Domain=.craftique.com` cookie; Storefront XSS can never read, overwrite, or attach Admin cookies.
2. **Anti-Bypass Proxy Authentication:**
   * Next.js proxy attaches `X-Craftique-Proxy-Secret` (verified in Fastify via `crypto.timingSafeEqual()`), `X-Craftique-Surface` (`storefront` | `admin`), and the Vercel-verified client IP (`X-Craftique-Client-IP`).
   * Fastify **rejects direct public internet requests** (`403 Forbidden`) on all `/v1/*` routes except `/v1/webhooks/*` and `/v1/health`.
   * Fastify only trusts `X-Craftique-Client-IP` when `X-Craftique-Proxy-Secret` is valid, eliminating `X-Forwarded-For` IP spoofing against L0 rate limits and Admin `IP + Account ID` lockouts.

```mermaid
sequenceDiagram
    autonumber
    actor Browser as Customer / Admin Browser
    participant Proxy as Next.js /api/v1/* Proxy<br/>(Zero Business Logic)
    participant API as Fastify API (api.craftique.com)

    Browser->>Proxy: POST /api/v1/checkout/initiate<br/>Cookie: __Host-craftique_cus + X-CSRF-Token
    Proxy->>API: Forward Request +<br/>X-Craftique-Proxy-Secret +<br/>X-Craftique-Client-IP + X-Request-Id
    API->>API: timingSafeEqual(ProxySecret) -> Extract Verified IP -> Run Defense Pipeline
    API-->>Proxy: 201 Created + Set-Cookie + X-Request-Id
    Proxy-->>Browser: Pass-through Response (Host-Only Cookie Bound to Surface)
```

### 4.2 Fastify Defense-in-Depth Request Pipeline

Every request entering Fastify executes an ordered middleware chain. Failure at any gate terminates the request immediately with the canonical error envelope (`{ error, message, requestId, details }`).

```mermaid
flowchart TD
    REQ["Incoming HTTP Request"] --> RID["1. Assign / Propagate X-Request-Id (UUID)"]
    RID --> ROUTE{"Route Class?"}

    ROUTE -->|"/v1/webhooks/*"| WH1["Scoped Raw-Body Parser (1 MB Cap)"]
    WH1 --> WH2["Stripe IP Allowlist /<br/>Razorpay Rate-Limit + Env CIDR"]
    WH2 --> WH3["Constant-Time HMAC +<br/>< 5m Timestamp Replay Guard"]
    WH3 --> HAND["Controller -> Service -> Repository"]

    ROUTE -->|"/v1/system/*"| SYS1["Private Network / Reject Browser CORS"]
    SYS1 --> SYS2["timingSafeEqual(X-System-API-Key)"]
    SYS2 --> HAND

    ROUTE -->|"Public / L0 / L1 / L2 /v1/*"| G1["2. Verify X-Craftique-Proxy-Secret<br/>or X-SSR-Internal-Key (Public GET Only)"]
    G1 -->|"Fail"| E403["403 Forbidden"]
    G1 -->|"Pass"| G2["3. Strict Surface CORS & Host Check<br/>(Never Trust req.headers.host)"]
    G2 --> G3["4. Reject Compressed Client JSON &<br/>Enforce 10 KB Body Cap (Anti-Gzip Bomb)"]
    G3 -->|"Fail"| E413["413 Payload Too Large"]
    G3 -->|"Pass"| G4["5. Redis Sliding-Window Rate Limiter<br/>(Fail Closed -> 503 if Redis Down)"]
    G4 -->|"Fail"| E429["429 Too Many Requests"]
    G4 -->|"Pass"| G5["6. Zod .strict() Validation +<br/>Reject HPP Duplicate Query Params"]
    G5 -->|"Fail"| E400["400 Validation Error"]
    G5 -->|"Pass"| G6["7. RS256 JWT Verify (Hardcoded Alg) +<br/>L1 Redis jti Blocklist OR<br/>L2 Sliding Session (admin:sess:jti EX 900)"]
    G6 -->|"Fail"| E401["401 Unauthorized"]
    G6 -->|"Pass"| G7["8. CSRF Check (Mutating L1/L2) +<br/>Read-Only Impersonation Guard +<br/>If-Match Optimistic Concurrency (Admin PUT)"]
    G7 -->|"Fail"| E409["403 / 409 Conflict"]
    G7 -->|"Pass"| HAND
```

---

## 5. Storefront & Admin Next.js 15 Rendering, Caching & Auth Architecture

### 5.1 Cookie-Free Public SSR vs. Client Hydration

Reading user cookies inside Next.js 15 Root Layouts or public catalog routes forces dynamic rendering (`force-dynamic`), destroying edge caching and breaching the `< 200 ms` TTFB target.

```mermaid
flowchart LR
    subgraph PUBLIC["Public Storefront Routes (Cookie-Free SSR)"]
        SC["Server Components<br/>/ · /products · /portfolio"]
        SSRAPI["Fastify Public GETs<br/>+ X-SSR-Internal-Key"]
        CDN["Next.js Data Cache + Edge<br/>public, s-maxage=60<br/>Tags: products · portfolio · theme · popups"]
    end

    subgraph PRIVATE["Interactive / Personalized Client Layer"]
        HYD["Client Hydration<br/>GET /api/v1/auth/me (private, no-store)<br/>GET /api/v1/cart (private, no-store)"]
        POLL["Stateless Polling (ADR-011)<br/>Checkout Lock: 15s · Admin Dashboard: 30s"]
        POP["Lazy Popup Engine (< 15 KB)<br/>Checks Auth State & localStorage Caps"]
    end

    SC --> SSRAPI --> CDN
    SC -.->|"Hydrates Shell"| HYD
    HYD --> POLL
    HYD --> POP
```

*   **Internal SSR Read Token (`X-SSR-Internal-Key`):** Prevents Vercel shared egress IPs from triggering L0 per-IP rate limits during SSR regeneration. Strictly permitted on read-only cacheable public `GET` routes; rejected on all mutations and authenticated routes.
*   **Strict `Cache-Control` Split:**
    *   Public unauthenticated reads (`GET /v1/products`, `/v1/portfolio`, `/v1/theme`, `/v1/popups/active`): `Cache-Control: public, s-maxage=60, stale-while-revalidate=30`.
    *   All L1/L2 endpoints (`/v1/auth/*`, `/v1/cart/*`, `/v1/orders/*`, `/v1/quotes/*`, `/v1/admin/*`): `Cache-Control: private, no-store, max-age=0`.
*   **Image Resize DoS Guard:** `next.config.ts` hardcodes `images.deviceSizes: [360, 640, 750, 828, 1080, 1200, 1440]` and `images.imageSizes: [64, 128, 256, 384]` with `remotePatterns` locked exclusively to `cdn.craftique.com`.

### 5.2 Subdomain Content Security Policies (CSP)

| Surface | CSP Policy Highlights |
| :--- | :--- |
| **Storefront (`craftique.com`)** | `default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' https://cdn.craftique.com data:; frame-src https://challenges.cloudflare.com; connect-src 'self'; frame-ancestors 'none';` *(Zero Stripe/Razorpay scripts needed because both use hosted redirects.)* |
| **Admin (`admin.craftique.com`)** | `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https://cdn.craftique.com blob: data:; connect-src 'self' https://*.r2.cloudflarestorage.com; frame-ancestors 'none';` *(Allows direct browser R2 presigned PUTs only.)* |

### 5.3 Authentication, Impersonation & Guest Lookup Flows (`ADR-012`)

| Flow | Architectural Mechanism | Security Rule Enforced |
| :--- | :--- | :--- |
| **L1 Magic Link** | `POST /api/v1/auth/magic-link` generates 32-byte random token, stores `SHA-256(token)` in Redis (`magic:{hash}`, `EX 900`), emails link to Storefront `/auth/verify` which submits token in `POST` body to redeem once and claim matching guest orders. | Single-use; never logged; Denial-of-Wallet email cap (`1/min/email`). |
| **L1 Google OAuth 2.0** | Authorization Code flow with **PKCE (`S256`)** + random `state` bound to `HttpOnly` short-lived cookie (`EX 300`); exchanges code server-side in Fastify and auto-claims matching guest orders. | Prevents login CSRF and token interception. |
| **L2 Admin 2FA & Sliding Session** | Argon2id password check (dummy Argon2id run if email unknown) → TOTP verify (atomic Redis `INCR` lockout on `IP + Account ID`: 3 fails = 30m) → issues `RS256` JWT (4h absolute cap, zero refresh token) + sets Redis `admin:sess:{jti}` (`EX 900`). Every authenticated request slides TTL to `900s`; logout runs `DEL admin:sess:{jti}`. | True 15-min sliding idle timeout + instant stolen-laptop revocation + zero refresh token risk. |
| **Admin Read-Only Impersonation** | `POST /api/v1/admin/impersonate` writes `AuditLog` (`SECURITY_IMPERSONATION`) and stores a 30s single-use opaque code in Redis (`impersonate:code:{id}`). Admin opens Storefront `/impersonate`, which exchanges the code in a `POST` body for a read-only `HttpOnly` cookie (`readOnly: true`). | Zero JWTs in URLs (`09` §4.5); Fastify rejects all mutating requests carrying `readOnly: true`. |
| **Guest Order Tracking** | Customer enters Order ID + Access Token (or clicks emailed link whose fragment/param is stripped via `history.replaceState`) and submits `POST /api/v1/orders/lookup` with `{ orderId, accessToken }` in JSON body. | Never transmits `GuestAccessToken` in Fastify API query strings (`09` §4.5). |

---

## 6. Redis Speed Layer, Lua Concurrency & Circuit Breaker

Redis runs on Railway's India private network with **`maxmemory-policy noeviction`** so active checkout locks, Admin sessions, `jti` revocations, and BullMQ jobs can never be silently evicted under memory pressure.

### 6.1 Complete Redis Keyspace Catalog

| Purpose | Key Pattern | Type | TTL | Notes |
| :--- | :--- | :--- | :---: | :--- |
| **Standard Variant Locks** | `lock:variant:{variantId}` | Hash (`{userId: qty}`) + ZSET expiry index | `600s` | Managed atomically via Lua script (supports both 1-of-1 and small-batch stock `> 1`). |
| **Quote Payment Lock** | `lock:quote:{quoteId}:{DEPOSIT\|FINAL_BALANCE}` | String (`customerId`) | `600s` | `SET NX EX 600`; blocks double-tab deposit or final balance payment. |
| **Shopping Cart** | `cart:{sessionOrCustomerId}` | Hash (`{variantId: qty}`) | `7 days` | Unlocked ephemeral cart; cleared on successful order checkout. |
| **L1 JWT Revocation** | `blocklist:jti:{jti}` | String (`1`) | `<= 900s` | Remaining access token lifetime on Customer logout. |
| **L2 Admin Sliding Session** | `admin:sess:{jti}` | String (`ipHash`) | `900s` (sliding) | Checked and refreshed (`EXPIRE 900`) on every Admin request; `DEL` on logout. |
| **Admin 2FA Lockout** | `lockout:admin:{ip}:{accountId}` | String (counter) | `1800s` | Atomic `INCR` + `EXPIRE`; blocks at `>= 3` failures. |
| **API Rate Limits** | `rl:{tier}:{key}:{routeGroup}` | ZSET / Counter | `60s` / `3600s` | Sliding-window enforcement per L0/L1/L2 tier. |
| **Email Rate Limits** | `rl:email:addr:{hash}` / `rl:email:ip:{ip}` | String (counter) | `60s` / `3600s` | Enforces `1/min/address` and `5/hr/IP` Denial-of-Wallet caps. |
| **Idempotency Cache** | `idem:{route}:{key}` | String (JSON response) | `24 hours` | Required on `/checkout/initiate` and `/admin/refunds`. |
| **Magic Link / Impersonation** | `magic:{sha256}` / `impersonate:code:{id}` | String (JSON) | `900s` / `30s` | Single-use `GETDEL` consumption. |
| **BullMQ Queues** | `bull:{queueName}:*` | BullMQ structures | Managed | `webhooks`, `emails`, `refunds`, `maintenance`. |

### 6.2 Atomic Lua Multi-Item Reservation & Safe Release (`ADR-004`)

Using a plain `SET NX` breaks when `inventoryCount > 1` or when a stale tab deletes another buyer's lock. Fastify executes two versioned Lua scripts:
1. **Acquire (`lock-acquire.lua`):** For multi-item carts, `variantId`s are sorted lexicographically (preventing deadlocks). For each variant, Lua prunes expired entries, computes `activeReserved = sum(all active entries)`, verifies `activeReserved + requestedQty <= dbInventoryCount`, and writes the caller's reservation with a `600s` expiry. If any item fails, Fastify immediately runs compensating release on previously acquired items and returns `409 ITEM_LOCKED`.
2. **Release (`lock-release.lua`):** On `DELETE /v1/checkout/lock`, Lua verifies the caller owns the entry (`callerId`) before removing it — guaranteeing Customer A's expired tab can never wipe Customer B's active lock.

```mermaid
sequenceDiagram
    autonumber
    participant API as Fastify Checkout Service
    participant RD as Redis (Lua Engine)
    participant PG as PostgreSQL

    API->>PG: Read Variant inventoryCount & INR Prices (Sorted by variantId)
    loop Each Sorted Variant in Cart
        API->>RD: EVAL lock-acquire.lua (variantId, callerId, qty, inventoryCount, 600s)
        alt Sufficient Unreserved Stock
            RD-->>API: 1 (Reserved)
        else Insufficient Stock
            RD-->>API: 0 (Conflict)
            API->>RD: EVAL lock-release.lua (Compensating Rollback on Prior Variants)
            API-->>API: Abort & Return 409 ITEM_LOCKED
        end
    end
    API->>PG: Create PENDING Order + OrderItems (Price Snapshot)
```

### 6.3 Fail-Closed Redis Circuit Breaker

```mermaid
stateDiagram-v2
    [*] --> CLOSED: Normal Operation (< 20ms)
    CLOSED --> OPEN: 3 Consecutive Timeouts (> 150ms) or Connection Errors
    OPEN --> HALF_OPEN: 15s Cooldown Elapsed
    HALF_OPEN --> CLOSED: Single PING Probe Succeeds
    HALF_OPEN --> OPEN: Probe Fails

    note right of OPEN
        Checkout Initiate -> 503 Service Unavailable
        Rate Limiter -> 503 Service Unavailable
        Admin Auth -> 503 Service Unavailable
        Public Cached Catalog -> Served from Next.js Edge
    end note
```

---

## 7. Payment Abstraction & Ack+Queue Worker Topology

Both **Stripe Checkout** and **Razorpay Payment Links** implement the uniform `PaymentProvider` interface (`createCheckout`, `createRefund`, `verifyWebhook`, `normalizeEvent`) returning `{ orderId, paymentUrl }` for hosted redirect checkout (`ADR-007`).

### 7.1 Webhook Metadata Routing & Ack+Queue Pipeline

Every checkout session embeds signed metadata `{ kind: "STANDARD_ORDER" | "QUOTE_DEPOSIT" | "QUOTE_FINAL_BALANCE", entityId }` so the BullMQ worker routes confirmations deterministically:

```mermaid
sequenceDiagram
    autonumber
    participant GW as Stripe / Razorpay
    participant API as Fastify /v1/webhooks/:gw<br/>(1 MB Raw Body Scope)
    participant PG as PostgreSQL
    participant Q as Redis BullMQ<br/>(webhooks queue)
    participant WRK as Co-located Worker
    participant MAIL as Resend + React-PDF

    GW->>API: POST Signed Webhook Event
    API->>API: Verify IP (Stripe strict / Razorpay env CIDR) +<br/>timingSafeEqual(HMAC) + Timestamp < 5m
    API->>PG: INSERT INTO WebhookEvent (id) ON CONFLICT DO NOTHING
    alt Duplicate Event
        API-->>GW: 200 OK (Already Processed)
    else New Event
        API->>Q: Enqueue Normalized Event (Retry: 5x Exponential, DLQ on Fail)
        API-->>GW: 200 OK (Ack < 100ms)
    end

    WRK->>Q: Dequeue Event
    alt charge.dispute.created
        WRK->>PG: Override Order -> DISPUTED + Flag Admin Alert
    else payment_intent.succeeded (STANDARD_ORDER)
        WRK->>PG: BEGIN: UPDATE Variant SET inventoryCount = inventoryCount - qty<br/>WHERE id = $1 AND inventoryCount >= qty
        alt Stock Available (1 Row Updated)
            WRK->>PG: Order -> PAID · COMMIT
            WRK->>Q: Release Lua Lock & Clear Cart
            WRK->>MAIL: Generate React-PDF Receipt & Email Customer
        else Stock Exhausted / Late Payment (0 Rows Updated)
            WRK->>GW: PaymentProvider.createRefund(fullAmount)
            WRK->>PG: Order -> REFUNDED_OUT_OF_STOCK
            WRK->>MAIL: Email Auto-Refund Notice
        end
    else payment_intent.succeeded (QUOTE_DEPOSIT / FINAL_BALANCE)
        WRK->>PG: Update Quote -> DEPOSIT_PAID or COMPLETED
        WRK->>Q: Release lock:quote:{id}
        WRK->>MAIL: Email Confirmation + React-PDF Invoice
    end
```

---

## 8. Media Security, Structured Design Tokens & Creative Popup Delivery

### 8.1 Direct-to-R2 Presigned Uploads with 4 KB Magic-Byte Verification (`ADR-010`)

A `HEAD` request alone trusts the uploader-supplied `Content-Type` header. Fastify verifies true binary file signatures without buffering whole images or touching local disk:

```mermaid
sequenceDiagram
    autonumber
    participant AD as Admin Panel (L2)
    participant API as Fastify API
    participant R2 as Cloudflare R2

    AD->>API: POST /api/v1/admin/media/presign {filename, contentType, sizeBytes}
    API->>API: Validate Allowed MIME (JPEG/PNG/WebP/AVIF) & Size Cap (<= 10 MB)
    API-->>AD: {uploadUrl (SigV4 PUT, 5m TTL), objectKey, publicUrl}
    AD->>R2: PUT uploadUrl (Direct Binary Upload)
    R2-->>AD: 200 OK
    AD->>API: Save Product / Portfolio / PopupCampaign with objectKey
    API->>R2: GET objectKey (Range: bytes=0-4099 — Max 4 KB in RAM)
    R2-->>API: First 4 KB Bytes
    API->>API: Inspect Binary Magic Bytes (JPEG/PNG/WebP/AVIF)
    alt Valid Image Signature
        API->>API: Persist URL in PostgreSQL
        API-->>AD: 200 OK
    else Spoofed File (.exe / .svg / .html)
        API->>R2: DELETE objectKey Immediately
        API-->>AD: 400 INVALID_MEDIA_SIGNATURE
    end
```

All served assets flow through `cdn.craftique.com` backed by Cloudflare Image Resizing (or `Content-Disposition: attachment` on raw bucket paths) to neutralize polyglot payloads. Any presigned upload never attached to a saved record is purged after 24 hours by the weekly `cleanup-r2` cron.

### 8.2 Structured Design Controls, Cache Revalidation & Creative Popup Delivery (`ADR-002`, `ADR-005`)

```mermaid
flowchart LR
    subgraph ADMIN["Admin Studio (L2)"]
        DES["Design Controls<br/>Layout · Colors · Fonts · Radii"]
        POP["Creative Popup Builder<br/>Archetype · Motion · Schedule · Relative CTA"]
        WCAG["Shared @craftique/shared<br/>WCAG 2.1 AA Validator (>= 4.5:1)"]
    end

    subgraph API["Fastify API"]
        ZOD["Zod .strict() + isomorphic-dompurify<br/>(Zero Raw CSS / HTML / External CTAs)"]
        PG[("PostgreSQL<br/>ThemeSetting + PopupCampaign")]
        REV["Signed POST /api/revalidate<br/>(Tags: theme / popups / products / portfolio)"]
    end

    subgraph SF["Storefront (Next.js 15)"]
        SSR["SSR Injects :root CSS Vars<br/>+ Cached Active Popups (s-maxage=60)"]
        LAZY["Lazy Popup Engine (< 15 KB · Zero CLS)<br/>Hard Suppressed on /checkout/* & Payment Routes<br/>localStorage Caps · Max 1 Modal · Esc + Focus Trap"]
    end

    DES --> WCAG --> ZOD
    POP --> WCAG --> ZOD
    ZOD --> PG --> REV
    REV -->|"200 OK (Instant Purge)"| SSR
    REV -.->|"Timeout / Non-2xx -> API Returns 207 Multi-Status<br/>Passive Refresh <= 60s"| SSR
    SSR --> LAZY
```

---

## 9. L3 Private Cron Automation, React-PDF & Email Architecture

### 9.1 Private Network L3 Cron Schedule (`ADR-008`)

Railway Native Cron triggers call Fastify strictly over Railway's private internal network with `X-System-API-Key` (never exposed to browser CORS):

| Cron Job | Schedule | Endpoint | Action & Safety Guard |
| :--- | :--- | :--- | :--- |
| **Expire Stale Quotes** | Hourly (`0 * * * *`) | `POST /v1/system/cron/expire-quotes` | Transitions `QUOTED` and `ACCEPTED` quotes with `> 48h` inactivity to `EXPIRED`. |
| **Expire Stale Pending Orders & 24h Abandoned Email** | Hourly (`15 * * * *`) | `POST /v1/system/cron/abandoned-checkouts` | (1) Marks unpaid `PENDING` orders `> 30m` old as `CANCELLED`; (2) emails one reminder for unpaid `CANCELLED` orders `> 24h` old where `abandonedEmailSentAt IS NULL`, then stamps `abandonedEmailSentAt = NOW()`. |
| **DPDP PII Anonymization** | Nightly (`0 2 * * *` IST) | `POST /v1/system/cron/anonymize-customers` | Scrubs `email`, `name`, `passwordHash` on customers where `deletedAt IS NOT NULL` while keeping `Order`/`Quote` ledgers intact. |
| **R2 Orphan Media Cleanup** | Weekly (`0 3 * * 0` IST) | `POST /v1/system/cron/cleanup-r2` | Lists R2 objects `> 24h` old not referenced by `Product`, `PortfolioItem`, or `PopupCampaign` and deletes them. |

### 9.2 React-PDF & Email Processing Architecture

```mermaid
flowchart LR
    API["Fastify API"] -->|"On-Demand Download<br/>(Rate-Limited Stream)"| PDF1["React-PDF Renderer<br/>Zero Puppeteer / Zero SSRF"]
    API -->|"Enqueue Async Email/PDF"| Q["BullMQ: emails queue"]
    Q --> WRK["Co-located Worker"]
    WRK --> CAP{"Redis Denial-of-Wallet Check<br/>(<= 1/min/email & <= 5/hr/IP)"}
    CAP -->|"Exceeded"| DROP["Log Masked Warning & Defer"]
    CAP -->|"Allowed"| PDF2["React-PDF Attachment Buffer"]
    PDF2 --> RES["Resend API<br/>(SPF + DKIM + DMARC p=reject)"]
```

*   **Zero Puppeteer:** All receipts, packing slips, and quote invoices render via `@react-pdf/renderer` using pure data props and verified R2 brand logo buffers, eliminating headless Chromium RAM spikes, HTML XSS, and internal-IP SSRF (`09` §6.3).
*   **Server-Side DOMPurify:** Tiptap CMS content and formatted Popup copy pass through `isomorphic-dompurify` in Fastify prior to database writes.

---

## 10. PostgreSQL Migration Discipline, Pool Split & Secret Isolation

### 10.1 Prisma Connection Pool & Migration Discipline

*   **Connection Budget (`connection_limit=10`):** Split cleanly as **API Server = `7` connections** and **BullMQ Worker = `3` connections**, with `pool_timeout=5` seconds. Pool saturation returns `503 Service Unavailable` rather than queueing unbounded memory.
*   **Immutable Migration Rule:** `prisma db push` is strictly **banned** in staging and production because it drops unmanaged SQL objects. Every raw PostgreSQL trigger (`trg_prevent_audit_mutation`, `trg_prevent_quote_mutation`), `CHECK ("inventoryCount" >= 0)` constraint, and partial unique slug index (`CREATE UNIQUE INDEX ... WHERE "deletedAt" IS NULL`) is checked into `apps/api/prisma/migrations/*/migration.sql` and applied automatically via `prisma migrate deploy` during Railway's pre-deploy release phase.
*   **Admin CLI Break-Glass:** Disaster-recovery scripts (`apps/api/src/cli/admin-recover.ts` for lost 2FA devices and `admin-update-email.ts` for changing the owner's login email) run exclusively via Railway private one-off CLI commands — zero HTTP routes exist for them.

### 10.2 Environment & Secret Isolation Matrix

| Variable Group | `apps/storefront` | `apps/admin` | `apps/api` + Worker | Client Bundle (`NEXT_PUBLIC_*`) |
| :--- | :---: | :---: | :---: | :---: |
| `DATABASE_URL`, `REDIS_URL` | ❌ | ❌ | ✅ | ❌ |
| `JWT_PRIVATE_KEY`, `JWT_PUBLIC_KEY` (`RS256`) | ❌ | ❌ | ✅ | ❌ |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `RAZORPAY_*` | ❌ | ❌ | ✅ | ❌ |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | ❌ | ❌ | ✅ | ❌ |
| `RESEND_API_KEY`, `TURNSTILE_SECRET_KEY`, `GOOGLE_OAUTH_SECRET` | ❌ | ❌ | ✅ | ❌ |
| `SYSTEM_CRON_KEY` | ❌ | ❌ | ✅ (+ Railway Cron) | ❌ |
| `CRAFTIQUE_PROXY_SECRET` | ✅ (Server Proxy) | ✅ (Server Proxy) | ✅ | ❌ |
| `SSR_INTERNAL_KEY`, `REVALIDATE_SECRET` | ✅ (Server Only) | ❌ | ✅ | ❌ |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `NEXT_PUBLIC_CDN_URL` | ✅ | ✅ (CDN Only) | ❌ | ✅ (Public Safe) |

```mermaid
flowchart LR
    NEXT["Compiled .next/static Bundles"] --> GREP["CI Secret Scanner<br/>Regex: sk_live_ · whsec_ · rzp_live_ ·<br/>DATABASE_URL · PRIVATE KEY"]
    GREP -->|"Match Found"| FAIL["FAIL BUILD IMMEDIATELY"]
    GREP -->|"Clean"| PASS["Allow Vercel Deploy"]
```

---

## 11. Resilience, Failure Modes & Degradation Matrix

| Failure Scenario | Detection Mechanism | System Behavior | Recovery Path |
| :--- | :--- | :--- | :--- |
| **Redis Outage / Timeout (`> 150ms`)** | Fastify Redis Circuit Breaker | **Fail Closed:** Checkout, rate-limited mutations, and Admin auth return `503 Service Unavailable`. Cached public Storefront pages stay up on Vercel edge. | Auto-recovers via `HALF_OPEN` probe every 15s once Railway Redis returns. |
| **PostgreSQL Pool Exhausted** | Prisma `pool_timeout=5s` | Returns `503 Service Unavailable`; prevents API memory crash. | Transient spike clears automatically; Worker stays capped at 3 connections. |
| **Next.js Revalidation Webhook Down** | HTTP timeout / non-2xx from `/api/revalidate` | DB write stays committed; Fastify returns **`207 Multi-Status`** alerting Admin. | Passive `s-maxage=60` refreshes Storefront within 60 seconds. |
| **Late Payment Webhook After Lock Expiry / Stockout** | PG `UPDATE ... WHERE inventoryCount >= qty` affects `0` rows | Worker triggers automatic full refund via `PaymentProvider.createRefund()`, marks `REFUNDED_OUT_OF_STOCK`, emails buyer. | Zero oversell; financial ledger stays reconciled. |
| **Duplicate / Out-of-Order Payment Webhook** | `WebhookEvent` PK conflict / `charge.dispute.created` priority | Duplicate returns `200 OK` with no-op; Dispute overrides `PAID` → `DISPUTED` and alerts Admin before shipment. | Fully idempotent; BullMQ DLQ captures unexpected worker crashes for replay. |
| **Abandoned R2 Presigned Upload** | Unreferenced object age `> 24h` | No impact on live storefront. | Weekly `cleanup-r2` cron deletes orphaned objects automatically. |
| **Admin Loses 2FA Device** | Admin unable to generate TOTP code | Uses single-use hashed Backup Code (`POST /v1/admin/login/recovery`) or runs Railway CLI `admin:recover`. | Issues recovery token / resets TOTP secret; logged to `AuditLog`. |

---

## 12. Observability, Trace Correlation & NFR Latency Budgets

### 12.1 End-to-End Trace Correlation & Log Hygiene

Every request carries a UUID `X-Request-Id` from Vercel Proxy → Fastify API → BullMQ job payload → Worker logs → HTTP response header. If an error occurs, Storefront/Admin surfaces that exact `requestId` in the UI error toast for instant log lookup. All Pino structured JSON logs pass through a sanitizer stripping `\n`, `\r`, and ANSI escape codes while masking emails (`j***@gmail.com`) and phone numbers (`+91-*****1234`).

### 12.2 NFR Latency Budget Breakdown

```mermaid
flowchart LR
    subgraph TTFB["Public Storefront TTFB (< 200ms Target)"]
        T1["Vercel Edge Cache Hit<br/>~25-60ms"]
        T2["Cache Miss -> Fastify SSR Read<br/>PG Indexed (< 50ms) + Render (~80ms)<br/>Total ~140-170ms"]
    end

    subgraph LOCK["Checkout Lock Acquisition (< 20ms Target)"]
        L1["Fastify -> Railway Internal Redis<br/>Private TCP (< 5ms) + Lua Eval (< 3ms)<br/>Total ~8-12ms"]
    end

    subgraph WH["Webhook Ack (< 100ms Target)"]
        W1["HMAC (< 2ms) + PG WebhookEvent INSERT (< 15ms)<br/>+ BullMQ Enqueue (< 5ms)<br/>Total ~25-40ms"]
    end
```

| NFR Target | Architectural Guarantee |
| :--- | :--- |
| **Storefront TTFB `< 200 ms`** (`NFR-P-01`) | Cookie-free SSR + `public, s-maxage=60` Vercel edge caching + On-Demand Revalidation. |
| **Redis Lock `< 20 ms`** (`NFR-P-02`) | Co-located Railway India private TCP Redis + single-roundtrip atomic Lua execution. |
| **Indexed DB Queries `< 50 ms`** (`NFR-P-03`) | Dedicated status/soft-delete/cursor indexes + isolated 7/3 connection pools. |
| **Webhook Ack `< 100 ms`** (`NFR-P-04`) | Scoped raw-body HMAC + PK insert + BullMQ enqueue; all heavy DB/PDF/email work runs asynchronously. |
| **Lighthouse `> 90` & Popup `CLS = 0`** (`NFR-P-05/06`) | Lazy-loaded `< 15 KB` Popup Engine, allowlisted Next/Image WebP/AVIF sizes, zero third-party payment JS. |

---

**End of Document `03-SYSTEM-ARCHITECTURE.md` v1.0.**
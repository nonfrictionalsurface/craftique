# `docs/01-PLAN-AND-SCOPE.md`

**Document:** `docs/01-PLAN-AND-SCOPE.md`
**Project:** Craftique — Single-Vendor E-Commerce (Handcrafted + Custom)
**Version:** 1.2 (Reconciled with `00-DECISION-LOG.md` v2.0 & 23-Doc Tree)
**Status:** Locked — Foundational Scope Document
**Owner:** Shaghaf
**Purpose:** Single source of truth for what Craftique is, which surfaces and actors exist, what ships in Phase 1 (MVP), what defers to Phase 2 and Phase 3, what is permanently out of scope, and how the MVP is proven live on viva day. If any downstream document, screen, endpoint, or table contradicts this scope, this document wins until formally amended under §12.

> **Governed by:** `00-DECISION-LOG.md` (ADRs `ADR-001` through `ADR-012`)
>
> **Referenced by:** `00-DOC-TRACKER.md`, `02-REQUIREMENTS.md`, `03-SYSTEM-ARCHITECTURE.md`, `04-ACTORS-ROLES-PERMISSIONS.md`, `05-DOMAIN-MODEL.md`, `06-DATABASE-SCHEMA.md`, `07-API-AND-REALTIME-CONTRACTS.md`, `08-WORKFLOWS.md`, `09-SECURITY-AND-PLATFORM-RULES.md`, `10-TESTING-STRATEGY.md`, `shared/`, `storefront/`, `admin/`, `ops/`, `report/`, `viva/`.

---

## 1. Purpose of This Document

This document sits at the top of the Craftique specification tree alongside `00-DECISION-LOG.md`. It defines and locks:
*   What products and user-facing surfaces exist
*   Who operates and uses the platform across four trust tiers (`L0`–`L3`)
*   Exact Phase 1 (MVP) boundaries — both IN and OUT — per surface
*   Phase 2 (Growth) and Phase 3 (Scale) evolution paths
*   Core architectural invariants (1-of-1 concurrency, bespoke commissions, token-driven themes)
*   Permanent non-goals that are never built in any phase
*   The six-step live demo acceptance gate for viva day

It intentionally excludes SQL schemas, exact Zod request payloads, UI wireframes, and deployment commands — those belong to their dedicated downstream documents.

### 1.1 Master Document Hierarchy & Dependencies

```mermaid
flowchart TB
    subgraph W0["Wave 0 — Foundation & Architecture"]
        ADR["00-DECISION-LOG<br/>ADR-001 to ADR-012"]
        PLAN["01-PLAN-AND-SCOPE<br/>You are here"]
        REQ["02-REQUIREMENTS"]
        ARCH["03-SYSTEM-ARCHITECTURE"]
    end

    subgraph W1["Wave 1 — Security, Data & Core Logic"]
        ACT["04-ACTORS-ROLES-PERMISSIONS"]
        DOM["05-DOMAIN-MODEL"]
        DB["06-DATABASE-SCHEMA"]
        API["07-API-AND-REALTIME-CONTRACTS"]
        FLOW["08-WORKFLOWS"]
        SEC["09-SECURITY-AND-PLATFORM-RULES"]
        TEST["10-TESTING-STRATEGY"]
    end

    subgraph W2["Wave 2 — UI, Design & Comms Specs"]
        DS["shared/DESIGN-SYSTEM"]
        UI["shared/UI-COMPONENTS"]
        SF["storefront/STOREFRONT-SPEC"]
        AD["admin/ADMIN-SPEC"]
        COMMS["shared/EMAIL-AND-PDF-SPEC"]
    end

    subgraph W3["Wave 3 — Ops & Delivery"]
        DEP["ops/DEPLOYMENT-AND-DEMO"]
        CICD["ops/CI-CD"]
        RUN["ops/RUNBOOK"]
    end

    subgraph W4["Wave 4 — Academic & Viva"]
        REP["report/REPORT-CHAPTERS"]
        UML["report/DFD-AND-UML-DIAGRAMS"]
        VIVA["viva/VIVA-KIT"]
        GLOS["GLOSSARY"]
    end

    ADR --> PLAN
    ADR --> REQ
    ADR --> ARCH
    PLAN --> REQ
    PLAN --> ARCH
    REQ --> ARCH

    REQ --> ACT
    REQ --> DOM
    DOM --> DB
    ACT --> API
    DB --> API
    ACT --> SEC
    API --> SEC
    DOM --> FLOW
    API --> FLOW
    API --> TEST
    FLOW --> TEST
    SEC --> TEST

    PLAN --> DS
    DS --> UI
    API --> UI
    UI --> SF
    UI --> AD
    FLOW --> SF
    FLOW --> AD
    DB --> COMMS
    FLOW --> COMMS
    SEC --> COMMS

    ARCH --> DEP
    TEST --> DEP
    SEC --> CICD
    TEST --> CICD
    DEP --> RUN

    DEP --> VIVA
    ARCH --> UML
    DOM --> UML
    FLOW --> UML
    UML --> REP
    REP --> VIVA
    REP --> GLOS
```

### 1.2 Downstream Document Ownership

| Document | Single Source of Truth For |
| :--- | :--- |
| `00-DECISION-LOG.md` | Locked ADRs (`ADR-001` through `ADR-012`) and mandatory mitigations |
| `02-REQUIREMENTS.md` | Testable Functional (`FR-*`), Non-Functional (`NFR-*`), Business Rules, DPDP compliance, MoSCoW |
| `03-SYSTEM-ARCHITECTURE.md` | Monorepo layout, runtime topology, Redis circuit breaker, R2/revalidation/webhook pipelines |
| `04-ACTORS-ROLES-PERMISSIONS.md` | L0–L3 trust boundaries, permission matrix, JWT (`RS256`) + Argon2id + TOTP lifecycles, rate limits |
| `05-DOMAIN-MODEL.md` | Core entities, unified ERD, Order & Quote state machines, Redis key design, domain invariants |
| `06-DATABASE-SCHEMA.md` | Complete 21-model Prisma schema, indexes, DB oversell `CHECK` constraint, raw SQL immutability triggers |
| `07-API-AND-REALTIME-CONTRACTS.md` | REST endpoints, cursor pagination, Zod `.strict()` schemas, security headers, polling realtime (`15s`/`30s`) |
| `08-WORKFLOWS.md` | End-to-end sequence journeys, race-condition auto-refunds, quote revisions, DPDP cron execution |
| `09-SECURITY-AND-PLATFORM-RULES.md` | STRIDE threat model, SSRF/HPP/ReDoS/XSS defenses, CSP/CORS, supply chain & secret guards |
| `10-TESTING-STRATEGY.md` | Unit, integration, E2E, Redis concurrency race tests, webhook replay & security verification matrix |
| `shared/DESIGN-SYSTEM.md` | No-CSS design token schema, approved fonts, palettes, layout variants, WCAG AA contrast rules |
| `shared/UI-COMPONENTS.md` | Shared UI primitives, 10m lock countdown, Drive URL + Turnstile input, `409 STALE_DATA` conflict UI |
| `storefront/STOREFRONT-SPEC.md` | Customer Next.js 15 routes, SSR cache-tag map, PDP specs renderer, checkout, custom request & quote views |
| `admin/ADMIN-SPEC.md` | Isolated Admin subdomain routes, 2FA/idle-logout UX, product/order/custom-inbox CRUD, theme editor |
| `shared/EMAIL-AND-PDF-SPEC.md` | Resend transactional email templates and React-PDF receipt/invoice layouts |
| `ops/DEPLOYMENT-AND-DEMO.md` | Local setup, Railway India + Vercel + Cloudflare R2 deployment, seed script, live demo runbook |
| `ops/CI-CD.md` | GitHub Actions, frozen lockfiles, `.npmrc` scoping, Husky + Gitleaks, `.next` secret scanning |
| `ops/RUNBOOK.md` | `admin:recover` CLI break-glass procedure, Redis `503` recovery, dispute handling, backup restore |
| `report/` & `viva/` & `GLOSSARY.md` | Academic report chapters, Level 0–2 DFDs & UML diagrams, viva Q&A kit, canonical glossary |

---

## 2. The Product in One Page

**Craftique** is a single-vendor e-commerce platform purpose-built for a solo artisan selling **ready-to-ship 1-of-1 handcrafted goods** alongside **bespoke custom commissions** in Indian Rupees (INR).

*   **Storefront (`craftique.com`):** Customer-facing Next.js 15 SSR web application for catalog browsing, handmade specifications, packaging upsells, Redis-locked standard checkout, saved addresses, masonry portfolio showcase, custom commission requests via external links, quote acceptance, and deposit/balance payments.
*   **Admin Panel (`admin.craftique.com`):** Isolated "God Mode" Next.js 15 operations dashboard for the single owner — protected by mandatory TOTP 2FA and a 15-minute idle timeout — to manage inventory, direct R2 media uploads, standard orders, custom quotes/revisions, portfolio entries, immutable audit logs, read-only impersonation, and token-based theme settings.
*   **Shared Backend (`api.craftique.com`):** One Fastify API server + background job worker powering both frontends over a single PostgreSQL database (Prisma ORM) and Redis speed layer, enforcing every security rule, inventory lock, payment webhook, email dispatch, and PDF stream.

### 2.1 Whole-System Ecosystem & Data Flow

```mermaid
flowchart LR
    subgraph ACTORS["Actors (L0 - L3)"]
        CUS["Customer<br/>L0 Guest / L1 Registered"]
        ADM["Owner / Admin<br/>L2 God Mode (2FA)"]
        CRON["Scheduled Jobs<br/>L3 System Actor"]
    end

    subgraph SURFACES["2 Isolated Web Surfaces"]
        SF["Storefront<br/>Next.js 15 SSR<br/>craftique.com"]
        AD["Admin Panel<br/>Next.js 15<br/>admin.craftique.com"]
    end

    subgraph BACKEND["1 Shared Backend (Fastify)"]
        API["Fastify REST API<br/>Zod · CORS · CSRF · JWT"]
        WRK["Background Worker<br/>Ack+Queue · React-PDF"]
    end

    subgraph DATA["Data & Speed Layer"]
        PG[("PostgreSQL<br/>Prisma ORM · 21 Models")]
        RD[("Redis<br/>Locks · Cart · Blocklist · Rate Limits")]
    end

    subgraph EXT["External Services"]
        PAY["Stripe / Razorpay<br/>Hosted Checkout + Webhooks"]
        R2["Cloudflare R2<br/>Admin Media Storage"]
        TS["Cloudflare Turnstile<br/>Bot Protection"]
        MAIL["Resend<br/>Transactional Email"]
    end

    CUS -->|"HTTPS"| SF
    CUS -->|"Bot Challenge"| TS
    ADM -->|"HTTPS + 2FA"| AD
    ADM -->|"Direct Presigned PUT (ADR-010)"| R2

    SF -->|"REST API Only (ADR-011)"| API
    AD -->|"REST API Only (ADR-011)"| API
    CRON -->|"Internal API Key (ADR-008)"| API
    PAY -->|"Signed Webhook (L3)"| API

    API -->|"On-Demand Revalidate (ADR-005)"| SF
    API --> PG
    API --> RD
    API -->|"Enqueue Async Jobs"| WRK
    API -->|"Create Checkout / Presign"| PAY
    API -->|"Presign + HEAD Verify"| R2
    API -->|"Verify Token"| TS

    WRK --> PG
    WRK --> RD
    WRK -->|"Auto-Refund API"| PAY
    WRK -->|"Emails + PDF Attachments"| MAIL
```

---

## 3. Why Two Surfaces + One Shared API

Craftique deliberately splits into **two independent Next.js 15 codebases** communicating strictly with **one Fastify API server**.

### 3.1 Surface Separation & Security Boundary

```mermaid
flowchart TB
    subgraph FRONT["Frontend Codebases (Zero DB Access — ADR-011)"]
        SF["Storefront<br/>craftique.com<br/>SameSite=Lax Cookies"]
        AD["Admin Panel<br/>admin.craftique.com<br/>SameSite=Strict · Strict CSP"]
    end

    subgraph CHOKE["Single Security Choke Point"]
        API["Fastify API Server<br/>CORS · Rate Limits · Zod .strict() · JWT RS256 · CSRF · AuditLog"]
    end

    subgraph CORE["Persistence"]
        PG[("PostgreSQL")]
        RD[("Redis")]
    end

    SF -->|"L0/L1 Routes Only"| API
    AD -->|"L2 /v1/admin/* Only"| API
    API --> PG
    API --> RD
```

### 3.2 Rationale Per Separation

| Surface | Domain & Cookie Scope | Architectural Rationale |
| :--- | :--- | :--- |
| **Storefront** | `craftique.com` (`SameSite=Lax`) | Public, SEO-first Next.js 15 SSR web storefront (no PWA in Phase 1). Public catalog/portfolio/theme reads use `Cache-Control: public, s-maxage=60` with instant On-Demand Revalidation (`ADR-005`). All authenticated L1 endpoints strictly enforce `Cache-Control: private, no-store, max-age=0` to prevent CDN cache poisoning. |
| **Admin Panel** | `admin.craftique.com` (`SameSite=Strict`) | Isolated subdomain prevents any Storefront XSS or cookie leakage from reaching God Mode sessions. Enforces strict CSP, mandatory TOTP 2FA, 15-minute absolute idle timeout, and higher authenticated rate limits (`1000 req/min`). |
| **Fastify API Server** | `api.craftique.com` | **Single security and business-logic choke point (`ADR-011`).** Next.js Server Actions contain zero Prisma clients, zero database credentials, and zero mutation logic. Every `POST`/`PUT`/`DELETE` flows through Fastify's CORS, rate limiter, Zod validation, JWT blocklist, Redis lock, and PostgreSQL transaction pipeline. |

---

## 4. Actors & Trust Tiers (3 Actor Groups · 4 Trust Levels)

Craftique serves two human actor groups and one automated system actor across four strict trust levels (`L0`–`L3`):

| Trust Tier | Actor | Surface / Entry | Authentication | Primary Responsibilities |
| :---: | :--- | :--- | :--- | :--- |
| **L0** | **Guest Customer** | Storefront | Anonymous + Cloudflare Turnstile (custom forms) | Browse catalog & portfolio, manage Redis cart, acquire checkout locks, complete guest checkout, track order via `GuestAccessToken`, submit custom requests. |
| **L1** | **Registered Customer** | Storefront | Magic Link or Google OAuth → JWT `RS256` (15m) + Refresh (7d) | All L0 actions + claim guest orders, manage saved shipping addresses, view order/quote history, request quote revisions, accept quotes, pay deposits/balances, download PDF receipts, request DPDP anonymization. |
| **L2** | **God Mode Admin** | Admin Panel | Email + Password (`Argon2id`) + Mandatory TOTP 2FA → JWT `RS256` (15m, no refresh) | Manage products/variants/inventory/R2 media, fulfill standard orders, process custom inbox/quotes/revisions/final invoices, configure theme tokens, view audit logs, read-only customer impersonation. |
| **L3** | **System Actor** | Internal `/v1/system/*` & `/v1/webhooks/*` | Constant-time Internal API Keys (`cron`) / HMAC Signatures + IP Allowlist (`webhooks`) | Process payment & dispute webhooks asynchronously, execute stockout auto-refunds, expire stale 48h quotes, send 24h abandoned checkout emails, run nightly DPDP anonymization, purge weekly orphaned R2 files. |

### 4.1 Actor-to-Surface & Trust Boundary Map

```mermaid
flowchart LR
    L0["L0: Guest<br/>Zero Trust"] --> SF["Storefront<br/>craftique.com"]
    L1["L1: Registered Customer<br/>Low Trust · JWT + CSRF"] --> SF
    L2["L2: God Mode Admin<br/>High Trust · 2FA + Strict CSRF"] --> AD["Admin Panel<br/>admin.craftique.com"]
    L3["L3: System Actor<br/>Internal Trust · Keys / HMAC"] --> API["Fastify API<br/>api.craftique.com"]

    SF --> API
    AD --> API
```

### 4.2 The "God Mode" Admin & Its Hard Guardrails (`ADR-001`, `ADR-012`)

Phase 1 has **one** Admin account and **zero** admin sub-roles. However, "God Mode" does **not** mean unrestricted destructive database access — four immutable safety walls remain enforced even against the Admin:
1.  **Session & Recovery Security:** Mandatory TOTP 2FA, absolute 15-minute idle timeout, zero refresh tokens, instant logout revocation via Redis `jti` blocklist, atomic `IP + Account ID` lockout (3 failures = 30m), hashed backup codes, and server-CLI break-glass recovery (`admin:recover`). Admin **cannot** change their own login email via the UI.
2.  **Immutable Financial & Audit Ledgers:** PostgreSQL `BEFORE UPDATE OR DELETE` triggers block editing or deleting `AuditLog` rows; `ACCEPTED` quotes cannot be mutated in place (must create a `QuoteRevision`); products/variants referenced by historical `OrderItem` rows cannot be hard-deleted (`ON DELETE RESTRICT` + soft deletes).
3.  **Zero Code Injection (`ADR-002`):** Admin cannot input raw CSS or HTML. Theme updates use validated hex colors, approved font enums, and pre-built layout variants.
4.  **Audited Read-Only Impersonation (`FR-AD-012`):** Admin can preview the Storefront as a specific customer strictly in **read-only mode** (checkout/form actions disabled), automatically writing an immutable `SECURITY_IMPERSONATION` audit record.

### 4.3 The L3 System Actor (`ADR-008`)

Background automation never shares human credentials and never touches UI routes. Redis natively expires 10-minute checkout locks and 7-day carts via TTL without requiring a cleanup cron. The actual Phase 1 L3 workloads are:
*   **Payment & Dispute Webhooks (Event-Driven):** Verify gateway IP + HMAC signature + `< 5 min` replay timestamp, record `WebhookEvent.id`, return `200 OK` in `< 100ms`, and enqueue background processing.
*   **Hourly Quote Expiration Cron:** Expires `QUOTED` or `ACCEPTED` quotes with no action/deposit after 48 hours.
*   **Hourly Abandoned Checkout Cron:** Emails customers with `PENDING` orders older than 24 hours.
*   **Nightly DPDP Anonymization Cron:** Scrubs PII for accounts with `deletedAt IS NOT NULL` while retaining financial ledgers.
*   **Weekly R2 Orphan Cleanup Cron:** Removes unreferenced R2 objects older than 24 hours left behind by abandoned presigned uploads.

---

## 5. Phase Definitions & Evolution Roadmap

```mermaid
flowchart LR
    P1["Phase 1: MVP<br/>Ships for Viva"]
    P2["Phase 2: Growth<br/>Post-Viva Scaling"]
    P3["Phase 3: Scale<br/>Business Expansion"]

    P1 --> P2 --> P3

    P1 -.- P1D["Standard Buy + Redis/PG Double-Lock<br/>Saved Addresses · Packaging Upsells<br/>Custom Quotes + Revisions + Deposits<br/>R2 Presigned Media · No-CSS Themes<br/>God Mode 2FA · DPDP Anonymization"]
    P2 -.- P2D["Multi-Admin Roles (Fulfilment/Designer)<br/>Shipping Carrier APIs (Delhivery/Shiprocket)<br/>Live Chat / Support Tickets<br/>Multi-Currency · Coupons · Waitlists<br/>Email Marketing · Reviews & Wishlists"]
    P3 -.- P3D["B2B / Wholesale Portal<br/>Native Mobile App<br/>AI Recommendations<br/>Advanced BI & Accounting Exports"]
```

| Phase | Primary Goal | Scope Summary |
| :--- | :--- | :--- |
| **Phase 1 (MVP)** | Complete, secure single-operator commerce for both 1-of-1 standard items and bespoke commissions. | Storefront (SSR), God Mode Admin (2FA), Fastify + PostgreSQL + Redis, INR payments (Stripe/Razorpay), packaging upsells, saved addresses, custom requests via allowlisted URLs, quotes/revisions/deposits/final balance, portfolio CMS, token theme engine with instant revalidation, PDF receipts, DPDP anonymization. |
| **Phase 2 (Growth)** | Operational delegation and conversion optimization. | Multi-admin RBAC (Fulfilment, Designer, Support roles), automated shipping carrier APIs, live chat / support tickets, multi-currency checkout, coupon codes, product reviews, wishlists, back-in-stock waitlists, email marketing integrations. |
| **Phase 3 (Scale)** | Channel and enterprise expansion. | Wholesale / B2B ordering portal, native iOS/Android app, AI-assisted product recommendations, advanced BI & GST accounting exports. |

---

## 6. Phase 1 Scope (Complete In / Out Breakdown)

### 6.1 Phase 1 Scope Map

```mermaid
flowchart TB
    P1["Phase 1 MVP Scope"]

    P1 --> SF["Storefront (L0 / L1)<br/>Next.js 15 SSR"]
    P1 --> AD["Admin Panel (L2)<br/>God Mode Subdomain"]
    P1 --> SYS["System Actor (L3)<br/>Webhooks & Crons"]

    SF --> SF1["Catalog · Filters · Handmade JSON Specs"]
    SF --> SF2["Redis Cart · 10m Checkout Lock · Packaging Upsell"]
    SF --> SF3["Guest Checkout + Magic Link / OAuth + Saved Addresses"]
    SF --> SF4["Guest Token Tracking · Pre-Ship Cancel · PDF Receipts"]
    SF --> SF5["Masonry Portfolio · Custom Request (URL + Turnstile)"]
    SF --> SF6["Quote View · Revisions · Deposit & Final Balance · DPDP"]

    AD --> AD1["2FA Login · 15m Timeout · Backup Codes · CLI Recovery"]
    AD --> AD2["Dashboard (30s Polling) · Low-Stock & Dispute Alerts"]
    AD --> AD3["Product / Variant / JSON Specs CRUD · R2 Presign Upload"]
    AD --> AD4["Order Management · Manual Tracking · Manual Refunds"]
    AD --> AD5["Custom Inbox · Quotes (Locked Tax) · Revisions · Final Invoice"]
    AD --> AD6["Theme Tokens · On-Demand Revalidation · Audit Logs · Impersonate"]

    SYS --> SYS1["Ack+Queue Webhooks · Disputes · Stockout Auto-Refunds"]
    SYS --> SYS2["48h Quote Expiry · 24h Abandoned Checkout Email"]
    SYS --> SYS3["Nightly DPDP Anonymization · Weekly R2 Orphan Cleanup"]
```

### 6.2 Storefront (`craftique.com`) — IN vs. OUT

| IN (Phase 1 MVP) | OUT (Phase 2+) |
| :--- | :--- |
| Browse catalog, filter by category/material, cursor-paginated listings, dynamic OG tags & `sitemap.xml`. | Product reviews and star ratings. |
| View structured Handmade Specs (materials, care instructions, dimensions) rendered from JSON. | Multi-currency switcher (Phase 1 is INR-only). |
| Redis shopping cart (7-day TTL) + **10-minute Redis checkout lock** (`POST /v1/checkout/initiate`) + early lock release (`DELETE /v1/checkout/lock`). | Promotional coupon / discount codes. |
| Structured Packaging Upsell selection (e.g., Eco vs. Luxury gift box) calculated server-side in INR. | Wishlists and back-in-stock waitlists. |
| Guest checkout (email required) + Registered accounts (Email Magic Link or Google OAuth) with automatic **Guest-to-Registered order claiming**. | In-app live chat or support ticket portal. |
| **Saved shipping addresses** (`CustomerAddress`) for registered customers. | Progressive Web App (PWA) / offline service worker mode. |
| Abstracted multi-gateway checkout (Stripe / Razorpay hosted checkout — SAQ-A compliant). | Customer self-service automated refunds for discretionary cancellations. |
| Order history, **Guest order lookup via `GuestAccessToken`**, manual tracking links, pre-shipment cancellation (`PAID` + no tracking), and **React-PDF receipt/invoice downloads**. | |
| Masonry Portfolio gallery with pre-filled "Request Similar Custom" trigger. | |
| Custom Request form accepting **allowlisted `https://` URLs only** (Google Drive, Dropbox, Imgur) protected by **Cloudflare Turnstile**. | |
| Quote dashboard: view quote, request revisions, accept quote (with Consumer Protection non-refundable custom terms checkbox), pay Deposit, and pay Final Balance. | |
| DPDP account deletion request (`DELETE /v1/auth/me` → scheduled PII anonymization). | |

### 6.3 Admin Panel (`admin.craftique.com`) — IN vs. OUT

| IN (Phase 1 MVP) | OUT (Phase 2+) |
| :--- | :--- |
| Mandatory TOTP 2FA login, 15-minute absolute idle timeout, Redis `jti` revocation, atomic IP+Account lockout, backup codes, and CLI `admin:recover` break-glass. | Multi-admin RBAC (Fulfilment, Designer, Support roles). |
| "Morning Coffee" dashboard (30s polling): Daily Revenue, Pending Orders, Active Quotes, Low-Stock Alerts, and `DISPUTED` chargeback alerts. | Automated shipping carrier API integration (Delhivery / Shiprocket). |
| CRUD Categories, Products, Variants, and Handmade Specs (structured JSON, zero raw HTML), bulk soft-delete actions, and manual inventory adjustments logged to `InventoryHistory`. | Advanced BI dashboards and automated accounting exports. |
| Direct-to-**Cloudflare R2 Presigned PUT** image uploads (`ADR-010`) with server-side `HEAD` verification. | Email marketing campaign builder. |
| Standard order management: status progression, manual courier tracking numbers, printable PDF packing/receipt slips, and manual-click refunds (`Idempotency-Key` protected). | |
| **Custom Inbox:** inspect allowlisted reference URLs, request clarification (`NEEDS_INFO`), generate Quotes with **locked Tax Rate** and **Deposit %**, issue `QuoteRevision` updates, transition production states, and send Final-Balance invoices. | |
| Optimistic concurrency (`If-Match` header) preventing two-tab overwrite conflicts (`409 STALE_DATA`). | |
| **No-CSS Theme Engine:** choose pre-built layout (`CLASSIC`, `MINIMAL`, `GRID`), pick hex brand colors, choose approved fonts, and trigger **Next.js On-Demand Revalidation** (`207 Multi-Status` fallback). | |
| Portfolio CMS (upload showcase images via R2 presign, link showcase entries to catalog/custom flows). | |
| Immutable `AuditLog` viewer and audited **Read-Only Customer Impersonation** (`FR-AD-012`). | |

### 6.4 System Actor (`L3`) — IN

*   Idempotent **Ack+Queue** webhook ingestion for Stripe and Razorpay (IP allowlist + HMAC + `< 5 min` replay window + `WebhookEvent` PK deduplication).
*   **Automatic race-condition refunds** (`REFUNDED_OUT_OF_STOCK`) when a late payment webhook succeeds after stock hits `0` or a checkout lock has expired.
*   Chargeback override handling (`charge.dispute.created` → `DISPUTED` status + Admin alert).
*   Automated cron jobs: 48h quote expiration (hourly), 24h abandoned checkout email (hourly), DPDP PII anonymization (nightly), R2 orphaned image cleanup (weekly).
*   Transactional email delivery (Resend) and React-PDF receipt/invoice generation.

---

## 7. The 1-of-1 Inventory Concurrency Invariant (`ADR-004`)

Standard checkout for unique handmade items obeys one unbreakable rule: **a 1-of-1 item can never end up confirmed for two buyers.** This is protected by a two-layer shield: Redis for sub-20ms contention control, and PostgreSQL for transactional durability.

### 7.1 1-of-1 Inventory Locking & Race-Condition Sequence

```mermaid
sequenceDiagram
    autonumber
    actor U1 as Customer A
    actor U2 as Customer B
    participant API as Fastify API
    participant RD as Redis
    participant PG as PostgreSQL
    participant GW as Stripe / Razorpay
    participant WRK as Background Worker

    U1->>API: POST /v1/checkout/initiate {variantId, packagingId}
    API->>RD: SET lock:variant:123 "userA" NX EX 600
    RD-->>API: OK (10-min TTL acquired)
    API->>PG: Create PENDING Order + OrderItem (Server-calculated INR)
    API-->>U1: 201 Created {orderId, paymentUrl}

    U2->>API: POST /v1/checkout/initiate {variantId}
    API->>RD: SET lock:variant:123 "userB" NX EX 600
    RD-->>API: nil (Locked by Customer A)
    API-->>U2: 409 ITEM_LOCKED

    Note over U1,API: If Customer A cancels early -> DELETE /v1/checkout/lock releases key immediately

    U1->>GW: Complete Hosted Payment
    GW->>API: POST /v1/webhooks/{gw} (Signed L3 Event)
    API->>PG: INSERT WebhookEvent (Idempotency PK)
    API-->>GW: 200 OK (Ack < 100ms)
    API->>WRK: Enqueue Payment Confirmation Job

    WRK->>PG: BEGIN: UPDATE Variant SET inventoryCount = inventoryCount - qty WHERE id=123 AND inventoryCount >= qty
    alt Stock Available (Rows Updated = 1)
        WRK->>PG: UPDATE Order SET status = 'PAID' · COMMIT
        WRK->>RD: DEL lock:variant:123
        WRK-->>U1: Send Email + PDF Receipt
    else Stock Exhausted / Late Webhook (Rows Updated = 0)
        WRK->>GW: POST /refunds (Automatic Full Refund)
        WRK->>PG: UPDATE Order SET status = 'REFUNDED_OUT_OF_STOCK'
        WRK-->>U1: Send Auto-Refund Notification Email
    end
```

### 7.2 Fail-Closed Circuit Breaker & Invariant Rules

```mermaid
flowchart TD
    REQ["POST /v1/checkout/initiate"] --> PING{"Redis Reachable?"}
    PING -->|"No (Timeout / Down)"| FAIL["503 Service Unavailable<br/>Fail Closed — Zero Unprotected Checkouts"]
    PING -->|"Yes"| LOCK{"SET NX EX 600<br/>Acquired?"}
    LOCK -->|"No"| CONF["409 ITEM_LOCKED<br/>Show Countdown / Unavailable"]
    LOCK -->|"Yes"| ORD["Create PENDING Order<br/>Return Hosted Payment URL"]
```

| Invariant | Enforcement Mechanism |
| :--- | :--- |
| **No concurrent checkout for the same 1-of-1 variant** | Redis atomic `SET lock:variant:{id} {userId} NX EX 600` (locked per `variantId`, never `productId`). |
| **Lock self-heals on abandonment** | Native Redis 600s TTL plus explicit `DELETE /v1/checkout/lock` on intentional back-out (no DB lock table or lock-cleanup cron required). |
| **Zero oversells even if Redis restarts or payment arrives late** | PostgreSQL `CHECK ("inventoryCount" >= 0)` + conditional atomic decrement inside transaction; `0` rows updated triggers immediate automatic gateway refund (`REFUNDED_OUT_OF_STOCK`). |
| **Never fail open on Redis outage** | API circuit breaker immediately returns `503 Service Unavailable` rather than allowing unguarded checkouts. |

---

## 8. The Custom Commission Flow (`ADR-003`, `ADR-006`)

Bespoke commissions operate completely outside the shopping cart. Because customer file uploads are permanently banned, reference visuals rely strictly on allowlisted external URLs (`drive.google.com`, `dropbox.com`, `imgur.com`).

### 8.1 End-to-End Commission, Revision & Balance Sequence

```mermaid
sequenceDiagram
    autonumber
    actor C as Customer
    participant SF as Storefront
    participant API as Fastify API
    actor A as Admin (L2)
    participant GW as Stripe / Razorpay

    C->>SF: Submit Custom Form (Allowlisted URL + Description + Turnstile)
    SF->>API: POST /v1/custom-requests
    API-->>A: Custom Inbox: Status = REQUESTED

    opt Clarification Required
        A->>API: PUT /v1/admin/custom-requests/:id/status {NEEDS_INFO}
        API-->>C: Email: Fix Drive Link / Details
        C->>API: PUT /v1/custom-requests/:id {updatedUrl}
    end

    A->>API: POST /v1/admin/quotes {total, depositPct: 50, taxRateLocked}
    API-->>C: Email: Quote Ready (Status = QUOTED · 48h Expiry Clock)

    opt Customer Requests Revision
        C->>API: POST /v1/quotes/:id/request-revision {reason}
        API-->>A: Status = REVISION_REQUESTED
        A->>API: POST /v1/admin/quotes/:id/revise {newTotal, reason}
        API-->>C: Email: Revised Quote Ready (QuoteRevision logged)
    end

    C->>SF: Check "Non-Refundable Custom Terms" & Accept
    SF->>API: POST /v1/quotes/:id/accept
    API-->>C: Status = ACCEPTED (48h Deposit Clock starts)

    C->>API: POST /v1/checkout/initiate {quoteId, type: DEPOSIT}
    API-->>C: Redirect to Hosted Checkout (50% Deposit)
    C->>GW: Pay Deposit
    GW->>API: L3 Webhook: payment_intent.succeeded
    API-->>A: Status = DEPOSIT_PAID -> Notify "Start Production"

    A->>API: PUT /v1/admin/quotes/:id/status {IN_PRODUCTION}
    Note over A: Artisan crafts bespoke item
    A->>API: POST /v1/admin/quotes/:id/final-invoice
    API-->>C: Status = FINAL_PAYMENT_PENDING (Email Final Invoice)

    C->>API: POST /v1/checkout/initiate {quoteId, type: FINAL_BALANCE}
    C->>GW: Pay Final Balance
    GW->>API: L3 Webhook: payment_intent.succeeded
    API-->>A: Status = COMPLETED (Ready to Ship + PDF Receipt)
```

### 8.2 Why Customer File Uploads Are Permanently Banned

1.  **Zero Malware Surface:** Eliminates polyglot payloads, disguised executables, and server-side image parsing exploits on public unauthenticated endpoints.
2.  **SSRF & Protocol Protection:** Node.js `new URL()` validation strictly restricts inputs to `https://` URLs on `drive.google.com`, `dropbox.com`, and `imgur.com`, blocking `javascript:` and internal IPs.
3.  **Zero Storage Bloat:** Customer reference albums never consume Craftique's Cloudflare R2 quota (R2 is reserved strictly for Admin product/portfolio media via presigned uploads).
4.  **Bot Resistance:** Combining URL-only forms with Cloudflare Turnstile and a `3 req/hour/IP` L0 rate limit keeps the Admin's Custom Inbox clean.

---

## 9. The "No CSS" Theme Engine & Revalidation Pipeline (`ADR-002`, `ADR-005`)

The Admin customizes Craftique's seasonal aesthetics without ever writing CSS or HTML, and changes propagate instantly to the cached SSR Storefront.

### 9.1 Structured Token & Cache Revalidation Architecture

```mermaid
flowchart LR
    subgraph ADMIN["Admin Panel (L2)"]
        CP["Color Picker<br/>Hex Tokens"]
        FD["Font Dropdown<br/>Inter · Playfair · Roboto"]
        LV["Layout Variant<br/>CLASSIC · MINIMAL · GRID"]
    end

    subgraph API_LAYER["Fastify API"]
        ZOD["Zod .strict() Validator<br/>Zero CSS / HTML Allowed"]
        PG[("PostgreSQL<br/>theme_settings JSONB")]
        REV["Signed Revalidate Webhook"]
    end

    subgraph STORE["Storefront (Next.js 15 SSR)"]
        CACHE["Purge 'theme' Cache Tag"]
        VARS["Inject :root CSS Variables"]
        PAGE["Render Updated Boutique UI"]
    end

    CP --> ZOD
    FD --> ZOD
    LV --> ZOD
    ZOD --> PG
    PG --> REV
    REV -->|"200 OK (Instant)"| CACHE
    REV -.->|"If SF Unreachable -> 207 Multi-Status<br/>Passive Refresh <= 60s"| CACHE
    CACHE --> VARS --> PAGE
```

If Next.js is momentarily unreachable during a deployment, Fastify commits the PostgreSQL update and returns `207 Multi-Status` so the Admin never loses work while passive `s-maxage=60` caching refreshes within 60 seconds.

---

## 10. Demo Success Criteria (Viva Acceptance Gate)

By viva day, the following **six live end-to-end steps** must pass cleanly on the demo machine with live internet access.

### 10.1 Six-Step Live Demo Flow

```mermaid
flowchart LR
    S1["1 · 1-of-1 Lock<br/>2 Browsers Race<br/>Checkout Initiate"]
    S2["2 · Standard Buy<br/>Packaging Upsell +<br/>Gateway Webhook"]
    S3["3 · Custom Lead<br/>Drive URL +<br/>Turnstile Submit"]
    S4["4 · God Mode 2FA<br/>Isolated Admin<br/>TOTP Login"]
    S5["5 · Quote & Deposit<br/>Tax-Locked Quote +<br/>50% Deposit Paid"]
    S6["6 · Theme Update<br/>Token Save -> Instant<br/>SSR Revalidation"]

    S1 --> S2 --> S3 --> S4 --> S5 --> S6
```

### 10.2 Acceptance Checklist Per Step

| # | Step | Passes Only When |
| :---: | :--- | :--- |
| **1** | **1-of-1 Checkout Lock** | Browser A clicks **Initiate Checkout** (`POST /v1/checkout/initiate`) and acquires the 10-minute Redis lock; Browser B attempting checkout on the same 1-of-1 variant immediately receives `409 ITEM_LOCKED`. |
| **2** | **Standard Checkout + Upsell** | Browser A selects a Luxury Packaging upsell, completes Stripe/Razorpay test-mode payment, L3 webhook marks the order `PAID`, inventory decrements atomically to `0`, and PDF receipt is available. |
| **3** | **Custom Commission Request** | Customer submits the custom form with Turnstile + an allowlisted Google Drive link (`POST /v1/custom-requests`); an invalid/non-allowlisted URL or file payload is rejected with `400 VALIDATION_ERROR`. |
| **4** | **God Mode 2FA Login** | Admin logs in on the isolated Admin subdomain with Argon2id password + valid 6-digit TOTP code and lands on the dashboard with `SameSite=Strict` cookie active. |
| **5** | **Tax-Locked Quote & Deposit** | Admin opens the Custom Inbox, inspects the Drive link, sends a Quote with locked tax rate + 50% deposit; Customer accepts non-refundable terms and pays the 50% deposit, transitioning the quote to `DEPOSIT_PAID`. |
| **6** | **No-CSS Theme Revalidation** | Admin changes Primary Color / Layout token and clicks Save; Fastify validates tokens, triggers Next.js On-Demand Revalidation, and refreshing the Storefront renders the new theme immediately (or cleanly surfaces `207` fallback if revalidation is simulated down). |

**Release Rule:** If any single step above fails before viva day, secondary features are frozen or cut until all six steps pass reliably.

---

## 11. Explicit Permanent Non-Goals

These are **permanently excluded** across Phase 1, Phase 2, and Phase 3. No feature proposal may introduce them.

| Permanently Not Built | Architectural / Legal Reason |
| :--- | :--- |
| **Admin raw CSS / HTML injection** | Stored XSS, CSS exfiltration, and broken handcrafted visual integrity (`ADR-002`). |
| **Customer file uploads on forms** | Public malware ingestion risk and unbounded R2 storage costs; customers use allowlisted external URLs only (`ADR-003`). *(Admin product/portfolio uploads use direct R2 presigned URLs per `ADR-010`.)* |
| **Database mutations in Next.js Server Actions** | Bypasses Fastify rate limiting, CORS, Zod `.strict()`, JWT blocklist, and audit logging (`ADR-011`). |
| **Multi-vendor marketplace** | Craftique is architected strictly as a single-vendor boutique. |
| **Storing raw payment card data** | Violates PCI DSS SAQ-A boundary; all card capture stays on Stripe/Razorpay hosted pages (`ADR-007`). |
| **Selling or monetizing user PII** | Immutable privacy & DPDP Act 2023 rule (`ADR-009`). |
| **Digital downloadable products** | Physical handcrafted goods and bespoke physical commissions only. |

---

## 12. Scope & ADR Change Governance

Every proposed feature or modification is evaluated through this mandatory gate before any downstream doc or source file is edited.

```mermaid
flowchart TD
    R["Proposed Scope / Feature Change"] --> Q1{"Violates Permanent<br/>Non-Goal (§11)?"}
    Q1 -->|"Yes"| REJ1["Reject Permanently"]
    Q1 -->|"No"| Q2{"Changes a Locked ADR<br/>in 00-DECISION-LOG?"}
    Q2 -->|"Yes"| ADR["Amend 00-DECISION-LOG.md<br/>First (Bump Version)"]
    Q2 -->|"No"| Q3{"Required for Phase 1<br/>Viva Demo (§10)?"}
    ADR --> Q3
    Q3 -->|"Yes"| P1["Add to §6 Phase 1 IN<br/>Cascade to 02 -> 10"]
    Q3 -->|"No"| Q4{"Fits Phase 2 or 3<br/>Roadmap (§5)?"}
    Q4 -->|"Yes"| P2["Log in §5 Phase 2/3 Table"]
    Q4 -->|"No"| REJ2["Reject — Out of Product Vision"]
```

**Rule:** Scope changes are written into `01-PLAN-AND-SCOPE.md` (and `00-DECISION-LOG.md` if an ADR is affected) **before** touching downstream docs or code.

---

## 13. One-Paragraph Summary

**Craftique is a single-vendor INR e-commerce platform for handcrafted goods and bespoke commissions, architected as two isolated Next.js 15 web surfaces — Storefront (`craftique.com`, SSR) and God Mode Admin Panel (`admin.craftique.com`, 2FA) — communicating strictly through one shared Fastify API + Background Worker backed by PostgreSQL (Prisma), Redis, Cloudflare R2, Cloudflare Turnstile, Resend, and abstracted Stripe/Razorpay gateways. Across four trust levels (`L0` Guest, `L1` Registered Customer, `L2` God Mode Admin, `L3` System Actor), Phase 1 delivers Redis-locked 1-of-1 standard checkout backed by PostgreSQL `CHECK` stock failsafes and race-condition auto-refunds, packaging upsells, saved addresses, PDF receipts, DPDP anonymization, allowlisted-URL custom commissions with tax-locked quotes/revisions/deposits/final balances, direct-to-R2 presigned Admin media uploads, immutable audit logs, read-only impersonation, and a zero-CSS token theme engine with instant Next.js cache revalidation — verified by six live viva demo criteria. Phase 2 introduces multi-admin roles, shipping carrier APIs, live chat, coupons, reviews, and multi-currency; permanent non-goals include admin CSS/HTML injection, customer file uploads, Next.js Server Action DB mutations, multi-vendor support, raw card storage, user data selling, and digital downloads.**

---

**End of Document `01-PLAN-AND-SCOPE.md` v1.2.**
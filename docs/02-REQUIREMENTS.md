# `docs/02-REQUIREMENTS.md`

**Document:** `docs/02-REQUIREMENTS.md`
**Project:** Craftique — Single-Vendor E-Commerce (Handcrafted + Custom)
**Version:** 1.2 (Reconciled · Admin Design Controls & Creative Popup Engine Added)
**Status:** Locked — Foundational Requirements Specification (SRS)
**Owner:** Shaghaf
**Guide:** TBD
**Purpose:** Complete IEEE 830–aligned Software Requirements Specification for Craftique Phase 1. Defines all 51 Functional Requirements, 27 Non-Functional Requirements, 10 Business Rules, Acceptance Criteria, Hardware/Software specs, External Interfaces, Data Retention rules, Constraints, Assumptions, Compliance mappings, and Traceability. Every requirement is testable and carries a unique ID.

> **Derives from:** `00-DECISION-LOG.md` (`ADR-001`–`ADR-012`), `01-PLAN-AND-SCOPE.md` (§5, §6, §10, §11).
>
> **Referenced by:** `03-SYSTEM-ARCHITECTURE.md`, `04-ACTORS-ROLES-PERMISSIONS.md`, `05-DOMAIN-MODEL.md`, `06-DATABASE-SCHEMA.md`, `07-API-AND-REALTIME-CONTRACTS.md`, `08-WORKFLOWS.md`, `09-SECURITY-AND-PLATFORM-RULES.md`, `10-TESTING-STRATEGY.md`, `shared/`, `storefront/`, `admin/`, `ops/`.

---

## 1. Purpose and Scope

### 1.1 What This Document Owns

| Section | Owned Here | Downstream / Upstream Reference |
| :--- | :--- | :--- |
| **§1–§4** | Document scope, hierarchy, ecosystem context, definitions, user tiers (`L0`–`L3`) | `01-PLAN-AND-SCOPE.md` §2–§4 |
| **§5** | **51 Functional Requirements** (`FR-SF-*`, `FR-AD-*`, `FR-XC-*`) + Must-Have Acceptance Criteria | `01` §6, `07`, `08`, `10` |
| **§6** | **10 Unbreakable Business Rules** (`BR-01`–`BR-10`) | `00-DECISION-LOG.md`, `05` §6 |
| **§7** | **27 Non-Functional Requirements** (`NFR-P-*`, `NFR-S-*`, `NFR-U-*`, `NFR-D-*`) | `06` §6, `09` |
| **§8** | Hardware & Software Environment Requirements | `03-SYSTEM-ARCHITECTURE.md`, `ops/DEPLOYMENT-AND-DEMO.md` |
| **§9** | External Interface Specifications (Payment, R2, Turnstile, Resend, Revalidation) | `07`, `09`, `shared/EMAIL-AND-PDF-SPEC.md` |
| **§10** | Data Retention, Privacy & TTL Lifecycle Matrix | `05` §5, `06`, `09` §10 |
| **§11** | Technical/Business Constraints & Verifiable Assumptions | `00-DECISION-LOG.md`, `01` §11 |
| **§12** | Legal & Regulatory Compliance Matrix (DPDP Act 2023, IT Act 2000, Consumer Protection) | `09` |
| **§13** | Exact MoSCoW Breakdown & End-to-End Traceability Matrix | `08`, `10` |
| **§14** | Explicit Out-of-Scope Boundaries (Phase 2 Roadmap vs. Permanent Non-Goals) | `01` §5, §11 |

### 1.2 What This Document Does NOT Cover

| Topic | Canonical Owner |
| :--- | :--- |
| Architectural Decisions & Trade-Offs | `00-DECISION-LOG.md` |
| Monorepo Topology & Runtime Architecture | `03-SYSTEM-ARCHITECTURE.md` |
| Physical Prisma Models & Raw SQL Triggers | `06-DATABASE-SCHEMA.md` |
| Exact REST Payloads & Zod Schemas | `07-API-AND-REALTIME-CONTRACTS.md` |
| End-to-End Sequence Diagrams | `08-WORKFLOWS.md` |
| Automated Test Suites & Race Harnesses | `10-TESTING-STRATEGY.md` |
| UI Wireframes, Component States & Tokens | `shared/DESIGN-SYSTEM.md`, `shared/UI-COMPONENTS.md`, `storefront/STOREFRONT-SPEC.md`, `admin/ADMIN-SPEC.md` |
| Email Templates & React-PDF Layouts | `shared/EMAIL-AND-PDF-SPEC.md` |
| Deployment, CI/CD & Production Runbooks | `ops/DEPLOYMENT-AND-DEMO.md`, `ops/CI-CD.md`, `ops/RUNBOOK.md` |
| Level 0–2 DFDs & Academic UML Diagrams | `report/DFD-AND-UML-DIAGRAMS.md` |

### 1.3 Document Hierarchy & Requirement Flow

```mermaid
flowchart TB
    D00["00-DECISION-LOG<br/>ADR-001 to ADR-012"]
    D01["01-PLAN-AND-SCOPE<br/>Scope & Viva Gate"]
    REQ["02-REQUIREMENTS<br/>You Are Here<br/>51 FRs · 27 NFRs · 10 BRs"]

    D00 --> REQ
    D01 --> REQ

    REQ --> D03["03-SYSTEM-ARCHITECTURE"]
    REQ --> D04["04-ACTORS-ROLES-PERMISSIONS"]
    REQ --> D05["05-DOMAIN-MODEL"]
    REQ --> D06["06-DATABASE-SCHEMA"]
    REQ --> D07["07-API-AND-REALTIME-CONTRACTS"]
    REQ --> D08["08-WORKFLOWS"]
    REQ --> D09["09-SECURITY-AND-PLATFORM-RULES"]
    REQ --> D10["10-TESTING-STRATEGY"]

    REQ --> W2["Wave 2 Specs<br/>DESIGN-SYSTEM · UI-COMPONENTS<br/>STOREFRONT · ADMIN · EMAIL-PDF"]
```

### 1.4 SMART Verification Standard

Every requirement in §5 and §7 obeys **SMART**:
*   **Specific:** Declares one unambiguous system capability or invariant.
*   **Measurable:** Bound to concrete thresholds, HTTP status codes, TTLs, or WCAG ratios.
*   **Achievable:** Buildable within Phase 1 solo-developer and free-tier infrastructure limits.
*   **Relevant:** Traces directly to `01-PLAN-AND-SCOPE.md` and `00-DECISION-LOG.md`.
*   **Testable:** Proven pass/fail by automated or live demo verification in `10-TESTING-STRATEGY.md`.

---

## 2. Product Perspective

### 2.1 Ecosystem Context

Craftique replaces the error-prone "Instagram DM + Excel + Manual Bank Transfer + WhatsApp" workflow used by solo handmade artisans with a curated, secure boutique storefront and a single-operator God Mode operations center.

```mermaid
flowchart TB
    subgraph LEGACY["Legacy Artisan Workflow (Fragmented)"]
        L1["Instagram DMs<br/>Order Inquiries"]
        L2["Manual UPI / Bank<br/>Screenshot Checks"]
        L3["Spreadsheet Stock<br/>Double-Selling Risk"]
        L4["Lost WhatsApp<br/>Custom Notes"]
    end

    subgraph CRAFTIQUE["Craftique Platform (Unified Phase 1)"]
        SF["Storefront (Next.js 15 SSR)<br/>Catalog · Checkout · Custom · Popups"]
        AD["Admin Panel (Isolated Subdomain)<br/>God Mode 2FA · Design & Popup Studio"]
        API["Fastify API + Background Worker<br/>PostgreSQL · Redis · R2 · React-PDF"]
        SYS["L3 System Actor<br/>Signed Webhooks & 4 Crons"]
    end

    L1 -.->|replaced by| SF
    L2 -.->|replaced by| SF
    L3 -.->|replaced by| AD
    L4 -.->|replaced by| AD

    SF -->|"REST Only (ADR-011)"| API
    AD -->|"REST Only (ADR-011)"| API
    SYS -->|"Internal Keys / HMAC"| API
```

### 2.2 System Interfaces Summary

| Interface Category | Phase 1 Technology & Responsibility |
| :--- | :--- |
| **Human Surfaces** | Storefront (`craftique.com`, Next.js 15 SSR) and isolated Admin Panel (`admin.craftique.com`, Next.js 15). Zero Prisma/DB mutations in Next.js (`ADR-011`). |
| **Authentication** | Custom **JWT (`RS256`)** in `HttpOnly`/`Secure` cookies + Redis `jti` blocklist + **Argon2id** password hashing + TOTP 2FA (`ADR-012`). |
| **Payment Gateways** | Abstracted `PaymentProvider` routing to **Stripe** or **Razorpay** (hosted checkout, INR server-side pricing, manual & race-condition refunds, Ack+Queue webhooks — `ADR-007`). |
| **Speed & Lock Layer** | **Redis** (10-minute `SET NX` checkout locks, 7-day shopping carts, sliding-window rate limits, `jti` revocation blocklist, atomic IP+Account lockout counters). |
| **Object Storage** | **Cloudflare R2** via direct Admin Presigned PUT URLs (`ADR-010`) for product, portfolio, and creative popup artwork. |
| **Bot Protection** | **Cloudflare Turnstile** invisible CAPTCHA guarding public custom commission submissions. |
| **Communications & PDFs** | **Resend** (SPF/DKIM/DMARC transactional emails) and **React-PDF** (receipts, quote invoices, packing slips). |
| **Background Automation** | **L3 System Actor** executing signed webhooks and 4 scheduled crons (48h quote expiry, 24h abandoned checkout email, nightly DPDP anonymization, weekly R2 orphan cleanup). |

### 2.3 Predecessor Pain-Point Elimination

| Actor | Legacy Pain Point | Replaced By |
| :--- | :--- | :--- |
| **Customer** | Unclear handmade specs, zero checkout trust, manual price DMs, no order tracking. | Structured JSON specs, hosted INR checkout, instant PDF receipts, guest token tracking, guided custom quotes. |
| **Admin (Artisan)** | Overselling 1-of-1 crafts, forgetting custom quotes/deposits, hiring devs for seasonal look & promo banner tweaks. | Redis/PG double-lock, Custom Inbox with locked tax rates & deposits, No-CSS Design Controls & Creative Popup Studio. |

---

## 3. Definitions, References & Stakeholders

### 3.1 Canonical Definitions

| Term | Definition |
| :--- | :--- |
| **God Mode Admin (L2)** | The single owner account with full operational control, guarded by mandatory TOTP 2FA, 15m idle timeout, isolated subdomain, and DB immutability triggers (`ADR-001`). |
| **System Actor (L3)** | Non-human automation (4 internal cron jobs + Stripe/Razorpay webhooks) authenticating via constant-time internal API keys or gateway HMAC signatures (`ADR-008`). |
| **Design Tokens** | Admin-configurable structured JSON values (pre-built layout/header/hero enums, WCAG-verified hex colors, approved font pairings, radius/elevation scales) converted into `:root` CSS variables with zero raw CSS/HTML (`ADR-002`). |
| **Creative Popup Campaign** | An Admin-authored, scheduled, trigger-driven Storefront overlay (modal, spotlight, corner card, countdown reveal, or ribbon) composed strictly from approved JSON templates, motion presets, relative CTA paths, and R2 media — zero raw CSS/HTML/JS. |
| **Redis Checkout Lock** | An atomic `SET lock:variant:{variantId} {userId} NX EX 600` key preventing concurrent checkouts on 1-of-1 stock, reinforced by PostgreSQL `CHECK ("inventoryCount" >= 0)` (`ADR-004`). |
| **On-Demand Revalidation** | A signed Fastify-to-Next.js webhook immediately purging public SSR cache tags (`products`, `portfolio`, `theme`, `popups`) on Admin saves, degrading gracefully to `207 Multi-Status` (`ADR-005`). |
| **Presigned R2 Upload** | A short-lived S3-compatible PUT URL allowing the Admin browser to upload images directly to Cloudflare R2 without touching Fastify disk or RAM (`ADR-010`). |
| **Ack+Queue Webhook** | Returning `200 OK` within `< 100ms` after signature verification and `WebhookEvent` PK deduplication, offloading DB/refund work to a background worker (`ADR-007`). |
| **Optimistic Concurrency (`If-Match`)** | Passing a record's `updatedAt` timestamp in `If-Match` on Admin `PUT` requests to block silent two-tab overwrites (`409 STALE_DATA`). |
| **Read-Only Impersonation** | Admin previewing the Storefront as a specific customer with all mutating controls disabled in UI and rejected at the API, logged as `SECURITY_IMPERSONATION`. |
| **DPDP Anonymization** | Soft-deleting a customer (`deletedAt`) and scrubbing PII via nightly cron while preserving financial `Order` records for 8-year tax auditing (`ADR-009`). |

### 3.2 Standards & External References

*   **Engineering Standards:** IEEE 830-1998 (SRS), OWASP ASVS 4.0, WCAG 2.1 Level AA, PCI DSS SAQ-A.
*   **Indian Regulations:** Digital Personal Data Protection (DPDP) Act 2023, Information Technology Act 2000, Consumer Protection (E-Commerce) Rules 2020.
*   **Platform APIs:** Stripe REST/Webhooks API, Razorpay Orders/Webhooks API, Cloudflare R2 S3 API, Cloudflare Turnstile Siteverify API, Resend REST API.

### 3.3 Stakeholders & Trust Tiers

```mermaid
flowchart TB
    STK["Craftique Actors & Trust Boundaries"]
    STK --> L0["L0: Guest Customer<br/>Zero Trust · Public Storefront<br/>Browse · Cart · Lock · Guest Buy · Custom Form"]
    STK --> L1["L1: Registered Customer<br/>Low Trust · RS256 JWT (15m) + Refresh (7d)<br/>Saved Addresses · Quotes · Receipts · DPDP"]
    STK --> L2["L2: God Mode Admin<br/>High Trust · Argon2id + TOTP 2FA (15m Idle)<br/>Catalog · Orders · Custom Inbox · Design & Popups"]
    STK --> L3["L3: System Actor<br/>Internal Trust · Constant-Time Keys / HMAC<br/>Webhooks · Auto-Refunds · 4 Scheduled Crons"]
```

---

## 4. User Characteristics

### 4.1 God Mode Admin (`L2`)
*   **Profile:** Solo artisan / founder with low-to-medium technical literacy.
*   **Need:** Fast single-operator workflows to manage 1-of-1 stock, negotiate bespoke commissions, refresh seasonal store aesthetics, and launch eye-catching drop/sale popups without writing code.
*   **Hard Guardrails:** Zero raw CSS/HTML/JS inputs, mandatory TOTP 2FA, 15-minute absolute idle logout, cannot edit own login email via UI, cannot mutate `AuditLog` or accepted `Quote` rows.

### 4.2 Customer (`L0` Guest / `L1` Registered)
*   **Profile:** Mobile-first retail and bespoke craft buyer across desktop and 360px+ smartphones.
*   **Need:** Frictionless guest checkout, trustworthy handmade specifications, transparent custom quoting, unobtrusive creative announcements that never interrupt checkout, and full control over personal data deletion.

### 4.3 System Actor (`L3`)
*   **Profile:** Automated infrastructure (scheduled cron triggers and Stripe/Razorpay webhook delivery servers).
*   **Constraint:** Zero access to human UI or `/v1/admin/*` routes; operates strictly on `/v1/system/*` and `/v1/webhooks/*` with masked PII logging.

---

## 5. Functional Requirements (51 FRs)

### 5.1 Requirement ID Scheme
*   `FR-SF-001` – `FR-SF-020`: **Storefront** (Customer `L0` / `L1` — 20 FRs)
*   `FR-AD-001` – `FR-AD-018`: **Admin Panel** (God Mode `L2` — 18 FRs)
*   `FR-XC-001` – `FR-XC-013`: **Cross-Cutting & System** (`L3` / Platform — 13 FRs)

---

### 5.2 Storefront Functional Requirements (`FR-SF-*`)

| ID | Requirement | Priority | Traces To |
| :--- | :--- | :---: | :--- |
| **FR-SF-001** | Customer can browse published products, filter by category/material, and paginate via cursor pagination (`limit` + `cursor`). | **Must** | `01` §6.2, `07` §2.1 |
| **FR-SF-002** | Customer can view structured Handmade Specs (materials, dimensions, care instructions) rendered from validated JSON. | **Must** | `01` §6.2, `05` §2 |
| **FR-SF-003** | Initiating standard checkout (`POST /v1/checkout/initiate`) acquires a **10-minute Redis `SET NX` lock** per `variantId`, backed by PostgreSQL `CHECK ("inventoryCount" >= 0)` atomic decrement on payment confirmation. | **Must** | `ADR-004`, `01` §7 |
| **FR-SF-004** | Customer can select an active **Packaging Upsell** (e.g., Eco vs. Luxury gift box) at checkout with server-calculated INR pricing. | **Should** | `01` §6.2, `06` §3.3 |
| **FR-SF-005** | Guest (`L0`) can complete standard checkout without creating an account (email required for receipt and tracking token). | **Must** | `01` §6.2, `04` §4 |
| **FR-SF-006** | Customer can pay in **INR** through the abstracted payment layer routing to Stripe or Razorpay hosted checkout (SAQ-A compliant; server computes totals). | **Must** | `ADR-007`, `07` §6.2 |
| **FR-SF-007** | Customer can browse a responsive masonry Portfolio showcase of past handcrafted work. | **Must** | `01` §6.2 |
| **FR-SF-008** | Customer can submit a Custom Commission request from a dedicated form or pre-filled from any Portfolio item. | **Must** | `ADR-006`, `01` §8 |
| **FR-SF-009** | Custom request form accepts **only allowlisted `https://` reference URLs** (`drive.google.com`, `dropbox.com`, `imgur.com`) validated via `new URL()`; file buffers and non-HTTPS schemes are rejected. | **Must** | `ADR-003`, `09` §4.2 |
| **FR-SF-010** | Public Custom Request submission is protected by **Cloudflare Turnstile** invisible CAPTCHA verified server-side. | **Must** | `04` §6, `07` §6.4 |
| **FR-SF-011** | Customer can view a Quote, explicitly check the **Non-Refundable Custom Terms** box (Consumer Protection compliance), accept the quote, pay the **Deposit**, and later pay the **Final Balance**. | **Must** | `ADR-006`, `08` §4.2 |
| **FR-SF-012** | Customer can view order history and manual tracking links; guests track via hashed `GuestAccessToken`; eligible `PAID` orders without tracking can be cancelled pre-shipment. | **Must** | `07` §6.3, `08` §7.1 |
| **FR-SF-013** | Registered customer (`L1`) can request account deletion (`DELETE /v1/auth/me`), triggering immediate session revocation and scheduled DPDP PII anonymization while retaining order ledgers. | **Must** | `ADR-009`, `08` §7.2 |
| **FR-SF-014** | Storefront renders Admin-published **Creative Popup Campaigns** (`GET /v1/popups/active`) honoring triggers (delay, scroll %, exit intent, landing), route/audience rules, priority order, `localStorage` frequency caps, max 1 modal per page load, relative-only CTAs, keyboard accessibility, `prefers-reduced-motion`, and **permanent suppression on checkout/payment routes**. | **Must** | `ADR-002`, `09` §4.3 |
| **FR-SF-015** | Customer can manage an ephemeral Redis shopping cart (`GET/POST/PUT/DELETE /v1/cart/items`, 7-day TTL) displaying server-calculated INR subtotals without locking inventory until checkout initiation. | **Must** | `05` §5.2, `07` §6.1 |
| **FR-SF-016** | Customer can register/authenticate via Email Magic Link or Google OAuth (`L1`), automatically claiming prior guest orders matching their verified email address. | **Must** | `ADR-012`, `08` §7.1 |
| **FR-SF-017** | Registered customer (`L1`) can create, update, delete, and select **Saved Shipping Addresses** (`CustomerAddress`) during checkout. | **Should** | `01` §6.2, `06` §3.1 |
| **FR-SF-018** | Customer can update their reference URL when Admin flags a request `NEEDS_INFO` and submit structured revision requests (`POST /v1/quotes/:id/request-revision`) on `QUOTED` offers. | **Should** | `08` §4.1 |
| **FR-SF-019** | Customer can download **React-PDF** receipts for paid standard orders and invoices for quoted/paid custom commissions. | **Should** | `07` §6.3, `01` §6.2 |
| **FR-SF-020** | Checkout UI polls `GET /v1/cart` every 15 seconds to display the active 10-minute lock countdown and calls `DELETE /v1/checkout/lock` to release inventory immediately if the customer backs out intentionally. | **Must** | `ADR-011`, `07` §6.2, §9 |

---

### 5.3 Admin Panel Functional Requirements (`FR-AD-*`)

| ID | Requirement | Priority | Traces To |
| :--- | :--- | :---: | :--- |
| **FR-AD-001** | Admin views a "Morning Coffee" dashboard (30s polling) displaying Daily Revenue (INR), Pending Orders, Active Quotes, Low-Stock counts, and urgent `DISPUTED` chargeback alerts. | **Must** | `01` §6.3, `07` §7.1, §9 |
| **FR-AD-002** | Admin can CRUD Products, Variants, and Handmade Specs (structured JSON, zero HTML), execute bulk soft-deletes, and reuse URL slugs of soft-deleted products without violating uniqueness. | **Must** | `06` §4.2, `07` §7.3 |
| **FR-AD-003** | Admin receives low-stock alerts and can manually adjust variant inventory counts with mandatory reason codes logged to `InventoryHistory`. | **Should** | `06` §3.2, `07` §7.3 |
| **FR-AD-004** | Admin can manage standard Orders, advance fulfilment statuses, and input manual courier tracking numbers (`PUT /v1/admin/orders/:id/status`). | **Must** | `01` §6.3, `07` §7.4 |
| **FR-AD-005** | Admin operates a Custom Inbox to review `REQUESTED` leads, open allowlisted Drive/Dropbox/Imgur links in a new tab, flag `NEEDS_INFO`, reject unfeasible leads, or generate formal Quotes. | **Must** | `ADR-006`, `08` §4.1 |
| **FR-AD-006** | Admin can configure a Quote's total INR price, **Deposit %** (e.g., 50%), transition `DEPOSIT_PAID` → `IN_PRODUCTION`, and issue the **Final Balance Invoice** (`FINAL_PAYMENT_PENDING`). | **Must** | `01` §8.1, `08` §4.2 |
| **FR-AD-007** | System permanently locks `taxRateLocked` on Quote generation; accepted quotes and final invoices strictly honor that locked rate regardless of later tax changes. | **Must** | `05` §6 (`INV-01`), `06` §7 |
| **FR-AD-008** | Admin can customize the Storefront's visual identity through **Structured Store Design Controls** — selecting pre-built Layout Presets (`CLASSIC`, `MINIMAL`, `GRID`), Header/Hero variants, validated Hex Color/Surface tokens (with live WCAG 2.1 AA contrast validation), approved Display/Body Font pairings (`Inter`, `Playfair Display`, `Roboto`), and Corner Radius/Elevation tokens — with real-time live preview and **zero raw CSS/HTML input**. | **Must** | `ADR-002`, `01` §9 |
| **FR-AD-009** | Admin can CRUD Portfolio showcase entries (titles, descriptions, R2 images, optional product/custom pre-fill links) and soft-delete retired entries. | **Should** | `01` §6.3, `05` §2 |
| **FR-AD-010** | Admin mutations to Products, Categories, Portfolio, Design Settings, or Popup Campaigns trigger **Next.js On-Demand Cache Revalidation**, gracefully returning `207 Multi-Status` with an operator notice if Next.js is momentarily unreachable. | **Must** | `ADR-005`, `07` §8.2 |
| **FR-AD-011** | God Mode Admin enforces Argon2id password auth + **mandatory TOTP 2FA**, 15-minute absolute idle timeout (no refresh token), instant logout revocation via Redis `jti` blocklist, atomic `IP + Account ID` lockout (3 failed 2FA attempts = 30m), hashed backup codes, server-CLI `admin:recover` break-glass, and bans changing Admin email via UI. | **Must** | `ADR-001`, `ADR-012`, `04` §5.2, `09` §3 |
| **FR-AD-012** | Admin can launch **Read-Only Customer Impersonation** to inspect the Storefront as a specific customer; Storefront displays a persistent impersonation banner with mutating actions disabled, Fastify rejects any mutating request on that JWT, and `AuditLog` records `SECURITY_IMPERSONATION`. | **Should** | `04` §7.3, `08` §5.2 |
| **FR-AD-013** | Admin uploads product, portfolio, and popup images directly to **Cloudflare R2** using short-lived Presigned PUT URLs (`POST /v1/admin/media/presign`); API verifies `Content-Type` via `HEAD` before persisting URLs. | **Must** | `ADR-010`, `07` §7.2, `09` §6.1 |
| **FR-AD-014** | Admin can CRUD **Categories** and **Packaging Options** (name, description, INR price, active toggle). | **Should** | `06` §3.2–§3.3 |
| **FR-AD-015** | Admin can issue a **`QuoteRevision`** (`POST /v1/admin/quotes/:id/revise`) with a documented reason without mutating previously accepted immutable quote records. | **Should** | `06` §7, `07` §7.4, `08` §4.1 |
| **FR-AD-016** | Admin can trigger manual refunds (`Idempotency-Key` required), review `DISPUTED` chargeback orders before shipping, and generate printable React-PDF order/packing slips. | **Must** | `07` §3.2, §8.1, `01` §6.3 |
| **FR-AD-017** | Admin can browse cursor-paginated immutable **`AuditLog`** records; all Admin `PUT` routes enforce **`If-Match`** optimistic concurrency, surfacing a `409 STALE_DATA` resolution prompt on two-tab edits. | **Must** | `06` §7, `07` §3.2, §7.1, §7.4 |
| **FR-AD-018** | Admin operates a **Creative Popup Campaign Manager** (`/v1/admin/popups`) to CRUD, schedule (UTC `startsAt`/`endsAt`), prioritize, live-preview, and toggle creative Storefront popups using curated archetypes (Split Editorial Modal, Full-Bleed Spotlight, Floating Corner Card, Countdown Drop Reveal, Top/Bottom Announcement Ribbon, Custom Commission Prompt), motion presets (`FADE_SCALE`, `SLIDE_UP`, `CURTAIN_REVEAL`, `BLUR_GLASS`, `SPRING_CARD`), WCAG-checked hex tokens, optional R2 presigned artwork, DOMPurify-sanitized copy, relative-only CTA routes, trigger rules (delay/scroll/exit-intent/landing), audience/route targeting, and frequency caps — triggering instant `popups` cache revalidation on save (pure display + conversion; zero analytics write endpoints in Phase 1). | **Must** | `ADR-002`, `ADR-005`, `ADR-010` |

#### Admin Design & Creative Popup Publishing Pipeline

```mermaid
flowchart LR
    subgraph ADMIN["Admin Studio (L2 · Isolated Subdomain)"]
        DES["Design Token Editor<br/>Layouts · Colors · Fonts · Radii"]
        POP["Creative Popup Builder<br/>Templates · Motion · Triggers · Schedule"]
        PREV["Live Preview +<br/>WCAG AA Contrast Guard"]
        R2UP["Direct R2 Presigned PUT<br/>Popup / Store Artwork"]
    end

    subgraph API["Fastify API (Zero Raw CSS / HTML)"]
        ZOD["Zod .strict() +<br/>DOMPurify + Relative CTA Check"]
        HEAD["R2 HEAD Content-Type Verify"]
        PG[("PostgreSQL<br/>ThemeSetting + PopupCampaign")]
        REV["Signed Revalidate Webhook"]
    end

    subgraph SF["Storefront (Next.js 15 SSR)"]
        CACHE["Purge 'theme' / 'popups' Tags<br/>(207 Fallback <= 60s)"]
        VARS[":root CSS Variables"]
        ENG["Lazy Popup Engine<br/>(Zero CLS · Checkout Suppressed)"]
    end

    DES --> PREV --> ZOD
    POP --> PREV --> ZOD
    POP --> R2UP --> HEAD --> PG
    ZOD --> PG --> REV --> CACHE
    CACHE --> VARS
    CACHE --> ENG
```

#### Client-Side Creative Popup Trigger & Suppression Flow (`FR-SF-014`)

```mermaid
flowchart TD
    LOAD["Storefront Page Load"] --> CHK{"Route is /checkout/*<br/>or Payment / Quote Pay?"}
    CHK -->|"Yes"| SUPP["HARD SUPPRESS<br/>Never Interrupt 10m Lock"]
    CHK -->|"No"| FETCH["Read Cached Active Popups<br/>Filter: UTC Window · Route · Audience"]
    FETCH --> SORT["Sort by Admin Priority<br/>Select Highest Eligible Candidate"]
    SORT --> CAP{"Blocked by localStorage<br/>Frequency Cap or<br/>1-Modal-Per-Load Limit?"}
    CAP -->|"Yes"| SKIP["Do Not Render"]
    CAP -->|"No"| TRIG["Attach Lazy Trigger Listener<br/>(Landing / Delay / Scroll % / Exit Intent)"]
    TRIG --> FIRE["Trigger Fires"]
    FIRE --> MOTION{"prefers-reduced-motion<br/>Enabled?"}
    MOTION -->|"Yes"| FADE["Simple Opacity Fade"]
    MOTION -->|"No"| ANIM["Run Selected Motion Preset<br/>(FADE_SCALE / SLIDE_UP / BLUR_GLASS / etc.)"]
    FADE --> A11Y["Render Accessible Dialog<br/>Focus Trap · Esc Dismiss · Relative CTA Only"]
    ANIM --> A11Y
```

---

### 5.4 Cross-Cutting & System Functional Requirements (`FR-XC-*`)

| ID | Requirement | Priority | Traces To |
| :--- | :--- | :---: | :--- |
| **FR-XC-001** | Hourly L3 cron (`POST /v1/system/cron/expire-quotes`) automatically transitions `QUOTED` and `ACCEPTED` quotes to `EXPIRED` after 48 hours of customer inaction / unpaid deposit. | **Must** | `ADR-008`, `05` §4.2, `07` §8.3 |
| **FR-XC-002** | Hourly L3 cron scans `PENDING` orders older than 24 hours and dispatches a single abandoned checkout reminder email via Resend. | **Could** | `08` §6.2 |
| **FR-XC-003** | Backend **React-PDF** service generates printable Order Receipts, Packing Slips, and Quote Invoices without launching a headless browser (eliminating Puppeteer SSRF/XSS vectors). | **Should** | `09` §6.3, `07` §6.3 |
| **FR-XC-004** | Payment webhooks enforce database PK idempotency via `WebhookEvent.id`; all money-mutating client `POST` routes require `Idempotency-Key` headers cached for 24 hours. | **Must** | `ADR-007`, `06` §4.1, `07` §3.2 |
| **FR-XC-005** | Server-side **DOMPurify** sanitizes all Tiptap rich text (CMS pages) and formatted Popup body copy before database persistence. | **Must** | `ADR-002`, `09` §2 |
| **FR-XC-006** | L3 Cron endpoints authenticate strictly via internal cryptographic API keys compared with `crypto.timingSafeEqual()`, rejecting browser CORS origins. | **Must** | `ADR-008`, `09` §3.4 |
| **FR-XC-007** | L3 Payment Webhooks verify gateway IP allowlists, constant-time HMAC signatures, and a `< 5 minute` signature timestamp replay window before accepting payloads. | **Must** | `ADR-007`, `09` §8.2–§8.3 |
| **FR-XC-008** | Payment webhooks follow the **Ack+Queue** pattern (acknowledge `200 OK` in `< 100ms`, process asynchronously); `charge.dispute.created` events override `PAID` status to `DISPUTED`. | **Must** | `ADR-007`, `07` §8.1, `08` §6.1 |
| **FR-XC-009** | If payment confirmation succeeds after variant stock hits `0` or lock expiry, worker executes an automatic full gateway refund (`REFUNDED_OUT_OF_STOCK`); if Redis is unreachable, checkout and rate-limiting **fail closed** (`503 Service Unavailable`). | **Must** | `ADR-004`, `08` §3.2–§3.3, `09` §8 |
| **FR-XC-010** | Nightly L3 cron executes DPDP PII anonymization for soft-deleted customers (`deletedAt IS NOT NULL`); weekly L3 cron (`POST /v1/system/cron/cleanup-r2`) deletes unreferenced R2 objects (products, portfolio, popups) older than 24 hours. | **Must** | `ADR-009`, `ADR-010`, `07` §8.3, `08` §7.2 |
| **FR-XC-011** | Transactional emails (magic links, receipts, quotes, `NEEDS_INFO`, revisions, final balance, auto-refunds) dispatch via Resend under strict Denial-of-Wallet caps (`1 email/min/address`, `5 emails/hr/IP`). | **Must** | `09` §8.1, §9.2 |
| **FR-XC-012** | Platform enforces complete session hygiene: `GET /v1/auth/me` hydration, L1 7-day refresh rotation, instant `POST /v1/auth/logout` Redis `jti` blocklisting (L1 & L2), session regeneration on login, and CSRF validation (`X-CSRF-Token` / `X-Requested-With`). | **Must** | `ADR-012`, `04` §5, `07` §3.2, §5 |
| **FR-XC-013** | All list endpoints use deterministic **Cursor Pagination** (no offset pagination); every API response emits an `X-Request-Id` UUID header surfaced in Frontend error banners for log tracing. | **Must** | `07` §2, §2.1, §4 |

---

### 5.5 Core Must-Have Acceptance Criteria

#### AC Group 1 — 1-of-1 Redis Checkout Lock & PG Failsafe (`FR-SF-003`, `FR-XC-009`)
*   **AC-01:** Cart additions (`POST /v1/cart/items`) do **not** lock inventory; lock acquires strictly on `POST /v1/checkout/initiate` with `TTL = 600s` tied to `variantId`.
*   **AC-02:** Two simultaneous `POST /v1/checkout/initiate` requests for an item with `inventoryCount = 1` produce exactly one `201 Created` and one `409 ITEM_LOCKED`.
*   **AC-03:** `DELETE /v1/checkout/lock` frees the Redis key immediately; otherwise TTL expiration automatically releases it at 600s.
*   **AC-04:** If Redis is unreachable, `POST /v1/checkout/initiate` returns `503 Service Unavailable` (never fails open).
*   **AC-05:** If a delayed webhook arrives after `inventoryCount` reaches `0`, PostgreSQL `CHECK ("inventoryCount" >= 0)` blocks negative stock, gateway auto-refund fires, and `Order.status` becomes `REFUNDED_OUT_OF_STOCK`.

#### AC Group 2 — Custom Commission URL Allowlist & Tax-Locked Quotes (`FR-SF-009`, `FR-SF-011`, `FR-AD-007`)
*   **AC-01:** Submitting a file buffer, `javascript:` URL, `http://169.254.169.254/`, or non-allowlisted domain returns `400 VALIDATION_ERROR`.
*   **AC-02:** Valid `https://` URLs on `drive.google.com`, `dropbox.com`, or `imgur.com` with valid Turnstile token return `201 Created`.
*   **AC-03:** `POST /v1/quotes/:id/accept` is rejected unless `acceptedNonRefundableTerms === true`.
*   **AC-04:** Attempting to `UPDATE` a `Quote` in `ACCEPTED` status triggers PostgreSQL `trg_prevent_quote_mutation` exception; price updates require creating a `QuoteRevision`.
*   **AC-05:** Final balance invoice honors `taxRateLocked` captured at quote generation.

#### AC Group 3 — God Mode Admin Security (`FR-AD-011`, `FR-AD-017`)
*   **AC-01:** Admin login requires Argon2id password verification + valid 6-digit TOTP code before issuing the `RS256` `SameSite=Strict` cookie.
*   **AC-02:** 3 failed 2FA attempts atomically lock `(IP + Account ID)` in Redis for 30 minutes without blocking the Admin from a different trusted IP.
*   **AC-03:** Sessions expire after 15 minutes of inactivity; clicking Logout pushes `jti` to Redis blocklist and subsequent requests using the captured cookie immediately return `401 UNAUTHORIZED`.
*   **AC-04:** Two Admin tabs editing the same product/quote with matching initial `updatedAt`: Tab 1 succeeds (`200`), Tab 2 fails with `409 STALE_DATA` via `If-Match`.

#### AC Group 4 — Structured Design Controls & Creative Popups (`FR-AD-008`, `FR-AD-018`, `FR-SF-014`, `FR-AD-010`)
*   **AC-01:** Submitting `<style>`, `<script>`, raw CSS properties, or non-hex color values to `/v1/admin/theme` or `/v1/admin/popups` returns `400 VALIDATION_ERROR`.
*   **AC-02:** Saving a color pair failing WCAG 2.1 AA (`< 4.5:1` text contrast) is rejected by validation before publish.
*   **AC-03:** Saving an external URL (`https://evil.com`) as a Popup CTA destination returns `400 VALIDATION_ERROR`; only relative Storefront paths (`/products/...`, `/portfolio`, `/custom-request`) are accepted.
*   **AC-04:** Active popups **never** render on `/checkout/*`, payment callback, or quote payment routes, even if route targeting is set to `*`.
*   **AC-05:** When multiple popups qualify on a page, only the highest-priority modal renders (hard max of 1 modal per page load), respects `localStorage` frequency caps, traps keyboard focus, and closes on `Esc`.
*   **AC-06:** Saving Design Settings or Popups purges Storefront cache immediately (`200 OK`); simulating Next.js downtime still persists DB changes and returns `207 Multi-Status`.

#### AC Group 5 — Ack+Queue Webhooks & Replay Protection (`FR-XC-004`, `FR-XC-007`, `FR-XC-008`)
*   **AC-01:** Webhook requests from non-allowlisted IPs, invalid HMAC signatures, or timestamps older than 5 minutes return `400`/`403` without touching order state.
*   **AC-02:** Valid webhook inserts `WebhookEvent.id` and returns `200 OK` in `< 100ms`; replaying the same event ID returns `200 OK` with zero duplicate side effects.
*   **AC-03:** Receiving `charge.dispute.created` transitions a `PAID` order to `DISPUTED` and flags the Admin dashboard.

---

## 6. Business Rules & Domain Invariants (`BR-01` – `BR-10`)

If any functional requirement or UI behavior conflicts with these rules, the Business Rule wins.

| ID | Rule | Enforcement Layer | Traces To |
| :--- | :--- | :--- | :--- |
| **BR-01** | Custom commissions are **never** cart items; they live strictly in `CustomRequest` / `Quote` pipelines. | Separate DB tables, API routes & UI flows | `ADR-006` |
| **BR-02** | 1-of-1 stock is locked in Redis `SET NX` (600s) at checkout initiation and guarded by PostgreSQL `CHECK ("inventoryCount" >= 0)` atomic decrement. | Redis + PostgreSQL Transaction | `ADR-004` |
| **BR-03** | Tax rates are permanently locked at Quote generation (`taxRateLocked`) and preserved through revisions and final invoicing. | Service Layer + DB Trigger | `FR-AD-007` |
| **BR-04** | Zero raw CSS, `<style>`, or `<script>` input is permitted in Admin Design Settings or Creative Popup Campaigns. | Zod `.strict()` + Enum/Hex Validation + DOMPurify | `ADR-002` |
| **BR-05** | Customer custom references are allowlisted `https://` URLs only (`drive.google.com`, `dropbox.com`, `imgur.com`); direct customer file uploads are banned. | Zod + `new URL()` + Fastify `10kb` limit | `ADR-003` |
| **BR-06** | Customer deletion scrubs PII via nightly cron while retaining financial `Order` records; historical catalog items use soft deletes (`ON DELETE RESTRICT`). | PostgreSQL FK + Nightly L3 Cron | `ADR-009` |
| **BR-07** | God Mode Admin enforces Argon2id + mandatory TOTP 2FA, 15m idle timeout, Redis `jti` blocklist, and immutable `AuditLog` SQL triggers. | Fastify Auth Middleware + PG Trigger | `ADR-001`, `ADR-012` |
| **BR-08** | Client applications **never** calculate or submit authoritative prices, taxes, or totals; all INR pricing is computed server-side from PostgreSQL. | Zod `.strict()` + Fastify Checkout Service | `ADR-007`, `09` §4.1 |
| **BR-09** | Next.js (`storefront` & `admin`) contains zero Prisma clients and zero mutating business logic in Server Actions; all writes route through Fastify `/v1/*`. | Repo Boundary + CI `.next` Secret Scan | `ADR-011` |
| **BR-10** | Creative Popups never render on `/checkout/*` or payment routes, permit relative Storefront CTA paths only, enforce max 1 modal per page load, and perform zero analytics DB writes on L0 traffic. | Zod Schema + Storefront Popup Engine | `FR-SF-014`, `FR-AD-018` |

---

## 7. Non-Functional Requirements (27 NFRs)

### 7.1 Performance (`NFR-P-*`)

| ID | Metric | Target | Verification |
| :--- | :--- | :--- | :--- |
| **NFR-P-01** | Storefront public SSR TTFB (catalog, portfolio, home) | `< 200 ms` (p95, cached) | Lighthouse / k6 |
| **NFR-P-02** | Redis `SET NX` checkout lock acquisition | `< 20 ms` (p99) | Integration benchmark |
| **NFR-P-03** | Indexed PostgreSQL queries (catalog cursor, Admin dashboard filters) | `< 50 ms` (p95) | `EXPLAIN ANALYZE` |
| **NFR-P-04** | Payment webhook Ack+Queue HTTP `200 OK` response time | `< 100 ms` | Webhook load test |
| **NFR-P-05** | Mobile Lighthouse Performance score & Popup layout stability | Score `> 90`; Popup `CLS = 0` | Lighthouse CI |
| **NFR-P-06** | Storefront Creative Popup renderer client bundle footprint | Lazy-loaded, `< 15 KB` gzipped | Next.js bundle analyzer |

### 7.2 Security (`NFR-S-*`)

| ID | Control Area | Mandatory Requirement |
| :--- | :--- | :--- |
| **NFR-S-01** | Admin Subdomain Isolation | Isolated `admin.craftique.com`, strict CSP (`frame-ancestors 'none'`), `HttpOnly`/`Secure`/`SameSite=Strict` cookies, strict CORS origin check. |
| **NFR-S-02** | Zero Code Injection | Zod `.strict()` rejects raw CSS/HTML/JS in Design & Popup inputs; DOMPurify runs server-side on rich text. |
| **NFR-S-03** | PCI DSS Compliance | SAQ-A boundary — zero raw PAN/CVV data ever enters Craftique frontend JS or Fastify API. |
| **NFR-S-04** | Tiered Redis Rate Limits | **L0 Guest:** 100 req/min (`GET /products`), 3 req/hr (`POST /custom-requests`), 10 req/min (`POST /checkout/initiate`). **L1 Customer:** 300 req/min. **L2 Admin:** 1000 req/min. **L3 System:** Bypass (internal IP/key only). |
| **NFR-S-05** | Cryptographic Auth Hardening | Hardcoded `RS256` JWT algorithm (reject `alg: none`); **Argon2id** hashing including dummy Argon2id verification on unknown emails; `crypto.timingSafeEqual()` for all secrets/keys/HMACs. |
| **NFR-S-06** | Input & Payload DoS Guards | Fastify body caps (`10 KB` standard JSON, `1 MB` webhooks); reverse-proxy decompression cap (`50 KB`); reject HPP duplicate params (`400`); Node.js `new URL()` only (zero ReDoS regex); never trust `req.headers.host`. |
| **NFR-S-07** | CDN Cache Poisoning Prevention | All L1/L2 API responses emit `Cache-Control: private, no-store, max-age=0`; only unauthenticated public catalog/portfolio/theme/popup GETs emit `public, s-maxage=60`. |
| **NFR-S-08** | Storefront CSP Allowlist | `default-src 'self'` extended strictly to `cdn.craftique.com` (R2 media), Cloudflare Turnstile (`challenges.cloudflare.com`), and configured Stripe/Razorpay checkout origins; `frame-ancestors 'none'`. |
| **NFR-S-09** | Log Security & PII Masking | Logger strips `\n`, `\r`, and ANSI escape codes from all inputs (anti-log-injection) and masks emails/phones in server/L3 logs (`j***@gmail.com`). |
| **NFR-S-10** | Email Spoofing Protection | Domain DNS publishes `SPF` (`include:resend.com -all`), Resend `DKIM`, and `DMARC` (`p=reject`). |
| **NFR-S-11** | Supply Chain & Secret Guards | `pnpm install --frozen-lockfile` mandatory in CI; `.npmrc` private scoping for `@craftique/*`; Husky + Gitleaks pre-commit hooks; CI `.next` grep blocking leaked backend secrets (`sk_live_`, `whsec_`, `DATABASE_URL`). |

### 7.3 Usability, Accessibility & SEO (`NFR-U-*`)

| ID | Category | Target |
| :--- | :--- | :--- |
| **NFR-U-01** | Responsive Design | Mobile-first layouts cleanly usable from `360px` viewport width up to `1440px+` desktop without horizontal overflow. |
| **NFR-U-02** | Color Contrast (WCAG 2.1 AA) | Admin Design Editor and Popup Builder validate `>= 4.5:1` contrast for body text and `>= 3:1` for large text/UI controls before saving. |
| **NFR-U-03** | Popup & Motion Accessibility | Modal popups enforce `role="dialog"`, `aria-modal="true"`, keyboard focus trap, visible close button, `Esc` key dismissal, and `prefers-reduced-motion` fallback. |
| **NFR-U-04** | Social Sharing SEO | Dynamic Open Graph (`og:title`, `og:image`, `og:description`) and Twitter Card tags generated for every Product and Portfolio detail page. |
| **NFR-U-05** | Search Indexing | Auto-generated `sitemap.xml` and `robots.txt` excluding `/checkout`, `/account`, and Admin routes. |

### 7.4 Data Integrity & Reliability (`NFR-D-*`)

| ID | Category | Target |
| :--- | :--- | :--- |
| **NFR-D-01** | Image Optimization & Resize DoS Guard | Next/Image serves WebP/AVIF from R2 CDN; `next.config.js` strictly allowlists `images.deviceSizes` and `images.imageSizes` to block arbitrary width resize DoS. |
| **NFR-D-02** | Automated Database Backups | Daily automated PostgreSQL backups stored off-instance in R2/S3 with documented restore drill (`ops/RUNBOOK.md`). |
| **NFR-D-03** | Connection Pool Protection | Prisma connection pool capped (`connection_limit=10`) with strict `connectionTimeout`; pool exhaustion returns `503 Service Unavailable`. |
| **NFR-D-04** | Fail-Closed Dependency Handling | Redis outages fail closed (`503`) on checkout locking and rate limiting rather than allowing unguarded traffic. |
| **NFR-D-05** | Media Spoofing Defense | R2 bucket enforces `Content-Disposition: attachment` or Cloudflare Image Resizing magic-byte validation on all Admin-uploaded images. |

---

## 8. Hardware & Software Environment Requirements

### 8.1 Client Environment

| Actor | Minimum Client Requirements |
| :--- | :--- |
| **Customer (`L0`/`L1`)** | Any smartphone (`>= 360px` width) or desktop running evergreen Chrome, Safari, Firefox, or Edge (last 2 major versions) with JavaScript and cookies enabled. |
| **Admin (`L2`)** | Desktop or tablet (`>= 1024px` recommended for dense operational tables & live design/popup previews) + smartphone running any RFC 6238 TOTP Authenticator app (Google Authenticator, Authy, 1Password). |

### 8.2 Server & Infrastructure Stack (Phase 1 Free/Starter Tier)

| Layer | Software / Service | Hosting / Region |
| :--- | :--- | :--- |
| **Frontends (2 Apps)** | Next.js 15 (App Router, TypeScript), React, Tailwind CSS | Vercel (separate projects/subdomains: `craftique.com`, `admin.craftique.com`) |
| **API & Worker** | Node.js 20+ LTS, Fastify, TypeScript, Zod, Prisma ORM, React-PDF, DOMPurify | Railway — **India Region** (DPDP data localization) |
| **Database** | PostgreSQL 16+ (UUIDs, `Decimal(10,2)`, `JSONB`, raw SQL triggers) | Railway — **India Region** |
| **Cache & Locks** | Redis 7+ (Locks, Carts, Rate Limits, `jti` Blocklist, Queue) | Railway / Upstash |
| **Object Storage & Bot Guard** | Cloudflare R2 (S3-compatible) + Cloudflare Turnstile | Cloudflare Global Edge |
| **Email & Payments** | Resend (Transactional SMTP/API), Stripe & Razorpay (Test & Live modes) | Managed SaaS |

---

## 9. External Interface Specifications

| External System | Direction | Protocol & Auth | Contract & Failure Behavior |
| :--- | :--- | :--- | :--- |
| **Stripe / Razorpay** | Outbound (Checkout/Refund) & Inbound (Webhooks) | HTTPS REST (`Bearer` / Basic secret keys) + Inbound signed JSON (`HMAC-SHA256` + IP allowlist + `< 5m` timestamp) | Normalized via `PaymentProvider` adapter (`ADR-007`). Inbound returns `200 OK` in `< 100ms` via Ack+Queue; duplicate `WebhookEvent.id` ignored cleanly. |
| **Cloudflare R2** | Outbound Presign + Direct Browser PUT + API `HEAD` | S3-compatible HTTPS (SigV4 presigned URLs, 5m TTL) | Admin browser uploads directly to R2 (`ADR-010`). Fastify runs `HEAD` check before DB save; weekly cron deletes unreferenced objects `> 24h`. |
| **Cloudflare Turnstile** | Outbound Token Verify | HTTPS `POST /turnstile/v0/siteverify` (Secret Key) | Mandatory on `POST /v1/custom-requests`. Failed or missing token returns `400 VALIDATION_ERROR`. |
| **Resend Email API** | Outbound Dispatch | HTTPS REST (API Key) + DNS SPF/DKIM/DMARC | Invoked asynchronously by worker/service. Protected by `1/min/email` and `5/hr/IP` Denial-of-Wallet caps. |
| **Next.js Revalidation Webhook** | Internal API → Storefront | HTTPS `POST /api/revalidate` (Signed shared secret, constant-time verified) | Purges specific cache tags (`products`, `portfolio`, `theme`, `popups`). Timeout or non-2xx triggers `207 Multi-Status` fallback (`ADR-005`). |

---

## 10. Data Retention, Privacy & TTL Lifecycle Matrix

| Data Class | Storage | Retention / TTL | Deletion / Cleanup Mechanism |
| :--- | :--- | :--- | :--- |
| **Orders, OrderItems, Payments, Refunds, Quotes** | PostgreSQL | **8 Years** (Tax & Accounting Law) | Never hard-deleted; retained even after customer anonymization (`ADR-009`). |
| **AuditLog** | PostgreSQL | **Permanent** (Append-Only) | Protected by `trg_prevent_audit_mutation` SQL trigger (`06` §7). |
| **WebhookEvent** | PostgreSQL | **90 Days minimum** (Deduplication Ledger) | PK prevents duplicate processing; archived/pruned only beyond gateway retry windows. |
| **Customer PII** | PostgreSQL | Active lifetime; scrubbed within **24h** of `DELETE /v1/auth/me` | Nightly L3 DPDP cron overwrites email/name and nulls `passwordHash`. |
| **Catalog, Portfolio & PopupCampaign** | PostgreSQL | Active + Soft-Deleted (`deletedAt`) | Soft-deleted to preserve historical FKs and enable slug reuse (`06` §4.2). |
| **Checkout Inventory Lock** | Redis | **600 seconds (10 min)** | Native Redis TTL or explicit `DELETE /v1/checkout/lock`. |
| **Shopping Cart** | Redis | **7 days** | Native Redis TTL or cleared upon checkout completion. |
| **Idempotency-Key Cache** | Redis | **24 hours** | Native Redis TTL caching money-mutating `POST` responses. |
| **Revoked JWT `jti` Blocklist** | Redis | **Remaining token life (<= 15m)** | Native Redis TTL matching access token expiry. |
| **Admin IP+Account Lockout** | Redis | **30 minutes** | Atomic `INCR` + `EXPIRE` on 3 failed 2FA attempts. |
| **Orphaned R2 Images** | Cloudflare R2 | **24-hour grace window** | Weekly L3 `cleanup-r2` cron purges unreferenced objects. |
| **Popup Frequency Caps** | Browser `localStorage` | Session / `N` Days / Forever (per campaign rule) | Client-only; zero server PII or DB storage. |

---

## 11. Constraints & Assumptions

### 11.1 Constraints

| ID | Category | Constraint | Architectural Impact |
| :--- | :--- | :--- | :--- |
| **CON-T-01** | Security | Zero raw CSS, HTML, or JS injection in Admin Design or Popup tools (`ADR-002`). | All layouts, popup templates, and motion presets must be pre-built and validated via strict Zod enums. |
| **CON-T-02** | Security | Zero direct customer file uploads (`ADR-003`). | Custom requests rely strictly on allowlisted external URLs (`Drive`, `Dropbox`, `Imgur`). |
| **CON-T-03** | Scope | Single God Mode Admin in Phase 1 (`ADR-001`). | Security relies on isolated subdomain, mandatory 2FA, 15m idle timeout, and immutable audit logs. |
| **CON-T-04** | Architecture | Zero Prisma / DB mutations inside Next.js Server Actions (`ADR-011`). | Every write passes through Fastify `/v1/*`. |
| **CON-T-05** | Commerce | INR-only pricing in Phase 1. | No currency conversion tables or FX rounding logic in MVP. |
| **CON-T-06** | Platform | Standard responsive web Storefront only (no PWA in Phase 1). | Zero service worker or offline cache complexity. |
| **CON-T-07** | Realtime | HTTP polling (`15s` checkout / `30s` dashboard) instead of WebSockets (`ADR-011`). | Keeps API stateless and serverless/free-tier friendly. |
| **CON-B-01** | Operations | Operated by a solo artisan founder. | Every operational screen must be manageable by one person without developer intervention. |
| **CON-B-02** | Budget | Free / starter-tier cloud infrastructure (Railway India, Vercel, Cloudflare R2, Resend). | Strict payload limits, lazy-loaded popups, and zero L0 analytics DB writes preserve quota. |

### 11.2 Assumptions

| ID | Assumption | Verification Method |
| :--- | :--- | :--- |
| **AS-01** | Customers use modern evergreen browsers supporting CSS custom properties, `localStorage`, and `prefers-reduced-motion`. | Cross-browser smoke test on Chrome, Safari, Edge, Firefox (mobile + desktop). |
| **AS-02** | Admin owns a smartphone capable of running an RFC 6238 TOTP authenticator app and stores recovery backup codes safely. | Live 2FA setup + recovery code drill in `10-TESTING-STRATEGY.md`. |
| **AS-03** | Stripe and Razorpay sandbox/test modes and webhook forwarding are operational on demo day. | Pre-demo verification checklist in `ops/DEPLOYMENT-AND-DEMO.md`. |
| **AS-04** | Customers requesting bespoke work can generate a shareable link on Google Drive, Dropbox, or Imgur. | Inline step-by-step link-sharing guide in the Storefront Custom Request UI. |

---

## 12. Compliance Matrix

| Regulation | Mandate | Craftique Phase 1 Implementation |
| :--- | :--- | :--- |
| **DPDP Act 2023 (India)** | Right to Erasure | `FR-SF-013` + `FR-XC-010` nightly PII anonymization (`ADR-009`). |
| **DPDP Act 2023 (India)** | Data Localization & Minimization | PostgreSQL & Fastify hosted in **Railway India region**; zero unnecessary PII in logs or popup capping. |
| **IT Act 2000 & Tax Law** | 8-Year Financial Ledger & Tamper-Evident Audit | Soft deletes (`ON DELETE RESTRICT`), retained `Order`/`Payment`/`Quote` records, SQL-trigger-protected immutable `AuditLog`. |
| **Consumer Protection (E-Commerce) Rules 2020** | Transparent Pricing & Non-Refundable Bespoke Disclosure | Server-computed INR breakdown (subtotal + packaging + locked tax); mandatory non-refundable checkbox before `POST /v1/quotes/:id/accept` (`FR-SF-011`). |
| **PCI DSS (SAQ-A)** | Zero Cardholder Data Storage | All card/UPI capture occurs strictly inside Stripe/Razorpay hosted checkout (`NFR-S-03`). |

---

## 13. MoSCoW Prioritization & Traceability

### 13.1 Exact MoSCoW Summary (51 Functional Requirements)

| Priority | Count | Share | Representative Capabilities |
| :--- | :---: | :---: | :--- |
| **Must-Have** | **39** | 76.5% | Redis/PG double-lock checkout, INR multi-gateway payments, Redis cart CRUD, Magic Link/OAuth + guest claiming, Custom Request URL allowlist + Turnstile, Quote acceptance/deposits/tax lock, God Mode 2FA + atomic lockout, R2 presigned uploads, Structured Store Design Editor, Creative Popup Manager & Storefront Engine, On-Demand Revalidation (`207` fallback), Ack+Queue webhooks, Stockout auto-refunds, DPDP anonymization, Cursor pagination. |
| **Should-Have** | **11** | 21.6% | Packaging upsells, Saved shipping addresses, `NEEDS_INFO`/revision customer flows, React-PDF receipts/invoices, Low-stock alerts + `InventoryHistory`, Portfolio CMS, Read-Only Impersonation, Category & Packaging CRUD, Admin `QuoteRevision`. |
| **Could-Have** | **1** | 2.0% | 24-hour abandoned checkout reminder email cron (`FR-XC-002`). |
| **Won't-Have (Phase 1)** | **10** | — | Multi-admin RBAC, Shipping carrier APIs, Live chat, Multi-currency, Coupons, Reviews/Wishlists, PWA, Popup click analytics, Native app, Permanent Non-Goals. |
| **Total Phase 1 FRs** | **51** | **100%** | *(Plus 27 Non-Functional Requirements and 10 Business Rules.)* |

### 13.2 Core Requirements Traceability Matrix

| FR ID | Priority | ADR | Primary API / Mechanism | Workflow | Verification Test (`10`) |
| :--- | :---: | :---: | :--- | :--- | :--- |
| `FR-SF-003` | Must | `ADR-004` | `POST /v1/checkout/initiate` | `WF-CHK-01` | `redis_lock_concurrency_race` |
| `FR-SF-009` | Must | `ADR-003` | `POST /v1/custom-requests` | `WF-CUS-01` | `custom_url_ssrf_allowlist` |
| `FR-SF-011` | Must | `ADR-006` | `POST /v1/quotes/:id/accept` | `WF-QTE-02` | `quote_terms_and_deposit_flow` |
| `FR-SF-013` | Must | `ADR-009` | `DELETE /v1/auth/me` | `WF-PRV-02` | `dpdp_anonymization_cron` |
| `FR-SF-014` | Must | `ADR-002` | `GET /v1/popups/active` | `WF-POP-01` | `popup_trigger_checkout_suppression` |
| `FR-SF-016` | Must | `ADR-012` | `POST /v1/auth/magic-link` | `WF-PRV-01` | `guest_order_claiming_test` |
| `FR-AD-007` | Must | `ADR-006` | `POST /v1/admin/quotes` | `WF-QTE-01` | `tax_rate_lock_immutability` |
| `FR-AD-008` | Must | `ADR-002` | `PUT /v1/admin/theme` | `WF-ADM-03` | `design_token_wcag_no_css` |
| `FR-AD-010` | Must | `ADR-005` | Internal `/api/revalidate` | `WF-ADM-03` | `cache_revalidation_207_fallback` |
| `FR-AD-011` | Must | `ADR-001`, `012` | `POST /v1/admin/login/verify` | `WF-AUTH-02` | `god_mode_2fa_atomic_lockout` |
| `FR-AD-012` | Should | `ADR-001` | `POST /v1/admin/impersonate` | `WF-ADM-02` | `impersonation_readonly_audit` |
| `FR-AD-013` | Must | `ADR-010` | `POST /v1/admin/media/presign` | `WF-ADM-04` | `r2_presign_head_verification` |
| `FR-AD-017` | Must | `ADR-001` | `If-Match` header + `AuditLog` | `WF-ADM-05` | `optimistic_lock_409_and_audit_trigger` |
| `FR-AD-018` | Must | `ADR-002`, `005` | `/v1/admin/popups` CRUD | `WF-POP-02` | `popup_crud_relative_cta_revalidate` |
| `FR-XC-006` | Must | `ADR-008` | `/v1/system/cron/*` | `WF-SYS-01` | `cron_constant_time_key_auth` |
| `FR-XC-007/008` | Must | `ADR-007` | `/v1/webhooks/:gateway` | `WF-SYS-02` | `webhook_replay_idempotency_dispute` |
| `FR-XC-009` | Must | `ADR-004` | Worker + Redis Circuit Breaker | `WF-CHK-02` | `stockout_autorefund_and_redis_503` |

---

## 14. Out of Scope (Synced with `01-PLAN-AND-SCOPE.md` v1.2)

### 14.1 Deferred to Phase 2 (Growth) & Phase 3 (Scale)
*   Multi-admin RBAC roles (Fulfilment, Designer, Support).
*   Automated shipping carrier API integrations (Delhivery, Shiprocket).
*   In-app live chat / support tickets, product reviews, wishlists, back-in-stock waitlists, and coupon codes.
*   Multi-currency checkout and customer-side theme switching.
*   Popup click/impression analytics telemetry and email marketing campaign builders.
*   Progressive Web App (PWA) offline mode, B2B wholesale portal, and native mobile apps.

### 14.2 Permanent Non-Goals (Never Built in Any Phase)
*   Admin raw CSS, HTML, or JavaScript injection (`ADR-002`).
*   Direct customer file uploads on public/custom forms (`ADR-003`).
*   Database mutations or Prisma access inside Next.js Server Actions (`ADR-011`).
*   Multi-vendor marketplace capabilities.
*   Storing raw payment card credentials (`NFR-S-03`).
*   Selling or monetizing customer PII (`ADR-009`).
*   Digital downloadable products.

---

**End of Document `02-REQUIREMENTS.md` v1.2.**
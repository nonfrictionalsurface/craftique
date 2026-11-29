# `docs/08-WORKFLOWS.md`

**Document:** `docs/08-WORKFLOWS.md`
**Project:** Craftique — Single-Vendor E-Commerce (Handcrafted + Custom)
**Version:** 1.1 (Reconciled · 17 Canonical `WF-*` Journeys, Lua Concurrency, Popups & Ack+Queue)
**Status:** Locked — Foundational Behavioral Blueprint
**Owner:** Shaghaf
**Purpose:** Single source of truth for every end-to-end user, operator, and background workflow in Craftique — showing exact interactions across Storefront, Admin Panel, Next.js HTTP Proxies, Fastify API, Redis Lua Engine, BullMQ Worker, PostgreSQL 16, Cloudflare R2, Stripe/Razorpay, and Resend. If frontend UX state or backend orchestration contradicts these sequences, this document wins.

> **Derives from:** `00-DECISION-LOG.md` v2.0 (`ADR-001`–`ADR-012`), `01-PLAN-AND-SCOPE.md` v1.2, `02-REQUIREMENTS.md` v1.2, `03-SYSTEM-ARCHITECTURE.md` v1.0, `04-ACTORS-ROLES-PERMISSIONS.md` v1.3, `05-DOMAIN-MODEL.md` v1.1, `06-DATABASE-SCHEMA.md` v1.2, `07-API-AND-REALTIME-CONTRACTS.md` v1.2.
>
> **Referenced by:** `09-SECURITY-AND-PLATFORM-RULES.md`, `10-TESTING-STRATEGY.md`, `storefront/STOREFRONT-SPEC.md`, `admin/ADMIN-SPEC.md`, `shared/EMAIL-AND-PDF-SPEC.md`, `report/DFD-AND-UML-DIAGRAMS.md`.

---

## 1. Purpose and Scope

### 1.1 What This Document Owns
*   All **17 canonical Phase 1 workflows** (`WF-CHK-*`, `WF-ORD-*`, `WF-CUS-*`, `WF-QTE-*`, `WF-ADM-*`, `WF-POP-*`, `WF-AUTH-*`, `WF-SYS-*`, `WF-PRV-*`).
*   Multi-item Redis Lua locking, compensating rollbacks, atomic PostgreSQL stock decrements, and late-webhook auto-refunds.
*   Bespoke commission negotiation, `L0 → L1` Magic Link promotion, tax-locked revisions, deposits, and final-balance settlement.
*   Admin Design Studio, Creative Popup authoring/publishing, `207 Multi-Status` cache fallback, and Storefront checkout suppression.
*   God Mode 2FA enrollment/sliding sessions, 30-second opaque impersonation handoff, `4 KB` R2 magic-byte rejection, `If-Match` conflict handling, Ack+Queue webhooks, all 4 private L3 crons, and DPDP anonymization.

### 1.2 What This Document Does NOT Cover
*   Exact Zod schema definitions and HTTP field types (See `07-API-AND-REALTIME-CONTRACTS.md` v1.2).
*   SQL DDL, indexes, and trigger implementations (See `06-DATABASE-SCHEMA.md` v1.2).
*   Visual wireframes and component layouts (See `storefront/STOREFRONT-SPEC.md` and `admin/ADMIN-SPEC.md`).

---

## 2. Global Workflow Conventions & UI State Rules

### 2.1 Participants & Symbols
*   **Actors:** `L0` Guest, `L1` Registered Customer, `L2` God Mode Admin, `L3A` Private Cron, `L3B` Payment Webhook.
*   **Surfaces:** `SF` (Storefront `craftique.com` + `/api/v1/*` proxy), `AD` (Admin Panel `admin.craftique.com` + `/api/v1/*` proxy).
*   **Backend:** `API` (Fastify), `RD` (Railway Redis 7 + Lua + BullMQ), `WRK` (Co-located BullMQ Worker), `PG` (PostgreSQL 16), `R2` (Cloudflare R2), `GW` (Stripe Checkout / Razorpay Hosted Payment Links), `MAIL` (Resend + React-PDF).
*   **Golden Rule:** Frontends **never** calculate authoritative INR totals or mutate PostgreSQL directly (`ADR-011`). All browser traffic flows through same-origin `/api/v1/*` proxies with `X-Craftique-Proxy-Secret`.

### 2.2 Mandatory UI State Reactions

| API Signal | Required Frontend Behavior |
| :--- | :--- |
| **`409 ITEM_LOCKED`** | Display `"This handcrafted piece is currently reserved in another checkout"` with retry prompt; keep cart intact. |
| **`409 STALE_DATA`** | Open Admin conflict modal (`"Modified in another tab — Reload latest"`), refusing silent overwrite. |
| **`207 Multi-Status`** | Mark Admin save **successful** and show a non-blocking amber toast: *"Saved; storefront cache will refresh within 60s."* |
| **`503 SERVICE_UNAVAILABLE`** | Disable checkout/mutation retry loops gracefully with `"Temporarily unavailable — please try again shortly"` + `X-Request-Id`. |
| **Any `4xx` / `5xx`** | Surface the `X-Request-Id` UUID inside the error banner for instant operator log lookup. |

---

## 3. Standard Commerce & Fulfillment Workflows

### 3.1 `WF-CHK-01` — Standard Multi-Item Checkout & Payment Success

Happy path for ready-to-ship 1-of-1 and small-batch handcrafted items. Cart items live unlocked in Redis (`cart:{ownerId}`) until the buyer clicks **Proceed to Payment**, which acquires sorted atomic Lua reservations (`600s`) and redirects to Stripe Checkout or Razorpay Hosted Payment Links.

```mermaid
sequenceDiagram
    autonumber
    actor C as Customer (L0 / L1)
    participant SF as Storefront + Proxy
    participant API as Fastify API
    participant RD as Redis (Lua + BullMQ)
    participant PG as PostgreSQL 16
    participant GW as Stripe / Razorpay
    participant WRK as BullMQ Worker
    participant MAIL as Resend + React-PDF

    C->>SF: Click "Proceed to Payment" (Packaging + Address + Gateway)
    SF->>API: POST /api/v1/checkout/initiate {kind: STANDARD_ORDER} + Idempotency-Key
    API->>RD: Read cart:{ownerId} -> Sort variantIds Lexicographically
    API->>PG: Fetch Live Prices, Tax Rate & inventoryCount (INR Only)
    API->>RD: EVAL lock-acquire.lua (Per Sorted Variant, 600s TTL)
    RD-->>API: All Variants Reserved
    API->>PG: TX: Upsert Customer(isGuest) + Create PENDING Order, OrderItem Snapshots, GuestAccessToken (if L0), Payment(INITIATED)
    API->>GW: PaymentProvider.createCheckout(Server INR Total, Metadata: {kind: STANDARD_ORDER, orderId})
    GW-->>API: {gatewaySessionId, paymentUrl}
    API->>RD: Cache 201 Response under idem:{route}:{key} (24h)
    API-->>SF: 201 Created {orderId, orderNumber, paymentUrl, lockExpiresAt}
    SF->>GW: Redirect Browser to Hosted Checkout

    Note over SF: While on checkout/wait screen, SF polls GET /api/v1/cart every 15s for remainingSeconds

    C->>GW: Complete Hosted Payment
    GW-->>SF: Redirect to /order-confirmation
    GW->>API: POST /v1/webhooks/:gw (IP/CIDR + HMAC + < 5m Replay)
    API->>PG: INSERT WebhookEvent (id) ON CONFLICT DO NOTHING
    API->>RD: Enqueue Normalized Payment Event
    API-->>GW: 200 OK (Ack < 100ms)

    WRK->>RD: Dequeue Event
    WRK->>PG: BEGIN TX: For each OrderItem -> UPDATE Variant SET inventoryCount = inventoryCount - qty WHERE id = $1 AND inventoryCount >= qty
    WRK->>PG: INSERT InventoryHistory(ORDER_PAID) + Payment(SUCCEEDED, gatewayTxId) + Order(PAID) -> COMMIT
    WRK->>RD: EVAL lock-release.lua (Caller Owned) + DEL cart:{ownerId}
    WRK->>MAIL: Render React-PDF Receipt & Email Customer (+ Guest Lookup Code if L0)
```

---

### 3.2 `WF-CHK-02` — Race-Condition Stockout, Early Lock Release & Late-Webhook Auto-Refund

Handles all three failure paths during standard checkout: (1) intentional abandonment via `DELETE /api/v1/checkout/lock`, (2) Redis outage fail-closed `503`, and (3) a delayed payment webhook arriving after the 30-minute `CANCELLED` sweep or after another buyer exhausted stock (including multi-item partial stockout where PostgreSQL rolls back the entire transaction cleanly).

```mermaid
sequenceDiagram
    autonumber
    actor C as Customer
    participant API as Fastify API
    participant RD as Redis (Lua)
    participant WRK as BullMQ Worker
    participant PG as PostgreSQL 16
    participant GW as Stripe / Razorpay
    participant MAIL as Resend

    alt Path A: Customer Abandons Checkout Early
        C->>API: DELETE /api/v1/checkout/lock {kind: STANDARD_ORDER}
        API->>RD: EVAL lock-release.lua (Deletes ONLY if callerId matches owner)
        API-->>C: 204 No Content (Item immediately available to others)
    else Path B: Redis Outage During Checkout
        C->>API: POST /api/v1/checkout/initiate
        API->>RD: Circuit Breaker State = OPEN (> 150ms timeout)
        API-->>C: 503 SERVICE_UNAVAILABLE (Fail Closed — Never Unguarded)
    else Path C: Late Payment Webhook After Lock Expiry or Stockout
        GW->>API: Webhook payment_intent.succeeded (Order X)
        API-->>GW: 200 OK (Ack+Queue)
        WRK->>PG: Fetch Order X (with FOR UPDATE)
        alt Order Already CANCELLED by 30m Sweep
            WRK->>GW: PaymentProvider.createRefund(fullAmount)
            WRK->>PG: INSERT Refund(LOCK_EXPIRED) + Order -> REFUNDED_OUT_OF_STOCK
            WRK->>MAIL: Email "Session Expired — Full Refund Issued"
        else Order Still PENDING -> Attempt Atomic Multi-Item Stock Decrement
            WRK->>PG: BEGIN TX: Decrement Each OrderItem (WHERE inventoryCount >= qty)
            Note over WRK,PG: If ANY variant updates 0 rows -> ROLLBACK entire TX (zero partial stock loss)
            WRK->>GW: PaymentProvider.createRefund(fullAmount)
            WRK->>PG: INSERT Refund(OUT_OF_STOCK) + Order -> REFUNDED_OUT_OF_STOCK
            WRK->>MAIL: Email "Item Sold Out — Full Refund Issued"
        end
    end
```

---

### 3.3 `WF-ORD-01` — Guest Lookup, Fulfillment, Pre-Shipment Cancel & Unified Manual Refund

Covers post-purchase operations across `L0`, `L1`, and `L2`:
*   **Guest Lookup (`L0`):** Storefront strips any emailed lookup code from the URL via `history.replaceState` and calls `POST /api/v1/orders/lookup` with `{ orderNumber, accessToken }` in the JSON body (never query strings). Returns order status, tracking, and items only (no street address).
*   **Fulfillment (`L2`):** Admin opens Order (`ETag`), enters courier + tracking, and sends `PUT /api/v1/admin/orders/:id/status` with `If-Match`. Transitions `PAID → SHIPPED` (blocked if `DISPUTED`) and emails tracking link.
*   **Pre-Shipment Cancel (`L1` only):** Allowed strictly when `Order.status === 'PAID'` and `trackingNumber IS NULL`. Calls `PaymentProvider.createRefund()`, inserts `Refund(CUSTOMER_CANCELLED)`, restores variant stock (`InventoryHistory(REFUND_RESTORE)`), and moves Order to `REFUNDED`.
*   **Unified Manual Refund (`L2`):** `POST /api/v1/admin/payments/:paymentId/refund` (`Idempotency-Key` required) handles standard orders, quote deposits, and quote balances uniformly, guarded by PostgreSQL's `trg_prevent_over_refund`.

```mermaid
flowchart LR
    PAID["Order: PAID"] -->|"L1 Cancel (trackingNumber IS NULL)"| REF1["Gateway Refund +<br/>Restore Stock +<br/>Order: REFUNDED"]
    PAID -->|"L2 Add Tracking (If-Match)"| SHIP["Order: SHIPPED<br/>(Email Tracking)"]
    SHIP -->|"Courier Delivered"| DEL["Order: DELIVERED"]
    PAID -->|"L2 Manual Refund<br/>(Idempotency-Key + Over-Refund Trigger)"| REF2["Refund(ADMIN_MANUAL) +<br/>Order: REFUNDED"]
```

---

## 4. Custom Commission & Quote Workflows

### 4.1 `WF-CUS-01` — Custom Request Submission & `NEEDS_INFO` Loop

Bespoke leads stay outside the shopping cart. Guests (`L0`) submit freely without logging in; if Admin requests clearer reference links (`NEEDS_INFO`), the email carries a **1-click Magic Link** that upgrades the buyer to `L1` and claims the request automatically.

```mermaid
sequenceDiagram
    autonumber
    actor C as Customer (L0 / L1)
    participant SF as Storefront
    participant API as Fastify API
    participant TS as Cloudflare Turnstile
    participant PG as PostgreSQL 16
    actor A as Admin (L2)
    participant MAIL as Resend

    C->>SF: Submit Custom Form (Drive/Dropbox/Imgur URL + Description + Turnstile)
    SF->>API: POST /api/v1/custom-requests (3 req/hr/IP limit)
    API->>API: Zod .strict() + Node new URL() Allowlist (Zero Files / Zero SSRF)
    API->>TS: POST /turnstile/v0/siteverify
    TS-->>API: Valid Human Token
    API->>PG: Upsert Customer(isGuest) + INSERT CustomRequest(REQUESTED)
    API-->>SF: 201 Created

    A->>API: Open Custom Inbox -> PUT /api/v1/admin/custom-requests/:id/status {UNDER_REVIEW} (If-Match)
    alt Reference Link Broken or Private
        A->>API: PUT /api/v1/admin/custom-requests/:id/status {NEEDS_INFO, adminNote} (If-Match)
        API->>MAIL: Email Customer with 1-Click Magic Link
        C->>SF: Click Magic Link -> Upgraded to L1 (Claims Request)
        C->>API: PUT /api/v1/custom-requests/:id {updatedReferenceUrl}
        API->>PG: Update referenceUrl + Status -> UNDER_REVIEW
    else Commission Unfeasible
        A->>API: PUT /api/v1/admin/custom-requests/:id/status {REJECTED, adminNote} (If-Match)
        API->>MAIL: Email Polite Decline
    end
```

---

### 4.2 `WF-QTE-01` — Tax-Locked Quote Generation, Revisions & 48-Hour Expiry Re-Quote

Admin submits `subtotalAmount`, `taxRateLocked`, and `depositPct`; Fastify computes exact INR `taxAmount`, `totalAmount`, `depositAmount`, and `balanceAmount` server-side so PostgreSQL math `CHECK` constraints never drift. `taxRateLocked` freezes permanently on `INSERT`.

```mermaid
sequenceDiagram
    autonumber
    actor A as Admin (L2)
    participant API as Fastify API
    participant PG as PostgreSQL 16
    participant MAIL as Resend
    actor C as Customer (L1)

    A->>API: POST /api/v1/admin/quotes {requestId, subtotalAmount, taxRateLocked, depositPct}
    API->>API: Compute taxAmount, totalAmount, depositAmount, balanceAmount (INR)
    API->>PG: INSERT Quote(QUOTED, expiresAt = NOW + 48h) + CustomRequest -> QUOTED
    API->>MAIL: Email Quote Ready (with 1-Click Magic Link if L0)

    alt Customer Requests Changes
        C->>API: POST /api/v1/quotes/:id/request-revision {reason}
        API->>PG: Quote -> REVISION_REQUESTED
        API->>MAIL: Notify Admin
        A->>API: POST /api/v1/admin/quotes/:id/revise {subtotalAmount, depositPct, reason} (If-Match)
        API->>API: Recompute Totals Using Immutable taxRateLocked
        API->>PG: TX: INSERT QuoteRevision + Update Quote -> QUOTED (expiresAt = NOW + 48h)
        API->>MAIL: Email Revised Quote
    else 48 Hours Elapse Without Acceptance
        Note over PG: Hourly L3A expire-quotes cron transitions Quote -> EXPIRED
        Note over A,PG: Partial unique index frees requestId -> Admin may issue a fresh Quote
    end
```

---

### 4.3 `WF-QTE-02` — Terms Acceptance, Deposit, Production & Final Balance

Customer acceptance is blocked at both Zod and PostgreSQL `CHECK` layers unless `acceptedNonRefundableTerms === true` (Consumer Protection compliance). Quote payments use `lock:quote:{quoteId}:{DEPOSIT|FINAL_BALANCE}` (`SET NX EX 600`) to prevent double-tab checkouts.

```mermaid
sequenceDiagram
    autonumber
    actor C as Customer (L1)
    participant API as Fastify API
    participant RD as Redis
    participant PG as PostgreSQL 16
    participant GW as Stripe / Razorpay
    participant WRK as BullMQ Worker
    actor A as Admin (L2)
    participant MAIL as Resend + React-PDF

    C->>API: POST /api/v1/quotes/:id/accept {acceptedNonRefundableTerms: true}
    API->>PG: Quote -> ACCEPTED (acceptedAt = NOW, expiresAt = +48h; Financials Now Frozen by SQL Trigger)

    C->>API: POST /api/v1/checkout/initiate {kind: QUOTE_DEPOSIT, quoteId} + Idempotency-Key
    API->>RD: SET lock:quote:{id}:DEPOSIT {customerId} NX EX 600
    API->>PG: INSERT Payment(QUOTE_DEPOSIT, INITIATED)
    API->>GW: Create Hosted Checkout for depositAmount
    API-->>C: 201 Created {paymentUrl, lockExpiresAt}

    C->>GW: Pay Deposit
    GW->>API: Webhook payment_intent.succeeded (Ack+Queue < 100ms)
    WRK->>PG: Payment -> SUCCEEDED + Quote -> DEPOSIT_PAID
    WRK->>RD: DEL lock:quote:{id}:DEPOSIT
    WRK->>MAIL: Email Deposit Receipt (React-PDF) + Notify Admin "Start Production"

    A->>API: PUT /api/v1/admin/quotes/:id/status {IN_PRODUCTION} (If-Match)
    Note over A: Artisan crafts bespoke piece
    A->>API: POST /api/v1/admin/quotes/:id/final-invoice (If-Match)
    API->>PG: Quote -> FINAL_PAYMENT_PENDING
    API->>MAIL: Email Final Balance Invoice Link

    C->>API: POST /api/v1/checkout/initiate {kind: QUOTE_FINAL_BALANCE, quoteId} + Idempotency-Key
    API->>RD: SET lock:quote:{id}:FINAL_BALANCE {customerId} NX EX 600
    C->>GW: Pay Final Balance
    GW->>API: Webhook payment_intent.succeeded (Ack+Queue < 100ms)
    WRK->>PG: Payment -> SUCCEEDED + Quote -> COMPLETED + CustomRequest -> CLOSED
    WRK->>RD: DEL lock:quote:{id}:FINAL_BALANCE
    WRK->>MAIL: Email Final Paid Invoice (React-PDF)
    A->>API: PUT /api/v1/admin/quotes/:id/status {COMPLETED, trackingNumber, carrierName} (If-Match)
```

---

## 5. Design Studio & Creative Popup Workflows

### 5.1 `WF-ADM-03` — Structured Design Controls & `207 Multi-Status` Revalidation

Admin customizes layouts, colors, typography, and radii without writing CSS or HTML (`ADR-002`). Changes publish instantaneously via Next.js On-Demand Revalidation (`ADR-005`) and degrade cleanly to `207 Multi-Status` if the frontend webhook fails.

```mermaid
sequenceDiagram
    autonumber
    actor A as Admin (L2)
    participant AD as Admin Design Studio
    participant API as Fastify API
    participant PG as PostgreSQL 16
    participant SF as Storefront /api/revalidate

    A->>AD: Edit Layout, Hex Colors, Font Pairing & Radii (Live Preview + WCAG AA >= 4.5:1)
    A->>AD: Click "Publish Design"
    AD->>API: PUT /api/v1/admin/theme (If-Match: updatedAt)
    API->>API: Zod .strict() + Server WCAG AA Contrast Refinement (Zero Raw CSS/HTML)
    API->>PG: UPDATE ThemeSetting(ACTIVE_THEME) + INSERT AuditLog
    API->>SF: POST /api/revalidate {tags: ["theme"]} + X-Revalidate-Secret
    alt Revalidation Succeeds (200 OK)
        SF-->>API: 200 OK (Cache Tag Purged)
        API-->>AD: 200 OK (Instant Storefront Update)
    else Storefront Unreachable / Timeout
        SF--xAPI: Timeout / 5xx
        API-->>AD: 207 Multi-Status {data, meta: {cacheSync: "FAILED", warning}}
        Note over AD: Show Amber Toast: "Saved — public cache refreshes within <= 60s"
    end
```

---

### 5.2 `WF-POP-02` — Admin Creative Popup Authoring & Publish

```mermaid
sequenceDiagram
    autonumber
    actor A as Admin (L2)
    participant AD as Admin Popup Builder
    participant API as Fastify API
    participant R2 as Cloudflare R2
    participant PG as PostgreSQL 16
    participant SF as Storefront /api/revalidate

    opt Popup Uses Artwork Image
        AD->>API: POST /api/v1/admin/media/presign {folder: "popups", contentType, sizeBytes}
        API-->>AD: {uploadUrl, objectKey}
        AD->>R2: Direct PUT uploadUrl
    end

    A->>AD: Configure Archetype, Motion, Schedule, Triggers, Relative CTA & Live Preview
    AD->>API: POST /api/v1/admin/popups (or PUT /:id + If-Match)
    API->>API: Zod .strict() (CTA ^/(?!/) + Exclude /checkout + WCAG AA) + isomorphic-dompurify(bodyHtml)
    opt imageKey Present
        API->>R2: GET objectKey (Range: bytes=0-4099) -> Verify Magic Bytes
    end
    API->>PG: Persist PopupCampaign + INSERT AuditLog
    API->>SF: POST /api/revalidate {tags: ["popups"]}
    API-->>AD: 201 / 200 OK (or 207 Multi-Status on Revalidation Fallback)
```

---

### 5.3 `WF-POP-01` — Storefront Lazy Popup Evaluation & Hard Checkout Suppression

Executes entirely inside a lazy-loaded (`< 15 KB`, `CLS = 0`) client bundle reading SSR-cached `GET /v1/popups/active` data — producing **zero L0 database writes**.

```mermaid
flowchart TD
    NAV["Storefront Route Mount / Navigation"] --> SUPP{"Route Starts With<br/>/checkout or /payment?"}
    SUPP -->|"Yes"| BLOCK["HARD SUPPRESS<br/>Never Interrupt 10m Lock"]
    SUPP -->|"No"| ELIG["Filter Cached Active Popups:<br/>1. startsAt <= nowUTC < endsAt<br/>2. Route Matches include & !exclude<br/>3. Audience Matches (ALL / GUEST / REGISTERED)"]
    ELIG --> PRIO["Sort by priority DESC"]
    PRIO --> CAP{"Check Browser localStorage Cap<br/>(ONCE_PER_SESSION / N_DAYS / ONCE_EVER)<br/>& Max 1 Modal Already Shown?"}
    CAP -->|"All Capped / None Eligible"| NONE["Render Nothing (Zero DOM Overhead)"]
    CAP -->|"Top Candidate Eligible"| TRIG["Attach Lazy Trigger Listener<br/>(LANDING / DELAY_SECONDS / SCROLL_PERCENT / EXIT_INTENT)"]
    TRIG --> FIRE["Trigger Fires -> Write localStorage Stamp"]
    FIRE --> RM{"prefers-reduced-motion?"}
    RM -->|"Yes"| FADE["Simple Opacity Fade"]
    RM -->|"No"| PRESET["Run Configured MotionPreset"]
    FADE --> MODAL["Render Accessible Dialog<br/>role=dialog · Focus Trap · Esc Close · Relative CTA Only"]
    PRESET --> MODAL
```

---

## 6. Admin Operations, Security & Media Workflows

### 6.1 `WF-AUTH-02` — God Mode 2FA Enrollment, Login, Sliding Timeout & Break-Glass

```mermaid
sequenceDiagram
    autonumber
    actor A as Owner / Admin (L2)
    participant AD as Admin Panel (admin.craftique.com)
    participant API as Fastify API
    participant RD as Redis
    participant PG as PostgreSQL 16

    A->>AD: Submit Email + Password
    AD->>API: POST /api/v1/admin/login
    API->>PG: Fetch Admin by Lowercase Email
    API->>API: Argon2id Verify (Dummy Argon2id Run if Email Unknown)
    API-->>AD: Set 5m __Host-craftique_adm_pre + {requires2FA: true, totpEnrolled}

    alt First Run (totpEnrolled == false)
        AD->>API: POST /api/v1/admin/2fa/enroll (Verify First TOTP Code)
        API->>PG: Save totpSecretEncrypted + 10 Argon2id Backup Codes
        API-->>AD: Display 10 Backup Codes Once
    end

    A->>AD: Submit 6-Digit TOTP (or Click "Use Backup Code")
    AD->>API: POST /api/v1/admin/login/verify {code} (or /login/recovery)
    alt Invalid TOTP
        API->>RD: Atomic INCR lockout:admin:{ip}:{accountId} (EX 1800)
        Note over API,RD: >= 3 Fails -> 403 LOCKED_OUT (30m Scoped to IP + Account ID)
    else Valid TOTP / Backup Code
        API->>RD: SET admin:sess:{jti} {ipHash} EX 900
        API-->>AD: Set __Host-craftique_adm (RS256 4h Cap, No Refresh, SameSite=Strict)
    end

    Note over AD,RD: Every authenticated request refreshes EXPIRE admin:sess:{jti} 900 (15m Sliding Idle Timeout)
    Note over A,API: Logout -> POST /api/v1/admin/logout runs DEL admin:sess:{jti} (Instant Stolen-Laptop Revocation)
    Note over A,PG: Lost 2FA + Backup Codes -> Run Railway Private CLI: cli:admin-recover (Zero HTTP Route)
```

---

### 6.2 `WF-ADM-02` — Read-Only Impersonation (30-Second Opaque Handoff)

Eliminates JWT-in-URL leakage (`09` §4.5) while enforcing read-only behavior at both the Storefront UI and Fastify middleware layers.

```mermaid
sequenceDiagram
    autonumber
    actor A as Admin (L2)
    participant AD as Admin Panel
    participant API as Fastify API
    participant RD as Redis
    participant PG as PostgreSQL 16
    participant SF as Storefront

    A->>AD: Click "Impersonate Customer"
    AD->>API: POST /api/v1/admin/impersonate {customerId}
    API->>PG: INSERT AuditLog (SECURITY_IMPERSONATION, ipAddress, requestId)
    API->>RD: SET impersonate:code:{opaqueId} {customerId, adminId} EX 30
    API-->>AD: {handoffCode: opaqueId, storefrontPath: "/impersonate"}
    AD->>SF: Open New Tab: [https://craftique.com/impersonate?code=opaqueId](https://craftique.com/impersonate?code=opaqueId)
    SF->>SF: Immediately Strip Query String via history.replaceState
    SF->>API: POST /api/v1/auth/impersonate/exchange {code: opaqueId}
    API->>RD: GETDEL impersonate:code:{opaqueId} (Single-Use Atomic Consume)
    API-->>SF: Set __Host-craftique_cus (RS256 JWT with readOnly: true, 15m TTL)
    SF-->>A: Render Customer View + Persistent "READ-ONLY IMPERSONATION" Banner
    Note over SF,API: All mutating UI controls disabled; any POST/PUT/DELETE carrying readOnly: true -> 403 FORBIDDEN
```

---

### 6.3 `WF-ADM-04` — Direct-to-R2 Presign & `4 KB` Magic-Byte Spoof Rejection

```mermaid
sequenceDiagram
    autonumber
    participant AD as Admin Panel
    participant API as Fastify API
    participant R2 as Cloudflare R2
    participant PG as PostgreSQL 16

    AD->>API: POST /api/v1/admin/media/presign {folder, contentType, sizeBytes <= 10MB}
    API->>API: Mint Server UUID Key: {folder}/{uuid}.{ext} (Never Client Filename)
    API-->>AD: {uploadUrl (5m SigV4 PUT), objectKey, previewUrl}
    AD->>R2: PUT uploadUrl (Direct Binary Upload — Zero Fastify Disk/RAM)
    R2-->>AD: 200 OK
    AD->>API: Save Product / Portfolio / Popup with objectKey
    API->>R2: GET objectKey (Range: bytes=0-4099 — Max 4 KB RAM)
    R2-->>API: First 4 KB Bytes
    API->>API: Inspect True Binary Signature (JPEG / PNG / WebP / AVIF)
    alt Valid Image Signature
        API->>PG: Persist objectKey
        API-->>AD: 200 OK
    else Disguised .exe / .svg / .html Spoof
        API->>R2: DELETE objectKey Immediately
        API-->>AD: 400 INVALID_MEDIA_SIGNATURE
    end
```

---

### 6.4 `WF-ADM-05` — Two-Tab Optimistic Concurrency (`ETag` / `If-Match`)

```mermaid
sequenceDiagram
    autonumber
    participant T1 as Admin Tab A
    participant T2 as Admin Tab B
    participant API as Fastify API
    participant PG as PostgreSQL 16

    T1->>API: GET /api/v1/admin/products/:id -> ETag: "2026-11-29T03:00:00.000Z"
    T2->>API: GET /api/v1/admin/products/:id -> ETag: "2026-11-29T03:00:00.000Z"
    T1->>API: PUT /api/v1/admin/products/:id (If-Match: "2026-11-29T03:00:00.000Z")
    API->>PG: UPDATE ... WHERE id = $1 AND updatedAt = $2 -> 1 Row Updated (New updatedAt)
    API-->>T1: 200 OK + New ETag
    T2->>API: PUT /api/v1/admin/products/:id (If-Match: "2026-11-29T03:00:00.000Z")
    API->>PG: UPDATE ... WHERE id = $1 AND updatedAt = $2 -> 0 Rows Updated
    API-->>T2: 409 STALE_DATA (Tab B Displays Reload/Merge Conflict Modal)
```

---

## 7. System Automation & Chargeback Workflows (`L3`)

### 7.1 `WF-SYS-02` — Ack+Queue Webhooks, `DISPUTED` Override & BullMQ DLQ

Stripe and Razorpay webhooks acknowledge in `< 100ms` and process asynchronously with 5x exponential retry backoff before moving unrecoverable failures to a Dead Letter Queue (`WebhookEvent.status = FAILED_DLQ`). Chargebacks (`charge.dispute.created`) immediately save `preDisputeStatus` and freeze fulfillment/production.

```mermaid
flowchart TD
    IN["L3B Webhook Ingress<br/>/v1/webhooks/stripe or /razorpay"] --> SEC["1. IP / Env CIDR Check<br/>2. timingSafeEqual(HMAC)<br/>3. Timestamp < 5m Replay Guard"]
    SEC -->|"Fail"| REJ["400 / 403 Reject Immediately"]
    SEC -->|"Pass"| PK["INSERT WebhookEvent(id) ON CONFLICT DO NOTHING"]
    PK -->|"Duplicate"| DUP["200 OK (Idempotent No-Op)"]
    PK -->|"New"| ENQ["Enqueue to BullMQ -> Return 200 OK (< 100ms)"]

    ENQ --> WRK["Worker Dequeues Event"]
    WRK --> TYPE{"Event Type?"}
    TYPE -->|"payment_intent.succeeded"| PAY["Route by Metadata:<br/>STANDARD_ORDER (WF-CHK-01/02) or<br/>QUOTE_DEPOSIT / FINAL_BALANCE (WF-QTE-02)"]
    TYPE -->|"charge.dispute.created"| DISP["Save preDisputeStatus -> Set DISPUTED<br/>Flag Urgent Admin Dashboard Alert<br/>Halt Shipment / Production"]
    TYPE -->|"charge.dispute.closed (WON)"| WON["Restore preDisputeStatus<br/>(PAID/SHIPPED or DEPOSIT_PAID/IN_PRODUCTION/COMPLETED)"]
    TYPE -->|"charge.dispute.closed (LOST)"| LOST["Order -> REFUNDED (or Quote -> EXPIRED)<br/>INSERT Refund(CHARGEBACK_LOST)"]
    WRK -->|"Transient Crash (<= 5 Retries)"| RETRY["Exponential Backoff Retry"]
    RETRY -->|"Exhausted"| DLQ["WebhookEvent -> FAILED_DLQ + Alert Ops"]
```

---

### 7.2 `WF-SYS-01` — The Four Private Network `L3A` Cron Jobs

Triggered exclusively by Railway Native Cron over the private network using `X-System-API-Key` (constant-time verified; zero browser CORS).

| Cron Endpoint | Schedule | Deterministic Step Sequence |
| :--- | :--- | :--- |
| **`POST /v1/system/cron/expire-quotes`** | Hourly (`:00`) | 1. Query `Quote` `WHERE status IN ('QUOTED', 'ACCEPTED') AND expiresAt <= NOW(3)`.<br/>2. Update `Quote.status = 'EXPIRED'` and move linked `CustomRequest` back to `UNDER_REVIEW` (allowing Admin to re-quote).<br/>3. Email buyer expiration notice. |
| **`POST /v1/system/cron/abandoned-checkouts`** | Hourly (`:15`) | 1. **30m Sweep:** Update unpaid `Order` `WHERE status = 'PENDING' AND createdAt <= NOW(3) - 30m` to `CANCELLED`.<br/>2. **24h Reminder:** Query `Order` `WHERE status = 'CANCELLED' AND abandonedEmailSentAt IS NULL AND createdAt <= NOW(3) - 24h`.<br/>3. Enqueue one Resend reminder email and stamp `abandonedEmailSentAt = NOW(3)` (prevents hourly re-spam). |
| **`POST /v1/system/cron/anonymize-customers`** | Nightly (`02:00 IST`) | Executes Phase 2 of `WF-PRV-02` (scrubs soft-deleted `Customer` PII + unpaid `CANCELLED` order PII snapshots; retains paid tax ledgers). |
| **`POST /v1/system/cron/cleanup-r2`** | Weekly (`Sun 03:00 IST`) | 1. Collect all referenced keys across **both active and soft-deleted** `Product.imageKeys`, `PortfolioItem.imageKey`, and `PopupCampaign.imageKey`.<br/>2. List R2 bucket objects with `LastModified < NOW - 24h`.<br/>3. Delete unreferenced orphaned objects and write `AuditLog(L3_SYSTEM, R2_ORPHAN_CLEANUP)`. |

---

## 8. Identity, Guest Claiming & DPDP Privacy Workflows

### 8.1 `WF-PRV-01` — L1 Auth, Guest Order Claiming, Cart Merge & Refresh Rotation

Because `06` v1.2 models guests as `Customer(isGuest=true)` rows rather than nullable foreign keys, logging in via Magic Link or Google OAuth PKCE claims every historical order and custom request atomically while merging the guest's Redis cart.

```mermaid
sequenceDiagram
    autonumber
    actor U as Guest / Customer
    participant SF as Storefront (craftique.com)
    participant API as Fastify API
    participant RD as Redis
    participant PG as PostgreSQL 16

    alt Email Magic Link
        U->>SF: Submit Email (Rate-Limited 1/min/email, 5/hr/IP)
        SF->>API: POST /api/v1/auth/magic-link {email}
        API->>RD: SET magic:{sha256(token)} {email} EX 900 -> Email Link
        U->>SF: Open /auth/verify -> Submit Token in POST Body
        SF->>API: POST /api/v1/auth/magic-link/verify {token}
        API->>RD: GETDEL magic:{sha256(token)} (Single-Use)
    else Google OAuth 2.0 (PKCE S256)
        U->>SF: Click "Continue with Google" -> GET /api/v1/auth/google/start
        API-->>SF: Set 5m HttpOnly state + PKCE Cookie -> Redirect Google
        SF->>API: GET /api/v1/auth/google/callback -> Verify state & PKCE
    end

    API->>PG: Check Customer(email): If deletedAt IS NOT NULL -> 409 ACCOUNT_DELETION_PENDING
    API->>PG: Upsert Customer(isGuest = false, googleSub) -> Claims All Prior Orders & CustomRequests Atomically
    opt Guest Cart Cookie (__Host-craftique_gsid) Present
        API->>RD: Merge cart:{gsid} into cart:{customerId} (Cap qty <= 10) + DEL cart:{gsid}
    end
    API->>PG: INSERT CustomerRefreshToken (SHA-256 Hash, New tokenFamilyId, 7d TTL)
    API-->>SF: Set __Host-craftique_cus (15m RS256) + __Host-craftique_cus_rt + craftique_csrf

    Note over SF,PG: Refresh Rotation: POST /api/v1/auth/refresh rotates token; reusing an already-rotated token revokes entire tokenFamilyId
```

---

### 8.2 `WF-PRV-02` — DPDP Account Anonymization (Self-Service & Audited Admin Force)

```mermaid
sequenceDiagram
    autonumber
    actor U as Customer (L1) / Admin (L2)
    participant API as Fastify API
    participant RD as Redis
    participant PG as PostgreSQL 16
    participant CRON as Nightly L3A Cron (02:00 IST)

    alt Customer Self-Service
        U->>API: DELETE /api/v1/auth/me
    else Admin Force-Anonymize (Written DPDP Request)
        U->>API: POST /api/v1/admin/customers/:id/anonymize
        API->>PG: INSERT AuditLog (ADMIN_FORCE_ANONYMIZE)
    end

    API->>PG: BEGIN TX: Customer.deletedAt = NOW(3) + Revoke All CustomerRefreshToken + HARD DELETE All CustomerAddress -> COMMIT
    API->>RD: SET blocklist:jti:{jti} 1 EX remainingTTL + DEL cart:{customerId}
    API-->>U: 200 OK (Immediate Force Logout)

    Note over CRON: Nightly Private Cron: POST /v1/system/cron/anonymize-customers
    CRON->>PG: Find Customers WHERE deletedAt IS NOT NULL AND email NOT LIKE 'deleted_%'
    CRON->>PG: UPDATE Customer SET email = 'deleted_{id}@craftique.com', name = 'Deleted User', googleSub = NULL
    CRON->>PG: UPDATE Order SET customerEmailSnapshot = 'deleted@craftique.com', shippingAddressJson = '{}' WHERE customerId = $1 AND status = 'CANCELLED'
    Note right of PG: PAID / SHIPPED / DELIVERED / REFUNDED Orders Stay Intact (Protected by Trigger for 8-Year Tax Law)
```

---

## 9. Complete Traceability Matrix (All 17 Workflows)

| Workflow ID | Title | Traces To (`00`, `02`, `04`, `05`, `06`, `07`) | Primary Test (`10`) |
| :--- | :--- | :--- | :--- |
| **`WF-CHK-01`** | Standard Multi-Item Checkout & Payment Success | `ADR-004`, `ADR-007`, `FR-SF-003`–`006`, `FR-SF-015`, `FR-SF-020` | `redis_lock_concurrency_race` |
| **`WF-CHK-02`** | Stockout Auto-Refund, Early Release & Redis `503` | `ADR-004`, `FR-XC-009`, `06` `CHECK >= 0`, `07` §6.2 | `stockout_autorefund_and_redis_503` |
| **`WF-ORD-01`** | Guest Lookup, Fulfillment, Cancel & Manual Refund | `FR-SF-012`, `FR-AD-004`, `FR-AD-016`, `06` `trg_prevent_over_refund` | `guest_lookup_cancel_and_refund_guard` |
| **`WF-CUS-01`** | Custom Request & `NEEDS_INFO` Loop | `ADR-003`, `ADR-006`, `FR-SF-008`–`010`, `FR-SF-018`, `FR-AD-005` | `custom_url_ssrf_allowlist` |
| **`WF-QTE-01`** | Tax-Locked Quote, Revisions & 48h Re-Quote | `FR-AD-006`–`007`, `FR-AD-015`, `06` `trg_protect_quote_financials` | `tax_rate_lock_immutability` |
| **`WF-QTE-02`** | Terms Acceptance, Deposit, Production & Balance | `ADR-006`, `FR-SF-011`, `06` `chk_quote_terms_accepted` | `quote_terms_and_deposit_flow` |
| **`WF-ADM-03`** | Structured Design Controls & `207` Revalidation | `ADR-002`, `ADR-005`, `FR-AD-008`, `FR-AD-010` | `design_token_wcag_and_207_fallback` |
| **`WF-POP-02`** | Admin Creative Popup Authoring & Publish | `ADR-002`, `ADR-005`, `ADR-010`, `FR-AD-018`, `BR-10` | `popup_crud_relative_cta_revalidate` |
| **`WF-POP-01`** | Storefront Lazy Popup & Checkout Suppression | `FR-SF-014`, `NFR-P-05/06`, `NFR-U-03`, `BR-10` | `popup_trigger_checkout_suppression` |
| **`WF-AUTH-02`** | God Mode 2FA, Sliding Session & CLI Recovery | `ADR-001`, `ADR-012`, `FR-AD-011`, `04` §6.2 | `god_mode_2fa_atomic_lockout` |
| **`WF-ADM-02`** | Read-Only Impersonation (30s Opaque Handoff) | `FR-AD-012`, `04` §8.3, `09` §4.5 | `impersonation_readonly_audit` |
| **`WF-ADM-04`** | Direct-to-R2 Presign & `4 KB` Spoof Rejection | `ADR-010`, `FR-AD-013`, `03` §8.1 | `r2_presign_magic_byte_verification` |
| **`WF-ADM-05`** | Two-Tab Optimistic Concurrency (`If-Match`) | `FR-AD-017`, `06` `Timestamptz(3)`, `07` §3.2 | `optimistic_lock_409_and_audit_trigger` |
| **`WF-SYS-02`** | Ack+Queue Webhooks, `DISPUTED` Override & DLQ | `ADR-007`, `FR-XC-004`, `FR-XC-007`, `FR-XC-008` | `webhook_replay_idempotency_dispute` |
| **`WF-SYS-01`** | All 4 Private Network `L3A` Cron Jobs | `ADR-008`, `FR-XC-001`, `FR-XC-002`, `FR-XC-006`, `FR-XC-010` | `cron_constant_time_key_auth` |
| **`WF-PRV-01`** | L1 Magic Link / OAuth PKCE, Claim & Cart Merge | `ADR-012`, `FR-SF-016`, `FR-XC-012`, `04` §6.1 | `guest_order_claiming_and_cart_merge` |
| **`WF-PRV-02`** | DPDP Account Anonymization (Self & Force) | `ADR-009`, `FR-SF-013`, `FR-XC-010`, `04` §8.2 | `dpdp_anonymization_cron` |

---

**End of Document `08-WORKFLOWS.md` v1.1.**
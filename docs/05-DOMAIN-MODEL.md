# `docs/05-DOMAIN-MODEL.md`

**Document:** `docs/05-DOMAIN-MODEL.md`
**Project:** Craftique — Single-Vendor E-Commerce (Handcrafted + Custom)
**Version:** 1.1 (Reconciled · 6 Bounded Contexts, 24 Entities, 3 FSMs, Lua Redis & Popup Domain)
**Status:** Locked — Foundational Domain Specification
**Owner:** Shaghaf
**Purpose:** Single source of truth for Craftique's bounded contexts, aggregate roots, 24 domain entities, unified conceptual ERD, state machines (`Order`, `CustomRequest`, `Quote`), Redis ephemeral data model, and 14 unbreakable domain invariants. Bridges `02-REQUIREMENTS.md` and `06-DATABASE-SCHEMA.md`. If a Prisma table, trigger, or API service contradicts this document, this document wins.

> **Derives from:** `00-DECISION-LOG.md` v2.0 (`ADR-001`–`ADR-012`), `01-PLAN-AND-SCOPE.md` v1.2, `02-REQUIREMENTS.md` v1.2, `03-SYSTEM-ARCHITECTURE.md` v1.0, `04-ACTORS-ROLES-PERMISSIONS.md` v1.3.
>
> **Referenced by:** `06-DATABASE-SCHEMA.md`, `07-API-AND-REALTIME-CONTRACTS.md`, `08-WORKFLOWS.md`, `10-TESTING-STRATEGY.md`, `shared/EMAIL-AND-PDF-SPEC.md`, `report/DFD-AND-UML-DIAGRAMS.md`.

---

## 1. Purpose and Scope

### 1.1 What This Document Owns
*   The **6 Bounded Contexts** and their **Aggregate Roots** (transaction boundaries).
*   The complete **24-Entity Dictionary** with deletion/retention policies and money/snapshot conventions.
*   The **Unified Conceptual ERD** covering standard commerce, bespoke commissions, security, and storefront experience.
*   Three dedicated **Finite State Machines** (`Order`, `CustomRequest`, `Quote`) with legal transitions and terminal guards.
*   The **Redis Ephemeral Domain Model** (atomic Lua inventory locks, quote payment locks, carts, sessions, queues) and Cart-to-Order conversion flow.
*   The **14 Domain Invariants (`INV-01`–`INV-14`)** enforced across Zod, service transactions, and PostgreSQL constraints/triggers.

### 1.2 What This Document Does NOT Cover
*   Exact Prisma DSL models, index DDL, and migration SQL scripts (See `06-DATABASE-SCHEMA.md`).
*   REST endpoint paths and Zod wire payloads (See `07-API-AND-REALTIME-CONTRACTS.md`).
*   Runtime container hosting and Next.js proxy plumbing (See `03-SYSTEM-ARCHITECTURE.md`).

---

## 2. Bounded Contexts & Aggregate Roots

Craftique partitions its 24 entities into **6 Bounded Contexts**. Cross-context references communicate strictly by UUID (never cascading hard deletes across financial boundaries).

```mermaid
flowchart TB
    subgraph ID["1. Identity & Security"]
        CUS["Customer*<br/>CustomerRefreshToken<br/>CustomerAddress"]
        ADM["Admin*<br/>AdminBackupCode<br/>AuditLog*"]
    end

    subgraph CAT["2. Catalog & Inventory"]
        CTG["Category*"]
        PRD["Product*<br/>Variant<br/>InventoryHistory"]
    end

    subgraph COM["3. Standard Commerce & Finance"]
        PKG["PackagingOption*"]
        ORD["Order*<br/>OrderItem<br/>GuestAccessToken"]
        PAY["Payment*<br/>Refund"]
    end

    subgraph BES["4. Custom Commissions"]
        CREQ["CustomRequest*"]
        QTE["Quote*<br/>QuoteRevision"]
    end

    subgraph EXP["5. Storefront Experience"]
        THM["ThemeSetting*"]
        PRT["PortfolioItem*"]
        POP["PopupCampaign*"]
        CMS["CmsPage*"]
    end

    subgraph SYS["6. System Reliability"]
        WH["WebhookEvent*"]
    end

    CUS -->|"places"| ORD
    CUS -->|"submits"| CREQ
    PRD -->|"referenced by"| ORD
    PKG -->|"selected on"| ORD
    ORD -->|"paid via"| PAY
    CREQ -->|"generates"| QTE
    QTE -->|"paid via"| PAY
    PRT -.->|"pre-fills"| CREQ
    PRT -.->|"links to"| PRD
    ADM -->|"audits / manages"| EXP
    WH -->|"triggers idempotent"| PAY
```

*(Asterisk `*` denotes an Aggregate Root governing transactional invariants for its child entities.)*

### 2.1 Aggregate Root Transaction Rules

| Bounded Context | Aggregate Root(s) | Transactional Boundary Rule |
| :--- | :--- | :--- |
| **1. Identity & Security** | `Customer`, `Admin`, `AuditLog` | DPDP erasure synchronously revokes `CustomerRefreshToken`s and hard-deletes `CustomerAddress`es; `AuditLog` is strictly append-only. |
| **2. Catalog & Inventory** | `Category`, `Product` | Every mutation to `Variant.inventoryCount` writes a paired `InventoryHistory` row inside the same PostgreSQL transaction. |
| **3. Standard Commerce & Finance** | `PackagingOption`, `Order`, `Payment` | `Order` snapshots prices, taxes, packaging, and `shippingAddressJson` atomically; `GuestAccessToken` binds 1-to-1 to an `Order`; `Payment` enforces `Order XOR Quote`. |
| **4. Custom Commissions** | `CustomRequest`, `Quote` | At most 1 non-`EXPIRED` `Quote` may exist per `CustomRequest`; revisions append to `QuoteRevision` without mutating accepted financial terms. |
| **5. Storefront Experience** | `ThemeSetting`, `PortfolioItem`, `PopupCampaign`, `CmsPage` | Pure structured JSON / DOMPurify-sanitized content; Admin writes emit cache revalidation tags (`theme`, `portfolio`, `popups`, `cms`). |
| **6. System Reliability** | `WebhookEvent` | Primary-key insert precedes BullMQ enqueue to guarantee exactly-once domain side effects. |

---

## 3. Complete 24-Entity Dictionary & Deletion Policy

All primary keys use `UUIDv4`. All monetary values are **INR** stored strictly as `Decimal(10, 2)` (never IEEE-754 floats).

### 3.1 Identity & Security (7 Entities)

| # | Entity | Delete Policy | Key Domain Attributes |
| :---: | :--- | :--- | :--- |
| **1** | **Customer** | **Anonymize (DPDP)** | `id`, `email` (unique), `name`, `googleSub` (unique, nullable), `isGuest` (bool), `deletedAt` |
| **2** | **CustomerRefreshToken** | **Revoke / Purge** | `id`, `customerId`, `tokenFamilyId`, `tokenHash` (SHA-256), `expiresAt`, `revokedAt`, `replacedByTokenId` |
| **3** | **CustomerAddress** | **Hard Delete (Sync on DPDP)** | `id`, `customerId`, `label`, `recipientName`, `phone`, `line1`, `line2`, `city`, `state`, `postalCode`, `isDefault` |
| **4** | **Admin** | **No Delete (Singleton)** | `id`, `email` (unique, CLI-only change), `passwordHash` (Argon2id), `totpSecretEncrypted`, `totpEnabled` |
| **5** | **AdminBackupCode** | **Consume (`usedAt`)** | `id`, `adminId`, `codeHash` (Argon2id), `usedAt` |
| **6** | **AuditLog** | **Immutable (Append-Only)** | `id`, `actorId`, `actorType`, `action`, `entityType`, `entityId`, `changesJson`, `ipAddress`, `requestId`, `createdAt` |
| **7** | **GuestAccessToken** | **Expire (`expiresAt`)** | `id`, `orderId` (unique FK → `Order`), `tokenHash` (SHA-256), `expiresAt` |

*(Guest Claiming Model: Guest checkouts and guest custom requests upsert `Customer(email, isGuest=true)`. When the customer later signs in via Magic Link or Google OAuth with that verified email, Fastify atomically sets `isGuest = false` and links `googleSub`, instantly claiming all prior `Order` and `CustomRequest` rows without nullable foreign keys.)*

### 3.2 Catalog & Inventory (4 Entities)

| # | Entity | Delete Policy | Key Domain Attributes |
| :---: | :--- | :--- | :--- |
| **8** | **Category** | **Soft Delete (`deletedAt`)** | `id`, `name`, `slug` (partial unique), `description`, `displayOrder`, `deletedAt` |
| **9** | **Product** | **Soft Delete (`deletedAt`)** | `id`, `categoryId`, `title`, `slug` (partial unique), `description`, `handmadeSpecsJson` (JSONB), `imagesJson` (R2 URLs), `isPublished`, `deletedAt`, `updatedAt` |
| **10** | **Variant** | **Soft Delete (`deletedAt`)** | `id`, `productId`, `sku` (partial unique), `label`, `price` (`Decimal 10,2`), `inventoryCount` (`Int >= 0`), `lowStockThreshold`, `deletedAt`, `updatedAt` |
| **11** | **InventoryHistory** | **Immutable (Append-Only)** | `id`, `variantId`, `delta`, `resultingCount`, `reason` (`ORDER_PAID`, `MANUAL_ADJUST`, `RESTOCK`, `REFUND_RESTORE`), `referenceId`, `actorId`, `createdAt` |

### 3.3 Standard Commerce & Finance (5 Entities)

| # | Entity | Delete Policy | Key Domain Attributes |
| :---: | :--- | :--- | :--- |
| **12** | **PackagingOption** | **Soft Delete (`deletedAt`)** | `id`, `name`, `description`, `price` (`Decimal 10,2`), `isActive`, `deletedAt` |
| **13** | **Order** | **Never Delete (8y Tax)** | `id`, `orderNumber` (unique), `customerId`, `customerEmailSnapshot`, `status`, `preDisputeStatus`, `packagingOptionId`, `packagingPriceSnapshot`, `subtotalAmount`, `taxRateLocked`, `taxAmount`, `totalAmount`, `shippingAddressJson`, `trackingNumber`, `carrierName`, `abandonedEmailSentAt`, `createdAt`, `updatedAt` |
| **14** | **OrderItem** | **Immutable After `PAID`** | `id`, `orderId`, `variantId` (`ON DELETE RESTRICT`), `quantity`, `unitPriceSnapshot`, `productTitleSnapshot`, `variantLabelSnapshot` |
| **15** | **Payment** | **Never Delete (8y Tax)** | `id`, `orderId` (nullable), `quoteId` (nullable), `paymentType` (`STANDARD_ORDER`, `QUOTE_DEPOSIT`, `QUOTE_FINAL_BALANCE`), `gateway` (`STRIPE`, `RAZORPAY`), `gatewayTxId` (unique), `gatewaySessionId`, `amount`, `currency` (`INR`), `status` (`INITIATED`, `SUCCEEDED`, `FAILED`, `DISPUTED`) |
| **16** | **Refund** | **Never Delete (8y Tax)** | `id`, `paymentId`, `gatewayRefundId` (unique), `amount`, `reason` (`OUT_OF_STOCK`, `LOCK_EXPIRED`, `CUSTOMER_CANCELLED`, `ADMIN_MANUAL`, `CHARGEBACK_LOST`), `status` (`PENDING`, `SUCCEEDED`, `FAILED`), `initiatedBy` (`L2_ADMIN`, `L3_SYSTEM`) |

### 3.4 Custom Commissions (3 Entities)

| # | Entity | Delete Policy | Key Domain Attributes |
| :---: | :--- | :--- | :--- |
| **17** | **CustomRequest** | **Never Delete** | `id`, `customerId`, `portfolioItemId` (nullable), `referenceUrl` (allowlisted `https://`, max `2048` chars), `description`, `status`, `adminNote`, `createdAt`, `updatedAt` |
| **18** | **Quote** | **Never Delete (8y Tax)** | `id`, `requestId`, `quoteNumber` (unique), `totalAmount`, `depositPct` (`10`–`100`), `depositAmount`, `balanceAmount`, `taxRateLocked` (`Decimal 5,2`), `status`, `preDisputeStatus`, `acceptedNonRefundableTerms` (bool), `acceptedAt`, `expiresAt`, `trackingNumber`, `carrierName`, `createdAt`, `updatedAt` |
| **19** | **QuoteRevision** | **Immutable (Append-Only)** | `id`, `quoteId`, `revisionNumber`, `previousTotalAmount`, `newTotalAmount`, `reason`, `requestedBy` (`L1_CUSTOMER`, `L2_ADMIN`), `createdAt` |

### 3.5 Storefront Experience & System Reliability (5 Entities)

| # | Entity | Delete Policy | Key Domain Attributes |
| :---: | :--- | :--- | :--- |
| **20** | **ThemeSetting** | **Singleton (`ACTIVE_THEME`)** | `id`, `layoutStyle` (`CLASSIC`, `MINIMAL`, `GRID`), `headerVariant`, `heroVariant`, `tokensJson` (WCAG-checked hex colors, approved fonts, radii, elevation), `updatedAt` |
| **21** | **PortfolioItem** | **Soft Delete (`deletedAt`)** | `id`, `title`, `slug` (partial unique), `description`, `imageUrl` (R2), `linkedProductId` (nullable), `displayOrder`, `isPublished`, `deletedAt`, `updatedAt` |
| **22** | **PopupCampaign** | **Soft Delete (`deletedAt`)** | `id`, `name`, `archetype`, `motionPreset`, `headline`, `bodyHtmlSanitized`, `badgeText`, `imageUrl` (R2, nullable), `primaryCtaLabel`, `primaryCtaPath` (relative only), `secondaryCtaLabel`, `secondaryCtaPath`, `styleTokensJson`, `triggerRulesJson`, `targetRoutesJson`, `audience`, `frequencyCap`, `priority`, `startsAt`, `endsAt`, `isActive`, `deletedAt`, `updatedAt` |
| **23** | **CmsPage** | **Soft Delete (`deletedAt`)** | `id`, `slug` (partial unique: `about`, `care-guide`, `policies`), `title`, `bodyHtmlSanitized` (DOMPurify), `isPublished`, `deletedAt`, `updatedAt` |
| **24** | **WebhookEvent** | **Append-Only (90d+ Ledger)** | `id` (Gateway Event ID PK), `gateway` (`STRIPE`, `RAZORPAY`), `eventType`, `status` (`QUEUED`, `PROCESSED`, `FAILED_DLQ`), `processedAt`, `createdAt` |

---

## 4. Unified Conceptual Entity Relationship Diagram (ERD)

Standard Commerce (`Order`) and Bespoke Commissions (`CustomRequest` / `Quote`) remain completely decoupled, converging only at `Customer` and the polymorphic `Payment` ledger (`Order XOR Quote`).

```mermaid
erDiagram
    CUSTOMER ||--o{ CUSTOMER_REFRESH_TOKEN : holds
    CUSTOMER ||--o{ CUSTOMER_ADDRESS : saves
    CUSTOMER ||--o{ ORDER : places
    CUSTOMER ||--o{ CUSTOM_REQUEST : submits

    ADMIN ||--o{ ADMIN_BACKUP_CODE : holds
    ADMIN ||--o{ AUDIT_LOG : writes

    CATEGORY ||--o{ PRODUCT : classifies
    PRODUCT ||--|{ VARIANT : defines
    VARIANT ||--o{ INVENTORY_HISTORY : records

    PACKAGING_OPTION ||--o{ ORDER : wraps
    ORDER ||--|{ ORDER_ITEM : contains
    ORDER ||--o| GUEST_ACCESS_TOKEN : tracked_by
    ORDER_ITEM }o--|| VARIANT : snapshots
    ORDER ||--o{ PAYMENT : settles

    PORTFOLIO_ITEM }o--o| PRODUCT : showcases
    PORTFOLIO_ITEM ||--o{ CUSTOM_REQUEST : inspires
    CUSTOM_REQUEST ||--o{ QUOTE : receives
    QUOTE ||--o{ QUOTE_REVISION : negotiates
    QUOTE ||--o{ PAYMENT : settles

    PAYMENT ||--o{ REFUND : reverses

    CUSTOMER {
        uuid id PK
        string email UK
        string googleSub UK
        boolean isGuest
        timestamp deletedAt
    }

    VARIANT {
        uuid id PK
        uuid productId FK
        decimal price
        int inventoryCount
        timestamp deletedAt
    }

    ORDER {
        uuid id PK
        uuid customerId FK
        string status
        string preDisputeStatus
        decimal totalAmount
        jsonb shippingAddressJson
        timestamp abandonedEmailSentAt
    }

    PAYMENT {
        uuid id PK
        uuid orderId FK
        uuid quoteId FK
        string paymentType
        string gatewayTxId UK
        decimal amount
    }

    CUSTOM_REQUEST {
        uuid id PK
        uuid customerId FK
        string referenceUrl
        string status
    }

    QUOTE {
        uuid id PK
        uuid requestId FK
        decimal totalAmount
        decimal taxRateLocked
        int depositPct
        string status
        timestamp expiresAt
    }

    POPUP_CAMPAIGN {
        uuid id PK
        string archetype
        string motionPreset
        string primaryCtaPath
        int priority
        timestamp startsAt
        timestamp endsAt
        boolean isActive
    }

    THEME_SETTING {
        string id PK
        string layoutStyle
        jsonb tokensJson
    }

    WEBHOOK_EVENT {
        string id PK
        string gateway
        string status
    }
```

---

## 5. Domain State Machines (3 Dedicated FSMs)

The backend service layer strictly validates every transition before persisting. Illegal transitions fail immediately with `409 CONFLICT`.

### 5.1 Standard `Order` State Machine

`CANCELLED` is reserved strictly for unpaid orders; every state where customer funds are returned uses `REFUNDED` or `REFUNDED_OUT_OF_STOCK` (with `Refund.reason` distinguishing customer pre-shipment cancellation, manual Admin refund, race-condition stockout, or lost chargeback).

```mermaid
stateDiagram-v2
    [*] --> PENDING: Redis Lua Lock + Order Created
    PENDING --> CANCELLED: 30m Sweep / Session Expired (Unpaid)
    PENDING --> PAID: L3 Webhook Succeeded & Stock Decremented
    PENDING --> REFUNDED_OUT_OF_STOCK: Late Webhook & Stock = 0 (Auto-Refund)

    PAID --> SHIPPED: Admin Adds Manual Tracking
    PAID --> REFUNDED: Pre-Ship L1 Cancel or Manual Admin Refund
    PAID --> DISPUTED: L3 Webhook charge.dispute.created

    SHIPPED --> DELIVERED: Courier Delivery Confirmed
    SHIPPED --> DISPUTED: L3 Webhook charge.dispute.created

    DISPUTED --> REFUNDED: Chargeback Lost
    DISPUTED --> PAID: Dispute Won (preDisputeStatus = PAID)
    DISPUTED --> SHIPPED: Dispute Won (preDisputeStatus = SHIPPED)

    CANCELLED --> [*]
    REFUNDED_OUT_OF_STOCK --> [*]
    REFUNDED --> [*]
    DELIVERED --> [*]
```

*(Abandoned Checkout Cron Rule: Orders entering `CANCELLED` become eligible once after 24 hours for a single reminder email if `abandonedEmailSentAt IS NULL`, which is stamped immediately upon send.)*

### 5.2 `CustomRequest` State Machine

Tracks the customer's bespoke brief independently from individual quote offers.

```mermaid
stateDiagram-v2
    [*] --> REQUESTED: L0/L1 Submits Allowlisted URL + Turnstile
    REQUESTED --> UNDER_REVIEW: Admin Opens in Custom Inbox
    UNDER_REVIEW --> NEEDS_INFO: Admin Flags Broken Link / Missing Specs
    NEEDS_INFO --> UNDER_REVIEW: L1 Updates Reference URL / Brief
    UNDER_REVIEW --> REJECTED: Admin Declines Commission
    UNDER_REVIEW --> QUOTED: Admin Issues Quote (Active Quote Created)
    QUOTED --> UNDER_REVIEW: Linked Quote Expired (Admin May Re-Quote)
    QUOTED --> CLOSED: Linked Quote Completed or Closed

    REJECTED --> [*]
    CLOSED --> [*]
```

### 5.3 `Quote` State Machine

Tracks pricing negotiation, locked taxes, 48-hour expiry clocks (`expiresAt`), deposit payment, crafting, and final balance settlement.

```mermaid
stateDiagram-v2
    [*] --> QUOTED: Admin Sets Total + Deposit % + taxRateLocked (expiresAt = +48h)
    QUOTED --> REVISION_REQUESTED: L1 Requests Revision
    REVISION_REQUESTED --> QUOTED: Admin Creates QuoteRevision (expiresAt = +48h)
    QUOTED --> EXPIRED: L3 Cron (48h Elapsed)
    QUOTED --> ACCEPTED: L1 Checks Non-Refundable Terms & Accepts (expiresAt = +48h)

    ACCEPTED --> EXPIRED: L3 Cron (48h No Deposit Paid)
    ACCEPTED --> DEPOSIT_PAID: L3 Webhook Deposit Succeeded

    DEPOSIT_PAID --> IN_PRODUCTION: Admin Starts Crafting
    DEPOSIT_PAID --> DISPUTED: Chargeback on Deposit

    IN_PRODUCTION --> FINAL_PAYMENT_PENDING: Work Done · Admin Sends Final Invoice
    FINAL_PAYMENT_PENDING --> COMPLETED: L3 Webhook Final Balance Succeeded & Shipped
    FINAL_PAYMENT_PENDING --> DISPUTED: Chargeback on Deposit / Balance

    COMPLETED --> DISPUTED: Post-Completion Chargeback
    DISPUTED --> DEPOSIT_PAID: Dispute Won (Restores preDisputeStatus)
    DISPUTED --> COMPLETED: Dispute Won (Restores preDisputeStatus)
    DISPUTED --> EXPIRED: Chargeback Lost (Commission Halted)

    EXPIRED --> [*]
    COMPLETED --> [*]
```

---

## 6. Redis Ephemeral Domain Model & Checkout Conversion

High-churn ephemeral state lives in Railway internal Redis (`maxmemory-policy noeviction`), keeping PostgreSQL focused on durable relational ledgers.

### 6.1 Ephemeral Domain Objects

| Domain Concept | Redis Key Pattern | Structure | TTL | Lifecycle Rule |
| :--- | :--- | :--- | :---: | :--- |
| **Variant Reservation** | `lock:variant:{variantId}` | Hash `{ownerId: qty}` + expiry ZSET | `600s` | Atomic `lock-acquire.lua` (supports `inventoryCount = 1` and small batches `> 1`) + owner-verified `lock-release.lua`. |
| **Quote Payment Lock** | `lock:quote:{quoteId}:{DEPOSIT\|FINAL_BALANCE}` | String (`customerId`) | `600s` | `SET NX EX 600`; blocks double-tab deposit/balance checkouts. |
| **Shopping Cart** | `cart:{sessionOrCustomerId}` | Hash `{variantId: qty}` | `7 days` | Unlocked until `POST /v1/checkout/initiate`; cleared on `PAID`. |
| **Admin Sliding Session** | `admin:sess:{jti}` | String (`ipHash`) | `900s` (sliding) | Refreshed on every Admin request (within 4h JWT cap); `DEL` on logout. |
| **Customer Revocation** | `blocklist:jti:{jti}` | String (`1`) | `<= 900s` | Populated on L1 logout or DPDP deletion. |
| **Single-Use Auth Codes** | `magic:{sha256}` / `impersonate:code:{id}` | String (JSON) | `900s` / `30s` | Consumed atomically via `GETDEL`. |
| **Idempotency & Abuse** | `idem:{route}:{key}` / `lockout:admin:{ip}:{id}` / `rl:*` | String / ZSET | `24h` / `30m` / `60s` | Guarantees safe payment/refund retries and rate-limit enforcement. |

### 6.2 Ephemeral Cart-to-Durable Order Conversion

```mermaid
flowchart LR
    CART["Redis Cart<br/>cart:ownerId (7d TTL · Unlocked)"] -->|"POST /v1/checkout/initiate<br/>(Sorted variantIds)"| LUA["Redis Lua Acquire<br/>lock:variant:id (600s)"]
    LUA -->|"Conflict"| R409["Compensating Lua Rollback<br/>Return 409 ITEM_LOCKED"]
    LUA -->|"Reserved"| PG["PostgreSQL Transaction<br/>Create PENDING Order +<br/>OrderItem Snapshots (INR)"]
    PG --> GW["PaymentProvider.createCheckout<br/>Embed {kind, orderId} Metadata"]
    GW -->|"Gateway Error"| ROLL["Compensating Lua Release +<br/>Mark Order CANCELLED"]
    GW -->|"OK"| URL["Return {orderId, paymentUrl}"]
```

---

## 7. Domain Invariants (`INV-01` – `INV-14`)

These 14 rules cannot be violated by any service, cron job, or Admin UI screen.

| ID | Invariant | Enforcement Layer | Traces To |
| :--- | :--- | :--- | :--- |
| **INV-01** | **Quote Tax & Financial Lock:** `Quote.taxRateLocked` is immutable from `QUOTED` onward; all financial fields (`totalAmount`, `depositPct`, `depositAmount`, `balanceAmount`, `taxRateLocked`) are permanently immutable once `status` reaches `ACCEPTED` (while permitting status/tracking transitions). | Service Layer + PG Trigger (`trg_prevent_quote_mutation`) | `FR-AD-007`, `BR-03` |
| **INV-02** | **Historical Soft-Delete & Slug Reuse:** `Product`, `Variant`, `Category`, `PortfolioItem`, `PopupCampaign`, and `CmsPage` use `deletedAt`; `OrderItem.variantId` enforces `ON DELETE RESTRICT`; slugs use partial unique indexes (`WHERE "deletedAt" IS NULL`) allowing safe reuse. | PostgreSQL FK + Partial Unique Index | `ADR-009`, `FR-AD-002` |
| **INV-03** | **No Customer Binary Storage:** `CustomRequest` contains zero `BYTEA`/`BLOB` columns; `referenceUrl` is `VARCHAR(2048)` storing only allowlisted `https://` URLs. | PostgreSQL Schema + Fastify `10 KB` Cap | `ADR-003`, `FR-SF-009` |
| **INV-04** | **Lock-Before-Order & Compensating Rollback:** Every standard `PENDING` Order acquires Redis Lua reservations across sorted `variantId`s *before* persisting; if gateway session creation fails, reservations roll back immediately. | Checkout Service + Lua Scripts | `ADR-004`, `03` §6.2 |
| **INV-05** | **ReDoS-Free URL Allowlist:** `CustomRequest.referenceUrl` is parsed strictly via Node.js `new URL()` (never complex regex), permitting only `https:` on `drive.google.com`, `dropbox.com`, and `imgur.com` and blocking internal IPs. | `@craftique/shared` Zod Validator | `ADR-003`, `09` §4.1–§4.2 |
| **INV-06** | **Paid Order Ledger Immutability:** `OrderItem` rows and `Order` price/address snapshots (`shippingAddressJson`, `subtotalAmount`, `taxAmount`, `totalAmount`) are immutable once `Order.status` leaves `PENDING`. | Service Layer + PG Trigger | `06` §7, `12` Compliance |
| **INV-07** | **Zero Raw CSS/HTML & Popup Safety:** `ThemeSetting.tokensJson` and `PopupCampaign.styleTokensJson` accept only WCAG 2.1 AA–checked hex codes and approved enums; `PopupCampaign.primaryCtaPath` / `secondaryCtaPath` allow relative Storefront paths only; `bodyHtmlSanitized` passes through server-side DOMPurify. | `@craftique/shared` Zod `.strict()` + DOMPurify | `ADR-002`, `FR-AD-008`, `FR-AD-018`, `BR-10` |
| **INV-08** | **Zero Negative Stock Failsafe:** `Variant.inventoryCount` enforces PostgreSQL `CHECK ("inventoryCount" >= 0)` and decrements via atomic conditional `UPDATE ... WHERE "inventoryCount" >= $qty`; `0` rows affected triggers automatic gateway refund (`REFUNDED_OUT_OF_STOCK`). | PostgreSQL `CHECK` + Worker Transaction | `ADR-004`, `FR-XC-009` |
| **INV-09** | **Immutable Append-Only Ledgers:** `AuditLog`, `InventoryHistory`, `QuoteRevision`, and `WebhookEvent` never allow `UPDATE` or `DELETE` of historical entries (enforced via PostgreSQL triggers on `AuditLog`). | PostgreSQL Trigger + Repository Rules | `ADR-001`, `06` §7 |
| **INV-10** | **Polymorphic Payment XOR Integrity:** Every `Payment` row must reference either `orderId` OR `quoteId`, never both and never neither: `("orderId" IS NOT NULL) <> ("quoteId" IS NOT NULL)`. | PostgreSQL `CHECK` Constraint | `ADR-006`, `ADR-007` |
| **INV-11** | **Single Active Quote Per Request:** At most one `Quote` with `status != 'EXPIRED'` may exist for any `CustomRequest`, preventing parallel conflicting offers. | PostgreSQL Partial Unique Index | `ADR-006`, `05` §5.3 |
| **INV-12** | **Verified R2 Binary Media:** Every `Product`, `PortfolioItem`, and `PopupCampaign` R2 URL must pass Fastify's `4 KB` ranged binary magic-byte check (`JPEG`/`PNG`/`WebP`/`AVIF`) before database persistence. | `R2Service` + Admin Controllers | `ADR-010`, `03` §8.1 |
| **INV-13** | **Server-Computed INR Decimal Money:** All monetary attributes use `Decimal(10, 2)` in `INR`, calculated exclusively server-side from PostgreSQL records; client-supplied totals are rejected by Zod `.strict()`. | Prisma Schema + Zod `.strict()` | `BR-08`, `CON-T-05` |
| **INV-14** | **Complete DPDP Erasure Without Ledger Corruption:** Customer deletion immediately revokes `CustomerRefreshToken`s, blocklists active `jti`, and hard-deletes all `CustomerAddress` rows; nightly cron overwrites `email`, `name`, and `googleSub = NULL` while preserving `Order`/`Quote` snapshots. | Auth Service + Nightly L3 Cron | `ADR-009`, `04` §8.2 |

---

## 8. Traceability Matrix

| Domain Element | Traces To (`00`, `02`, `03`, `04`) |
| :--- | :--- |
| 6 Bounded Contexts & 24 Entities (§2–§3) | `ADR-001`–`ADR-012`, `02` §5, `06-DATABASE-SCHEMA.md` |
| Unified `Customer(isGuest=true)` Claiming & `googleSub` (§3.1) | `FR-SF-016`, `04` §6.1, `ADR-012` |
| `GuestAccessToken` 1-to-1 on `Order` (§3.1, §4) | `FR-SF-012`, `04` §5 (IDOR) |
| `Order` FSM (`DISPUTED`, `REFUNDED_OUT_OF_STOCK`, `preDisputeStatus`) (§5.1) | `FR-XC-008`, `FR-XC-009`, `03` §7.1 |
| Split `CustomRequest` & `Quote` FSMs (`NEEDS_INFO`, `expiresAt`) (§5.2–§5.3) | `FR-SF-011`, `FR-SF-018`, `FR-AD-005`–`007`, `FR-XC-001` |
| `PopupCampaign`, `ThemeSetting` & `CmsPage` (§3.5, `INV-07`) | `ADR-002`, `FR-SF-014`, `FR-AD-008`, `FR-AD-018`, `FR-XC-005` |
| Redis Lua Locks & Cart-to-Order Flow (§6) | `ADR-004`, `03` §6.1–§6.2, `FR-SF-003`, `FR-SF-015`, `FR-SF-020` |
| 14 Domain Invariants (`INV-01`–`INV-14`) (§7) | `BR-01`–`BR-10`, `04` §9, `09-SECURITY-AND-PLATFORM-RULES.md` |

---

**End of Document `05-DOMAIN-MODEL.md` v1.1.**
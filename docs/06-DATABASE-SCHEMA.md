# `docs/06-DATABASE-SCHEMA.md`

**Document:** `docs/06-DATABASE-SCHEMA.md`
**Project:** Craftique — Single-Vendor E-Commerce (Handcrafted + Custom)
**Version:** 1.2 (Complete 24-Model Schema · 13 Enums · Partial Indexes · 7 Hardened SQL Triggers)
**Status:** Locked — Foundational Data Layer Specification
**Owner:** Shaghaf
**Purpose:** Single source of truth for Craftique's physical PostgreSQL 16 database schema, Prisma ORM models, indexing strategy, `CHECK` constraints, partial unique indexes, raw SQL immutability/sequence triggers, and migration discipline. Lives strictly inside `apps/api/prisma/` (`ADR-011`). If backend code contradicts this schema, the code is wrong.

> **Derives from:** `00-DECISION-LOG.md` v2.0 (`ADR-001`–`ADR-012`), `02-REQUIREMENTS.md` v1.2, `03-SYSTEM-ARCHITECTURE.md` v1.0, `04-ACTORS-ROLES-PERMISSIONS.md` v1.3, `05-DOMAIN-MODEL.md` v1.1.
>
> **Referenced by:** `07-API-AND-REALTIME-CONTRACTS.md`, `08-WORKFLOWS.md`, `09-SECURITY-AND-PLATFORM-RULES.md`, `10-TESTING-STRATEGY.md`, `shared/EMAIL-AND-PDF-SPEC.md`, `ops/DEPLOYMENT-AND-DEMO.md`.

---

## 1. Purpose and Scope

### 1.1 What This Document Owns
*   Physical PostgreSQL 16 conventions (UUIDv4, `Decimal(10,2)` INR money, `Timestamptz(3)`, canonical R2 object keys, pool budget).
*   All **6 Bounded-Context ERDs** covering all **24 models**.
*   Database concurrency, partial-unique slug reuse, oversell failsafe, and DPDP erasure flowcharts.
*   The complete, copy-pasteable **`apps/api/prisma/schema.prisma`** (all **24 models** and **13 enums**).
*   The **Sub-50ms Indexing Strategy** (cursor pagination, GIN material/JSONB indexes, partial unique indexes).
*   The versioned **`migration.sql`** containing sequences, `CHECK` constraints, partial unique indexes, and **7 hardened PostgreSQL triggers**.
*   Idempotent baseline seed specification and `prisma migrate deploy` discipline.

### 1.2 What This Document Does NOT Cover
*   Redis ephemeral keys and Lua reservation scripts (See `03-SYSTEM-ARCHITECTURE.md` §6 and `05-DOMAIN-MODEL.md` §6).
*   REST API payload DTOs and Zod `.strict()` schemas (See `07-API-AND-REALTIME-CONTRACTS.md`).

---

## 2. Physical Conventions & Connection Pool Budget

| Convention | Locked Rule | Why |
| :--- | :--- | :--- |
| **Primary Keys** | `String @id @default(uuid()) @db.Uuid` (except `ThemeSetting` singleton `ACTIVE_THEME` and `WebhookEvent` gateway string ID) | Non-sequential UUIDs prevent resource enumeration; native Postgres `UUID` saves index space. |
| **Monetary Fields** | `Decimal @db.Decimal(10, 2)` (INR only); Tax rates `Decimal @db.Decimal(5, 2)` | Exact base-10 arithmetic; IEEE-754 `Float` is permanently banned. |
| **Timestamps** | `DateTime @db.Timestamptz(3)` + `CURRENT_TIMESTAMP(3)` in raw SQL | Millisecond precision matches JS `Date`, preventing false `409 STALE_DATA` mismatches on Admin `If-Match` headers. |
| **Optimistic Concurrency** | `updatedAt DateTime @updatedAt @db.Timestamptz(3)` on all 11 Admin-editable tables | Uniform `If-Match` two-tab conflict protection across every editable resource. |
| **R2 Media Storage** | Store canonical R2 **object keys** (`imageKeys String[]` / `imageKey String`), never hardcoded CDN URLs | Simplifies weekly `cleanup-r2` orphan diffing and decouples DB rows from CDN hostname changes. |
| **Token Hashes** | `@db.VarChar(64) @unique` (SHA-256 hex) for `GuestAccessToken` & `CustomerRefreshToken` | Fixed-width indexed hashes; raw tokens never touch PostgreSQL. |
| **Soft Deletes** | `deletedAt DateTime? @db.Timestamptz(3)` + `ON DELETE RESTRICT` on historical financial FKs | Preserves 8-year tax ledgers while allowing partial-unique slug reuse. |
| **Pool Budget** | `connection_limit=10` split **API = 7** / **BullMQ Worker = 3** (`pool_timeout=5`) | Prevents webhook/cron bursts from starving live Storefront reads (`03` §10.1). |

---

## 3. Six Bounded-Context ERDs (24 Models)

### 3.1 Identity & Security (7 Models)
```mermaid
erDiagram
    CUSTOMER ||--o{ CUSTOMER_REFRESH_TOKEN : rotates
    CUSTOMER ||--o{ CUSTOMER_ADDRESS : saves
    ADMIN ||--o{ ADMIN_BACKUP_CODE : holds
    ADMIN |o--o{ AUDIT_LOG : authors

    CUSTOMER {
        uuid id PK
        string email UK
        string googleSub UK
        boolean isGuest
        timestamptz deletedAt
    }
    CUSTOMER_REFRESH_TOKEN {
        uuid id PK
        uuid customerId FK
        uuid tokenFamilyId
        varchar64 tokenHash UK
        timestamptz expiresAt
        timestamptz revokedAt
    }
    CUSTOMER_ADDRESS {
        uuid id PK
        uuid customerId FK
        string recipientName
        boolean isDefault
    }
    ADMIN {
        uuid id PK
        string email UK
        string passwordHash
        boolean totpEnabled
    }
    ADMIN_BACKUP_CODE {
        uuid id PK
        uuid adminId FK
        string codeHash
        timestamptz usedAt
    }
    AUDIT_LOG {
        uuid id PK
        uuid adminId FK
        string actorType
        string action
        jsonb changesJson
    }
```
*(Note: `GuestAccessToken` is shown in §3.3 because it binds 1-to-1 to `Order`.)*

### 3.2 Catalog & Inventory (4 Models)
```mermaid
erDiagram
    CATEGORY ||--o{ PRODUCT : classifies
    PRODUCT ||--|{ VARIANT : defines
    VARIANT ||--o{ INVENTORY_HISTORY : audits

    CATEGORY {
        uuid id PK
        string slug
        timestamptz deletedAt
    }
    PRODUCT {
        uuid id PK
        uuid categoryId FK
        string slug
        string_arr materialTags
        jsonb handmadeSpecsJson
        string_arr imageKeys
        timestamptz deletedAt
    }
    VARIANT {
        uuid id PK
        uuid productId FK
        string sku
        decimal price
        int inventoryCount
        timestamptz deletedAt
    }
    INVENTORY_HISTORY {
        uuid id PK
        uuid variantId FK
        int delta
        int resultingCount
        string reason
    }
```

### 3.3 Standard Commerce & Finance (5 Models + `GuestAccessToken`)
```mermaid
erDiagram
    CUSTOMER ||--o{ ORDER : places
    PACKAGING_OPTION |o--o{ ORDER : wraps
    ORDER ||--|{ ORDER_ITEM : contains
    ORDER ||--o| GUEST_ACCESS_TOKEN : tracked_by
    ORDER_ITEM }o--|| VARIANT : snapshots
    ORDER ||--o{ PAYMENT : settles
    PAYMENT ||--o{ REFUND : reverses

    ORDER {
        uuid id PK
        string orderNumber UK
        uuid customerId FK
        string status
        string preDisputeStatus
        decimal totalAmount
        jsonb shippingAddressJson
        timestamptz abandonedEmailSentAt
    }
    ORDER_ITEM {
        uuid id PK
        uuid orderId FK
        uuid variantId FK
        int quantity
        decimal unitPriceSnapshot
    }
    GUEST_ACCESS_TOKEN {
        uuid id PK
        uuid orderId UK
        varchar64 tokenHash UK
        timestamptz expiresAt
    }
    PAYMENT {
        uuid id PK
        uuid orderId FK
        uuid quoteId FK
        string gatewaySessionId UK
        string gatewayTxId UK
        decimal amount
        string status
    }
    REFUND {
        uuid id PK
        uuid paymentId FK
        string gatewayRefundId UK
        decimal amount
        string reason
    }
```

### 3.4 Custom Commissions (3 Models)
```mermaid
erDiagram
    CUSTOMER ||--o{ CUSTOM_REQUEST : submits
    PORTFOLIO_ITEM |o--o{ CUSTOM_REQUEST : inspires
    CUSTOM_REQUEST ||--o{ QUOTE : receives
    QUOTE ||--o{ QUOTE_REVISION : logs
    QUOTE ||--o{ PAYMENT : settles

    CUSTOM_REQUEST {
        uuid id PK
        uuid customerId FK
        varchar2048 referenceUrl
        string status
    }
    QUOTE {
        uuid id PK
        uuid requestId FK
        string quoteNumber UK
        decimal subtotalAmount
        decimal taxRateLocked
        decimal taxAmount
        decimal totalAmount
        int depositPct
        decimal depositAmount
        decimal balanceAmount
        string status
        timestamptz expiresAt
    }
    QUOTE_REVISION {
        uuid id PK
        uuid quoteId FK
        int revisionNumber
        decimal newTotalAmount
    }
```

### 3.5 Storefront Experience & System Reliability (5 Models)
```mermaid
erDiagram
    THEME_SETTING {
        string id PK
        string layoutStyle
        jsonb tokensJson
        timestamptz updatedAt
    }
    PORTFOLIO_ITEM {
        uuid id PK
        string slug
        string imageKey
        uuid linkedProductId FK
        timestamptz deletedAt
    }
    POPUP_CAMPAIGN {
        uuid id PK
        string archetype
        string motionPreset
        string imageKey
        string primaryCtaPath
        int priority
        timestamptz startsAt
        timestamptz endsAt
        boolean isActive
        timestamptz deletedAt
    }
    CMS_PAGE {
        uuid id PK
        string slug
        text bodyHtmlSanitized
        timestamptz deletedAt
    }
    WEBHOOK_EVENT {
        string id PK
        string gateway
        string eventType
        string status
        int attempts
    }
```

---

## 4. Database Concurrency & Edge-Case Flowcharts

### 4.1 Webhook PK Idempotency Flow
```mermaid
sequenceDiagram
    autonumber
    participant GW as Stripe / Razorpay
    participant API as Fastify /v1/webhooks/:gw
    participant PG as PostgreSQL (WebhookEvent)
    participant Q as BullMQ

    GW->>API: POST Signed Webhook {id: evt_123}
    API->>PG: INSERT INTO "WebhookEvent" (id, gateway, eventType) VALUES (...) ON CONFLICT DO NOTHING
    alt Row Inserted (New Event)
        API->>Q: Enqueue Normalized Event
        API-->>GW: 200 OK (Ack < 100ms)
    else 0 Rows Inserted (Duplicate Retry)
        API-->>GW: 200 OK (Idempotent No-Op)
    end
```

### 4.2 Partial Unique Index Slug Reuse (Solving PostgreSQL `NULL != NULL`)
```mermaid
flowchart TD
    A["Create Product 'brass-vase'<br/>slug='brass-vase', deletedAt=NULL"] --> B["Partial Unique Index:<br/>UNIQUE(slug) WHERE deletedAt IS NULL"]
    B --> C["Admin Soft-Deletes Product<br/>SET deletedAt = CURRENT_TIMESTAMP(3)"]
    C --> D["Row Leaves Partial Index<br/>(Historical OrderItems Stay Intact)"]
    D --> E["Admin Creates New 'brass-vase'<br/>slug='brass-vase', deletedAt=NULL"]
    E --> F["Succeeds Cleanly · Duplicate Active<br/>Slugs Remain Impossible"]
```

### 4.3 PostgreSQL `CHECK ("inventoryCount" >= 0)` Atomic Oversell Failsafe
```mermaid
flowchart TD
    W["Worker Receives payment_intent.succeeded<br/>(Even if Redis Restarted or Lock Expired)"] --> TX["BEGIN Transaction"]
    TX --> UPD["UPDATE Variant SET inventoryCount = inventoryCount - qty<br/>WHERE id = $variantId AND inventoryCount >= $qty"]
    UPD --> CHK{"Rows Updated == 1?"}
    CHK -->|"Yes"| PAID["INSERT InventoryHistory (ORDER_PAID)<br/>UPDATE Order SET status = 'PAID'<br/>COMMIT"]
    CHK -->|"No (Stock Hit 0)"| ROLL["ROLLBACK Transaction"]
    ROLL --> REF["PaymentProvider.createRefund(fullAmount)<br/>INSERT Refund (OUT_OF_STOCK)<br/>UPDATE Order SET status = 'REFUNDED_OUT_OF_STOCK'"]
```

### 4.4 DPDP Synchronous Address Wipe & Nightly Scrub
```mermaid
flowchart TD
    DEL["DELETE /v1/auth/me (or Admin Force)"] --> SYNC["Synchronous TX:<br/>1. Customer.deletedAt = NOW(3)<br/>2. Revoke CustomerRefreshToken rows<br/>3. HARD DELETE CustomerAddress rows"]
    SYNC --> CRON["Nightly L3A Cron (02:00 IST)"]
    CRON --> SCRUB1["Customer:<br/>email = 'deleted_{id}@craftique.com'<br/>name = 'Deleted User' · googleSub = NULL"]
    CRON --> SCRUB2["Unpaid CANCELLED Orders Only:<br/>customerEmailSnapshot = 'deleted@craftique.com'<br/>shippingAddressJson = '{}'::jsonb"]
    CRON --> KEEP["PAID / SHIPPED / REFUNDED Orders:<br/>Protected by Trigger for 8-Year Tax Audit"]
```

---

## 5. Complete Prisma Schema (`apps/api/prisma/schema.prisma`)

All **24 models** and **13 enums** below are authoritative.

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

// ============================================================================
// ENUMS (13)
// ============================================================================

enum ActorType {
  L2_ADMIN
  L3_SYSTEM
  CLI_OPERATOR
}

enum InventoryChangeReason {
  ORDER_PAID
  MANUAL_ADJUST
  RESTOCK
  REFUND_RESTORE
}

enum OrderStatus {
  PENDING
  PAID
  SHIPPED
  DELIVERED
  CANCELLED
  REFUNDED
  REFUNDED_OUT_OF_STOCK
  DISPUTED
}

enum PaymentType {
  STANDARD_ORDER
  QUOTE_DEPOSIT
  QUOTE_FINAL_BALANCE
}

enum PaymentGateway {
  STRIPE
  RAZORPAY
}

enum PaymentStatus {
  INITIATED
  SUCCEEDED
  FAILED
  DISPUTED
}

enum RefundReason {
  OUT_OF_STOCK
  LOCK_EXPIRED
  CUSTOMER_CANCELLED
  ADMIN_MANUAL
  CHARGEBACK_LOST
}

enum RefundStatus {
  PENDING
  SUCCEEDED
  FAILED
}

enum CustomRequestStatus {
  REQUESTED
  UNDER_REVIEW
  NEEDS_INFO
  QUOTED
  REJECTED
  CLOSED
}

enum QuoteStatus {
  QUOTED
  REVISION_REQUESTED
  ACCEPTED
  DEPOSIT_PAID
  IN_PRODUCTION
  FINAL_PAYMENT_PENDING
  COMPLETED
  EXPIRED
  DISPUTED
}

enum LayoutStyle {
  CLASSIC
  MINIMAL
  GRID
}

enum PopupArchetype {
  SPLIT_EDITORIAL_MODAL
  FULL_BLEED_SPOTLIGHT
  FLOATING_CORNER_CARD
  COUNTDOWN_DROP_REVEAL
  ANNOUNCEMENT_RIBBON
  CUSTOM_COMMISSION_PROMPT
}

enum MotionPreset {
  FADE_SCALE
  SLIDE_UP
  CURTAIN_REVEAL
  BLUR_GLASS
  SPRING_CARD
}

enum PopupAudience {
  ALL
  GUEST_ONLY
  REGISTERED_ONLY
}

enum PopupFrequencyCap {
  ONCE_PER_SESSION
  ONCE_EVERY_N_DAYS
  ONCE_EVER
}

enum WebhookEventStatus {
  QUEUED
  PROCESSED
  FAILED_DLQ
}

// ============================================================================
// 1. IDENTITY & SECURITY (6 Models + GuestAccessToken in §3)
// ============================================================================

model Customer {
  id            String    @id @default(uuid()) @db.Uuid
  email         String    @unique @db.VarChar(320)
  name          String?   @db.VarChar(120)
  googleSub     String?   @unique @db.VarChar(255)
  isGuest       Boolean   @default(true)
  deletedAt     DateTime? @db.Timestamptz(3)
  createdAt     DateTime  @default(now()) @db.Timestamptz(3)
  updatedAt     DateTime  @updatedAt @db.Timestamptz(3)

  refreshTokens  CustomerRefreshToken[]
  addresses      CustomerAddress[]
  orders         Order[]
  customRequests CustomRequest[]

  @@index([deletedAt])
  @@index([createdAt, id])
}

model CustomerRefreshToken {
  id                String    @id @default(uuid()) @db.Uuid
  customerId        String    @db.Uuid
  tokenFamilyId     String    @db.Uuid
  tokenHash         String    @unique @db.VarChar(64)
  expiresAt         DateTime  @db.Timestamptz(3)
  revokedAt         DateTime? @db.Timestamptz(3)
  replacedByTokenId String?   @db.Uuid
  createdAt         DateTime  @default(now()) @db.Timestamptz(3)

  customer Customer @relation(fields: [customerId], references: [id], onDelete: Cascade)

  @@index([customerId])
  @@index([tokenFamilyId])
  @@index([expiresAt])
}

model CustomerAddress {
  id            String   @id @default(uuid()) @db.Uuid
  customerId    String   @db.Uuid
  label         String   @db.VarChar(40)
  recipientName String   @db.VarChar(120)
  phone         String   @db.VarChar(20)
  line1         String   @db.VarChar(200)
  line2         String?  @db.VarChar(200)
  city          String   @db.VarChar(80)
  state         String   @db.VarChar(80)
  postalCode    String   @db.VarChar(20)
  country       String   @default("IN") @db.VarChar(2)
  isDefault     Boolean  @default(false)
  createdAt     DateTime @default(now()) @db.Timestamptz(3)
  updatedAt     DateTime @updatedAt @db.Timestamptz(3)

  customer Customer @relation(fields: [customerId], references: [id], onDelete: Cascade)

  @@index([customerId])
}

model Admin {
  id                  String   @id @default(uuid()) @db.Uuid
  email               String   @unique @db.VarChar(320)
  passwordHash        String   @db.VarChar(255)
  totpSecretEncrypted String?  @db.VarChar(512)
  totpEnabled         Boolean  @default(false)
  createdAt           DateTime @default(now()) @db.Timestamptz(3)
  updatedAt           DateTime @updatedAt @db.Timestamptz(3)

  backupCodes AdminBackupCode[]
  auditLogs   AuditLog[]
}

model AdminBackupCode {
  id        String    @id @default(uuid()) @db.Uuid
  adminId   String    @db.Uuid
  codeHash  String    @db.VarChar(255)
  usedAt    DateTime? @db.Timestamptz(3)
  createdAt DateTime  @default(now()) @db.Timestamptz(3)

  admin Admin @relation(fields: [adminId], references: [id], onDelete: Cascade)

  @@index([adminId, usedAt])
}

model AuditLog {
  id          String    @id @default(uuid()) @db.Uuid
  adminId     String?   @db.Uuid
  actorType   ActorType
  actorLabel  String    @db.VarChar(120)
  action      String    @db.VarChar(80)
  entityType  String    @db.VarChar(60)
  entityId    String    @db.VarChar(64)
  changesJson Json      @db.JsonB
  ipAddress   String?   @db.VarChar(45)
  requestId   String?   @db.VarChar(64)
  createdAt   DateTime  @default(now()) @db.Timestamptz(3)

  admin Admin? @relation(fields: [adminId], references: [id], onDelete: Restrict)

  @@index([createdAt, id])
  @@index([action, createdAt])
  @@index([entityType, entityId])
}

// ============================================================================
// 2. CATALOG & INVENTORY (4 Models)
// ============================================================================

model Category {
  id           String    @id @default(uuid()) @db.Uuid
  name         String    @db.VarChar(80)
  slug         String    @db.VarChar(100)
  description  String?   @db.VarChar(500)
  displayOrder Int       @default(0)
  deletedAt    DateTime? @db.Timestamptz(3)
  createdAt    DateTime  @default(now()) @db.Timestamptz(3)
  updatedAt    DateTime  @updatedAt @db.Timestamptz(3)

  products Product[]

  @@index([deletedAt, displayOrder])
}

model Product {
  id                String    @id @default(uuid()) @db.Uuid
  categoryId        String    @db.Uuid
  title             String    @db.VarChar(160)
  slug              String    @db.VarChar(180)
  description       String    @db.Text
  materialTags      String[]  @default([])
  handmadeSpecsJson Json      @db.JsonB
  imageKeys         String[]  @default([])
  isPublished       Boolean   @default(false)
  deletedAt         DateTime? @db.Timestamptz(3)
  createdAt         DateTime  @default(now()) @db.Timestamptz(3)
  updatedAt         DateTime  @updatedAt @db.Timestamptz(3)

  category       Category        @relation(fields: [categoryId], references: [id], onDelete: Restrict)
  variants       Variant[]
  portfolioItems PortfolioItem[]

  @@index([deletedAt, isPublished, createdAt, id])
  @@index([categoryId, deletedAt, isPublished])
}

model Variant {
  id                String    @id @default(uuid()) @db.Uuid
  productId         String    @db.Uuid
  sku               String    @db.VarChar(64)
  label             String    @db.VarChar(100)
  price             Decimal   @db.Decimal(10, 2)
  inventoryCount    Int       @default(1)
  lowStockThreshold Int       @default(1)
  deletedAt         DateTime? @db.Timestamptz(3)
  createdAt         DateTime  @default(now()) @db.Timestamptz(3)
  updatedAt         DateTime  @updatedAt @db.Timestamptz(3)

  product          Product            @relation(fields: [productId], references: [id], onDelete: Restrict)
  inventoryHistory InventoryHistory[]
  orderItems       OrderItem[]

  @@index([productId, deletedAt])
  @@index([deletedAt, inventoryCount])
}

model InventoryHistory {
  id             String                @id @default(uuid()) @db.Uuid
  variantId      String                @db.Uuid
  delta          Int
  resultingCount Int
  reason         InventoryChangeReason
  referenceId    String?               @db.VarChar(64)
  actorId        String?               @db.VarChar(64)
  note           String?               @db.VarChar(255)
  createdAt      DateTime              @default(now()) @db.Timestamptz(3)

  variant Variant @relation(fields: [variantId], references: [id], onDelete: Restrict)

  @@index([variantId, createdAt])
}

// ============================================================================
// 3. STANDARD COMMERCE & FINANCE (6 Models incl. GuestAccessToken)
// ============================================================================

model PackagingOption {
  id          String    @id @default(uuid()) @db.Uuid
  name        String    @db.VarChar(80)
  description String    @db.VarChar(300)
  price       Decimal   @db.Decimal(10, 2)
  isActive    Boolean   @default(true)
  deletedAt   DateTime? @db.Timestamptz(3)
  createdAt   DateTime  @default(now()) @db.Timestamptz(3)
  updatedAt   DateTime  @updatedAt @db.Timestamptz(3)

  orders Order[]

  @@index([deletedAt, isActive])
}

model Order {
  id                     String       @id @default(uuid()) @db.Uuid
  orderNumber            String       @unique @default("") @db.VarChar(32)
  customerId             String       @db.Uuid
  customerEmailSnapshot  String       @db.VarChar(320)
  status                 OrderStatus  @default(PENDING)
  preDisputeStatus       OrderStatus?
  packagingOptionId      String?      @db.Uuid
  packagingNameSnapshot  String?      @db.VarChar(80)
  packagingPriceSnapshot Decimal      @default(0) @db.Decimal(10, 2)
  subtotalAmount         Decimal      @db.Decimal(10, 2)
  taxRateLocked          Decimal      @db.Decimal(5, 2)
  taxAmount              Decimal      @db.Decimal(10, 2)
  totalAmount            Decimal      @db.Decimal(10, 2)
  shippingAddressJson    Json         @db.JsonB
  trackingNumber         String?      @db.VarChar(120)
  carrierName            String?      @db.VarChar(80)
  abandonedEmailSentAt   DateTime?    @db.Timestamptz(3)
  createdAt              DateTime     @default(now()) @db.Timestamptz(3)
  updatedAt              DateTime     @updatedAt @db.Timestamptz(3)

  customer         Customer          @relation(fields: [customerId], references: [id], onDelete: Restrict)
  packagingOption  PackagingOption?  @relation(fields: [packagingOptionId], references: [id], onDelete: Restrict)
  items            OrderItem[]
  guestAccessToken GuestAccessToken?
  payments         Payment[]

  @@index([status, createdAt, id])
  @@index([customerId, createdAt, id])
  @@index([status, abandonedEmailSentAt, createdAt])
}

model OrderItem {
  id                   String  @id @default(uuid()) @db.Uuid
  orderId              String  @db.Uuid
  variantId            String  @db.Uuid
  quantity             Int
  unitPriceSnapshot    Decimal @db.Decimal(10, 2)
  productTitleSnapshot String  @db.VarChar(160)
  variantLabelSnapshot String  @db.VarChar(100)

  order   Order   @relation(fields: [orderId], references: [id], onDelete: Restrict)
  variant Variant @relation(fields: [variantId], references: [id], onDelete: Restrict)

  // Intra-order line-item deduplication (cross-order oversell is guarded by Variant CHECK >= 0)
  @@unique([orderId, variantId])
  @@index([variantId])
}

model GuestAccessToken {
  id        String   @id @default(uuid()) @db.Uuid
  orderId   String   @unique @db.Uuid
  tokenHash String   @unique @db.VarChar(64)
  expiresAt DateTime @db.Timestamptz(3)
  createdAt DateTime @default(now()) @db.Timestamptz(3)

  order Order @relation(fields: [orderId], references: [id], onDelete: Cascade)

  @@index([expiresAt])
}

model Payment {
  id               String         @id @default(uuid()) @db.Uuid
  orderId          String?        @db.Uuid
  quoteId          String?        @db.Uuid
  paymentType      PaymentType
  gateway          PaymentGateway
  gatewaySessionId String         @unique @db.VarChar(160)
  gatewayTxId      String?        @unique @db.VarChar(160)
  amount           Decimal        @db.Decimal(10, 2)
  currency         String         @default("INR") @db.VarChar(3)
  status           PaymentStatus  @default(INITIATED)
  createdAt        DateTime       @default(now()) @db.Timestamptz(3)
  updatedAt        DateTime       @updatedAt @db.Timestamptz(3)

  order   Order?   @relation(fields: [orderId], references: [id], onDelete: Restrict)
  quote   Quote?   @relation(fields: [quoteId], references: [id], onDelete: Restrict)
  refunds Refund[]

  @@index([orderId, status])
  @@index([quoteId, paymentType, status])
}

model Refund {
  id              String       @id @default(uuid()) @db.Uuid
  paymentId       String       @db.Uuid
  gatewayRefundId String       @unique @db.VarChar(160)
  amount          Decimal      @db.Decimal(10, 2)
  reason          RefundReason
  status          RefundStatus @default(PENDING)
  initiatedBy     ActorType
  createdAt       DateTime     @default(now()) @db.Timestamptz(3)
  updatedAt       DateTime     @updatedAt @db.Timestamptz(3)

  payment Payment @relation(fields: [paymentId], references: [id], onDelete: Restrict)

  @@index([paymentId])
}

// ============================================================================
// 4. CUSTOM COMMISSIONS (3 Models)
// ============================================================================

model CustomRequest {
  id              String              @id @default(uuid()) @db.Uuid
  customerId      String              @db.Uuid
  portfolioItemId String?             @db.Uuid
  referenceUrl    String              @db.VarChar(2048)
  description     String              @db.Text
  status          CustomRequestStatus @default(REQUESTED)
  adminNote       String?             @db.Text
  createdAt       DateTime            @default(now()) @db.Timestamptz(3)
  updatedAt       DateTime            @updatedAt @db.Timestamptz(3)

  customer      Customer       @relation(fields: [customerId], references: [id], onDelete: Restrict)
  portfolioItem PortfolioItem? @relation(fields: [portfolioItemId], references: [id], onDelete: SetNull)
  quotes        Quote[]

  @@index([status, createdAt, id])
  @@index([customerId, createdAt, id])
}

model Quote {
  id                         String       @id @default(uuid()) @db.Uuid
  requestId                  String       @db.Uuid
  quoteNumber                String       @unique @default("") @db.VarChar(32)
  subtotalAmount             Decimal      @db.Decimal(10, 2)
  taxRateLocked              Decimal      @db.Decimal(5, 2)
  taxAmount                  Decimal      @db.Decimal(10, 2)
  totalAmount                Decimal      @db.Decimal(10, 2)
  depositPct                 Int
  depositAmount              Decimal      @db.Decimal(10, 2)
  balanceAmount              Decimal      @db.Decimal(10, 2)
  status                     QuoteStatus  @default(QUOTED)
  preDisputeStatus           QuoteStatus?
  acceptedNonRefundableTerms Boolean      @default(false)
  acceptedAt                 DateTime?    @db.Timestamptz(3)
  expiresAt                  DateTime     @db.Timestamptz(3)
  trackingNumber             String?      @db.VarChar(120)
  carrierName                String?      @db.VarChar(80)
  createdAt                  DateTime     @default(now()) @db.Timestamptz(3)
  updatedAt                  DateTime     @updatedAt @db.Timestamptz(3)

  request   CustomRequest   @relation(fields: [requestId], references: [id], onDelete: Restrict)
  revisions QuoteRevision[]
  payments  Payment[]

  @@index([requestId, status])
  @@index([status, expiresAt])
  @@index([createdAt, id])
}

model QuoteRevision {
  id                  String   @id @default(uuid()) @db.Uuid
  quoteId             String   @db.Uuid
  revisionNumber      Int
  previousTotalAmount Decimal  @db.Decimal(10, 2)
  newTotalAmount      Decimal  @db.Decimal(10, 2)
  reason              String   @db.Text
  requestedBy         String   @db.VarChar(20)
  createdAt           DateTime @default(now()) @db.Timestamptz(3)

  quote Quote @relation(fields: [quoteId], references: [id], onDelete: Restrict)

  @@unique([quoteId, revisionNumber])
}

// ============================================================================
// 5. STOREFRONT EXPERIENCE & SYSTEM RELIABILITY (5 Models)
// ============================================================================

model ThemeSetting {
  id            String      @id @default("ACTIVE_THEME") @db.VarChar(32)
  layoutStyle   LayoutStyle @default(CLASSIC)
  headerVariant String      @default("CENTERED") @db.VarChar(40)
  heroVariant   String      @default("EDITORIAL_SPLIT") @db.VarChar(40)
  tokensJson    Json        @db.JsonB
  updatedAt     DateTime    @updatedAt @db.Timestamptz(3)
}

model PortfolioItem {
  id              String    @id @default(uuid()) @db.Uuid
  title           String    @db.VarChar(160)
  slug            String    @db.VarChar(180)
  description     String    @db.Text
  imageKey        String    @db.VarChar(255)
  linkedProductId String?   @db.Uuid
  displayOrder    Int       @default(0)
  isPublished     Boolean   @default(false)
  deletedAt       DateTime? @db.Timestamptz(3)
  createdAt       DateTime  @default(now()) @db.Timestamptz(3)
  updatedAt       DateTime  @updatedAt @db.Timestamptz(3)

  linkedProduct  Product?        @relation(fields: [linkedProductId], references: [id], onDelete: SetNull)
  customRequests CustomRequest[]

  @@index([deletedAt, isPublished, displayOrder, id])
}

model PopupCampaign {
  id                String            @id @default(uuid()) @db.Uuid
  name              String            @db.VarChar(100)
  archetype         PopupArchetype
  motionPreset      MotionPreset      @default(FADE_SCALE)
  headline          String            @db.VarChar(140)
  bodyHtmlSanitized String            @db.Text
  badgeText         String?           @db.VarChar(40)
  imageKey          String?           @db.VarChar(255)
  primaryCtaLabel   String            @db.VarChar(50)
  primaryCtaPath    String            @db.VarChar(200)
  secondaryCtaLabel String?           @db.VarChar(50)
  secondaryCtaPath  String?           @db.VarChar(200)
  styleTokensJson   Json              @db.JsonB
  triggerRulesJson  Json              @db.JsonB
  targetRoutesJson  Json              @db.JsonB
  audience          PopupAudience     @default(ALL)
  frequencyCap      PopupFrequencyCap @default(ONCE_PER_SESSION)
  priority          Int               @default(0)
  startsAt          DateTime?         @db.Timestamptz(3)
  endsAt            DateTime?         @db.Timestamptz(3)
  isActive          Boolean           @default(false)
  deletedAt         DateTime?         @db.Timestamptz(3)
  createdAt         DateTime          @default(now()) @db.Timestamptz(3)
  updatedAt         DateTime          @updatedAt @db.Timestamptz(3)

  @@index([deletedAt, isActive, startsAt, endsAt, priority])
}

model CmsPage {
  id                String    @id @default(uuid()) @db.Uuid
  slug              String    @db.VarChar(100)
  title             String    @db.VarChar(160)
  bodyHtmlSanitized String    @db.Text
  isPublished       Boolean   @default(false)
  deletedAt         DateTime? @db.Timestamptz(3)
  createdAt         DateTime  @default(now()) @db.Timestamptz(3)
  updatedAt         DateTime  @updatedAt @db.Timestamptz(3)

  @@index([deletedAt, isPublished])
}

model WebhookEvent {
  id          String             @id @db.VarChar(160)
  gateway     PaymentGateway
  eventType   String             @db.VarChar(100)
  status      WebhookEventStatus @default(QUEUED)
  attempts    Int                @default(0)
  lastError   String?            @db.Text
  processedAt DateTime?          @db.Timestamptz(3)
  createdAt   DateTime           @default(now()) @db.Timestamptz(3)

  @@index([status, createdAt])
}
```

---

## 6. Sub-50ms Indexing Strategy

| Index Group | Target Table(s) & Columns | Query Pattern Accelerated |
| :--- | :--- | :--- |
| **Cursor Pagination** | `(createdAt, id)` on `Product`, `Order`, `CustomRequest`, `Quote`, `AuditLog`, `Customer` | Deterministic `< 50ms` keyset pagination with zero row shifting. |
| **Material & JSONB Specs** | GIN on `Product("materialTags")` + `jsonb_path_ops` GIN on `Product("handmadeSpecsJson")` | `FR-SF-001` Storefront material/spec filters without full table scans. |
| **Soft-Delete Partial Uniques** | `Category(slug)`, `Product(slug)`, `Variant(sku)`, `PortfolioItem(slug)`, `CmsPage(slug)` `WHERE "deletedAt" IS NULL` | Guarantees unique active slugs/SKUs while permitting clean reuse after soft delete. |
| **Business-Rule Partial Uniques** | Single default `CustomerAddress`, single active `Quote` per `CustomRequest`, single `SUCCEEDED` `Payment` per `Order` and per `(quoteId, paymentType)` | Eliminates concurrent toggle and duplicate-payment race conditions at the DB engine. |
| **L3 Cron Sweeps** | `Quote(status, expiresAt)`, `Order(status, abandonedEmailSentAt, createdAt)`, `Customer(deletedAt)`, `GuestAccessToken(expiresAt)` | Hourly and nightly L3 jobs execute index-only range scans. |
| **Active Popup Resolution** | `PopupCampaign(deletedAt, isActive, startsAt, endsAt, priority)` | Sub-10ms `GET /v1/popups/active` SSR cache fills. |

---

## 7. Raw SQL Constraints, Triggers & Migration Discipline

**Migration Rule (`03` §10.1):** `prisma db push` is **strictly banned** in staging and production because it drops unmanaged PostgreSQL triggers, `CHECK` constraints, and partial indexes. The SQL below is committed inside `apps/api/prisma/migrations/0002_hardening_constraints_and_triggers/migration.sql` and applied exclusively via `prisma migrate deploy`.

```mermaid
flowchart LR
    API["Fastify / Worker SQL Write"] --> CHK["1. CHECK Constraints<br/>inventory >= 0 · Payment XOR ·<br/>Quote Math · Lowercase Email"]
    CHK --> PUI["2. Partial Unique Indexes<br/>Active Slugs · 1 Active Quote ·<br/>1 Succeeded Payment"]
    PUI --> TRG["3. 7 Hardened Triggers<br/>Audit/History Immutable · Order/Quote<br/>Freeze · Over-Refund Guard · Sequences"]
    TRG -->|"Valid"| COMMIT["COMMIT"]
    TRG -->|"Violation"| ERR["RAISE EXCEPTION -> Rollback"]
```

### 7.1 Complete Hardening Migration (`migration.sql`)

```sql
-- ============================================================================
-- A. SEQUENCES & AUTOMATIC HUMAN-READABLE NUMBERS (Zero Prisma Drift)
-- ============================================================================
CREATE SEQUENCE IF NOT EXISTS crq_order_seq START 1;
CREATE SEQUENCE IF NOT EXISTS crq_quote_seq START 1;

CREATE OR REPLACE FUNCTION assign_order_number() RETURNS TRIGGER AS $$
BEGIN
    IF NEW."orderNumber" IS NULL OR NEW."orderNumber" = '' THEN
        NEW."orderNumber" := 'CRQ-ORD-' || LPAD(nextval('crq_order_seq')::text, 6, '0');
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_assign_order_number
BEFORE INSERT ON "Order"
FOR EACH ROW EXECUTE FUNCTION assign_order_number();

CREATE OR REPLACE FUNCTION assign_quote_number() RETURNS TRIGGER AS $$
BEGIN
    IF NEW."quoteNumber" IS NULL OR NEW."quoteNumber" = '' THEN
        NEW."quoteNumber" := 'CRQ-QTE-' || LPAD(nextval('crq_quote_seq')::text, 6, '0');
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_assign_quote_number
BEFORE INSERT ON "Quote"
FOR EACH ROW EXECUTE FUNCTION assign_quote_number();

-- ============================================================================
-- B. CHECK CONSTRAINTS (Data Integrity & Math Invariants)
-- ============================================================================
ALTER TABLE "Customer" ADD CONSTRAINT chk_customer_email_lower CHECK ("email" = LOWER("email"));
ALTER TABLE "Admin" ADD CONSTRAINT chk_admin_email_lower CHECK ("email" = LOWER("email"));
ALTER TABLE "Variant" ADD CONSTRAINT chk_variant_inventory_nonneg CHECK ("inventoryCount" >= 0);
ALTER TABLE "Variant" ADD CONSTRAINT chk_variant_price_pos CHECK ("price" > 0);
ALTER TABLE "PackagingOption" ADD CONSTRAINT chk_packaging_price_nonneg CHECK ("price" >= 0);
ALTER TABLE "OrderItem" ADD CONSTRAINT chk_order_item_qty_pos CHECK ("quantity" > 0);
ALTER TABLE "Payment" ADD CONSTRAINT chk_payment_amount_pos CHECK ("amount" > 0);
ALTER TABLE "Payment" ADD CONSTRAINT chk_payment_xor_target CHECK (("orderId" IS NOT NULL) <> ("quoteId" IS NOT NULL));
ALTER TABLE "Payment" ADD CONSTRAINT chk_payment_succeeded_tx CHECK ("status" <> 'SUCCEEDED' OR "gatewayTxId" IS NOT NULL);
ALTER TABLE "Refund" ADD CONSTRAINT chk_refund_amount_pos CHECK ("amount" > 0);
ALTER TABLE "Quote" ADD CONSTRAINT chk_quote_total_pos CHECK ("totalAmount" > 0);
ALTER TABLE "Quote" ADD CONSTRAINT chk_quote_deposit_pct CHECK ("depositPct" BETWEEN 10 AND 100);
ALTER TABLE "Quote" ADD CONSTRAINT chk_quote_tax_math CHECK ("subtotalAmount" + "taxAmount" = "totalAmount");
ALTER TABLE "Quote" ADD CONSTRAINT chk_quote_deposit_math CHECK ("depositAmount" + "balanceAmount" = "totalAmount");
ALTER TABLE "Quote" ADD CONSTRAINT chk_quote_terms_accepted CHECK (
    "status" NOT IN ('ACCEPTED', 'DEPOSIT_PAID', 'IN_PRODUCTION', 'FINAL_PAYMENT_PENDING', 'COMPLETED')
    OR ("acceptedNonRefundableTerms" = true AND "acceptedAt" IS NOT NULL)
);
ALTER TABLE "QuoteRevision" ADD CONSTRAINT chk_quote_rev_num_pos CHECK ("revisionNumber" >= 1);
ALTER TABLE "ThemeSetting" ADD CONSTRAINT chk_theme_singleton CHECK ("id" = 'ACTIVE_THEME');
ALTER TABLE "PopupCampaign" ADD CONSTRAINT chk_popup_schedule CHECK ("endsAt" IS NULL OR "startsAt" IS NULL OR "endsAt" > "startsAt");
ALTER TABLE "PopupCampaign" ADD CONSTRAINT chk_popup_priority_nonneg CHECK ("priority" >= 0);

-- ============================================================================
-- C. PARTIAL UNIQUE INDEXES & GIN INDEXES
-- ============================================================================
CREATE UNIQUE INDEX uidx_category_active_slug ON "Category" ("slug") WHERE "deletedAt" IS NULL;
CREATE UNIQUE INDEX uidx_product_active_slug ON "Product" ("slug") WHERE "deletedAt" IS NULL;
CREATE UNIQUE INDEX uidx_variant_active_sku ON "Variant" ("sku") WHERE "deletedAt" IS NULL;
CREATE UNIQUE INDEX uidx_portfolio_active_slug ON "PortfolioItem" ("slug") WHERE "deletedAt" IS NULL;
CREATE UNIQUE INDEX uidx_cms_active_slug ON "CmsPage" ("slug") WHERE "deletedAt" IS NULL;

CREATE UNIQUE INDEX uidx_customer_single_default_addr ON "CustomerAddress" ("customerId") WHERE "isDefault" = true;
CREATE UNIQUE INDEX uidx_custom_req_single_active_quote ON "Quote" ("requestId") WHERE "status" <> 'EXPIRED';
CREATE UNIQUE INDEX uidx_payment_one_succeeded_order ON "Payment" ("orderId") WHERE "orderId" IS NOT NULL AND "status" = 'SUCCEEDED';
CREATE UNIQUE INDEX uidx_payment_one_succeeded_quote_type ON "Payment" ("quoteId", "paymentType") WHERE "quoteId" IS NOT NULL AND "status" = 'SUCCEEDED';

CREATE INDEX idx_product_material_tags_gin ON "Product" USING GIN ("materialTags");
CREATE INDEX idx_product_specs_gin ON "Product" USING GIN ("handmadeSpecsJson" jsonb_path_ops);

-- ============================================================================
-- D. SEVEN HARDENED IMMUTABILITY & FINANCIAL TRIGGERS
-- ============================================================================

-- 1. Append-only AuditLog, InventoryHistory & QuoteRevision
CREATE OR REPLACE FUNCTION prevent_append_only_mutation() RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Table % is strictly append-only; UPDATE and DELETE are forbidden.', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_prevent_audit_mutation
BEFORE UPDATE OR DELETE ON "AuditLog"
FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

CREATE TRIGGER trg_prevent_inventory_history_mutation
BEFORE UPDATE OR DELETE ON "InventoryHistory"
FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

CREATE TRIGGER trg_prevent_quote_revision_mutation
BEFORE UPDATE OR DELETE ON "QuoteRevision"
FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

-- 2. WebhookEvent: no DELETE; freeze ingress columns while allowing worker status updates
CREATE OR REPLACE FUNCTION protect_webhook_event() RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'WebhookEvent rows cannot be deleted.';
    END IF;
    IF NEW."id" <> OLD."id" OR NEW."gateway" <> OLD."gateway"
       OR NEW."eventType" <> OLD."eventType" OR NEW."createdAt" <> OLD."createdAt" THEN
        RAISE EXCEPTION 'WebhookEvent ingress fields are immutable.';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_protect_webhook_event
BEFORE UPDATE OR DELETE ON "WebhookEvent"
FOR EACH ROW EXECUTE FUNCTION protect_webhook_event();

-- 3. Quote two-phase financial freeze (taxRateLocked forever; all money frozen once ACCEPTED)
CREATE OR REPLACE FUNCTION protect_quote_financials() RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Quote records cannot be hard-deleted.';
    END IF;
    IF NEW."taxRateLocked" <> OLD."taxRateLocked" OR NEW."quoteNumber" <> OLD."quoteNumber" THEN
        RAISE EXCEPTION 'Quote taxRateLocked and quoteNumber are immutable after creation.';
    END IF;
    IF OLD."status" NOT IN ('QUOTED', 'REVISION_REQUESTED') THEN
        IF NEW."subtotalAmount" <> OLD."subtotalAmount" OR NEW."taxAmount" <> OLD."taxAmount"
           OR NEW."totalAmount" <> OLD."totalAmount" OR NEW."depositPct" <> OLD."depositPct"
           OR NEW."depositAmount" <> OLD."depositAmount" OR NEW."balanceAmount" <> OLD."balanceAmount" THEN
            RAISE EXCEPTION 'Quote financial terms are immutable once ACCEPTED.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_protect_quote_financials
BEFORE UPDATE OR DELETE ON "Quote"
FOR EACH ROW EXECUTE FUNCTION protect_quote_financials();

-- 4. Column-granular Order snapshot protection (allows DPDP scrub on unpaid CANCELLED only)
CREATE OR REPLACE FUNCTION protect_order_snapshots() RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Order records cannot be hard-deleted.';
    END IF;
    IF OLD."status" <> 'PENDING' THEN
        IF NEW."orderNumber" <> OLD."orderNumber" OR NEW."customerId" <> OLD."customerId"
           OR NEW."subtotalAmount" <> OLD."subtotalAmount" OR NEW."taxRateLocked" <> OLD."taxRateLocked"
           OR NEW."taxAmount" <> OLD."taxAmount" OR NEW."totalAmount" <> OLD."totalAmount"
           OR NEW."packagingPriceSnapshot" <> OLD."packagingPriceSnapshot"
           OR NEW."packagingNameSnapshot" IS DISTINCT FROM OLD."packagingNameSnapshot" THEN
            RAISE EXCEPTION 'Order financial snapshots are immutable after leaving PENDING.';
        END IF;
        -- Freeze customer PII snapshots on all paid/tax-ledger orders; permit DPDP scrub on unpaid CANCELLED
        IF OLD."status" <> 'CANCELLED' THEN
            IF NEW."customerEmailSnapshot" <> OLD."customerEmailSnapshot"
               OR NEW."shippingAddressJson" <> OLD."shippingAddressJson" THEN
                RAISE EXCEPTION 'Tax-ledger Order address/email snapshots are immutable.';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_protect_order_snapshots
BEFORE UPDATE OR DELETE ON "Order"
FOR EACH ROW EXECUTE FUNCTION protect_order_snapshots();

-- 5. OrderItem freeze once parent Order leaves PENDING
CREATE OR REPLACE FUNCTION protect_paid_order_items() RETURNS TRIGGER AS $$
DECLARE
    parent_status "OrderStatus";
    target_order_id UUID;
BEGIN
    target_order_id := COALESCE(NEW."orderId", OLD."orderId");
    SELECT "status" INTO parent_status FROM "Order" WHERE "id" = target_order_id;
    IF parent_status <> 'PENDING' THEN
        RAISE EXCEPTION 'OrderItem rows cannot be inserted, updated, or deleted after Order leaves PENDING.';
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_protect_paid_order_items
BEFORE INSERT OR UPDATE OR DELETE ON "OrderItem"
FOR EACH ROW EXECUTE FUNCTION protect_paid_order_items();

-- 6. Prevent cumulative refunds exceeding original Payment.amount
CREATE OR REPLACE FUNCTION prevent_over_refund() RETURNS TRIGGER AS $$
DECLARE
    paid_amount DECIMAL(10, 2);
    existing_refunds DECIMAL(10, 2);
BEGIN
    SELECT "amount" INTO paid_amount FROM "Payment" WHERE "id" = NEW."paymentId" FOR UPDATE;
    SELECT COALESCE(SUM("amount"), 0) INTO existing_refunds
      FROM "Refund"
     WHERE "paymentId" = NEW."paymentId"
       AND "status" <> 'FAILED'
       AND "id" <> COALESCE(NEW."id", '00000000-0000-0000-0000-000000000000'::uuid);
    IF existing_refunds + NEW."amount" > paid_amount THEN
        RAISE EXCEPTION 'Cumulative refunds (% + %) exceed Payment amount (%).',
            existing_refunds, NEW."amount", paid_amount;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_prevent_over_refund
BEFORE INSERT OR UPDATE ON "Refund"
FOR EACH ROW EXECUTE FUNCTION prevent_over_refund();
```

---

## 8. Idempotent Baseline Seed & Traceability

### 8.1 Baseline Seed (`apps/api/prisma/seed.ts`)
Executed idempotently via `upsert` during local setup and initial Railway deploy:
1.  **Singleton `Admin`:** Seeded from `SEED_ADMIN_EMAIL` + Argon2id hash of `SEED_ADMIN_PASSWORD` (`totpEnabled: false` until first-run 2FA enrollment).
2.  **Singleton `ThemeSetting` (`ACTIVE_THEME`):** Default `CLASSIC` layout + WCAG 2.1 AA–verified boutique color/font/radius JSON tokens.
3.  **Default `PackagingOption`s:** `Eco Kraft Wrap` (`₹0.00`) and `Luxury Keepsake Box` (`₹199.00`).
4.  **Baseline `CmsPage`s:** `about`, `care-guide`, and `policies` (DOMPurify-sanitized starter content).

### 8.2 Traceability Matrix

| Schema Element | Traces To (`00`, `02`, `04`, `05`) |
| :--- | :--- |
| `Variant` `CHECK ("inventoryCount" >= 0)` | `ADR-004`, `FR-SF-003`, `INV-08` |
| Partial Unique Slug Indexes (`WHERE deletedAt IS NULL`) | `ADR-009`, `FR-AD-002`, `INV-02` |
| `Payment` XOR + Single-Succeeded Partial Indexes + `trg_prevent_over_refund` | `ADR-007`, `FR-XC-004`, `INV-10` |
| `trg_protect_quote_financials` + Consumer Protection `CHECK` | `FR-AD-007`, `FR-SF-011`, `INV-01` |
| `trg_protect_order_snapshots` (DPDP scrub on unpaid `CANCELLED`) | `ADR-009`, `FR-SF-013`, `INV-06`, `INV-14` |
| `trg_prevent_audit_mutation` / `InventoryHistory` / `QuoteRevision` | `ADR-001`, `FR-AD-017`, `INV-09` |
| `PopupCampaign` + `ThemeSetting` singleton `CHECK` | `ADR-002`, `FR-SF-014`, `FR-AD-008`, `FR-AD-018`, `INV-07` |
| `GuestAccessToken` 1-to-1 on `Order` + `CustomerRefreshToken` | `ADR-012`, `FR-SF-012`, `04` §5 (IDOR) |
| Canonical R2 `imageKeys` / `imageKey` | `ADR-010`, `FR-AD-013`, `FR-XC-010`, `INV-12` |

---

**End of Document `06-DATABASE-SCHEMA.md` v1.2.**
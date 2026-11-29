# `docs/00-DOC-TRACKER.md`

**Document:** `docs/00-DOC-TRACKER.md`
**Project:** Craftique — Single-Vendor E-Commerce (Handcrafted + Custom)
**Version:** 3.0 (Replanned — 23-Doc Tree & Wave 0–1 Reconciliation)
**Status:** Living Document — Update on Every Doc Start, Patch, or Lock
**Owner:** Shaghaf
**Purpose:** Master index of every Craftique document, its ID, wave, version, dependencies, and reconciliation status. One row per document.

---

## 1. Locked Decisions Recap

Synced 1-to-1 with `docs/00-DECISION-LOG.md` (`ADR-001` through `ADR-012`).

| # | Decision | Locked Value | ADR |
| :---: | :--- | :--- | :---: |
| **D1** | Admin Model | Single **God Mode Admin** (no RBAC), isolated subdomain, mandatory TOTP 2FA, 15m idle timeout | `ADR-001` |
| **D2** | Theme Engine | **No raw CSS/HTML injection**; pre-built layouts + structured JSON design tokens only | `ADR-002` |
| **D3** | Customer References | **File uploads banned** for customers; allowlisted `https://` URLs only (Drive, Dropbox, Imgur) | `ADR-003` |
| **D4** | 1-of-1 Concurrency | **Redis `SET NX` (10m TTL)** + PostgreSQL `CHECK ("inventoryCount" >= 0)` atomic decrement | `ADR-004` |
| **D5** | Storefront Caching | Next.js SSR + **On-Demand Revalidation** webhook (`207 Multi-Status` fallback on failure) | `ADR-005` |
| **D6** | Commerce Model | **Hybrid Commerce** — strictly separated Standard Cart/Orders vs. Custom Requests/Quotes | `ADR-006` |
| **D7** | Payments | Abstracted `PaymentProvider` (Stripe / Razorpay), INR server-side pricing, **Ack+Queue** webhooks | `ADR-007` |
| **D8** | Automation & Webhooks | **L3 System Actor** via constant-time internal API keys (cron) and HMAC signatures (webhooks) | `ADR-008` |
| **D9** | Privacy & Retention | **DPDP Anonymization** via nightly cron + soft deletes (`deletedAt`) preserving financial ledgers | `ADR-009` |
| **D10** | Admin Media Uploads | Direct-to-**Cloudflare R2 Presigned PUT URLs** + `HEAD` verification + weekly orphan cleanup | `ADR-010` |
| **D11** | Frontend Boundary | **Zero Prisma / DB mutations in Next.js Server Actions**; polling realtime (`15s` / `30s`) | `ADR-011` |
| **D12** | Auth Standard | Custom **JWT (`RS256`)** in `HttpOnly` cookies + Redis `jti` blocklist + **Argon2id** + TOTP | `ADR-012` |

---

## 2. Status Legend

| Status | Meaning |
| :--- | :--- |
| `LOCKED` | Cross-checked against `00-DECISION-LOG.md` and ready for downstream specs/code |
| `PATCH` | Drafted, requires targeted reconciliation fixes before re-locking |
| `VERIFY` | Previously marked locked, awaiting audit against v2.0 ADRs and patched Wave 1 docs |
| `IN PROGRESS` | Actively being drafted or patched |
| `TODO` | Not started |
| `BLOCKED` | Waiting on an upstream dependency |

---

## 3. Progress Summary

*Counts exclude `00-DOC-TRACKER.md` itself.*

| Wave | Total | LOCKED | PATCH | VERIFY | TODO | Locked % |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Wave 0 — Foundation & Architecture** | 4 | 1 | 2 | 0 | 1 | 25% |
| **Wave 1 — Security, Data & Logic** | 7 | 0 | 6 | 1 | 0 | 0% |
| **Wave 2 — Design, UI & Comms Specs** | 5 | 0 | 0 | 0 | 5 | 0% |
| **Wave 3 — Deployment, CI/CD & Ops** | 3 | 0 | 0 | 0 | 3 | 0% |
| **Wave 4 — Academic Report & Viva** | 4 | 0 | 0 | 0 | 4 | 0% |
| **Total** | **23** | **1** | **8** | **1** | **13** | **4%** |

*(10 of 23 documents exist in draft/locked form — 43% drafted; Wave 0–1 reconciliation is active.)*

---

## 4. Full Doc Tracker

### Wave 0 — Foundation & Architecture

| ID | Document | Path | Ver | Status | Blocked By | Blocks |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- |
| DOC-00 | Decision Log (ADRs) | `00-DECISION-LOG.md` | 2.0 | `LOCKED` | — | All |
| DOC-01 | Plan & Scope | `01-PLAN-AND-SCOPE.md` | 1.1 | `PATCH` | DOC-00 | All |
| DOC-02 | Requirements | `02-REQUIREMENTS.md` | 1.1 | `PATCH` | DOC-00, DOC-01 | DOC-03 to DOC-10 |
| DOC-03 | System Architecture | `03-SYSTEM-ARCHITECTURE.md` | — | `TODO` | DOC-00, DOC-01, DOC-02 | DOC-16, DOC-20, Build |

---

### Wave 1 — Security, Data & Core Logic

| ID | Document | Path | Ver | Status | Blocked By | Blocks |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- |
| DOC-04 | Actors & Permissions | `04-ACTORS-ROLES-PERMISSIONS.md` | 1.2 | `PATCH` | DOC-00, DOC-02 | DOC-07, DOC-09 |
| DOC-05 | Domain Model | `05-DOMAIN-MODEL.md` | 1.0 | `PATCH` | DOC-00, DOC-02 | DOC-06, DOC-08 |
| DOC-06 | Database Schema | `06-DATABASE-SCHEMA.md` | 1.1 | `PATCH` | DOC-05 | DOC-07, DOC-15 |
| DOC-07 | API & Realtime Contracts | `07-API-AND-REALTIME-CONTRACTS.md` | 1.1 | `PATCH` | DOC-04, DOC-06 | DOC-08, DOC-09, DOC-10, Wave 2 |
| DOC-08 | Workflows | `08-WORKFLOWS.md` | 1.0 | `PATCH` | DOC-05, DOC-07 | DOC-10, Wave 2 |
| DOC-09 | Security & Platform Rules | `09-SECURITY-AND-PLATFORM-RULES.md` | 1.1 | `PATCH` | DOC-00, DOC-04, DOC-07 | DOC-10, DOC-15, DOC-17 |
| DOC-10 | Testing Strategy | `10-TESTING-STRATEGY.md` | 1.0 | `VERIFY` | DOC-07, DOC-08, DOC-09 | Wave 3 |

---

### Wave 2 — Design System, Surface UI & Comms Specs

| ID | Document | Path | Ver | Status | Blocked By | Blocks |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- |
| DOC-11 | Design System | `shared/DESIGN-SYSTEM.md` | — | `TODO` | DOC-00, DOC-01 | DOC-12, DOC-13, DOC-14 |
| DOC-12 | UI Component Specs | `shared/UI-COMPONENTS.md` | — | `TODO` | DOC-07, DOC-11 | DOC-13, DOC-14 |
| DOC-13 | Storefront Spec | `storefront/STOREFRONT-SPEC.md` | — | `TODO` | DOC-07, DOC-08, DOC-12 | Storefront Build |
| DOC-14 | Admin Panel Spec | `admin/ADMIN-SPEC.md` | — | `TODO` | DOC-07, DOC-08, DOC-12 | Admin Build |
| DOC-15 | Email & PDF Spec | `shared/EMAIL-AND-PDF-SPEC.md` | — | `TODO` | DOC-06, DOC-08, DOC-09 | Comms / PDF Build |

---

### Wave 3 — Deployment, CI/CD & Operations

| ID | Document | Path | Ver | Status | Blocked By | Blocks |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- |
| DOC-16 | Deployment & Demo | `ops/DEPLOYMENT-AND-DEMO.md` | — | `TODO` | DOC-03, DOC-10 | DOC-18, DOC-21, Launch |
| DOC-17 | CI/CD Pipeline | `ops/CI-CD.md` | — | `TODO` | DOC-09, DOC-10 | Launch |
| DOC-18 | Production Runbook | `ops/RUNBOOK.md` | — | `TODO` | DOC-16 | Launch |

---

### Wave 4 — Academic Report & Viva Package

| ID | Document | Path | Ver | Status | Blocked By | Blocks |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- |
| DOC-19 | Report Chapters | `report/REPORT-CHAPTERS.md` | — | `TODO` | Waves 0–3 | DOC-21, Submission |
| DOC-20 | DFD & UML Diagrams | `report/DFD-AND-UML-DIAGRAMS.md` | — | `TODO` | DOC-03, DOC-05, DOC-08 | DOC-19, Submission |
| DOC-21 | Viva Kit | `viva/VIVA-KIT.md` | — | `TODO` | DOC-16, DOC-19 | Submission |
| DOC-22 | Glossary | `GLOSSARY.md` | — | `TODO` | Waves 0–3 | Submission |

---

## 5. Active Wave 0–1 Reconciliation Queue

Execute in strict sequential order before unlocking Wave 2:

| Order | Doc | Target Ver | Required Changes |
| :---: | :--- | :---: | :--- |
| 1 | `01-PLAN-AND-SCOPE.md` | 1.2 | Add `00-DECISION-LOG.md` to hierarchy; replace `status='LOCKED'` DB wording with `CHECK ("inventoryCount" >= 0)` (`ADR-004`); update deployment doc path to `ops/DEPLOYMENT-AND-DEMO.md` |
| 2 | `02-REQUIREMENTS.md` | 1.2 | Add `FR-AD-012` (Read-Only Admin Impersonation); replace `Lucia Auth` with `JWT (RS256) + Argon2id + TOTP` (`ADR-012`); fix broken Wave 2 / Report paths |
| 3 | `03-SYSTEM-ARCHITECTURE.md` | 1.0 | Draft full monorepo layout, 2-surface + 1-API topology, Redis circuit breaker, R2 presign flow, payment Ack+Queue pipeline, and Next.js revalidation flow |
| 4 | `04-ACTORS-ROLES-PERMISSIONS.md` | 1.3 | Point ADR references to `00-DECISION-LOG.md`; add `FR-AD-012` and `ADR-012` traceability rows |
| 5 | `05-DOMAIN-MODEL.md` | 1.1 | Add `DISPUTED` and `REFUNDED_OUT_OF_STOCK` to Order FSM; add `NEEDS_INFO` to Custom Commission FSM; point ADR links to `00-DECISION-LOG.md` |
| 6 | `06-DATABASE-SCHEMA.md` | 1.2 | Print all 21 Prisma models in full; replace invalid `OrderItem` oversell claim with `CHECK ("inventoryCount" >= 0)` + conditional update; add partial unique index for soft-delete slug reuse |
| 7 | `07-API-AND-REALTIME-CONTRACTS.md` | 1.2 | Add missing Storefront read routes (`GET /products`, `/portfolio`, `/theme`), Customer quote endpoints, and complete Admin CRUD contracts |
| 8 | `08-WORKFLOWS.md` | 1.1 | Sync state names (`NEEDS_INFO`, `REFUNDED_OUT_OF_STOCK`, `DISPUTED`) with patched `05`/`07`; repoint ADR links to `00-DECISION-LOG.md` |
| 9 | `09-SECURITY-AND-PLATFORM-RULES.md` | 1.2 | Change dummy `bcrypt.compare()` in §3.4 to `Argon2id` (`ADR-012`); extend Storefront CSP in §7.5 for Cloudflare Turnstile + Stripe/Razorpay; repoint ADR links |
| 10 | `10-TESTING-STRATEGY.md` | 1.1 | Audit existing file against patched `06` DB constraints, `07` contracts, and `09` security rules |

---

## 6. Folder Map (Target Reality)

*Remove legacy `docs/03-DECISION-LOG.md` after creating `docs/00-DECISION-LOG.md`.*

```text
docs/
├── 00-DOC-TRACKER.md                    [LIVING]
├── 00-DECISION-LOG.md                   [LOCKED v2.0]
├── 01-PLAN-AND-SCOPE.md                 [PATCH]
├── 02-REQUIREMENTS.md                   [PATCH]
├── 03-SYSTEM-ARCHITECTURE.md            [TODO]
├── 04-ACTORS-ROLES-PERMISSIONS.md       [PATCH]
├── 05-DOMAIN-MODEL.md                   [PATCH]
├── 06-DATABASE-SCHEMA.md                [PATCH]
├── 07-API-AND-REALTIME-CONTRACTS.md     [PATCH]
├── 08-WORKFLOWS.md                      [PATCH]
├── 09-SECURITY-AND-PLATFORM-RULES.md    [PATCH]
├── 10-TESTING-STRATEGY.md               [VERIFY]
├── GLOSSARY.md                          [TODO]
├── shared/
│   ├── DESIGN-SYSTEM.md                 [TODO]
│   ├── UI-COMPONENTS.md                 [TODO]
│   └── EMAIL-AND-PDF-SPEC.md            [TODO]
├── storefront/
│   └── STOREFRONT-SPEC.md               [TODO]
├── admin/
│   └── ADMIN-SPEC.md                    [TODO]
├── ops/
│   ├── DEPLOYMENT-AND-DEMO.md           [TODO]
│   ├── CI-CD.md                         [TODO]
│   └── RUNBOOK.md                       [TODO]
├── report/
│   ├── REPORT-CHAPTERS.md               [TODO]
│   └── DFD-AND-UML-DIAGRAMS.md          [TODO]
└── viva/
    └── VIVA-KIT.md                      [TODO]
```

---

**End of Document `00-DOC-TRACKER.md` v3.0.**
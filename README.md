# Craftique — Handmade with Heart

A full-stack e-commerce storefront, bespoke commission platform, and studio administration suite built for **Craftique**, a small-batch handmade studio. Designed around a pure-CSS editorial aesthetic (*Mulberry Ink*, *Dusty Rose*, *Petal Blush*, *Antique Gold*, and *Sage Leaf*), the monorepo pairs a bespoke animated brand identity with a transactional Fastify, PostgreSQL, and Redis backend.

> **Live Demo Notice:** All signups, magic-link logins, checkouts, and payment flows in the hosted demo environment are simulated—no real charges or account registrations take place.

---

## Live Deployments

| Surface | URL | Hosting |
| :--- | :--- | :--- |
| **Customer Storefront** | [craftiqueweb.vercel.app](https://craftiqueweb.vercel.app) | Vercel |
| **Studio Admin Console** | [craftique-owner.vercel.app](https://craftique-owner.vercel.app) | Vercel |
| **REST API & Health Check** | [craftique-api-ce6g.onrender.com/v1/health](https://craftique-api-ce6g.onrender.com/v1/health) | Render |

---

## Monorepo Architecture

```text
craftique/
├── apps/
│   ├── storefront/        # Next.js 15 customer storefront, animated brand hero & BFF proxy
│   ├── admin/             # Next.js 15 Studio Admin dashboard with TOTP 2FA & BFF proxy
│   └── api/               # Fastify REST API, Prisma ORM, PostgreSQL & Redis Lua locks
├── packages/
│   └── shared/            # Shared Zod validation schemas, TypeScript types & cache tags
├── render.yaml            # Render Blueprint configuration for API & Key-Value store
└── pnpm-workspace.yaml    # pnpm monorepo workspace definition
```

---

## Key Features

### Customer Storefront (`apps/storefront`)
* **Animated Brand Reveal & Cold-Start Gate:** Features a full-viewport SVG/CSS stroke-drawn logo animation (`LogoReveal`) synchronized with a backend health wakeup gate (`BackendWakeupGate`) that plays the intro from frame zero once the API is ready.
* **Small-Batch Catalog:** Filterable and sortable product collection with variant inventory tracking, low-stock indicators, and INR pricing with transparent GST breakdowns.
* **Bespoke Commissions & Staged Quotes:** Customers can submit custom piece requests with reference links, review GST-locked studio quotes, accept terms, and pay staged deposits.
* **Customer Hub & DPDP Privacy Controls:** Passwordless magic-link sign-in, order history with downloadable PDF receipts, saved shipping addresses, guest order tracking, and self-service DPDP right-to-erasure anonymization.
* **Dynamic Theme & Popup Engine:** Live studio theme token injection and a pure-CSS popup campaign engine supporting 6 editorial archetypes and 5 motion presets.

### Studio Admin (`apps/admin`)
* **Multi-Factor Authentication:** Email/password login protected by RFC 6238 TOTP 2FA enrollment and single-use backup codes.
* **Catalog, Orders & Fulfillment:** Create and publish products/variants, manage stock levels, process cancellations/refunds, and attach carrier tracking numbers.
* **Commission & Quote Desk:** Review incoming bespoke requests, request additional specifications, and issue itemized quotes with deposit schedules.
* **Live Theme Studio & On-Demand ISR:** Customize storefront colors, typography, and radius scales with signed webhook cache revalidation (`/api/revalidate`).

### Backend & Security (`apps/api`)
* **Atomic Inventory Locking:** Custom Redis Lua scripts (`lock-acquire.lua` and `lock-release.lua`) prevent overselling during concurrent checkouts.
* **Surface-Fenced BFF Proxy:** Both Next.js apps proxy `/api/v1/*` server-side with `X-Craftique-Proxy-Secret`, stripping privileged headers and blocking `/admin`, `/system`, and `/webhooks` routes from the storefront surface.
* **Defense-in-Depth:** Origin-verified CSRF protection, strict Content Security Policy (CSP) headers, request idempotency keys, and Zod environment validation at boot.

---

## Tech Stack

* **Frontend:** Next.js 15 (App Router), React 19, TypeScript, Pure CSS Design System, Lucide Icons
* **Backend:** Fastify, Node.js, TypeScript, Prisma ORM
* **Database & Cache:** PostgreSQL (Neon), Redis / Key-Value Store (Render)
* **Tooling:** pnpm Workspaces, Zod, GitHub, Vercel, Render

---

## Local Development

### Prerequisites
* **Node.js** `>= 20.11.0`
* **pnpm** `>= 9.x`
* **PostgreSQL** database and **Redis** instance

### 1. Install Dependencies
```bash
git clone [https://github.com/nonfrictionalsurface/craftique.git](https://github.com/nonfrictionalsurface/craftique.git)
cd craftique
pnpm install
```

### 2. Configure Environment Variables

Create `.env` files for each app using the templates below (replace placeholder secrets with strong random strings):

**`apps/api/.env`**
```env
NODE_ENV=development
PORT=4000
HOST=0.0.0.0
DATABASE_URL="postgresql://user:password@localhost:5432/craftique"
DIRECT_URL="postgresql://user:password@localhost:5432/craftique"
REDIS_URL="redis://127.0.0.1:6379"
STOREFRONT_ORIGIN="http://localhost:3000"
ADMIN_ORIGIN="http://localhost:3001"
CRAFTIQUE_PROXY_SECRET="replace-with-shared-proxy-secret"
SSR_INTERNAL_KEY="replace-with-shared-ssr-key"
REVALIDATE_SECRET="replace-with-shared-revalidate-secret"
JWT_SECRET="replace-with-jwt-secret"
COOKIE_SECRET="replace-with-cookie-secret"
```

**`apps/storefront/.env.local`**
```env
API_INTERNAL_URL="[http://127.0.0.1:4000](http://127.0.0.1:4000)"
CRAFTIQUE_PROXY_SECRET="replace-with-shared-proxy-secret"
SSR_INTERNAL_KEY="replace-with-shared-ssr-key"
REVALIDATE_SECRET="replace-with-shared-revalidate-secret"
NEXT_PUBLIC_CDN_BASE_URL="[https://cdn.craftique.com](https://cdn.craftique.com)"
```

**`apps/admin/.env.local`**
```env
API_INTERNAL_URL="[http://127.0.0.1:4000](http://127.0.0.1:4000)"
CRAFTIQUE_PROXY_SECRET="replace-with-shared-proxy-secret"
NEXT_PUBLIC_STOREFRONT_ORIGIN="http://localhost:3000"
NEXT_PUBLIC_CDN_BASE_URL="[https://cdn.craftique.com](https://cdn.craftique.com)"
```

### 3. Build Shared Package & Initialize Database
```bash
pnpm --filter @craftique/shared build
pnpm --filter @craftique/api exec prisma generate
pnpm --filter @craftique/api exec prisma db push
```

### 4. Start All Services
Run each surface in its own terminal:
```bash
# Terminal 1 — Fastify API (http://localhost:4000)
pnpm --filter @craftique/api dev

# Terminal 2 — Customer Storefront (http://localhost:3000)
pnpm --filter @craftique/storefront dev

# Terminal 3 — Studio Admin (http://localhost:3001)
pnpm --filter @craftique/admin dev
```

---

## Production Deployment

* **Database:** Hosted on **Neon** PostgreSQL with pooled runtime connections (`DATABASE_URL`) and direct migration connections (`DIRECT_URL`).
* **API & Redis:** Deployed on **Render** via `render.yaml`, bundling compiled TypeScript alongside Lua lock scripts (`dist/lua/*.lua`).
* **Frontends:** Deployed as two separate **Vercel** projects (`apps/storefront` and `apps/admin`) pointing `API_INTERNAL_URL` to the Render web service.

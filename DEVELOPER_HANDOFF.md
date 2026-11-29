# GFK Holidays Malaysia — Developer Handoff Guide

This guide explains how the codebase is organized, where design tokens and business logic live, and how to safely customize the storefront, booking flows, or external API integrations.

---

## 1. Architecture Overview

The application is a React + TypeScript + Tailwind CSS v4 frontend served by an Express + Vite backend (`server.ts`, running on port `3000`).

### Frontend Structure (`src/`)
- **`src/index.css`** — Global fonts (`Plus Jakarta Sans`, `Playfair Display`, `JetBrains Mono`), marquee animations, and range slider styling.
- **`src/components/home/`** — Modular, single-responsibility flagship landing page sections:
  - `HeroVideoSection.tsx` — Cinematic CMS video hero, smart catalog search dropdown, and quick service category tiles.
  - `CatalogShowcaseSections.tsx` — Signature Malaysia Packages, Skip-The-Line Attraction Tickets (with GlobalTix live pricing), Contracted Hotels, and Private Transfers.
  - `DestinationsAndGallerySection.tsx` — CMS Package Posters, Malaysia Destinations Explorer, Traveler Memories Gallery, and Social Channels.
- **`src/components/MalaysiaHome.tsx`** — Thin unified responsive composition uniting `src/components/home/*`, `FlightFinderSection`, `PartnerAllianceSection`, `MarketplaceBookingSection`, and `PackageQuickViewModal` (no separate duplicated mobile homepage file).
- **`src/components/Header.tsx`, `Footer.tsx`, `MobileBottomNav.tsx`** — Editorial 3-zone top bar, structured footer with currency selector, and compact mobile bottom bar.
- **`src/components/CatalogBrowser.tsx`, `ProductDetail.tsx`, `CheckoutAndSuccess.tsx`, `TripVoucherCenter.tsx`** — Core customer discovery, product detail, Stripe + GlobalTix checkout, and post-booking voucher flows.
- **`src/components/AdminPortal.tsx`, `ReservationsWorkspace.tsx`, `SupplierApiHub.tsx`, `GlobalTixSyncStatus.tsx`, `EmailTemplateEditor.tsx`, `InvoiceStudioModal.tsx`** — Operations admin workspace.
- **`src/hooks/`** — Reusable state hooks:
  - `useStorefrontData.ts` — Single place where all 9 Firestore collections and merged `globalSettings` are subscribed.
  - `useBrowserGeolocationCurrency.ts` — Auto-detects visitor country and sets initial display currency.
  - `useFirestore.ts` — Firestore real-time collection hook and error boundary helper.
- **`src/lib/`** — Pure domain logic (keep UI components free of pricing/API math):
  - `currency.ts` — Live FX feeds, markup buffers, and multi-currency formatting (`INR`, `MYR`, `SGD`, `USD`, etc.).
  - `pricing.ts` & `supplierPricing.ts` — B2C/B2B markup rules, rounding steps, and deposit/settlement calculators.
  - `globaltixAdapter.ts` — Server-side GlobalTix API Connect v2 client (24h JWT auth, multi-country catalog sync, Reserve+Confirm with rollback, webhooks, cancellation, GT Wallet, and sync telemetry).
  - `invoicePdf.ts` & `mailRouting.ts` — PDF invoice generation and transactional email rendering/routing.

### Backend Structure (`server.ts` & `server/routes/`)
- **`server.ts`** — Express bootstrap, CMS media/photo storage, SMTP email dispatch, and Vite middleware.
- **`server/routes/suppliers.ts`** — All `/api/suppliers/*` and `/api/webhooks/globaltix` routes.
- **`server/routes/stripe.ts`** — `/api/create-stripe-checkout` and `/api/verify-stripe-session`.
- **`server/routes/fxGeo.ts`** — `/api/fx-rate`, `/api/xe-rate`, `/api/geo-currency`, and `/api/reverse-geocode`.
- **`server/routes/seo.ts`** — Dynamic `/robots.txt` and `/sitemap.xml`.

---

## 2. Firestore Collections

All live operational data is persisted in Firebase Firestore (configured via `firebase-applet-config.json`):
- `packages`, `tickets`, `hotels`, `transport` — Bookable Malaysia catalog items.
- `bookings` — Customer and B2B reservations, Stripe payment links/status, and GlobalTix fulfillment fields.
- `agents` — B2B agent accounts, commission tiers, and wallet balances.
- `allotments` — Hotel/package date allotment overrides.
- `flight_inquiries` — Customer flight and custom quote submissions.
- `settings` (doc ID `global`) — Admin CMS settings (logo, hero copy, FX buffers, invoice config, email templates, and `supplierApiConfig`).

---

## 3. Environment Variables (Server-Side Only)

Define secrets in `.env` (see `.env.example` for reference — never commit secrets or expose them in client code):
- `STRIPE_SECRET_KEY` — Enables live Stripe Checkout Sessions and payment verification.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` — Transactional email delivery.
- `GLOBALTIX_API_BASE_URL`, `GLOBALTIX_AGENT_ID`, `GLOBALTIX_USERNAME`, `GLOBALTIX_PASSWORD`, `GLOBALTIX_API_KEY`, `GLOBALTIX_WEBHOOK_SECRET` — Enables Live Production GlobalTix API Connect v2 (Sandbox Test Mode works out of the box without credentials).

---

## 4. Common Customization Tasks

- **Change brand colors or fonts**: Edit the CSS custom properties in `src/index.css`.
- **Edit homepage headlines, pathways, or proof points**: Edit the corresponding small file inside `src/components/storefront/` (or update Hero headline/subtitle from Admin Portal CMS).
- **Add a new backend API route**: Create a new registrar function in `server/routes/<domain>.ts` and mount it inside `server.ts`.
- **Modify ticket markup or currency conversion**: Edit `src/lib/supplierPricing.ts` or `src/lib/currency.ts` (never hardcode rates in components).
- **Verify changes before deploying**: Run `npm run lint` (`tsc --noEmit`) and `npm run build` (`vite build`).

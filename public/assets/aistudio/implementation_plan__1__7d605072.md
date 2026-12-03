# Implementation Plan: Blue Editorial Storefront Redesign, 6-Head Admin Reorganization, Per-Service OTA Selection & Live Sync Audit

## 1. Visual & Storefront Architecture (All Customer Pages & Navigation)

The customer-facing experience will be unified around the clean daylight blue-and-white editorial aesthetic from the reference screenshots across every route and viewport size (mobile-first and responsive up to widescreen desktop):

- **Color & Surface System**:
  - Pure daylight white primary canvas with cool slate-tinted card wells and crisp hairline dividers.
  - Deep navy-ink typography for headings and primary labels, muted slate for metadata, and electric cobalt blue for primary action buttons, active pills, duration badges, and highlight callouts (`Best time: ...`).
  - All pricing figures, durations, and seat counters use tabular numerals for vertical and horizontal alignment.

- **Header & Scroll-Responsive Floating Navigation**:
  - **Initial Load**: Clean top bar showing the brand mark, **"GFK Holidays"** wordmark, a sleek mode pill toggle switching between Tours & Direct Bookings, desktop navigation links + currency switcher, and a streamlined mobile menu trigger.
  - **Scrolled Sticky Pill**: On scroll, transitions smoothly into a compact frosted-white floating pill bar containing `[Logo + Mode Toggle] [Destination quick-jump pill] [Cobalt Sign In pill] [Overflow menu]`, staying compact and lightweight above page content.
  - **Mobile Bottom Navigation**: Updated to match the cobalt-blue active indicator and clean white frosted tray.

- **Hero & Overlapping Stacked Discover Card**:
  - **Mobile View**: Rounded scenic Malaysia hero frame with bold editorial headline (`Malaysia tours, tickets and hotels, booked direct`), crisp supplier value proposition copy, and the overlapping rounded white search card stacked vertically (`Destination or activity`, `Travelling from`, `Trip length`, `Travellers`) ending in a full-width cobalt **"Discover"** button.
  - **Desktop / Tablet View**: Scales cleanly into a balanced widescreen hero composition with generous breathing room and multi-column responsiveness—never locked to a narrow mobile strip.

- **Popular Holiday Destinations Carousel**:
  - Header row with bold navy heading on the left and circular `<` `>` navigation arrows on the right.
  - Portrait rounded photo cards featuring full-bleed scenic imagery, soft bottom gradient scrim, bold white destination name, 1-line attraction highlight, starting price indicator, and a frosted bottom **"View trip >"** pill button that opens filtered trips for that destination.

- **New Tour & Attraction Card System (With Starting Prices & Day Previews)**:
  - **Media Frame**: Rounded `2xl` photo with a top-right circular bookmark/tag button and a bottom-left dark frosted photo gallery trigger button.
  - **Editorial Body**:
    1. Bold navy-ink activity/package title.
    2. Cobalt-blue duration chip (e.g., `3 days`, `Full day`, `4 hours`) paired inline with category and state/location metadata.
    3. Map-pin summary line and clearly legible starting price (`From ...` per person / per vehicle / per night).
    4. Cobalt highlight tip (`Best time: Mornings are cooler` or custom admin tip).
    5. Interactive **`Plan a trip: [Day 1] [Day 2] [Day 3]`** selector chips on multi-day tours—tapping a day chip reveals a compact inline preview of that day's itinerary directly on the card, or lets travelers jump straight to that day on the product page.

- **Inner Storefront Pages Unified**:
  - Catalog Browser, Product Detail & Booking Bar, OTA Marketplace Hub, Multi-Step Checkout & Payment Flow, My Bookings & E-Voucher Center, Help Center & Support, and Footer all adopt the exact same daylight blue-and-white palette, typography scale, rounded card geometry, and crisp mobile/desktop spacing.

---

## 2. Admin Portal Reorganization: Six Grouped Heads + Inner Sub-Tabs

The fragmented 19-item flat left sidebar will be streamlined into **6 clean primary sidebar heads**, each revealing an organized horizontal **inner sub-tab strip** at the top of the main workspace:

```
┌──────────────────────────────────┬───────────────────────────────────────────────┐
│ GFK ADMIN SIDEBAR (6 HEADS)      │ INNER SUB-TABS (Shown inside active group)    │
├──────────────────────────────────┼───────────────────────────────────────────────┤
│ 1. Bookings & Support            │ Reservations | Flight Inquiries | Help Center   │
│ 2. Services & Inventory          │ Packages | Tickets | Hotels | Transfers | Slots│
│ 3. Website & Brand CMS           │ Logo & Hero | Highlights & Media | Copy & Lang│
│                                  │ | Customer Reviews | SEO & Keywords           │
│ 4. OTAs & Supplier Integrations  │ OTA Marketplaces | Supplier API | Sync Status │
│ 5. Finance, FX & Payments        │ Accounts & Invoices | FX Buffer | Cards | B2B │
│ 6. Communications & Access       │ Emails & Layouts | Account Management & 2FA   │
└──────────────────────────────────┴───────────────────────────────────────────────┘
```

- **Permission Compatibility**: Staff role permissions (Super Admin, Operations, Accounts, Catalog) automatically map to the 6 heads and only render sub-tabs each staff member is authorized to access.
- **Live Notification Counters**: Pending Flight Inquiries, Fallback Ops Tickets, and Pending Reviews surface cleanly as badges on both the parent sidebar head and the specific inner sub-tab.

---

## 3. Individual + Select-All OTA Selection Per Service

Every bookable service in the guided Admin Product Wizard (Packages, Attraction Tickets, Hotels, and Transport Routes) receives a dedicated **OTA Distribution** section:

- **Per-Service Granular Control**:
  - Master **"Select All OTAs"** toggle to enable or clear all partner platforms in one click.
  - Individual checkboxes for **`GetYourGuide`**, **`Viator`**, **`TripAdvisor`**, **`Klook`**, and **`Trip.com`**, each with an optional direct product listing URL input (falling back to a verified search link on that OTA if left blank).
  - Supports **0, 1, multiple, or all** OTAs per product—stored per record so one activity's OTA selections never affect or overwrite any other service.
- **Live Website Reflection**:
  - **Product Detail Page**: Displays **"Also verified on"** clickable OTA badges **only for the OTAs selected on that product** (if none are selected, no OTA badge strip appears).
  - **OTA Marketplace Hub**: Each OTA platform card dynamically counts and lists only the services assigned to that specific OTA, allowing visitors to inspect verified listings per platform alongside direct GFK pricing.

---

## 4. Admin ↔ Live Website Connection Audit

| Audit Direction | Changes Being Made |
|---|---|
| **Prune Unused / Disconnected Admin Controls** | Remove disabled cinema broadcast reel style/timer/HUD/ambient-video controls, duplicate hotel/flight logo sections that were hidden from the live page, redundant hero headline aliases, duplicate voucher-display toggles, and the coarse ticket-only `marketplaceEnabled` checkbox inside Locations (replaced by the explicit per-OTA selector). |
| **Connect Live Website Elements to Admin** | **1. Popular Holiday Destinations (`destinationSpotlights`)**: Move off hardcoded cards into Admin *Highlights & Media* with photo upload, tagline, filter target, and starting price.<br>**2. Tour Card `Best time` Tip & Day Plan Previews**: Add optional `Best time` note inside the product wizard and bind day-by-day preview chips on home cards directly to each product's itinerary.<br>**3. Footer Contact Fix**: Fix the broken Footer phone field lookup so live Admin Support Phone & WhatsApp numbers appear accurately, and connect the Footer HQ office address to Admin company settings.<br>**4. Header Pill & Discover Copy**: Connect header mode toggle labels, destination quick-jump text, and Discover card labels to Admin *Site Copy & Languages*.<br>**5. Partner Marquee & Logos**: Consolidate all live partner logo management cleanly into one unified section under *OTAs & Supplier Integrations* / *Highlights & Media*. |
| **Preserve Active Connections** | Maintain live synchronization for reservations, flight inquiries, Help Center articles & support tickets, SMTP email routing, GlobalTix v2 sync & ledger, currency FX buffer, Stripe/sandbox payments, customer OTP & e-vouchers, and B2B agent wallets. |

---

## 5. Schema, Rules & End-to-End Sync Verification

1. **Data Schema & Security Rules Alignment**:
   - Extend catalog entity schemas (`packages`, `tickets`, `hotels`, `transport`) with `listedOtas`, `tripcomUrl`, and `bestTime`.
   - Extend global settings schema with `destinationSpotlights` and `companyAddress` overrides, keeping Firestore security rules, backend CMS routes, and seed fallback defaults aligned.
   - Ensure uploaded product photos retain explicit size/format safeguards, independent per-service binding, delete, and drag/reorder capabilities verified earlier.
2. **Build & Runtime Quality Checks**:
   - Full TypeScript type verification, linting, production bundling, and server restart.
   - End-to-end live sync check confirming that changes made inside the reorganized 6-head Admin Portal (adding/editing a service, toggling specific OTAs, uploading photos, editing destination spotlights, updating Help Center phone/WhatsApp, and editing site copy) propagate immediately across backend storage, Firestore, and all redesigned customer views on both mobile and desktop viewports.

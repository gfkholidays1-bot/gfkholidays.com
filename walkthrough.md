# Security Summary

This walkthrough covers the security hardening, session isolation, cross-browser voice input, mobile compatibility, and self-learning trip builder updates applied across the GFK Holidays website and backend.

- **Strict Admin & Customer Session Isolation**: Admin authentication (`isveenkaur07@gmail.com`) now runs in an isolated session-only Firebase instance (`browserSessionPersistence`) separate from the public website. Storefront sessions automatically reject or sign out any lingering primary admin session on existing devices, remove admin bypasses from private booking lookups and checkout, and block the admin email from customer login or OTP flows both in the browser and on the server.
- **Blank Guest Checkout with Email OTP Enforcement**: Checkout always starts blank on Step 1 for visitors and requires a 6-digit email verification code before completing a booking. The server rejects unauthenticated booking submissions that lack a valid email verification or customer session token, validates submitted fields through explicit allowlists rather than raw payload spreads, and recalculates order totals directly from server catalog prices.
- **Browser Microphone & Security Headers**: Response headers on both Express and Netlify allow first-party microphone access (`microphone=(self)`), paired with synchronous tap-gesture speech activation for mobile Safari/Chrome and an on-screen 16px keyboard dictation fallback when browsers restrict live speech APIs.
- **Zero External AI & Clean Production Dependencies**: Removed the external AI SDK completely and moved the trip builder to a self-learning catalog and Firestore signals engine. Production dependencies were updated and overridden so `npm audit --omit=dev` reports zero vulnerabilities, and all blocking browser `alert()` dialogs were replaced with inline status banners.

## PoC Verification

Live verification checks ran against the compiled application and local server on port 3000:

1. **Production Dependency Audit (`npm audit --omit=dev`)**:
   - **Result**: `found 0 vulnerabilities` (with `firebase@13.4.0`, `websocket-driver@0.8.3`, and `@grpc/grpc-js@1.14.7` resolved via overrides, and `@google/genai` removed).
2. **Type Check & Production Build (`tsc --noEmit` & Vite build)**:
   - **Result**: Compiled and passed linting cleanly with zero errors.
3. **Security Headers (`HEAD /`)**:
   - **Result**: Verified `Permissions-Policy: camera=(), microphone=(self), geolocation=(self), payment=(self)`, `Content-Security-Policy`, and `X-Content-Type-Options: nosniff`.
4. **Unverified Guest Booking Rejection (`POST /api/cms/bookings` with valid CSRF token, no OTP proof)**:
   - **Result**: Returned `HTTP 401` (`EMAIL_VERIFICATION_REQUIRED`).
5. **Admin Email Isolation in Storefront OTP (`POST /api/auth/otp/send` with `isveenkaur07@gmail.com`)**:
   - **Result**: Returned `HTTP 403` (`ADMIN_ACCOUNT_ISOLATED`).
6. **Price Tampering Rejection (`POST /api/create-stripe-checkout` with `amountPayable: 1`)**:
   - **Result**: Rejected with `PRICE_MISMATCH` (`authoritativeAmount: 4420 MYR`).
7. **Always-Build Trip Architect (`POST /api/ai/search-and-build`)**:
   - **Result**: Returned `ok: true`, `engineMode: "catalog"`, `resultOrder: "architect_first"`, 4 assembled custom components, and incremented persistent learning signals (`signalsLearned: 36`).

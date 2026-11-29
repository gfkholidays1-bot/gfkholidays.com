/**
 * Central Feature Flags for GFK Holidays Platform.
 *
 * B2B Agent Mode Architecture Note (for future developers):
 * ---------------------------------------------------------
 * The platform currently operates as a pure B2C storefront (`B2B_AGENTS_ENABLED = false`).
 * All underlying B2B Travel Agent modules remain cleanly preserved and typed:
 *   - Component: `src/components/AgentPortal.tsx`
 *   - Data & Types: `Agent` in `src/types.ts`, `INITIAL_AGENTS` in `src/data.ts`
 *   - Wholesale Pricing Engine: `src/lib/supplierPricing.ts` (`b2bMarkupPercent`, `b2bSellMyr`)
 *   - Auth Modal B2B Flows: `src/components/AuthModal.tsx` (`role === 'agent'`)
 *   - Admin Management Tab: `activeTab === 'agents'` in `src/components/AdminPortal.tsx`
 *   - Backend Login Endpoint: `POST /api/auth/agent-login` in `server/lib/adminAuth.ts`
 *
 * To re-enable B2B Agents in the future without refactoring:
 *   Option 1: Set `VITE_ENABLE_B2B_AGENTS=true` in your environment variables and rebuild.
 *   Option 2: Change `DEFAULT_B2B_AGENTS_ENABLED` below to `true`.
 */

const metaEnv =
  (typeof import.meta !== 'undefined' ? (import.meta as Record<string, any>).env : null) || {};

const DEFAULT_B2B_AGENTS_ENABLED = false;

export const FEATURES = {
  B2B_AGENTS_ENABLED:
    metaEnv.VITE_ENABLE_B2B_AGENTS === 'true' ? true : DEFAULT_B2B_AGENTS_ENABLED
} as const;

export interface PolicySectionSpec {
  id: string;
  title: string;
  label: string;
  points: string[];
}

export const GFK_MASTER_POLICY_SUMMARY =
  'All paid bookings with GFK Holidays Sdn Bhd are final and non-cancellable. 30% deposit applies only to Complete Holiday Packages. Instant e-vouchers apply on eligible tickets (designated 15/30-day open passes may be transferred/resold unused). Approved exceptions settle via 100% GFK Travel Credit or post-card settlement clearance (up to 30 days).';

export const ACTIVITY_TC_PRESETS: { label: string; text: string }[] = [
  {
    label: 'Strict No-Cancellation',
    text: 'Strict No-Cancellation Policy once paid (100% Full Payment or Bank Transfer only). Booking is final and non-refundable upon confirmation.'
  },
  {
    label: '15d Open + Transferable',
    text: 'Strict No-Cancellation Policy once paid. Instant E-Voucher issued upon payment with 15-day open validity. Unused, unscanned pass may be transferred or resold privately prior to gate scan.'
  },
  {
    label: '30d Open + Transferable',
    text: 'Strict No-Cancellation Policy once paid. Instant E-Voucher issued upon payment with 30-day open validity. Unused, unscanned QR pass may be transferred or resold privately prior to gate scan.'
  },
  {
    label: 'Fixed Date Non-Transferable',
    text: 'Strict No-Cancellation Policy once paid. Valid strictly for the selected date/time slot; fixed-date passes are non-transferable and non-refundable.'
  },
  {
    label: 'Availability Check First',
    text: 'Availability is verified directly with the supplier/property BEFORE payment (RM 0 charged upfront). Strict No-Cancellation Policy applies once the confirmed payment link is settled.'
  },
  {
    label: 'Package 30% Deposit',
    text: 'Strict No-Cancellation Policy once payment is completed. Complete Holiday Package eligible for 30% Booking Deposit online (70% balance due 7 days prior to arrival).'
  }
];

export function getGfkUniversalTermsSections(opts?: {
  stripeFeePercent?: number;
  stripePayoutWaitDays?: number;
}): PolicySectionSpec[] {
  const stripeFeePct = opts?.stripeFeePercent ?? 8;
  const waitDays = opts?.stripePayoutWaitDays ?? 30;

  return [
    {
      id: 'strict-no-cancellation',
      title: '1. Final Sale & Strict No-Cancellation Policy',
      label: 'All Services',
      points: [
        'Unlike aggregators offering 24-hour free cancellations (e.g. Viator or GetYourGuide), all paid bookings across packages, attraction tickets, hotels, transfers, and cruises are final and non-cancellable once settled.',
        'Supplier tickets, hotel rooms, and chauffeur vehicles are committed in Malaysia upon payment; no voluntary cash cancellations or no-show refunds apply.'
      ]
    },
    {
      id: 'payment-plans',
      title: '2. Partial Deposit (Packages Only) vs. Full Settlement',
      label: 'Payment Rules',
      points: [
        '30% Booking Deposit applies strictly to Complete Multi-Day Holiday Packages (pkg-*); remaining 70% balance is due 7 days before arrival.',
        'Activities, attraction tickets, transfers, cruises, and verified hotels require 100% Full Payment (Credit / Debit Card) or direct Bank Transfer (waives card & FX fees).'
      ]
    },
    {
      id: 'attraction-tickets-vouchers',
      title: '3. Attraction Tickets, Open Validity & Private Resale',
      label: 'Tickets & Passes',
      points: [
        'Instant E-Vouchers issue immediately upon online card payment on eligible passes. Unscheduled or timed slots verify availability first at RM 0 upfront.',
        'Designated open-date tickets remain valid for 15 or 30 days as stated on your voucher and may be transferred or resold privately while unused and unscanned. Fixed-date/timed passes are non-transferable.'
      ]
    },
    {
      id: 'hotels-availability-first',
      title: '4. Hotels & Verification-First Bookings (RM 0 Upfront)',
      label: 'Availability First',
      points: [
        'Hotels and verification-first activities charge RM 0 at inquiry while our Kuala Lumpur desk confirms live room/slot inventory.',
        'Once approved under My Trips, 100% online payment or Bank Transfer confirms your voucher. Malaysian Tourism Tax (RM 10/room/night for foreign passports) is collected at hotel check-in.'
      ]
    },
    {
      id: 'stripe-payout-refund-procedure',
      title: `5. Cross-Border Card & FX Fee (${stripeFeePct}%) & ${waitDays}-Day Settlement Safeguard`,
      label: 'Settlement & Credits',
      points: [
        `Online card payments settle into GFK Holidays Sdn Bhd (Malaysia) and include ${stripeFeePct}% cross-border card processing & FX recovery (automatically waived on direct Bank Transfer).`,
        `For approved supplier-forced exceptions only: choose instant 100% GFK Travel Credit (valid 180 days, zero deduction) OR bank refund strictly AFTER card settlement clears in Malaysia (~${waitDays} calendar days, net of non-recoverable ${stripeFeePct}% card/FX charges).`
      ]
    }
  ];
}

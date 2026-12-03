import React, { useEffect, useMemo, useRef, useState } from 'react';
import { loadStripe, type Stripe } from '@stripe/stripe-js';
import {
  Elements,
  PaymentElement,
  useElements,
  useStripe
} from '@stripe/react-stripe-js';
import {
  AlertTriangle,
  CreditCard,
  Lock,
  RefreshCw,
  ShieldCheck
} from 'lucide-react';
import { apiFetch, ensureCsrfToken, getCsrfHeaders } from '../lib/csrf';
import { formatCurrencyValue, type SupportedCurrency } from '../lib/currency';

export interface EmbeddedCardIntentRequest {
  bookingId: string;
  invoiceNumber?: string;
  title: string;
  currency: SupportedCurrency;
  amountPayable: number;
  amountMyr: number;
  totalTripMyr: number;
  balanceDueMyr: number;
  paymentPlan: 'full' | 'deposit_30';
  customerEmail: string;
  customerName: string;
  customerPhone?: string;
  pax?: number;
  adults?: number;
  children?: number;
  nights?: number;
  rooms?: number;
  originCountry?: string;
  hotelTierId?: string;
  transportChoiceId?: string;
  addonSelections?: any[];
  promoCode?: string;
  date?: string;
  itemId?: string;
  timeSlot?: string;
  optionName?: string;
  allotmentId?: string;
  holdId?: string;
  holdToken?: string;
}

export interface EmbeddedCardPaymentSuccess {
  paymentIntentId: string;
  paymentMode: 'sandbox' | 'live';
  bookingId: string;
  invoiceNumber?: string;
  amountPaid: number;
  amountMyr?: number;
  currency: string;
  paymentPlan: string;
  cancelToken?: string;
}

interface EmbeddedCardPaymentFormProps {
  intentRequest: EmbeddedCardIntentRequest;
  disabled?: boolean;
  disabledLabel?: string;
  submitLabel: string;
  onBeforeConfirm?: () => string | null;
  onPaymentSucceeded: (result: EmbeddedCardPaymentSuccess) => Promise<void> | void;
  onFallbackToBankTransfer?: () => void;
  onHoldExpiredOrBounced?: (message: string) => void;
}

interface PaymentGatewayPublicConfig {
  configured: boolean;
  mode: 'sandbox' | 'live' | 'unconfigured';
  keyMismatch?: boolean;
  publishableKey: string;
}

let cachedStripeKey = '';
let cachedStripePromise: Promise<Stripe | null> | null = null;

function getStripeInstance(publishableKey: string): Promise<Stripe | null> {
  if (!publishableKey) return Promise.resolve(null);
  if (cachedStripePromise && cachedStripeKey === publishableKey) {
    return cachedStripePromise;
  }
  cachedStripeKey = publishableKey;
  cachedStripePromise = loadStripe(publishableKey);
  return cachedStripePromise;
}

interface InnerCardFormProps {
  bookingId: string;
  invoiceNumber?: string;
  paymentIntentId: string;
  paymentMode: 'sandbox' | 'live';
  cancelToken?: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  holdId?: string;
  holdToken?: string;
  disabled?: boolean;
  disabledLabel?: string;
  submitLabel: string;
  onBeforeConfirm?: () => string | null;
  onPaymentSucceeded: (result: EmbeddedCardPaymentSuccess) => Promise<void> | void;
  onHoldExpiredOrBounced?: (message: string) => void;
}

const InnerCardConfirmForm: React.FC<InnerCardFormProps> = ({
  bookingId,
  invoiceNumber,
  paymentIntentId,
  paymentMode,
  cancelToken,
  customerName,
  customerEmail,
  customerPhone,
  holdId,
  holdToken,
  disabled = false,
  disabledLabel,
  submitLabel,
  onBeforeConfirm,
  onPaymentSucceeded,
  onHoldExpiredOrBounced
}) => {
  const stripe = useStripe();
  const elements = useElements();
  const [elementReady, setElementReady] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [cardError, setCardError] = useState('');

  const handleConfirmClick = async () => {
    setCardError('');

    if (onBeforeConfirm) {
      const preCheckErr = onBeforeConfirm();
      if (preCheckErr) {
        setCardError(preCheckErr);
        return;
      }
    }

    if (!stripe || !elements) {
      setCardError('Card entry form is still initializing. Please wait a moment.');
      return;
    }

    setProcessing(true);
    try {
      const { error, paymentIntent } = await stripe.confirmPayment({
        elements,
        confirmParams: {
          receipt_email: customerEmail || undefined,
          payment_method_data: {
            billing_details: {
              name: customerName || undefined,
              email: customerEmail || undefined,
              phone: customerPhone || undefined
            }
          }
        },
        redirect: 'if_required'
      });

      if (error) {
        const cleanMsg = String(error.message || 'Your card could not be authorized.')
          .replace(/stripe/gi, 'the payment gateway');
        setCardError(cleanMsg);
        return;
      }

      if (!paymentIntent || paymentIntent.status !== 'succeeded') {
        const statusText = paymentIntent?.status || 'incomplete';
        if (statusText === 'processing') {
          setCardError(
            'Your card issuer is still confirming this transaction. Please wait a moment before retrying.'
          );
        } else {
          setCardError(
            'Card authorization was not completed. Please verify your card details or try another card.'
          );
        }
        return;
      }

      // Server-authoritative confirmation & inventory commit
      await ensureCsrfToken();
      const verifyRes = await apiFetch('/api/payments/confirm-intent', {
        method: 'POST',
        credentials: 'include',
        headers: getCsrfHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          paymentIntentId: paymentIntent.id || paymentIntentId,
          bookingId,
          holdId,
          holdToken
        })
      });

      const verifyData = await verifyRes.json().catch(() => ({}));
      if (verifyRes.status === 409 && verifyData?.bounced) {
        const msg =
          verifyData?.error ||
          'Another traveler claimed the last spot moments earlier. Your card charge was automatically refunded.';
        setCardError(msg);
        onHoldExpiredOrBounced?.(msg);
        return;
      }

      if (!verifyRes.ok || !verifyData?.paid) {
        setCardError(
          verifyData?.error ||
            'Card authorization succeeded, but final invoice verification could not complete. Please contact support with your booking reference.'
        );
        return;
      }

      await onPaymentSucceeded({
        paymentIntentId: String(verifyData.paymentIntentId || paymentIntent.id || paymentIntentId),
        paymentMode: verifyData.paymentMode === 'live' ? 'live' : paymentMode,
        bookingId,
        invoiceNumber: verifyData.invoiceNumber || invoiceNumber,
        amountPaid: Number(verifyData.amountTotal) || 0,
        amountMyr: verifyData.amountMyr ? Number(verifyData.amountMyr) : undefined,
        currency: String(verifyData.currency || 'MYR').toUpperCase(),
        paymentPlan: String(verifyData.paymentPlan || 'full'),
        cancelToken
      });
    } catch (err: any) {
      const msg = String(err?.message || 'Unable to process card payment right now.').replace(
        /stripe/gi,
        'the payment gateway'
      );
      setCardError(msg);
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="space-y-3.5">
      <div className="rounded-xl border border-zinc-200 bg-white p-3.5 sm:p-4">
        <PaymentElement
          onReady={() => setElementReady(true)}
          options={{
            layout: 'tabs',
            wallets: {
              applePay: 'never',
              googlePay: 'never',
              link: 'never'
            },
            fields: {
              billingDetails: {
                name: 'never',
                email: 'never',
                phone: 'never'
              }
            }
          }}
        />
      </div>

      {cardError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          <span className="leading-relaxed">{cardError}</span>
        </div>
      )}

      <button
        type="button"
        disabled={disabled || processing || !elementReady}
        onClick={handleConfirmClick}
        className="w-full bg-emerald-700 hover:bg-emerald-800 disabled:bg-zinc-400 text-white py-3.5 px-5 rounded-xl font-extrabold text-sm shadow-sm transition-colors flex justify-center items-center gap-2 cursor-pointer disabled:cursor-not-allowed min-h-[48px]"
      >
        {processing ? (
          <>
            <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
            <span>Authorizing Card &amp; Issuing Invoice...</span>
          </>
        ) : (
          <>
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>{disabled && disabledLabel ? disabledLabel : submitLabel}</span>
          </>
        )}
      </button>

      <p className="text-[11px] text-zinc-500 text-center flex items-center justify-center gap-1.5">
        <Lock className="w-3 h-3 text-emerald-700 shrink-0" />
        <span>256-bit encrypted card authorization · Exact tax-inclusive invoice total</span>
      </p>
    </div>
  );
};

export const EmbeddedCardPaymentForm: React.FC<EmbeddedCardPaymentFormProps> = ({
  intentRequest,
  disabled = false,
  disabledLabel,
  submitLabel,
  onBeforeConfirm,
  onPaymentSucceeded,
  onFallbackToBankTransfer,
  onHoldExpiredOrBounced
}) => {
  const [gatewayConfig, setGatewayConfig] = useState<PaymentGatewayPublicConfig | null>(null);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [loadingIntent, setLoadingIntent] = useState(false);
  const [intentError, setIntentError] = useState('');
  const [intentState, setIntentState] = useState<{
    clientSecret: string;
    paymentIntentId: string;
    paymentMode: 'sandbox' | 'live';
    cancelToken?: string;
    amountPayable: number;
    currency: SupportedCurrency;
    invoiceNumber?: string;
  } | null>(null);
  const [retryCounter, setRetryCounter] = useState(0);

  const reqRef = useRef(intentRequest);
  reqRef.current = intentRequest;

  const onHoldExpiredRef = useRef(onHoldExpiredOrBounced);
  onHoldExpiredRef.current = onHoldExpiredOrBounced;

  const lastRequestedKeyRef = useRef<string>('');

  // 1. Load public gateway config (safe publishable key + mode)
  useEffect(() => {
    let active = true;
    setLoadingConfig(true);
    apiFetch('/api/payments/config')
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        setGatewayConfig({
          configured: Boolean(data?.configured && data?.publishableKey),
          mode: data?.mode === 'live' ? 'live' : data?.mode === 'sandbox' ? 'sandbox' : 'unconfigured',
          keyMismatch: Boolean(data?.keyMismatch),
          publishableKey: String(data?.publishableKey || '')
        });
      })
      .catch(() => {
        if (!active) return;
        setGatewayConfig({
          configured: false,
          mode: 'unconfigured',
          publishableKey: ''
        });
      })
      .finally(() => {
        if (active) setLoadingConfig(false);
      });
    return () => {
      active = false;
    };
  }, [retryCounter]);

  const roundedAmountMyr = Math.round(Number(intentRequest.amountMyr) || 0);

  // Stable key that determines when a fresh PaymentIntent must be created for the exact invoice total
  const intentKey = useMemo(
    () =>
      [
        intentRequest.bookingId,
        intentRequest.currency,
        intentRequest.paymentPlan,
        roundedAmountMyr,
        intentRequest.promoCode || '',
        intentRequest.itemId || '',
        intentRequest.optionName || '',
        intentRequest.date || '',
        intentRequest.pax || 1,
        retryCounter
      ].join('|'),
    [
      intentRequest.bookingId,
      intentRequest.currency,
      intentRequest.paymentPlan,
      roundedAmountMyr,
      intentRequest.promoCode,
      intentRequest.itemId,
      intentRequest.optionName,
      intentRequest.date,
      intentRequest.pax,
      retryCounter
    ]
  );

  // 2. Create server-authoritative PaymentIntent ONCE per unique intentKey
  useEffect(() => {
    if (!gatewayConfig?.configured) return;
    if (lastRequestedKeyRef.current === intentKey) return;
    lastRequestedKeyRef.current = intentKey;

    let cancelled = false;
    let completed = false;

    const createIntent = async () => {
      setLoadingIntent(true);
      setIntentError('');
      try {
        await ensureCsrfToken();
        const payload = reqRef.current;
        const res = await apiFetch('/api/payments/create-intent', {
          method: 'POST',
          credentials: 'include',
          headers: getCsrfHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(payload)
        });

        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        completed = true;

        if (res.status === 410 || res.status === 409) {
          const msg =
            data?.error || 'Your 5-minute reservation timer expired. Please refresh to continue.';
          setIntentError(msg);
          onHoldExpiredRef.current?.(msg);
          return;
        }

        if (data?.configured === false) {
          setGatewayConfig({
            configured: false,
            mode: 'unconfigured',
            keyMismatch: Boolean(data?.keyMismatch),
            publishableKey: ''
          });
          return;
        }

        if (!res.ok || !data?.clientSecret || !data?.paymentIntentId) {
          setIntentError(
            String(data?.error || 'Unable to prepare secure card payment form.').replace(
              /stripe/gi,
              'payment gateway'
            )
          );
          return;
        }

        setIntentState({
          clientSecret: String(data.clientSecret),
          paymentIntentId: String(data.paymentIntentId),
          paymentMode: data.mode === 'live' ? 'live' : 'sandbox',
          cancelToken: data.cancelToken,
          amountPayable: Number(data.amountPayable) || payload.amountPayable,
          currency: (String(data.currency || payload.currency).toUpperCase() as SupportedCurrency),
          invoiceNumber: data.invoiceNumber || payload.invoiceNumber
        });
      } catch {
        if (!cancelled) {
          completed = true;
          setIntentError('Network error while initializing card checkout. Please retry.');
        }
      } finally {
        if (!cancelled) setLoadingIntent(false);
      }
    };

    createIntent();
    return () => {
      cancelled = true;
      if (!completed && lastRequestedKeyRef.current === intentKey) {
        lastRequestedKeyRef.current = '';
      }
    };
  }, [gatewayConfig?.configured, intentKey]);

  const stripePromise = useMemo(
    () => (gatewayConfig?.publishableKey ? getStripeInstance(gatewayConfig.publishableKey) : null),
    [gatewayConfig?.publishableKey]
  );

  if (loadingConfig) {
    return (
      <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-5 flex items-center justify-center gap-2.5 text-xs font-semibold text-zinc-600">
        <RefreshCw className="w-4 h-4 animate-spin text-emerald-700" />
        <span>Preparing encrypted card checkout...</span>
      </div>
    );
  }

  if (!gatewayConfig?.configured) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 space-y-3">
        <div className="flex items-start gap-2.5">
          <CreditCard className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs text-amber-950">
            <p className="font-extrabold">Online Card Checkout Unavailable Right Now</p>
            <p className="text-amber-900 leading-relaxed">
              Direct card authorization is not active on this environment yet. You can lock in this exact reservation immediately with 0% processing fee via Bank Transfer, or retry once card payments are enabled.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onFallbackToBankTransfer && (
            <button
              type="button"
              onClick={onFallbackToBankTransfer}
              className="px-3.5 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-bold cursor-pointer"
            >
              Switch to 0%-Fee Bank Transfer
            </button>
          )}
          <button
            type="button"
            onClick={() => setRetryCounter((c) => c + 1)}
            className="px-3 py-2 rounded-xl bg-white hover:bg-amber-100 border border-amber-300 text-amber-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry Card Form</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-zinc-200 bg-zinc-50/70 p-4 space-y-3.5">
      {/* White-Label Card Header (Zero Processor Branding) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
            <CreditCard className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs font-extrabold text-zinc-950 leading-tight">
              Credit / Debit Card Details
            </p>
            <p className="text-[11px] text-zinc-500 leading-tight tabular-nums">
              Invoice Charge:{' '}
              <strong className="text-zinc-900">
                {formatCurrencyValue(
                  intentState?.amountPayable ?? intentRequest.amountPayable,
                  intentState?.currency ?? intentRequest.currency,
                  true
                )}
              </strong>{' '}
              (all taxes included)
            </p>
          </div>
        </div>

        {/* Clean Monochrome Card Network Marks */}
        <div className="flex items-center gap-1.5" aria-label="Accepted card networks">
          <span className="px-2 py-0.5 rounded-md border border-zinc-200 bg-white text-[10px] font-black tracking-wider text-zinc-700">
            VISA
          </span>
          <span className="px-2 py-0.5 rounded-md border border-zinc-200 bg-white text-[10px] font-black tracking-wider text-zinc-700">
            MASTERCARD
          </span>
          <span className="px-2 py-0.5 rounded-md border border-zinc-200 bg-white text-[10px] font-black tracking-wider text-zinc-700">
            AMEX
          </span>
        </div>
      </div>

      {loadingIntent && (
        <div className="rounded-xl border border-zinc-200 bg-white p-5 flex items-center justify-center gap-2 text-xs font-semibold text-zinc-600">
          <RefreshCw className="w-4 h-4 animate-spin text-emerald-700" />
          <span>Locking exact invoice total...</span>
        </div>
      )}

      {!loadingIntent && intentError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 space-y-2.5 text-xs text-rose-900">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span className="font-semibold leading-relaxed">{intentError}</span>
          </div>
          <button
            type="button"
            onClick={() => setRetryCounter((c) => c + 1)}
            className="px-3 py-1.5 rounded-lg bg-white hover:bg-rose-100 border border-rose-300 text-rose-900 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Reload Card Form</span>
          </button>
        </div>
      )}

      {!loadingIntent && !intentError && intentState?.clientSecret && stripePromise && (
        <Elements
          key={intentState.clientSecret}
          stripe={stripePromise}
          options={{
            clientSecret: intentState.clientSecret,
            appearance: {
              theme: 'stripe',
              variables: {
                colorPrimary: '#047857',
                colorBackground: '#ffffff',
                colorText: '#09090b',
                colorDanger: '#e11d48',
                fontFamily: '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif',
                spacingUnit: '4px',
                borderRadius: '10px'
              },
              rules: {
                '.Input': {
                  border: '1px solid #d4d4d8',
                  boxShadow: 'none',
                  paddingTop: '10px',
                  paddingBottom: '10px'
                },
                '.Input:focus': {
                  border: '1px solid #047857',
                  boxShadow: '0 0 0 2px rgba(4, 120, 87, 0.15)'
                },
                '.Label': {
                  fontSize: '12px',
                  fontWeight: '600',
                  color: '#3f3f46'
                }
              }
            }
          }}
        >
          <InnerCardConfirmForm
            bookingId={intentRequest.bookingId}
            invoiceNumber={intentState.invoiceNumber}
            paymentIntentId={intentState.paymentIntentId}
            paymentMode={intentState.paymentMode}
            cancelToken={intentState.cancelToken}
            customerName={intentRequest.customerName}
            customerEmail={intentRequest.customerEmail}
            customerPhone={intentRequest.customerPhone}
            holdId={intentRequest.holdId}
            holdToken={intentRequest.holdToken}
            disabled={disabled}
            disabledLabel={disabledLabel}
            submitLabel={submitLabel}
            onBeforeConfirm={onBeforeConfirm}
            onPaymentSucceeded={onPaymentSucceeded}
            onHoldExpiredOrBounced={onHoldExpiredOrBounced}
          />
        </Elements>
      )}
    </div>
  );
};

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  CreditCard,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Webhook
} from 'lucide-react';
import { apiFetch, ensureCsrfToken, getCsrfHeaders } from '../lib/csrf';

interface PaymentGatewayStatusResponse {
  ok: boolean;
  configured: boolean;
  mode: 'sandbox' | 'live' | 'unconfigured';
  keyMismatch: boolean;
  checks: {
    secretKey: { configured: boolean; mode: string; preview: string };
    publishableKey: { configured: boolean; mode: string; preview: string };
    webhookSecret: { configured: boolean; preview: string };
  };
  webhookEndpointUrl: string;
  requiredWebhookEvents: string[];
  supportedCurrencies: string[];
  recentPaymentsCount: number;
  lastPaymentAt: string | null;
}

interface ConnectionTestResult {
  ok: boolean;
  connected: boolean;
  mode?: 'sandbox' | 'live' | 'unconfigured';
  livemode?: boolean;
  publishableKeyReady?: boolean;
  keyMismatch?: boolean;
  currencies?: string[];
  latencyMs?: number;
  checkedAt?: string;
  error?: string;
}

interface AdminPaymentGatewayPanelProps {
  showToast: (msg: string) => void;
}

const TEST_CARDS = [
  {
    label: 'Instant Card Approval (Standard)',
    number: '4242 4242 4242 4242',
    expiry: '12 / 29',
    cvc: '424',
    behavior: 'Succeeds immediately & marks GFK invoice PAID & SETTLED'
  },
  {
    label: '3D Secure / Bank OTP Challenge (India / Malaysia)',
    number: '4000 0027 6000 3184',
    expiry: '12 / 29',
    cvc: '123',
    behavior: 'Opens inline 3DS authentication modal, then settles booking'
  },
  {
    label: 'Card Declined (Insufficient Funds Test)',
    number: '4000 0000 0000 9995',
    expiry: '12 / 29',
    cvc: '123',
    behavior: 'Tests calm inline error recovery without losing traveler details'
  }
];

export const AdminPaymentGatewayPanel: React.FC<AdminPaymentGatewayPanelProps> = ({
  showToast
}) => {
  const [status, setStatus] = useState<PaymentGatewayStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/admin/payments/status', {
        credentials: 'include'
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setStatus(data);
      }
    } catch {
      // Keep previous status if offline
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      await ensureCsrfToken();
      const res = await apiFetch('/api/admin/payments/test-connection', {
        method: 'POST',
        credentials: 'include',
        headers: getCsrfHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({})
      });
      const data: ConnectionTestResult = await res.json().catch(() => ({
        ok: false,
        connected: false,
        error: 'Unable to parse server response.'
      }));
      setTestResult(data);
      if (data.connected) {
        showToast(
          `Stripe ${data.livemode ? 'Live' : 'Sandbox'} API connected (${data.latencyMs || 0} ms)!`
        );
      } else {
        showToast(data.error || 'Connection test failed.');
      }
      await loadStatus();
    } catch {
      setTestResult({
        ok: false,
        connected: false,
        error: 'Network error while reaching backend test endpoint.'
      });
    } finally {
      setTesting(false);
    }
  };

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      showToast(`Copied ${label}`);
    } catch {
      showToast(`Could not copy ${label}`);
    }
  };

  const modeBadge = !status
    ? { text: 'Checking...', cls: 'bg-zinc-100 text-zinc-700 border-zinc-200' }
    : status.keyMismatch
    ? { text: 'Key Mismatch Detected', cls: 'bg-rose-50 text-rose-800 border-rose-200' }
    : status.configured && status.mode === 'sandbox'
    ? { text: 'Sandbox Mode Active (Test Keys)', cls: 'bg-amber-50 text-amber-900 border-amber-300' }
    : status.configured && status.mode === 'live'
    ? { text: 'Live Production Mode', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' }
    : { text: 'Setup Required — Add Sandbox Keys', cls: 'bg-zinc-100 text-zinc-800 border-zinc-300' };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
      {/* Header Bar */}
      <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-extrabold text-slate-950 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-emerald-700" />
              <span>White-Label Card Checkout &amp; Stripe Sandbox Setup</span>
            </h3>
            <span
              className={`px-2.5 py-0.5 rounded-md border text-[11px] font-bold ${modeBadge.cls}`}
            >
              {modeBadge.text}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Customers enter card details directly on GFK Holidays with zero Stripe branding; Stripe deducts the exact tax-inclusive GFK invoice total via PaymentIntents.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadStatus}
            disabled={loading}
            className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Status</span>
          </button>
          <button
            type="button"
            onClick={handleTestConnection}
            disabled={testing}
            className="px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-400 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{testing ? 'Testing API...' : 'Test Sandbox Connection'}</span>
          </button>
        </div>
      </div>

      <div className="p-5 space-y-5">
        {/* Key Mismatch Alert */}
        {status?.keyMismatch && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 flex items-start gap-2.5 text-xs text-rose-900">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-extrabold">Test / Live Key Mismatch</p>
              <p className="mt-0.5 leading-relaxed">
                Your Secret Key is in <strong>{status.checks.secretKey.mode}</strong> mode while your Publishable Key is in <strong>{status.checks.publishableKey.mode}</strong> mode. Both keys must belong to the same Stripe Sandbox (<code className="font-mono">sk_test_</code> + <code className="font-mono">pk_test_</code>) or Live account.
              </p>
            </div>
          </div>
        )}

        {/* Live Connection Test Banner */}
        {testResult && (
          <div
            className={`rounded-xl border p-3.5 flex items-start gap-2.5 text-xs ${
              testResult.connected
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            {testResult.connected ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            )}
            <div className="space-y-0.5">
              <p className="font-extrabold">
                {testResult.connected
                  ? `Connected to Stripe ${testResult.livemode ? 'Live Production' : 'Sandbox'} (${testResult.latencyMs} ms)`
                  : 'Sandbox Connection Failed'}
              </p>
              {testResult.connected ? (
                <p className="text-emerald-800">
                  Account settlement currencies detected:{' '}
                  <strong>{(testResult.currencies || []).join(', ') || 'Default'}</strong>.
                  {!testResult.publishableKeyReady &&
                    ' Note: Add STRIPE_PUBLISHABLE_KEY (pk_test_...) so the embedded card form activates on Checkout.'}
                </p>
              ) : (
                <p>{testResult.error}</p>
              )}
            </div>
          </div>
        )}

        {/* 3-Key Environment Readiness Checklist (Read-Only — Zero Secret Inputs) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {[
            {
              envName: 'STRIPE_SECRET_KEY',
              title: 'Secret API Key (Server Only)',
              configured: Boolean(status?.checks.secretKey.configured),
              detail: status?.checks.secretKey.configured
                ? `${status.checks.secretKey.mode.toUpperCase()} · ${status.checks.secretKey.preview}`
                : 'Missing — paste sk_test_... in Secrets',
              required: true
            },
            {
              envName: 'STRIPE_PUBLISHABLE_KEY',
              title: 'Publishable Key (Embedded Form)',
              configured: Boolean(status?.checks.publishableKey.configured),
              detail: status?.checks.publishableKey.configured
                ? `${status.checks.publishableKey.mode.toUpperCase()} · ${status.checks.publishableKey.preview}`
                : 'Missing — paste pk_test_... in Secrets',
              required: true
            },
            {
              envName: 'STRIPE_WEBHOOK_SECRET',
              title: 'Webhook Signing Secret',
              configured: Boolean(status?.checks.webhookSecret.configured),
              detail: status?.checks.webhookSecret.configured
                ? `VERIFIED · ${status.checks.webhookSecret.preview}`
                : 'Recommended — paste whsec_... in Secrets',
              required: false
            }
          ].map((item) => (
            <div
              key={item.envName}
              className={`rounded-xl border p-3.5 space-y-1.5 ${
                item.configured
                  ? 'border-emerald-200 bg-emerald-50/40'
                  : 'border-slate-200 bg-slate-50/70'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-extrabold text-slate-900">
                  {item.envName}
                </span>
                <span
                  className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md ${
                    item.configured
                      ? 'bg-emerald-100 text-emerald-800'
                      : item.required
                      ? 'bg-amber-100 text-amber-900'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {item.configured ? 'Active' : item.required ? 'Required' : 'Optional'}
                </span>
              </div>
              <p className="text-xs font-semibold text-slate-700">{item.title}</p>
              <p className="text-[11px] font-mono text-slate-500 break-all">{item.detail}</p>
            </div>
          ))}
        </div>

        {/* Guided 4-Step Setup + Webhook Endpoint */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900 uppercase tracking-wider">
              <KeyRound className="w-3.5 h-3.5 text-emerald-700" />
              <span>How to Connect Your Stripe Sandbox (No Code Required)</span>
            </div>
            <ol className="space-y-2 text-xs text-slate-700 list-decimal pl-4 leading-relaxed">
              <li>
                Open your <strong>Stripe Dashboard</strong>, toggle to your <strong>Sandbox / Test Mode</strong>, and navigate to <strong>Developers &rarr; API keys</strong>.
              </li>
              <li>
                Copy your <strong>Publishable key</strong> (<code className="font-mono bg-white px-1 py-0.5 rounded border border-slate-200">pk_test_...</code>) and reveal/copy your <strong>Secret key</strong> (<code className="font-mono bg-white px-1 py-0.5 rounded border border-slate-200">sk_test_...</code>).
              </li>
              <li>
                In <strong>AI Studio Settings &rarr; Secrets</strong> (or <strong>Netlify &rarr; Site configuration &rarr; Environment variables</strong>), add:
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {['STRIPE_PUBLISHABLE_KEY', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'].map(
                    (k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => copyText(k, k)}
                        className="font-mono text-[11px] font-bold bg-white hover:bg-slate-100 border border-slate-300 px-2 py-0.5 rounded inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>{k}</span>
                        <Copy className="w-3 h-3 text-slate-400" />
                      </button>
                    )
                  )}
                </div>
              </li>
              <li>
                Click <strong>Test Sandbox Connection</strong> above. Once green, every checkout immediately renders GFK&apos;s white-label card form and charges the exact tax-inclusive invoice total.
              </li>
            </ol>
          </div>

          <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900 uppercase tracking-wider">
              <Webhook className="w-3.5 h-3.5 text-emerald-700" />
              <span>Webhook Endpoint (Async Backup)</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              In Stripe Sandbox &rarr; <strong>Developers &rarr; Webhooks &rarr; Add destination</strong>, paste this URL and copy its Signing Secret (<code className="font-mono">whsec_...</code>) into <code className="font-mono">STRIPE_WEBHOOK_SECRET</code>:
            </p>
            <div className="flex items-center gap-1.5 bg-white border border-slate-300 rounded-lg p-2">
              <code className="text-[11px] font-mono text-slate-800 truncate flex-1">
                {status?.webhookEndpointUrl || '/api/webhooks/stripe'}
              </code>
              <button
                type="button"
                onClick={() =>
                  copyText(status?.webhookEndpointUrl || '/api/webhooks/stripe', 'Webhook URL')
                }
                className="px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                <span>Copy</span>
              </button>
            </div>
            <div className="space-y-1">
              <span className="text-[11px] font-bold text-slate-600 block">
                Events to listen to:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {(
                  status?.requiredWebhookEvents || [
                    'payment_intent.succeeded',
                    'payment_intent.payment_failed'
                  ]
                ).map((ev) => (
                  <span
                    key={ev}
                    className="font-mono text-[11px] font-semibold bg-white border border-slate-200 text-slate-700 px-2 py-0.5 rounded"
                  >
                    {ev}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Copyable Sandbox Test Cards */}
        <div className="rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5 text-emerald-700" />
              <span>Stripe Sandbox Test Cards (Use Only in Sandbox Mode)</span>
            </span>
            {status && status.recentPaymentsCount > 0 && (
              <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                {status.recentPaymentsCount} verified gateway events logged
              </span>
            )}
          </div>
          <div className="divide-y divide-slate-100">
            {TEST_CARDS.map((card) => (
              <div
                key={card.number}
                className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs bg-white"
              >
                <div className="min-w-0">
                  <p className="font-bold text-slate-900">{card.label}</p>
                  <p className="text-[11px] text-slate-500">{card.behavior}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <code className="font-mono font-bold text-slate-900 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-md tabular-nums">
                    {card.number}
                  </code>
                  <span className="font-mono text-[11px] text-slate-500">
                    {card.expiry} · {card.cvc}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText(card.number.replace(/\s+/g, ''), 'test card number')}
                    className="p-1.5 rounded-md border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                    title="Copy card number"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Mail, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import { getAdminAuthHeaders, getAdminToken, setAdminToken } from '../lib/adminSession';
import { apiFetch, setCsrfToken } from '../lib/csrf';
import { auth } from '../lib/firebase';
import {
  FIREBASE_DIRECT_TOKEN_PREFIX,
  buildClientOtpAuthUri,
  generateClientQrDataUrl,
  generateClientTotpSecret,
  getFirebaseDirectMyMfaStatus,
  isBackendApiMissing,
  regenerateFirebaseDirectBackupCodes,
  rotateFirebaseDirectTotp
} from '../lib/firebaseAdminAuth';

interface AdminCredentialsPanelProps {
  showToast: (msg: string) => void;
}

async function getOptionalFirebaseAuthHeader(): Promise<Record<string, string>> {
  try {
    const user = auth?.currentUser;
    if (user) {
      const idToken = await user.getIdToken();
      if (idToken) return { 'X-Firebase-Auth': idToken };
    }
  } catch {
    // Non-fatal
  }
  return {};
}

export default function AdminCredentialsPanel({ showToast }: AdminCredentialsPanelProps) {
  const [loading, setLoading] = useState(true);
  const [activeEmail, setActiveEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [staffRole, setStaffRole] = useState('super_admin');
  const [isPrimaryOwner, setIsPrimaryOwner] = useState(false);
  const [backupCodesRemaining, setBackupCodesRemaining] = useState(0);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  // Switch Authenticator App state
  const [rotateSecret, setRotateSecret] = useState<string | null>(null);
  const [rotateQrDataUrl, setRotateQrDataUrl] = useState<string>('');
  const [currentCode, setCurrentCode] = useState('');
  const [newCode, setNewCode] = useState('');
  const [totpBusy, setTotpBusy] = useState(false);
  const [totpError, setTotpError] = useState<string | null>(null);

  // Regenerate backup codes state
  const [showRegenForm, setShowRegenForm] = useState(false);
  const [regenCode, setRegenCode] = useState('');
  const [freshBackupCodes, setFreshBackupCodes] = useState<string[]>([]);
  const [copiedBackupCodes, setCopiedBackupCodes] = useState(false);

  const isDirectSession = () => (getAdminToken() || '').startsWith(FIREBASE_DIRECT_TOKEN_PREFIX);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const loadDirect = async () => {
          const direct = await getFirebaseDirectMyMfaStatus();
          if (!active || !direct) return;
          setActiveEmail(direct.email);
          setFullName(direct.fullName);
          setStaffRole(direct.staffRole);
          setIsPrimaryOwner(direct.isPrimaryOwner);
          setBackupCodesRemaining(direct.backupCodesRemaining);
          setUpdatedAt(direct.updatedAt);
        };

        if (isDirectSession()) {
          await loadDirect();
          return;
        }

        const fbHeaders = await getOptionalFirebaseAuthHeader();
        const res = await apiFetch('/api/admin/auth/status', {
          cache: 'no-store',
          headers: getAdminAuthHeaders(fbHeaders)
        });
        if (isBackendApiMissing(res)) {
          await loadDirect();
          return;
        }
        const data = await res.json();
        if (!active || !data?.ok) return;
        setActiveEmail(data.email || data.adminId || '');
        setFullName(data.fullName || '');
        setStaffRole(data.staffRole || 'super_admin');
        setIsPrimaryOwner(Boolean(data.isPrimaryOwner));
        setBackupCodesRemaining(Number(data.backupCodesRemaining) || 0);
        setUpdatedAt(data.updatedAt || null);
      } catch {
        const direct = await getFirebaseDirectMyMfaStatus().catch(() => null);
        if (active && direct) {
          setActiveEmail(direct.email);
          setFullName(direct.fullName);
          setStaffRole(direct.staffRole);
          setIsPrimaryOwner(direct.isPrimaryOwner);
          setBackupCodesRemaining(direct.backupCodesRemaining);
          setUpdatedAt(direct.updatedAt);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleStartRotateTotp = async () => {
    setTotpError(null);
    setShowRegenForm(false);
    setTotpBusy(true);
    try {
      const startDirect = async () => {
        const secret = generateClientTotpSecret();
        const uri = buildClientOtpAuthUri(activeEmail || 'admin', secret, 'GFK Holidays Admin');
        const qr = await generateClientQrDataUrl(uri);
        setRotateSecret(secret);
        setRotateQrDataUrl(qr);
        setCurrentCode('');
        setNewCode('');
        setFreshBackupCodes([]);
      };

      if (isDirectSession()) {
        await startDirect();
        return;
      }

      const res = await apiFetch('/api/admin/auth/totp/setup', {
        method: 'POST',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' })
      });
      if (isBackendApiMissing(res)) {
        await startDirect();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setTotpError(data?.error || 'Could not start Authenticator App transfer.');
        return;
      }
      setRotateSecret(String(data.secret || ''));
      setRotateQrDataUrl(String(data.qrCodeDataUrl || ''));
      setCurrentCode('');
      setNewCode('');
      setFreshBackupCodes([]);
    } catch {
      setTotpError('Network error starting Authenticator App setup.');
    } finally {
      setTotpBusy(false);
    }
  };

  const handleConfirmRotateTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setTotpError(null);
    if (!currentCode.trim() || !newCode.trim()) {
      setTotpError('Enter both your current 6-digit code and the new 6-digit code.');
      return;
    }
    setTotpBusy(true);
    try {
      const confirmDirect = async () => {
        if (!rotateSecret) {
          setTotpError('Setup key missing. Click Switch Authenticator App again.');
          return;
        }
        const result = await rotateFirebaseDirectTotp({
          newSecret: rotateSecret,
          currentCode: currentCode.trim(),
          newCode: newCode.trim()
        });
        if (!result.ok) {
          setTotpError('error' in result ? result.error : 'Could not update Authenticator App.');
          return;
        }
        setFreshBackupCodes(result.backupCodes);
        setBackupCodesRemaining(result.backupCodes.length);
        setRotateSecret(null);
        setRotateQrDataUrl('');
        setCurrentCode('');
        setNewCode('');
        setUpdatedAt(new Date().toISOString());
        showToast('Authenticator App updated & fresh backup codes generated.');
      };

      if (isDirectSession()) {
        await confirmDirect();
        return;
      }

      const fbHeaders = await getOptionalFirebaseAuthHeader();
      const res = await apiFetch('/api/admin/auth/totp/enable', {
        method: 'POST',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json', ...fbHeaders }),
        body: JSON.stringify({
          currentCode: currentCode.trim(),
          code: newCode.trim()
        })
      });
      if (isBackendApiMissing(res)) {
        await confirmDirect();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setTotpError(data?.error || 'Could not update Authenticator App.');
        return;
      }
      if (data.csrfToken) setCsrfToken(data.csrfToken, data.csrfExpiresAt);
      if (data.token) setAdminToken(data.token, data.expiresAt);
      const codes = Array.isArray(data.backupCodes) ? data.backupCodes : [];
      setFreshBackupCodes(codes);
      setBackupCodesRemaining(codes.length);
      setRotateSecret(null);
      setRotateQrDataUrl('');
      setCurrentCode('');
      setNewCode('');
      setUpdatedAt(new Date().toISOString());
      showToast('Authenticator App updated & fresh backup codes generated.');
    } catch {
      setTotpError('Network error updating Authenticator App.');
    } finally {
      setTotpBusy(false);
    }
  };

  const handleRegenerateBackupCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    setTotpError(null);
    if (!regenCode.trim()) {
      setTotpError('Enter your current 6-digit Authenticator App code.');
      return;
    }
    setTotpBusy(true);
    try {
      const regenDirect = async () => {
        const result = await regenerateFirebaseDirectBackupCodes(regenCode.trim());
        if (!result.ok) {
          setTotpError('error' in result ? result.error : 'Could not regenerate backup codes.');
          return;
        }
        setFreshBackupCodes(result.backupCodes);
        setBackupCodesRemaining(result.backupCodes.length);
        setRegenCode('');
        setShowRegenForm(false);
        showToast('Generated 8 new single-use recovery backup codes.');
      };

      if (isDirectSession()) {
        await regenDirect();
        return;
      }

      const fbHeaders = await getOptionalFirebaseAuthHeader();
      const res = await apiFetch('/api/admin/auth/totp/regenerate-backup-codes', {
        method: 'POST',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json', ...fbHeaders }),
        body: JSON.stringify({ code: regenCode.trim() })
      });
      if (isBackendApiMissing(res)) {
        await regenDirect();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setTotpError(data?.error || 'Could not regenerate backup codes.');
        return;
      }
      const codes = Array.isArray(data.backupCodes) ? data.backupCodes : [];
      setFreshBackupCodes(codes);
      setBackupCodesRemaining(codes.length);
      setRegenCode('');
      setShowRegenForm(false);
      showToast('Generated 8 new single-use recovery backup codes.');
    } catch {
      setTotpError('Network error regenerating backup codes.');
    } finally {
      setTotpBusy(false);
    }
  };

  if (loading) return null;

  return (
    <div className="bg-white border border-zinc-200 rounded-2xl p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-zinc-100">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-emerald-700" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-black text-zinc-950 tracking-tight">
                My Google Account &amp; 2-Step Verification
              </h3>
              <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[11px] font-extrabold text-emerald-800">
                2FA Mandatory &amp; Active
              </span>
            </div>
            <p className="text-xs text-zinc-500 font-medium mt-0.5">
              Signed in via verified Google / Gmail authentication with Authenticator App 2-Step Verification.
            </p>
          </div>
        </div>

        <div className="text-right space-y-0.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-zinc-900 bg-zinc-50 border border-zinc-200 px-3 py-1.5 rounded-xl">
            <Mail className="w-3.5 h-3.5 text-emerald-700" />
            <span>{activeEmail}</span>
          </div>
          <div className="text-[11px] font-semibold text-zinc-500">
            {isPrimaryOwner ? 'Primary Owner (Super Admin)' : `${fullName || activeEmail} · ${staffRole}`}
            {updatedAt ? ` · Updated ${new Date(updatedAt).toLocaleDateString()}` : ''}
          </div>
        </div>
      </div>

      {/* 2-Step Verification Management Controls */}
      <div className="pt-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4 text-indigo-700" />
            </div>
            <div>
              <div className="text-sm font-black text-zinc-950">Authenticator App &amp; Recovery Codes</div>
              <div className="text-xs text-zinc-500 font-medium">
                {backupCodesRemaining} single-use recovery code(s) remaining. 2-Step Verification cannot be turned off.
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={totpBusy}
              onClick={() => {
                setRotateSecret(null);
                setTotpError(null);
                setShowRegenForm((v) => !v);
              }}
              className="px-3.5 py-2 rounded-xl border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-zinc-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Regenerate Backup Codes</span>
            </button>
            <button
              type="button"
              disabled={totpBusy}
              onClick={handleStartRotateTotp}
              className="px-3.5 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{totpBusy ? 'Preparing...' : 'Switch Authenticator App'}</span>
            </button>
          </div>
        </div>

        {showRegenForm && (
          <form
            onSubmit={handleRegenerateBackupCodes}
            className="bg-zinc-50 border border-zinc-200 rounded-2xl p-4 flex flex-wrap items-center gap-2.5 text-xs"
          >
            <span className="font-bold text-zinc-700">
              Confirm with a live 6-digit Authenticator code:
            </span>
            <input
              type="text"
              inputMode="numeric"
              required
              value={regenCode}
              onChange={(e) => setRegenCode(e.target.value)}
              placeholder="000000"
              className="w-36 px-3 py-2 bg-white border border-zinc-300 rounded-xl font-mono font-bold text-zinc-950 outline-none focus:border-zinc-900"
            />
            <button
              type="submit"
              disabled={totpBusy}
              className="px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white font-bold cursor-pointer"
            >
              {totpBusy ? 'Generating...' : 'Generate 8 New Codes'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowRegenForm(false);
                setRegenCode('');
                setTotpError(null);
              }}
              className="px-3 py-2 text-zinc-600 hover:text-zinc-900 font-bold cursor-pointer"
            >
              Cancel
            </button>
          </form>
        )}

        {rotateSecret && (
          <form
            onSubmit={handleConfirmRotateTotp}
            className="bg-zinc-50 border border-zinc-200 rounded-2xl p-4 space-y-3 text-xs"
          >
            <p className="text-zinc-700 font-semibold leading-relaxed">
              Scan this new QR code in your new Authenticator App (Google Authenticator / Authy / 1Password), then confirm with both your current and new 6-digit codes:
            </p>
            <div className="flex flex-wrap items-center gap-4">
              {rotateQrDataUrl && (
                <div className="bg-white p-2.5 rounded-xl border border-zinc-200 shrink-0">
                  <img
                    src={rotateQrDataUrl}
                    alt="New Authenticator QR Code"
                    className="w-36 h-36 block"
                  />
                </div>
              )}
              <div className="flex-1 min-w-[220px] space-y-2.5">
                <div className="flex items-center gap-2 bg-white border border-zinc-200 rounded-xl px-3 py-2">
                  <code className="font-mono font-bold text-zinc-900 break-all flex-1">
                    {rotateSecret}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(rotateSecret).catch(() => {});
                      showToast('Setup key copied.');
                    }}
                    className="px-2 py-1 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-800 font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Copy</span>
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    value={currentCode}
                    onChange={(e) => setCurrentCode(e.target.value)}
                    placeholder="Current 6-digit code"
                    className="px-3 py-2 bg-white border border-zinc-300 rounded-xl font-mono font-bold text-zinc-950 outline-none focus:border-zinc-900"
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    placeholder="New 6-digit code"
                    className="px-3 py-2 bg-white border border-zinc-300 rounded-xl font-mono font-bold text-zinc-950 outline-none focus:border-zinc-900"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={totpBusy}
                    className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer"
                  >
                    {totpBusy ? 'Updating...' : 'Confirm Switch'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRotateSecret(null);
                      setRotateQrDataUrl('');
                      setTotpError(null);
                    }}
                    className="px-3 py-2 text-zinc-600 hover:text-zinc-900 font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          </form>
        )}

        {freshBackupCodes.length > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-extrabold text-amber-950">
                Save Your New Single-Use Recovery Codes (Shown Once)
              </span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard
                    ?.writeText(freshBackupCodes.join('\n'))
                    .then(() => {
                      setCopiedBackupCodes(true);
                      setTimeout(() => setCopiedBackupCodes(false), 2500);
                    })
                    .catch(() => {});
                }}
                className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-amber-950 font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                {copiedBackupCodes ? <Check className="w-3 h-3 text-emerald-700" /> : <Copy className="w-3 h-3" />}
                <span>{copiedBackupCodes ? 'Copied' : 'Copy All'}</span>
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono font-bold text-amber-950">
              {freshBackupCodes.map((code) => (
                <div
                  key={code}
                  className="bg-white border border-amber-200 rounded-lg px-2.5 py-1.5 text-center"
                >
                  {code}
                </div>
              ))}
            </div>
          </div>
        )}

        {totpError && (
          <div className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
            {totpError}
          </div>
        )}
      </div>
    </div>
  );
}

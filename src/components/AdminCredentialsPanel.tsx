import React, { useEffect, useState } from 'react';
import { Check, Copy, Database, Eye, EyeOff, KeyRound, ShieldCheck, Sparkles, User } from 'lucide-react';
import { getAdminAuthHeaders, setAdminToken } from '../lib/adminSession';
import { apiFetch, setCsrfToken } from '../lib/csrf';
import { auth } from '../lib/firebase';

interface AdminCredentialsPanelProps {
  showToast: (msg: string) => void;
}

function generateStrongPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  const buf = new Uint32Array(14);
  crypto.getRandomValues(buf);
  return Array.from(buf, (n) => chars[n % chars.length]).join('');
}

async function getOptionalFirebaseAuthHeader(): Promise<Record<string, string>> {
  try {
    const user = auth?.currentUser;
    if (user) {
      const idToken = await user.getIdToken();
      if (idToken) {
        return { 'X-Firebase-Auth': idToken };
      }
    }
  } catch {
    // Non-Firebase employee sessions operate standalone without Google
  }
  return {};
}

export default function AdminCredentialsPanel({ showToast }: AdminCredentialsPanelProps) {
  const [loading, setLoading] = useState(true);
  const [authMethod, setAuthMethod] = useState<string | null>(null);
  const [canChangeAdminId, setCanChangeAdminId] = useState(true);
  const [hasStoredDbPassword, setHasStoredDbPassword] = useState(true);
  const [requiresCurrentPassword, setRequiresCurrentPassword] = useState(true);
  const [syncedToFirestore, setSyncedToFirestore] = useState(false);
  const [activeAdminId, setActiveAdminId] = useState('');
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  const [newAdminId, setNewAdminId] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [copiedNew, setCopiedNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const fbHeaders = await getOptionalFirebaseAuthHeader();
        const res = await apiFetch('/api/admin/auth/status', {
          cache: 'no-store',
          headers: getAdminAuthHeaders(fbHeaders)
        });
        const data = await res.json();
        if (!active || !data?.ok) return;
        setAuthMethod(data.authMethod || null);
        setCanChangeAdminId(data.canChangeAdminId !== false);
        setHasStoredDbPassword(Boolean(data.hasStoredDbPassword));
        setRequiresCurrentPassword(
          typeof data.requiresCurrentPassword === 'boolean'
            ? data.requiresCurrentPassword
            : data.authMethod !== 'google'
        );
        if (data.adminId) {
          setActiveAdminId(data.adminId);
          setNewAdminId(data.adminId);
        }
        setUpdatedAt(data.updatedAt || null);
      } catch {
        // Ignore transient status fetch failure
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleGenerateLocalPassword = () => {
    const generated = generateStrongPassword();
    setNewPassword(generated);
    setConfirmPassword(generated);
    setShowPasswords(true);
    setCopiedNew(false);
  };

  const handleCopyNewCredentials = () => {
    const cleanId = newAdminId.trim().toLowerCase() || activeAdminId;
    if (!newPassword.trim()) return;
    navigator.clipboard
      ?.writeText(`Admin Portal: ${window.location.origin}/admin\nLogin ID: ${cleanId}\nPassword: ${newPassword.trim()}`)
      .then(() => {
        setCopiedNew(true);
        setTimeout(() => setCopiedNew(false), 2500);
      })
      .catch(() => {});
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanId = newAdminId.trim().toLowerCase();
    if (canChangeAdminId && !/^[a-z0-9._@-]{3,64}$/.test(cleanId)) {
      setErrorMsg('Admin ID must be 3–64 characters using letters, numbers, ., _, -, or @.');
      return;
    }
    if (newPassword.trim().length < 8) {
      setErrorMsg('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('New passwords do not match.');
      return;
    }
    if (requiresCurrentPassword && !currentPassword.trim()) {
      setErrorMsg('Enter your current password to confirm this change.');
      return;
    }

    setSaving(true);
    try {
      const fbHeaders = await getOptionalFirebaseAuthHeader();
      const res = await apiFetch('/api/admin/auth/change-credentials', {
        method: 'POST',
        headers: getAdminAuthHeaders({
          'Content-Type': 'application/json',
          ...fbHeaders
        }),
        body: JSON.stringify({
          ...(requiresCurrentPassword ? { currentPassword: currentPassword.trim() } : {}),
          ...(canChangeAdminId ? { newAdminId: cleanId } : {}),
          newPassword: newPassword.trim()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setErrorMsg(data?.error || 'Could not update credentials.');
        return;
      }
      if (data.csrfToken) setCsrfToken(data.csrfToken, data.csrfExpiresAt);
      if (data.token) setAdminToken(data.token, data.expiresAt);
      setActiveAdminId(data.adminId || cleanId);
      setHasStoredDbPassword(true);
      setRequiresCurrentPassword(authMethod !== 'google');
      setSyncedToFirestore(Boolean(data.syncedToFirestore));
      setUpdatedAt(new Date().toISOString());
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowPasswords(false);
      showToast(
        data.syncedToFirestore
          ? 'Permanent Admin ID & password saved as a salted scrypt hash in the database & Firestore.'
          : 'Permanent Login ID & password saved securely as a salted scrypt hash.'
      );
    } catch {
      setErrorMsg('Network error updating credentials.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return null;

  const isFirstTimeSetup = !hasStoredDbPassword && !requiresCurrentPassword;

  return (
    <div className="bg-white border border-zinc-200 rounded-2xl p-6 shadow-sm mb-6">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-5 border-b border-zinc-100">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-emerald-700" />
          </div>
          <div>
            <h3 className="text-base font-black text-zinc-950 tracking-tight">
              {isFirstTimeSetup ? 'Set Your Permanent Admin ID & Password' : 'My Login ID & Password'}
            </h3>
            <p className="text-xs text-zinc-500 font-medium">
              {isFirstTimeSetup
                ? 'Choose your permanent Admin ID and password below (no current password needed). Only a salted slow scrypt hash is saved in the database — nobody else can see your password.'
                : 'Rotate your login credentials anytime. Passwords are stored strictly as a salted slow scrypt hash in the database.'}
            </p>
          </div>
        </div>
        <div className="text-right space-y-0.5">
          {activeAdminId && (
            <>
              <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                Signed In As
              </div>
              <div className="text-xs font-mono font-bold text-zinc-900">{activeAdminId}</div>
            </>
          )}
          <div className="flex items-center justify-end gap-2 text-[11px] text-zinc-500">
            {hasStoredDbPassword && (
              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                <Database className="w-3 h-3" />
                <span>
                  {syncedToFirestore ? 'Saved in DB & Firestore' : 'Saved in Database (scrypt)'}
                </span>
              </span>
            )}
            {updatedAt && <span>· Updated {new Date(updatedAt).toLocaleDateString()}</span>}
          </div>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-zinc-700 mb-1.5">
              {isFirstTimeSetup ? 'Permanent Admin Login ID' : 'Login ID'}
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                disabled={!canChangeAdminId}
                minLength={3}
                maxLength={64}
                autoComplete="username"
                value={newAdminId}
                onChange={(e) => setNewAdminId(e.target.value)}
                placeholder="admin@gfkholidays.com"
                className="w-full pl-9 pr-3 py-2.5 bg-zinc-50 disabled:opacity-65 border border-zinc-200 focus:border-zinc-900 rounded-xl text-sm font-semibold text-zinc-900 outline-none"
              />
            </div>
          </div>

          {requiresCurrentPassword && (
            <div>
              <label className="block text-xs font-bold text-zinc-700 mb-1.5">
                Current Password
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPasswords ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Enter current password"
                  className="w-full pl-9 pr-9 py-2.5 bg-zinc-50 border border-zinc-200 focus:border-zinc-900 rounded-xl text-sm font-semibold text-zinc-900 outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPasswords((s) => !s)}
                  aria-label={showPasswords ? 'Hide passwords' : 'Show passwords'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                >
                  {showPasswords ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="text-xs font-bold text-zinc-700">New Password</label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleGenerateLocalPassword}
                  className="text-[11px] font-bold text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Generate Strong Password</span>
                </button>
                {newPassword.trim().length >= 8 && (
                  <button
                    type="button"
                    onClick={handleCopyNewCredentials}
                    className="text-[11px] font-bold text-zinc-600 hover:text-zinc-900 inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedNew ? (
                      <Check className="w-3 h-3 text-emerald-600" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedNew ? 'Copied' : 'Copy'}</span>
                  </button>
                )}
              </div>
            </div>
            <div className="relative">
              <input
                type={showPasswords ? 'text' : 'password'}
                required
                minLength={8}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="w-full px-3.5 pr-9 py-2.5 bg-zinc-50 border border-zinc-200 focus:border-zinc-900 rounded-xl text-sm font-mono font-semibold text-zinc-900 outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPasswords((s) => !s)}
                aria-label={showPasswords ? 'Hide passwords' : 'Show passwords'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
              >
                {showPasswords ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-700 mb-1.5">
              Confirm New Password
            </label>
            <input
              type={showPasswords ? 'text' : 'password'}
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
              className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 focus:border-zinc-900 rounded-xl text-sm font-mono font-semibold text-zinc-900 outline-none"
            />
          </div>
        </div>

        {errorMsg && (
          <div className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
            {errorMsg}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-zinc-500">
            Save a copy of your password in your password manager before submitting — plaintext is never stored.
          </p>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 disabled:opacity-60 text-white text-xs font-bold transition-colors cursor-pointer"
          >
            {saving
              ? 'Saving & Hashing...'
              : isFirstTimeSetup
              ? 'Save Permanent Admin Credentials'
              : 'Update My Credentials'}
          </button>
        </div>
      </form>
    </div>
  );
}

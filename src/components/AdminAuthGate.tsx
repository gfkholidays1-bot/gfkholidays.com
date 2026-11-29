import React, { useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, KeyRound, Lock, ShieldCheck, User } from 'lucide-react';
import { getAdminAuthHeaders, setAdminToken } from '../lib/adminSession';
import { apiFetch, setCsrfToken } from '../lib/csrf';

interface AdminAuthGateProps {
  onAuthenticated: () => void;
  onExitToSite: () => void;
}

interface AuthStatusResponse {
  ok: boolean;
  configured: boolean;
  authenticated: boolean;
}

export default function AdminAuthGate({
  onAuthenticated,
  onExitToSite
}: AdminAuthGateProps) {
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [configured, setConfigured] = useState(true);

  const [adminId, setAdminId] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const checkStatus = async () => {
      try {
        const res = await apiFetch('/api/admin/auth/status', {
          cache: 'no-store',
          headers: getAdminAuthHeaders()
        });
        const data: AuthStatusResponse = await res.json();
        if (!active) return;
        if (data?.authenticated) {
          onAuthenticated();
          return;
        }
        setConfigured(Boolean(data?.configured));
      } catch {
        if (active) {
          setErrorMsg('Unable to reach the server authentication service. Please refresh.');
        }
      } finally {
        if (active) setLoadingStatus(false);
      }
    };
    checkStatus();
    return () => {
      active = false;
    };
  }, [onAuthenticated]);

  const applyAuthSuccess = (data: any) => {
    if (data.csrfToken) {
      setCsrfToken(data.csrfToken, data.csrfExpiresAt);
    }
    setAdminToken(data.token, data.expiresAt, {
      adminId: data.adminId || data.email || 'admin',
      userId: data.userId,
      fullName: data.fullName || data.adminId || 'Admin',
      staffRole: data.staffRole || 'super_admin',
      allowedTabs: Array.isArray(data.allowedTabs) ? data.allowedTabs : [],
      isPrimaryOwner: data.userId ? data.userId === 'owner' : true
    });
    onAuthenticated();
  };

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanId = adminId.trim().toLowerCase();
    if (!/^[a-z0-9._@-]{3,64}$/.test(cleanId)) {
      setErrorMsg('Admin ID must be 3–64 characters (letters, numbers, ., _, -, or @).');
      return;
    }
    if (password.trim().length < 8) {
      setErrorMsg('Choose a strong password of at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/admin/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adminId: cleanId,
          password: password.trim()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.token) {
        setErrorMsg(data?.error || 'Could not save Admin credentials.');
        return;
      }
      applyAuthSuccess(data);
    } catch {
      setErrorMsg('Network error while setting up Admin Portal security.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanId = adminId.trim().toLowerCase();
    if (!cleanId || !password.trim()) {
      setErrorMsg('Enter both your Admin or Employee ID and password.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/admin/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adminId: cleanId,
          password: password.trim()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.token) {
        if (data?.code === 'SETUP_REQUIRED') {
          setConfigured(false);
        }
        setErrorMsg(data?.error || 'Invalid ID or password.');
        return;
      }
      applyAuthSuccess(data);
    } catch {
      setErrorMsg('Network error while verifying credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOwnerGoogleSignIn = async () => {
    setErrorMsg(null);
    setGoogleBusy(true);
    try {
      const { signInWithGoogle } = await import('../lib/firebase');
      const { user } = await signInWithGoogle();
      const idToken = await user.getIdToken();
      const res = await apiFetch('/api/admin/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ firebaseIdToken: idToken })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.token) {
        setErrorMsg(data?.error || 'This Google account is not authorized for Admin access.');
        return;
      }
      applyAuthSuccess(data);
    } catch (err: any) {
      if (err?.code !== 'auth/popup-closed-by-user' && err?.code !== 'auth/popup-closed-user') {
        setErrorMsg('Google sign-in could not be completed. Use your ID and password instead.');
      }
    } finally {
      setGoogleBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-white flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md">
        <button
          type="button"
          onClick={onExitToSite}
          className="inline-flex items-center gap-2 text-xs font-bold text-zinc-400 hover:text-white mb-6 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to GFK Holidays Website</span>
        </button>

        <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-7 sm:p-8 shadow-2xl">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
              {configured ? (
                <Lock className="w-5 h-5 text-emerald-400" />
              ) : (
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
              )}
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                GFK Holidays Staff Portal
              </p>
              <h1 className="text-xl font-black text-white tracking-tight">
                {loadingStatus
                  ? 'Checking Security...'
                  : configured
                  ? 'Admin & Staff Sign In'
                  : 'Create Primary Admin Account'}
              </h1>
            </div>
          </div>

          {loadingStatus ? (
            <div className="py-10 text-center text-sm text-zinc-400">
              Verifying session...
            </div>
          ) : !configured ? (
            <form onSubmit={handleSetupSubmit} className="space-y-4">
              <p className="text-xs text-zinc-400 leading-relaxed">
                Set up your primary Admin ID and password. Passwords are never saved in plaintext — only a salted slow scrypt hash is stored.
              </p>

              <div>
                <label className="block text-xs font-bold text-zinc-300 mb-1.5">
                  Admin ID
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={64}
                    autoComplete="username"
                    value={adminId}
                    onChange={(e) => setAdminId(e.target.value)}
                    placeholder="e.g. admin@gfkholidays.com"
                    className="w-full pl-10 pr-3.5 py-3 bg-zinc-950 border border-zinc-700 focus:border-emerald-500 rounded-xl text-sm text-white outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-300 mb-1.5">
                  Create Password
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    className="w-full pl-10 pr-10 py-3 bg-zinc-950 border border-zinc-700 focus:border-emerald-500 rounded-xl text-sm text-white outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-300 mb-1.5">
                  Confirm Password
                </label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full px-3.5 py-3 bg-zinc-950 border border-zinc-700 focus:border-emerald-500 rounded-xl text-sm text-white outline-none"
                />
              </div>

              {errorMsg && (
                <div className="text-xs font-semibold text-rose-300 bg-rose-950/60 border border-rose-800/80 rounded-xl px-3.5 py-2.5">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-bold transition-colors cursor-pointer"
              >
                {submitting ? 'Securing Portal...' : 'Save Admin Credentials & Open Portal'}
              </button>

              <button
                type="button"
                disabled={googleBusy}
                onClick={handleOwnerGoogleSignIn}
                className="w-full py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 text-xs font-bold transition-colors cursor-pointer"
              >
                {googleBusy ? 'Verifying Google Account...' : 'Or Sign In with Owner Google Account'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <p className="text-xs text-zinc-400 leading-relaxed">
                Sign in with your assigned Admin or Company Employee ID and password.
              </p>

              <div>
                <label className="block text-xs font-bold text-zinc-300 mb-1.5">
                  Admin / Employee ID
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={adminId}
                    onChange={(e) => setAdminId(e.target.value)}
                    placeholder="Enter your ID"
                    className="w-full pl-10 pr-3.5 py-3 bg-zinc-950 border border-zinc-700 focus:border-emerald-500 rounded-xl text-sm text-white outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-300 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full pl-10 pr-10 py-3 bg-zinc-950 border border-zinc-700 focus:border-emerald-500 rounded-xl text-sm text-white outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {errorMsg && (
                <div className="text-xs font-semibold text-rose-300 bg-rose-950/60 border border-rose-800/80 rounded-xl px-3.5 py-2.5">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-bold transition-colors cursor-pointer"
              >
                {submitting ? 'Verifying...' : 'Sign In to Portal'}
              </button>

              <div className="relative my-3">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-zinc-800" />
                </div>
                <div className="relative flex justify-center text-[11px] font-bold">
                  <span className="bg-zinc-900 px-3 text-zinc-500 uppercase tracking-wider">Or</span>
                </div>
              </div>

              <button
                type="button"
                disabled={googleBusy}
                onClick={handleOwnerGoogleSignIn}
                className="w-full py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white border border-zinc-700 text-xs font-bold transition-colors cursor-pointer"
              >
                {googleBusy ? 'Verifying Google Account...' : 'Owner Google Sign In'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

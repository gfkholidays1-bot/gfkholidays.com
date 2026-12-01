import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  Smartphone
} from 'lucide-react';
import { getAdminAuthHeaders, setAdminToken } from '../lib/adminSession';
import { apiFetch, setCsrfToken } from '../lib/csrf';
import { signInWithGoogleForAdmin } from '../lib/firebase';
import {
  FirebaseDirectAdminProfile,
  PRIMARY_OWNER_EMAIL,
  beginFirebaseDirectAdminLogin,
  completeFirebaseDirect2faSetup,
  isBackendApiMissing,
  verifyFirebaseDirect2fa
} from '../lib/firebaseAdminAuth';

interface AdminAuthGateProps {
  onAuthenticated: () => void;
  onExitToSite: () => void;
}

interface AuthStatusResponse {
  ok: boolean;
  authenticated: boolean;
  primaryOwnerEmail?: string;
}

interface PendingAuthSuccess {
  token: string;
  expiresAt: number;
  adminId?: string;
  email?: string;
  userId?: string;
  fullName?: string;
  staffRole?: 'super_admin' | 'operations' | 'accounts' | 'catalog';
  allowedTabs?: string[];
  isPrimaryOwner?: boolean;
  csrfToken?: string;
  csrfExpiresAt?: number;
}

export default function AdminAuthGate({
  onAuthenticated,
  onExitToSite
}: AdminAuthGateProps) {
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [primaryOwnerEmail, setPrimaryOwnerEmail] = useState(PRIMARY_OWNER_EMAIL);
  const [firebaseDirectMode, setFirebaseDirectMode] = useState(false);
  const [directProfile, setDirectProfile] = useState<FirebaseDirectAdminProfile | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Google Firebase ID token held in memory during 2-Step Verification so Firestore syncs seamlessly
  const [firebaseIdToken, setFirebaseIdToken] = useState<string | null>(null);
  const [signedInEmail, setSignedInEmail] = useState<string>('');
  const [signedInName, setSignedInName] = useState<string>('');

  // Mandatory 2-Step Verification state ('idle' | 'setup' | 'verify' | 'backup_codes')
  const [mfaStage, setMfaStage] = useState<'idle' | 'setup' | 'verify' | 'backup_codes'>('idle');
  const [mfaChallengeToken, setMfaChallengeToken] = useState<string | null>(null);
  const [setupSecret, setSetupSecret] = useState<string>('');
  const [setupQrDataUrl, setSetupQrDataUrl] = useState<string>('');
  const [mfaCode, setMfaCode] = useState('');
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Shown once right after first-time 2FA enrollment before opening dashboard
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [copiedCodes, setCopiedCodes] = useState(false);
  const [pendingSuccess, setPendingSuccess] = useState<PendingAuthSuccess | null>(null);

  useEffect(() => {
    let active = true;
    const checkStatus = async () => {
      try {
        const res = await apiFetch('/api/admin/auth/status', {
          cache: 'no-store',
          headers: getAdminAuthHeaders()
        });
        if (isBackendApiMissing(res)) {
          // Static hosting (e.g. Netlify): use Firebase Auth + Firestore Security Rules + Mandatory 2FA directly
          if (active) {
            setFirebaseDirectMode(true);
            setErrorMsg(null);
            setLoadingStatus(false);
          }
          return;
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data: AuthStatusResponse = await res.json();
        if (!active) return;
        setFirebaseDirectMode(false);
        if (data?.primaryOwnerEmail) {
          setPrimaryOwnerEmail(data.primaryOwnerEmail);
        }
        setErrorMsg(null);
        if (data?.authenticated) {
          onAuthenticated();
          return;
        }
      } catch {
        // Fallback smoothly to Firebase-Direct auth so Admin Portal stays usable even without Node backend
        if (active) {
          setFirebaseDirectMode(true);
          setErrorMsg(null);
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

  const finalizeSession = (data: PendingAuthSuccess) => {
    if (data.csrfToken) {
      setCsrfToken(data.csrfToken, data.csrfExpiresAt);
    }
    setAdminToken(data.token, data.expiresAt, {
      adminId: data.email || data.adminId || 'admin',
      userId: data.userId,
      fullName: data.fullName || data.email || 'Admin',
      staffRole: data.staffRole || 'super_admin',
      allowedTabs: Array.isArray(data.allowedTabs) ? data.allowedTabs : [],
      isPrimaryOwner: Boolean(data.isPrimaryOwner)
    });
    onAuthenticated();
  };

  const resetToSignIn = () => {
    setMfaStage('idle');
    setMfaChallengeToken(null);
    setDirectProfile(null);
    setSetupSecret('');
    setSetupQrDataUrl('');
    setMfaCode('');
    setFirebaseIdToken(null);
    setSignedInEmail('');
    setSignedInName('');
    setBackupCodes([]);
    setPendingSuccess(null);
    setErrorMsg(null);
  };

  const runFirebaseDirectStep1 = async (user: any) => {
    const directRes = await beginFirebaseDirectAdminLogin(user);
    if (!directRes.ok) {
      setErrorMsg('error' in directRes ? directRes.error : 'Unable to authorize this Google account.');
      return;
    }
    setFirebaseDirectMode(true);
    setDirectProfile(directRes.profile);
    setSignedInEmail(directRes.profile.email);
    setSignedInName(directRes.profile.fullName);

    if (directRes.stage === 'setup') {
      setSetupSecret(directRes.secret);
      setSetupQrDataUrl(directRes.qrCodeDataUrl);
      setMfaCode('');
      setMfaStage('setup');
      return;
    }
    setMfaCode('');
    setMfaStage('verify');
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setGoogleBusy(true);
    try {
      // Called synchronously inside the user click gesture (static import) so browsers never block the popup
      const { user } = await signInWithGoogleForAdmin();
      const idToken = await user.getIdToken();
      setFirebaseIdToken(idToken);

      if (firebaseDirectMode) {
        await runFirebaseDirectStep1(user);
        return;
      }

      const res = await apiFetch('/api/admin/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ firebaseIdToken: idToken })
      });

      if (isBackendApiMissing(res)) {
        await runFirebaseDirectStep1(user);
        return;
      }

      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data?.ok) {
        setErrorMsg(
          data?.error ||
            `This Google account is not authorized. Sign in with ${primaryOwnerEmail} or an account added in Account Management.`
        );
        return;
      }

      setSignedInEmail(String(data.email || user.email || ''));
      setSignedInName(String(data.fullName || user.displayName || ''));

      if (data.mfaSetupRequired && data.mfaChallengeToken) {
        setMfaChallengeToken(String(data.mfaChallengeToken));
        setSetupSecret(String(data.secret || ''));
        setSetupQrDataUrl(String(data.qrCodeDataUrl || ''));
        setMfaCode('');
        setMfaStage('setup');
        return;
      }

      if (data.mfaRequired && data.mfaChallengeToken) {
        setMfaChallengeToken(String(data.mfaChallengeToken));
        setMfaCode('');
        setMfaStage('verify');
        return;
      }

      setErrorMsg('Unexpected authentication response. Please try signing in again.');
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'auth/popup-blocked') {
        setErrorMsg(
          'Your browser blocked the Google Sign-In pop-up. Allow pop-ups for this website in your address bar and click Sign in again.'
        );
      } else if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setErrorMsg(
          `Google Sign-In is not enabled for "${host}" yet. Add "${host}" under Firebase Console → Authentication → Settings → Authorized domains, then try again.`
        );
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/popup-closed-user') {
        setErrorMsg(
          'The Google Sign-In window was closed before completing. Click "Sign in with Google / Gmail" to try again.'
        );
      } else if (code === 'auth/cancelled-popup-request') {
        setErrorMsg('A sign-in window is already open. Please complete it or click Sign in again.');
      } else {
        setErrorMsg(
          err?.message
            ? `Google Sign-In failed: ${err.message}`
            : 'Google Sign-In could not be completed. Allow pop-ups for this site and try again.'
        );
      }
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleComplete2faSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!mfaCode.trim()) {
      setErrorMsg('Enter the 6-digit code from your Authenticator App.');
      return;
    }

    setSubmitting(true);
    try {
      if (firebaseDirectMode && directProfile && setupSecret) {
        const result = await completeFirebaseDirect2faSetup({
          profile: directProfile,
          secret: setupSecret,
          code: mfaCode.trim()
        });
        if (!result.ok) {
          setErrorMsg('error' in result ? result.error : 'That 6-digit code did not match.');
          return;
        }
        const successPayload: PendingAuthSuccess = {
          token: result.token,
          expiresAt: result.expiresAt,
          email: result.profile.email,
          adminId: result.profile.email,
          userId: result.profile.userId,
          fullName: result.profile.fullName,
          staffRole: result.profile.staffRole,
          allowedTabs: result.profile.allowedTabs,
          isPrimaryOwner: result.profile.isPrimaryOwner
        };
        if (result.backupCodes.length > 0) {
          setBackupCodes(result.backupCodes);
          setPendingSuccess(successPayload);
          setMfaStage('backup_codes');
        } else {
          finalizeSession(successPayload);
        }
        return;
      }

      if (!mfaChallengeToken) {
        setErrorMsg('Your 2-Step Verification setup session expired. Please sign in with Google again.');
        return;
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (firebaseIdToken) headers['X-Firebase-Auth'] = firebaseIdToken;

      const res = await apiFetch('/api/admin/auth/complete-2fa-setup', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          mfaChallengeToken,
          code: mfaCode.trim()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.token) {
        setErrorMsg(data?.error || 'That 6-digit code did not match. Please try again.');
        return;
      }

      const codes = Array.isArray(data.backupCodes) ? data.backupCodes : [];
      if (codes.length > 0) {
        setBackupCodes(codes);
        setPendingSuccess(data);
        setMfaStage('backup_codes');
      } else {
        finalizeSession(data);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error completing 2-Step Verification setup. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerify2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!mfaCode.trim()) {
      setErrorMsg('Enter the 6-digit code from your Authenticator App or a single-use backup code.');
      return;
    }

    setSubmitting(true);
    try {
      if (firebaseDirectMode && directProfile) {
        const result = await verifyFirebaseDirect2fa({
          profile: directProfile,
          code: mfaCode.trim()
        });
        if (!result.ok) {
          setErrorMsg('error' in result ? result.error : 'Invalid 6-digit verification code.');
          return;
        }
        finalizeSession({
          token: result.token,
          expiresAt: result.expiresAt,
          email: result.profile.email,
          adminId: result.profile.email,
          userId: result.profile.userId,
          fullName: result.profile.fullName,
          staffRole: result.profile.staffRole,
          allowedTabs: result.profile.allowedTabs,
          isPrimaryOwner: result.profile.isPrimaryOwner
        });
        return;
      }

      if (!mfaChallengeToken) {
        setErrorMsg('Your 2-Step Verification window expired. Please sign in with Google again.');
        return;
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (firebaseIdToken) headers['X-Firebase-Auth'] = firebaseIdToken;

      const res = await apiFetch('/api/admin/auth/verify-totp', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          mfaChallengeToken,
          code: mfaCode.trim()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.token) {
        setErrorMsg(data?.error || 'Invalid 6-digit verification code.');
        return;
      }

      finalizeSession(data);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error verifying 2-Step Verification code. Please try again.');
    } finally {
      setSubmitting(false);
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
              {mfaStage === 'setup' || mfaStage === 'verify' ? (
                <Smartphone className="w-5 h-5 text-emerald-400" />
              ) : mfaStage === 'backup_codes' ? (
                <KeyRound className="w-5 h-5 text-emerald-400" />
              ) : (
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
              )}
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                GFK Holidays Admin Portal
              </p>
              <h1 className="text-xl font-black text-white tracking-tight">
                {loadingStatus
                  ? 'Checking Security...'
                  : mfaStage === 'setup'
                  ? 'Set Up 2-Step Verification'
                  : mfaStage === 'verify'
                  ? '2-Step Verification'
                  : mfaStage === 'backup_codes'
                  ? 'Save Recovery Codes'
                  : 'Authorized Gmail Sign In'}
              </h1>
            </div>
          </div>

          {loadingStatus ? (
            <div className="py-10 text-center text-sm text-zinc-400">
              Verifying secure session...
            </div>
          ) : mfaStage === 'setup' ? (
            <form onSubmit={handleComplete2faSetup} className="space-y-4">
              <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-xs">
                <span className="text-zinc-400">Verified Google Account: </span>
                <span className="font-mono font-bold text-emerald-400">{signedInEmail}</span>
              </div>

              <p className="text-xs text-zinc-300 leading-relaxed">
                2-Step Verification is required for every Admin Portal login. Scan this QR code in{' '}
                <strong className="text-white">Google Authenticator</strong>,{' '}
                <strong className="text-white">Authy</strong>, or{' '}
                <strong className="text-white">1Password</strong>, then enter the 6-digit code below.
              </p>

              {setupQrDataUrl && (
                <div className="flex justify-center py-2">
                  <div className="bg-white p-3 rounded-2xl shadow-lg">
                    <img
                      src={setupQrDataUrl}
                      alt="2-Step Verification Authenticator QR Code"
                      className="w-44 h-44 block"
                    />
                  </div>
                </div>
              )}

              {setupSecret && (
                <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
                      Manual Setup Key
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard
                          ?.writeText(setupSecret)
                          .then(() => {
                            setCopiedSecret(true);
                            setTimeout(() => setCopiedSecret(false), 2000);
                          })
                          .catch(() => {});
                      }}
                      className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedSecret ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedSecret ? 'Copied' : 'Copy Key'}</span>
                    </button>
                  </div>
                  <code className="block font-mono text-xs font-bold text-zinc-100 tracking-wider break-all">
                    {setupSecret}
                  </code>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-zinc-300 mb-1.5">
                  Enter 6-Digit Authenticator Code
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  autoFocus
                  autoComplete="one-time-code"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="000000"
                  className="w-full px-3.5 py-3 bg-zinc-950 border border-zinc-700 focus:border-emerald-500 rounded-xl text-lg font-mono tracking-[0.35em] text-white outline-none text-center"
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
                {submitting ? 'Activating 2-Step Verification...' : 'Activate 2-Step Verification & Continue'}
              </button>

              <button
                type="button"
                onClick={resetToSignIn}
                className="w-full py-2 text-xs font-bold text-zinc-400 hover:text-white cursor-pointer"
              >
                Use a Different Google Account
              </button>
            </form>
          ) : mfaStage === 'backup_codes' ? (
            <div className="space-y-4">
              <p className="text-xs text-zinc-300 leading-relaxed">
                2-Step Verification is now active for{' '}
                <strong className="text-emerald-400">{signedInEmail}</strong>. Save these{' '}
                <strong className="text-white">single-use recovery codes</strong> offline in a safe place — they are only displayed once.
              </p>

              <div className="bg-zinc-950 border border-amber-500/40 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-400">
                    Single-Use Backup Codes
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard
                        ?.writeText(backupCodes.join('\n'))
                        .then(() => {
                          setCopiedCodes(true);
                          setTimeout(() => setCopiedCodes(false), 2500);
                        })
                        .catch(() => {});
                    }}
                    className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedCodes ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedCodes ? 'Copied' : 'Copy All'}</span>
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono text-xs font-bold text-amber-200">
                  {backupCodes.map((code) => (
                    <div
                      key={code}
                      className="bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-center"
                    >
                      {code}
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (pendingSuccess) finalizeSession(pendingSuccess);
                }}
                className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold transition-colors cursor-pointer"
              >
                I Saved My Codes — Open Admin Portal
              </button>
            </div>
          ) : mfaStage === 'verify' ? (
            <form onSubmit={handleVerify2fa} className="space-y-4">
              <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-xs">
                <div className="text-zinc-400">Signed in with Google as:</div>
                <div className="font-mono font-bold text-emerald-400 mt-0.5">
                  {signedInName ? `${signedInName} (${signedInEmail})` : signedInEmail}
                </div>
              </div>

              <p className="text-xs text-zinc-400 leading-relaxed">
                Enter the 6-digit code from your Authenticator App (or a single-use backup code) to unlock the Admin Portal.
              </p>

              <div>
                <label className="block text-xs font-bold text-zinc-300 mb-1.5">
                  Authenticator or Backup Code
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  autoComplete="one-time-code"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="123456 or XXXX-XXXX"
                  className="w-full px-3.5 py-3 bg-zinc-950 border border-zinc-700 focus:border-emerald-500 rounded-xl text-base font-mono tracking-widest text-white outline-none text-center"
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
                {submitting ? 'Verifying...' : 'Verify & Open Admin Portal'}
              </button>

              <button
                type="button"
                onClick={resetToSignIn}
                className="w-full py-2 text-xs font-bold text-zinc-400 hover:text-white cursor-pointer"
              >
                Switch Google Account
              </button>
            </form>
          ) : (
            <div className="space-y-5">
              <p className="text-xs text-zinc-300 leading-relaxed">
                Admin Portal access is protected by <strong className="text-white">Google / Gmail Sign-In</strong> and mandatory <strong className="text-white">2-Step Verification</strong>. Password-only logins are disabled.
              </p>

              <div className="bg-zinc-950/80 border border-zinc-800 rounded-2xl p-4 space-y-2 text-xs">
                <div className="flex items-center gap-2 text-emerald-400 font-bold">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>Authorized Admin Access Only</span>
                </div>
                <p className="text-zinc-400 leading-relaxed">
                  Primary Owner:{' '}
                  <span className="font-mono font-bold text-zinc-100">{primaryOwnerEmail}</span>
                </p>
                <p className="text-zinc-500 text-[11px] leading-relaxed">
                  Additional team members can be granted access inside{' '}
                  <strong className="text-zinc-300">Account Management</strong> once signed in.
                </p>
              </div>

              {errorMsg && (
                <div className="text-xs font-semibold text-rose-300 bg-rose-950/60 border border-rose-800/80 rounded-xl px-3.5 py-2.5">
                  {errorMsg}
                </div>
              )}

              <button
                type="button"
                disabled={googleBusy}
                onClick={handleGoogleSignIn}
                className="w-full py-3.5 px-4 rounded-xl bg-white hover:bg-zinc-100 disabled:opacity-60 text-zinc-950 text-sm font-black transition-colors flex items-center justify-center gap-2.5 shadow-lg cursor-pointer"
              >
                <Mail className="w-4 h-4 text-emerald-700" />
                <span>
                  {googleBusy
                    ? 'Verifying Google Account...'
                    : 'Sign in with Google / Gmail'}
                </span>
              </button>

              <p className="text-[11px] text-center text-zinc-500 leading-relaxed">
                After verifying your Gmail account, you will be prompted for your 6-digit Authenticator App code (or guided through 1-minute QR setup on first login).
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

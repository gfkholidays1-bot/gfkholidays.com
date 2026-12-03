import React, { useEffect, useState } from 'react';
import { X, Mail, ArrowRight, ShieldCheck, CheckCircle2, RefreshCw } from 'lucide-react';
import { FEATURES } from '../config/features';
import { apiFetch } from '../lib/csrf';
import { setCustomerOtpSession } from '../lib/customerSession';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  role: 'customer' | 'agent';
  onLogin: (email: string, role: 'customer' | 'agent', isGoogle: boolean, password?: string) => void;
}

export default function AuthModal({ isOpen, onClose, role, onLogin }: AuthModalProps) {
  const effectiveRole: 'customer' | 'agent' = FEATURES.B2B_AGENTS_ENABLED ? role : 'customer';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isRegistering, setIsRegistering] = useState(false);

  // Customer Email 6-Digit OTP state
  const [otpStep, setOtpStep] = useState<'email' | 'code'>('email');
  const [otpCode, setOtpCode] = useState('');
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpError, setOtpError] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (!isOpen) {
      setOtpStep('email');
      setOtpCode('');
      setOtpError('');
      setResendCooldown(0);
    }
  }, [isOpen]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  if (!isOpen) return null;

  const handleAgentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (email) {
      onLogin(email, effectiveRole, false, password);
    }
  };

  const handleGoogleAuth = () => {
    onLogin('', effectiveRole, true);
  };

  const handleSendCustomerOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (cleanEmail === 'isveenkaur07@gmail.com') {
      setOtpError('Admin accounts are isolated to /admin. Please sign in with a customer email.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setOtpError('Please enter a valid email address.');
      return;
    }
    setOtpError('');
    setOtpBusy(true);
    try {
      const res = await apiFetch('/api/auth/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, purpose: 'login' })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setOtpError(data?.error || 'Could not send 6-digit sign-in code right now.');
        if (data?.retryAfterSec) setResendCooldown(Number(data.retryAfterSec));
        return;
      }
      setOtpStep('code');
      setOtpCode('');
      setResendCooldown(Number(data.resendCooldownSeconds) || 45);
    } catch {
      setOtpError('Network error sending verification code. Please try again.');
    } finally {
      setOtpBusy(false);
    }
  };

  const handleVerifyCustomerOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    const cleanCode = otpCode.replace(/\D/g, '').slice(0, 6);
    if (cleanCode.length !== 6) {
      setOtpError('Please enter the full 6-digit code sent to your inbox.');
      return;
    }
    setOtpError('');
    setOtpBusy(true);
    try {
      const res = await apiFetch('/api/auth/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, code: cleanCode, purpose: 'login' })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.sessionToken) {
        setOtpError(data?.error || 'Invalid or expired code. Please try again.');
        return;
      }
      setCustomerOtpSession({
        email: cleanEmail,
        token: data.sessionToken,
        expiresAt: data.expiresAt
      });
      onLogin(cleanEmail, 'customer', false);
    } catch {
      setOtpError('Could not verify code right now. Please try again.');
    } finally {
      setOtpBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-zinc-950/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4 animate-fade-in">
      <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl border border-zinc-200 relative max-h-[88dvh] overflow-y-auto pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-5 right-5 text-zinc-400 hover:text-zinc-900 bg-zinc-50 hover:bg-zinc-100 p-2 rounded-full transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="w-14 h-14 bg-white rounded-2xl flex items-center justify-center mb-5 border border-zinc-200 p-1.5">
          <img
            src="/logo-transparent.svg"
            onError={(e) => {
              const t = e.target as HTMLImageElement;
              t.src = '/android-chrome-512x512.png';
            }}
            alt="GFK Holidays Logo"
            className="w-full h-full object-contain rounded-xl"
          />
        </div>

        <h3 className="text-2xl font-extrabold text-[#0D1B3E] tracking-tight mb-1.5">
          {effectiveRole === 'agent'
            ? isRegistering
              ? 'Apply for B2B'
              : 'B2B Partner Sign In'
            : 'Sign in to My Bookings'}
        </h3>

        <p className="text-xs sm:text-sm font-medium text-zinc-500 mb-6 leading-relaxed">
          {effectiveRole === 'agent'
            ? isRegistering
              ? 'Submit your agency details. Documents will be requested upon approval.'
              : 'Access wholesale nett rates and reservations.'
            : 'Sign in with Google or a 6-digit email code. Any past guest bookings made with the same email will appear automatically.'}
        </p>

        {effectiveRole === 'agent' ? (
          isRegistering ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onLogin('B2B_APPLICATION', effectiveRole, false);
              }}
              className="space-y-4 text-xs font-bold text-zinc-500"
            >
              <div>
                <label className="block mb-1.5">Name of the company</label>
                <input
                  required
                  type="text"
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 outline-none focus:border-emerald-600"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1.5">First Name</label>
                  <input
                    required
                    type="text"
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block mb-1.5">Last Name</label>
                  <input
                    required
                    type="text"
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 outline-none focus:border-emerald-600"
                  />
                </div>
              </div>
              <div>
                <label className="block mb-1.5">Contact Number</label>
                <input
                  required
                  type="tel"
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="block mb-1.5">Email Address</label>
                <input
                  required
                  type="email"
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 outline-none focus:border-emerald-600"
                />
              </div>
              <button
                type="submit"
                className="w-full bg-amber-600 hover:bg-amber-700 text-white py-3.5 rounded-xl font-extrabold text-xs uppercase tracking-wider transition-all flex items-center justify-center cursor-pointer"
              >
                Submit Application
                <ArrowRight className="w-4 h-4 ml-2" />
              </button>
            </form>
          ) : (
            <form onSubmit={handleAgentSubmit} className="space-y-4 text-xs font-bold text-zinc-500">
              <div>
                <label className="block mb-1.5">Agency Email Address</label>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full p-3.5 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 outline-none focus:border-emerald-600"
                  placeholder="agent@agency.com"
                />
              </div>
              <div>
                <label className="block mb-1.5">Password</label>
                <input
                  required
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full p-3.5 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 outline-none focus:border-emerald-600"
                  placeholder="••••••••"
                />
              </div>
              <button
                type="submit"
                className="w-full bg-amber-600 hover:bg-amber-700 text-white py-3.5 rounded-xl font-extrabold text-xs uppercase tracking-wider transition-all flex items-center justify-center cursor-pointer"
              >
                Sign In to Agent Portal
                <ArrowRight className="w-4 h-4 ml-2" />
              </button>
            </form>
          )
        ) : (
          <div className="space-y-5">
            {/* Primary Option 1: Google Sign-In */}
            <button
              onClick={handleGoogleAuth}
              type="button"
              className="w-full min-h-[48px] bg-white hover:bg-zinc-50 text-zinc-900 border border-zinc-300 py-3 rounded-xl font-bold text-sm transition-all flex items-center justify-center cursor-pointer"
            >
              <svg className="w-5 h-5 mr-2.5" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
              Continue with Google
            </button>

            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-zinc-200" />
              </div>
              <div className="relative flex justify-center text-[11px] font-bold">
                <span className="bg-white px-3 text-zinc-400 uppercase tracking-wider">
                  Or sign in with 6-digit email code
                </span>
              </div>
            </div>

            {/* Option 2: 6-Digit SMTP Email OTP */}
            {otpStep === 'email' ? (
              <form onSubmit={handleSendCustomerOtp} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1.5">
                    Booking Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      required
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full pl-10 pr-3.5 py-3 bg-[#F8FAFC] border border-slate-200 rounded-xl text-base sm:text-sm font-semibold text-[#0D1B3E] outline-none focus:border-[#0066FF] focus:bg-white"
                      placeholder="yourname@gmail.com"
                    />
                  </div>
                </div>

                {otpError && (
                  <p className="text-xs font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl p-2.5">
                    {otpError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={otpBusy}
                  className="w-full min-h-[46px] bg-[#0066FF] hover:bg-[#0052CC] disabled:opacity-60 text-white py-3 rounded-xl font-bold text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>{otpBusy ? 'Sending 6-digit code...' : 'Send 6-Digit Sign-In Code'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyCustomerOtp} className="space-y-3.5">
                <div className="rounded-xl bg-[#EFF6FF] border border-blue-200 px-3.5 py-2.5 text-xs text-[#0D1B3E] flex items-center justify-between gap-2">
                  <span className="truncate">
                    Code sent to <strong>{email}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setOtpStep('email');
                      setOtpCode('');
                      setOtpError('');
                    }}
                    className="text-[#0066FF] font-bold underline shrink-0 cursor-pointer"
                  >
                    Change
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Enter 6-Digit Verification Code
                  </label>
                  <input
                    required
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="w-full px-4 py-3.5 bg-[#F8FAFC] border border-slate-300 rounded-xl text-center text-2xl font-extrabold tracking-[0.4em] font-mono tabular-nums text-[#0D1B3E] outline-none focus:border-[#0066FF] focus:bg-white"
                  />
                </div>

                {otpError && (
                  <p className="text-xs font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl p-2.5">
                    {otpError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={otpBusy || otpCode.length !== 6}
                  className="w-full min-h-[46px] bg-[#0066FF] hover:bg-[#0052CC] disabled:opacity-60 text-white py-3 rounded-xl font-bold text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{otpBusy ? 'Verifying...' : 'Verify & Unlock My Bookings'}</span>
                </button>

                <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
                  <span>Didn&apos;t receive the code?</span>
                  <button
                    type="button"
                    disabled={resendCooldown > 0 || otpBusy}
                    onClick={() => handleSendCustomerOtp()}
                    className="inline-flex items-center gap-1 font-bold text-[#0D1B3E] disabled:text-slate-400 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span className="tabular-nums">
                      {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
                    </span>
                  </button>
                </div>
              </form>
            )}

            <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3 flex items-start gap-2.5 text-[11px] text-slate-600">
              <ShieldCheck className="w-4 h-4 text-[#0066FF] shrink-0 mt-0.5" />
              <span>
                You never need to sign in just to book. Sign in here anytime to view your private bookings, e-vouchers, and tax invoices.
              </span>
            </div>
          </div>
        )}

        {effectiveRole === 'agent' && (
          <div className="mt-6 text-center">
            <p className="text-xs font-bold text-zinc-500">
              {isRegistering ? 'Already have an agency account?' : 'Need a B2B partner account?'}
              <button
                type="button"
                onClick={() => setIsRegistering(!isRegistering)}
                className="ml-2 text-amber-600 hover:text-amber-700 cursor-pointer"
              >
                {isRegistering ? 'Sign In' : 'Apply Now'}
              </button>
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

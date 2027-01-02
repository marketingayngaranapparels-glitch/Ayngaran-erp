import React, { useEffect, useState } from 'react';
import { ShieldCheck, ArrowRight, Loader2, Eye, EyeOff, KeyRound, UserCheck } from 'lucide-react';
import { setLocalSessionToken } from '../lib/firebase.ts';
import type { PermissionSet } from '../lib/erp-constants.ts';
import { BrandLogo } from './BrandLogo.tsx';

export interface LoginSuccessPayload {
  user: {
    id: number;
    email: string;
    fullName: string;
    role: string;
    department: string;
    username?: string | null;
    buyerId?: number | null;
    assignedBuyerIds?: number[];
    mustChangePassword?: boolean;
  };
  permissions: Record<string, PermissionSet>;
}

export function LoginScreen({
  error,
  onPasswordLogin,
}: {
  error?: string;
  onPasswordLogin: (payload: LoginSuccessPayload) => void;
}) {
  const [checkingSetup, setCheckingSetup] = useState(true);
  const [adminConfigured, setAdminConfigured] = useState(true);

  const [loading, setLoading] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showForgotHelp, setShowForgotHelp] = useState(false);
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotBusy, setForgotBusy] = useState(false);
  const [forgotStatus, setForgotStatus] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [resetToken, setResetToken] = useState('');
  const [resetTokenValid, setResetTokenValid] = useState<boolean | null>(null);
  const [resetUsername, setResetUsername] = useState('');
  const [resetNewPw, setResetNewPw] = useState('');
  const [resetConfirmPw, setResetConfirmPw] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [resetSuccessMsg, setResetSuccessMsg] = useState('');
  const [localError, setLocalError] = useState('');

  // First-run Admin Setup fields (only shown once when no Admin password exists yet)
  const [setupFullName, setSetupFullName] = useState('Ayngaran Admin');
  const [setupUsername, setSetupUsername] = useState('admin');
  const [setupEmail, setSetupEmail] = useState('marketing.ayngaranapparels@gmail.com');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const tok = params.get('reset_token');
      if (tok) {
        setResetToken(tok);
        // Strip sensitive token from address bar & browser history immediately
        params.delete('reset_token');
        const nextSearch = params.toString();
        const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
        fetch(`/api/auth/reset-password/verify?token=${encodeURIComponent(tok)}`)
          .then((r) => r.json())
          .then((j) => {
            setResetTokenValid(Boolean(j?.valid));
            if (j?.username) setResetUsername(String(j.username));
          })
          .catch(() => setResetTokenValid(false));
      }
    } catch {
      // ignore URL parsing errors
    }
    let active = true;
    fetch('/api/auth/setup-status')
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        setAdminConfigured(Boolean(json?.adminConfigured));
      })
      .catch(() => {
        if (!active) return;
        setAdminConfigured(true);
      })
      .finally(() => {
        if (active) setCheckingSetup(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleForgotSubmit(e: React.FormEvent) {
    e.preventDefault();
    setForgotStatus(null);
    const idVal = (forgotIdentifier || username).trim();
    if (!idVal) {
      setForgotStatus({ tone: 'err', text: 'Enter your Unique ID or email address above.' });
      return;
    }
    setForgotBusy(true);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: idVal }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setForgotStatus({ tone: 'err', text: json.error || 'Could not send password reset link.' });
        return;
      }
      setForgotStatus({
        tone: 'ok',
        text: json.message || 'If that account exists, a password reset link has been emailed.',
      });
    } catch {
      setForgotStatus({ tone: 'err', text: 'Unable to reach the server. Please try again.' });
    } finally {
      setForgotBusy(false);
    }
  }

  async function handleConsumeResetToken(e: React.FormEvent) {
    e.preventDefault();
    setLocalError('');
    if (resetNewPw.length < 6) {
      setLocalError('New password must be at least 6 characters.');
      return;
    }
    if (resetNewPw !== resetConfirmPw) {
      setLocalError('New passwords do not match.');
      return;
    }
    setResetBusy(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: resetToken, newPassword: resetNewPw }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLocalError(json.error || 'Reset link is invalid or expired.');
        return;
      }
      if (json.username) setUsername(String(json.username));
      setResetToken('');
      setResetTokenValid(null);
      setResetNewPw('');
      setResetConfirmPw('');
      setResetSuccessMsg('Password updated successfully! Sign in below with your new password.');
    } catch {
      setLocalError('Unable to reach the server. Please try again.');
    } finally {
      setResetBusy(false);
    }
  }

  async function handlePasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLocalError('');
    if (!username.trim() || !password) {
      setLocalError('Please enter both your Unique ID and password.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.token || !json.user) {
        setLocalError(json.error || 'Invalid Unique ID or password.');
        return;
      }
      setLocalSessionToken(json.token);
      onPasswordLogin({ user: json.user, permissions: json.permissions ?? {} });
    } catch {
      setLocalError('Unable to reach the server. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSetupAdmin(e: React.FormEvent) {
    e.preventDefault();
    setLocalError('');
    if (!setupUsername.trim() || !setupPassword) {
      setLocalError('Please enter an Admin Unique ID and password.');
      return;
    }
    if (setupPassword.length < 6) {
      setLocalError('Admin password must be at least 6 characters.');
      return;
    }
    if (setupPassword !== setupConfirm) {
      setLocalError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/setup-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: setupFullName.trim() || 'Ayngaran Admin',
          username: setupUsername.trim(),
          email: setupEmail.trim(),
          password: setupPassword,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.token || !json.user) {
        setLocalError(json.error || 'Unable to create Admin login.');
        if (res.status === 403) {
          setAdminConfigured(true);
        }
        return;
      }
      setLocalSessionToken(json.token);
      setAdminConfigured(true);
      onPasswordLogin({ user: json.user, permissions: json.permissions ?? {} });
    } catch {
      setLocalError('Unable to reach the server. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-white">
      {/* Left Solid Brand Panel */}
      <div className="hidden lg:flex lg:col-span-7 bg-[#0F223D] items-center justify-center p-12">
        <div className="flex flex-col items-center text-center max-w-md">
          <div className="w-44 h-44 rounded-full bg-white p-2.5 shadow-xl flex items-center justify-center overflow-hidden">
            <img
              src="/assets/aistudio/ayngaran_logo_1bf2023c.jpeg"
              alt="Ayngaran Apparels official logo"
              className="w-full h-full object-contain rounded-full"
            />
          </div>
          <h1 className="mt-8 font-display text-4xl font-bold tracking-[0.12em] text-white uppercase">
            Ayngaran Apparels
          </h1>
          <div className="mt-3 h-0.5 w-16 bg-teal-400" />
        </div>
      </div>

      {/* Right Sign-In Column */}
      <div className="lg:col-span-5 flex flex-col justify-between px-8 py-10 sm:px-14 bg-white">
        <div>
          <BrandLogo />
        </div>

        <div className="my-auto py-8 max-w-sm w-full mx-auto">
          {(error || localError) && (
            <div className="mb-4 p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {error || localError}
            </div>
          )}
          {resetSuccessMsg && (
            <div className="mb-4 p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
              {resetSuccessMsg}
            </div>
          )}

          {resetToken ? (
            resetTokenValid === null ? (
              <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-[#0F766E]" />
                Verifying password reset link...
              </div>
            ) : !resetTokenValid ? (
              <div className="space-y-4">
                <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">
                  This password reset link is invalid, expired, or has already been used.
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setResetToken('');
                    setResetTokenValid(null);
                    setShowForgotHelp(true);
                  }}
                  className="w-full h-10 px-4 bg-[#0F766E] hover:bg-[#0D655E] text-white text-sm font-semibold rounded-md cursor-pointer"
                >
                  Back to Sign In
                </button>
              </div>
            ) : (
              <form onSubmit={(e) => void handleConsumeResetToken(e)} className="space-y-3.5">
                <div className="p-3 rounded-md bg-teal-50 border border-teal-200 text-xs text-teal-900">
                  Set a new password for <strong className="font-mono">{resetUsername || 'your account'}</strong>. All previous sessions will be signed out.
                </div>
                <div>
                  <label htmlFor="reset-new-pw" className="block text-xs font-medium text-slate-700 mb-1">
                    New Password
                  </label>
                  <input
                    id="reset-new-pw"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    placeholder="Minimum 6 characters"
                    value={resetNewPw}
                    onChange={(e) => setResetNewPw(e.target.value)}
                    className="w-full h-10 px-3 text-sm rounded-md border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E]"
                  />
                </div>
                <div>
                  <label htmlFor="reset-confirm-pw" className="block text-xs font-medium text-slate-700 mb-1">
                    Confirm New Password
                  </label>
                  <input
                    id="reset-confirm-pw"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    placeholder="Re-enter new password"
                    value={resetConfirmPw}
                    onChange={(e) => setResetConfirmPw(e.target.value)}
                    className="w-full h-10 px-3 text-sm rounded-md border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={resetBusy}
                  className="w-full h-10 px-4 flex items-center justify-center gap-2 bg-[#0F766E] hover:bg-[#0D655E] text-white text-sm font-semibold rounded-md cursor-pointer disabled:opacity-60"
                >
                  {resetBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                  <span>{resetBusy ? 'Updating...' : 'Save New Password'}</span>
                </button>
              </form>
            )
          ) : checkingSetup ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-[#0F766E]" />
              Checking workspace login setup...
            </div>
          ) : !adminConfigured ? (
            <form onSubmit={handleSetupAdmin} className="space-y-3.5">
              <div className="p-3 rounded-md bg-teal-50 border border-teal-200 text-xs text-teal-900">
                <div className="font-semibold flex items-center gap-1.5 mb-0.5">
                  <UserCheck className="w-4 h-4 text-[#0F766E]" />
                  First-Time Admin Account Setup
                </div>
                Set your single Admin Unique ID and password. Once saved, you can create up to 15+ Merchandiser Unique IDs inside Admin.
              </div>

              <div>
                <label htmlFor="setup-fullname" className="block text-xs font-medium text-slate-700 mb-1">
                  Admin Name
                </label>
                <input
                  id="setup-fullname"
                  type="text"
                  required
                  value={setupFullName}
                  onChange={(e) => setSetupFullName(e.target.value)}
                  className="w-full h-10 px-3 text-sm rounded-md border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E]"
                />
              </div>

              <div>
                <label htmlFor="setup-username" className="block text-xs font-medium text-slate-700 mb-1">
                  Admin Unique ID
                </label>
                <input
                  id="setup-username"
                  type="text"
                  required
                  autoComplete="username"
                  placeholder="e.g. admin"
                  value={setupUsername}
                  onChange={(e) => setSetupUsername(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono rounded-md border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E]"
                />
              </div>

              <div>
                <label htmlFor="setup-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Admin Email (Optional)
                </label>
                <input
                  id="setup-email"
                  type="email"
                  value={setupEmail}
                  onChange={(e) => setSetupEmail(e.target.value)}
                  className="w-full h-10 px-3 text-sm rounded-md border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E]"
                />
              </div>

              <div>
                <label htmlFor="setup-password" className="block text-xs font-medium text-slate-700 mb-1">
                  Create Password
                </label>
                <div className="relative">
                  <input
                    id="setup-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    placeholder="Minimum 6 characters"
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    className="w-full h-10 pl-3 pr-10 text-sm rounded-md border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="setup-confirm" className="block text-xs font-medium text-slate-700 mb-1">
                  Confirm Password
                </label>
                <input
                  id="setup-confirm"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  placeholder="Re-enter password"
                  value={setupConfirm}
                  onChange={(e) => setSetupConfirm(e.target.value)}
                  className="w-full h-10 px-3 text-sm rounded-md border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E]"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-10 px-4 flex items-center justify-center gap-2 bg-[#0F223D] hover:bg-[#173054] text-white text-sm font-semibold rounded-md transition-colors cursor-pointer disabled:opacity-60"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserCheck className="w-4 h-4" />}
                <span>{loading ? 'Creating Admin...' : 'Set Up Admin Login'}</span>
                {!loading && <ArrowRight className="w-4 h-4 ml-auto opacity-80" />}
              </button>
            </form>
          ) : (
            <form onSubmit={handlePasswordSubmit} className="space-y-3.5">
              <div>
                <label htmlFor="erp-username" className="block text-xs font-medium text-slate-700 mb-1">
                  Unique ID / Username
                </label>
                <input
                  id="erp-username"
                  type="text"
                  autoComplete="username"
                  placeholder="e.g. admin or merch.01"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono rounded-md border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E]"
                />
              </div>

              <div>
                <label htmlFor="erp-password" className="block text-xs font-medium text-slate-700 mb-1">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="erp-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Enter password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full h-10 pl-3 pr-10 text-sm rounded-md border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <div className="mt-1.5 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setForgotIdentifier((prev) => prev || username);
                      setForgotStatus(null);
                      setShowForgotHelp((v) => !v);
                    }}
                    className="text-xs font-medium text-[#0F766E] hover:underline cursor-pointer"
                  >
                    Forgot / Reset password?
                  </button>
                </div>
                {showForgotHelp && (
                  <div className="mt-2 p-3 rounded-md bg-slate-50 border border-slate-200 space-y-2 text-xs">
                    <div className="font-semibold text-slate-800">Send Password Reset Link</div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="Unique ID or email"
                        value={forgotIdentifier}
                        onChange={(e) => setForgotIdentifier(e.target.value)}
                        className="flex-1 h-9 px-2.5 text-xs rounded-md border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E]"
                      />
                      <button
                        type="button"
                        disabled={forgotBusy}
                        onClick={(e) => void handleForgotSubmit(e)}
                        className="h-9 px-3 rounded-md bg-[#0F223D] hover:bg-[#173054] text-white text-xs font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap"
                      >
                        {forgotBusy ? 'Sending...' : 'Send Link'}
                      </button>
                    </div>
                    {forgotStatus && (
                      <div
                        className={`p-2 rounded border ${
                          forgotStatus.tone === 'ok'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-amber-50 border-amber-200 text-amber-900'
                        }`}
                      >
                        {forgotStatus.text}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-10 px-4 flex items-center justify-center gap-2 bg-[#0F766E] hover:bg-[#0D655E] text-white text-sm font-semibold rounded-md transition-colors cursor-pointer disabled:opacity-60"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <KeyRound className="w-4 h-4" />
                )}
                <span>{loading ? 'Signing in...' : 'Sign in'}</span>
                {!loading && <ArrowRight className="w-4 h-4 ml-auto opacity-80" />}
              </button>
            </form>
          )}

          <div className="mt-6 pt-5 border-t border-slate-200 flex items-start gap-2.5 text-xs text-slate-500">
            <ShieldCheck className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
            <span>
              Protected Unique ID &amp; password access with salted hashing. Merchandiser IDs are
              created and managed solely by the Admin.
            </span>
          </div>
        </div>

        <div className="text-xs text-slate-400">
          © {new Date().getFullYear()} Ayngaran Apparels · Tiruppur, India
        </div>
      </div>
    </div>
  );
}

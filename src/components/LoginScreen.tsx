import React, { useState } from 'react';
import { ShieldCheck, ArrowRight, Loader2, Eye, EyeOff, KeyRound } from 'lucide-react';
import { setLocalSessionToken, signInWithGoogle } from '../lib/firebase.ts';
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
  const [googleLoading, setGoogleLoading] = useState(false);
  const [pwdLoading, setPwdLoading] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState('');

  async function handlePasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLocalError('');
    if (!username.trim() || !password) {
      setLocalError('Please enter both username and password.');
      return;
    }
    setPwdLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.token || !json.user) {
        setLocalError(json.error || 'Invalid username or password.');
        return;
      }
      setLocalSessionToken(json.token);
      onPasswordLogin({ user: json.user, permissions: json.permissions ?? {} });
    } catch {
      setLocalError('Unable to reach the server. Please try again.');
    } finally {
      setPwdLoading(false);
    }
  }

  async function handleGoogleLogin() {
    setLocalError('');
    setGoogleLoading(true);
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      if (code === 'auth/unauthorized-domain') {
        setLocalError(
          `This domain (${host}) is not authorised yet in Firebase. Open Firebase Console → Authentication → Settings → Authorised domains, click Add domain, paste "${host}", and try again.`,
        );
      } else if (code === 'auth/popup-blocked') {
        setLocalError(
          'Your browser blocked the Google sign-in popup. Please allow popups for this site or open the app in a full browser tab, then try again.',
        );
      } else if (code === 'auth/operation-not-allowed') {
        setLocalError(
          'Google Sign-In is disabled in Firebase. Open Firebase Console → Authentication → Sign-in method and enable Google.',
        );
      } else if (code === 'auth/popup-closed-by-user') {
        setLocalError('Google sign-in popup was closed before finishing. Please try again.');
      } else {
        const message =
          err instanceof Error ? err.message : 'Sign-in was cancelled or failed. Please try again.';
        setLocalError(message);
      }
    } finally {
      setGoogleLoading(false);
    }
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-white">
      {/* Left Architectural Textile Panel */}
      <div className="hidden lg:flex lg:col-span-7 relative bg-[#0F223D] overflow-hidden items-end">
        <img
          src="/src/assets/images/login_textile_floor_1798079009387.jpg"
          alt="Ayngaran Apparels knitting and fabric storage floor in Tiruppur"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-80"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0A1628]/95 via-[#0F223D]/45 to-[#0F223D]/25" />
        <div className="relative z-10 p-10 max-w-2xl">
          <div className="text-xs font-medium text-teal-300 tracking-wide mb-3">
            Tiruppur, Tamil Nadu · Export & Domestic Manufacturing
          </div>
          <h1 className="font-display text-3xl font-semibold text-white leading-tight [text-wrap:balance]">
            Integrated control from buyer enquiry to final container dispatch.
          </h1>
          <p className="mt-3 text-sm text-slate-200 leading-relaxed max-w-xl">
            Manage merchandising, live costing sheets, fabric rolls, trims approvals,
            purchasing, floor production, transactional stock ledgers, AI invoice OCR,
            and dedicated buyer & merchandiser portals on a single database.
          </p>
          <div className="mt-6 pt-5 border-t border-white/15 grid grid-cols-3 gap-6 text-xs">
            <div>
              <div className="font-mono text-lg font-semibold text-white tabular-nums">18</div>
              <div className="text-slate-300">Connected modules</div>
            </div>
            <div>
              <div className="font-mono text-lg font-semibold text-white tabular-nums">16</div>
              <div className="text-slate-300">Configurable roles</div>
            </div>
            <div>
              <div className="font-mono text-lg font-semibold text-white tabular-nums">22</div>
              <div className="text-slate-300">Relational SQL tables</div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Sign-In Column */}
      <div className="lg:col-span-5 flex flex-col justify-between px-8 py-10 sm:px-14 bg-white">
        <div>
          <BrandLogo />
        </div>

        <div className="my-auto py-8 max-w-sm w-full mx-auto">
          <h2 className="font-display text-2xl font-semibold text-[#0F223D] tracking-tight">
            Sign in to workspace
          </h2>
          <p className="mt-1.5 text-sm text-slate-500">
            Buyers and merchandisers can sign in with their assigned username and password. Admins can also continue with Google.
          </p>

          {(error || localError) && (
            <div className="mt-4 p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {error || localError}
            </div>
          )}

          {/* Username + Password Login Form */}
          <form onSubmit={handlePasswordSubmit} className="mt-6 space-y-3.5">
            <div>
              <label htmlFor="erp-username" className="block text-xs font-medium text-slate-700 mb-1">
                Username or Email
              </label>
              <input
                id="erp-username"
                type="text"
                autoComplete="username"
                placeholder="e.g. buyer.nordic or revathi.merch"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full h-10 px-3 text-sm rounded-md border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E]"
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
            </div>

            <button
              type="submit"
              disabled={pwdLoading || googleLoading}
              className="w-full h-10 px-4 flex items-center justify-center gap-2 bg-[#0F766E] hover:bg-[#0D655E] text-white text-sm font-semibold rounded-md transition-colors cursor-pointer disabled:opacity-60"
            >
              {pwdLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <KeyRound className="w-4 h-4" />
              )}
              <span>{pwdLoading ? 'Signing in...' : 'Sign in with Username'}</span>
              {!pwdLoading && <ArrowRight className="w-4 h-4 ml-auto opacity-80" />}
            </button>
          </form>

          <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
            <div className="flex-1 h-px bg-slate-200" />
            <span>or Admin Google Sign-In</span>
            <div className="flex-1 h-px bg-slate-200" />
          </div>

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={googleLoading || pwdLoading}
            className="w-full h-10 px-4 flex items-center justify-center gap-2.5 bg-[#0F223D] hover:bg-[#173054] text-white text-sm font-semibold rounded-md transition-colors cursor-pointer disabled:opacity-60"
          >
            {googleLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#FFFFFF"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
            )}
            <span>{googleLoading ? 'Signing in...' : 'Continue with Google'}</span>
          </button>

          <div className="mt-6 pt-5 border-t border-slate-200 flex items-start gap-2.5 text-xs text-slate-500">
            <ShieldCheck className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
            <span>
              Passwords are stored securely using salted hashing, and each Buyer login is
              restricted strictly to that buyer&apos;s own orders, samples, and shipments.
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

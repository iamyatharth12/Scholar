import React, { useEffect, useRef, useState } from 'react';
import {
  AuthApiError,
  fetchAuthStatus,
  loginWithSupabase,
  requestPasswordReset,
  signUpWithSupabase,
} from '../api/authApi';
import type { AuthUser } from '../types/contributions';
import { BrandMark } from './BrandMark';

interface LoginViewProps {
  onSuccess: (user: AuthUser) => void;
  onCancel: () => void;
}

export const LoginView: React.FC<LoginViewProps> = ({ onSuccess, onCancel }) => {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [authConfigured, setAuthConfigured] = useState<boolean | null>(null);
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;

  useEffect(() => {
    const controller = new AbortController();
    fetchAuthStatus(controller.signal)
      .then((status) => {
        setAuthConfigured(status.authConfigured);
        if (status.user) {
          onSuccessRef.current(status.user);
        }
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        console.error('[auth] Failed to check sign-in availability:', err);
        setAuthConfigured(false);
      });
    return () => {
      controller.abort();
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setError(null);
    setNotice(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Please enter a password with at least 6 characters.');
      return;
    }
    if (mode === 'signup' && name.trim().length < 2) {
      setError('Please enter your full name to create an account.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === 'login') {
        const signedInUser = await loginWithSupabase(trimmedEmail, password);
        onSuccess(signedInUser);
      } else {
        const result = await signUpWithSupabase(name.trim(), trimmedEmail, password);
        if (result.emailConfirmationRequired || !result.user) {
          setNotice(
            result.message ||
              'Account created. Confirm your email address before signing in.',
          );
          setMode('login');
          setPassword('');
        } else {
          onSuccess(result.user);
        }
      }
    } catch (err) {
      if (err instanceof AuthApiError) {
        setError(err.message);
      } else {
        console.error('[auth] Unexpected sign-in error:', err);
        setError(
          mode === 'login'
            ? 'Couldn’t sign you in. Try again.'
            : 'Couldn’t create your account. Try again.',
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotPassword = async () => {
    setError(null);
    setNotice(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setNotice('Enter your email address above, then click Forgot password again.');
      return;
    }
    setIsSubmitting(true);
    try {
      const msg = await requestPasswordReset(trimmedEmail);
      setNotice(msg);
    } catch (err) {
      if (err instanceof AuthApiError) {
        setError(err.message);
      } else {
        console.error('[auth] Unexpected password reset error:', err);
        setError('Couldn’t send the password reset link. Try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen w-full scholr-ambient-bg flex flex-col items-center justify-center px-gutter-md py-gutter-lg relative overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute -top-24 -left-24 w-[420px] h-[420px] rounded-full bg-[#7DB1FF]/45 blur-[100px]" />
        <div className="absolute -bottom-28 -right-20 w-[440px] h-[440px] rounded-full bg-[#74A9FF]/45 blur-[110px]" />
        <div className="absolute top-1/4 right-1/4 w-[300px] h-[300px] rounded-full bg-[#F7E7CE]/60 blur-[90px]" />
      </div>

      <div className="relative z-10 w-full max-w-[358px] md:max-w-[440px] mb-3 flex justify-start">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-1.5 font-label text-label-md text-light-on-surface-variant hover:text-light-primary transition-colors py-1"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            arrow_back
          </span>
          <span>Back to Discover</span>
        </button>
      </div>

      <section
        aria-label={mode === 'login' ? 'Sign in to Scholar' : 'Create a Scholar account'}
        className="relative z-10 liquid-frost liquid-frost-login w-full max-w-[358px] md:max-w-[440px] px-6 py-8 md:px-10 md:py-11 flex flex-col"
      >
        <div className="flex items-center justify-center mb-5 md:mb-7">
          <BrandMark size="md" textClassName="text-headline-md" />
        </div>

        <div className="text-center mb-6 md:mb-8">
          <h1 className="font-headline text-headline-lg-mobile md:text-headline-lg text-light-on-surface mb-1.5 md:mb-2">
            {mode === 'login' ? 'Sign in to Scholar' : 'Create your account'}
          </h1>
          <p className="font-body text-body-md md:text-body-lg text-light-on-surface-variant">
            Sign in to upload campus photos, write school reviews, and submit faculty updates.
          </p>
        </div>

        {authConfigured === false && (
          <div
            role="status"
            className="mb-4 px-3.5 py-2.5 rounded-[14px] bg-amber-50 border border-amber-200 text-amber-950 font-body text-body-md"
          >
            Sign-in is currently unavailable. Please try again later.
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-4 px-3.5 py-2.5 rounded-[14px] bg-light-error-container text-light-on-error-container font-body text-body-md"
          >
            {error}
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="mb-4 px-3.5 py-2.5 rounded-[14px] bg-mint-glass border border-mint-border text-light-on-primary-container font-body text-body-md"
          >
            {notice}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 md:gap-5" noValidate>
          {mode === 'signup' && (
            <label className="flex flex-col gap-1.5 w-full">
              <span className="font-label text-label-md text-light-on-surface">
                Full name
              </span>
              <input
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter your full name"
                className="w-full px-3.5 md:px-gutter-md py-2.5 md:py-3 rounded-[14px] bg-white/80 backdrop-blur-sm border border-light-outline-variant text-light-on-surface font-body text-body-md placeholder:text-light-on-surface-variant focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none"
              />
            </label>
          )}

          <label className="flex flex-col gap-1.5 w-full">
            <span className="font-label text-label-md text-light-on-surface">
              Email address
            </span>
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Enter your email"
              className="w-full px-3.5 md:px-gutter-md py-2.5 md:py-3 rounded-[14px] bg-white/80 backdrop-blur-sm border border-light-outline-variant text-light-on-surface font-body text-body-md placeholder:text-light-on-surface-variant focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none"
            />
          </label>

          <div className="flex flex-col gap-1.5 md:gap-2">
            <label className="flex flex-col gap-1.5 w-full">
              <span className="font-label text-label-md text-light-on-surface">
                Password
              </span>
              <div className="relative flex items-center">
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full pl-3.5 md:pl-gutter-md pr-11 py-2.5 md:py-3 rounded-[14px] bg-white/80 backdrop-blur-sm border border-light-outline-variant text-light-on-surface font-body text-body-md placeholder:text-light-on-surface-variant focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none"
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 p-1 rounded-full text-light-primary hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
                >
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    {showPassword ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>
            </label>

            {mode === 'login' && (
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={isSubmitting || authConfigured === false}
                  onClick={handleForgotPassword}
                  className="font-label text-label-md text-light-primary underline underline-offset-4 hover:opacity-80 disabled:opacity-50"
                >
                  Forgot password?
                </button>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={isSubmitting || authConfigured === false}
            aria-busy={isSubmitting}
            className="w-full mt-1 md:mt-2 min-h-[46px] inline-flex items-center justify-center gap-2 px-gutter-lg py-3 md:py-3.5 rounded-[14px] bg-light-primary text-light-on-primary font-label text-label-lg shadow-[0_6px_16px_-4px_rgba(23,82,209,0.45)] hover:opacity-95 active:scale-[0.98] disabled:opacity-55 disabled:cursor-not-allowed transition-[transform,opacity] duration-[120ms] ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2"
          >
            {isSubmitting ? (
              <>
                <span
                  aria-hidden="true"
                  className="w-4 h-4 rounded-full border-2 border-white/35 border-t-white animate-spin"
                />
                <span>{mode === 'login' ? 'Signing in…' : 'Creating account…'}</span>
              </>
            ) : (
              <span>{mode === 'login' ? 'Log in' : 'Create account'}</span>
            )}
          </button>
        </form>

        <p className="text-center mt-5 md:mt-6 font-body text-body-md text-light-on-surface">
          <span>
            {mode === 'login'
              ? 'Don’t have an account?'
              : 'Already have an account?'}
          </span>
          <button
            type="button"
            onClick={() => {
              setMode((m) => (m === 'login' ? 'signup' : 'login'));
              setError(null);
              setNotice(null);
            }}
            className="font-label text-label-md md:text-label-lg text-light-primary underline underline-offset-4 ml-1 hover:opacity-80"
          >
            {mode === 'login' ? 'Create an account' : 'Log in'}
          </button>
        </p>
      </section>
    </main>
  );
};

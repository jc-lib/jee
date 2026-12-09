import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { SECURITY_QUESTIONS, type StudentProfile } from '../types';
import { apiRequest, setStudentToken } from '../lib/api';

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (cfg: {
            client_id: string;
            callback: (res: { credential?: string }) => void;
          }) => void;
          renderButton: (
            el: HTMLElement,
            opts: {
              theme?: string;
              size?: string;
              width?: number;
              text?: string;
              shape?: string;
            }
          ) => void;
        };
      };
    };
  }
}

interface AuthModalProps {
  open: boolean;
  initialMode: 'signin' | 'signup';
  reasonMessage?: string | null;
  googleClientId: string;
  onClose: () => void;
  onAuthenticated: (student: StudentProfile) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  initialMode,
  reasonMessage,
  googleClientId,
  onClose,
  onAuthenticated,
}) => {
  const [tab, setTab] = useState<'signin' | 'register' | 'reset'>(
    initialMode === 'signup' ? 'register' : 'signin'
  );
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  // Email Sign-In
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPwd, setLoginPwd] = useState('');

  // Email Register
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPwd, setRegPwd] = useState('');
  const [regSecQ, setRegSecQ] = useState(SECURITY_QUESTIONS[0]);
  const [regSecA, setRegSecA] = useState('');

  // Reset Password
  const [resetEmail, setResetEmail] = useState('');
  const [resetSecQ, setResetSecQ] = useState(SECURITY_QUESTIONS[0]);
  const [resetSecA, setResetSecA] = useState('');
  const [resetNewPwd, setResetNewPwd] = useState('');
  const [resetConfPwd, setResetConfPwd] = useState('');

  const googleBtnRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setTab(initialMode === 'signup' ? 'register' : 'signin');
    setError(null);
    setInfo(null);
    setShowEmailForm(!googleClientId);
  }, [initialMode, open, googleClientId]);

  useEffect(() => {
    if (!open || !googleClientId) return;

    let cancelled = false;
    const renderGoogleButton = () => {
      if (cancelled || !googleBtnRef.current || !window.google?.accounts?.id) return;
      googleBtnRef.current.innerHTML = '';
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: async (response: { credential?: string }) => {
          if (!response.credential) return;
          setBusy(true);
          setError(null);
          try {
            const res = await apiRequest<{ token: string; student: StudentProfile }>(
              '/api/auth/student/google',
              { method: 'POST', body: { credential: response.credential } }
            );
            setStudentToken(res.token);
            onAuthenticated(res.student);
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Google sign-in failed.');
          } finally {
            setBusy(false);
          }
        },
      });
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'outline',
        size: 'large',
        width: 340,
        text: initialMode === 'signup' ? 'signup_with' : 'continue_with',
        shape: 'rectangular',
      });
    };

    if (window.google?.accounts?.id) {
      renderGoogleButton();
      return () => {
        cancelled = true;
      };
    }

    const existing = document.getElementById('gsi-client-script') as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', renderGoogleButton);
      return () => {
        cancelled = true;
        existing.removeEventListener('load', renderGoogleButton);
      };
    }

    const script = document.createElement('script');
    script.id = 'gsi-client-script';
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = renderGoogleButton;
    document.head.appendChild(script);
    return () => {
      cancelled = true;
    };
  }, [open, googleClientId, initialMode, onAuthenticated]);

  if (!open) return null;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ token: string; student: StudentProfile }>(
        '/api/auth/student/login',
        { method: 'POST', body: { email: loginEmail, password: loginPwd } }
      );
      setStudentToken(res.token);
      onAuthenticated(res.student);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid email or password.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ token: string; student: StudentProfile }>(
        '/api/auth/student/register',
        {
          method: 'POST',
          body: {
            full_name: regName,
            email: regEmail,
            password: regPwd,
            security_question: regSecQ,
            security_answer: regSecA,
          },
        }
      );
      setStudentToken(res.token);
      onAuthenticated(res.student);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (resetNewPwd !== resetConfPwd) {
      setError('New password and confirmation do not match.');
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>(
        '/api/auth/student/reset-password',
        {
          method: 'POST',
          body: {
            email: resetEmail,
            security_question: resetSecQ,
            security_answer: resetSecA,
            new_password: resetNewPwd,
          },
        }
      );
      setInfo(res.message);
      setTab('signin');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden my-auto">
        {/* Header */}
        <div className="bg-[#0D2754] text-white px-6 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src={`${import.meta.env.BASE_URL}jee-mock-emblem.png`}
              alt="JEE Mock"
              className="w-9 h-9 rounded-full bg-white p-0.5 object-contain shrink-0"
            />
            <div>
              <h2 className="text-base font-extrabold leading-tight">
                {initialMode === 'signup' ? 'Create Student Account' : 'Sign In to JEE Mock'}
              </h2>
              <p className="text-xs text-blue-200">Save scores, track history & download PDF booklets</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-blue-200 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {reasonMessage && (
            <div className="px-3.5 py-2.5 rounded-lg bg-blue-50 border border-blue-200 text-xs font-medium text-blue-900">
              {reasonMessage}
            </div>
          )}

          {error && (
            <div className="px-3.5 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700">
              {error}
            </div>
          )}
          {info && (
            <div className="px-3.5 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-700">
              {info}
            </div>
          )}

          {/* Primary Google Authentication */}
          <div className="space-y-2.5">
            {googleClientId ? (
              <div className="flex flex-col items-center">
                <div ref={googleBtnRef} className="min-h-[44px] flex items-center justify-center" />
                {busy && <p className="text-xs text-slate-500 mt-1.5">Verifying with Google…</p>}
              </div>
            ) : (
              <div className="px-3.5 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                Google Sign-In is ready once <code className="font-mono font-semibold">GOOGLE_CLIENT_ID</code> is set in Cloudflare Pages. You can sign in or register with email below.
              </div>
            )}
          </div>

          {/* Toggle Divider for Email / Security Question Auth */}
          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-slate-200" />
            <button
              type="button"
              onClick={() => setShowEmailForm((v) => !v)}
              className="mx-3 text-xs font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
            >
              {showEmailForm ? 'Hide email & password options' : 'Or use email & password'}
            </button>
            <div className="flex-grow border-t border-slate-200" />
          </div>

          {showEmailForm && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-lg text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setTab('signin')}
                  className={`py-1.5 rounded-md cursor-pointer ${
                    tab === 'signin' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => setTab('register')}
                  className={`py-1.5 rounded-md cursor-pointer ${
                    tab === 'register' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Register
                </button>
                <button
                  type="button"
                  onClick={() => setTab('reset')}
                  className={`py-1.5 rounded-md cursor-pointer ${
                    tab === 'reset' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Reset
                </button>
              </div>

              {tab === 'signin' && (
                <form onSubmit={handleLogin} className="space-y-3">
                  <input
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="Email address"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <input
                    type="password"
                    required
                    value={loginPwd}
                    onChange={(e) => setLoginPwd(e.target.value)}
                    placeholder="Password"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full py-2.5 bg-[#1351B4] hover:bg-[#0F3D8A] disabled:opacity-60 text-white text-sm font-bold rounded-lg cursor-pointer"
                  >
                    {busy ? 'Signing in…' : 'Sign In'}
                  </button>
                </form>
              )}

              {tab === 'register' && (
                <form onSubmit={handleRegister} className="space-y-3">
                  <input
                    type="text"
                    required
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="Full Name"
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <input
                    type="email"
                    required
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="Email address"
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={regPwd}
                    onChange={(e) => setRegPwd(e.target.value)}
                    placeholder="Password (min 6 chars)"
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <select
                    value={regSecQ}
                    onChange={(e) => setRegSecQ(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {SECURITY_QUESTIONS.map((q) => (
                      <option key={q} value={q}>
                        {q}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    value={regSecA}
                    onChange={(e) => setRegSecA(e.target.value)}
                    placeholder="Security answer (for password recovery)"
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full py-2.5 bg-[#F57C00] hover:bg-[#E65100] disabled:opacity-60 text-white text-sm font-bold rounded-lg cursor-pointer"
                  >
                    {busy ? 'Creating Account…' : 'Create Account'}
                  </button>
                </form>
              )}

              {tab === 'reset' && (
                <form onSubmit={handleReset} className="space-y-3">
                  <input
                    type="email"
                    required
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    placeholder="Registered Email"
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <select
                    value={resetSecQ}
                    onChange={(e) => setResetSecQ(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {SECURITY_QUESTIONS.map((q) => (
                      <option key={q} value={q}>
                        {q}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    value={resetSecA}
                    onChange={(e) => setResetSecA(e.target.value)}
                    placeholder="Your Security Answer"
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={resetNewPwd}
                    onChange={(e) => setResetNewPwd(e.target.value)}
                    placeholder="New Password (min 6 chars)"
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={resetConfPwd}
                    onChange={(e) => setResetConfPwd(e.target.value)}
                    placeholder="Confirm New Password"
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full py-2.5 bg-[#1351B4] hover:bg-[#0F3D8A] disabled:opacity-60 text-white text-sm font-bold rounded-lg cursor-pointer"
                  >
                    {busy ? 'Resetting…' : 'Reset Password'}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

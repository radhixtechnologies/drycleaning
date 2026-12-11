import React, { useState } from 'react';
import { Lock, User, ShieldCheck, Eye, EyeOff, KeyRound, Loader2, X, CheckCircle2 } from 'lucide-react';
import { apiFetch, setToken } from '../api';

export default function LoginPage({ onLogin, noticeMessage = '' }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Forgot Password / Reset Code modal state
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotStep, setForgotStep] = useState('request'); // 'request' | 'reset'
  const [resetUsername, setResetUsername] = useState('');
  const [resetNote, setResetNote] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotError, setForgotError] = useState('');
  const [forgotSuccess, setForgotSuccess] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanUser = username.trim();
    if (!cleanUser || !password) {
      setError('Please enter both username and password.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: { username: cleanUser, password }
      });
      setToken(data.token);
      onLogin(data.user, data.sessionTimeoutMinutes);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleForgotRequest = async (e) => {
    e.preventDefault();
    if (!resetUsername.trim()) {
      setForgotError('Username is required.');
      return;
    }
    setForgotError('');
    setForgotSuccess('');
    setForgotLoading(true);
    try {
      const data = await apiFetch('/api/auth/forgot-password', {
        method: 'POST',
        body: { username: resetUsername.trim(), note: resetNote.trim() }
      });
      setForgotSuccess(data.message);
    } catch (err) {
      setForgotError(err.message);
    } finally {
      setForgotLoading(false);
    }
  };

  const handleResetWithCode = async (e) => {
    e.preventDefault();
    if (!resetUsername.trim() || !resetCode.trim() || newPassword.length < 6) {
      setForgotError('Enter your username, the reset code, and a new password (at least 6 characters).');
      return;
    }
    setForgotError('');
    setForgotSuccess('');
    setForgotLoading(true);
    try {
      const data = await apiFetch('/api/auth/reset-password', {
        method: 'POST',
        body: {
          username: resetUsername.trim(),
          resetCode: resetCode.trim(),
          newPassword
        }
      });
      setForgotSuccess(data.message);
      setResetCode('');
      setNewPassword('');
    } catch (err) {
      setForgotError(err.message);
    } finally {
      setForgotLoading(false);
    }
  };

  const openForgotModal = () => {
    setResetUsername(username.trim());
    setForgotError('');
    setForgotSuccess('');
    setForgotStep('request');
    setForgotOpen(true);
  };

  return (
    <div className="min-h-screen bg-[#0B0B0E] text-zinc-100 flex flex-col lg:flex-row">
      {/* Left Brand Showcase */}
      <div className="lg:w-1/2 flex flex-col items-center justify-center p-8 lg:p-12 bg-[radial-gradient(circle_at_center,rgba(212,175,55,0.08)_0%,rgba(11,11,14,1)_68%)] border-b lg:border-b-0 lg:border-r border-amber-500/15">
        <div className="max-w-sm w-full flex flex-col items-center justify-center">
          <img
            src="/logo.png"
            alt="Super Dry Cleaning Studio"
            className="w-72 sm:w-80 object-contain drop-shadow-[0_12px_40px_rgba(212,175,55,0.18)] select-none"
          />
        </div>
      </div>

      {/* Right Sign-In Form */}
      <div className="lg:w-1/2 flex items-center justify-center p-6 sm:p-12 bg-zinc-950">
        <div className="w-full max-w-md space-y-6 bg-[#101014] border border-amber-500/20 rounded-2xl p-6 sm:p-8 shadow-2xl">
          <div>
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-amber-400" /> Super Dry Cleaners
            </h2>
            <p className="text-sm font-semibold text-amber-300 mt-1">
              Sign In
            </p>
          </div>

          {noticeMessage && !error && (
            <div className="bg-amber-950/60 border border-amber-500/40 text-amber-200 text-xs rounded-lg px-3.5 py-2.5">
              {noticeMessage}
            </div>
          )}

          {error && (
            <div role="alert" className="bg-rose-950/70 border border-rose-500/50 text-rose-200 text-xs rounded-lg px-3.5 py-2.5">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <label htmlFor="login-username" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Username
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-zinc-500 absolute left-3 top-3" />
                <input
                  id="login-username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter your username"
                  className="w-full bg-zinc-900 border border-zinc-700 focus:border-amber-500 rounded-lg pl-9 pr-3 py-2.5 text-sm text-white outline-none transition"
                  required
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="login-password" className="block text-xs font-medium text-zinc-300">
                  Password
                </label>
                <button
                  type="button"
                  onClick={openForgotModal}
                  className="text-xs text-amber-400 hover:text-amber-300 font-medium cursor-pointer"
                >
                  Forgot Password?
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-zinc-500 absolute left-3 top-3" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full bg-zinc-900 border border-zinc-700 focus:border-amber-500 rounded-lg pl-9 pr-10 py-2.5 text-sm text-white outline-none transition"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-2.5 p-0.5 text-zinc-400 hover:text-amber-300 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 bg-gradient-to-r from-amber-500 to-yellow-600 hover:from-amber-400 hover:to-yellow-500 text-zinc-950 font-bold py-2.5 rounded-lg text-sm shadow-lg cursor-pointer disabled:opacity-60 transition"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {loading ? 'Signing In...' : 'Sign In'}
            </button>
          </form>
        </div>
      </div>

      {/* Forgot Password & One-Time Reset Modal */}
      {forgotOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#121217] border border-amber-500/30 rounded-2xl p-6 space-y-4 shadow-2xl text-zinc-100">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-amber-200 flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-amber-400" /> Password Recovery
              </h3>
              <button
                onClick={() => setForgotOpen(false)}
                className="p-1 text-zinc-400 hover:text-white rounded-lg cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 bg-zinc-900 p-1 rounded-xl border border-zinc-800 text-xs">
              <button
                type="button"
                onClick={() => {
                  setForgotStep('request');
                  setForgotError('');
                  setForgotSuccess('');
                }}
                className={`py-1.5 rounded-lg font-semibold cursor-pointer ${
                  forgotStep === 'request' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                1. Request Reset
              </button>
              <button
                type="button"
                onClick={() => {
                  setForgotStep('reset');
                  setForgotError('');
                  setForgotSuccess('');
                }}
                className={`py-1.5 rounded-lg font-semibold cursor-pointer ${
                  forgotStep === 'reset' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                2. Enter Reset Code
              </button>
            </div>

            {forgotError && (
              <div className="bg-rose-950/70 border border-rose-500/50 text-rose-200 text-xs rounded-lg px-3 py-2">
                {forgotError}
              </div>
            )}
            {forgotSuccess && (
              <div className="bg-emerald-950/70 border border-emerald-500/50 text-emerald-200 text-xs rounded-lg px-3 py-2 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>{forgotSuccess}</span>
              </div>
            )}

            {forgotStep === 'request' ? (
              <form onSubmit={handleForgotRequest} className="space-y-3 text-xs">
                <p className="text-zinc-400">
                  Submit a password reset request to the Super Admin. Once the Super Admin issues your one-time reset code,
                  switch to <strong className="text-amber-300">Enter Reset Code</strong> to set a new password.
                </p>
                <div>
                  <label className="block text-zinc-300 mb-1">Username *</label>
                  <input
                    type="text"
                    value={resetUsername}
                    onChange={(e) => setResetUsername(e.target.value)}
                    placeholder="Enter your username"
                    className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-amber-500"
                    required
                  />
                </div>
                <div>
                  <label className="block text-zinc-300 mb-1">Note for Super Admin (Optional)</label>
                  <input
                    type="text"
                    value={resetNote}
                    onChange={(e) => setResetNote(e.target.value)}
                    placeholder="e.g. Store counter staff password forgotten"
                    className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-amber-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={forgotLoading}
                  className="w-full bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold py-2 rounded-lg text-xs cursor-pointer disabled:opacity-60"
                >
                  {forgotLoading ? 'Submitting...' : 'Send Reset Request'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleResetWithCode} className="space-y-3 text-xs">
                <div>
                  <label className="block text-zinc-300 mb-1">Username *</label>
                  <input
                    type="text"
                    value={resetUsername}
                    onChange={(e) => setResetUsername(e.target.value)}
                    placeholder="Enter your username"
                    className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-amber-500"
                    required
                  />
                </div>
                <div>
                  <label className="block text-zinc-300 mb-1">One-Time Reset Code *</label>
                  <input
                    type="text"
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value.toUpperCase())}
                    placeholder="8-character code from Super Admin"
                    className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-sm font-mono uppercase text-white outline-none focus:border-amber-500"
                    required
                  />
                </div>
                <div>
                  <label className="block text-zinc-300 mb-1">New Password (min 6 chars) *</label>
                  <div className="relative">
                    <input
                      type={showNewPassword ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Enter new password"
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-lg pl-3 pr-9 py-2 text-sm text-white outline-none focus:border-amber-500"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((v) => !v)}
                      className="absolute right-2.5 top-2 text-zinc-400 hover:text-amber-300 cursor-pointer"
                    >
                      {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={forgotLoading}
                  className="w-full bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold py-2 rounded-lg text-xs cursor-pointer disabled:opacity-60"
                >
                  {forgotLoading ? 'Updating Password...' : 'Reset Password'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

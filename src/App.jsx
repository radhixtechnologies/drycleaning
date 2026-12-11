import React, { useEffect, useRef, useState } from 'react';
import { LogOut, MessageCircle, Eye, EyeOff } from 'lucide-react';
import { apiFetch, getToken, setToken, onUnauthorized, ROLE_ROUTES } from './api';
import LoginPage from './pages/LoginPage';
import SuperAdminPanel from './pages/SuperAdminPanel';
import StoreAdminPanel from './pages/StoreAdminPanel';
import WorkshopPanel from './pages/WorkshopPanel';
import WhatsAppDrawer from './components/WhatsAppDrawer';

function syncPath(targetPath) {
  if (window.location.pathname !== targetPath) {
    window.history.replaceState(null, '', targetPath);
  }
}

export default function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);
  const [loginNotice, setLoginNotice] = useState('');
  const [routeNotice, setRouteNotice] = useState('');
  const [timeoutMinutes, setTimeoutMinutes] = useState(30);
  const [waOpen, setWaOpen] = useState(false);
  const [waLogs, setWaLogs] = useState([]);

  // Change password modal
  const [pwdModalOpen, setPwdModalOpen] = useState(false);
  const [pwdForm, setPwdForm] = useState({ currentPassword: '', newPassword: '' });
  const [showPwd, setShowPwd] = useState(false);
  const [pwdMsg, setPwdMsg] = useState({ text: '', type: '' });

  const lastActivityRef = useRef(Date.now());

  const loadWaLogs = async (activeUser = user) => {
    if (!activeUser) return;
    try {
      if (activeUser.role === 'super_admin') {
        const data = await apiFetch('/api/admin/whatsapp-logs');
        setWaLogs(data.logs);
      } else if (activeUser.role === 'store_admin') {
        const data = await apiFetch('/api/store/whatsapp-logs');
        setWaLogs(data.logs);
      }
    } catch {
      // Workshop/delivery roles don't view WhatsApp dispatch logs
    }
  };

  const clearSessionToLogin = (notice = '') => {
    setToken(null);
    setUser(null);
    setWaLogs([]);
    setLoginNotice(notice);
    syncPath('/login');
  };

  // Register global 401 handler (backend inactivity / revoked session)
  useEffect(() => {
    onUnauthorized((msg) => {
      clearSessionToLogin(msg || 'Your session expired. Please sign in again.');
    });
  }, []);

  // Initial auth verification & direct-URL protection
  useEffect(() => {
    const requestedPath = window.location.pathname;
    const token = getToken();
    if (!token) {
      if (requestedPath && requestedPath !== '/' && requestedPath !== '/login') {
        setLoginNotice('Please sign in to access that dashboard.');
      }
      syncPath('/login');
      setChecking(false);
      return;
    }

    apiFetch('/api/auth/me')
      .then((data) => {
        setUser(data.user);
        if (data.sessionTimeoutMinutes) setTimeoutMinutes(data.sessionTimeoutMinutes);
        const allowedPath = ROLE_ROUTES[data.user.role] || '/';
        if (requestedPath !== '/' && requestedPath !== '/login' && requestedPath !== allowedPath) {
          setRouteNotice(`Access restricted for ${requestedPath}: redirected to your authorized dashboard.`);
          setTimeout(() => setRouteNotice(''), 5000);
        }
        syncPath(allowedPath);
        if (data.user.must_change_password) {
          setPwdModalOpen(true);
        }
        loadWaLogs(data.user);
      })
      .catch(() => {
        clearSessionToLogin('Session expired. Please sign in again.');
      })
      .finally(() => setChecking(false));
  }, []);

  // Enforce role-based URL route even if browser history changes
  useEffect(() => {
    const handleRouteCheck = () => {
      const path = window.location.pathname;
      if (!user) {
        if (path !== '/login') {
          setLoginNotice('Please sign in to access that dashboard.');
          syncPath('/login');
        }
        return;
      }
      const allowedPath = ROLE_ROUTES[user.role] || '/';
      if (path !== allowedPath) {
        setRouteNotice('Unauthorized dashboard URL blocked. Returned to your assigned workspace.');
        setTimeout(() => setRouteNotice(''), 5000);
        syncPath(allowedPath);
      }
    };

    window.addEventListener('popstate', handleRouteCheck);
    return () => window.removeEventListener('popstate', handleRouteCheck);
  }, [user]);

  // Automatic logout after inactivity
  useEffect(() => {
    if (!user) return;
    lastActivityRef.current = Date.now();

    const bump = () => {
      lastActivityRef.current = Date.now();
    };
    const events = ['mousemove', 'keydown', 'mousedown', 'touchstart', 'scroll'];
    events.forEach((ev) => window.addEventListener(ev, bump, { passive: true }));

    const timer = setInterval(() => {
      const idleMs = Date.now() - lastActivityRef.current;
      if (idleMs > timeoutMinutes * 60 * 1000) {
        apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
        clearSessionToLogin(`Signed out automatically after ${timeoutMinutes} minutes of inactivity.`);
      }
    }, 15000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, bump));
      clearInterval(timer);
    };
  }, [user, timeoutMinutes]);

  const handleLogin = (loggedUser, serverTimeout) => {
    setLoginNotice('');
    setRouteNotice('');
    if (serverTimeout) setTimeoutMinutes(serverTimeout);
    setUser(loggedUser);
    lastActivityRef.current = Date.now();
    syncPath(ROLE_ROUTES[loggedUser.role] || '/');
    if (loggedUser.must_change_password) {
      setPwdModalOpen(true);
    }
    loadWaLogs(loggedUser);
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors on logout
    }
    clearSessionToLogin('You have been signed out.');
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPwdMsg({ text: '', type: '' });
    try {
      await apiFetch('/api/auth/change-password', { method: 'POST', body: pwdForm });
      setPwdMsg({ text: 'Password updated successfully.', type: 'ok' });
      setPwdForm({ currentPassword: '', newPassword: '' });
      setUser((prev) => (prev ? { ...prev, must_change_password: false } : prev));
      setTimeout(() => setPwdModalOpen(false), 1200);
    } catch (err) {
      setPwdMsg({ text: err.message, type: 'err' });
    }
  };

  if (checking) {
    return (
      <div className="min-h-screen bg-[#0B0B0E] text-amber-300 flex items-center justify-center text-sm font-semibold">
        Loading Super Dry Cleaning Studio...
      </div>
    );
  }

  if (!user) {
    return <LoginPage onLogin={handleLogin} noticeMessage={loginNotice} />;
  }

  const isSplitWorkspace = user.role === 'super_admin' || user.role === 'store_admin';

  return (
    <div
      className={
        isSplitWorkspace
          ? 'min-h-screen lg:h-screen lg:overflow-hidden flex flex-col bg-[#F7F5F0] print:h-auto print:overflow-visible'
          : 'min-h-screen flex flex-col bg-[#F7F5F0]'
      }
    >
      {/* Top Navigation */}
      <header className="no-print shrink-0 bg-white/95 backdrop-blur-md text-zinc-900 border-b border-amber-400/30 shadow-xs sticky top-0 z-40">
        <div className="w-full px-3 sm:px-6 py-2 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center pl-1 sm:pl-6">
            <img
              src="/logo.png"
              alt="Super Dry Cleaning Studio"
              className="h-12 sm:h-14 w-auto object-contain contrast-115 saturate-115 drop-shadow-[0_1px_2px_rgba(168,127,25,0.25)]"
            />
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5">
            {(user.role === 'super_admin' || user.role === 'store_admin') && (
              <button
                onClick={() => {
                  loadWaLogs();
                  setWaOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-800 text-xs font-semibold cursor-pointer transition"
              >
                <MessageCircle className="w-3.5 h-3.5" /> WhatsApp ({waLogs.length})
              </button>
            )}

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-amber-400/50 text-amber-300 text-xs font-semibold cursor-pointer transition"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign Out
            </button>
          </div>
        </div>
      </header>

      {routeNotice && (
        <div className="no-print shrink-0 max-w-7xl w-full mx-auto px-4 pt-3">
          <div className="bg-amber-100 border border-amber-300 text-amber-950 text-xs font-medium px-4 py-2 rounded-xl">
            {routeNotice}
          </div>
        </div>
      )}

      {/* Active Role Workspace */}
      <main
        className={
          isSplitWorkspace
            ? 'flex-1 w-full px-3 sm:px-4 py-4 lg:min-h-0 lg:overflow-hidden lg:flex lg:flex-col print:h-auto print:overflow-visible print:block'
            : 'flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6'
        }
      >
        {user.role === 'super_admin' && (
          <SuperAdminPanel
            user={user}
            onWhatsAppTriggered={() => loadWaLogs(user)}
            onOpenChangePassword={() => {
              setPwdMsg({ text: '', type: '' });
              setPwdModalOpen(true);
            }}
          />
        )}
        {user.role === 'store_admin' && <StoreAdminPanel user={user} onWhatsAppTriggered={() => loadWaLogs(user)} />}
        {user.role === 'workshop' && <WorkshopPanel user={user} />}
      </main>

      <WhatsAppDrawer open={waOpen} onClose={() => setWaOpen(false)} logs={waLogs} />

      {/* Change Password Modal */}
      {pwdModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 no-print">
          <form onSubmit={handleChangePassword} className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-3 shadow-2xl">
            <h3 className="font-bold text-sm text-zinc-900">Change Your Password</h3>
            {user.must_change_password && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2">
                Your password was recently reset by the Super Admin. Please set a personal password.
              </p>
            )}
            {pwdMsg.text && (
              <div
                className={`text-xs rounded-lg p-2 ${
                  pwdMsg.type === 'ok' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
                }`}
              >
                {pwdMsg.text}
              </div>
            )}
            <div>
              <label className="text-xs font-medium text-zinc-700">Current Password</label>
              <input
                type={showPwd ? 'text' : 'password'}
                value={pwdForm.currentPassword}
                onChange={(e) => setPwdForm((p) => ({ ...p, currentPassword: e.target.value }))}
                className="w-full mt-1 border border-zinc-300 rounded-lg px-3 py-2 text-xs"
                required
              />
            </div>
            <div>
              <label className="text-xs font-medium text-zinc-700">New Password (min 6 chars)</label>
              <div className="relative">
                <input
                  type={showPwd ? 'text' : 'password'}
                  value={pwdForm.newPassword}
                  onChange={(e) => setPwdForm((p) => ({ ...p, newPassword: e.target.value }))}
                  className="w-full mt-1 border border-zinc-300 rounded-lg pl-3 pr-9 py-2 text-xs"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  className="absolute right-2.5 top-3 text-zinc-500 cursor-pointer"
                >
                  {showPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setPwdModalOpen(false)} className="px-3 py-1.5 text-xs border rounded-lg cursor-pointer">
                Close
              </button>
              <button type="submit" className="px-4 py-1.5 text-xs bg-zinc-900 text-amber-300 font-semibold rounded-lg cursor-pointer">
                Update Password
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

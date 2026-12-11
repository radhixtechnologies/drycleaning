import express from 'express';
import {
  verifyPassword,
  hashPassword,
  signToken,
  generateSessionId,
  verifyResetCode
} from '../utils/auth.js';
import {
  requireAuth,
  getClientMeta,
  logLoginActivity,
  getSessionTimeoutMinutes,
  logAudit
} from '../middleware/auth.js';

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const SESSION_MAX_AGE_MS = 1000 * 60 * 60 * 24; // 24 hours absolute max; inactivity checks timeout

// Tracks brute-force attempts per IP+username even when username does not exist
const unknownAttemptWindow = new Map();

export function createAuthRouter(db) {
  const router = express.Router();

  const findUserByLogin = (rawUsername, withStoreJoin = false) => {
    const cleanUser = String(rawUsername || '').trim().toLowerCase();
    if (!cleanUser) return { cleanUser: '', user: null };
    const sql = withStoreJoin
      ? `SELECT u.*, s.code as store_code, s.name as store_name, s.is_active as store_is_active
         FROM users u
         LEFT JOIN stores s ON u.store_id = s.id
         WHERE u.username = ?`
      : 'SELECT * FROM users WHERE username = ?';
    const stmt = db.prepare(sql);
    let user = stmt.get(cleanUser);
    const collapsed = cleanUser.replace(/\s+/g, '');
    if (!user && collapsed && collapsed !== cleanUser) {
      user = stmt.get(collapsed);
    }
    return { cleanUser, user };
  };

  router.post('/login', (req, res) => {
    const { username, password } = req.body || {};
    const { cleanUser, user } = findUserByLogin(username, true);
    const meta = getClientMeta(req);

    if (!cleanUser || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    const rateKey = `${meta.ipAddress}:${cleanUser.replace(/\s+/g, '') || cleanUser}`;
    const rateEntry = unknownAttemptWindow.get(rateKey);
    if (rateEntry && rateEntry.lockedUntil > Date.now()) {
      const mins = Math.ceil((rateEntry.lockedUntil - Date.now()) / 60000);
      return res.status(429).json({ error: `Too many failed login attempts. Try again in ${mins} minute(s).` });
    }

    if (!user) {
      const nextCount = (rateEntry?.count || 0) + 1;
      unknownAttemptWindow.set(rateKey, {
        count: nextCount,
        lockedUntil: nextCount >= MAX_FAILED_ATTEMPTS ? Date.now() + LOCKOUT_MS : 0
      });
      logLoginActivity(db, {
        username: cleanUser,
        eventType: nextCount >= MAX_FAILED_ATTEMPTS ? 'login_locked' : 'login_failed',
        ...meta,
        detail: 'Unknown username'
      });
      if (nextCount >= MAX_FAILED_ATTEMPTS) {
        return res.status(429).json({ error: 'Too many failed login attempts. Try again in 15 minutes.' });
      }
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    if (!user.is_active) {
      logLoginActivity(db, {
        username: cleanUser,
        userId: user.id,
        eventType: 'login_failed',
        ...meta,
        detail: 'Deactivated account attempted login'
      });
      return res.status(403).json({ error: 'Your account has been deactivated. Contact Super Admin.' });
    }

    if (user.locked_until && Number(user.locked_until) > Date.now()) {
      const mins = Math.ceil((Number(user.locked_until) - Date.now()) / 60000);
      logLoginActivity(db, {
        username: cleanUser,
        userId: user.id,
        eventType: 'login_locked',
        ...meta,
        detail: `Account locked (${mins}m remaining)`
      });
      return res.status(429).json({
        error: `Account temporarily locked due to repeated failed attempts. Try again in ${mins} minute(s).`
      });
    }

    if (!verifyPassword(String(password), user.password_hash)) {
      const attempts = Number(user.failed_login_attempts || 0) + 1;
      if (attempts >= MAX_FAILED_ATTEMPTS) {
        const lockUntil = Date.now() + LOCKOUT_MS;
        db.prepare('UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?').run(
          attempts,
          lockUntil,
          user.id
        );
        logLoginActivity(db, {
          username: cleanUser,
          userId: user.id,
          eventType: 'login_locked',
          ...meta,
          detail: `Locked for 15 minutes after ${attempts} failed attempts`
        });
        logAudit(db, {
          storeId: user.store_id,
          userId: user.id,
          actionType: 'ACCOUNT_LOCKED',
          entityType: 'user',
          entityId: cleanUser,
          reason: `${attempts} consecutive failed login attempts`
        });
        return res.status(429).json({
          error: 'Account temporarily locked for 15 minutes due to repeated failed login attempts.'
        });
      }

      db.prepare('UPDATE users SET failed_login_attempts = ? WHERE id = ?').run(attempts, user.id);
      logLoginActivity(db, {
        username: cleanUser,
        userId: user.id,
        eventType: 'login_failed',
        ...meta,
        detail: `Invalid password (attempt ${attempts}/${MAX_FAILED_ATTEMPTS})`
      });
      const remaining = MAX_FAILED_ATTEMPTS - attempts;
      return res.status(401).json({
        error: `Invalid username or password. ${remaining} attempt(s) remaining before temporary lock.`
      });
    }

    if ((user.role === 'store_admin' || user.role === 'delivery') && user.store_id && user.store_is_active === 0) {
      logLoginActivity(db, {
        username: cleanUser,
        userId: user.id,
        eventType: 'login_failed',
        ...meta,
        detail: 'Assigned store is deactivated'
      });
      return res.status(403).json({ error: 'Your assigned store is currently deactivated. Contact Super Admin.' });
    }

    unknownAttemptWindow.delete(rateKey);

    const jti = generateSessionId();
    const now = Date.now();
    const expiresAt = now + SESSION_MAX_AGE_MS;

    db.prepare(
      "UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = datetime('now', 'localtime') WHERE id = ?"
    ).run(user.id);

    db.prepare(
      `INSERT INTO user_sessions (token_id, user_id, ip_address, user_agent, last_activity_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(jti, user.id, meta.ipAddress, meta.userAgent, now, expiresAt);

    logLoginActivity(db, {
      username: cleanUser,
      userId: user.id,
      eventType: 'login_success',
      ...meta,
      detail: `Signed in as ${user.role}${user.store_code ? ` (${user.store_code})` : ''}`
    });

    const token = signToken({ id: user.id, role: user.role, storeId: user.store_id, jti }, SESSION_MAX_AGE_MS);
    const sessionTimeoutMinutes = getSessionTimeoutMinutes(db);

    res.json({
      token,
      sessionTimeoutMinutes,
      user: {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        role: user.role,
        store_id: user.store_id,
        store_code: user.store_code,
        store_name: user.store_name,
        must_change_password: Boolean(user.must_change_password)
      }
    });
  });

  router.post('/logout', requireAuth(db), (req, res) => {
    const meta = getClientMeta(req);
    db.prepare('UPDATE user_sessions SET revoked = 1 WHERE token_id = ?').run(req.sessionId);
    logLoginActivity(db, {
      username: req.user.username,
      userId: req.user.id,
      eventType: 'logout',
      ...meta,
      detail: 'User signed out'
    });
    res.json({ ok: true });
  });

  router.get('/me', requireAuth(db), (req, res) => {
    res.json({
      user: {
        id: req.user.id,
        username: req.user.username,
        full_name: req.user.full_name,
        role: req.user.role,
        store_id: req.user.store_id,
        store_code: req.user.store_code || null,
        store_name: req.user.store_name || null,
        must_change_password: Boolean(req.user.must_change_password)
      },
      sessionTimeoutMinutes: getSessionTimeoutMinutes(db)
    });
  });

  // Request password reset (submitted to Super Admin; does not reveal if username exists)
  router.post('/forgot-password', (req, res) => {
    const { username, note = '' } = req.body || {};
    const { cleanUser, user } = findUserByLogin(username, false);
    if (!cleanUser) {
      return res.status(400).json({ error: 'Username is required' });
    }
    const meta = getClientMeta(req);

    if (user && user.is_active) {
      db.prepare(
        `INSERT INTO password_reset_requests (user_id, username, status, requested_note)
         VALUES (?, ?, 'pending', ?)`
      ).run(user.id, user.username, String(note || '').trim().slice(0, 300));

      logLoginActivity(db, {
        username: user.username,
        userId: user.id,
        eventType: 'password_reset_requested',
        ...meta,
        detail: note ? `Note: ${String(note).slice(0, 120)}` : 'Requested reset code from Super Admin'
      });

      logAudit(db, {
        storeId: user.store_id,
        userId: user.id,
        actionType: 'PASSWORD_RESET_REQUESTED',
        entityType: 'user',
        entityId: user.username,
        reason: String(note || 'User requested password reset').trim()
      });
    }

    res.json({
      message:
        'If an active account exists for that username, a password reset request has been logged for the Super Admin. Once issued a one-time reset code, use "Enter Reset Code" below.'
    });
  });

  // Complete password reset using one-time reset code issued by Super Admin
  router.post('/reset-password', (req, res) => {
    const { username, resetCode, newPassword } = req.body || {};
    const { cleanUser, user } = findUserByLogin(username, false);
    const meta = getClientMeta(req);

    if (!cleanUser || !resetCode?.trim() || !newPassword) {
      return res.status(400).json({ error: 'Username, reset code, and new password are required' });
    }
    if (String(newPassword).length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters long' });
    }

    if (!user || !user.is_active) {
      return res.status(400).json({ error: 'Invalid username or reset code' });
    }

    const reqRow = db
      .prepare(
        `SELECT * FROM password_reset_requests
         WHERE user_id = ? AND status = 'issued'
         ORDER BY id DESC LIMIT 1`
      )
      .get(user.id);

    if (!reqRow || !reqRow.expires_at || Date.now() > Number(reqRow.expires_at)) {
      return res.status(400).json({ error: 'Reset code is invalid or expired. Request a new code from Super Admin.' });
    }

    if (!verifyResetCode(resetCode, reqRow.reset_code_hash)) {
      logLoginActivity(db, {
        username: cleanUser,
        userId: user.id,
        eventType: 'login_failed',
        ...meta,
        detail: 'Invalid password reset code entered'
      });
      return res.status(400).json({ error: 'Invalid username or reset code' });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        'UPDATE users SET password_hash = ?, failed_login_attempts = 0, locked_until = NULL, must_change_password = 0 WHERE id = ?'
      ).run(hashPassword(String(newPassword)), user.id);

      db.prepare("UPDATE password_reset_requests SET status = 'used' WHERE id = ?").run(reqRow.id);
      db.prepare('UPDATE user_sessions SET revoked = 1 WHERE user_id = ?').run(user.id);

      logLoginActivity(db, {
        username: cleanUser,
        userId: user.id,
        eventType: 'password_reset_completed',
        ...meta,
        detail: 'Password reset completed using one-time code'
      });

      logAudit(db, {
        storeId: user.store_id,
        userId: user.id,
        actionType: 'PASSWORD_RESET_COMPLETED',
        entityType: 'user',
        entityId: cleanUser
      });

      db.exec('COMMIT');
      res.json({ ok: true, message: 'Password updated successfully. You can now sign in.' });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err.message });
    }
  });

  // Self-service change password for authenticated user
  router.post('/change-password', requireAuth(db), (req, res) => {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ error: 'Current password and a new password (min 6 chars) are required' });
    }
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!verifyPassword(String(currentPassword), user.password_hash)) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(
      hashPassword(String(newPassword)),
      user.id
    );
    logLoginActivity(db, {
      username: user.username,
      userId: user.id,
      eventType: 'password_changed',
      ...getClientMeta(req),
      detail: 'User changed their password'
    });
    res.json({ ok: true });
  });

  return router;
}

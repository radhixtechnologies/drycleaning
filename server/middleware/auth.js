import { verifyToken } from '../utils/auth.js';

export function getClientMeta(req) {
  const fwd = req.headers['x-forwarded-for'];
  const ipAddress = (Array.isArray(fwd) ? fwd[0] : String(fwd || '')).split(',')[0].trim() || req.socket?.remoteAddress || '';
  const userAgent = String(req.headers['user-agent'] || '').slice(0, 240);
  return { ipAddress, userAgent };
}

export function logLoginActivity(db, { username, userId = null, eventType, ipAddress = '', userAgent = '', detail = '' }) {
  db.prepare(
    `INSERT INTO login_activity (username, user_id, event_type, ip_address, user_agent, detail)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(String(username || '').toLowerCase(), userId, eventType, ipAddress, userAgent, detail);
}

export function getSessionTimeoutMinutes(db) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get('session_timeout_minutes');
  const parsed = Number(row?.value);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 30;
}

export function requireAuth(db) {
  return (req, res, next) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const payload = verifyToken(token);
    if (!payload || !payload.jti) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }

    let session = db.prepare('SELECT * FROM user_sessions WHERE token_id = ?').get(payload.jti);
    const isServerless = Boolean(process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME);
    if (!session && isServerless && payload.id) {
      const now = Date.now();
      const expiresAt = payload.exp || now + 7 * 24 * 60 * 60 * 1000;
      const meta = getClientMeta(req);
      db.prepare(
        `INSERT INTO user_sessions (user_id, token_id, ip_address, user_agent, last_activity_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(payload.id, payload.jti, meta.ipAddress, meta.userAgent, now, expiresAt);
      session = db.prepare('SELECT * FROM user_sessions WHERE token_id = ?').get(payload.jti);
    }
    if (!session || session.revoked || Date.now() > Number(session.expires_at)) {
      return res.status(401).json({ error: 'Session is no longer active. Please sign in again.', code: 'SESSION_EXPIRED' });
    }

    const timeoutMs = getSessionTimeoutMinutes(db) * 60 * 1000;
    if (Date.now() - Number(session.last_activity_at) > timeoutMs) {
      db.prepare('UPDATE user_sessions SET revoked = 1 WHERE id = ?').run(session.id);
      const userRow = db.prepare('SELECT id, username FROM users WHERE id = ?').get(session.user_id);
      const meta = getClientMeta(req);
      logLoginActivity(db, {
        username: userRow?.username || 'unknown',
        userId: session.user_id,
        eventType: 'session_expired',
        ...meta,
        detail: 'Auto-logged out due to inactivity'
      });
      return res.status(401).json({ error: 'Session expired due to inactivity. Please sign in again.', code: 'SESSION_EXPIRED' });
    }

    const user = db
      .prepare(
        `SELECT u.id, u.username, u.full_name, u.role, u.store_id, u.is_active, u.must_change_password,
                s.code as store_code, s.name as store_name, s.is_active as store_is_active
         FROM users u
         LEFT JOIN stores s ON u.store_id = s.id
         WHERE u.id = ?`
      )
      .get(payload.id);

    if (!user || !user.is_active) {
      return res.status(401).json({ error: 'Account disabled or not found' });
    }

    if ((user.role === 'store_admin' || user.role === 'delivery') && user.store_id && user.store_is_active === 0) {
      return res.status(403).json({ error: 'Your assigned store is currently deactivated. Contact Super Admin.' });
    }

    db.prepare('UPDATE user_sessions SET last_activity_at = ? WHERE id = ?').run(Date.now(), session.id);

    req.user = user;
    req.sessionId = payload.jti;
    next();
  };
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden: insufficient permissions' });
    }
    next();
  };
}

export function logAudit(db, { storeId = null, userId = null, actionType, entityType, entityId, oldValue = '', newValue = '', reason = '', metadata = {} }) {
  db.prepare(
    `INSERT INTO audit_logs (store_id, user_id, action_type, entity_type, entity_id, old_value, new_value, reason, metadata_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    storeId,
    userId,
    actionType,
    entityType,
    String(entityId),
    String(oldValue ?? ''),
    String(newValue ?? ''),
    reason || '',
    JSON.stringify(metadata || {})
  );
}

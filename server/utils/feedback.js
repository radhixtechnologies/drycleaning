import { logAudit } from '../middleware/auth.js';

export const FEEDBACK_TYPES = [
  'customer_service',
  'product_quality',
  'garment_care',
  'delivery_pickup',
  'workshop_qc',
  'complaint',
  'suggestion'
];

export const FEEDBACK_SOURCES = [
  'store_admin',
  'workshop',
  'super_admin',
  'customer_walkin',
  'whatsapp'
];

export const FEEDBACK_STATUSES = ['open', 'in_review', 'resolved', 'closed'];

const FEEDBACK_SELECT = `
  SELECT f.*,
         s.code as store_code,
         s.name as store_name,
         c.name as customer_name,
         c.customer_code,
         c.phone as customer_phone,
         b.bill_number,
         b.total_amount as bill_total_amount,
         b.status as bill_status,
         bi.garment_id,
         bi.garment_name,
         bi.color as garment_color,
         bi.service_name,
         u1.full_name as submitted_by_name,
         u1.role as submitted_by_role,
         u2.full_name as replied_by_name
  FROM feedbacks f
  LEFT JOIN stores s ON f.store_id = s.id
  LEFT JOIN customers c ON f.customer_id = c.id
  LEFT JOIN bills b ON f.bill_id = b.id
  LEFT JOIN bill_items bi ON f.garment_item_id = bi.id
  LEFT JOIN users u1 ON f.submitted_by_user_id = u1.id
  LEFT JOIN users u2 ON f.replied_by_user_id = u2.id
`;

export function listFeedbacks(db, { storeId = null, feedbackType = '', status = '', minRating = null, maxRating = null, q = '' } = {}) {
  const conditions = [];
  const params = [];

  if (storeId) {
    conditions.push('f.store_id = ?');
    params.push(Number(storeId));
  }
  if (feedbackType && FEEDBACK_TYPES.includes(feedbackType)) {
    conditions.push('f.feedback_type = ?');
    params.push(feedbackType);
  }
  if (status && FEEDBACK_STATUSES.includes(status)) {
    conditions.push('f.status = ?');
    params.push(status);
  }
  if (minRating) {
    conditions.push('f.rating >= ?');
    params.push(Number(minRating));
  }
  if (maxRating) {
    conditions.push('f.rating <= ?');
    params.push(Number(maxRating));
  }
  if (String(q || '').trim()) {
    const like = `%${String(q).trim()}%`;
    conditions.push(
      `(f.subject LIKE ? OR f.message LIKE ? OR f.product_name LIKE ? OR c.name LIKE ? OR c.customer_code LIKE ? OR b.bill_number LIKE ? OR bi.garment_id LIKE ? OR s.code LIKE ? OR s.name LIKE ?)`
    );
    params.push(like, like, like, like, like, like, like, like, like);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const feedbacks = db
    .prepare(
      `${FEEDBACK_SELECT}
       ${whereClause}
       ORDER BY CASE WHEN f.status = 'open' THEN 0 WHEN f.status = 'in_review' THEN 1 ELSE 2 END, f.id DESC
       LIMIT 200`
    )
    .all(...params);

  // Overall & store/category breakdown computed across the scoped store (or all stores for Super Admin)
  const baseRows = storeId
    ? db.prepare(`${FEEDBACK_SELECT} WHERE f.store_id = ? ORDER BY f.id DESC`).all(Number(storeId))
    : db.prepare(`${FEEDBACK_SELECT} ORDER BY f.id DESC`).all();

  const totalCount = baseRows.length;
  const openCount = baseRows.filter((r) => r.status === 'open').length;
  const inReviewCount = baseRows.filter((r) => r.status === 'in_review').length;
  const resolvedCount = baseRows.filter((r) => r.status === 'resolved' || r.status === 'closed').length;
  const complaintsCount = baseRows.filter((r) => r.feedback_type === 'complaint' || Number(r.rating) <= 2).length;
  const positiveCount = baseRows.filter((r) => Number(r.rating) >= 4).length;
  const avgRating = totalCount
    ? Number((baseRows.reduce((s, r) => s + Number(r.rating || 0), 0) / totalCount).toFixed(2))
    : 0;

  const ratingBreakdown = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  baseRows.forEach((r) => {
    const k = Math.max(1, Math.min(5, Number(r.rating) || 5));
    ratingBreakdown[k] += 1;
  });

  const typeBreakdown = FEEDBACK_TYPES.map((t) => {
    const matched = baseRows.filter((r) => r.feedback_type === t);
    const cnt = matched.length;
    return {
      feedback_type: t,
      count: cnt,
      open_count: matched.filter((r) => r.status === 'open' || r.status === 'in_review').length,
      avg_rating: cnt ? Number((matched.reduce((s, r) => s + Number(r.rating || 0), 0) / cnt).toFixed(1)) : 0
    };
  });

  const stores = db.prepare('SELECT id, code, name, is_active FROM stores ORDER BY id ASC').all();
  const storeSummary = stores.map((st) => {
    const stRows = baseRows.filter((r) => r.store_id === st.id);
    const cnt = stRows.length;
    return {
      store_id: st.id,
      store_code: st.code,
      store_name: st.name,
      is_active: st.is_active,
      total_count: cnt,
      open_count: stRows.filter((r) => r.status === 'open' || r.status === 'in_review').length,
      positive_count: stRows.filter((r) => Number(r.rating) >= 4).length,
      negative_count: stRows.filter((r) => Number(r.rating) <= 2 || r.feedback_type === 'complaint').length,
      avg_rating: cnt ? Number((stRows.reduce((s, r) => s + Number(r.rating || 0), 0) / cnt).toFixed(1)) : 0
    };
  });

  return {
    feedbacks,
    summary: {
      totalCount,
      openCount,
      inReviewCount,
      resolvedCount,
      complaintsCount,
      positiveCount,
      avgRating,
      ratingBreakdown,
      typeBreakdown
    },
    storeSummary
  };
}

export function createFeedback(db, {
  storeId = null,
  customerId = null,
  billId = null,
  garmentItemId = null,
  submittedByUserId = null,
  feedbackType = 'customer_service',
  sourcePanel = 'store_admin',
  rating = 5,
  productName = '',
  subject = '',
  message = ''
}) {
  const cleanMessage = String(message || '').trim();
  if (!cleanMessage) {
    const err = new Error('Feedback message is required');
    err.statusCode = 400;
    throw err;
  }

  const safeType = FEEDBACK_TYPES.includes(feedbackType) ? feedbackType : 'customer_service';
  const safeSource = FEEDBACK_SOURCES.includes(sourcePanel) ? sourcePanel : 'store_admin';
  const safeRating = Math.round(Number(rating));
  if (Number.isNaN(safeRating) || safeRating < 1 || safeRating > 5) {
    const err = new Error('Rating must be between 1 and 5 stars');
    err.statusCode = 400;
    throw err;
  }

  let resolvedStoreId = storeId ? Number(storeId) : null;
  let resolvedCustomerId = customerId ? Number(customerId) : null;
  let resolvedBillId = billId ? Number(billId) : null;
  const resolvedItemId = garmentItemId ? Number(garmentItemId) : null;
  let resolvedProductName = String(productName || '').trim();

  if (resolvedItemId) {
    const item = db.prepare('SELECT * FROM bill_items WHERE id = ?').get(resolvedItemId);
    if (!item) {
      const err = new Error('Referenced garment item not found');
      err.statusCode = 404;
      throw err;
    }
    resolvedBillId = resolvedBillId || item.bill_id;
    resolvedStoreId = resolvedStoreId || item.store_id;
    if (!resolvedProductName) {
      resolvedProductName = `${item.garment_name} (${item.color}) — ${item.service_name}`;
    }
  }

  if (resolvedBillId) {
    const bill = db.prepare('SELECT * FROM bills WHERE id = ?').get(resolvedBillId);
    if (!bill) {
      const err = new Error('Referenced bill not found');
      err.statusCode = 404;
      throw err;
    }
    resolvedStoreId = resolvedStoreId || bill.store_id;
    resolvedCustomerId = resolvedCustomerId || bill.customer_id;
  }

  if (resolvedCustomerId && !resolvedStoreId) {
    const cust = db.prepare('SELECT home_store_id FROM customers WHERE id = ?').get(resolvedCustomerId);
    if (cust) resolvedStoreId = cust.home_store_id;
  }

  const info = db
    .prepare(
      `INSERT INTO feedbacks (
        store_id, customer_id, bill_id, garment_item_id, submitted_by_user_id,
        feedback_type, source_panel, rating, product_name, subject, message, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open')`
    )
    .run(
      resolvedStoreId,
      resolvedCustomerId,
      resolvedBillId,
      resolvedItemId,
      submittedByUserId,
      safeType,
      safeSource,
      safeRating,
      resolvedProductName,
      String(subject || '').trim(),
      cleanMessage
    );

  logAudit(db, {
    storeId: resolvedStoreId,
    userId: submittedByUserId,
    actionType: 'FEEDBACK_SUBMITTED',
    entityType: 'feedback',
    entityId: String(info.lastInsertRowid),
    newValue: `${safeType} (${safeRating}★)`,
    reason: String(subject || cleanMessage).slice(0, 120)
  });

  return db.prepare(`${FEEDBACK_SELECT} WHERE f.id = ?`).get(info.lastInsertRowid);
}

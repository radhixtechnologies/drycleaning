import express from 'express';
import { ensureDefaultStoreAdmins } from '../db.js';
import { requireAuth, requireRole, logAudit, logLoginActivity } from '../middleware/auth.js';
import { hashPassword, generateResetCode, hashResetCode } from '../utils/auth.js';
import { formatCustomerId } from '../utils/idGenerator.js';
import { listFeedbacks, createFeedback, FEEDBACK_STATUSES } from '../utils/feedback.js';
import { toLocalIsoDate, normalizePhone, buildPeriodFilter, computeStoreAnalytics } from '../utils/analytics.js';

const EXPENSE_CATEGORIES = ['chemical', 'rent', 'petrol', 'salary', 'utilities', 'maintenance', 'packaging', 'other'];
const EXPENSE_PAY_MODES = ['cash', 'upi', 'card', 'bank_transfer'];

function isValidIsoDate(val) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(val || '').trim());
}

function csvCell(val) {
  const s = String(val ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function createAdminRouter(db) {
  const router = express.Router();
  router.use(requireAuth(db), requireRole('super_admin'));

  // Multi-Store Owner Dashboard (Dynamic across all configured stores)
  router.get('/dashboard', (req, res) => {
    const today = toLocalIsoDate(new Date());
    const stores = db.prepare('SELECT * FROM stores ORDER BY is_active DESC, id ASC').all();

    const storeMetrics = stores.map((store) => {
      const revenue = db
        .prepare("SELECT COALESCE(SUM(total_amount), 0) as total, COUNT(*) as order_count FROM bills WHERE store_id = ? AND status NOT IN ('cancelled', 'refunded')")
        .get(store.id);

      const todayOrders = db
        .prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(total_amount), 0) as rev FROM bills WHERE store_id = ? AND date(created_at) = date('now', 'localtime') AND status NOT IN ('cancelled', 'refunded')")
        .get(store.id);

      const pendingDeliveries = db
        .prepare("SELECT COUNT(*) as cnt FROM bills WHERE store_id = ? AND status IN ('tags_pending', 'active', 'in_workshop', 'ready')")
        .get(store.id).cnt;

      const delayedDeliveries = db
        .prepare("SELECT COUNT(*) as cnt FROM bills WHERE store_id = ? AND status IN ('tags_pending', 'active', 'in_workshop', 'ready') AND delivery_date < ?")
        .get(store.id, today).cnt;

      const rejectedReprocessed = db
        .prepare('SELECT COALESCE(SUM(reprocess_count), 0) as cnt FROM bill_items WHERE store_id = ?')
        .get(store.id).cnt;

      const sentToWorkshopToday = db
        .prepare(
          `SELECT COUNT(*) as cnt FROM audit_logs
           WHERE store_id = ? AND action_type = 'SENT_TO_WORKSHOP' AND date(created_at) = date('now', 'localtime')`
        )
        .get(store.id).cnt;

      const dispatchedBackToday = db
        .prepare(
          `SELECT COUNT(*) as cnt FROM audit_logs
           WHERE store_id = ? AND action_type = 'WORKSHOP_STAGE_UPDATED' AND new_value = 'dispatched_to_store' AND date(created_at) = date('now', 'localtime')`
        )
        .get(store.id).cnt;

      const receivedAtStoreToday = db
        .prepare(
          `SELECT COUNT(*) as cnt FROM audit_logs
           WHERE store_id = ? AND action_type = 'RECEIVED_AT_STORE' AND date(created_at) = date('now', 'localtime')`
        )
        .get(store.id).cnt;

      const collectionRows = db
        .prepare(
          `SELECT mode, COALESCE(SUM(CASE WHEN kind = 'refund' THEN -amount ELSE amount END), 0) as net
           FROM payment_transactions
           WHERE store_id = ?
           GROUP BY mode`
        )
        .all(store.id);
      const collection = { cash: 0, upi: 0, card: 0 };
      collectionRows.forEach((r) => {
        collection[r.mode] = Number(r.net || 0);
      });

      return {
        ...store,
        total_revenue: Number(revenue.total || 0),
        total_orders: revenue.order_count,
        today_orders: todayOrders.cnt,
        today_revenue: Number(todayOrders.rev || 0),
        pending_deliveries: pendingDeliveries,
        delayed_deliveries: delayedDeliveries,
        rejected_reprocessed: rejectedReprocessed,
        sent_to_workshop_today: sentToWorkshopToday,
        dispatched_back_today: dispatchedBackToday,
        received_at_store_today: receivedAtStoreToday,
        collection
      };
    });

    const repeatCustomers = db
      .prepare('SELECT COUNT(*) as cnt FROM (SELECT customer_id FROM bills GROUP BY customer_id HAVING COUNT(*) > 1)')
      .get().cnt;

    const totalCustomers = db.prepare('SELECT COUNT(*) as cnt FROM customers').get().cnt;

    const staffPerformance = db
      .prepare(
        `SELECT u.id, u.full_name, u.role, s.code as store_code, s.name as store_name,
                COUNT(b.id) as bills_created,
                COALESCE(SUM(CASE WHEN b.status NOT IN ('cancelled', 'refunded') THEN b.total_amount ELSE 0 END), 0) as revenue_generated
         FROM users u
         LEFT JOIN stores s ON u.store_id = s.id
         LEFT JOIN bills b ON b.created_by_user_id = u.id
         WHERE u.role IN ('store_admin', 'super_admin')
         GROUP BY u.id
         ORDER BY revenue_generated DESC`
      )
      .all();

    const pendingApprovals = db
      .prepare("SELECT COUNT(*) as cnt FROM cancellation_requests WHERE status = 'pending'")
      .get().cnt;

    const pendingPasswordResets = db
      .prepare("SELECT COUNT(*) as cnt FROM password_reset_requests WHERE status = 'pending'")
      .get().cnt;

    const openFeedbacks = db
      .prepare("SELECT COUNT(*) as cnt FROM feedbacks WHERE status IN ('open', 'in_review')")
      .get().cnt;

    const activeStoreCount = stores.filter((s) => s.is_active === 1).length;

    const last7DaysDates = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000);
      last7DaysDates.push({
        date: toLocalIsoDate(d),
        label: d.toLocaleDateString('en-IN', { weekday: 'short' })
      });
    }
    const dayStoreRows = db
      .prepare(
        `SELECT date(created_at) as day, store_id,
                COUNT(*) as orders,
                COALESCE(SUM(total_amount), 0) as revenue
         FROM bills
         WHERE date(created_at) >= ? AND date(created_at) <= ? AND status NOT IN ('cancelled', 'refunded')
         GROUP BY date(created_at), store_id`
      )
      .all(last7DaysDates[0].date, last7DaysDates[last7DaysDates.length - 1].date);

    const dayStoreLookup = new Map();
    for (const r of dayStoreRows) {
      dayStoreLookup.set(`${r.day}|${r.store_id}`, {
        orders: Number(r.orders || 0),
        revenue: Number(r.revenue || 0)
      });
    }

    const activeBranchList = stores.filter((s) => s.is_active === 1);
    const last7DaysRevenue = last7DaysDates.map(({ date, label }) => {
      const byStore = activeBranchList.map((st) => {
        const hit = dayStoreLookup.get(`${date}|${st.id}`);
        return {
          store_id: st.id,
          code: st.code,
          name: st.name,
          orders: hit ? hit.orders : 0,
          revenue: hit ? hit.revenue : 0
        };
      });
      const totalDayOrders = dayStoreRows
        .filter((r) => r.day === date)
        .reduce((sum, r) => sum + Number(r.orders || 0), 0);
      const totalDayRev = dayStoreRows
        .filter((r) => r.day === date)
        .reduce((sum, r) => sum + Number(r.revenue || 0), 0);
      return {
        date,
        label,
        orders: totalDayOrders,
        revenue: Number(totalDayRev.toFixed(2)),
        byStore
      };
    });

    res.json({
      storeMetrics,
      last7DaysRevenue,
      summary: {
        activeStoreCount,
        totalStoreCount: stores.length,
        totalRevenue: storeMetrics.reduce((a, b) => a + b.total_revenue, 0),
        totalOrders: storeMetrics.reduce((a, b) => a + b.total_orders, 0),
        pendingDeliveries: storeMetrics.reduce((a, b) => a + b.pending_deliveries, 0),
        delayedDeliveries: storeMetrics.reduce((a, b) => a + b.delayed_deliveries, 0),
        rejectedReprocessed: storeMetrics.reduce((a, b) => a + b.rejected_reprocessed, 0),
        repeatCustomers,
        totalCustomers,
        pendingApprovals,
        pendingPasswordResets,
        openFeedbacks
      },
      staffPerformance
    });
  });

  // Per-Store Owner Analytics with Date / Month / Year / Custom Range Filters
  router.get('/store-analytics', (req, res) => {
    const data = computeStoreAnalytics(db, {
      storeId: req.query.storeId ? Number(req.query.storeId) : null,
      filterType: String(req.query.filterType || 'month'),
      dateVal: req.query.date,
      monthVal: req.query.month,
      yearVal: req.query.year,
      fromVal: req.query.from,
      toVal: req.query.to,
      page: req.query.page,
      limit: req.query.limit
    });
    res.json(data);
  });

  // Get single hydrated bill with items for Owner View / Print Bill & Tags
  router.get('/bills/:id', (req, res) => {
    const bill = db
      .prepare(
        `SELECT b.*, c.name as customer_name, c.phone as customer_phone, c.customer_code, c.address as customer_address,
                s.name as store_name, s.code as store_code
         FROM bills b
         JOIN customers c ON b.customer_id = c.id
         JOIN stores s ON b.store_id = s.id
         WHERE b.id = ?`
      )
      .get(Number(req.params.id));

    if (!bill) return res.status(404).json({ error: 'Bill not found' });

    const items = db
      .prepare(
        `SELECT bi.*, srv.name as service_name, srv.tag_material
         FROM bill_items bi
         JOIN services srv ON bi.service_id = srv.id
         WHERE bi.bill_id = ?
         ORDER BY bi.id ASC`
      )
      .all(bill.id);

    const settingsRows = db.prepare('SELECT key, value FROM settings').all();
    const settings = Object.fromEntries(settingsRows.map((r) => [r.key, r.value]));

    res.json({
      bill: {
        ...bill,
        gstin: bill.gstin || settings.gstin || '',
        business_name: settings.business_name || 'Super Dry Cleaning Studio',
        business_address: settings.business_address || '',
        upi_id: settings.upi_id || 'superdrycleaners@upi',
        upi_payee_name: settings.upi_payee_name || settings.business_name || 'Super Dry Cleaning Studio',
        items
      }
    });
  });

  // Direct Super Admin Bill Cancel / Refund & Status Override
  router.post('/bills/:id/cancel', (req, res) => {
    const billId = Number(req.params.id);
    const { mode = 'cancel', reason = '', refundAmount = 0, refundMode = '' } = req.body || {};
    if (!['cancel', 'refund'].includes(mode)) {
      return res.status(400).json({ error: 'mode must be cancel or refund' });
    }
    if (!String(reason || '').trim()) {
      return res.status(400).json({ error: 'Reason is mandatory for bill cancellation or refund' });
    }

    const bill = db.prepare('SELECT * FROM bills WHERE id = ?').get(billId);
    if (!bill) return res.status(404).json({ error: 'Bill not found' });
    if (['cancelled', 'refunded'].includes(bill.status)) {
      return res.status(400).json({ error: `Bill is already ${bill.status}` });
    }

    const newStatus = mode === 'refund' ? 'refunded' : 'cancelled';
    const maxRefund = Number(bill.paid_amount || 0);
    const actualRefund = mode === 'refund' ? Math.min(maxRefund, Math.max(0, Number(refundAmount) || maxRefund)) : 0;
    const safeMode = ['cash', 'upi', 'card'].includes(refundMode) ? refundMode : bill.payment_mode || 'cash';

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('UPDATE bills SET status = ?, cancel_reason = ?, cancelled_by_user_id = ? WHERE id = ?').run(
        newStatus,
        String(reason).trim(),
        req.user.id,
        bill.id
      );

      db.prepare(
        `INSERT INTO cancellation_requests (
          bill_id, store_id, requested_by_user_id, request_type, reason, refund_amount,
          status, reviewed_by_user_id, review_note, reviewed_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'approved', ?, 'Direct Super Admin action', datetime('now', 'localtime'))`
      ).run(bill.id, bill.store_id, req.user.id, mode, String(reason).trim(), actualRefund, req.user.id);

      if (actualRefund > 0) {
        db.prepare(
          'INSERT INTO payment_transactions (bill_id, store_id, user_id, amount, mode, kind) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(bill.id, bill.store_id, req.user.id, actualRefund, safeMode, 'refund');
      }

      logAudit(db, {
        storeId: bill.store_id,
        userId: req.user.id,
        actionType: mode === 'refund' ? 'ADMIN_BILL_REFUNDED' : 'ADMIN_BILL_CANCELLED',
        entityType: 'bill',
        entityId: bill.bill_number,
        oldValue: bill.status,
        newValue: `${newStatus}${actualRefund > 0 ? ` (Refund Rs.${actualRefund})` : ''}`,
        reason: String(reason).trim()
      });

      db.exec('COMMIT');
      const updated = db.prepare('SELECT * FROM bills WHERE id = ?').get(bill.id);
      res.json({ ok: true, bill: updated, refundAmount: actualRefund });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err.message });
    }
  });

  router.patch('/bills/:id/status', (req, res) => {
    const billId = Number(req.params.id);
    const { status, reason = '' } = req.body || {};
    const allowed = ['tags_pending', 'active', 'in_workshop', 'ready', 'delivered'];
    if (!allowed.includes(status)) {
      return res.status(400).json({ error: `status must be one of: ${allowed.join(', ')}` });
    }
    const bill = db.prepare('SELECT * FROM bills WHERE id = ?').get(billId);
    if (!bill) return res.status(404).json({ error: 'Bill not found' });

    db.prepare('UPDATE bills SET status = ? WHERE id = ?').run(status, bill.id);
    logAudit(db, {
      storeId: bill.store_id,
      userId: req.user.id,
      actionType: 'ADMIN_BILL_STATUS_UPDATED',
      entityType: 'bill',
      entityId: bill.bill_number,
      oldValue: bill.status,
      newValue: status,
      reason: String(reason || 'Super Admin status override').trim()
    });
    res.json({ ok: true, bill: db.prepare('SELECT * FROM bills WHERE id = ?').get(bill.id) });
  });

  // Daily Reconciliation & All Bills across configured stores
  router.get('/reports', (req, res) => {
    const date = String(req.query.date || toLocalIsoDate(new Date()));
    const storeId = req.query.storeId ? Number(req.query.storeId) : null;
    const status = req.query.status ? String(req.query.status) : '';
    const q = String(req.query.q || '').trim();
    const showAllDates = req.query.showAllDates === 'true';

    let txSql = `
      SELECT pt.*, s.code as store_code, s.name as store_name, b.bill_number, u.full_name as user_name
      FROM payment_transactions pt
      JOIN stores s ON pt.store_id = s.id
      JOIN bills b ON pt.bill_id = b.id
      JOIN users u ON pt.user_id = u.id
      WHERE date(pt.created_at) = ?
    `;
    const txParams = [date];
    if (storeId) {
      txSql += ' AND pt.store_id = ?';
      txParams.push(storeId);
    }
    txSql += ' ORDER BY pt.id DESC';
    const transactions = db.prepare(txSql).all(...txParams);

    const summary = { cashTotal: 0, upiTotal: 0, cardTotal: 0, refundTotal: 0, netCollection: 0, transactionCount: transactions.length };
    transactions.forEach((tx) => {
      const amt = Number(tx.amount || 0);
      if (tx.kind === 'refund') {
        summary.refundTotal += amt;
        summary.netCollection -= amt;
      } else {
        summary.netCollection += amt;
        if (tx.mode === 'cash') summary.cashTotal += amt;
        else if (tx.mode === 'upi') summary.upiTotal += amt;
        else if (tx.mode === 'card') summary.cardTotal += amt;
      }
    });

    const billConditions = [];
    const billParams = [];
    if (storeId) {
      billConditions.push('b.store_id = ?');
      billParams.push(storeId);
    }
    if (!showAllDates && req.query.date) {
      billConditions.push('date(b.created_at) = ?');
      billParams.push(date);
    }
    if (status) {
      billConditions.push('b.status = ?');
      billParams.push(status);
    }
    if (q) {
      const like = `%${q}%`;
      billConditions.push('(b.bill_number LIKE ? OR c.name LIKE ? OR c.phone LIKE ? OR c.customer_code LIKE ?)');
      billParams.push(like, like, like, like);
    }
    const billWhere = billConditions.length > 0 ? `WHERE ${billConditions.join(' AND ')}` : '';

    const bills = db
      .prepare(
        `SELECT b.*, s.code as store_code, s.name as store_name, c.name as customer_name, c.customer_code, c.phone as customer_phone
         FROM bills b
         JOIN stores s ON b.store_id = s.id
         JOIN customers c ON b.customer_id = c.id
         ${billWhere}
         ORDER BY b.id DESC LIMIT 200`
      )
      .all(...billParams);

    summary.billCount = bills.length;
    res.json({ date, transactions, bills, summary });
  });

  // Cancellation & Refund Approval Queue + Complete Store-Wise Payment & Refund Drawer Data
  router.get('/cancellations', (req, res) => {
    const rawRequests = db
      .prepare(
        `SELECT cr.*, b.bill_number, b.subtotal, b.discount_percent, b.discount_amount,
                b.total_amount, b.advance_paid, b.paid_amount, b.payment_mode,
                b.status as bill_status, b.created_at as bill_created_at, b.delivery_date, b.cancel_reason,
                s.code as store_code, s.name as store_name, s.phone as store_phone,
                c.name as customer_name, c.customer_code, c.phone as customer_phone, c.address as customer_address,
                u1.full_name as requested_by_name,
                u2.full_name as reviewed_by_name
         FROM cancellation_requests cr
         JOIN bills b ON cr.bill_id = b.id
         JOIN stores s ON cr.store_id = s.id
         JOIN customers c ON b.customer_id = c.id
         JOIN users u1 ON cr.requested_by_user_id = u1.id
         LEFT JOIN users u2 ON cr.reviewed_by_user_id = u2.id
         ORDER BY CASE WHEN cr.status = 'pending' THEN 0 ELSE 1 END, cr.id DESC`
      )
      .all();

    const billItemsStmt = db.prepare('SELECT * FROM bill_items WHERE bill_id = ? ORDER BY id ASC');
    const billPaymentsStmt = db.prepare(
      `SELECT pt.*, u.full_name as user_name, s.code as store_code, s.name as store_name
       FROM payment_transactions pt
       JOIN users u ON pt.user_id = u.id
       JOIN stores s ON pt.store_id = s.id
       WHERE pt.bill_id = ?
       ORDER BY pt.id ASC`
    );

    const requests = rawRequests.map((r) => ({
      ...r,
      items: billItemsStmt.all(r.bill_id),
      payments: billPaymentsStmt.all(r.bill_id)
    }));

    const cancelledOrRefundedBills = db
      .prepare(
        `SELECT b.*, s.code as store_code, s.name as store_name, s.phone as store_phone,
                c.name as customer_name, c.customer_code, c.phone as customer_phone, c.address as customer_address,
                u1.full_name as created_by_name,
                u2.full_name as cancelled_by_name
         FROM bills b
         JOIN stores s ON b.store_id = s.id
         JOIN customers c ON b.customer_id = c.id
         LEFT JOIN users u1 ON b.created_by_user_id = u1.id
         LEFT JOIN users u2 ON b.cancelled_by_user_id = u2.id
         WHERE b.status IN ('cancelled', 'refunded')
            OR EXISTS (SELECT 1 FROM payment_transactions pt WHERE pt.bill_id = b.id AND pt.kind = 'refund')
         ORDER BY b.id DESC
         LIMIT 100`
      )
      .all()
      .map((b) => ({
        ...b,
        is_partial_split: String(b.cancel_reason || '').startsWith('PARTIAL_SPLIT:'),
        items: billItemsStmt.all(b.id),
        payments: billPaymentsStmt.all(b.id)
      }));

    const refundTransactions = db
      .prepare(
        `SELECT pt.*, b.bill_number, b.total_amount as bill_total_amount, b.paid_amount as bill_paid_amount,
                b.status as bill_status, b.cancel_reason,
                s.code as store_code, s.name as store_name,
                c.name as customer_name, c.customer_code, c.phone as customer_phone,
                u.full_name as processed_by_name
         FROM payment_transactions pt
         JOIN bills b ON pt.bill_id = b.id
         JOIN stores s ON pt.store_id = s.id
         JOIN customers c ON b.customer_id = c.id
         JOIN users u ON pt.user_id = u.id
         WHERE pt.kind = 'refund'
         ORDER BY pt.id DESC
         LIMIT 100`
      )
      .all();

    const stores = db.prepare('SELECT id, code, name, is_active FROM stores ORDER BY id ASC').all();
    const storeSummary = stores.map((st) => {
      const stReqs = requests.filter((r) => r.store_id === st.id);
      const stBills = cancelledOrRefundedBills.filter((b) => b.store_id === st.id);
      const stRefundTxs = refundTransactions.filter((t) => t.store_id === st.id);
      const partialSplits = stBills.filter((b) => b.is_partial_split);
      const refundedTotal = stRefundTxs.reduce((sum, t) => sum + Number(t.amount || 0), 0);
      const partialDeductedTotal = partialSplits.reduce((sum, b) => sum + Number(b.total_amount || 0), 0);
      const refundByMode = { cash: 0, upi: 0, card: 0 };
      stRefundTxs.forEach((t) => {
        const m = String(t.mode || 'cash').toLowerCase();
        if (refundByMode[m] !== undefined) refundByMode[m] += Number(t.amount || 0);
        else refundByMode.cash += Number(t.amount || 0);
      });
      return {
        store_id: st.id,
        store_code: st.code,
        store_name: st.name,
        is_active: st.is_active,
        pending_requests: stReqs.filter((r) => r.status === 'pending').length,
        total_requests: stReqs.length,
        cancelled_bills_count: stBills.filter((b) => !b.is_partial_split).length,
        partial_splits_count: partialSplits.length,
        partial_deducted_total: partialDeductedTotal,
        refunded_count: stRefundTxs.length,
        refunded_total: refundedTotal,
        refund_by_mode: refundByMode
      };
    });

    res.json({ requests, cancelledOrRefundedBills, refundTransactions, storeSummary });
  });

  router.post('/cancellations/:id/review', (req, res) => {
    const { decision, reviewNote = '' } = req.body || {};
    if (!['approved', 'rejected'].includes(decision)) {
      return res.status(400).json({ error: 'decision must be approved or rejected' });
    }

    const reqRow = db.prepare('SELECT * FROM cancellation_requests WHERE id = ?').get(Number(req.params.id));
    if (!reqRow) return res.status(404).json({ error: 'Request not found' });
    if (reqRow.status !== 'pending') return res.status(400).json({ error: 'Request already reviewed' });

    const bill = db.prepare('SELECT * FROM bills WHERE id = ?').get(reqRow.bill_id);

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `UPDATE cancellation_requests
         SET status = ?, reviewed_by_user_id = ?, review_note = ?, reviewed_at = datetime('now', 'localtime')
         WHERE id = ?`
      ).run(decision, req.user.id, reviewNote.trim(), reqRow.id);

      if (decision === 'approved') {
        const newBillStatus = reqRow.request_type === 'refund' ? 'refunded' : 'cancelled';
        db.prepare('UPDATE bills SET status = ?, cancel_reason = ?, cancelled_by_user_id = ? WHERE id = ?').run(
          newBillStatus,
          reqRow.reason,
          req.user.id,
          bill.id
        );

        const refundAmt = reqRow.request_type === 'refund' ? Math.min(bill.paid_amount, reqRow.refund_amount || bill.paid_amount) : 0;
        if (refundAmt > 0) {
          db.prepare(
            'INSERT INTO payment_transactions (bill_id, store_id, user_id, amount, mode, kind) VALUES (?, ?, ?, ?, ?, ?)'
          ).run(bill.id, bill.store_id, req.user.id, refundAmt, bill.payment_mode || 'cash', 'refund');
        }
      }

      logAudit(db, {
        storeId: bill.store_id,
        userId: req.user.id,
        actionType: decision === 'approved' ? 'CANCELLATION_APPROVED' : 'CANCELLATION_REJECTED',
        entityType: 'bill',
        entityId: bill.bill_number,
        oldValue: bill.status,
        newValue: decision === 'approved' ? reqRow.request_type : 'rejected',
        reason: `${reqRow.reason}${reviewNote ? ' | Review: ' + reviewNote : ''}`
      });

      db.exec('COMMIT');
      res.json({ ok: true, decision });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err.message });
    }
  });

  // Audit Log
  router.get('/audit-logs', (req, res) => {
    const storeId = req.query.storeId ? Number(req.query.storeId) : null;
    const actionType = req.query.actionType ? String(req.query.actionType) : '';
    const q = String(req.query.q || '').trim();

    let sql = `
      SELECT al.*, u.full_name as user_name, u.role as user_role, s.code as store_code, s.name as store_name
      FROM audit_logs al
      LEFT JOIN users u ON al.user_id = u.id
      LEFT JOIN stores s ON al.store_id = s.id
      WHERE 1=1
    `;
    const params = [];
    if (storeId) {
      sql += ' AND al.store_id = ?';
      params.push(storeId);
    }
    if (actionType) {
      sql += ' AND al.action_type = ?';
      params.push(actionType);
    }
    if (q) {
      const like = `%${q}%`;
      sql += ' AND (al.action_type LIKE ? OR al.entity_id LIKE ? OR al.reason LIKE ? OR al.new_value LIKE ? OR u.full_name LIKE ? OR s.code LIKE ?)';
      params.push(like, like, like, like, like, like);
    }
    sql += ' ORDER BY al.id DESC LIMIT 250';
    res.json({ logs: db.prepare(sql).all(...params) });
  });

  const hydrateStoreWithLogin = (storeId) =>
    db
      .prepare(
        `SELECT s.*,
                (SELECT u.id FROM users u WHERE u.store_id = s.id AND u.role = 'store_admin' ORDER BY u.is_active DESC, u.id ASC LIMIT 1) as store_user_id,
                (SELECT u.username FROM users u WHERE u.store_id = s.id AND u.role = 'store_admin' ORDER BY u.is_active DESC, u.id ASC LIMIT 1) as store_username
         FROM stores s
         WHERE s.id = ?`
      )
      .get(storeId);

  const generateUniqueStoreUsername = (cleanCode) => {
    const letters = cleanCode.toLowerCase().replace(/[^a-z]/g, '') || 'sdc';
    const totalStores = db.prepare('SELECT COUNT(*) as cnt FROM stores').get().cnt;
    let num = Math.max(101, 100 + totalStores + 1);
    let candidate = `${letters}${num}`;
    while (db.prepare('SELECT id FROM users WHERE lower(username) = lower(?)').get(candidate)) {
      num += 1;
      candidate = `${letters}${num}`;
    }
    return candidate;
  };

  // Dynamic Stores Management (Unlimited stores + linked Store Login ID)
  router.get('/stores', (req, res) => {
    const stores = db
      .prepare(
        `SELECT s.*,
                (SELECT u.id FROM users u WHERE u.store_id = s.id AND u.role = 'store_admin' ORDER BY u.is_active DESC, u.id ASC LIMIT 1) as store_user_id,
                (SELECT u.username FROM users u WHERE u.store_id = s.id AND u.role = 'store_admin' ORDER BY u.is_active DESC, u.id ASC LIMIT 1) as store_username
         FROM stores s
         ORDER BY s.is_active DESC, s.id ASC`
      )
      .all();
    res.json({ stores });
  });

  router.post('/stores', (req, res) => {
    const { code, name, address = '', phone = '', loginUsername = '', store_username = '', loginPassword = '' } = req.body || {};
    const cleanCode = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const cleanName = String(name || '').trim();
    if (!cleanCode || cleanCode.length < 2 || !cleanName) {
      return res.status(400).json({ error: 'Valid store code (min 2 chars) and store name are required' });
    }
    const duplicate = db.prepare('SELECT id FROM stores WHERE code = ?').get(cleanCode);
    if (duplicate) {
      return res.status(409).json({ error: `Store code "${cleanCode}" already exists` });
    }

    const rawRequestedUsername = String(loginUsername || store_username || '').trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');
    if ((loginUsername || store_username) && rawRequestedUsername.length < 3) {
      return res.status(400).json({ error: 'Store Login ID must be at least 3 characters (letters, numbers, _, ., -)' });
    }
    if (rawRequestedUsername) {
      const userDup = db.prepare('SELECT id FROM users WHERE lower(username) = lower(?)').get(rawRequestedUsername);
      if (userDup) {
        return res.status(409).json({ error: `Login ID "@${rawRequestedUsername}" is already taken` });
      }
    }

    const cleanPassword = String(loginPassword || '').trim();
    if (cleanPassword && cleanPassword.length < 6) {
      return res.status(400).json({ error: 'Store login password must be at least 6 characters' });
    }
    const finalUsername = rawRequestedUsername || generateUniqueStoreUsername(cleanCode);
    const finalPassword = cleanPassword || 'store123';

    db.exec('BEGIN IMMEDIATE');
    try {
      const info = db
        .prepare('INSERT INTO stores (code, name, address, phone, next_customer_seq, next_bill_seq, is_active) VALUES (?, ?, ?, ?, 1, 1, 1)')
        .run(cleanCode, cleanName, String(address).trim(), String(phone).trim());
      const newStoreId = info.lastInsertRowid;

      const userInfo = db
        .prepare("INSERT INTO users (username, password_hash, full_name, role, store_id, is_active) VALUES (?, ?, ?, 'store_admin', ?, 1)")
        .run(finalUsername, hashPassword(finalPassword), `${cleanName} Store Admin`, newStoreId);

      logAudit(db, {
        storeId: newStoreId,
        userId: req.user.id,
        actionType: 'STORE_CREATED',
        entityType: 'store',
        entityId: cleanCode,
        newValue: `${cleanCode} - ${cleanName} (Login: @${finalUsername})`
      });

      db.exec('COMMIT');
      res.status(201).json({
        store: hydrateStoreWithLogin(newStoreId),
        createdUser: {
          id: userInfo.lastInsertRowid,
          username: finalUsername,
          defaultPasswordUsed: !cleanPassword
        }
      });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err.message });
    }
  });

  router.patch('/stores/:id', (req, res) => {
    const { code, name, address, phone, is_active, store_username, loginUsername, loginPassword } = req.body || {};
    const store = db.prepare('SELECT * FROM stores WHERE id = ?').get(Number(req.params.id));
    if (!store) return res.status(404).json({ error: 'Store not found' });

    const cleanCode = String(code || store.code).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!cleanCode || cleanCode.length < 2) {
      return res.status(400).json({ error: 'Store code must be at least 2 characters' });
    }
    const duplicate = db.prepare('SELECT id FROM stores WHERE code = ? AND id != ?').get(cleanCode, store.id);
    if (duplicate) {
      return res.status(409).json({ error: `Store code "${cleanCode}" is already used by another store` });
    }

    const nextActive = is_active === undefined ? store.is_active : is_active ? 1 : 0;
    const cleanName = String(name || store.name).trim();

    const rawNextUsername =
      store_username !== undefined || loginUsername !== undefined
        ? String(store_username ?? loginUsername ?? '').trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '')
        : null;
    if (rawNextUsername !== null && rawNextUsername !== '' && rawNextUsername.length < 3) {
      return res.status(400).json({ error: 'Store Login ID must be at least 3 characters' });
    }
    const cleanPassword = loginPassword ? String(loginPassword).trim() : '';
    if (cleanPassword && cleanPassword.length < 6) {
      return res.status(400).json({ error: 'Store login password must be at least 6 characters' });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('UPDATE stores SET code = ?, name = ?, address = ?, phone = ?, is_active = ? WHERE id = ?').run(
        cleanCode,
        cleanName,
        address ?? store.address,
        phone ?? store.phone,
        nextActive,
        store.id
      );

      if (rawNextUsername) {
        const primaryAdmin = db
          .prepare("SELECT * FROM users WHERE store_id = ? AND role = 'store_admin' ORDER BY is_active DESC, id ASC LIMIT 1")
          .get(store.id);
        const dupUser = db
          .prepare('SELECT id FROM users WHERE lower(username) = lower(?) AND id != ?')
          .get(rawNextUsername, primaryAdmin ? primaryAdmin.id : -1);
        if (dupUser) {
          db.exec('ROLLBACK');
          return res.status(409).json({ error: `Login ID "@${rawNextUsername}" is already used by another employee` });
        }
        if (primaryAdmin) {
          if (cleanPassword) {
            db.prepare('UPDATE users SET username = ?, password_hash = ? WHERE id = ?').run(
              rawNextUsername,
              hashPassword(cleanPassword),
              primaryAdmin.id
            );
          } else {
            db.prepare('UPDATE users SET username = ? WHERE id = ?').run(rawNextUsername, primaryAdmin.id);
          }
        } else {
          db.prepare("INSERT INTO users (username, password_hash, full_name, role, store_id, is_active) VALUES (?, ?, ?, 'store_admin', ?, 1)").run(
            rawNextUsername,
            hashPassword(cleanPassword || 'store123'),
            `${cleanName} Store Admin`,
            store.id
          );
        }
      }

      logAudit(db, {
        storeId: store.id,
        userId: req.user.id,
        actionType: nextActive !== store.is_active ? (nextActive ? 'STORE_ACTIVATED' : 'STORE_DEACTIVATED') : 'STORE_UPDATED',
        entityType: 'store',
        entityId: cleanCode,
        oldValue: `${store.code} - ${store.name} (active=${store.is_active})`,
        newValue: `${cleanCode} - ${cleanName} (active=${nextActive})${rawNextUsername ? `, Login: @${rawNextUsername}` : ''}`
      });

      db.exec('COMMIT');
      res.json({ store: hydrateStoreWithLogin(store.id) });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err.message });
    }
  });

  router.delete('/stores/:id', (req, res) => {
    const storeId = Number(req.params.id);
    const store = db.prepare('SELECT * FROM stores WHERE id = ?').get(storeId);
    if (!store) return res.status(404).json({ error: 'Store not found' });

    const billsCount = db.prepare('SELECT COUNT(*) as cnt FROM bills WHERE store_id = ?').get(storeId).cnt;
    const customersCount = db.prepare('SELECT COUNT(*) as cnt FROM customers WHERE home_store_id = ?').get(storeId).cnt;
    const force = req.query.force === 'true';

    if ((billsCount > 0 || customersCount > 0) && !force) {
      return res.status(409).json({
        error: `Store "${store.name}" has ${billsCount} bill(s) and ${customersCount} customer(s). Deactivate it to preserve history, or confirm Force Delete.`,
        requiresForce: true,
        billsCount,
        customersCount
      });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM expenses WHERE store_id = ?').run(storeId);
      db.prepare('DELETE FROM shift_closures WHERE store_id = ?').run(storeId);
      db.prepare('DELETE FROM riders WHERE store_id = ?').run(storeId);
      db.prepare('DELETE FROM feedbacks WHERE store_id = ? OR bill_id IN (SELECT id FROM bills WHERE store_id = ?)').run(storeId, storeId);
      db.prepare('DELETE FROM store_prices WHERE store_id = ?').run(storeId);
      db.prepare('DELETE FROM whatsapp_logs WHERE store_id = ?').run(storeId);
      db.prepare('DELETE FROM cancellation_requests WHERE store_id = ?').run(storeId);
      db.prepare('DELETE FROM payment_transactions WHERE store_id = ?').run(storeId);
      db.prepare('DELETE FROM bill_items WHERE store_id = ?').run(storeId);
      db.prepare('DELETE FROM bills WHERE store_id = ?').run(storeId);

      // Reassign/remove customers registered under this store only if they have no bills left in other stores
      const custIds = db.prepare('SELECT id FROM customers WHERE home_store_id = ?').all(storeId).map((c) => c.id);
      for (const cid of custIds) {
        const remainingBills = db.prepare('SELECT COUNT(*) as cnt FROM bills WHERE customer_id = ?').get(cid).cnt;
        if (remainingBills === 0) {
          db.prepare('DELETE FROM feedbacks WHERE customer_id = ?').run(cid);
          db.prepare('DELETE FROM whatsapp_logs WHERE customer_id = ?').run(cid);
          db.prepare('DELETE FROM customers WHERE id = ?').run(cid);
        } else {
          const fallbackStore = db.prepare('SELECT id FROM stores WHERE id != ? ORDER BY is_active DESC, id ASC LIMIT 1').get(storeId);
          if (fallbackStore) {
            db.prepare('UPDATE customers SET home_store_id = ? WHERE id = ?').run(fallbackStore.id, cid);
          }
        }
      }

      // Revoke sessions & deactivate/unlink employees assigned to this store
      const storeUsers = db.prepare('SELECT id FROM users WHERE store_id = ?').all(storeId).map((u) => u.id);
      for (const uid of storeUsers) {
        db.prepare('UPDATE user_sessions SET revoked = 1 WHERE user_id = ?').run(uid);
        db.prepare('UPDATE users SET store_id = NULL, is_active = 0 WHERE id = ?').run(uid);
      }

      db.prepare('UPDATE audit_logs SET store_id = NULL WHERE store_id = ?').run(storeId);
      db.prepare('DELETE FROM stores WHERE id = ?').run(storeId);

      logAudit(db, {
        storeId: null,
        userId: req.user.id,
        actionType: 'STORE_DELETED',
        entityType: 'store',
        entityId: store.code,
        oldValue: `${store.code} - ${store.name}`,
        reason: force ? `Force deleted (${billsCount} bills, ${customersCount} customers removed)` : 'Empty store deleted'
      });

      db.exec('COMMIT');
      res.json({ ok: true, deletedCode: store.code });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err.message });
    }
  });

  // Users Management (Create, Edit, Activate/Deactivate, Assign Store, Reset Password)
  router.get('/users', (req, res) => {
    const users = db
      .prepare(
        `SELECT u.id, u.username, u.full_name, u.role, u.store_id, u.is_active,
                u.failed_login_attempts, u.locked_until, u.last_login_at, u.created_at,
                s.code as store_code, s.name as store_name, s.is_active as store_is_active
         FROM users u LEFT JOIN stores s ON u.store_id = s.id
         WHERE u.role != 'delivery'
         ORDER BY u.is_active DESC, u.id ASC`
      )
      .all();
    res.json({ users });
  });

  router.post('/users', (req, res) => {
    const { username, password, full_name, role, store_id } = req.body || {};
    const cleanUsername = String(username || '').trim().toLowerCase();
    if (!cleanUsername || !password || !full_name?.trim() || !role) {
      return res.status(400).json({ error: 'username, password, full_name, and role are required' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long' });
    }
    if (!['super_admin', 'store_admin', 'workshop'].includes(role)) {
      return res.status(400).json({ error: 'Invalid role (allowed: super_admin, store_admin, workshop)' });
    }
    const existingUser = db.prepare('SELECT id FROM users WHERE username = ?').get(cleanUsername);
    if (existingUser) {
      return res.status(409).json({ error: `Username "${cleanUsername}" is already taken` });
    }

    let resolvedStoreId = null;
    if (role === 'store_admin') {
      if (!store_id) {
        return res.status(400).json({ error: 'Assigned store is required for store_admin' });
      }
      const st = db.prepare('SELECT id, is_active FROM stores WHERE id = ?').get(Number(store_id));
      if (!st || !st.is_active) {
        return res.status(400).json({ error: 'Selected store does not exist or is deactivated' });
      }
      resolvedStoreId = st.id;
    }

    const info = db
      .prepare('INSERT INTO users (username, password_hash, full_name, role, store_id) VALUES (?, ?, ?, ?, ?)')
      .run(cleanUsername, hashPassword(String(password)), full_name.trim(), role, resolvedStoreId);
    logAudit(db, {
      userId: req.user.id,
      storeId: resolvedStoreId,
      actionType: 'USER_CREATED',
      entityType: 'user',
      entityId: cleanUsername,
      newValue: `${full_name.trim()} (${role})`
    });
    res.status(201).json({
      user: db
        .prepare('SELECT id, username, full_name, role, store_id, is_active FROM users WHERE id = ?')
        .get(info.lastInsertRowid)
    });
  });

  router.patch('/users/:id', (req, res) => {
    const targetId = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
    if (!existing) return res.status(404).json({ error: 'User not found' });

    const { full_name, role, store_id, is_active, unlock } = req.body || {};
    const nextRole = role || existing.role;
    if (!['super_admin', 'store_admin', 'workshop'].includes(nextRole)) {
      return res.status(400).json({ error: 'Invalid role' });
    }

    const nextActive = is_active === undefined ? existing.is_active : is_active ? 1 : 0;
    if (targetId === req.user.id && (nextActive === 0 || nextRole !== 'super_admin')) {
      return res.status(400).json({ error: 'You cannot deactivate or demote your own Super Admin account' });
    }

    let nextStoreId = null;
    if (nextRole === 'store_admin') {
      const candidateStoreId = store_id !== undefined ? Number(store_id) : existing.store_id;
      if (!candidateStoreId) {
        return res.status(400).json({ error: 'store_id is required for store_admin' });
      }
      const st = db.prepare('SELECT id, is_active FROM stores WHERE id = ?').get(candidateStoreId);
      if (!st) return res.status(400).json({ error: 'Assigned store not found' });
      if (nextActive === 1 && !st.is_active) {
        return res.status(400).json({ error: 'Cannot assign an active employee to a deactivated store' });
      }
      nextStoreId = st.id;
    }

    const nextName = full_name?.trim() || existing.full_name;
    db.prepare(
      `UPDATE users
       SET full_name = ?, role = ?, store_id = ?, is_active = ?,
           failed_login_attempts = CASE WHEN ? = 1 THEN 0 ELSE failed_login_attempts END,
           locked_until = CASE WHEN ? = 1 THEN NULL ELSE locked_until END
       WHERE id = ?`
    ).run(nextName, nextRole, nextStoreId, nextActive, unlock ? 1 : 0, unlock ? 1 : 0, targetId);

    if (nextActive === 0 || nextRole !== existing.role || nextStoreId !== existing.store_id) {
      db.prepare('UPDATE user_sessions SET revoked = 1 WHERE user_id = ?').run(targetId);
    }

    logAudit(db, {
      userId: req.user.id,
      storeId: nextStoreId,
      actionType: 'USER_UPDATED',
      entityType: 'user',
      entityId: existing.username,
      oldValue: `${existing.full_name} (${existing.role}, active=${existing.is_active})`,
      newValue: `${nextName} (${nextRole}, active=${nextActive})`
    });

    res.json({
      user: db
        .prepare(
          `SELECT u.id, u.username, u.full_name, u.role, u.store_id, u.is_active,
                  u.failed_login_attempts, u.locked_until, u.last_login_at,
                  s.code as store_code, s.name as store_name
           FROM users u LEFT JOIN stores s ON u.store_id = s.id WHERE u.id = ?`
        )
        .get(targetId)
    });
  });

  // Super Admin Password Reset (Direct reset OR generate 1-time reset code)
  router.post('/users/:id/reset-password', (req, res) => {
    const targetId = Number(req.params.id);
    const { mode = 'code', newPassword } = req.body || {};
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
    if (!target) return res.status(404).json({ error: 'User not found' });

    if (mode === 'direct') {
      if (!newPassword || String(newPassword).length < 6) {
        return res.status(400).json({ error: 'New password must be at least 6 characters long' });
      }
      db.prepare(
        'UPDATE users SET password_hash = ?, failed_login_attempts = 0, locked_until = NULL, must_change_password = 1 WHERE id = ?'
      ).run(hashPassword(String(newPassword)), target.id);
      db.prepare("UPDATE password_reset_requests SET status = 'used' WHERE user_id = ? AND status IN ('pending', 'issued')").run(target.id);
      db.prepare('UPDATE user_sessions SET revoked = 1 WHERE user_id = ?').run(target.id);

      logAudit(db, {
        userId: req.user.id,
        storeId: target.store_id,
        actionType: 'ADMIN_PASSWORD_RESET',
        entityType: 'user',
        entityId: target.username,
        reason: 'Super Admin reset user password directly'
      });
      logLoginActivity(db, {
        username: target.username,
        userId: target.id,
        eventType: 'password_reset_completed',
        detail: `Password reset directly by Super Admin (${req.user.username})`
      });
      return res.json({ ok: true, mode: 'direct' });
    }

    // Generate secure 1-time reset code valid for 30 minutes
    const resetCode = generateResetCode();
    const expiresAt = Date.now() + 30 * 60 * 1000;

    db.prepare("UPDATE password_reset_requests SET status = 'expired' WHERE user_id = ? AND status = 'issued'").run(target.id);
    const pendingRow = db
      .prepare("SELECT id FROM password_reset_requests WHERE user_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1")
      .get(target.id);

    if (pendingRow) {
      db.prepare(
        "UPDATE password_reset_requests SET reset_code_hash = ?, status = 'issued', issued_by_user_id = ?, expires_at = ? WHERE id = ?"
      ).run(hashResetCode(resetCode), req.user.id, expiresAt, pendingRow.id);
    } else {
      db.prepare(
        `INSERT INTO password_reset_requests (user_id, username, reset_code_hash, status, issued_by_user_id, expires_at)
         VALUES (?, ?, ?, 'issued', ?, ?)`
      ).run(target.id, target.username, hashResetCode(resetCode), req.user.id, expiresAt);
    }

    db.prepare('UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?').run(target.id);
    logAudit(db, {
      userId: req.user.id,
      storeId: target.store_id,
      actionType: 'RESET_CODE_ISSUED',
      entityType: 'user',
      entityId: target.username,
      reason: 'One-time password reset code issued (30m expiry)'
    });

    res.json({ ok: true, mode: 'code', resetCode, expiresAt, username: target.username });
  });

  // Revoke all active sessions for a user (force immediate sign-out)
  router.post('/users/:id/revoke-sessions', (req, res) => {
    const targetId = Number(req.params.id);
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
    if (!target) return res.status(404).json({ error: 'User not found' });

    const info = db.prepare('UPDATE user_sessions SET revoked = 1 WHERE user_id = ? AND revoked = 0').run(targetId);
    logAudit(db, {
      userId: req.user.id,
      storeId: target.store_id,
      actionType: 'USER_SESSIONS_REVOKED',
      entityType: 'user',
      entityId: target.username,
      newValue: `${info.changes} session(s) revoked`
    });
    res.json({ ok: true, revokedCount: info.changes });
  });

  // Delete an employee account (blocks if employee has operational bills/payments/reviews to preserve accounting audit)
  router.delete('/users/:id', (req, res) => {
    const targetId = Number(req.params.id);
    if (targetId === req.user.id) {
      return res.status(400).json({ error: 'You cannot delete your own Super Admin account' });
    }
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
    if (!target) return res.status(404).json({ error: 'Employee not found' });

    const billsCreated = db.prepare('SELECT COUNT(*) as cnt FROM bills WHERE created_by_user_id = ?').get(targetId).cnt;
    const paymentsProcessed = db.prepare('SELECT COUNT(*) as cnt FROM payment_transactions WHERE user_id = ?').get(targetId).cnt;
    const closuresProcessed = db.prepare('SELECT COUNT(*) as cnt FROM shift_closures WHERE closed_by_user_id = ?').get(targetId).cnt;
    const cancellationsRequested = db
      .prepare('SELECT COUNT(*) as cnt FROM cancellation_requests WHERE requested_by_user_id = ?')
      .get(targetId).cnt;
    if (billsCreated > 0 || paymentsProcessed > 0 || closuresProcessed > 0 || cancellationsRequested > 0) {
      return res.status(409).json({
        error: `Employee "${target.full_name}" has ${billsCreated} bill(s), ${paymentsProcessed} payment(s), ${closuresProcessed} shift closure(s), and ${cancellationsRequested} cancellation request(s). Edit and deactivate the account instead to preserve financial audit history.`
      });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM user_sessions WHERE user_id = ?').run(targetId);
      db.prepare('DELETE FROM password_reset_requests WHERE user_id = ? OR issued_by_user_id = ?').run(targetId, targetId);
      db.prepare('UPDATE login_activity SET user_id = NULL WHERE user_id = ?').run(targetId);
      db.prepare('UPDATE audit_logs SET user_id = NULL WHERE user_id = ?').run(targetId);
      db.prepare('UPDATE expenses SET created_by_user_id = NULL WHERE created_by_user_id = ?').run(targetId);
      db.prepare('UPDATE feedbacks SET submitted_by_user_id = NULL WHERE submitted_by_user_id = ?').run(targetId);
      db.prepare('UPDATE feedbacks SET replied_by_user_id = NULL WHERE replied_by_user_id = ?').run(targetId);
      db.prepare('UPDATE cancellation_requests SET reviewed_by_user_id = NULL WHERE reviewed_by_user_id = ?').run(targetId);
      db.prepare('UPDATE bills SET cancelled_by_user_id = NULL WHERE cancelled_by_user_id = ?').run(targetId);
      db.prepare('DELETE FROM users WHERE id = ?').run(targetId);

      logAudit(db, {
        userId: req.user.id,
        storeId: target.store_id,
        actionType: 'USER_DELETED',
        entityType: 'user',
        entityId: target.username,
        oldValue: `${target.full_name} (${target.role})`
      });
      db.exec('COMMIT');
      res.json({ ok: true, deletedUsername: target.username });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err.message });
    }
  });

  // Login Activity & Password Reset Queue
  router.get('/security-logs', (req, res) => {
    const loginActivity = db
      .prepare(
        `SELECT la.*, u.full_name, u.role
         FROM login_activity la
         LEFT JOIN users u ON la.user_id = u.id
         ORDER BY la.id DESC LIMIT 120`
      )
      .all();

    const resetRequests = db
      .prepare(
        `SELECT pr.id, pr.user_id, pr.username, pr.status, pr.requested_note, pr.expires_at, pr.created_at,
                u.full_name, u.role, s.code as store_code,
                iss.full_name as issued_by_name
         FROM password_reset_requests pr
         JOIN users u ON pr.user_id = u.id
         LEFT JOIN stores s ON u.store_id = s.id
         LEFT JOIN users iss ON pr.issued_by_user_id = iss.id
         ORDER BY CASE WHEN pr.status = 'pending' THEN 0 ELSE 1 END, pr.id DESC LIMIT 60`
      )
      .all();

    res.json({ loginActivity, resetRequests });
  });

  // Dismiss / expire a password reset request without issuing code
  router.post('/security-logs/reset-requests/:id/dismiss', (req, res) => {
    const reqId = Number(req.params.id);
    const row = db.prepare('SELECT * FROM password_reset_requests WHERE id = ?').get(reqId);
    if (!row) return res.status(404).json({ error: 'Password reset request not found' });

    db.prepare("UPDATE password_reset_requests SET status = 'expired' WHERE id = ?").run(reqId);
    logAudit(db, {
      userId: req.user.id,
      actionType: 'RESET_REQUEST_DISMISSED',
      entityType: 'user',
      entityId: row.username,
      oldValue: row.status,
      newValue: 'expired'
    });
    res.json({ ok: true });
  });

  // Settings, Services & Price List Management
  router.get('/settings', (req, res) => {
    const settingsRows = db.prepare('SELECT key, value FROM settings').all();
    const settings = Object.fromEntries(settingsRows.map((r) => [r.key, r.value]));
    const services = db.prepare('SELECT * FROM services ORDER BY id').all();
    const catalog = db.prepare('SELECT * FROM garment_catalog ORDER BY name').all();
    const storePrices = db
      .prepare(
        `SELECT sp.*, s.code as store_code, s.name as store_name, gc.name as garment_name, srv.name as service_name
         FROM store_prices sp
         JOIN stores s ON sp.store_id = s.id
         JOIN garment_catalog gc ON sp.garment_catalog_id = gc.id
         JOIN services srv ON sp.service_id = srv.id
         ORDER BY s.id ASC, gc.name ASC, srv.id ASC`
      )
      .all();
    res.json({ settings, services, catalog, storePrices });
  });

  router.put('/settings', (req, res) => {
    const updates = req.body || {};
    const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    for (const [k, v] of Object.entries(updates)) {
      upsert.run(k, String(v));
    }
    logAudit(db, {
      userId: req.user.id,
      actionType: 'SETTINGS_UPDATED',
      entityType: 'settings',
      entityId: 'GLOBAL',
      newValue: JSON.stringify(updates)
    });
    res.json({ ok: true });
  });

  router.post('/services', (req, res) => {
    const { name, turnaround_days = 2, tag_material = 'fabric_heat_seal', base_price = 100 } = req.body || {};
    const cleanName = String(name || '').trim();
    if (!cleanName) return res.status(400).json({ error: 'Service name is required' });
    const dup = db.prepare('SELECT id FROM services WHERE lower(name) = lower(?)').get(cleanName);
    if (dup) return res.status(409).json({ error: `Service "${cleanName}" already exists` });

    const info = db
      .prepare('INSERT INTO services (name, turnaround_days, tag_material, base_price, is_active) VALUES (?, ?, ?, ?, 1)')
      .run(cleanName, Math.max(1, Number(turnaround_days) || 2), tag_material, Math.max(1, Number(base_price) || 100));
    const created = db.prepare('SELECT * FROM services WHERE id = ?').get(info.lastInsertRowid);
    logAudit(db, {
      userId: req.user.id,
      actionType: 'SERVICE_CREATED',
      entityType: 'service',
      entityId: String(created.id),
      newValue: `${created.name} (${created.turnaround_days}d)`
    });
    res.status(201).json({ service: created });
  });

  router.patch('/services/:id', (req, res) => {
    const { name, turnaround_days, tag_material, base_price, is_active } = req.body || {};
    const srv = db.prepare('SELECT * FROM services WHERE id = ?').get(Number(req.params.id));
    if (!srv) return res.status(404).json({ error: 'Service not found' });

    const nextActive = is_active === undefined ? srv.is_active : is_active ? 1 : 0;
    db.prepare('UPDATE services SET name = ?, turnaround_days = ?, tag_material = ?, base_price = ?, is_active = ? WHERE id = ?').run(
      String(name || srv.name).trim(),
      Number(turnaround_days) || srv.turnaround_days,
      tag_material || srv.tag_material,
      Number(base_price) || srv.base_price,
      nextActive,
      srv.id
    );
    const updated = db.prepare('SELECT * FROM services WHERE id = ?').get(srv.id);
    logAudit(db, {
      userId: req.user.id,
      actionType: 'SERVICE_UPDATED',
      entityType: 'service',
      entityId: String(srv.id),
      newValue: `${updated.name} (${updated.turnaround_days}d, ${updated.tag_material})`
    });
    res.json({ service: updated });
  });

  router.post('/catalog', (req, res) => {
    const { name, category = 'Men', icon = '👕', wash_price, dry_clean_price, iron_price, wash_iron_price } = req.body || {};
    if (!name?.trim()) return res.status(400).json({ error: 'Garment name is required' });
    try {
      const wash = Number(wash_price) || 80;
      const dry = Number(dry_clean_price) || 150;
      const iron = Number(iron_price) || 40;
      const washIron = Number(wash_iron_price) || Math.round(wash * 1.2);
      const info = db
        .prepare('INSERT INTO garment_catalog (name, category, icon, wash_price, dry_clean_price, iron_price, wash_iron_price) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(name.trim(), category, icon, wash, dry, iron, washIron);
      const item = db.prepare('SELECT * FROM garment_catalog WHERE id = ?').get(info.lastInsertRowid);
      logAudit(db, {
        userId: req.user.id,
        actionType: 'CATALOG_ADDED',
        entityType: 'garment_catalog',
        entityId: item.name,
        newValue: `Wash ${wash} / Dry ${dry}`
      });
      res.status(201).json({ item });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  router.patch('/catalog/:id', (req, res) => {
    const item = db.prepare('SELECT * FROM garment_catalog WHERE id = ?').get(Number(req.params.id));
    if (!item) return res.status(404).json({ error: 'Catalog item not found' });
    const b = req.body || {};
    const nextActive = b.is_active === undefined ? item.is_active : b.is_active ? 1 : 0;
    db.prepare(
      `UPDATE garment_catalog
       SET name = ?, category = ?, icon = ?, wash_price = ?, dry_clean_price = ?, iron_price = ?, wash_iron_price = ?, is_active = ?
       WHERE id = ?`
    ).run(
      String(b.name || item.name).trim(),
      String(b.category || item.category),
      String(b.icon || item.icon),
      b.wash_price !== undefined ? Math.max(1, Number(b.wash_price) || item.wash_price) : item.wash_price,
      b.dry_clean_price !== undefined ? Math.max(1, Number(b.dry_clean_price) || item.dry_clean_price) : item.dry_clean_price,
      b.iron_price !== undefined ? Math.max(1, Number(b.iron_price) || item.iron_price) : item.iron_price,
      b.wash_iron_price !== undefined ? Math.max(1, Number(b.wash_iron_price) || item.wash_iron_price) : item.wash_iron_price,
      nextActive,
      item.id
    );
    const updated = db.prepare('SELECT * FROM garment_catalog WHERE id = ?').get(item.id);
    logAudit(db, {
      userId: req.user.id,
      actionType: 'CATALOG_UPDATED',
      entityType: 'garment_catalog',
      entityId: updated.name,
      newValue: `Wash ${updated.wash_price} / Dry ${updated.dry_clean_price} / Iron ${updated.iron_price} / W&I ${updated.wash_iron_price}`
    });
    res.json({ item: updated });
  });

  router.delete('/catalog/:id', (req, res) => {
    const item = db.prepare('SELECT * FROM garment_catalog WHERE id = ?').get(Number(req.params.id));
    if (!item) return res.status(404).json({ error: 'Catalog item not found' });
    db.prepare('DELETE FROM store_prices WHERE garment_catalog_id = ?').run(item.id);
    db.prepare('DELETE FROM garment_catalog WHERE id = ?').run(item.id);
    logAudit(db, {
      userId: req.user.id,
      actionType: 'CATALOG_DELETED',
      entityType: 'garment_catalog',
      entityId: item.name
    });
    res.json({ ok: true });
  });

  router.put('/store-prices', (req, res) => {
    const { store_id, garment_catalog_id, service_id, price } = req.body || {};
    if (!store_id || !garment_catalog_id || !service_id || !(Number(price) > 0)) {
      return res.status(400).json({ error: 'store_id, garment_catalog_id, service_id, and positive price required' });
    }
    db.prepare(
      `INSERT INTO store_prices (store_id, garment_catalog_id, service_id, price)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(store_id, garment_catalog_id, service_id) DO UPDATE SET price = excluded.price`
    ).run(Number(store_id), Number(garment_catalog_id), Number(service_id), Number(price));
    logAudit(db, {
      storeId: Number(store_id),
      userId: req.user.id,
      actionType: 'STORE_PRICE_UPDATED',
      entityType: 'store_prices',
      entityId: `cat:${garment_catalog_id}/srv:${service_id}`,
      newValue: `Rs.${Number(price)}`
    });
    const storePrices = db
      .prepare(
        `SELECT sp.*, s.code as store_code, s.name as store_name, gc.name as garment_name, srv.name as service_name
         FROM store_prices sp
         JOIN stores s ON sp.store_id = s.id
         JOIN garment_catalog gc ON sp.garment_catalog_id = gc.id
         JOIN services srv ON sp.service_id = srv.id
         ORDER BY s.id ASC, gc.name ASC, srv.id ASC`
      )
      .all();
    res.json({ ok: true, storePrices });
  });

  router.delete('/store-prices/:id', (req, res) => {
    const existing = db.prepare('SELECT * FROM store_prices WHERE id = ?').get(Number(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Store custom price override not found' });
    db.prepare('DELETE FROM store_prices WHERE id = ?').run(existing.id);
    logAudit(db, {
      storeId: existing.store_id,
      userId: req.user.id,
      actionType: 'STORE_PRICE_DELETED',
      entityType: 'store_prices',
      entityId: `cat:${existing.garment_catalog_id}/srv:${existing.service_id}`,
      oldValue: `Rs.${existing.price}`
    });
    res.json({ ok: true });
  });

  // Multi-Store Customer Directory & Edit for Super Admin
  router.get('/customers', (req, res) => {
    const storeId = req.query.storeId ? Number(req.query.storeId) : null;
    const q = String(req.query.q || '').trim();
    const conditions = [];
    const params = [];
    if (storeId) {
      conditions.push('c.home_store_id = ?');
      params.push(storeId);
    }
    if (q) {
      const like = `%${q}%`;
      conditions.push('(c.name LIKE ? OR c.phone LIKE ? OR c.customer_code LIKE ? OR c.address LIKE ?)');
      params.push(like, like, like, like);
    }
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const customers = db
      .prepare(
        `SELECT c.*, s.code as home_store_code, s.name as home_store_name,
                (SELECT COUNT(*) FROM bills b WHERE b.customer_id = c.id) as order_count,
                (SELECT COALESCE(SUM(total_amount), 0) FROM bills b WHERE b.customer_id = c.id AND b.status NOT IN ('cancelled', 'refunded')) as total_spend
         FROM customers c
         JOIN stores s ON c.home_store_id = s.id
         ${whereClause}
         ORDER BY c.id DESC
         LIMIT 200`
      )
      .all(...params);
    res.json({ customers });
  });

  router.patch('/customers/:id', (req, res) => {
    const existing = db.prepare('SELECT * FROM customers WHERE id = ?').get(Number(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Customer not found' });
    const { name, phone, address, home_store_id } = req.body || {};
    const nextName = String(name || existing.name).trim();
    const nextAddr = String(address || existing.address).trim();
    const cleanPhone = normalizePhone(phone || existing.phone);
    if (!nextName || !nextAddr || cleanPhone.length < 10) {
      return res.status(400).json({ error: 'Valid name, 10-digit phone, and address are required' });
    }
    const allCusts = db.prepare('SELECT id, phone, customer_code, name FROM customers WHERE id != ?').all(existing.id);
    const dup = allCusts.find((c) => normalizePhone(c.phone) === cleanPhone);
    if (dup) {
      return res.status(409).json({ error: `Phone ${cleanPhone} already belongs to ${dup.customer_code} (${dup.name})` });
    }
    const nextStoreId = home_store_id ? Number(home_store_id) : existing.home_store_id;
    db.prepare('UPDATE customers SET name = ?, phone = ?, address = ?, home_store_id = ? WHERE id = ?').run(
      nextName,
      cleanPhone,
      nextAddr,
      nextStoreId,
      existing.id
    );
    logAudit(db, {
      storeId: nextStoreId,
      userId: req.user.id,
      actionType: 'CUSTOMER_UPDATED',
      entityType: 'customer',
      entityId: existing.customer_code,
      newValue: `${nextName} | ${cleanPhone}`
    });
    res.json({ customer: db.prepare('SELECT * FROM customers WHERE id = ?').get(existing.id) });
  });

  // Import Old Customer Data from CSV (Blueprint Section 12.8)
  router.post('/import-customers', (req, res) => {
    const { storeId, csvText } = req.body || {};
    if (!storeId || !csvText?.trim()) {
      return res.status(400).json({ error: 'storeId and csvText are required' });
    }
    const store = db.prepare('SELECT * FROM stores WHERE id = ?').get(Number(storeId));
    if (!store) return res.status(404).json({ error: 'Store not found' });

    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const existingPhones = new Set(db.prepare('SELECT phone FROM customers').all().map((r) => normalizePhone(r.phone)));
    let imported = 0;
    let skipped = 0;
    db.exec('BEGIN IMMEDIATE');
    try {
      for (let i = 0; i < lines.length; i++) {
        const parts = parseCsvLine(lines[i]);
        if (i === 0 && (parts[0] || '').toLowerCase().includes('name')) continue;
        const [name, rawPhone, address] = parts;
        const cleanPhone = normalizePhone(rawPhone);
        if (!name || cleanPhone.length < 10 || !address) {
          skipped++;
          continue;
        }
        if (existingPhones.has(cleanPhone)) {
          skipped++;
          continue;
        }
        const currentStore = db.prepare('SELECT next_customer_seq FROM stores WHERE id = ?').get(store.id);
        const code = formatCustomerId(store.code, currentStore.next_customer_seq);
        db.prepare('UPDATE stores SET next_customer_seq = next_customer_seq + 1 WHERE id = ?').run(store.id);
        db.prepare('INSERT INTO customers (customer_code, home_store_id, name, phone, address) VALUES (?, ?, ?, ?, ?)').run(
          code,
          store.id,
          name,
          cleanPhone,
          address
        );
        existingPhones.add(cleanPhone);
        imported++;
      }
      logAudit(db, {
        storeId: store.id,
        userId: req.user.id,
        actionType: 'CUSTOMERS_IMPORTED',
        entityType: 'customer',
        entityId: store.code,
        newValue: `Imported ${imported}, Skipped ${skipped}`
      });
      db.exec('COMMIT');
      res.json({ imported, skipped });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err.message });
    }
  });

  // Export Daily / Full Report CSV + Complete JSON Backup
  router.get('/export-csv', (req, res) => {
    const storeId = req.query.storeId ? Number(req.query.storeId) : null;
    const date = req.query.date ? String(req.query.date) : '';
    const conditions = [];
    const params = [];
    if (storeId) {
      conditions.push('b.store_id = ?');
      params.push(storeId);
    }
    if (date) {
      conditions.push('date(b.created_at) = ?');
      params.push(date);
    }
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const bills = db
      .prepare(
        `SELECT b.bill_number, s.code as store_code, c.customer_code, c.name as customer_name,
                c.phone, b.subtotal, b.discount_amount, b.total_amount, b.paid_amount,
                b.payment_mode, b.status, b.delivery_date, b.created_at
         FROM bills b
         JOIN stores s ON b.store_id = s.id
         JOIN customers c ON b.customer_id = c.id
         ${whereClause}
         ORDER BY b.id DESC`
      )
      .all(...params);

    const header = 'BillNumber,StoreCode,CustomerID,CustomerName,Phone,Subtotal,Discount,Total,Paid,Mode,Status,DeliveryDate,CreatedAt';
    const rows = bills.map((b) =>
      [
        b.bill_number,
        b.store_code,
        b.customer_code,
        `"${String(b.customer_name).replace(/"/g, '""')}"`,
        b.phone,
        b.subtotal,
        b.discount_amount,
        b.total_amount,
        b.paid_amount,
        b.payment_mode,
        b.status,
        b.delivery_date,
        b.created_at
      ].join(',')
    );
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="superdrycleaners-orders.csv"');
    res.send([header, ...rows].join('\n'));
  });

  router.get('/backup', (req, res) => {
    const snapshot = {
      exportedAt: new Date().toISOString(),
      exportedBy: req.user.username,
      stores: db.prepare('SELECT * FROM stores ORDER BY id').all(),
      users: db.prepare('SELECT id, username, full_name, role, store_id, is_active, last_login_at, created_at FROM users ORDER BY id').all(),
      settings: db.prepare('SELECT * FROM settings ORDER BY key').all(),
      services: db.prepare('SELECT * FROM services ORDER BY id').all(),
      garment_catalog: db.prepare('SELECT * FROM garment_catalog ORDER BY id').all(),
      store_prices: db.prepare('SELECT * FROM store_prices ORDER BY id').all(),
      customers: db.prepare('SELECT * FROM customers ORDER BY id').all(),
      bills: db.prepare('SELECT * FROM bills ORDER BY id').all(),
      bill_items: db.prepare('SELECT * FROM bill_items ORDER BY id').all(),
      payment_transactions: db.prepare('SELECT * FROM payment_transactions ORDER BY id').all(),
      cancellation_requests: db.prepare('SELECT * FROM cancellation_requests ORDER BY id').all(),
      riders: db.prepare('SELECT * FROM riders ORDER BY id').all(),
      shift_closures: db.prepare('SELECT * FROM shift_closures ORDER BY id').all(),
      expenses: db.prepare('SELECT * FROM expenses ORDER BY id').all(),
      feedbacks: db.prepare('SELECT * FROM feedbacks ORDER BY id').all(),
      whatsapp_logs: db.prepare('SELECT * FROM whatsapp_logs ORDER BY id').all(),
      uploaded_photos: db.prepare('SELECT * FROM uploaded_photos ORDER BY created_at').all(),
      audit_logs: db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 500').all()
    };
    db.prepare("DELETE FROM audit_logs WHERE action_type = 'BACKUP_EXPORTED'").run();
    logAudit(db, {
      userId: req.user.id,
      actionType: 'BACKUP_EXPORTED',
      entityType: 'system',
      entityId: 'FULL_JSON',
      newValue: `${snapshot.bills.length} bills, ${snapshot.customers.length} customers`
    });
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="superdrycleaners-backup-${toLocalIsoDate()}.json"`);
    res.send(JSON.stringify(snapshot, null, 2));
  });

  // Restore full JSON backup safely in an atomic transaction (preserves active passwords & sessions)
  router.post('/restore', (req, res) => {
    const raw = req.body && req.body.snapshot && typeof req.body.snapshot === 'object' ? req.body.snapshot : req.body;
    if (!raw || typeof raw !== 'object') {
      return res.status(400).json({ error: 'Invalid backup payload: expected JSON snapshot object' });
    }
    const requiredArrays = ['stores', 'users', 'services', 'customers', 'bills'];
    for (const key of requiredArrays) {
      if (!Array.isArray(raw[key])) {
        return res.status(400).json({ error: `Invalid backup format: missing "${key}" array` });
      }
    }
    if (raw.stores.length === 0) {
      return res.status(400).json({ error: 'Backup must include at least one store' });
    }
    if (!raw.users.some((u) => u && u.role === 'super_admin' && (u.is_active === undefined || Number(u.is_active) === 1))) {
      return res.status(400).json({ error: 'Backup must include at least one active Super Admin account' });
    }

    const existingUsers = db.prepare('SELECT id, username, password_hash, must_change_password FROM users').all();
    const hashByUsername = new Map(existingUsers.map((u) => [u.username, u.password_hash]));
    const hashById = new Map(existingUsers.map((u) => [u.id, u.password_hash]));
    const existingSessions = db
      .prepare('SELECT * FROM user_sessions WHERE revoked = 0 AND expires_at > ?')
      .all(Date.now());

    const settingsArr = Array.isArray(raw.settings) ? raw.settings : [];
    const catalogArr = Array.isArray(raw.garment_catalog) ? raw.garment_catalog : [];
    const storePricesArr = Array.isArray(raw.store_prices) ? raw.store_prices : [];
    const billItemsArr = Array.isArray(raw.bill_items) ? raw.bill_items : [];
    const paymentsArr = Array.isArray(raw.payment_transactions) ? raw.payment_transactions : [];
    const cancelArr = Array.isArray(raw.cancellation_requests) ? raw.cancellation_requests : [];
    const ridersArr = Array.isArray(raw.riders) ? raw.riders : [];
    const closuresArr = Array.isArray(raw.shift_closures) ? raw.shift_closures : [];
    const expensesArr = Array.isArray(raw.expenses) ? raw.expenses : [];
    const feedbacksArr = Array.isArray(raw.feedbacks) ? raw.feedbacks : [];
    const waArr = Array.isArray(raw.whatsapp_logs) ? raw.whatsapp_logs : [];
    const photosArr = Array.isArray(raw.uploaded_photos) ? raw.uploaded_photos : [];
    const auditArr = Array.isArray(raw.audit_logs) ? [...raw.audit_logs].sort((a, b) => Number(a.id || 0) - Number(b.id || 0)) : [];

    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE');
    try {
      const clearTables = [
        'uploaded_photos',
        'whatsapp_logs',
        'feedbacks',
        'audit_logs',
        'expenses',
        'shift_closures',
        'riders',
        'cancellation_requests',
        'payment_transactions',
        'bill_items',
        'bills',
        'customers',
        'store_prices',
        'garment_catalog',
        'services',
        'settings',
        'password_reset_requests',
        'user_sessions',
        'users',
        'stores'
      ];
      for (const tbl of clearTables) {
        db.prepare(`DELETE FROM ${tbl}`).run();
      }
      db.prepare('DELETE FROM login_activity').run();
      const hasSeq = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='sqlite_sequence'").get();
      if (hasSeq) {
        db.prepare('DELETE FROM sqlite_sequence').run();
      }

      const insStore = db.prepare(
        `INSERT INTO stores (id, code, name, address, phone, next_customer_seq, next_bill_seq, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const s of raw.stores) {
        insStore.run(
          s.id,
          String(s.code || '').toUpperCase(),
          String(s.name || ''),
          String(s.address || ''),
          String(s.phone || ''),
          Number(s.next_customer_seq ?? 1),
          Number(s.next_bill_seq ?? 1),
          s.is_active === undefined ? 1 : Number(s.is_active),
          s.created_at || new Date().toISOString().slice(0, 19).replace('T', ' ')
        );
      }

      const restoredUserIds = new Set();
      const insUser = db.prepare(
        `INSERT INTO users (id, username, password_hash, full_name, role, store_id, is_active, failed_login_attempts, locked_until, last_login_at, must_change_password, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const u of raw.users) {
        const preservedHash =
          u.password_hash ||
          hashByUsername.get(u.username) ||
          hashById.get(u.id) ||
          hashPassword(u.role === 'super_admin' ? 'owner123' : 'store123');
        restoredUserIds.add(Number(u.id));
        insUser.run(
          u.id,
          u.username,
          preservedHash,
          String(u.full_name || u.username),
          u.role,
          u.store_id ?? null,
          u.is_active === undefined ? 1 : Number(u.is_active),
          Number(u.failed_login_attempts || 0),
          u.locked_until ?? null,
          u.last_login_at ?? null,
          Number(u.must_change_password || 0),
          u.created_at || new Date().toISOString().slice(0, 19).replace('T', ' ')
        );
      }

      const insSession = db.prepare(
        `INSERT INTO user_sessions (token_id, user_id, ip_address, user_agent, last_activity_at, expires_at, revoked, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
      );
      for (const sess of existingSessions) {
        if (restoredUserIds.has(Number(sess.user_id))) {
          insSession.run(
            sess.token_id,
            sess.user_id,
            sess.ip_address || '',
            sess.user_agent || '',
            sess.last_activity_at,
            sess.expires_at,
            sess.created_at || new Date().toISOString().slice(0, 19).replace('T', ' ')
          );
        }
      }

      const insSetting = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
      for (const st of settingsArr) {
        if (st && st.key) insSetting.run(String(st.key), String(st.value ?? ''));
      }

      const insService = db.prepare(
        `INSERT INTO services (id, name, turnaround_days, tag_material, base_price, is_active)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      for (const srv of raw.services) {
        insService.run(
          srv.id,
          srv.name,
          Number(srv.turnaround_days ?? 2),
          srv.tag_material || 'fabric_heat_seal',
          Number(srv.base_price ?? 100),
          srv.is_active === undefined ? 1 : Number(srv.is_active)
        );
      }

      const insCat = db.prepare(
        `INSERT INTO garment_catalog (id, name, category, icon, wash_price, dry_clean_price, iron_price, wash_iron_price, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const c of catalogArr) {
        insCat.run(
          c.id,
          c.name,
          c.category || 'Men',
          c.icon || '👕',
          Number(c.wash_price ?? 80),
          Number(c.dry_clean_price ?? 150),
          Number(c.iron_price ?? 40),
          Number(c.wash_iron_price ?? 100),
          c.is_active === undefined ? 1 : Number(c.is_active)
        );
      }

      const insSp = db.prepare(
        'INSERT INTO store_prices (id, store_id, garment_catalog_id, service_id, price) VALUES (?, ?, ?, ?, ?)'
      );
      for (const sp of storePricesArr) {
        insSp.run(sp.id, sp.store_id, sp.garment_catalog_id, sp.service_id, Number(sp.price));
      }

      const insCust = db.prepare(
        `INSERT INTO customers (id, customer_code, home_store_id, name, phone, address, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const c of raw.customers) {
        insCust.run(
          c.id,
          c.customer_code,
          c.home_store_id,
          c.name,
          String(c.phone || ''),
          String(c.address || ''),
          c.created_at || new Date().toISOString().slice(0, 19).replace('T', ' ')
        );
      }

      const insBill = db.prepare(
        `INSERT INTO bills (
          id, bill_number, store_id, customer_id, created_by_user_id,
          subtotal, discount_percent, discount_amount,
          gst_rate_percent, gst_inclusive, taxable_amount, cgst_amount, sgst_amount, gst_amount, gstin, customer_gstin,
          total_amount, advance_paid, paid_amount,
          payment_mode, pickup_time, delivery_date, is_late_pickup, tags_printed, tags_scanned_count,
          status, delivery_rider, remarks, cancel_reason, cancelled_by_user_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const b of raw.bills) {
        insBill.run(
          b.id,
          b.bill_number,
          b.store_id,
          b.customer_id,
          b.created_by_user_id,
          Number(b.subtotal ?? 0),
          Number(b.discount_percent ?? 0),
          Number(b.discount_amount ?? 0),
          b.gst_rate_percent !== undefined ? b.gst_rate_percent : null,
          b.gst_inclusive !== undefined ? Number(b.gst_inclusive) : 1,
          Number(b.taxable_amount ?? 0),
          Number(b.cgst_amount ?? 0),
          Number(b.sgst_amount ?? 0),
          Number(b.gst_amount ?? 0),
          String(b.gstin || ''),
          String(b.customer_gstin || ''),
          Number(b.total_amount ?? 0),
          Number(b.advance_paid ?? 0),
          Number(b.paid_amount ?? 0),
          b.payment_mode || 'cash',
          b.pickup_time || b.created_at || new Date().toISOString(),
          b.delivery_date || toLocalIsoDate(),
          Number(b.is_late_pickup || 0),
          Number(b.tags_printed || 0),
          Number(b.tags_scanned_count || 0),
          b.status || 'active',
          String(b.delivery_rider || ''),
          String(b.remarks || ''),
          b.cancel_reason ?? null,
          b.cancelled_by_user_id ?? null,
          b.created_at || new Date().toISOString().slice(0, 19).replace('T', ' ')
        );
      }

      const insBi = db.prepare(
        `INSERT INTO bill_items (
          id, bill_id, store_id, garment_id, barcode_value, garment_name, color,
          service_id, service_name, defects, brand, top_ups, photo_url, tag_material,
          original_price, price, tag_printed, tag_scanned, workflow_stage,
          reprocess_count, last_qc_note, updated_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const it of billItemsArr) {
        insBi.run(
          it.id,
          it.bill_id,
          it.store_id,
          it.garment_id,
          it.barcode_value || it.garment_id,
          it.garment_name,
          it.color || 'White',
          it.service_id,
          it.service_name || 'Wash',
          String(it.defects || ''),
          String(it.brand || ''),
          String(it.top_ups || ''),
          String(it.photo_url || ''),
          it.tag_material || 'fabric_heat_seal',
          Number(it.original_price ?? it.price ?? 0),
          Number(it.price ?? 0),
          Number(it.tag_printed || 0),
          Number(it.tag_scanned || 0),
          it.workflow_stage || 'billed',
          Number(it.reprocess_count || 0),
          String(it.last_qc_note || ''),
          it.updated_at || it.created_at || new Date().toISOString().slice(0, 19).replace('T', ' '),
          it.created_at || new Date().toISOString().slice(0, 19).replace('T', ' ')
        );
      }

      const insPay = db.prepare(
        `INSERT INTO payment_transactions (id, bill_id, store_id, user_id, amount, mode, kind, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const p of paymentsArr) {
        insPay.run(
          p.id,
          p.bill_id,
          p.store_id,
          p.user_id,
          Number(p.amount),
          p.mode || 'cash',
          p.kind || 'advance',
          p.created_at || new Date().toISOString().slice(0, 19).replace('T', ' ')
        );
      }

      const insCancel = db.prepare(
        `INSERT INTO cancellation_requests (id, bill_id, store_id, requested_by_user_id, request_type, reason, refund_amount, status, reviewed_by_user_id, review_note, reviewed_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const cr of cancelArr) {
        insCancel.run(
          cr.id,
          cr.bill_id,
          cr.store_id,
          cr.requested_by_user_id,
          cr.request_type || 'cancel',
          cr.reason || '',
          Number(cr.refund_amount || 0),
          cr.status || 'pending',
          cr.reviewed_by_user_id ?? null,
          String(cr.review_note || ''),
          cr.reviewed_at ?? null,
          cr.created_at || new Date().toISOString().slice(0, 19).replace('T', ' ')
        );
      }

      const insRider = db.prepare(
        `INSERT INTO riders (id, store_id, name, phone, vehicle_no, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const r of ridersArr) {
        insRider.run(
          r.id,
          r.store_id,
          r.name,
          String(r.phone || ''),
          String(r.vehicle_no || ''),
          r.is_active === undefined ? 1 : Number(r.is_active),
          r.created_at || new Date().toISOString().slice(0, 19).replace('T', ' ')
        );
      }

      const insClosure = db.prepare(
        `INSERT INTO shift_closures (id, store_id, closed_by_user_id, closure_date, expected_cash, actual_cash, variance, upi_total, card_total, refund_total, bills_count, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const sc of closuresArr) {
        insClosure.run(
          sc.id,
          sc.store_id,
          sc.closed_by_user_id,
          sc.closure_date,
          Number(sc.expected_cash || 0),
          Number(sc.actual_cash || 0),
          Number(sc.variance || 0),
          Number(sc.upi_total || 0),
          Number(sc.card_total || 0),
          Number(sc.refund_total || 0),
          Number(sc.bills_count || 0),
          String(sc.notes || ''),
          sc.created_at || new Date().toISOString().slice(0, 19).replace('T', ' ')
        );
      }

      const insExp = db.prepare(
        `INSERT INTO expenses (id, store_id, category, title, amount, expense_date, payment_mode, notes, created_by_user_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const ex of expensesArr) {
        insExp.run(
          ex.id,
          ex.store_id ?? null,
          ex.category || 'other',
          String(ex.title || ''),
          Number(ex.amount),
          ex.expense_date || toLocalIsoDate(),
          ex.payment_mode || 'cash',
          String(ex.notes || ''),
          ex.created_by_user_id ?? null,
          ex.created_at || new Date().toISOString().slice(0, 19).replace('T', ' ')
        );
      }

      const insFb = db.prepare(
        `INSERT INTO feedbacks (id, store_id, customer_id, bill_id, garment_item_id, submitted_by_user_id, feedback_type, source_panel, rating, product_name, subject, message, status, admin_reply, replied_by_user_id, replied_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const fb of feedbacksArr) {
        insFb.run(
          fb.id,
          fb.store_id ?? null,
          fb.customer_id ?? null,
          fb.bill_id ?? null,
          fb.garment_item_id ?? null,
          fb.submitted_by_user_id ?? null,
          fb.feedback_type || 'customer_service',
          fb.source_panel || 'store_admin',
          Number(fb.rating || 5),
          String(fb.product_name || ''),
          String(fb.subject || ''),
          String(fb.message || ''),
          fb.status || 'open',
          String(fb.admin_reply || ''),
          fb.replied_by_user_id ?? null,
          fb.replied_at ?? null,
          fb.created_at || new Date().toISOString().slice(0, 19).replace('T', ' ')
        );
      }

      const insWa = db.prepare(
        `INSERT INTO whatsapp_logs (id, bill_id, store_id, customer_id, phone, message_type, message_body, wa_link, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const w of waArr) {
        insWa.run(
          w.id,
          w.bill_id ?? null,
          w.store_id ?? null,
          w.customer_id ?? null,
          String(w.phone || ''),
          w.message_type || 'pickup_bill',
          String(w.message_body || ''),
          String(w.wa_link || ''),
          w.status || 'queued',
          w.created_at || new Date().toISOString().slice(0, 19).replace('T', ' ')
        );
      }

      const insPhoto = db.prepare(
        'INSERT OR REPLACE INTO uploaded_photos (file_name, mime_type, data_base64, created_at) VALUES (?, ?, ?, ?)'
      );
      for (const ph of photosArr) {
        if (!ph?.file_name || !ph?.data_base64) continue;
        insPhoto.run(
          String(ph.file_name),
          String(ph.mime_type || 'image/jpeg'),
          String(ph.data_base64),
          ph.created_at || new Date().toISOString().slice(0, 19).replace('T', ' ')
        );
      }

      const insAudit = db.prepare(
        `INSERT INTO audit_logs (id, store_id, user_id, action_type, entity_type, entity_id, old_value, new_value, reason, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const al of auditArr) {
        insAudit.run(
          al.id,
          al.store_id ?? null,
          al.user_id ?? null,
          al.action_type,
          al.entity_type,
          String(al.entity_id || ''),
          al.old_value ?? null,
          al.new_value ?? null,
          String(al.reason || ''),
          String(al.metadata_json || '{}'),
          al.created_at || new Date().toISOString().slice(0, 19).replace('T', ' ')
        );
      }

      logAudit(db, {
        userId: restoredUserIds.has(Number(req.user.id)) ? req.user.id : null,
        actionType: 'BACKUP_RESTORED',
        entityType: 'system',
        entityId: 'FULL_JSON',
        newValue: `${raw.stores.length} stores, ${raw.customers.length} customers, ${raw.bills.length} bills, ${expensesArr.length} expenses`
      });

      db.exec('COMMIT');
      db.exec('PRAGMA foreign_keys = ON;');
      ensureDefaultStoreAdmins(db);
      const restoredUsersCount = db.prepare('SELECT COUNT(*) as cnt FROM users').get().cnt;
      res.json({
        ok: true,
        restored: {
          stores: raw.stores.length,
          users: restoredUsersCount,
          customers: raw.customers.length,
          bills: raw.bills.length,
          garments: billItemsArr.length,
          expenses: expensesArr.length
        }
      });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: `Restore failed: ${err.message}` });
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  });

  router.get('/system-status', (req, res) => {
    const nowMs = Date.now();
    const isServerless = Boolean(process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME);
    const counts = {
      stores: db.prepare('SELECT COUNT(*) as cnt FROM stores').get().cnt,
      activeStores: db.prepare('SELECT COUNT(*) as cnt FROM stores WHERE is_active = 1').get().cnt,
      users: db.prepare("SELECT COUNT(*) as cnt FROM users WHERE role != 'delivery'").get().cnt,
      activeSessions: db.prepare('SELECT COUNT(*) as cnt FROM user_sessions WHERE revoked = 0 AND expires_at > ?').get(nowMs).cnt,
      customers: db.prepare('SELECT COUNT(*) as cnt FROM customers').get().cnt,
      bills: db.prepare('SELECT COUNT(*) as cnt FROM bills').get().cnt,
      garmentItems: db.prepare('SELECT COUNT(*) as cnt FROM bill_items').get().cnt,
      services: db.prepare('SELECT COUNT(*) as cnt FROM services').get().cnt,
      catalogItems: db.prepare('SELECT COUNT(*) as cnt FROM garment_catalog').get().cnt,
      feedbacks: db.prepare('SELECT COUNT(*) as cnt FROM feedbacks').get().cnt,
      riders: db.prepare('SELECT COUNT(*) as cnt FROM riders WHERE is_active = 1').get().cnt,
      shiftClosures: db.prepare('SELECT COUNT(*) as cnt FROM shift_closures').get().cnt,
      expenses: db.prepare('SELECT COUNT(*) as cnt FROM expenses').get().cnt,
      auditLogs: db.prepare('SELECT COUNT(*) as cnt FROM audit_logs').get().cnt
    };
    res.json({
      ok: true,
      runtime: isServerless ? 'netlify-serverless' : 'local-node-sqlite',
      serverTime: new Date().toISOString(),
      counts
    });
  });

  router.get('/whatsapp-logs', (req, res) => {
    const logs = db
      .prepare(
        `SELECT w.*, s.code as store_code, s.name as store_name, c.name as customer_name, c.customer_code, b.bill_number
         FROM whatsapp_logs w
         LEFT JOIN stores s ON w.store_id = s.id
         LEFT JOIN customers c ON w.customer_id = c.id
         LEFT JOIN bills b ON w.bill_id = b.id
         ORDER BY w.id DESC LIMIT 100`
      )
      .all();
    res.json({ logs });
  });

  // Feedback Center (Customer, Garment Care, Product Quality, Delivery, Workshop QC, Complaints & Suggestions)
  router.get('/feedbacks', (req, res) => {
    const data = listFeedbacks(db, {
      storeId: req.query.storeId ? Number(req.query.storeId) : null,
      feedbackType: req.query.type ? String(req.query.type) : '',
      status: req.query.status ? String(req.query.status) : '',
      minRating: req.query.minRating ? Number(req.query.minRating) : null,
      maxRating: req.query.maxRating ? Number(req.query.maxRating) : null,
      q: req.query.q ? String(req.query.q) : ''
    });
    res.json(data);
  });

  router.post('/feedbacks', (req, res) => {
    try {
      const b = req.body || {};
      const feedback = createFeedback(db, {
        storeId: b.storeId || null,
        customerId: b.customerId || null,
        billId: b.billId || null,
        garmentItemId: b.garmentItemId || null,
        submittedByUserId: req.user.id,
        feedbackType: b.feedbackType || 'customer_service',
        sourcePanel: b.sourcePanel || 'super_admin',
        rating: b.rating ?? 5,
        productName: b.productName || '',
        subject: b.subject || '',
        message: b.message || ''
      });
      res.status(201).json({ feedback });
    } catch (err) {
      res.status(err.statusCode || 500).json({ error: err.message });
    }
  });

  router.patch('/feedbacks/:id', (req, res) => {
    const existing = db.prepare('SELECT * FROM feedbacks WHERE id = ?').get(Number(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Feedback not found' });

    const { status, adminReply } = req.body || {};
    const nextStatus = status !== undefined ? String(status) : existing.status;
    if (!FEEDBACK_STATUSES.includes(nextStatus)) {
      return res.status(400).json({ error: 'Invalid feedback status' });
    }

    const nextReply = adminReply !== undefined ? String(adminReply).trim() : existing.admin_reply;
    db.prepare(
      `UPDATE feedbacks
       SET status = ?,
           admin_reply = ?,
           replied_by_user_id = CASE WHEN ? != '' OR ? != ? THEN ? ELSE replied_by_user_id END,
           replied_at = CASE WHEN ? != '' OR ? != ? THEN datetime('now', 'localtime') ELSE replied_at END
       WHERE id = ?`
    ).run(
      nextStatus,
      nextReply,
      nextReply,
      nextStatus,
      existing.status,
      req.user.id,
      nextReply,
      nextStatus,
      existing.status,
      existing.id
    );

    logAudit(db, {
      storeId: existing.store_id,
      userId: req.user.id,
      actionType: 'FEEDBACK_UPDATED',
      entityType: 'feedback',
      entityId: String(existing.id),
      oldValue: existing.status,
      newValue: nextStatus,
      reason: nextReply || `Feedback status changed to ${nextStatus}`
    });

    const { feedbacks } = listFeedbacks(db, {});
    const updated = feedbacks.find((f) => f.id === existing.id);
    res.json({ feedback: updated });
  });

  router.delete('/feedbacks/:id', (req, res) => {
    const existing = db.prepare('SELECT * FROM feedbacks WHERE id = ?').get(Number(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Feedback not found' });
    db.prepare('DELETE FROM feedbacks WHERE id = ?').run(existing.id);
    logAudit(db, {
      storeId: existing.store_id,
      userId: req.user.id,
      actionType: 'FEEDBACK_DELETED',
      entityType: 'feedback',
      entityId: String(existing.id),
      oldValue: existing.subject || existing.feedback_type
    });
    res.json({ ok: true });
  });

  // Delivery Riders CRUD & Store Shift Closures Reporting across stores
  router.get('/riders', (req, res) => {
    const storeId = req.query.storeId ? Number(req.query.storeId) : null;
    const riders = db
      .prepare(
        `SELECT r.*, s.code as store_code, s.name as store_name
         FROM riders r
         JOIN stores s ON r.store_id = s.id
         ${storeId ? 'WHERE r.store_id = ?' : ''}
         ORDER BY r.is_active DESC, s.id ASC, r.name ASC`
      )
      .all(...(storeId ? [storeId] : []));
    res.json({ riders });
  });

  router.post('/riders', (req, res) => {
    const { store_id, name, phone = '', vehicle_no = '' } = req.body || {};
    const storeId = Number(store_id);
    const cleanName = String(name || '').trim();
    if (!storeId || !cleanName) return res.status(400).json({ error: 'store_id and rider name are required' });
    const store = db.prepare('SELECT id FROM stores WHERE id = ?').get(storeId);
    if (!store) return res.status(404).json({ error: 'Store not found' });
    const dup = db.prepare('SELECT id FROM riders WHERE store_id = ? AND lower(name) = lower(?)').get(storeId, cleanName);
    if (dup) return res.status(409).json({ error: `Rider "${cleanName}" already exists in this store` });

    const info = db
      .prepare('INSERT INTO riders (store_id, name, phone, vehicle_no, is_active) VALUES (?, ?, ?, ?, 1)')
      .run(storeId, cleanName, String(phone).trim(), String(vehicle_no).trim());
    const rider = db.prepare('SELECT * FROM riders WHERE id = ?').get(info.lastInsertRowid);
    logAudit(db, {
      storeId,
      userId: req.user.id,
      actionType: 'RIDER_CREATED',
      entityType: 'rider',
      entityId: cleanName
    });
    res.status(201).json({ rider });
  });

  router.patch('/riders/:id', (req, res) => {
    const existing = db.prepare('SELECT * FROM riders WHERE id = ?').get(Number(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Rider not found' });
    const { name, phone, vehicle_no, is_active } = req.body || {};
    const nextActive = is_active === undefined ? existing.is_active : is_active ? 1 : 0;
    db.prepare('UPDATE riders SET name = ?, phone = ?, vehicle_no = ?, is_active = ? WHERE id = ?').run(
      String(name || existing.name).trim(),
      phone !== undefined ? String(phone).trim() : existing.phone,
      vehicle_no !== undefined ? String(vehicle_no).trim() : existing.vehicle_no,
      nextActive,
      existing.id
    );
    res.json({ rider: db.prepare('SELECT * FROM riders WHERE id = ?').get(existing.id) });
  });

  router.delete('/riders/:id', (req, res) => {
    const existing = db.prepare('SELECT * FROM riders WHERE id = ?').get(Number(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Rider not found' });
    db.prepare('DELETE FROM riders WHERE id = ?').run(existing.id);
    logAudit(db, {
      storeId: existing.store_id,
      userId: req.user.id,
      actionType: 'RIDER_DELETED',
      entityType: 'rider',
      entityId: existing.name
    });
    res.json({ ok: true });
  });

  router.get('/shift-closures', (req, res) => {
    const storeId = req.query.storeId ? Number(req.query.storeId) : null;
    const closures = db
      .prepare(
        `SELECT sc.*, s.code as store_code, s.name as store_name, u.full_name as closed_by_name
         FROM shift_closures sc
         JOIN stores s ON sc.store_id = s.id
         JOIN users u ON sc.closed_by_user_id = u.id
         ${storeId ? 'WHERE sc.store_id = ?' : ''}
         ORDER BY sc.id DESC
         LIMIT 100`
      )
      .all(...(storeId ? [storeId] : []));
    res.json({ closures });
  });

  // Operating Expenses (Chemical, Rent, Petrol, Salary, etc.) & Net Profit Calculation
  router.get('/expenses', (req, res) => {
    const today = toLocalIsoDate(new Date());
    const rawStore = req.query.storeId ? String(req.query.storeId) : '';
    const storeId = rawStore && rawStore !== 'all' && rawStore !== 'hq' ? Number(rawStore) : null;
    const isHqOnly = rawStore === 'hq';
    const category = req.query.category ? String(req.query.category).trim().toLowerCase() : '';
    const filterType = String(req.query.filterType || 'all');
    const dateVal = String(req.query.date || today);
    const monthVal = String(req.query.month || today.slice(0, 7));
    const yearVal = String(req.query.year || today.slice(0, 4));
    const fromVal = String(req.query.from || `${today.slice(0, 7)}-01`);
    const toVal = String(req.query.to || today);

    const baseExpConds = [];
    const baseExpParams = [];
    if (isHqOnly) {
      baseExpConds.push('e.store_id IS NULL');
    } else if (storeId) {
      baseExpConds.push('e.store_id = ?');
      baseExpParams.push(storeId);
    }
    if (filterType === 'date' && isValidIsoDate(dateVal)) {
      baseExpConds.push('e.expense_date = ?');
      baseExpParams.push(dateVal);
    } else if (filterType === 'month' && /^\d{4}-\d{2}$/.test(monthVal)) {
      baseExpConds.push("strftime('%Y-%m', e.expense_date) = ?");
      baseExpParams.push(monthVal);
    } else if (filterType === 'year' && /^\d{4}$/.test(yearVal)) {
      baseExpConds.push("strftime('%Y', e.expense_date) = ?");
      baseExpParams.push(yearVal);
    } else if (filterType === 'custom' && isValidIsoDate(fromVal) && isValidIsoDate(toVal)) {
      baseExpConds.push('e.expense_date BETWEEN ? AND ?');
      baseExpParams.push(fromVal, toVal);
    }

    const expConds = [...baseExpConds];
    const expParams = [...baseExpParams];
    if (category) {
      expConds.push('e.category = ?');
      expParams.push(category);
    }

    const baseExpWhere = baseExpConds.length > 0 ? `WHERE ${baseExpConds.join(' AND ')}` : '';
    const expWhere = expConds.length > 0 ? `WHERE ${expConds.join(' AND ')}` : '';
    const expenses = db
      .prepare(
        `SELECT e.*, s.code as store_code, s.name as store_name, u.full_name as created_by_name
         FROM expenses e
         LEFT JOIN stores s ON e.store_id = s.id
         LEFT JOIN users u ON e.created_by_user_id = u.id
         ${expWhere}
         ORDER BY e.expense_date DESC, e.id DESC`
      )
      .all(...expParams);

    const categoryBreakdown = db
      .prepare(
        `SELECT e.category, COUNT(*) as count, COALESCE(SUM(e.amount), 0) as total
         FROM expenses e
         ${expWhere}
         GROUP BY e.category
         ORDER BY total DESC`
      )
      .all(...expParams);

    const filteredExpenses = Number(expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0).toFixed(2));
    const totalExpenses = category
      ? Number(
          (db.prepare(`SELECT COALESCE(SUM(e.amount), 0) as total FROM expenses e ${baseExpWhere}`).get(...baseExpParams).total || 0).toFixed(2)
        )
      : filteredExpenses;

    // Revenue & Net Collection for same store & period (for Net Profit P&L)
    const billFilter = buildPeriodFilter('b', {
      storeId: isHqOnly ? null : storeId,
      filterType,
      dateVal,
      monthVal,
      yearVal,
      fromVal,
      toVal
    });
    const billWhere =
      billFilter.conditions.length > 0
        ? `WHERE ${billFilter.conditions.join(' AND ')} AND b.status NOT IN ('cancelled', 'refunded')`
        : "WHERE b.status NOT IN ('cancelled', 'refunded')";
    const revRow = isHqOnly
      ? { billed_revenue: 0, bills_count: 0 }
      : db
          .prepare(
            `SELECT COUNT(*) as bills_count, COALESCE(SUM(b.total_amount), 0) as billed_revenue
             FROM bills b ${billWhere}`
          )
          .get(...billFilter.params);

    const txFilter = buildPeriodFilter('pt', {
      storeId: isHqOnly ? null : storeId,
      filterType,
      dateVal,
      monthVal,
      yearVal,
      fromVal,
      toVal
    });
    const txWhere = txFilter.conditions.length > 0 ? `WHERE ${txFilter.conditions.join(' AND ')}` : '';
    const collRow = isHqOnly
      ? { net_collected: 0, refunds: 0 }
      : db
          .prepare(
            `SELECT COALESCE(SUM(CASE WHEN pt.kind = 'refund' THEN -pt.amount ELSE pt.amount END), 0) as net_collected,
                    COALESCE(SUM(CASE WHEN pt.kind = 'refund' THEN pt.amount ELSE 0 END), 0) as refunds
             FROM payment_transactions pt ${txWhere}`
          )
          .get(...txFilter.params);

    const billedRevenue = Number(Number(revRow.billed_revenue || 0).toFixed(2));
    const collectedRevenue = Number(Number(collRow.net_collected || 0).toFixed(2));
    const netProfitBilled = Number((billedRevenue - totalExpenses).toFixed(2));
    const netProfitCash = Number((collectedRevenue - totalExpenses).toFixed(2));
    const profitMarginPercent = billedRevenue > 0 ? Number(((netProfitBilled / billedRevenue) * 100).toFixed(1)) : 0;

    res.json({
      categories: EXPENSE_CATEGORIES,
      expenses,
      categoryBreakdown,
      profitSummary: {
        billsCount: revRow.bills_count || 0,
        billedRevenue,
        collectedRevenue,
        refunds: Number(Number(collRow.refunds || 0).toFixed(2)),
        totalExpenses,
        filteredExpenses,
        filteredCategory: category || null,
        netProfitBilled,
        netProfitCash,
        profitMarginPercent
      }
    });
  });

  router.post('/expenses', (req, res) => {
    const { storeId, category, title, amount, expenseDate, paymentMode = 'cash', notes = '' } = req.body || {};
    const cleanCat = String(category || '').trim().toLowerCase();
    const cleanTitle = String(title || '').trim();
    const numAmt = Number(amount);
    const cleanDate = expenseDate ? String(expenseDate).trim() : toLocalIsoDate(new Date());
    const cleanMode = String(paymentMode || 'cash').trim().toLowerCase();

    if (!EXPENSE_CATEGORIES.includes(cleanCat)) {
      return res.status(400).json({ error: `category must be one of: ${EXPENSE_CATEGORIES.join(', ')}` });
    }
    if (!cleanTitle) return res.status(400).json({ error: 'Expense title / description is required' });
    if (!Number.isFinite(numAmt) || numAmt <= 0) return res.status(400).json({ error: 'Valid positive amount is required' });
    if (!isValidIsoDate(cleanDate)) return res.status(400).json({ error: 'expenseDate must be YYYY-MM-DD' });
    if (!EXPENSE_PAY_MODES.includes(cleanMode)) {
      return res.status(400).json({ error: `paymentMode must be one of: ${EXPENSE_PAY_MODES.join(', ')}` });
    }

    let resolvedStoreId = null;
    if (storeId !== undefined && storeId !== null && String(storeId).trim() !== '' && String(storeId) !== 'hq') {
      resolvedStoreId = Number(storeId);
      const st = db.prepare('SELECT id FROM stores WHERE id = ?').get(resolvedStoreId);
      if (!st) return res.status(404).json({ error: 'Selected store not found' });
    }

    const info = db
      .prepare(
        `INSERT INTO expenses (store_id, category, title, amount, expense_date, payment_mode, notes, created_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        resolvedStoreId,
        cleanCat,
        cleanTitle,
        Number(numAmt.toFixed(2)),
        cleanDate,
        cleanMode,
        String(notes || '').trim(),
        req.user.id
      );

    const expense = db
      .prepare(
        `SELECT e.*, s.code as store_code, s.name as store_name, u.full_name as created_by_name
         FROM expenses e
         LEFT JOIN stores s ON e.store_id = s.id
         LEFT JOIN users u ON e.created_by_user_id = u.id
         WHERE e.id = ?`
      )
      .get(info.lastInsertRowid);

    logAudit(db, {
      storeId: resolvedStoreId,
      userId: req.user.id,
      actionType: 'EXPENSE_RECORDED',
      entityType: 'expense',
      entityId: String(expense.id),
      newValue: `[${cleanCat.toUpperCase()}] ${cleanTitle} = Rs.${expense.amount}`,
      reason: String(notes || '').trim()
    });
    res.status(201).json({ expense });
  });

  router.delete('/expenses/:id', (req, res) => {
    const existing = db.prepare('SELECT * FROM expenses WHERE id = ?').get(Number(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Expense entry not found' });
    db.prepare('DELETE FROM expenses WHERE id = ?').run(existing.id);
    logAudit(db, {
      storeId: existing.store_id,
      userId: req.user.id,
      actionType: 'EXPENSE_DELETED',
      entityType: 'expense',
      entityId: String(existing.id),
      oldValue: `[${existing.category}] ${existing.title} = Rs.${existing.amount}`
    });
    res.json({ ok: true });
  });

  // GST Report: GSTIN, CGST/SGST tax breakup, monthly summary, and CSV export
  router.get('/gst-report', (req, res) => {
    const today = toLocalIsoDate(new Date());
    const storeId = req.query.storeId && req.query.storeId !== 'all' ? Number(req.query.storeId) : null;
    const filterType = String(req.query.filterType || 'month');
    const dateVal = String(req.query.date || today);
    const monthVal = String(req.query.month || today.slice(0, 7));
    const yearVal = String(req.query.year || today.slice(0, 4));
    const fromVal = String(req.query.from || `${today.slice(0, 7)}-01`);
    const toVal = String(req.query.to || today);
    const format = String(req.query.format || 'json').toLowerCase();

    const settingsRows = db.prepare('SELECT key, value FROM settings').all();
    const settings = Object.fromEntries(settingsRows.map((r) => [r.key, r.value]));
    const hasExplicitRate = req.query.gstRate !== undefined && req.query.gstRate !== '';
    const overrideRate = hasExplicitRate ? Number(req.query.gstRate) : Number(settings.gst_rate_percent ?? 18);
    const gstRatePercent = Number.isFinite(overrideRate) && overrideRate >= 0 && overrideRate <= 28 ? overrideRate : 18;
    const gstInclusive = String(settings.gst_inclusive ?? 'true') !== 'false';

    const { conditions, params } = buildPeriodFilter('b', {
      storeId,
      filterType,
      dateVal,
      monthVal,
      yearVal,
      fromVal,
      toVal
    });
    const activeWhere =
      conditions.length > 0
        ? `WHERE ${conditions.join(' AND ')} AND b.status NOT IN ('cancelled', 'refunded')`
        : "WHERE b.status NOT IN ('cancelled', 'refunded')";
    const cancelWhere =
      conditions.length > 0
        ? `WHERE ${conditions.join(' AND ')} AND b.status IN ('cancelled', 'refunded')`
        : "WHERE b.status IN ('cancelled', 'refunded')";

    const rows = db
      .prepare(
        `SELECT b.id, b.bill_number, b.store_id, b.subtotal, b.discount_amount, b.total_amount,
                b.gst_rate_percent, b.gst_inclusive, b.taxable_amount, b.cgst_amount, b.sgst_amount, b.gst_amount,
                b.gstin as bill_gstin, b.customer_gstin,
                b.paid_amount, b.payment_mode, b.status, b.created_at,
                c.name as customer_name, c.customer_code, c.phone as customer_phone,
                s.code as store_code, s.name as store_name
         FROM bills b
         JOIN customers c ON b.customer_id = c.id
         JOIN stores s ON b.store_id = s.id
         ${activeWhere}
         ORDER BY b.created_at DESC, b.id DESC`
      )
      .all(...params);

    const creditRow = db
      .prepare(`SELECT COUNT(*) as cnt, COALESCE(SUM(b.total_amount), 0) as total FROM bills b ${cancelWhere}`)
      .get(...params);

    const computeTaxBreakup = (amount, rate = gstRatePercent, inclusive = gstInclusive) => {
      const baseAmt = Number(amount || 0);
      if (rate === 0) {
        return { rate: 0, taxableValue: Number(baseAmt.toFixed(2)), taxAmount: 0, cgst: 0, sgst: 0, invoiceValue: Number(baseAmt.toFixed(2)) };
      }
      if (inclusive) {
        const taxableValue = Number((baseAmt / (1 + rate / 100)).toFixed(2));
        const taxAmount = Number((baseAmt - taxableValue).toFixed(2));
        const cgst = Number((taxAmount / 2).toFixed(2));
        const sgst = Number((taxAmount - cgst).toFixed(2));
        return { rate, taxableValue, taxAmount, cgst, sgst, invoiceValue: Number(baseAmt.toFixed(2)) };
      }
      const taxableValue = Number(baseAmt.toFixed(2));
      const taxAmount = Number(((taxableValue * rate) / 100).toFixed(2));
      const cgst = Number((taxAmount / 2).toFixed(2));
      const sgst = Number((taxAmount - cgst).toFixed(2));
      return { rate, taxableValue, taxAmount, cgst, sgst, invoiceValue: Number((taxableValue + taxAmount).toFixed(2)) };
    };

    const resolveRowTax = (r) => {
      if (!hasExplicitRate && r.gst_rate_percent !== null && r.gst_rate_percent !== undefined) {
        const rate = Number(r.gst_rate_percent);
        const taxableValue = Number(Number(r.taxable_amount || 0).toFixed(2));
        const cgst = Number(Number(r.cgst_amount || 0).toFixed(2));
        const sgst = Number(Number(r.sgst_amount || 0).toFixed(2));
        const taxAmount = Number(Number(r.gst_amount || 0).toFixed(2));
        const invoiceValue = Number(Number(r.total_amount || 0).toFixed(2));
        return { rate, taxableValue, taxAmount, cgst, sgst, invoiceValue };
      }
      return computeTaxBreakup(r.total_amount, gstRatePercent, gstInclusive);
    };

    const storeMap = new Map();
    const monthMap = new Map();
    let taxableValueTotal = 0;
    let cgstTotal = 0;
    let sgstTotal = 0;
    let totalGst = 0;
    let invoiceValueTotal = 0;

    const invoices = rows.map((r) => {
      const br = resolveRowTax(r);
      taxableValueTotal += br.taxableValue;
      cgstTotal += br.cgst;
      sgstTotal += br.sgst;
      totalGst += br.taxAmount;
      invoiceValueTotal += br.invoiceValue;

      const sKey = r.store_id;
      if (!storeMap.has(sKey)) {
        storeMap.set(sKey, {
          store_id: r.store_id,
          store_code: r.store_code,
          store_name: r.store_name,
          invoices: 0,
          taxableValue: 0,
          cgst: 0,
          sgst: 0,
          totalGst: 0,
          invoiceValue: 0
        });
      }
      const sm = storeMap.get(sKey);
      sm.invoices += 1;
      sm.taxableValue = Number((sm.taxableValue + br.taxableValue).toFixed(2));
      sm.cgst = Number((sm.cgst + br.cgst).toFixed(2));
      sm.sgst = Number((sm.sgst + br.sgst).toFixed(2));
      sm.totalGst = Number((sm.totalGst + br.taxAmount).toFixed(2));
      sm.invoiceValue = Number((sm.invoiceValue + br.invoiceValue).toFixed(2));

      const ym = String(r.created_at || '').slice(0, 7) || 'Unknown';
      if (!monthMap.has(ym)) {
        monthMap.set(ym, { month: ym, invoices: 0, taxableValue: 0, cgst: 0, sgst: 0, totalGst: 0, invoiceValue: 0 });
      }
      const mm = monthMap.get(ym);
      mm.invoices += 1;
      mm.taxableValue = Number((mm.taxableValue + br.taxableValue).toFixed(2));
      mm.cgst = Number((mm.cgst + br.cgst).toFixed(2));
      mm.sgst = Number((mm.sgst + br.sgst).toFixed(2));
      mm.totalGst = Number((mm.totalGst + br.taxAmount).toFixed(2));
      mm.invoiceValue = Number((mm.invoiceValue + br.invoiceValue).toFixed(2));

      return {
        ...r,
        invoice_date: String(r.created_at || '').slice(0, 10),
        gst_rate_percent: br.rate,
        taxable_value: br.taxableValue,
        cgst_amount: br.cgst,
        sgst_amount: br.sgst,
        gst_amount: br.taxAmount,
        invoice_total: br.invoiceValue
      };
    });

    if (format === 'csv') {
      const header = [
        'GSTIN',
        'Invoice Date',
        'Bill Number',
        'Store Code',
        'Store Name',
        'Customer Name',
        'Customer Code',
        'Tax Rate (%)',
        'Taxable Value (INR)',
        'CGST (INR)',
        'SGST (INR)',
        'Total GST (INR)',
        'Invoice Total (INR)',
        'Payment Mode',
        'Status'
      ].join(',');
      const csvRows = invoices.map((inv) =>
        [
          settings.gstin || '',
          inv.invoice_date,
          inv.bill_number,
          inv.store_code,
          inv.store_name,
          inv.customer_name,
          inv.customer_code,
          inv.gst_rate_percent,
          inv.taxable_value.toFixed(2),
          inv.cgst_amount.toFixed(2),
          inv.sgst_amount.toFixed(2),
          inv.gst_amount.toFixed(2),
          inv.invoice_total.toFixed(2),
          inv.payment_mode,
          inv.status
        ]
          .map(csvCell)
          .join(',')
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="superdrycleaners-gst-${filterType === 'month' ? monthVal : toLocalIsoDate()}.csv"`
      );
      return res.send([header, ...csvRows].join('\n'));
    }

    res.json({
      config: {
        businessName: settings.business_name || 'Super Dry Cleaning Studio',
        gstin: settings.gstin || '',
        businessAddress: settings.business_address || '',
        gstRatePercent,
        gstInclusive
      },
      filter: { filterType, date: dateVal, month: monthVal, year: yearVal, from: fromVal, to: toVal },
      summary: {
        invoiceCount: invoices.length,
        taxableValue: Number(taxableValueTotal.toFixed(2)),
        cgstTotal: Number(cgstTotal.toFixed(2)),
        sgstTotal: Number(sgstTotal.toFixed(2)),
        totalGst: Number(totalGst.toFixed(2)),
        invoiceValue: Number(invoiceValueTotal.toFixed(2)),
        creditNotesCount: creditRow.cnt || 0,
        creditNotesValue: Number(Number(creditRow.total || 0).toFixed(2))
      },
      storeBreakdown: Array.from(storeMap.values()),
      monthlySummary: Array.from(monthMap.values()).sort((a, b) => b.month.localeCompare(a.month)),
      invoices
    });
  });

  // Live Central Workshop Overview (pending, delayed, reprocess, & per-store load summary)
  router.get('/workshop-overview', (req, res) => {
    const today = toLocalIsoDate(new Date());
    const storeId = req.query.storeId && req.query.storeId !== 'all' ? Number(req.query.storeId) : null;
    const stageFilter = req.query.stage ? String(req.query.stage).trim() : '';

    const conds = ["b.status NOT IN ('cancelled', 'refunded', 'tags_pending')"];
    const params = [];
    if (storeId) {
      conds.push('bi.store_id = ?');
      params.push(storeId);
    }
    const whereClause = `WHERE ${conds.join(' AND ')}`;

    const stageRows = db
      .prepare(
        `SELECT bi.workflow_stage, COUNT(*) as count
         FROM bill_items bi
         JOIN bills b ON bi.bill_id = b.id
         ${whereClause}
         GROUP BY bi.workflow_stage`
      )
      .all(...params);
    const stageCounts = {};
    for (const r of stageRows) stageCounts[r.workflow_stage] = r.count;

    const workshopStages = ['sent_to_workshop', 'workshop_arrived', 'washing', 'finishing', 'quality_check', 'reprocess', 'dispatched_to_store'];
    const totalActiveWorkshop = workshopStages.reduce((sum, st) => sum + (stageCounts[st] || 0), 0);
    const waitingAtStore = stageCounts.billed || 0;
    const readyAtStore = stageCounts.received_at_store || 0;
    const activeReprocess = stageCounts.reprocess || 0;

    const totalEverReprocessed = db
      .prepare(
        `SELECT COUNT(*) as cnt FROM bill_items bi JOIN bills b ON bi.bill_id = b.id
         ${whereClause} AND (bi.workflow_stage = 'reprocess' OR bi.reprocess_count > 0)`
      )
      .get(...params).cnt;

    const completedToday = db
      .prepare(
        `SELECT COUNT(*) as cnt FROM bill_items bi JOIN bills b ON bi.bill_id = b.id
         ${whereClause} AND bi.workflow_stage IN ('dispatched_to_store', 'received_at_store', 'delivered') AND date(bi.updated_at) = ?`
      )
      .get(...params, today).cnt;

    const dueTodayCount = db
      .prepare(
        `SELECT COUNT(*) as cnt FROM bill_items bi JOIN bills b ON bi.bill_id = b.id
         ${whereClause} AND bi.workflow_stage != 'delivered' AND b.delivery_date = ?`
      )
      .get(...params, today).cnt;

    const delayedCount = db
      .prepare(
        `SELECT COUNT(*) as cnt FROM bill_items bi JOIN bills b ON bi.bill_id = b.id
         ${whereClause} AND bi.workflow_stage != 'delivered' AND b.delivery_date < ?`
      )
      .get(...params, today).cnt;

    const delayedItems = db
      .prepare(
        `SELECT bi.id, bi.garment_id, bi.garment_name, bi.color, bi.workflow_stage, bi.reprocess_count, bi.last_qc_note, bi.updated_at,
                b.id as bill_id, b.bill_number, b.delivery_date,
                s.code as store_code, s.name as store_name,
                c.name as customer_name, c.phone as customer_phone,
                srv.name as service_name,
                CAST(julianday(?) - julianday(b.delivery_date) AS INTEGER) as days_overdue
         FROM bill_items bi
         JOIN bills b ON bi.bill_id = b.id
         JOIN stores s ON bi.store_id = s.id
         JOIN customers c ON b.customer_id = c.id
         JOIN services srv ON bi.service_id = srv.id
         ${whereClause}
           AND bi.workflow_stage != 'delivered'
           AND b.delivery_date < ?
         ORDER BY b.delivery_date ASC, bi.id ASC
         LIMIT 50`
      )
      .all(today, ...params, today);

    const reprocessItems = db
      .prepare(
        `SELECT bi.id, bi.garment_id, bi.garment_name, bi.color, bi.workflow_stage, bi.reprocess_count, bi.last_qc_note, bi.updated_at,
                b.id as bill_id, b.bill_number, b.delivery_date,
                s.code as store_code, s.name as store_name,
                c.name as customer_name,
                srv.name as service_name
         FROM bill_items bi
         JOIN bills b ON bi.bill_id = b.id
         JOIN stores s ON bi.store_id = s.id
         JOIN customers c ON b.customer_id = c.id
         JOIN services srv ON bi.service_id = srv.id
         ${whereClause}
           AND (bi.workflow_stage = 'reprocess' OR bi.reprocess_count > 0)
         ORDER BY CASE WHEN bi.workflow_stage = 'reprocess' THEN 0 ELSE 1 END, bi.updated_at DESC
         LIMIT 50`
      )
      .all(...params);

    const storeWorkload = db
      .prepare(
        `SELECT s.id as store_id, s.code as store_code, s.name as store_name,
                SUM(CASE WHEN b.id IS NOT NULL AND bi.workflow_stage = 'billed' THEN 1 ELSE 0 END) as waiting_at_store,
                SUM(CASE WHEN b.id IS NOT NULL AND bi.workflow_stage IN ('sent_to_workshop', 'workshop_arrived', 'washing', 'finishing', 'quality_check') THEN 1 ELSE 0 END) as processing,
                SUM(CASE WHEN b.id IS NOT NULL AND bi.workflow_stage = 'reprocess' THEN 1 ELSE 0 END) as reprocess,
                SUM(CASE WHEN b.id IS NOT NULL AND bi.workflow_stage IN ('dispatched_to_store', 'received_at_store') THEN 1 ELSE 0 END) as ready_or_transit,
                SUM(CASE WHEN b.id IS NOT NULL AND bi.workflow_stage != 'delivered' AND b.delivery_date < ? THEN 1 ELSE 0 END) as delayed
         FROM stores s
         LEFT JOIN bill_items bi ON bi.store_id = s.id
         LEFT JOIN bills b ON bi.bill_id = b.id AND b.status NOT IN ('cancelled', 'refunded', 'tags_pending')
         WHERE ${storeId ? 's.id = ?' : 's.is_active = 1'}
         GROUP BY s.id
         ORDER BY s.id ASC`
      )
      .all(...(storeId ? [today, storeId] : [today]));

    const pipelineConds = [...conds, "bi.workflow_stage IN ('billed', 'sent_to_workshop', 'workshop_arrived', 'washing', 'finishing', 'quality_check', 'reprocess', 'dispatched_to_store')"];
    const pipelineParams = [...params];
    if (stageFilter) {
      pipelineConds.push('bi.workflow_stage = ?');
      pipelineParams.push(stageFilter);
    }
    const pipelineItems = db
      .prepare(
        `SELECT bi.id, bi.bill_id, bi.garment_id, bi.garment_name, bi.color, bi.workflow_stage, bi.reprocess_count, bi.last_qc_note, bi.updated_at,
                b.bill_number, b.delivery_date, s.code as store_code, c.name as customer_name, srv.name as service_name
         FROM bill_items bi
         JOIN bills b ON bi.bill_id = b.id
         JOIN stores s ON bi.store_id = s.id
         JOIN customers c ON b.customer_id = c.id
         JOIN services srv ON bi.service_id = srv.id
         WHERE ${pipelineConds.join(' AND ')}
         ORDER BY b.delivery_date ASC, bi.id ASC
         LIMIT 100`
      )
      .all(...pipelineParams);

    res.json({
      asOfDate: today,
      summary: {
        totalActiveWorkshop,
        waitingAtStore,
        readyAtStore,
        activeReprocess,
        totalEverReprocessed,
        delayedCount,
        dueTodayCount,
        completedToday
      },
      stageCounts,
      storeWorkload,
      delayedItems,
      reprocessItems,
      pipelineItems
    });
  });

  return router;
}

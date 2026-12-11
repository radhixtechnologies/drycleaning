/**
 * Shared analytics & date-filter query helpers used by both Store Admin and Super Admin APIs.
 */

export function toLocalIsoDate(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function buildPeriodFilter(alias, { storeId = null, filterType = 'all', dateVal, monthVal, yearVal, fromVal, toVal }) {
  const conditions = [];
  const params = [];

  if (storeId) {
    conditions.push(`${alias}.store_id = ?`);
    params.push(Number(storeId));
  }

  if (filterType === 'date' && dateVal) {
    conditions.push(`date(${alias}.created_at) = ?`);
    params.push(String(dateVal));
  } else if (filterType === 'month' && monthVal) {
    conditions.push(`strftime('%Y-%m', ${alias}.created_at) = ?`);
    params.push(String(monthVal));
  } else if (filterType === 'year' && yearVal) {
    conditions.push(`strftime('%Y', ${alias}.created_at) = ?`);
    params.push(String(yearVal));
  } else if (filterType === 'custom' && fromVal && toVal) {
    conditions.push(`date(${alias}.created_at) BETWEEN ? AND ?`);
    params.push(String(fromVal), String(toVal));
  }

  return { conditions, params };
}

function resolveAnchorIsoDate({ filterType, dateVal, monthVal, yearVal, toVal, today }) {
  const validIso = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
  if (filterType === 'date' && validIso(dateVal)) return dateVal;
  if (filterType === 'month' && /^\d{4}-\d{2}$/.test(String(monthVal || ''))) {
    if (monthVal === today.slice(0, 7)) return today;
    const [y, m] = monthVal.split('-').map(Number);
    return toLocalIsoDate(new Date(y, m, 0));
  }
  if (filterType === 'year' && /^\d{4}$/.test(String(yearVal || ''))) {
    return yearVal === today.slice(0, 4) ? today : `${yearVal}-12-31`;
  }
  if (filterType === 'custom' && validIso(toVal)) return toVal;
  return today;
}

/**
 * Computes comprehensive store or multi-store KPI totals, stage counts, payment collection,
 * 7-day trend, and paginated bill history without arbitrary client-side truncation.
 */
export function computeStoreAnalytics(
  db,
  {
    storeId = null,
    filterType = 'month',
    dateVal,
    monthVal,
    yearVal,
    fromVal,
    toVal,
    page = 1,
    limit = 20
  }
) {
  const today = toLocalIsoDate(new Date());
  const cleanDate = String(dateVal || today);
  const cleanMonth = String(monthVal || today.slice(0, 7));
  const cleanYear = String(yearVal || today.slice(0, 4));
  const cleanFrom = String(fromVal || `${today.slice(0, 7)}-01`);
  const cleanTo = String(toVal || today);

  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 20));
  const offset = (safePage - 1) * safeLimit;

  const store = storeId ? db.prepare('SELECT * FROM stores WHERE id = ?').get(Number(storeId)) : null;

  const { conditions, params } = buildPeriodFilter('b', {
    storeId,
    filterType,
    dateVal: cleanDate,
    monthVal: cleanMonth,
    yearVal: cleanYear,
    fromVal: cleanFrom,
    toVal: cleanTo
  });

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const activeBillWhere =
    conditions.length > 0
      ? `WHERE ${conditions.join(' AND ')} AND b.status NOT IN ('cancelled', 'refunded')`
      : "WHERE b.status NOT IN ('cancelled', 'refunded')";

  const billTotals = db
    .prepare(
      `SELECT COUNT(*) as total_bills,
              COALESCE(SUM(b.subtotal), 0) as gross_revenue,
              COALESCE(SUM(b.discount_amount), 0) as discount_total,
              COALESCE(SUM(b.total_amount), 0) as net_revenue,
              COALESCE(SUM(b.paid_amount), 0) as paid_amount
       FROM bills b
       ${activeBillWhere}`
    )
    .get(...params);

  const cancelledCount = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM bills b
       ${whereClause ? `${whereClause} AND` : 'WHERE'} b.status IN ('cancelled', 'refunded')`
    )
    .get(...params).cnt;

  const pendingDeliveriesCount = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM bills b
       ${whereClause ? `${whereClause} AND` : 'WHERE'} b.status IN ('tags_pending', 'active', 'in_workshop', 'ready')`
    )
    .get(...params).cnt;

  const readyCount = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM bills b
       ${whereClause ? `${whereClause} AND` : 'WHERE'} b.status = 'ready'`
    )
    .get(...params).cnt;

  const todayStats = storeId
    ? db
        .prepare(
          `SELECT COUNT(*) as today_orders, COALESCE(SUM(total_amount), 0) as today_revenue
           FROM bills
           WHERE store_id = ? AND date(created_at) = ? AND status NOT IN ('cancelled', 'refunded')`
        )
        .get(Number(storeId), today)
    : db
        .prepare(
          `SELECT COUNT(*) as today_orders, COALESCE(SUM(total_amount), 0) as today_revenue
           FROM bills
           WHERE date(created_at) = ? AND status NOT IN ('cancelled', 'refunded')`
        )
        .get(today);

  const stageRows = db
    .prepare(
      `SELECT bi.workflow_stage, COUNT(*) as cnt
       FROM bill_items bi
       JOIN bills b ON bi.bill_id = b.id
       ${activeBillWhere}
       GROUP BY bi.workflow_stage`
    )
    .all(...params);

  const stageCounts = {};
  let totalGarments = 0;
  stageRows.forEach((r) => {
    stageCounts[r.workflow_stage] = r.cnt;
    totalGarments += r.cnt;
  });

  const deliveredCount = stageCounts.delivered || 0;
  const readyAtStoreCount = stageCounts.received_at_store || 0;
  const completedGarments = deliveredCount + readyAtStoreCount;
  const inProgressGarments = Math.max(0, totalGarments - completedGarments);

  const txFilter = buildPeriodFilter('pt', {
    storeId,
    filterType,
    dateVal: cleanDate,
    monthVal: cleanMonth,
    yearVal: cleanYear,
    fromVal: cleanFrom,
    toVal: cleanTo
  });
  const txWhere = txFilter.conditions.length > 0 ? `WHERE ${txFilter.conditions.join(' AND ')}` : '';

  const collRows = db
    .prepare(
      `SELECT pt.mode,
              COALESCE(SUM(CASE WHEN pt.kind = 'refund' THEN -pt.amount ELSE pt.amount END), 0) as net,
              COALESCE(SUM(CASE WHEN pt.kind = 'refund' THEN pt.amount ELSE 0 END), 0) as refund_sum
       FROM payment_transactions pt
       ${txWhere}
       GROUP BY pt.mode`
    )
    .all(...txFilter.params);

  const collection = { cash: 0, upi: 0, card: 0 };
  let refundTotal = 0;
  collRows.forEach((r) => {
    collection[r.mode] = Number(r.net || 0);
    refundTotal += Number(r.refund_sum || 0);
  });

  const totalMatchingBills = db
    .prepare(`SELECT COUNT(*) as cnt FROM bills b ${whereClause}`)
    .get(...params).cnt;

  const recentBills = db
    .prepare(
      `SELECT b.id, b.bill_number, b.subtotal, b.discount_percent, b.discount_amount, b.total_amount,
              b.paid_amount, b.payment_mode, b.status, b.delivery_date, b.delivery_rider, b.remarks, b.created_at,
              c.name as customer_name, c.customer_code, c.phone as customer_phone, s.code as store_code, s.name as store_name,
              (SELECT COUNT(*) FROM bill_items bi WHERE bi.bill_id = b.id) as item_count,
              (SELECT COUNT(*) FROM bill_items bi WHERE bi.bill_id = b.id AND bi.workflow_stage IN ('received_at_store', 'delivered')) as done_count
       FROM bills b
       JOIN customers c ON b.customer_id = c.id
       JOIN stores s ON b.store_id = s.id
       ${whereClause}
       ORDER BY b.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, safeLimit, offset);

  const anchorIso = resolveAnchorIsoDate({
    filterType,
    dateVal: cleanDate,
    monthVal: cleanMonth,
    yearVal: cleanYear,
    toVal: cleanTo,
    today
  });
  const anchorMs = new Date(`${anchorIso}T12:00:00`).getTime();
  const safeAnchorMs = Number.isFinite(anchorMs) ? anchorMs : Date.now();
  const last7DaysDates = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(safeAnchorMs - i * 86400000);
    last7DaysDates.push({
      date: toLocalIsoDate(d),
      label: d.toLocaleDateString('en-IN', { weekday: 'short' })
    });
  }
  const dayRangeParams = storeId
    ? [last7DaysDates[0].date, last7DaysDates[last7DaysDates.length - 1].date, Number(storeId)]
    : [last7DaysDates[0].date, last7DaysDates[last7DaysDates.length - 1].date];
  const dayStoreRows = db
    .prepare(
      `SELECT date(created_at) as day, store_id,
              COUNT(*) as orders,
              COALESCE(SUM(total_amount), 0) as revenue
       FROM bills
       WHERE date(created_at) >= ? AND date(created_at) <= ?
         AND status NOT IN ('cancelled', 'refunded')
         ${storeId ? 'AND store_id = ?' : ''}
       GROUP BY date(created_at), store_id`
    )
    .all(...dayRangeParams);

  const dayStoreLookup = new Map();
  for (const r of dayStoreRows) {
    dayStoreLookup.set(`${r.day}|${r.store_id}`, {
      orders: Number(r.orders || 0),
      revenue: Number(r.revenue || 0)
    });
  }

  const activeBranchList = db.prepare('SELECT id, code, name FROM stores WHERE is_active = 1 ORDER BY id ASC').all();
  const last7DaysRevenue = last7DaysDates.map(({ date, label }) => {
    const matching = dayStoreRows.filter((r) => r.day === date);
    const totalDayOrders = matching.reduce((sum, r) => sum + Number(r.orders || 0), 0);
    const totalDayRev = matching.reduce((sum, r) => sum + Number(r.revenue || 0), 0);
    const byStore = storeId
      ? []
      : activeBranchList.map((st) => {
          const hit = dayStoreLookup.get(`${date}|${st.id}`);
          return {
            store_id: st.id,
            code: st.code,
            name: st.name,
            orders: hit ? hit.orders : 0,
            revenue: hit ? hit.revenue : 0
          };
        });
    return {
      date,
      label,
      orders: totalDayOrders,
      revenue: Number(totalDayRev.toFixed(2)),
      byStore
    };
  });

  const netRevenue = Number(billTotals.net_revenue || 0);
  const paidAmount = Number(billTotals.paid_amount || 0);

  let storeBreakdown = [];
  if (!storeId) {
    const storeRows = db
      .prepare('SELECT id, code, name, is_active FROM stores ORDER BY is_active DESC, id ASC')
      .all();
    const joinConds = ['b.store_id = s.id', ...conditions];
    const perStoreBills = db
      .prepare(
        `SELECT s.id as store_id,
                SUM(CASE WHEN b.status NOT IN ('cancelled', 'refunded') THEN 1 ELSE 0 END) as total_orders,
                COALESCE(SUM(CASE WHEN b.status NOT IN ('cancelled', 'refunded') THEN b.total_amount ELSE 0 END), 0) as total_revenue,
                SUM(CASE WHEN date(b.created_at) = ? AND b.status NOT IN ('cancelled', 'refunded') THEN 1 ELSE 0 END) as today_orders,
                COALESCE(SUM(CASE WHEN date(b.created_at) = ? AND b.status NOT IN ('cancelled', 'refunded') THEN b.total_amount ELSE 0 END), 0) as today_revenue,
                SUM(CASE WHEN b.status IN ('tags_pending', 'active', 'in_workshop', 'ready') THEN 1 ELSE 0 END) as pending_deliveries,
                SUM(CASE WHEN b.status IN ('tags_pending', 'active', 'in_workshop', 'ready') AND b.delivery_date < ? THEN 1 ELSE 0 END) as delayed_deliveries
         FROM stores s
         LEFT JOIN bills b ON ${joinConds.join(' AND ')}
         GROUP BY s.id`
      )
      .all(today, today, today, ...params);
    const billMap = new Map(perStoreBills.map((r) => [Number(r.store_id), r]));

    const ptJoinConds = ['pt.store_id = s.id', ...txFilter.conditions];
    const perStoreCollRows = db
      .prepare(
        `SELECT pt.store_id, pt.mode,
                COALESCE(SUM(CASE WHEN pt.kind = 'refund' THEN -pt.amount ELSE pt.amount END), 0) as net
         FROM stores s
         LEFT JOIN payment_transactions pt ON ${ptJoinConds.join(' AND ')}
         WHERE pt.store_id IS NOT NULL
         GROUP BY pt.store_id, pt.mode`
      )
      .all(...txFilter.params);
    const collByStore = new Map();
    for (const r of perStoreCollRows) {
      const sid = Number(r.store_id);
      if (!collByStore.has(sid)) collByStore.set(sid, { cash: 0, upi: 0, card: 0 });
      collByStore.get(sid)[r.mode] = Number(r.net || 0);
    }

    const logFilter = buildPeriodFilter('al', {
      filterType: filterType === 'all' ? 'date' : filterType,
      dateVal: filterType === 'all' ? today : cleanDate,
      monthVal: cleanMonth,
      yearVal: cleanYear,
      fromVal: cleanFrom,
      toVal: cleanTo
    });
    const logJoinConds = ['al.store_id = s.id', ...logFilter.conditions];
    const perStoreLogs = db
      .prepare(
        `SELECT s.id as store_id,
                SUM(CASE WHEN al.action_type = 'SENT_TO_WORKSHOP' THEN 1 ELSE 0 END) as sent_count,
                SUM(CASE WHEN al.action_type = 'WORKSHOP_STAGE_UPDATED' AND al.new_value = 'dispatched_to_store' THEN 1 ELSE 0 END) as disp_count,
                SUM(CASE WHEN al.action_type = 'RECEIVED_AT_STORE' THEN 1 ELSE 0 END) as recv_count
         FROM stores s
         LEFT JOIN audit_logs al ON ${logJoinConds.join(' AND ')}
         GROUP BY s.id`
      )
      .all(...logFilter.params);
    const logMap = new Map(perStoreLogs.map((r) => [Number(r.store_id), r]));

    storeBreakdown = storeRows.map((s) => {
      const bm = billMap.get(Number(s.id)) || {};
      const lm = logMap.get(Number(s.id)) || {};
      const col = collByStore.get(Number(s.id)) || { cash: 0, upi: 0, card: 0 };
      const collectedAmount = Number((col.cash + col.upi + col.card).toFixed(2));
      return {
        id: s.id,
        code: s.code,
        name: s.name,
        is_active: s.is_active,
        total_orders: Number(bm.total_orders || 0),
        total_revenue: Number(bm.total_revenue || 0),
        today_orders: Number(bm.today_orders || 0),
        today_revenue: Number(bm.today_revenue || 0),
        pending_deliveries: Number(bm.pending_deliveries || 0),
        delayed_deliveries: Number(bm.delayed_deliveries || 0),
        sent_to_workshop_today: Number(lm.sent_count || 0),
        dispatched_back_today: Number(lm.disp_count || 0),
        received_at_store_today: Number(lm.recv_count || 0),
        collection: col,
        collected_amount: collectedAmount
      };
    });
  }

  const staffBillConds = ["b.created_by_user_id = u.id", "b.status NOT IN ('cancelled', 'refunded')", ...conditions];
  const staffWhere = storeId
    ? "WHERE u.role IN ('store_admin', 'super_admin') AND u.store_id = ?"
    : "WHERE u.role IN ('store_admin', 'super_admin')";
  const staffParams = storeId ? [...params, Number(storeId)] : params;
  const staffPerformance = db
    .prepare(
      `SELECT u.id, u.full_name, u.role, s.code as store_code, s.name as store_name,
              COUNT(b.id) as bills_created,
              COALESCE(SUM(b.total_amount), 0) as revenue_generated
       FROM users u
       LEFT JOIN stores s ON u.store_id = s.id
       LEFT JOIN bills b ON ${staffBillConds.join(' AND ')}
       ${staffWhere}
       GROUP BY u.id
       ORDER BY revenue_generated DESC, bills_created DESC, u.id ASC`
    )
    .all(...staffParams);

  return {
    store,
    filter: {
      filterType,
      date: cleanDate,
      month: cleanMonth,
      year: cleanYear,
      from: cleanFrom,
      to: cleanTo,
      anchorDate: anchorIso
    },
    summary: {
      totalBills: billTotals.total_bills || 0,
      cancelledBills: cancelledCount || 0,
      pendingDeliveries: pendingDeliveriesCount || 0,
      readyBills: readyCount || 0,
      todayOrders: todayStats?.today_orders || 0,
      todayRevenue: Number(todayStats?.today_revenue || 0),
      grossRevenue: Number(billTotals.gross_revenue || 0),
      discountTotal: Number(billTotals.discount_total || 0),
      netRevenue,
      paidAmount,
      refundTotal,
      balanceDue: Math.max(0, netRevenue - paidAmount),
      totalGarments,
      completedGarments,
      deliveredCount,
      readyAtStoreCount,
      inProgressGarments
    },
    stageCounts,
    collection,
    storeBreakdown,
    staffPerformance,
    last7DaysRevenue,
    recentBills,
    pagination: {
      total: totalMatchingBills,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(1, Math.ceil(totalMatchingBills / safeLimit))
    }
  };
}

/**
 * Computes consistent GST breakup (Taxable, CGST, SGST, GST Total, Net Total)
 * for both Inclusive MRP pricing and Exclusive (GST added on top) billing modes.
 */
export function calculateBillTaxAndTotals({
  subtotal = 0,
  discountPercent = 0,
  gstRatePercent = 18,
  gstInclusive = true
}) {
  const safeSubtotal = Math.max(0, Number(subtotal) || 0);
  const discPct = Math.max(0, Number(discountPercent) || 0);
  const discountAmount = Math.round((safeSubtotal * discPct) / 100);
  const afterDiscount = Math.max(0, safeSubtotal - discountAmount);

  const parsedRate = Number(gstRatePercent);
  const safeRate = Number.isFinite(parsedRate) && parsedRate >= 0 && parsedRate <= 28 ? parsedRate : 18;
  const inclusive = gstInclusive === true || gstInclusive === 'true' || gstInclusive === 1 || gstInclusive === '1';

  if (safeRate === 0) {
    const net = Number(afterDiscount.toFixed(2));
    return {
      subtotal: Number(safeSubtotal.toFixed(2)),
      discountAmount,
      taxableAmount: net,
      gstRatePercent: 0,
      gstInclusive: inclusive ? 1 : 0,
      cgstAmount: 0,
      sgstAmount: 0,
      gstAmount: 0,
      totalAmount: net
    };
  }

  if (inclusive) {
    const totalAmount = Number(afterDiscount.toFixed(2));
    const taxableAmount = Number((totalAmount / (1 + safeRate / 100)).toFixed(2));
    const gstAmount = Number((totalAmount - taxableAmount).toFixed(2));
    const cgstAmount = Number((gstAmount / 2).toFixed(2));
    const sgstAmount = Number((gstAmount - cgstAmount).toFixed(2));
    return {
      subtotal: Number(safeSubtotal.toFixed(2)),
      discountAmount,
      taxableAmount,
      gstRatePercent: safeRate,
      gstInclusive: 1,
      cgstAmount,
      sgstAmount,
      gstAmount,
      totalAmount
    };
  }

  const taxableAmount = Number(afterDiscount.toFixed(2));
  const gstAmount = Number(((taxableAmount * safeRate) / 100).toFixed(2));
  const cgstAmount = Number((gstAmount / 2).toFixed(2));
  const sgstAmount = Number((gstAmount - cgstAmount).toFixed(2));
  const totalAmount = Number((taxableAmount + gstAmount).toFixed(2));

  return {
    subtotal: Number(safeSubtotal.toFixed(2)),
    discountAmount,
    taxableAmount,
    gstRatePercent: safeRate,
    gstInclusive: 0,
    cgstAmount,
    sgstAmount,
    gstAmount,
    totalAmount
  };
}

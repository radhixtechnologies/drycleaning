import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { requireAuth, requireRole, logAudit } from '../middleware/auth.js';
import {
  formatCustomerId,
  formatBillNumber,
  formatGarmentId,
  getMmdd,
  calculateDeliveryDate
} from '../utils/idGenerator.js';
import { queueWhatsAppMessage } from '../utils/whatsapp.js';
import { listFeedbacks, createFeedback } from '../utils/feedback.js';
import { computeStoreAnalytics, toLocalIsoDate, normalizePhone, buildPeriodFilter, calculateBillTaxAndTotals } from '../utils/analytics.js';

function getGstSettings(db) {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const s = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const parsedRate = Number(s.gst_rate_percent ?? 18);
  return {
    business_name: s.business_name || 'Super Dry Cleaning Studio',
    business_address: s.business_address || '',
    gstin: String(s.gstin || '').trim(),
    gst_rate_percent: Number.isFinite(parsedRate) && parsedRate >= 0 && parsedRate <= 28 ? parsedRate : 18,
    gst_inclusive: String(s.gst_inclusive ?? 'true') !== 'false',
    upi_id: String(s.upi_id || 'superdrycleaners@upi').trim(),
    upi_payee_name: String(s.upi_payee_name || s.business_name || 'Super Dry Cleaning Studio').trim()
  };
}

function isValidIsoDate(str) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(str || ''))) return false;
  const d = new Date(`${str}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === str;
}

function hydrateStoreBill(db, billId) {
  const bill = db
    .prepare(
      `SELECT b.*, c.name as customer_name, c.phone as customer_phone, c.customer_code, c.address as customer_address,
              s.name as store_name, s.code as store_code, u.full_name as created_by_name
       FROM bills b
       JOIN customers c ON b.customer_id = c.id
       JOIN stores s ON b.store_id = s.id
       JOIN users u ON b.created_by_user_id = u.id
       WHERE b.id = ?`
    )
    .get(billId);
  if (!bill) return null;
  const items = db.prepare('SELECT * FROM bill_items WHERE bill_id = ? ORDER BY id').all(bill.id);
  const payments = db
    .prepare(
      `SELECT pt.*, u.full_name as user_name
       FROM payment_transactions pt
       JOIN users u ON pt.user_id = u.id
       WHERE pt.bill_id = ?
       ORDER BY pt.id ASC`
    )
    .all(bill.id);
  const cancellation_request = db
    .prepare('SELECT * FROM cancellation_requests WHERE bill_id = ? ORDER BY id DESC LIMIT 1')
    .get(bill.id) || null;
  return { ...bill, items, payments, cancellation_request };
}

function computeShiftSummary(db, storeId, targetDate) {
  const txRows = db
    .prepare(
      `SELECT mode, kind, COALESCE(SUM(amount), 0) as total
       FROM payment_transactions
       WHERE store_id = ? AND date(created_at) = ?
       GROUP BY mode, kind`
    )
    .all(storeId, targetDate);

  let expectedCash = 0;
  let upiTotal = 0;
  let cardTotal = 0;
  let refundTotal = 0;

  for (const row of txRows) {
    const amt = Number(row.total || 0);
    if (row.kind === 'refund') {
      refundTotal += amt;
      if (row.mode === 'cash') expectedCash -= amt;
      else if (row.mode === 'upi') upiTotal -= amt;
      else if (row.mode === 'card') cardTotal -= amt;
    } else {
      if (row.mode === 'cash') expectedCash += amt;
      else if (row.mode === 'upi') upiTotal += amt;
      else if (row.mode === 'card') cardTotal += amt;
    }
  }

  const billsCount = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM bills
       WHERE store_id = ? AND date(created_at) = ? AND status NOT IN ('cancelled', 'refunded')`
    )
    .get(storeId, targetDate).cnt;

  return {
    closureDate: targetDate,
    expectedCash: Number(expectedCash.toFixed(2)),
    upiTotal: Number(upiTotal.toFixed(2)),
    cardTotal: Number(cardTotal.toFixed(2)),
    refundTotal: Number(refundTotal.toFixed(2)),
    netTotal: Number((expectedCash + upiTotal + cardTotal).toFixed(2)),
    billsCount
  };
}

function resolveStoreId(req) {
  if (req.user.role === 'store_admin') {
    return req.user.store_id;
  }
  const paramId = req.query.storeId || req.body?.storeId;
  return paramId ? Number(paramId) : req.user.store_id;
}

function findCustomerByNormalizedPhone(db, rawPhone) {
  const target = normalizePhone(rawPhone);
  if (!target) return null;
  const rows = db
    .prepare(
      `SELECT c.*, s.code as home_store_code, s.name as home_store_name
       FROM customers c
       JOIN stores s ON c.home_store_id = s.id`
    )
    .all();
  return rows.find((r) => normalizePhone(r.phone) === target) || null;
}

function savePhotoIfDataUrl(db, photoDataUrl, garmentId) {
  if (!photoDataUrl || !String(photoDataUrl).startsWith('data:image/')) return '';
  const match = String(photoDataUrl).match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/);
  if (!match) return '';
  const mimeType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  const ext = mimeType.split('/')[1] === 'jpeg' ? 'jpg' : mimeType.split('/')[1];
  const fileName = `${garmentId.replace(/[^a-zA-Z0-9_-]/g, '_')}_${Date.now()}.${ext}`;
  const cleanB64 = match[2];

  // Store inside SQLite so photos persist across Netlify serverless calls & backups
  db.prepare(
    'INSERT OR REPLACE INTO uploaded_photos (file_name, mime_type, data_base64) VALUES (?, ?, ?)'
  ).run(fileName, mimeType, cleanB64);

  // Also mirror to local uploads directory when running locally on disk
  try {
    const isServerless = Boolean(process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME);
    const uploadsDir = isServerless ? path.resolve('/tmp', 'uploads') : path.resolve(process.cwd(), 'uploads');
    fs.mkdirSync(uploadsDir, { recursive: true });
    fs.writeFileSync(path.join(uploadsDir, fileName), Buffer.from(cleanB64, 'base64'));
  } catch {
    // Non-fatal on read-only serverless filesystems; DB copy still serves /api/uploads/:fileName
  }

  return `/api/uploads/${fileName}`;
}

export function createStoreRouter(db) {
  const router = express.Router();
  router.use(requireAuth(db), requireRole('store_admin', 'super_admin'));

  // Get store context, services, catalog prices & discount limit
  router.get('/bootstrap', (req, res) => {
    const storeId = resolveStoreId(req);
    if (!storeId) return res.status(400).json({ error: 'storeId is required' });

    const store = db.prepare('SELECT * FROM stores WHERE id = ?').get(storeId);
    if (!store) return res.status(404).json({ error: 'Store not found' });
    if (!store.is_active) {
      return res.status(403).json({ error: 'This store is currently deactivated' });
    }

    const settingsRows = db.prepare('SELECT key, value FROM settings').all();
    const settings = Object.fromEntries(settingsRows.map((r) => [r.key, r.value]));

    const services = db.prepare('SELECT * FROM services WHERE is_active = 1 ORDER BY id').all();
    const catalog = db.prepare('SELECT * FROM garment_catalog WHERE is_active = 1 ORDER BY name').all();
    const storePrices = db.prepare('SELECT * FROM store_prices WHERE store_id = ?').all(storeId);
    const riders = db.prepare('SELECT * FROM riders WHERE store_id = ? AND is_active = 1 ORDER BY name ASC').all(storeId);

    const gstCfg = getGstSettings(db);

    res.json({
      store,
      services,
      catalog,
      storePrices,
      riders,
      settings: {
        max_discount_percent: Number(settings.max_discount_percent || 15),
        price_list_mode: settings.price_list_mode || 'common',
        cross_store_customers: settings.cross_store_customers !== 'false',
        business_name: gstCfg.business_name,
        business_address: gstCfg.business_address,
        gstin: gstCfg.gstin,
        gst_rate_percent: gstCfg.gst_rate_percent,
        gst_inclusive: gstCfg.gst_inclusive,
        upi_id: gstCfg.upi_id,
        upi_payee_name: gstCfg.upi_payee_name
      }
    });
  });

  // Search customers (by phone, name, or customer_code)
  router.get('/customers', (req, res) => {
    const storeId = resolveStoreId(req);
    const q = String(req.query.q || '').trim();
    const crossStore = db.prepare('SELECT value FROM settings WHERE key = ?').get('cross_store_customers')?.value !== 'false';

    let sql = `
      SELECT c.*, s.code as home_store_code, s.name as home_store_name,
        (SELECT COUNT(*) FROM bills b WHERE b.customer_id = c.id) as order_count
      FROM customers c
      JOIN stores s ON c.home_store_id = s.id
      WHERE 1=1
    `;
    const params = [];
    if (!crossStore && storeId) {
      sql += ' AND c.home_store_id = ?';
      params.push(storeId);
    }
    if (q) {
      sql += ' AND (c.phone LIKE ? OR c.name LIKE ? OR c.customer_code LIKE ? OR c.address LIKE ?)';
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }
    sql += ' ORDER BY c.id DESC LIMIT 50';

    const customers = db.prepare(sql).all(...params);
    res.json({ customers });
  });

  // Live duplicate-phone check before creating a customer
  router.get('/customers/check-phone', (req, res) => {
    const raw = String(req.query.phone || '').trim();
    const norm = normalizePhone(raw);
    if (norm.length < 10) {
      return res.json({ exists: false, customer: null, normalized: norm });
    }
    const existing = findCustomerByNormalizedPhone(db, norm);
    res.json({ exists: Boolean(existing), customer: existing || null, normalized: norm });
  });

  // Get single customer with full order history (scoped if store_admin & crossStore disabled)
  router.get('/customers/:id', (req, res) => {
    const storeId = resolveStoreId(req);
    const customer = db
      .prepare(
        `SELECT c.*, s.code as home_store_code, s.name as home_store_name
         FROM customers c JOIN stores s ON c.home_store_id = s.id WHERE c.id = ?`
      )
      .get(Number(req.params.id));

    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    const billsSql =
      req.user.role === 'store_admin'
        ? `SELECT b.*, s.name as store_name, s.code as store_code FROM bills b JOIN stores s ON b.store_id = s.id WHERE b.customer_id = ? AND b.store_id = ? ORDER BY b.id DESC`
        : `SELECT b.*, s.name as store_name, s.code as store_code FROM bills b JOIN stores s ON b.store_id = s.id WHERE b.customer_id = ? ORDER BY b.id DESC`;
    const bills =
      req.user.role === 'store_admin'
        ? db.prepare(billsSql).all(customer.id, storeId)
        : db.prepare(billsSql).all(customer.id);

    const itemStmt = db.prepare('SELECT workflow_stage FROM bill_items WHERE bill_id = ?');
    const activeBills = bills.filter((b) => !['cancelled', 'refunded'].includes(b.status));
    let pcsUnderProcess = 0;
    let pcsReady = 0;
    let pendingBills = 0;
    for (const b of activeBills) {
      const items = itemStmt.all(b.id);
      if (items.some((i) => i.workflow_stage !== 'delivered')) pendingBills++;
      pcsUnderProcess += items.filter((i) =>
        ['sent_to_workshop', 'workshop_arrived', 'washing', 'finishing', 'quality_check', 'reprocess', 'dispatched_to_store'].includes(i.workflow_stage)
      ).length;
      pcsReady += items.filter((i) => i.workflow_stage === 'received_at_store').length;
    }
    const totalSpend = activeBills.reduce((a, b) => a + Number(b.total_amount || 0), 0);
    const amountDue = activeBills.reduce((a, b) => a + Math.max(0, Number(b.total_amount || 0) - Number(b.paid_amount || 0)), 0);
    const lastVisitDays = bills[0]
      ? Math.max(0, Math.floor((Date.now() - new Date(bills[0].created_at).getTime()) / 86400000))
      : null;

    res.json({
      customer,
      bills,
      stats: {
        totalBills: bills.length,
        pendingBills,
        amountDue,
        pcsUnderProcess,
        pcsReady,
        totalSpend,
        lastVisitDays,
        ratingStars: Math.max(1, Math.min(5, Math.ceil(totalSpend / 1500)))
      }
    });
  });

  // Create customer (Address mandatory per Section 7)
  router.post('/customers', (req, res) => {
    const storeId = resolveStoreId(req);
    if (!storeId) return res.status(400).json({ error: 'storeId required' });

    const { name, phone, address } = req.body || {};
    if (!name?.trim() || !phone?.trim() || !address?.trim()) {
      return res.status(400).json({ error: 'Name, phone number, and address are all mandatory' });
    }

    const cleanPhone = normalizePhone(phone);
    if (cleanPhone.length < 10) {
      return res.status(400).json({ error: 'Please enter a valid 10-digit mobile number' });
    }

    const existing = findCustomerByNormalizedPhone(db, cleanPhone);
    if (existing) {
      return res.status(409).json({
        error: `Customer with phone ${cleanPhone} already exists (${existing.customer_code} — ${existing.name}). Duplicate customer creation is not allowed.`,
        customer: existing
      });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      const store = db.prepare('SELECT * FROM stores WHERE id = ?').get(storeId);
      if (!store || !store.is_active) {
        db.exec('ROLLBACK');
        return res.status(403).json({ error: 'Cannot register customer under a deactivated store' });
      }
      const seq = store.next_customer_seq;
      const customerCode = formatCustomerId(store.code, seq);
      db.prepare('UPDATE stores SET next_customer_seq = next_customer_seq + 1 WHERE id = ?').run(storeId);

      const info = db
        .prepare('INSERT INTO customers (customer_code, home_store_id, name, phone, address) VALUES (?, ?, ?, ?, ?)')
        .run(customerCode, storeId, name.trim(), cleanPhone, address.trim());

      logAudit(db, {
        storeId,
        userId: req.user.id,
        actionType: 'CUSTOMER_CREATED',
        entityType: 'customer',
        entityId: customerCode,
        newValue: `${name.trim()} | ${cleanPhone}`
      });

      db.exec('COMMIT');
      const created = db.prepare('SELECT * FROM customers WHERE id = ?').get(info.lastInsertRowid);
      res.status(201).json({ customer: created });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err.message });
    }
  });

  // Update customer (Address mandatory + duplicate phone check)
  router.patch('/customers/:id', (req, res) => {
    const storeId = resolveStoreId(req);
    const { name, phone, address } = req.body || {};
    if (!name?.trim() || !phone?.trim() || !address?.trim()) {
      return res.status(400).json({ error: 'Name, phone number, and address are mandatory' });
    }
    const cleanPhone = normalizePhone(phone);
    if (cleanPhone.length < 10) {
      return res.status(400).json({ error: 'Please enter a valid 10-digit mobile number' });
    }
    const existing = db.prepare('SELECT * FROM customers WHERE id = ?').get(Number(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Customer not found' });

    const phoneOwner = findCustomerByNormalizedPhone(db, cleanPhone);
    if (phoneOwner && phoneOwner.id !== existing.id) {
      return res.status(409).json({
        error: `Phone ${cleanPhone} already belongs to ${phoneOwner.customer_code} (${phoneOwner.name})`
      });
    }

    db.prepare('UPDATE customers SET name = ?, phone = ?, address = ? WHERE id = ?').run(
      name.trim(),
      cleanPhone,
      address.trim(),
      existing.id
    );
    logAudit(db, {
      storeId,
      userId: req.user.id,
      actionType: 'CUSTOMER_UPDATED',
      entityType: 'customer',
      entityId: existing.customer_code,
      oldValue: `${existing.name} | ${existing.phone} | ${existing.address}`,
      newValue: `${name.trim()} | ${cleanPhone} | ${address.trim()}`
    });

    const updated = db.prepare('SELECT * FROM customers WHERE id = ?').get(existing.id);
    res.json({ customer: updated });
  });

  // Scoped Store Dashboard Analytics with server-side date/month/year/custom filters & pagination (zero LIMIT 100 cutoff)
  router.get('/analytics', (req, res) => {
    const storeId = resolveStoreId(req);
    if (!storeId) return res.status(400).json({ error: 'storeId required' });

    const data = computeStoreAnalytics(db, {
      storeId,
      filterType: String(req.query.filterType || 'all'),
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

  // List store bills with pagination & optional period filters (strictly scoped to storeId)
  router.get('/bills', (req, res) => {
    const storeId = resolveStoreId(req);
    if (!storeId) return res.status(400).json({ error: 'storeId required' });

    const status = req.query.status ? String(req.query.status) : '';
    const q = String(req.query.q || '').trim();
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.max(1, Math.min(200, Number(req.query.limit) || 100));
    const offset = (page - 1) * limit;

    const period = buildPeriodFilter('b', {
      storeId,
      filterType: String(req.query.filterType || 'all'),
      dateVal: req.query.date,
      monthVal: req.query.month,
      yearVal: req.query.year,
      fromVal: req.query.from,
      toVal: req.query.to
    });

    const conditions = [...period.conditions];
    const params = [...period.params];
    if (status) {
      conditions.push('b.status = ?');
      params.push(status);
    }
    if (q) {
      conditions.push('(b.bill_number LIKE ? OR c.name LIKE ? OR c.phone LIKE ? OR c.customer_code LIKE ?)');
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }
    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    const total = db
      .prepare(
        `SELECT COUNT(*) as cnt
         FROM bills b
         JOIN customers c ON b.customer_id = c.id
         ${whereClause}`
      )
      .get(...params).cnt;

    const bills = db
      .prepare(
        `SELECT b.*, c.name as customer_name, c.phone as customer_phone, c.customer_code, c.address as customer_address,
                s.name as store_name, s.code as store_code, u.full_name as created_by_name
         FROM bills b
         JOIN customers c ON b.customer_id = c.id
         JOIN stores s ON b.store_id = s.id
         JOIN users u ON b.created_by_user_id = u.id
         ${whereClause}
         ORDER BY b.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset);

    const itemsStmt = db.prepare('SELECT * FROM bill_items WHERE bill_id = ? ORDER BY id');
    const reqStmt = db.prepare('SELECT * FROM cancellation_requests WHERE bill_id = ? ORDER BY id DESC LIMIT 1');

    const enriched = bills.map((b) => ({
      ...b,
      items: itemsStmt.all(b.id),
      cancellation_request: reqStmt.get(b.id) || null
    }));

    res.json({
      bills: enriched,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit))
      }
    });
  });

  // Create Bill FIRST, Tags AFTER (Blueprint Sections 1, 2, 4, 5, 9)
  router.post('/bills', (req, res) => {
    const storeId = resolveStoreId(req);
    if (!storeId) return res.status(400).json({ error: 'storeId required' });

    const storeRecord = db.prepare('SELECT * FROM stores WHERE id = ?').get(storeId);
    if (!storeRecord || !storeRecord.is_active) {
      return res.status(403).json({ error: 'Cannot create bills for a deactivated store' });
    }

    const {
      customerId,
      items,
      discountPercent = 0,
      advancePaid = 0,
      paymentMode = 'cash',
      pickupTime,
      gstRatePercent,
      gstInclusive,
      customerGstin = ''
    } = req.body || {};
    if (!customerId) return res.status(400).json({ error: 'Customer is required' });
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'At least one garment item is required' });
    }

    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(Number(customerId));
    if (!customer) return res.status(404).json({ error: 'Customer not found' });
    if (!customer.address?.trim()) {
      return res.status(400).json({ error: 'Customer address is mandatory before billing' });
    }

    const maxDiscount = Number(
      db.prepare('SELECT value FROM settings WHERE key = ?').get('max_discount_percent')?.value || 15
    );
    const rawDiscount = Number(discountPercent) || 0;
    if (rawDiscount < 0) {
      return res.status(400).json({ error: 'Discount percentage cannot be negative' });
    }
    const discPct = rawDiscount;
    if (discPct > maxDiscount) {
      return res.status(400).json({
        error: `Discount ${discPct}% exceeds Super Admin limit of ${maxDiscount}%`
      });
    }

    const rawAdvance = Number(advancePaid) || 0;
    if (rawAdvance < 0) {
      return res.status(400).json({ error: 'Advance paid cannot be negative' });
    }

    // Validate services and compute max turnaround days
    let maxTurnaround = 2;
    let subtotal = 0;
    const validatedItems = [];

    for (const raw of items) {
      const garmentName = String(raw.garment_name || '').trim();
      const color = String(raw.color || '').trim();
      const serviceId = Number(raw.service_id);
      const price = Number(raw.price);
      if (!garmentName || !color || !serviceId || !(price > 0)) {
        return res.status(400).json({ error: 'Every garment line must include garment type, color, service, and positive price' });
      }
      const service = db.prepare('SELECT * FROM services WHERE id = ?').get(serviceId);
      if (!service) return res.status(400).json({ error: `Invalid service ID ${serviceId}` });

      maxTurnaround = Math.max(maxTurnaround, Number(service.turnaround_days) || 2);
      const qty = Math.max(1, Math.min(100, parseInt(raw.quantity || 1, 10) || 1));
      for (let q = 0; q < qty; q++) {
        subtotal += price;
        validatedItems.push({
          garmentName,
          color,
          service,
          price,
          defects: String(raw.defects || '').trim(),
          brand: String(raw.brand || '').trim(),
          topUps: String(raw.top_ups || '').trim(),
          photoDataUrl: raw.photoDataUrl || ''
        });
      }
    }

    const gstCfg = getGstSettings(db);
    let effectiveGstRate = gstCfg.gst_rate_percent;
    if (gstRatePercent !== undefined && gstRatePercent !== null && gstRatePercent !== '') {
      const parsedGst = Number(gstRatePercent);
      if (!Number.isFinite(parsedGst) || parsedGst < 0 || parsedGst > 28) {
        return res.status(400).json({ error: 'GST rate must be between 0% and 28%' });
      }
      effectiveGstRate = parsedGst;
    }
    const effectiveGstInclusive =
      gstInclusive !== undefined && gstInclusive !== null
        ? gstInclusive === true || gstInclusive === 'true' || gstInclusive === 1 || gstInclusive === '1'
        : gstCfg.gst_inclusive;
    const cleanCustGstin = String(customerGstin || '').trim().toUpperCase().slice(0, 20);

    const taxCalc = calculateBillTaxAndTotals({
      subtotal,
      discountPercent: discPct,
      gstRatePercent: effectiveGstRate,
      gstInclusive: effectiveGstInclusive
    });
    const discountAmount = taxCalc.discountAmount;
    const totalAmount = taxCalc.totalAmount;
    if (rawAdvance > totalAmount) {
      return res.status(400).json({ error: `Advance paid (Rs.${rawAdvance}) cannot exceed net total (Rs.${totalAmount})` });
    }
    const advance = rawAdvance;
    const safeMode = ['cash', 'upi', 'card'].includes(paymentMode) ? paymentMode : 'cash';

    const pickupDateObj = pickupTime ? new Date(pickupTime) : new Date();
    const deliveryCalc = calculateDeliveryDate(pickupDateObj, maxTurnaround);
    const mmdd = getMmdd(pickupDateObj);

    db.exec('BEGIN IMMEDIATE');
    try {
      const store = db.prepare('SELECT * FROM stores WHERE id = ?').get(storeId);
      const billSeq = store.next_bill_seq;
      const billNumber = formatBillNumber(store.code, mmdd, billSeq);
      db.prepare('UPDATE stores SET next_bill_seq = next_bill_seq + 1 WHERE id = ?').run(storeId);

      const billRes = db
        .prepare(
          `INSERT INTO bills (
            bill_number, store_id, customer_id, created_by_user_id,
            subtotal, discount_percent, discount_amount,
            gst_rate_percent, gst_inclusive, taxable_amount, cgst_amount, sgst_amount, gst_amount, gstin, customer_gstin,
            total_amount, advance_paid, paid_amount,
            payment_mode, pickup_time, delivery_date, is_late_pickup,
            tags_printed, tags_scanned_count, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 'tags_pending')`
        )
        .run(
          billNumber,
          storeId,
          customer.id,
          req.user.id,
          subtotal,
          discPct,
          discountAmount,
          taxCalc.gstRatePercent,
          taxCalc.gstInclusive,
          taxCalc.taxableAmount,
          taxCalc.cgstAmount,
          taxCalc.sgstAmount,
          taxCalc.gstAmount,
          gstCfg.gstin,
          cleanCustGstin,
          totalAmount,
          advance,
          advance,
          safeMode,
          pickupDateObj.toISOString(),
          deliveryCalc.deliveryDate,
          deliveryCalc.isLatePickup ? 1 : 0
        );

      const billId = billRes.lastInsertRowid;

      if (advance > 0) {
        db.prepare(
          'INSERT INTO payment_transactions (bill_id, store_id, user_id, amount, mode, kind) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(billId, storeId, req.user.id, advance, safeMode, 'advance');
      }

      const itemStmt = db.prepare(`
        INSERT INTO bill_items (
          bill_id, store_id, garment_id, barcode_value, garment_name, color,
          service_id, service_name, defects, brand, top_ups, photo_url, tag_material,
          original_price, price, tag_printed, tag_scanned, workflow_stage
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 'billed')
      `);

      validatedItems.forEach((it, idx) => {
        const garmentId = formatGarmentId(store.code, mmdd, billSeq, idx + 1);
        const photoUrl = savePhotoIfDataUrl(db, it.photoDataUrl, garmentId);
        itemStmt.run(
          billId,
          storeId,
          garmentId,
          garmentId,
          it.garmentName,
          it.color,
          it.service.id,
          it.service.name,
          it.defects,
          it.brand,
          it.topUps,
          photoUrl,
          it.service.tag_material,
          it.price,
          it.price
        );
      });

      logAudit(db, {
        storeId,
        userId: req.user.id,
        actionType: 'BILL_CREATED',
        entityType: 'bill',
        entityId: billNumber,
        newValue: `Items: ${validatedItems.length}, Total: ${totalAmount}, Discount: ${discPct}%`
      });

      db.exec('COMMIT');

      const bill = db
        .prepare(
          `SELECT b.*, c.name as customer_name, c.phone as customer_phone, c.customer_code, c.address as customer_address,
                  s.name as store_name, s.code as store_code
           FROM bills b
           JOIN customers c ON b.customer_id = c.id
           JOIN stores s ON b.store_id = s.id
           WHERE b.id = ?`
        )
        .get(billId);
      const createdItems = db.prepare('SELECT * FROM bill_items WHERE bill_id = ? ORDER BY id').all(billId);

      res.status(201).json({
        bill: { ...bill, items: createdItems },
        deliveryInfo: deliveryCalc
      });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err.message });
    }
  });

  // Mark tags printed for a bill
  router.post('/bills/:id/print-tags', (req, res) => {
    const storeId = resolveStoreId(req);
    const bill = db.prepare('SELECT * FROM bills WHERE id = ? AND store_id = ?').get(Number(req.params.id), storeId);
    if (!bill) return res.status(404).json({ error: 'Bill not found in your store' });

    db.prepare('UPDATE bills SET tags_printed = 1 WHERE id = ?').run(bill.id);
    db.prepare('UPDATE bill_items SET tag_printed = 1 WHERE bill_id = ?').run(bill.id);

    logAudit(db, {
      storeId,
      userId: req.user.id,
      actionType: 'TAGS_PRINTED',
      entityType: 'bill',
      entityId: bill.bill_number,
      newValue: 'Printed all garment tags'
    });

    const items = db.prepare('SELECT * FROM bill_items WHERE bill_id = ? ORDER BY id').all(bill.id);
    const updatedBill = db.prepare('SELECT * FROM bills WHERE id = ?').get(bill.id);
    res.json({ bill: { ...updatedBill, items } });
  });

  // Gatekeeper safeguard: Scan each tag to verify before closing bill (Section 14)
  router.post('/bills/:id/scan-tag', (req, res) => {
    const storeId = resolveStoreId(req);
    const { barcode } = req.body || {};
    if (!barcode?.trim()) return res.status(400).json({ error: 'Barcode / Garment ID is required' });

    const bill = db.prepare('SELECT * FROM bills WHERE id = ? AND store_id = ?').get(Number(req.params.id), storeId);
    if (!bill) return res.status(404).json({ error: 'Bill not found in your store' });
    if (!bill.tags_printed) {
      return res.status(400).json({ error: 'Please print all tags before scanning them.' });
    }

    const item = db
      .prepare('SELECT * FROM bill_items WHERE bill_id = ? AND (garment_id = ? OR barcode_value = ?)')
      .get(bill.id, barcode.trim().toUpperCase(), barcode.trim().toUpperCase());

    if (!item) {
      return res.status(404).json({ error: `Tag ${barcode} does not belong to bill ${bill.bill_number}` });
    }

    db.prepare('UPDATE bill_items SET tag_scanned = 1 WHERE id = ?').run(item.id);

    const items = db.prepare('SELECT * FROM bill_items WHERE bill_id = ? ORDER BY id').all(bill.id);
    const scannedCount = items.filter((i) => i.tag_scanned === 1).length;
    const allScanned = scannedCount === items.length;

    let whatsappMessage = null;
    if (allScanned && bill.status === 'tags_pending') {
      db.prepare("UPDATE bills SET tags_scanned_count = ?, status = 'active' WHERE id = ?").run(scannedCount, bill.id);
      const updatedBill = db.prepare('SELECT * FROM bills WHERE id = ?').get(bill.id);
      const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(bill.customer_id);
      const store = db.prepare('SELECT * FROM stores WHERE id = ?').get(bill.store_id);
      whatsappMessage = queueWhatsAppMessage(db, {
        billId: bill.id,
        customer,
        store,
        type: 'pickup_bill',
        items,
        bill: updatedBill
      });
      logAudit(db, {
        storeId,
        userId: req.user.id,
        actionType: 'BILL_CLOSED_TAGS_VERIFIED',
        entityType: 'bill',
        entityId: bill.bill_number,
        newValue: `${scannedCount}/${items.length} tags scanned & verified`
      });
    } else {
      db.prepare('UPDATE bills SET tags_scanned_count = ? WHERE id = ?').run(scannedCount, bill.id);
    }

    const finalBill = db.prepare('SELECT * FROM bills WHERE id = ?').get(bill.id);
    res.json({
      bill: { ...finalBill, items },
      allScanned,
      whatsappMessage
    });
  });

  // INCREASE-ONLY PRICE RULE (Blueprint Section 6 & 12.1)
  router.patch('/items/:itemId/price', (req, res) => {
    const storeId = resolveStoreId(req);
    const { newPrice, reason } = req.body || {};
    const targetPrice = Number(newPrice);

    const item = db.prepare('SELECT * FROM bill_items WHERE id = ? AND store_id = ?').get(Number(req.params.itemId), storeId);
    if (!item) return res.status(404).json({ error: 'Garment item not found in your store' });

    if (Number.isNaN(targetPrice) || targetPrice <= 0) {
      return res.status(400).json({ error: 'Valid positive price is required' });
    }

    // Strict business rule: price can ONLY increase, NEVER decrease
    if (targetPrice < Number(item.price)) {
      logAudit(db, {
        storeId,
        userId: req.user.id,
        actionType: 'PRICE_DECREASE_BLOCKED',
        entityType: 'bill_item',
        entityId: item.garment_id,
        oldValue: String(item.price),
        newValue: String(targetPrice),
        reason: reason || 'Attempted price reduction blocked by rule'
      });
      return res.status(400).json({
        error: `Price rule violation: Once a tag is created, price can ONLY increase (current Rs.${item.price}, attempted Rs.${targetPrice}). Submit a cancellation/refund request to Super Admin for mistakes.`
      });
    }

    if (targetPrice === Number(item.price)) {
      return res.status(400).json({ error: 'New price must be strictly higher than current price' });
    }

    if (!reason?.trim()) {
      return res.status(400).json({ error: 'Reason is mandatory for every price increase' });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      const oldPrice = item.price;
      db.prepare("UPDATE bill_items SET price = ?, updated_at = datetime('now', 'localtime') WHERE id = ?").run(targetPrice, item.id);

      const bill = db.prepare('SELECT * FROM bills WHERE id = ?').get(item.bill_id);
      const allItems = db.prepare('SELECT price FROM bill_items WHERE bill_id = ?').all(bill.id);
      const newSubtotal = allItems.reduce((sum, r) => sum + Number(r.price), 0);
      const gstCfg = getGstSettings(db);
      const effectiveRate = bill.gst_rate_percent !== null && bill.gst_rate_percent !== undefined ? Number(bill.gst_rate_percent) : gstCfg.gst_rate_percent;
      const effectiveInclusive = bill.gst_inclusive !== null && bill.gst_inclusive !== undefined ? Boolean(bill.gst_inclusive) : gstCfg.gst_inclusive;
      const taxCalc = calculateBillTaxAndTotals({
        subtotal: newSubtotal,
        discountPercent: bill.discount_percent,
        gstRatePercent: effectiveRate,
        gstInclusive: effectiveInclusive
      });

      db.prepare(
        `UPDATE bills SET
          subtotal = ?,
          discount_amount = ?,
          gst_rate_percent = ?,
          gst_inclusive = ?,
          taxable_amount = ?,
          cgst_amount = ?,
          sgst_amount = ?,
          gst_amount = ?,
          total_amount = ?
         WHERE id = ?`
      ).run(
        newSubtotal,
        taxCalc.discountAmount,
        taxCalc.gstRatePercent,
        taxCalc.gstInclusive,
        taxCalc.taxableAmount,
        taxCalc.cgstAmount,
        taxCalc.sgstAmount,
        taxCalc.gstAmount,
        taxCalc.totalAmount,
        bill.id
      );

      logAudit(db, {
        storeId,
        userId: req.user.id,
        actionType: 'PRICE_INCREASED',
        entityType: 'bill_item',
        entityId: item.garment_id,
        oldValue: String(oldPrice),
        newValue: String(targetPrice),
        reason: reason.trim()
      });

      db.exec('COMMIT');
      const updatedItem = db.prepare('SELECT * FROM bill_items WHERE id = ?').get(item.id);
      const updatedBill = db.prepare('SELECT * FROM bills WHERE id = ?').get(bill.id);
      res.json({ item: updatedItem, bill: updatedBill });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err.message });
    }
  });

  // Request Bill Cancellation or Refund (Store Admins CANNOT cancel or refund directly)
  router.post('/bills/:id/cancellation-request', (req, res) => {
    const storeId = resolveStoreId(req);
    const { requestType = 'cancel', reason, refundAmount = 0 } = req.body || {};
    if (!reason?.trim()) return res.status(400).json({ error: 'Reason is mandatory for cancellation/refund request' });
    if (!['cancel', 'refund'].includes(requestType)) {
      return res.status(400).json({ error: 'requestType must be cancel or refund' });
    }

    const bill = db.prepare('SELECT * FROM bills WHERE id = ? AND store_id = ?').get(Number(req.params.id), storeId);
    if (!bill) return res.status(404).json({ error: 'Bill not found in your store' });
    if (['cancelled', 'refunded'].includes(bill.status)) {
      return res.status(400).json({ error: `Bill is already ${bill.status}` });
    }

    const existingPending = db
      .prepare("SELECT * FROM cancellation_requests WHERE bill_id = ? AND status = 'pending'")
      .get(bill.id);
    if (existingPending) {
      return res.status(409).json({ error: 'A pending approval request already exists for this bill' });
    }

    const info = db
      .prepare(
        `INSERT INTO cancellation_requests (bill_id, store_id, requested_by_user_id, request_type, reason, refund_amount)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(bill.id, storeId, req.user.id, requestType, reason.trim(), Math.max(0, Number(refundAmount) || 0));

    logAudit(db, {
      storeId,
      userId: req.user.id,
      actionType: 'CANCELLATION_REQUESTED',
      entityType: 'bill',
      entityId: bill.bill_number,
      newValue: requestType,
      reason: reason.trim()
    });

    const created = db.prepare('SELECT * FROM cancellation_requests WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ request: created });
  });

  // Store-side Garment Barcode Scan: Send to Workshop / Receive at Store / Evening Delivery
  router.post('/scan', (req, res) => {
    const storeId = resolveStoreId(req);
    const { barcode, action, paymentAmount = 0, paymentMode = 'cash' } = req.body || {};
    if (!barcode?.trim()) return res.status(400).json({ error: 'Barcode / Garment ID required' });

    const code = barcode.trim().toUpperCase();
    const item = db
      .prepare('SELECT * FROM bill_items WHERE (garment_id = ? OR barcode_value = ?) AND store_id = ?')
      .get(code, code, storeId);

    if (!item) {
      return res.status(404).json({ error: `Garment ${code} not found in this store` });
    }

    const bill = db.prepare('SELECT * FROM bills WHERE id = ?').get(item.bill_id);
    if (['cancelled', 'refunded'].includes(bill.status)) {
      return res.status(400).json({ error: `Bill ${bill.bill_number} is ${bill.status}` });
    }
    if (bill.status === 'tags_pending') {
      return res.status(400).json({ error: `Bill ${bill.bill_number} has unverified tags. Print and scan all tags first.` });
    }

    const store = db.prepare('SELECT * FROM stores WHERE id = ?').get(storeId);
    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(bill.customer_id);
    let whatsappMessage = null;

    if (action === 'sent_to_workshop') {
      if (!['billed'].includes(item.workflow_stage)) {
        return res.status(400).json({ error: `Garment is already in stage: ${item.workflow_stage}` });
      }
      const alreadyInWorkshop = db
        .prepare("SELECT COUNT(*) as cnt FROM bill_items WHERE bill_id = ? AND workflow_stage != 'billed'")
        .get(bill.id).cnt;

      db.prepare("UPDATE bill_items SET workflow_stage = 'sent_to_workshop', updated_at = datetime('now', 'localtime') WHERE id = ?").run(item.id);
      db.prepare("UPDATE bills SET status = 'in_workshop' WHERE id = ?").run(bill.id);

      if (alreadyInWorkshop === 0) {
        const billItems = db.prepare('SELECT * FROM bill_items WHERE bill_id = ?').all(bill.id);
        whatsappMessage = queueWhatsAppMessage(db, {
          billId: bill.id,
          customer,
          store,
          type: 'in_process',
          items: billItems,
          bill
        });
      }

      logAudit(db, {
        storeId,
        userId: req.user.id,
        actionType: 'SENT_TO_WORKSHOP',
        entityType: 'bill_item',
        entityId: item.garment_id,
        oldValue: item.workflow_stage,
        newValue: 'sent_to_workshop'
      });
    } else if (action === 'received_at_store') {
      if (!['dispatched_to_store', 'finishing', 'quality_check'].includes(item.workflow_stage)) {
        return res.status(400).json({
          error: `Cannot mark received at store from stage "${item.workflow_stage}". Workshop must dispatch it first.`
        });
      }
      db.prepare("UPDATE bill_items SET workflow_stage = 'received_at_store', updated_at = datetime('now', 'localtime') WHERE id = ?").run(item.id);

      const remaining = db
        .prepare("SELECT COUNT(*) as cnt FROM bill_items WHERE bill_id = ? AND workflow_stage NOT IN ('received_at_store', 'delivered')")
        .get(bill.id).cnt;

      if (remaining === 0) {
        db.prepare("UPDATE bills SET status = 'ready' WHERE id = ?").run(bill.id);
        const billItems = db.prepare('SELECT * FROM bill_items WHERE bill_id = ?').all(bill.id);
        whatsappMessage = queueWhatsAppMessage(db, {
          billId: bill.id,
          customer,
          store,
          type: 'ready',
          items: billItems,
          bill
        });
      }

      logAudit(db, {
        storeId,
        userId: req.user.id,
        actionType: 'RECEIVED_AT_STORE',
        entityType: 'bill_item',
        entityId: item.garment_id,
        oldValue: item.workflow_stage,
        newValue: 'received_at_store'
      });
    } else if (action === 'deliver') {
      if (item.workflow_stage !== 'received_at_store') {
        return res.status(400).json({ error: `Garment must be received_at_store before delivery (current: ${item.workflow_stage})` });
      }
      const payAmt = Math.max(0, Number(paymentAmount) || 0);
      const safeMode = ['cash', 'upi', 'card'].includes(paymentMode) ? paymentMode : 'cash';

      db.exec('BEGIN IMMEDIATE');
      try {
        if (payAmt > 0) {
          db.prepare('UPDATE bills SET paid_amount = MIN(total_amount, paid_amount + ?) WHERE id = ?').run(payAmt, bill.id);
          db.prepare(
            'INSERT INTO payment_transactions (bill_id, store_id, user_id, amount, mode, kind) VALUES (?, ?, ?, ?, ?, ?)'
          ).run(bill.id, storeId, req.user.id, payAmt, safeMode, 'settlement');
        }
        db.prepare("UPDATE bill_items SET workflow_stage = 'delivered', updated_at = datetime('now', 'localtime') WHERE id = ?").run(item.id);

        const undelivered = db
          .prepare("SELECT COUNT(*) as cnt FROM bill_items WHERE bill_id = ? AND workflow_stage != 'delivered'")
          .get(bill.id).cnt;

        if (undelivered === 0) {
          db.prepare("UPDATE bills SET status = 'delivered' WHERE id = ?").run(bill.id);
        }

        logAudit(db, {
          storeId,
          userId: req.user.id,
          actionType: 'GARMENT_DELIVERED',
          entityType: 'bill_item',
          entityId: item.garment_id,
          oldValue: item.workflow_stage,
          newValue: 'delivered',
          reason: payAmt > 0 ? `Balance payment Rs.${payAmt} (${safeMode})` : 'Delivered'
        });
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        return res.status(500).json({ error: err.message });
      }
    } else {
      return res.status(400).json({ error: 'Invalid scan action' });
    }

    const updatedItem = db.prepare('SELECT * FROM bill_items WHERE id = ?').get(item.id);
    const updatedBill = db.prepare('SELECT * FROM bills WHERE id = ?').get(bill.id);
    res.json({ item: updatedItem, bill: updatedBill, whatsappMessage });
  });

  // Assign in-house delivery rider to a bill
  router.patch('/bills/:id/rider', (req, res) => {
    const storeId = resolveStoreId(req);
    const { rider = '' } = req.body || {};
    const bill = db.prepare('SELECT * FROM bills WHERE id = ? AND store_id = ?').get(Number(req.params.id), storeId);
    if (!bill) return res.status(404).json({ error: 'Bill not found in your store' });

    const cleanRider = String(rider).trim();
    db.prepare('UPDATE bills SET delivery_rider = ? WHERE id = ?').run(cleanRider, bill.id);
    logAudit(db, {
      storeId,
      userId: req.user.id,
      actionType: 'RIDER_ASSIGNED',
      entityType: 'bill',
      entityId: bill.bill_number,
      oldValue: bill.delivery_rider || '',
      newValue: cleanRider || 'Unassigned'
    });
    res.json({ bill: db.prepare('SELECT * FROM bills WHERE id = ?').get(bill.id) });
  });

  // Collect advance / balance settlement payment at counter without requiring immediate delivery
  router.post('/bills/:id/payment', (req, res) => {
    const storeId = resolveStoreId(req);
    const { amount, paymentMode = 'cash', note = '' } = req.body || {};
    const payAmt = Number(amount);
    if (!Number.isFinite(payAmt) || payAmt <= 0) {
      return res.status(400).json({ error: 'Valid positive payment amount is required' });
    }
    const safeMode = ['cash', 'upi', 'card'].includes(paymentMode) ? paymentMode : 'cash';

    const bill = db.prepare('SELECT * FROM bills WHERE id = ? AND store_id = ?').get(Number(req.params.id), storeId);
    if (!bill) return res.status(404).json({ error: 'Bill not found in your store' });
    if (['cancelled', 'refunded'].includes(bill.status)) {
      return res.status(400).json({ error: `Cannot collect payment for a ${bill.status} bill` });
    }

    const remaining = Math.max(0, Number(bill.total_amount || 0) - Number(bill.paid_amount || 0));
    if (remaining <= 0) {
      return res.status(400).json({ error: `Bill ${bill.bill_number} is already fully paid` });
    }
    if (payAmt > remaining + 0.01) {
      return res.status(400).json({
        error: `Payment Rs.${payAmt} exceeds remaining balance due Rs.${remaining.toFixed(2)}`
      });
    }

    const cleanAmt = Math.min(remaining, Number(payAmt.toFixed(2)));
    const kind = Number(bill.paid_amount || 0) === 0 && cleanAmt < remaining ? 'advance' : 'settlement';

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('UPDATE bills SET paid_amount = ROUND(MIN(total_amount, paid_amount + ?), 2) WHERE id = ?').run(cleanAmt, bill.id);
      const txInfo = db
        .prepare('INSERT INTO payment_transactions (bill_id, store_id, user_id, amount, mode, kind) VALUES (?, ?, ?, ?, ?, ?)')
        .run(bill.id, storeId, req.user.id, cleanAmt, safeMode, kind);

      logAudit(db, {
        storeId,
        userId: req.user.id,
        actionType: 'BILL_PAYMENT_COLLECTED',
        entityType: 'bill',
        entityId: bill.bill_number,
        oldValue: `paid=${bill.paid_amount}`,
        newValue: `paid=${Number((Number(bill.paid_amount || 0) + cleanAmt).toFixed(2))} (+Rs.${cleanAmt} ${safeMode})`,
        reason: String(note || `Counter ${kind} payment`).trim()
      });

      db.exec('COMMIT');
      const payment = db.prepare('SELECT * FROM payment_transactions WHERE id = ?').get(txInfo.lastInsertRowid);
      res.status(201).json({ bill: hydrateStoreBill(db, bill.id), payment });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err.message });
    }
  });

  // Reschedule bill delivery date and/or update counter remarks
  router.patch('/bills/:id/reschedule', (req, res) => {
    const storeId = resolveStoreId(req);
    const { deliveryDate, remarks, reason = '' } = req.body || {};

    const bill = db.prepare('SELECT * FROM bills WHERE id = ? AND store_id = ?').get(Number(req.params.id), storeId);
    if (!bill) return res.status(404).json({ error: 'Bill not found in your store' });
    if (['cancelled', 'refunded', 'delivered'].includes(bill.status)) {
      return res.status(400).json({ error: `Cannot reschedule a ${bill.status} bill` });
    }

    if (deliveryDate === undefined && remarks === undefined) {
      return res.status(400).json({ error: 'Provide deliveryDate or remarks to update' });
    }

    let nextDate = bill.delivery_date;
    if (deliveryDate !== undefined) {
      const cleanDate = String(deliveryDate).trim();
      if (!isValidIsoDate(cleanDate)) {
        return res.status(400).json({ error: 'deliveryDate must be a valid YYYY-MM-DD date' });
      }
      nextDate = cleanDate;
    }
    const nextRemarks = remarks !== undefined ? String(remarks).trim().slice(0, 400) : bill.remarks || '';

    db.prepare('UPDATE bills SET delivery_date = ?, remarks = ? WHERE id = ?').run(nextDate, nextRemarks, bill.id);
    logAudit(db, {
      storeId,
      userId: req.user.id,
      actionType: 'BILL_RESCHEDULED',
      entityType: 'bill',
      entityId: bill.bill_number,
      oldValue: `delivery=${bill.delivery_date} | remarks=${bill.remarks || ''}`,
      newValue: `delivery=${nextDate} | remarks=${nextRemarks}`,
      reason: String(reason || 'Delivery schedule / remarks updated').trim()
    });

    res.json({ bill: hydrateStoreBill(db, bill.id) });
  });

  // Update GST rate, inclusive/exclusive mode, or customer GSTIN on a Store Admin bill
  router.patch('/bills/:id/gst', (req, res) => {
    const storeId = resolveStoreId(req);
    const bill = db.prepare('SELECT * FROM bills WHERE id = ? AND store_id = ?').get(Number(req.params.id), storeId);
    if (!bill) return res.status(404).json({ error: 'Bill not found in your store' });
    if (['cancelled', 'refunded'].includes(bill.status)) {
      return res.status(400).json({ error: `Cannot edit GST on a ${bill.status} bill` });
    }

    const { gstRatePercent, gstInclusive, customerGstin } = req.body || {};
    const gstCfg = getGstSettings(db);
    let nextRate = bill.gst_rate_percent !== null && bill.gst_rate_percent !== undefined ? Number(bill.gst_rate_percent) : gstCfg.gst_rate_percent;
    if (gstRatePercent !== undefined && gstRatePercent !== null && gstRatePercent !== '') {
      const parsed = Number(gstRatePercent);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 28) {
        return res.status(400).json({ error: 'GST rate must be between 0% and 28%' });
      }
      nextRate = parsed;
    }
    const nextInclusive =
      gstInclusive !== undefined && gstInclusive !== null
        ? gstInclusive === true || gstInclusive === 'true' || gstInclusive === 1 || gstInclusive === '1'
        : bill.gst_inclusive !== null && bill.gst_inclusive !== undefined
          ? Boolean(bill.gst_inclusive)
          : gstCfg.gst_inclusive;
    const nextCustGstin =
      customerGstin !== undefined
        ? String(customerGstin || '').trim().toUpperCase().slice(0, 20)
        : String(bill.customer_gstin || '');

    const taxCalc = calculateBillTaxAndTotals({
      subtotal: bill.subtotal,
      discountPercent: bill.discount_percent,
      gstRatePercent: nextRate,
      gstInclusive: nextInclusive
    });

    if (Number(bill.paid_amount || 0) > taxCalc.totalAmount) {
      return res.status(400).json({
        error: `Paid amount (Rs.${bill.paid_amount}) cannot exceed updated bill total (Rs.${taxCalc.totalAmount})`
      });
    }

    const effectiveStoreGstin = bill.gstin || gstCfg.gstin;
    db.prepare(
      `UPDATE bills SET
        gst_rate_percent = ?,
        gst_inclusive = ?,
        taxable_amount = ?,
        cgst_amount = ?,
        sgst_amount = ?,
        gst_amount = ?,
        gstin = ?,
        customer_gstin = ?,
        total_amount = ?
       WHERE id = ?`
    ).run(
      taxCalc.gstRatePercent,
      taxCalc.gstInclusive,
      taxCalc.taxableAmount,
      taxCalc.cgstAmount,
      taxCalc.sgstAmount,
      taxCalc.gstAmount,
      effectiveStoreGstin,
      nextCustGstin,
      taxCalc.totalAmount,
      bill.id
    );

    logAudit(db, {
      storeId,
      userId: req.user.id,
      actionType: 'BILL_GST_UPDATED',
      entityType: 'bill',
      entityId: bill.bill_number,
      oldValue: `rate=${bill.gst_rate_percent ?? gstCfg.gst_rate_percent}%, total=${bill.total_amount}`,
      newValue: `rate=${taxCalc.gstRatePercent}% (${taxCalc.gstInclusive ? 'inclusive' : 'extra'}), gst=${taxCalc.gstAmount}, total=${taxCalc.totalAmount}`
    });

    res.json({ ok: true, bill: hydrateStoreBill(db, bill.id) });
  });

  // Dynamic in-house delivery riders list for this store (replaces hardcoded rider array)
  router.get('/riders', (req, res) => {
    const storeId = resolveStoreId(req);
    if (!storeId) return res.status(400).json({ error: 'storeId required' });
    const riders = db
      .prepare(
        `SELECT r.*,
                (SELECT COUNT(*) FROM bills b WHERE b.store_id = r.store_id AND b.delivery_rider = r.name AND b.status IN ('active', 'in_workshop', 'ready')) as active_deliveries
         FROM riders r
         WHERE r.store_id = ? AND r.is_active = 1
         ORDER BY r.name ASC`
      )
      .all(storeId);
    res.json({ riders });
  });

  router.post('/riders', (req, res) => {
    const storeId = resolveStoreId(req);
    if (!storeId) return res.status(400).json({ error: 'storeId required' });
    const { name, phone = '', vehicle_no = '' } = req.body || {};
    const cleanName = String(name || '').trim();
    if (!cleanName) return res.status(400).json({ error: 'Rider name is required' });

    const dup = db.prepare('SELECT * FROM riders WHERE store_id = ? AND lower(name) = lower(?)').get(storeId, cleanName);
    if (dup) {
      if (dup.is_active === 0) {
        db.prepare('UPDATE riders SET is_active = 1, phone = ?, vehicle_no = ? WHERE id = ?').run(
          String(phone || dup.phone).trim(),
          String(vehicle_no || dup.vehicle_no).trim(),
          dup.id
        );
        return res.status(200).json({ rider: db.prepare('SELECT * FROM riders WHERE id = ?').get(dup.id) });
      }
      return res.status(409).json({ error: `Rider "${cleanName}" already exists in this store` });
    }

    const info = db
      .prepare('INSERT INTO riders (store_id, name, phone, vehicle_no, is_active) VALUES (?, ?, ?, ?, 1)')
      .run(storeId, cleanName, String(phone).trim(), String(vehicle_no).trim());
    const created = db.prepare('SELECT * FROM riders WHERE id = ?').get(info.lastInsertRowid);
    logAudit(db, {
      storeId,
      userId: req.user.id,
      actionType: 'RIDER_CREATED',
      entityType: 'rider',
      entityId: cleanName,
      newValue: `${cleanName}${vehicle_no ? ` (${vehicle_no})` : ''}`
    });
    res.status(201).json({ rider: created });
  });

  // Daily Counter Cash Closing / Z-Report Summary & Recording
  router.get('/shift-close', (req, res) => {
    const storeId = resolveStoreId(req);
    if (!storeId) return res.status(400).json({ error: 'storeId required' });
    const targetDate = req.query.date ? String(req.query.date).trim() : toLocalIsoDate(new Date());
    if (!isValidIsoDate(targetDate)) {
      return res.status(400).json({ error: 'date must be YYYY-MM-DD' });
    }
    const summary = computeShiftSummary(db, storeId, targetDate);
    const closures = db
      .prepare(
        `SELECT sc.*, u.full_name as closed_by_name
         FROM shift_closures sc
         JOIN users u ON sc.closed_by_user_id = u.id
         WHERE sc.store_id = ?
         ORDER BY sc.id DESC
         LIMIT 30`
      )
      .all(storeId);
    res.json({ summary, closures });
  });

  router.post('/shift-close', (req, res) => {
    const storeId = resolveStoreId(req);
    if (!storeId) return res.status(400).json({ error: 'storeId required' });
    const { date, actualCash, notes = '' } = req.body || {};
    const targetDate = date ? String(date).trim() : toLocalIsoDate(new Date());
    if (!isValidIsoDate(targetDate)) {
      return res.status(400).json({ error: 'Valid closure date (YYYY-MM-DD) is required' });
    }
    const countedCash = Number(actualCash);
    if (!Number.isFinite(countedCash) || countedCash < 0) {
      return res.status(400).json({ error: 'Valid non-negative actualCash amount is required' });
    }

    const summary = computeShiftSummary(db, storeId, targetDate);
    const variance = Number((countedCash - summary.expectedCash).toFixed(2));

    const info = db
      .prepare(
        `INSERT INTO shift_closures (
          store_id, closed_by_user_id, closure_date, expected_cash, actual_cash, variance,
          upi_total, card_total, refund_total, bills_count, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        storeId,
        req.user.id,
        targetDate,
        summary.expectedCash,
        countedCash,
        variance,
        summary.upiTotal,
        summary.cardTotal,
        summary.refundTotal,
        summary.billsCount,
        String(notes || '').trim()
      );

    logAudit(db, {
      storeId,
      userId: req.user.id,
      actionType: 'SHIFT_CLOSED',
      entityType: 'shift_closure',
      entityId: targetDate,
      newValue: `Expected=${summary.expectedCash}, Counted=${countedCash}, Variance=${variance}`,
      reason: String(notes || 'Daily counter cash closing').trim()
    });

    const closure = db
      .prepare(
        `SELECT sc.*, u.full_name as closed_by_name
         FROM shift_closures sc
         JOIN users u ON sc.closed_by_user_id = u.id
         WHERE sc.id = ?`
      )
      .get(info.lastInsertRowid);
    res.status(201).json({ closure, summary });
  });

  // Accept remaining payment & deliver all ready garments of a bill (in-house delivery handoff)
  router.post('/bills/:id/deliver-all', (req, res) => {
    const storeId = resolveStoreId(req);
    const { paymentAmount = 0, paymentMode = 'cash' } = req.body || {};
    const bill = db.prepare('SELECT * FROM bills WHERE id = ? AND store_id = ?').get(Number(req.params.id), storeId);
    if (!bill) return res.status(404).json({ error: 'Bill not found in your store' });
    if (['cancelled', 'refunded', 'tags_pending'].includes(bill.status)) {
      return res.status(400).json({ error: `Cannot deliver bill with status ${bill.status}` });
    }

    const items = db.prepare('SELECT * FROM bill_items WHERE bill_id = ?').all(bill.id);
    const notReady = items.filter((i) => !['received_at_store', 'delivered'].includes(i.workflow_stage));
    if (notReady.length > 0) {
      return res.status(400).json({ error: `${notReady.length} garment(s) have not returned to the store yet` });
    }
    const readyItems = items.filter((i) => i.workflow_stage === 'received_at_store');
    if (readyItems.length === 0) {
      return res.status(400).json({ error: 'All garments on this bill are already delivered' });
    }

    const payAmt = Number(paymentAmount) || 0;
    if (payAmt < 0) return res.status(400).json({ error: 'Payment amount cannot be negative' });
    const safeMode = ['cash', 'upi', 'card'].includes(paymentMode) ? paymentMode : 'cash';

    db.exec('BEGIN IMMEDIATE');
    try {
      if (payAmt > 0) {
        db.prepare('UPDATE bills SET paid_amount = MIN(total_amount, paid_amount + ?) WHERE id = ?').run(payAmt, bill.id);
        db.prepare(
          'INSERT INTO payment_transactions (bill_id, store_id, user_id, amount, mode, kind) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(bill.id, storeId, req.user.id, payAmt, safeMode, 'settlement');
      }
      for (const it of readyItems) {
        db.prepare("UPDATE bill_items SET workflow_stage = 'delivered', updated_at = datetime('now', 'localtime') WHERE id = ?").run(it.id);
      }
      db.prepare("UPDATE bills SET status = 'delivered' WHERE id = ?").run(bill.id);

      logAudit(db, {
        storeId,
        userId: req.user.id,
        actionType: 'BILL_DELIVERED',
        entityType: 'bill',
        entityId: bill.bill_number,
        newValue: `Delivered ${readyItems.length} item(s)`,
        reason: payAmt > 0 ? `Collected Rs.${payAmt} (${safeMode})${bill.delivery_rider ? ' • Rider: ' + bill.delivery_rider : ''}` : 'Delivered'
      });

      db.exec('COMMIT');
      const updatedBill = db.prepare('SELECT * FROM bills WHERE id = ?').get(bill.id);
      const updatedItems = db.prepare('SELECT * FROM bill_items WHERE bill_id = ? ORDER BY id').all(bill.id);
      res.json({ bill: { ...updatedBill, items: updatedItems } });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err.message });
    }
  });

  // Quick bill-level Sent to Workshop / Received from Workshop toggle from Previous Orders
  router.post('/bills/:id/workshop-status', (req, res) => {
    const storeId = resolveStoreId(req);
    const { action } = req.body || {};
    if (!['sent_to_workshop', 'received_at_store'].includes(action)) {
      return res.status(400).json({ error: 'action must be sent_to_workshop or received_at_store' });
    }
    const bill = db.prepare('SELECT * FROM bills WHERE id = ? AND store_id = ?').get(Number(req.params.id), storeId);
    if (!bill) return res.status(404).json({ error: 'Bill not found in your store' });
    if (['cancelled', 'refunded', 'delivered'].includes(bill.status)) {
      return res.status(400).json({ error: `Cannot update workshop status for ${bill.status} bill` });
    }

    const store = db.prepare('SELECT * FROM stores WHERE id = ?').get(storeId);
    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(bill.customer_id);
    const nextBillStatus = action === 'sent_to_workshop' ? 'in_workshop' : 'ready';
    const waType = action === 'sent_to_workshop' ? 'in_process' : 'ready';

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        "UPDATE bill_items SET workflow_stage = ?, updated_at = datetime('now', 'localtime') WHERE bill_id = ? AND workflow_stage != 'delivered'"
      ).run(action, bill.id);
      db.prepare('UPDATE bills SET status = ? WHERE id = ?').run(nextBillStatus, bill.id);

      const updatedItems = db
        .prepare(
          `SELECT bi.*, srv.name as service_name
           FROM bill_items bi
           JOIN services srv ON bi.service_id = srv.id
           WHERE bi.bill_id = ?
           ORDER BY bi.id ASC`
        )
        .all(bill.id);

      const whatsappMessage = queueWhatsAppMessage(db, {
        billId: bill.id,
        customer,
        store,
        type: waType,
        items: updatedItems,
        bill
      });

      logAudit(db, {
        storeId,
        userId: req.user.id,
        actionType: action === 'sent_to_workshop' ? 'SENT_TO_WORKSHOP' : 'RECEIVED_AT_STORE',
        entityType: 'bill',
        entityId: bill.bill_number,
        oldValue: bill.status,
        newValue: nextBillStatus
      });

      db.exec('COMMIT');
      const updatedBill = db.prepare('SELECT * FROM bills WHERE id = ?').get(bill.id);
      res.json({ ok: true, bill: { ...updatedBill, items: updatedItems }, whatsappMessage });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err.message });
    }
  });

  // Send / Queue WhatsApp Bill message on click
  router.post('/bills/:id/send-whatsapp', (req, res) => {
    const storeId = resolveStoreId(req);
    const bill = db.prepare('SELECT * FROM bills WHERE id = ? AND store_id = ?').get(Number(req.params.id), storeId);
    if (!bill) return res.status(404).json({ error: 'Bill not found in your store' });

    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(bill.customer_id);
    const store = db.prepare('SELECT * FROM stores WHERE id = ?').get(bill.store_id);
    const items = db
      .prepare(
        `SELECT bi.*, srv.name as service_name
         FROM bill_items bi
         JOIN services srv ON bi.service_id = srv.id
         WHERE bi.bill_id = ?
         ORDER BY bi.id ASC`
      )
      .all(bill.id);

    const whatsappMessage = queueWhatsAppMessage(db, {
      billId: bill.id,
      customer,
      store,
      type: 'pickup_bill',
      items,
      bill
    });

    const webhookRow = db.prepare('SELECT value FROM settings WHERE key = ?').get('wa_webhook_url');
    res.json({
      ok: true,
      whatsappMessage,
      phone: customer?.phone || '',
      hasWebhook: Boolean(webhookRow?.value)
    });
  });

  // Partial Bill Split (remove/return selected garments into a separate deducted bill)
  router.post('/bills/:id/partial-split', (req, res) => {
    const storeId = resolveStoreId(req);
    const { itemIds, reason = '' } = req.body || {};
    if (!Array.isArray(itemIds) || itemIds.length === 0) {
      return res.status(400).json({ error: 'Select at least 1 garment to split into a partial bill.' });
    }

    const bill = db.prepare('SELECT * FROM bills WHERE id = ? AND store_id = ?').get(Number(req.params.id), storeId);
    if (!bill) return res.status(404).json({ error: 'Bill not found in your store' });
    if (['cancelled', 'refunded', 'delivered'].includes(bill.status)) {
      return res.status(400).json({ error: `Cannot split a ${bill.status} bill.` });
    }

    const items = db.prepare('SELECT * FROM bill_items WHERE bill_id = ? ORDER BY id ASC').all(bill.id);
    const selectedSet = new Set(itemIds.map((id) => Number(id)));
    const removedItems = items.filter((it) => selectedSet.has(it.id));
    const remainingItems = items.filter((it) => !selectedSet.has(it.id));

    if (removedItems.length === 0) {
      return res.status(400).json({ error: 'No matching garments found on this bill.' });
    }
    if (remainingItems.length === 0) {
      return res.status(400).json({ error: 'At least 1 garment must remain on the original bill. Use Cancel/Refund to cancel the full bill.' });
    }

    const discountPct = Number(bill.discount_percent || 0);
    const gstCfg = getGstSettings(db);
    const effectiveRate = bill.gst_rate_percent !== null && bill.gst_rate_percent !== undefined ? Number(bill.gst_rate_percent) : gstCfg.gst_rate_percent;
    const effectiveInclusive = bill.gst_inclusive !== null && bill.gst_inclusive !== undefined ? Boolean(bill.gst_inclusive) : gstCfg.gst_inclusive;
    const remainingSubtotal = remainingItems.reduce((sum, it) => sum + Number(it.price || 0), 0);
    const removedSubtotal = removedItems.reduce((sum, it) => sum + Number(it.price || 0), 0);
    const remCalc = calculateBillTaxAndTotals({
      subtotal: remainingSubtotal,
      discountPercent: discountPct,
      gstRatePercent: effectiveRate,
      gstInclusive: effectiveInclusive
    });
    const splitCalc = calculateBillTaxAndTotals({
      subtotal: removedSubtotal,
      discountPercent: discountPct,
      gstRatePercent: effectiveRate,
      gstInclusive: effectiveInclusive
    });
    const remDiscountAmt = remCalc.discountAmount;
    const remTotal = remCalc.totalAmount;
    const splitDiscountAmt = splitCalc.discountAmount;
    const splitTotal = splitCalc.totalAmount;

    const oldPaid = Number(bill.paid_amount || 0);
    const remPaid = Math.min(oldPaid, remTotal);
    const splitPaid = Math.max(0, oldPaid - remPaid);

    const existingSplits = db
      .prepare('SELECT COUNT(*) as cnt FROM bills WHERE bill_number LIKE ?')
      .get(`${bill.bill_number}-P%`).cnt;
    const splitBillNumber = `${bill.bill_number}-P${existingSplits + 1}`;
    const splitReason = `PARTIAL_SPLIT: From ${bill.bill_number}${String(reason).trim() ? ` — ${String(reason).trim()}` : ''}`;

    db.exec('BEGIN IMMEDIATE');
    try {
      const splitInsert = db
        .prepare(
          `INSERT INTO bills (
            bill_number, store_id, customer_id, created_by_user_id,
            subtotal, discount_percent, discount_amount,
            gst_rate_percent, gst_inclusive, taxable_amount, cgst_amount, sgst_amount, gst_amount, gstin, customer_gstin,
            total_amount, advance_paid, paid_amount, payment_mode, pickup_time, delivery_date,
            is_late_pickup, tags_printed, tags_scanned_count, status, cancel_reason, cancelled_by_user_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'cancelled', ?, ?)`
        )
        .run(
          splitBillNumber,
          bill.store_id,
          bill.customer_id,
          req.user.id,
          removedSubtotal,
          discountPct,
          splitDiscountAmt,
          splitCalc.gstRatePercent,
          splitCalc.gstInclusive,
          splitCalc.taxableAmount,
          splitCalc.cgstAmount,
          splitCalc.sgstAmount,
          splitCalc.gstAmount,
          bill.gstin || gstCfg.gstin,
          bill.customer_gstin || '',
          splitTotal,
          splitPaid,
          splitPaid,
          bill.payment_mode,
          bill.pickup_time,
          bill.delivery_date,
          bill.is_late_pickup,
          bill.tags_printed,
          removedItems.filter((i) => i.tag_scanned).length,
          splitReason,
          req.user.id
        );
      const splitBillId = splitInsert.lastInsertRowid;

      const moveStmt = db.prepare('UPDATE bill_items SET bill_id = ?, updated_at = datetime(\'now\', \'localtime\') WHERE id = ?');
      for (const it of removedItems) {
        moveStmt.run(splitBillId, it.id);
      }

      db.prepare(
        `UPDATE bills SET
          subtotal = ?,
          discount_amount = ?,
          gst_rate_percent = ?,
          gst_inclusive = ?,
          taxable_amount = ?,
          cgst_amount = ?,
          sgst_amount = ?,
          gst_amount = ?,
          total_amount = ?,
          advance_paid = ?,
          paid_amount = ?,
          tags_scanned_count = ?
         WHERE id = ?`
      ).run(
        remainingSubtotal,
        remDiscountAmt,
        remCalc.gstRatePercent,
        remCalc.gstInclusive,
        remCalc.taxableAmount,
        remCalc.cgstAmount,
        remCalc.sgstAmount,
        remCalc.gstAmount,
        remTotal,
        Math.min(Number(bill.advance_paid || 0), remTotal),
        remPaid,
        remainingItems.filter((i) => i.tag_scanned).length,
        bill.id
      );

      logAudit(db, {
        storeId,
        userId: req.user.id,
        actionType: 'PARTIAL_BILL_SPLIT',
        entityType: 'bill',
        entityId: bill.bill_number,
        oldValue: `total=${bill.total_amount} (${items.length} pcs)`,
        newValue: `remaining=${remTotal} (${remainingItems.length} pcs), split=${splitBillNumber} (${removedItems.length} pcs, ${splitTotal})`
      });

      db.exec('COMMIT');

      const loadFullBill = (targetBillId) => {
        const b = db
          .prepare(
            `SELECT b.*, c.name as customer_name, c.phone as customer_phone, c.customer_code, c.address as customer_address,
                    s.name as store_name, s.code as store_code
             FROM bills b
             JOIN customers c ON b.customer_id = c.id
             JOIN stores s ON b.store_id = s.id
             WHERE b.id = ?`
          )
          .get(targetBillId);
        const its = db
          .prepare(
            `SELECT bi.*, srv.name as service_name
             FROM bill_items bi
             JOIN services srv ON bi.service_id = srv.id
             WHERE bi.bill_id = ?
             ORDER BY bi.id ASC`
          )
          .all(targetBillId);
        return { ...b, items: its };
      };

      res.json({
        ok: true,
        originalBill: loadFullBill(bill.id),
        partialBill: loadFullBill(splitBillId)
      });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err.message });
    }
  });

  // WhatsApp log for this store
  router.get('/whatsapp-logs', (req, res) => {
    const storeId = resolveStoreId(req);
    const logs = db
      .prepare(
        `SELECT w.*, c.name as customer_name, c.customer_code, b.bill_number
         FROM whatsapp_logs w
         LEFT JOIN customers c ON w.customer_id = c.id
         LEFT JOIN bills b ON w.bill_id = b.id
         WHERE w.store_id = ?
         ORDER BY w.id DESC LIMIT 50`
      )
      .all(storeId);
    res.json({ logs });
  });

  // Store-scoped Feedback (Customer, Garment Care, Product Quality, Delivery, Complaints)
  router.get('/feedbacks', (req, res) => {
    const storeId = resolveStoreId(req);
    if (!storeId) return res.status(400).json({ error: 'storeId required' });
    const data = listFeedbacks(db, {
      storeId,
      feedbackType: req.query.type ? String(req.query.type) : '',
      status: req.query.status ? String(req.query.status) : '',
      q: req.query.q ? String(req.query.q) : ''
    });
    res.json(data);
  });

  router.post('/feedbacks', (req, res) => {
    const storeId = resolveStoreId(req);
    if (!storeId) return res.status(400).json({ error: 'storeId required' });
    try {
      const b = req.body || {};
      if (b.billId) {
        const bill = db.prepare('SELECT id, store_id FROM bills WHERE id = ?').get(Number(b.billId));
        if (!bill || bill.store_id !== storeId) {
          return res.status(403).json({ error: 'Bill does not belong to your store' });
        }
      }
      const feedback = createFeedback(db, {
        storeId,
        customerId: b.customerId || null,
        billId: b.billId || null,
        garmentItemId: b.garmentItemId || null,
        submittedByUserId: req.user.id,
        feedbackType: b.feedbackType || 'customer_service',
        sourcePanel: b.sourcePanel || 'store_admin',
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

  return router;
}

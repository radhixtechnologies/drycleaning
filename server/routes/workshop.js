import express from 'express';
import { requireAuth, requireRole, logAudit } from '../middleware/auth.js';
import { listFeedbacks, createFeedback } from '../utils/feedback.js';

export function createWorkshopRouter(db) {
  const router = express.Router();
  router.use(requireAuth(db), requireRole('workshop', 'super_admin'));

  // Queue of all garments in workshop pipeline across all active stores
  router.get('/queue', (req, res) => {
    const stage = req.query.stage ? String(req.query.stage) : '';
    let sql = `
      SELECT bi.*, b.bill_number, b.delivery_date, b.is_late_pickup,
             s.code as store_code, s.name as store_name,
             c.name as customer_name, c.customer_code
      FROM bill_items bi
      JOIN bills b ON bi.bill_id = b.id
      JOIN stores s ON bi.store_id = s.id
      JOIN customers c ON b.customer_id = c.id
      WHERE b.status NOT IN ('cancelled', 'refunded', 'tags_pending')
        AND bi.workflow_stage IN ('sent_to_workshop', 'workshop_arrived', 'washing', 'finishing', 'quality_check', 'reprocess', 'dispatched_to_store')
    `;
    const params = [];
    if (stage) {
      sql += ' AND bi.workflow_stage = ?';
      params.push(stage);
    }
    sql += ' ORDER BY b.delivery_date ASC, bi.id ASC';

    const items = db.prepare(sql).all(...params);
    res.json({ items });
  });

  // Scan garment barcode / Garment ID and update workshop stage
  router.post('/scan', (req, res) => {
    const { barcode, nextStage, qcNote = '' } = req.body || {};
    if (!barcode?.trim() || !nextStage) {
      return res.status(400).json({ error: 'Barcode and target stage are required' });
    }

    const allowedStages = [
      'workshop_arrived',
      'washing',
      'finishing',
      'quality_check',
      'reprocess',
      'dispatched_to_store'
    ];
    if (!allowedStages.includes(nextStage)) {
      return res.status(400).json({ error: `Invalid workshop stage: ${nextStage}` });
    }

    const code = barcode.trim().toUpperCase();
    const item = db
      .prepare('SELECT * FROM bill_items WHERE garment_id = ? OR barcode_value = ?')
      .get(code, code);

    if (!item) return res.status(404).json({ error: `Garment ${code} not found` });

    const bill = db.prepare('SELECT * FROM bills WHERE id = ?').get(item.bill_id);
    if (['cancelled', 'refunded', 'tags_pending'].includes(bill.status)) {
      return res.status(400).json({ error: `Bill ${bill.bill_number} is ${bill.status}` });
    }

    if (nextStage === 'reprocess' && !qcNote.trim()) {
      return res.status(400).json({ error: 'Quality check rejection / re-process note is mandatory' });
    }

    const reprocessIncrement = nextStage === 'reprocess' ? 1 : 0;
    db.prepare(
      `UPDATE bill_items
       SET workflow_stage = ?,
           reprocess_count = reprocess_count + ?,
           last_qc_note = CASE WHEN ? != '' THEN ? ELSE last_qc_note END,
           updated_at = datetime('now', 'localtime')
       WHERE id = ?`
    ).run(nextStage, reprocessIncrement, qcNote.trim(), qcNote.trim(), item.id);

    logAudit(db, {
      storeId: item.store_id,
      userId: req.user.id,
      actionType: nextStage === 'reprocess' ? 'QC_REPROCESS' : 'WORKSHOP_STAGE_UPDATED',
      entityType: 'bill_item',
      entityId: item.garment_id,
      oldValue: item.workflow_stage,
      newValue: nextStage,
      reason: qcNote.trim()
    });

    const updated = db
      .prepare(
        `SELECT bi.*, b.bill_number, s.code as store_code, s.name as store_name, c.name as customer_name
         FROM bill_items bi
         JOIN bills b ON bi.bill_id = b.id
         JOIN stores s ON bi.store_id = s.id
         JOIN customers c ON b.customer_id = c.id
         WHERE bi.id = ?`
      )
      .get(item.id);

    res.json({ item: updated });
  });

  // Workshop QC, Garment & Product Material Feedback
  router.get('/feedbacks', (req, res) => {
    const data = listFeedbacks(db, {
      feedbackType: req.query.type ? String(req.query.type) : '',
      q: req.query.q ? String(req.query.q) : ''
    });
    res.json(data);
  });

  router.post('/feedbacks', (req, res) => {
    try {
      const b = req.body || {};
      let garmentItemId = b.garmentItemId ? Number(b.garmentItemId) : null;
      if (!garmentItemId && b.barcode?.trim()) {
        const code = String(b.barcode).trim().toUpperCase();
        const found = db.prepare('SELECT id FROM bill_items WHERE garment_id = ? OR barcode_value = ?').get(code, code);
        if (!found) {
          return res.status(404).json({ error: `Garment ${code} not found` });
        }
        garmentItemId = found.id;
      }
      const feedback = createFeedback(db, {
        storeId: b.storeId || null,
        garmentItemId,
        submittedByUserId: req.user.id,
        feedbackType: b.feedbackType || 'workshop_qc',
        sourcePanel: 'workshop',
        rating: b.rating ?? 4,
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

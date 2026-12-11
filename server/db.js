import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import { hashPassword } from './utils/auth.js';
import { formatCustomerId, formatBillNumber, formatGarmentId, getMmdd } from './utils/idGenerator.js';

export function createDb(dbPath) {
  const resolved = dbPath || path.resolve(process.cwd(), 'data', 'superdrycleaners.sqlite');
  if (resolved !== ':memory:') {
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
  }
  const db = new Database(resolved);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  initSchema(db);
  seedDatabase(db);
  ensureDefaultStoreAdmins(db);
  seedInitialFeedbacksIfEmpty(db);
  seedInitialRidersIfEmpty(db);
  return db;
}

function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS stores (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      next_customer_seq INTEGER NOT NULL DEFAULT 1,
      next_bill_seq INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('super_admin', 'store_admin', 'workshop', 'delivery')),
      store_id INTEGER REFERENCES stores(id),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS services (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      turnaround_days INTEGER NOT NULL DEFAULT 2,
      tag_material TEXT NOT NULL DEFAULT 'fabric_heat_seal',
      base_price REAL NOT NULL DEFAULT 100,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS garment_catalog (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL DEFAULT 'Men',
      icon TEXT NOT NULL DEFAULT '👕',
      wash_price REAL NOT NULL DEFAULT 80,
      dry_clean_price REAL NOT NULL DEFAULT 150,
      iron_price REAL NOT NULL DEFAULT 40,
      wash_iron_price REAL NOT NULL DEFAULT 100,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS store_prices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER NOT NULL REFERENCES stores(id),
      garment_catalog_id INTEGER NOT NULL REFERENCES garment_catalog(id),
      service_id INTEGER NOT NULL REFERENCES services(id),
      price REAL NOT NULL,
      UNIQUE(store_id, garment_catalog_id, service_id)
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_code TEXT NOT NULL UNIQUE,
      home_store_id INTEGER NOT NULL REFERENCES stores(id),
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      address TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS bills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bill_number TEXT NOT NULL UNIQUE,
      store_id INTEGER NOT NULL REFERENCES stores(id),
      customer_id INTEGER NOT NULL REFERENCES customers(id),
      created_by_user_id INTEGER NOT NULL REFERENCES users(id),
      subtotal REAL NOT NULL DEFAULT 0,
      discount_percent REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      gst_rate_percent REAL,
      gst_inclusive INTEGER NOT NULL DEFAULT 1,
      taxable_amount REAL NOT NULL DEFAULT 0,
      cgst_amount REAL NOT NULL DEFAULT 0,
      sgst_amount REAL NOT NULL DEFAULT 0,
      gst_amount REAL NOT NULL DEFAULT 0,
      gstin TEXT NOT NULL DEFAULT '',
      customer_gstin TEXT NOT NULL DEFAULT '',
      total_amount REAL NOT NULL DEFAULT 0,
      advance_paid REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      payment_mode TEXT NOT NULL DEFAULT 'cash',
      pickup_time TEXT NOT NULL,
      delivery_date TEXT NOT NULL,
      is_late_pickup INTEGER NOT NULL DEFAULT 0,
      tags_printed INTEGER NOT NULL DEFAULT 0,
      tags_scanned_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'tags_pending' CHECK (
        status IN ('tags_pending', 'active', 'in_workshop', 'ready', 'delivered', 'cancelled', 'refunded')
      ),
      delivery_rider TEXT NOT NULL DEFAULT '',
      remarks TEXT NOT NULL DEFAULT '',
      cancel_reason TEXT,
      cancelled_by_user_id INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS bill_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bill_id INTEGER NOT NULL REFERENCES bills(id),
      store_id INTEGER NOT NULL REFERENCES stores(id),
      garment_id TEXT NOT NULL UNIQUE,
      barcode_value TEXT NOT NULL UNIQUE,
      garment_name TEXT NOT NULL,
      color TEXT NOT NULL,
      service_id INTEGER NOT NULL REFERENCES services(id),
      service_name TEXT NOT NULL,
      defects TEXT NOT NULL DEFAULT '',
      brand TEXT NOT NULL DEFAULT '',
      top_ups TEXT NOT NULL DEFAULT '',
      photo_url TEXT NOT NULL DEFAULT '',
      tag_material TEXT NOT NULL DEFAULT 'fabric_heat_seal',
      original_price REAL NOT NULL,
      price REAL NOT NULL,
      tag_printed INTEGER NOT NULL DEFAULT 0,
      tag_scanned INTEGER NOT NULL DEFAULT 0,
      workflow_stage TEXT NOT NULL DEFAULT 'billed' CHECK (
        workflow_stage IN (
          'billed',
          'sent_to_workshop',
          'workshop_arrived',
          'washing',
          'finishing',
          'quality_check',
          'reprocess',
          'dispatched_to_store',
          'received_at_store',
          'delivered'
        )
      ),
      reprocess_count INTEGER NOT NULL DEFAULT 0,
      last_qc_note TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS payment_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bill_id INTEGER NOT NULL REFERENCES bills(id),
      store_id INTEGER NOT NULL REFERENCES stores(id),
      user_id INTEGER NOT NULL REFERENCES users(id),
      amount REAL NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('cash', 'upi', 'card')),
      kind TEXT NOT NULL CHECK (kind IN ('advance', 'settlement', 'refund')),
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS cancellation_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bill_id INTEGER NOT NULL REFERENCES bills(id),
      store_id INTEGER NOT NULL REFERENCES stores(id),
      requested_by_user_id INTEGER NOT NULL REFERENCES users(id),
      request_type TEXT NOT NULL CHECK (request_type IN ('cancel', 'refund')),
      reason TEXT NOT NULL,
      refund_amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
      reviewed_by_user_id INTEGER REFERENCES users(id),
      review_note TEXT NOT NULL DEFAULT '',
      reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER REFERENCES stores(id),
      user_id INTEGER REFERENCES users(id),
      action_type TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      old_value TEXT,
      new_value TEXT,
      reason TEXT NOT NULL DEFAULT '',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS whatsapp_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bill_id INTEGER REFERENCES bills(id),
      store_id INTEGER REFERENCES stores(id),
      customer_id INTEGER REFERENCES customers(id),
      phone TEXT NOT NULL,
      message_type TEXT NOT NULL CHECK (message_type IN ('pickup_bill', 'in_process', 'ready')),
      message_body TEXT NOT NULL,
      wa_link TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS user_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_id TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      ip_address TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT '',
      last_activity_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      revoked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS login_activity (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL,
      user_id INTEGER REFERENCES users(id),
      event_type TEXT NOT NULL CHECK (
        event_type IN (
          'login_success',
          'login_failed',
          'login_locked',
          'logout',
          'session_expired',
          'password_reset_requested',
          'password_reset_completed',
          'password_changed'
        )
      ),
      ip_address TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT '',
      detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS password_reset_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      username TEXT NOT NULL,
      reset_code_hash TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'issued', 'used', 'expired')),
      requested_note TEXT NOT NULL DEFAULT '',
      issued_by_user_id INTEGER REFERENCES users(id),
      expires_at INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS feedbacks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER REFERENCES stores(id),
      customer_id INTEGER REFERENCES customers(id),
      bill_id INTEGER REFERENCES bills(id),
      garment_item_id INTEGER REFERENCES bill_items(id),
      submitted_by_user_id INTEGER REFERENCES users(id),
      feedback_type TEXT NOT NULL DEFAULT 'customer_service' CHECK (
        feedback_type IN (
          'customer_service',
          'product_quality',
          'garment_care',
          'delivery_pickup',
          'workshop_qc',
          'complaint',
          'suggestion'
        )
      ),
      source_panel TEXT NOT NULL DEFAULT 'store_admin' CHECK (
        source_panel IN ('store_admin', 'workshop', 'super_admin', 'customer_walkin', 'whatsapp')
      ),
      rating INTEGER NOT NULL DEFAULT 5 CHECK (rating BETWEEN 1 AND 5),
      product_name TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_review', 'resolved', 'closed')),
      admin_reply TEXT NOT NULL DEFAULT '',
      replied_by_user_id INTEGER REFERENCES users(id),
      replied_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS riders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER NOT NULL REFERENCES stores(id),
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      vehicle_no TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      UNIQUE(store_id, name)
    );

    CREATE TABLE IF NOT EXISTS shift_closures (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER NOT NULL REFERENCES stores(id),
      closed_by_user_id INTEGER NOT NULL REFERENCES users(id),
      closure_date TEXT NOT NULL,
      expected_cash REAL NOT NULL DEFAULT 0,
      actual_cash REAL NOT NULL DEFAULT 0,
      variance REAL NOT NULL DEFAULT 0,
      upi_total REAL NOT NULL DEFAULT 0,
      card_total REAL NOT NULL DEFAULT 0,
      refund_total REAL NOT NULL DEFAULT 0,
      bills_count INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER REFERENCES stores(id),
      category TEXT NOT NULL CHECK (category IN ('chemical', 'rent', 'petrol', 'salary', 'utilities', 'maintenance', 'packaging', 'other')),
      title TEXT NOT NULL,
      amount REAL NOT NULL CHECK (amount > 0),
      expense_date TEXT NOT NULL,
      payment_mode TEXT NOT NULL DEFAULT 'cash' CHECK (payment_mode IN ('cash', 'upi', 'card', 'bank_transfer')),
      notes TEXT NOT NULL DEFAULT '',
      created_by_user_id INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS uploaded_photos (
      file_name TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
      data_base64 TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );
  `);

  // Safe migrations for existing databases without deleting operational data
  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userCols.includes('failed_login_attempts')) {
    db.exec('ALTER TABLE users ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0;');
  }
  if (!userCols.includes('locked_until')) {
    db.exec('ALTER TABLE users ADD COLUMN locked_until INTEGER;');
  }
  if (!userCols.includes('last_login_at')) {
    db.exec('ALTER TABLE users ADD COLUMN last_login_at TEXT;');
  }
  if (!userCols.includes('must_change_password')) {
    db.exec('ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;');
  }

  const billCols = db.prepare('PRAGMA table_info(bills)').all().map((c) => c.name);
  if (!billCols.includes('delivery_rider')) {
    db.exec("ALTER TABLE bills ADD COLUMN delivery_rider TEXT NOT NULL DEFAULT '';");
  }
  if (!billCols.includes('remarks')) {
    db.exec("ALTER TABLE bills ADD COLUMN remarks TEXT NOT NULL DEFAULT '';");
  }
  if (!billCols.includes('gst_rate_percent')) {
    db.exec('ALTER TABLE bills ADD COLUMN gst_rate_percent REAL;');
  }
  if (!billCols.includes('gst_inclusive')) {
    db.exec('ALTER TABLE bills ADD COLUMN gst_inclusive INTEGER NOT NULL DEFAULT 1;');
  }
  if (!billCols.includes('taxable_amount')) {
    db.exec('ALTER TABLE bills ADD COLUMN taxable_amount REAL NOT NULL DEFAULT 0;');
  }
  if (!billCols.includes('cgst_amount')) {
    db.exec('ALTER TABLE bills ADD COLUMN cgst_amount REAL NOT NULL DEFAULT 0;');
  }
  if (!billCols.includes('sgst_amount')) {
    db.exec('ALTER TABLE bills ADD COLUMN sgst_amount REAL NOT NULL DEFAULT 0;');
  }
  if (!billCols.includes('gst_amount')) {
    db.exec('ALTER TABLE bills ADD COLUMN gst_amount REAL NOT NULL DEFAULT 0;');
  }
  if (!billCols.includes('gstin')) {
    db.exec("ALTER TABLE bills ADD COLUMN gstin TEXT NOT NULL DEFAULT '';");
  }
  if (!billCols.includes('customer_gstin')) {
    db.exec("ALTER TABLE bills ADD COLUMN customer_gstin TEXT NOT NULL DEFAULT '';");
  }

  const itemCols = db.prepare('PRAGMA table_info(bill_items)').all().map((c) => c.name);
  if (!itemCols.includes('top_ups')) {
    db.exec("ALTER TABLE bill_items ADD COLUMN top_ups TEXT NOT NULL DEFAULT '';");
  }

  const catCols = db.prepare('PRAGMA table_info(garment_catalog)').all().map((c) => c.name);
  if (!catCols.includes('category')) {
    db.exec("ALTER TABLE garment_catalog ADD COLUMN category TEXT NOT NULL DEFAULT 'Men';");
  }
  if (!catCols.includes('icon')) {
    db.exec("ALTER TABLE garment_catalog ADD COLUMN icon TEXT NOT NULL DEFAULT '👕';");
  }
  if (!catCols.includes('wash_iron_price')) {
    db.exec('ALTER TABLE garment_catalog ADD COLUMN wash_iron_price REAL NOT NULL DEFAULT 100;');
  }

  // Deactivate legacy standalone delivery role accounts (deliveries managed inside Store Admin)
  db.exec("UPDATE users SET is_active = 0 WHERE role = 'delivery';");

  // Ensure QDC garment categories & Wash & Iron service exist on existing DBs
  db.prepare(
    'INSERT OR IGNORE INTO services (name, turnaround_days, tag_material, base_price) VALUES (?, ?, ?, ?)'
  ).run('Wash & Iron', 2, 'fabric_heat_seal', 105);

  // Normalize the 4 store names across fresh and existing DBs
  db.exec("UPDATE stores SET name = 'Chembur', address = 'Main Market, Chembur' WHERE code = 'CHA' AND name IN ('Chambul Studio', 'Chambur Studio', 'Chembur Studio');");
  db.exec("UPDATE stores SET name = 'Nahar' WHERE code = 'NH' AND name IN ('Nahar Studio');");
  db.exec("UPDATE stores SET code = 'GKP', name = 'Ghatkopar', address = 'Ghatkopar Main Road' WHERE code IN ('CC', 'ST3') AND name IN ('City Center Studio', 'Store 3 (City Center)');");
  db.exec("UPDATE stores SET code = 'ST4', name = 'Store 4', address = 'Store 4 Branch' WHERE code IN ('WE', 'ST4') AND name IN ('West End Studio', 'Store 4 (West End)');");
  db.exec("UPDATE customers SET address = replace(address, 'Chambul', 'Chembur') WHERE address LIKE '%Chambul%';");
  db.exec(
    "DELETE FROM audit_logs WHERE action_type = 'BACKUP_EXPORTED' AND id != (SELECT MAX(id) FROM audit_logs WHERE action_type = 'BACKUP_EXPORTED');"
  );

  const enrichedCatalog = [
    ['Shirt', 'Men', '👔', 80, 140, 35, 95],
    ['T-Shirt', 'Men', '👕', 70, 120, 30, 85],
    ['Trouser', 'Men', '👖', 90, 160, 45, 110],
    ['Jeans', 'Men', '👖', 110, 180, 50, 125],
    ['Suit (2-Piece)', 'Men', '🤵', 220, 380, 110, 250],
    ['Blazer / Coat', 'Men', '🧥', 200, 350, 100, 230],
    ['Kurta', 'Men', '🥼', 90, 160, 45, 110],
    ['Sherwani', 'Men', '🤵', 260, 420, 120, 290],
    ['Skirt', 'Women', '👗', 100, 180, 50, 115],
    ['Scarf', 'Women', '🧣', 60, 120, 30, 75],
    ['Saree', 'Women', '🥻', 180, 320, 90, 210],
    ['Kurti', 'Women', '👚', 85, 150, 40, 100],
    ['Dress', 'Women', '👗', 140, 240, 70, 165],
    ['Lehenga', 'Women', '👗', 260, 450, 140, 300],
    ['School Uniform', 'Kids', '🎽', 75, 130, 35, 90],
    ['Frock', 'Kids', '👗', 70, 120, 35, 85],
    ['Bedsheet', 'Household', '🛏', 140, 240, 70, 160],
    ['Blanket', 'Household', '🛏', 220, 360, 100, 250],
    ['Curtain', 'Household', '🪟', 150, 260, 75, 175]
  ];
  const upsertCat = db.prepare(`
    INSERT INTO garment_catalog (name, category, icon, wash_price, dry_clean_price, iron_price, wash_iron_price)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET category = excluded.category, icon = excluded.icon, wash_iron_price = excluded.wash_iron_price
  `);
  for (const row of enrichedCatalog) {
    upsertCat.run(...row);
  }

  db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run('session_timeout_minutes', '30');
  db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run('business_name', 'Super Dry Cleaning Studio');
  db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run('gstin', '27AABCS1429B1Z5');
  db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run('business_address', 'Chembur, Mumbai, Maharashtra');
  db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run('gst_rate_percent', '18');
  db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run('gst_inclusive', 'true');
  db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run('upi_id', 'superdrycleaners@upi');
  db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run('upi_payee_name', 'Super Dry Cleaning Studio');

  const easyPickupTpl =
    'Hello [Customer Name],\n' +
    'Thank you for visiting [Store Name] - Super Dry Cleaning Studio!\n\n' +
    'Bill Number: [Bill Number]\n' +
    'Total Amount: Rs. [Total Amount]\n' +
    'Paid Now: Rs. [Paid Amount]\n' +
    'Balance Due: Rs. [Balance Due]\n' +
    'Order Date: [Order Date]\n' +
    'Delivery Date: [Delivery Date] (Evening)\n\n' +
    'Your Clothes Details:\n[Clothes Details]';
  const easyProcessTpl =
    'Hello [Customer Name],\n' +
    'Your [Total Clothes] cloth(s) for Bill [Bill Number] from [Store Name] are now in cleaning at our workshop.\n' +
    'Delivery Date: [Delivery Date] (Evening).';
  const easyReadyTpl =
    'Hello [Customer Name],\n' +
    'Good news! Your [Total Clothes] cloth(s) for Bill [Bill Number] from [Store Name] are ready for evening delivery.\n' +
    'Balance Due: Rs. [Balance Due]. Thank you!';

  db.prepare("UPDATE settings SET value = ? WHERE key = 'wa_template_pickup_bill' AND value LIKE '%{{customer_name}}%'").run(easyPickupTpl);
  db.prepare("UPDATE settings SET value = ? WHERE key = 'wa_template_in_process' AND value LIKE '%{{customer_name}}%'").run(easyProcessTpl);
  db.prepare("UPDATE settings SET value = ? WHERE key = 'wa_template_ready' AND value LIKE '%{{customer_name}}%'").run(easyReadyTpl);
}

/**
 * Ensures ONLY store-named Store Admin accounts exist for the 4 branches (shared password: admin123)
 * and safely migrates foreign keys from any legacy store-admin usernames before deleting them.
 */
export function ensureDefaultStoreAdmins(db) {
  const storeAdminSpecs = [
    { code: 'CHA', username: 'chembur', fullName: 'Chembur Store Admin', legacyUsernames: ['admin', 'cha101', 'chambul'] },
    { code: 'NH', username: 'nahar', fullName: 'Nahar Store Admin', legacyUsernames: ['nh102'] },
    { code: 'GKP', username: 'ghatkopar', fullName: 'Ghatkopar Store Admin', legacyUsernames: ['gkp103', 'store3'] },
    { code: 'ST4', username: 'store4', fullName: 'Store 4 Admin', legacyUsernames: ['st104'] }
  ];
  const allLegacyUsernames = storeAdminSpecs.flatMap((s) => s.legacyUsernames);
  const placeholders = allLegacyUsernames.map(() => '?').join(', ');
  const legacyCount = db
    .prepare(`SELECT COUNT(*) as cnt FROM users WHERE username IN (${placeholders})`)
    .get(...allLegacyUsernames).cnt;
  const canonicalCount = db
    .prepare("SELECT COUNT(*) as cnt FROM users WHERE username IN ('chembur', 'nahar', 'ghatkopar', 'store4') AND is_active = 1")
    .get().cnt;
  const storeCount = db
    .prepare("SELECT COUNT(*) as cnt FROM stores WHERE code IN ('CHA', 'NH', 'GKP', 'ST4')")
    .get().cnt;
  if (storeCount === 0) return;
  if (legacyCount === 0 && canonicalCount === storeCount) return;

  const findStoreByCode = db.prepare('SELECT id FROM stores WHERE code = ? LIMIT 1');
  const findUserByName = db.prepare('SELECT id FROM users WHERE username = ? LIMIT 1');
  const fkTargets = [
    ['bills', 'created_by_user_id'],
    ['bills', 'cancelled_by_user_id'],
    ['payment_transactions', 'user_id'],
    ['cancellation_requests', 'requested_by_user_id'],
    ['cancellation_requests', 'reviewed_by_user_id'],
    ['audit_logs', 'user_id'],
    ['user_sessions', 'user_id'],
    ['login_activity', 'user_id'],
    ['password_reset_requests', 'user_id'],
    ['password_reset_requests', 'issued_by_user_id'],
    ['feedbacks', 'submitted_by_user_id'],
    ['feedbacks', 'replied_by_user_id'],
    ['shift_closures', 'closed_by_user_id'],
    ['expenses', 'created_by_user_id']
  ];
  const passHash = hashPassword('admin123');

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const spec of storeAdminSpecs) {
      const storeRow = findStoreByCode.get(spec.code);
      if (!storeRow) continue;

      let targetUser = findUserByName.get(spec.username);
      if (!targetUser) {
        const promotable = spec.legacyUsernames.map((u) => findUserByName.get(u)).find(Boolean);
        if (promotable) {
          db.prepare(
            "UPDATE users SET username = ?, full_name = ?, password_hash = ?, role = 'store_admin', store_id = ?, is_active = 1, failed_login_attempts = 0, locked_until = NULL, must_change_password = 0 WHERE id = ?"
          ).run(spec.username, spec.fullName, passHash, storeRow.id, promotable.id);
          targetUser = { id: promotable.id };
        } else {
          const inserted = db
            .prepare(
              "INSERT INTO users (username, password_hash, full_name, role, store_id, is_active, must_change_password) VALUES (?, ?, ?, 'store_admin', ?, 1, 0)"
            )
            .run(spec.username, passHash, spec.fullName, storeRow.id);
          targetUser = { id: inserted.lastInsertRowid };
        }
      } else {
        db.prepare(
          "UPDATE users SET role = 'store_admin', store_id = ?, full_name = ?, password_hash = ?, is_active = 1, failed_login_attempts = 0, locked_until = NULL, must_change_password = 0 WHERE id = ?"
        ).run(storeRow.id, spec.fullName, passHash, targetUser.id);
      }

      for (const legacyName of spec.legacyUsernames) {
        const legacyUser = findUserByName.get(legacyName);
        if (!legacyUser || legacyUser.id === targetUser.id) continue;
        for (const [table, col] of fkTargets) {
          db.prepare(`UPDATE ${table} SET ${col} = ? WHERE ${col} = ?`).run(targetUser.id, legacyUser.id);
        }
        db.prepare('DELETE FROM users WHERE id = ?').run(legacyUser.id);
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function seedDatabase(db) {
  const storeCount = db.prepare('SELECT COUNT(*) as cnt FROM stores').get().cnt;
  if (storeCount > 0) return;

  // 1. Seed Initial Stores (dynamically extensible; no fixed limit)
  const insertStore = db.prepare(
    'INSERT INTO stores (code, name, address, phone, next_customer_seq, next_bill_seq) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const s1 = insertStore.run('CHA', 'Chembur', 'Main Market, Chembur', '9800110001', 125, 46).lastInsertRowid;
  const s2 = insertStore.run('NH', 'Nahar', 'Nahar Plaza, Sector 4', '9800110002', 12, 18).lastInsertRowid;
  const s3 = insertStore.run('GKP', 'Ghatkopar', 'Ghatkopar Main Road', '9800110003', 5, 8).lastInsertRowid;
  const s4 = insertStore.run('ST4', 'Store 4', 'Store 4 Branch', '9800110004', 4, 6).lastInsertRowid;

  // 2. Seed Users across all roles
  const insertUser = db.prepare(
    'INSERT INTO users (username, password_hash, full_name, role, store_id) VALUES (?, ?, ?, ?, ?)'
  );
  const superAdminId = insertUser.run('owner', hashPassword('owner123'), 'Super Admin (Owner)', 'super_admin', null).lastInsertRowid;
  const storeAdminPass = hashPassword('admin123');
  const chaAdminId = insertUser.run('chembur', storeAdminPass, 'Chembur Store Admin', 'store_admin', s1).lastInsertRowid;
  const nhAdminId = insertUser.run('nahar', storeAdminPass, 'Nahar Store Admin', 'store_admin', s2).lastInsertRowid;
  insertUser.run('ghatkopar', storeAdminPass, 'Ghatkopar Store Admin', 'store_admin', s3);
  insertUser.run('store4', storeAdminPass, 'Store 4 Admin', 'store_admin', s4);
  const workshopUserId = insertUser.run('workshop', hashPassword('work123'), 'Raju (Central Workshop)', 'workshop', null).lastInsertRowid;

  // 3. Seed Global Settings
  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  const defaultSettings = {
    max_discount_percent: '15',
    session_timeout_minutes: '30',
    price_list_mode: 'common', // 'common' | 'store_wise'
    cross_store_customers: 'true',
    wa_webhook_url: '',
    wa_template_pickup_bill:
      'Hello [Customer Name],\nThank you for visiting [Store Name] - Super Dry Cleaning Studio!\n\nBill Number: [Bill Number]\nTotal Amount: Rs. [Total Amount]\nPaid Now: Rs. [Paid Amount]\nBalance Due: Rs. [Balance Due]\nOrder Date: [Order Date]\nDelivery Date: [Delivery Date] (Evening)\n\nYour Clothes Details:\n[Clothes Details]',
    wa_template_in_process:
      'Hello [Customer Name],\nYour [Total Clothes] cloth(s) for Bill [Bill Number] from [Store Name] are now in cleaning at our workshop.\nDelivery Date: [Delivery Date] (Evening).',
    wa_template_ready:
      'Hello [Customer Name],\nGood news! Your [Total Clothes] cloth(s) for Bill [Bill Number] from [Store Name] are ready for evening delivery.\nBalance Due: Rs. [Balance Due]. Thank you!'
  };
  for (const [k, v] of Object.entries(defaultSettings)) {
    insertSetting.run(k, v);
  }

  // 4. Seed Services (2-day and 3-day turnaround per Blueprint Section 9 & 15)
  const insertService = db.prepare(
    'INSERT INTO services (name, turnaround_days, tag_material, base_price) VALUES (?, ?, ?, ?)'
  );
  const srvWash = insertService.run('Wash & Fold', 2, 'fabric_heat_seal', 90).lastInsertRowid;
  const srvDry = insertService.run('Dry Clean', 3, 'fabric_heat_seal', 180).lastInsertRowid;
  const srvIron = insertService.run('Steam Iron', 2, 'paper_counter', 45).lastInsertRowid;

  // 5. Catalog is initialized idempotently in initSchema

  // 6. Seed Customers & Sample Orders (Including Pooja's 4 tags and Raman's 2 tags from Section 3!)
  const insertCustomer = db.prepare(
    'INSERT INTO customers (customer_code, home_store_id, name, phone, address) VALUES (?, ?, ?, ?, ?)'
  );
  const poojaId = insertCustomer.run(formatCustomerId('CHA', 123), s1, 'Pooja Kapoor', '9876543210', '42 Rose Enclave, Chembur').lastInsertRowid;
  const ramanId = insertCustomer.run(formatCustomerId('CHA', 124), s1, 'Raman Malhotra', '9876543211', '18 Lake View, Chembur').lastInsertRowid;
  const meeraId = insertCustomer.run(formatCustomerId('NH', 11), s2, 'Meera Nair', '9811223344', '9B Nahar Green Park').lastInsertRowid;

  const todayMmdd = getMmdd(new Date());
  const todayDate = new Date().toISOString().slice(0, 10);
  const deliv2 = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  const deliv3 = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);

  const insertBill = db.prepare(`
    INSERT INTO bills (
      bill_number, store_id, customer_id, created_by_user_id,
      subtotal, discount_percent, discount_amount, total_amount, advance_paid, paid_amount,
      payment_mode, pickup_time, delivery_date, is_late_pickup,
      tags_printed, tags_scanned_count, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertItem = db.prepare(`
    INSERT INTO bill_items (
      bill_id, store_id, garment_id, barcode_value, garment_name, color,
      service_id, service_name, defects, brand, tag_material,
      original_price, price, tag_printed, tag_scanned, workflow_stage
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertPayment = db.prepare(
    'INSERT INTO payment_transactions (bill_id, store_id, user_id, amount, mode, kind) VALUES (?, ?, ?, ?, ?, ?)'
  );

  // Pooja's Order (CHA bill 45): 4 tags (Skirt white, Skirt red, Scarf yellow, Jeans blue)
  const poojaBillNo = formatBillNumber('CHA', todayMmdd, 45);
  const poojaBillId = insertBill.run(
    poojaBillNo, s1, poojaId, chaAdminId,
    660, 0, 0, 660, 300, 300, 'upi',
    `${todayDate}T14:15:00`, deliv3, 0,
    1, 4, 'in_workshop'
  ).lastInsertRowid;
  insertPayment.run(poojaBillId, s1, chaAdminId, 300, 'upi', 'advance');

  const poojaItems = [
    ['Skirt', 'White', srvDry, 'Dry Clean', 'Curry stain on hem', 'Zara', 'fabric_heat_seal', 180, 'washing'],
    ['Skirt', 'Red', srvDry, 'Dry Clean', 'Minor dust on pleat', 'Mango', 'fabric_heat_seal', 180, 'washing'],
    ['Scarf', 'Yellow', srvDry, 'Dry Clean', 'Delicate silk edge', 'Fabindia', 'fabric_heat_seal', 120, 'finishing'],
    ['Jeans', 'Blue', srvWash, 'Wash & Fold', 'Cuff wear', 'Levis', 'fabric_heat_seal', 180, 'sent_to_workshop']
  ];
  poojaItems.forEach((it, idx) => {
    const gid = formatGarmentId('CHA', todayMmdd, 45, idx + 1);
    insertItem.run(
      poojaBillId, s1, gid, gid, it[0], it[1], it[2], it[3], it[4], it[5], it[6], it[7], it[7], 1, 1, it[8]
    );
  });

  // Raman's Order (NH bill 17): 2 tags (Shirt white, Trouser black) - Ready at store!
  const ramanBillNo = formatBillNumber('NH', todayMmdd, 17);
  const ramanBillId = insertBill.run(
    ramanBillNo, s2, ramanId, nhAdminId,
    300, 0, 0, 300, 100, 100, 'cash',
    `${todayDate}T11:30:00`, deliv2, 0,
    1, 2, 'ready'
  ).lastInsertRowid;
  insertPayment.run(ramanBillId, s2, nhAdminId, 100, 'cash', 'advance');

  const ramanItems = [
    ['Shirt', 'White', srvDry, 'Dry Clean', 'Collar sweat mark', 'Raymond', 'fabric_heat_seal', 140, 'received_at_store'],
    ['Trouser', 'Black', srvDry, 'Dry Clean', 'None', 'Van Heusen', 'fabric_heat_seal', 160, 'received_at_store']
  ];
  ramanItems.forEach((it, idx) => {
    const gid = formatGarmentId('NH', todayMmdd, 17, idx + 1);
    insertItem.run(
      ramanBillId, s2, gid, gid, it[0], it[1], it[2], it[3], it[4], it[5], it[6], it[7], it[7], 1, 1, it[8]
    );
  });

  // Store 3 sample order (dispatched to store / in QC)
  const meeraBillNo = formatBillNumber('NH', todayMmdd, 16);
  const meeraBillId = insertBill.run(
    meeraBillNo, s2, meeraId, nhAdminId,
    380, 10, 38, 342, 342, 342, 'upi',
    `${todayDate}T16:45:00`, deliv3, 1,
    1, 1, 'in_workshop'
  ).lastInsertRowid;
  insertPayment.run(meeraBillId, s2, nhAdminId, 342, 'upi', 'advance');
  const meeraGid = formatGarmentId('NH', todayMmdd, 16, 1);
  insertItem.run(
    meeraBillId, s2, meeraGid, meeraGid, 'Suit (2-Piece)', 'Charcoal', srvDry, 'Dry Clean', 'Oil spot on lapel', 'Louis Philippe', 'fabric_heat_seal', 380, 380, 1, 1, 'dispatched_to_store'
  );

  // Sample Audit log entry
  db.prepare(
    `INSERT INTO audit_logs (store_id, user_id, action_type, entity_type, entity_id, old_value, new_value, reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(s1, superAdminId, 'SYSTEM_INIT', 'store', 'ALL', '', 'Multi-Store Active', 'Initial multi-store setup seeded');

  // Sample Workshop QC Re-process log
  db.prepare(
    `INSERT INTO audit_logs (store_id, user_id, action_type, entity_type, entity_id, old_value, new_value, reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(s2, workshopUserId, 'QC_REPROCESS', 'bill_item', meeraGid, 'quality_check', 'reprocess', 'Oil spot on lapel required extra spotting');
}

function seedInitialFeedbacksIfEmpty(db) {
  const existing = db.prepare('SELECT COUNT(*) as cnt FROM feedbacks').get().cnt;
  if (existing > 0) return;

  const stores = db.prepare('SELECT id, code FROM stores ORDER BY id ASC').all();
  if (stores.length === 0) return;

  const chaStore = stores.find((s) => s.code === 'CHA') || stores[0];
  const nhStore = stores.find((s) => s.code === 'NH') || stores[0];
  const ccStore = stores.find((s) => s.code === 'GKP' || s.code === 'ST3' || s.code === 'CC') || stores[0];

  const ownerUser = db.prepare("SELECT id FROM users WHERE role = 'super_admin' LIMIT 1").get();
  const chaUser = db.prepare("SELECT id FROM users WHERE store_id = ? LIMIT 1").get(chaStore.id) || ownerUser;
  const nhUser = db.prepare("SELECT id FROM users WHERE store_id = ? LIMIT 1").get(nhStore.id) || ownerUser;
  const wsUser = db.prepare("SELECT id FROM users WHERE role = 'workshop' LIMIT 1").get() || ownerUser;

  const poojaCust = db.prepare('SELECT id FROM customers WHERE home_store_id = ? ORDER BY id ASC LIMIT 1').get(chaStore.id);
  const nhCust = db.prepare('SELECT id FROM customers WHERE home_store_id = ? ORDER BY id ASC LIMIT 1').get(nhStore.id);

  const poojaBill = poojaCust
    ? db.prepare('SELECT id FROM bills WHERE customer_id = ? ORDER BY id ASC LIMIT 1').get(poojaCust.id)
    : db.prepare('SELECT id FROM bills WHERE store_id = ? ORDER BY id ASC LIMIT 1').get(chaStore.id);
  const nhBill = nhCust
    ? db.prepare('SELECT id FROM bills WHERE customer_id = ? ORDER BY id ASC LIMIT 1').get(nhCust.id)
    : db.prepare('SELECT id FROM bills WHERE store_id = ? ORDER BY id ASC LIMIT 1').get(nhStore.id);

  const poojaItem = poojaBill
    ? db.prepare('SELECT id FROM bill_items WHERE bill_id = ? ORDER BY id ASC LIMIT 1').get(poojaBill.id)
    : null;
  const nhItem = nhBill
    ? db.prepare('SELECT id FROM bill_items WHERE bill_id = ? ORDER BY id ASC LIMIT 1').get(nhBill.id)
    : null;

  const ins = db.prepare(`
    INSERT INTO feedbacks (
      store_id, customer_id, bill_id, garment_item_id, submitted_by_user_id,
      feedback_type, source_panel, rating, product_name, subject, message, status,
      admin_reply, replied_by_user_id, replied_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  ins.run(
    chaStore.id,
    poojaCust?.id || null,
    poojaBill?.id || null,
    poojaItem?.id || null,
    chaUser?.id || null,
    'garment_care',
    'whatsapp',
    5,
    'Skirt (White) — Dry Clean',
    'Excellent stain removal & pleats finish',
    'Customer praised complete curry stain removal on white skirt without fabric dullness and crisp finishing.',
    'resolved',
    'Shared appreciation with Chembur counter & workshop finishing team.',
    ownerUser?.id || null,
    new Date().toISOString().slice(0, 19).replace('T', ' ')
  );

  ins.run(
    chaStore.id,
    poojaCust?.id || null,
    poojaBill?.id || null,
    null,
    chaUser?.id || null,
    'complaint',
    'customer_walkin',
    2,
    'Delivery & Packaging',
    '4 PM late pickup rule confusion on urgent order',
    'Customer expected next-day evening delivery after dropping garments at 4:40 PM. Asked for clearer SMS/WhatsApp cutoff reminder.',
    'open',
    '',
    null,
    null
  );

  ins.run(
    nhStore.id,
    nhCust?.id || null,
    nhBill?.id || null,
    nhItem?.id || null,
    nhUser?.id || null,
    'product_quality',
    'store_admin',
    5,
    'Special Packing & Hanger Top-Up',
    'Premium hanger & dust cover quality appreciated',
    'Customer loved the heavy-duty suit hanger and breathable garment cover add-on; requested same packing on future orders.',
    'open',
    '',
    null,
    null
  );

  ins.run(
    nhStore.id,
    nhCust?.id || null,
    nhBill?.id || null,
    null,
    wsUser?.id || null,
    'workshop_qc',
    'workshop',
    3,
    'Fabric Heat-Seal Tag & Spotting Solvent',
    'Satin/silk labels need lower heat press setting',
    'Workshop QC noticed heat-seal barcode tags on delicate silk blends require low-temp press mode to avoid shine marks.',
    'in_review',
    'Reviewing temperature preset & delicate tag instruction with workshop lead.',
    ownerUser?.id || null,
    new Date().toISOString().slice(0, 19).replace('T', ' ')
  );

  ins.run(
    ccStore.id,
    null,
    null,
    null,
    chaUser?.id || null,
    'delivery_pickup',
    'store_admin',
    4,
    'Evening Rider Delivery Slot',
    'Punctual evening doorstep delivery',
    'On-time evening slot delivery and smooth UPI QR balance collection reported by multiple walk-in customers.',
    'open',
    '',
    null,
    null
  );
}

function seedInitialRidersIfEmpty(db) {
  const existing = db.prepare('SELECT COUNT(*) as cnt FROM riders').get().cnt;
  if (existing > 0) return;

  const stores = db.prepare('SELECT id, code FROM stores WHERE is_active = 1 ORDER BY id ASC').all();
  if (stores.length === 0) return;

  const ins = db.prepare('INSERT OR IGNORE INTO riders (store_id, name, phone, vehicle_no, is_active) VALUES (?, ?, ?, ?, 1)');
  const defaults = [
    ['Ramesh', '9811001101', 'MH-03-DC-101'],
    ['Sanjay', '9811001102', 'MH-03-DC-102'],
    ['Imran', '9811001103', 'MH-03-DC-103'],
    ['Vikram', '9811001104', 'MH-03-DC-104']
  ];
  for (const st of stores) {
    for (const [name, phone, vehicle] of defaults) {
      ins.run(st.id, name, phone, vehicle);
    }
  }
}

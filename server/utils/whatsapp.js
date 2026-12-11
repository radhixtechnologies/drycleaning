/**
 * WhatsApp Notification Engine (Blueprint Section 8).
 * Generates customizable messages for:
 *  1. pickup_bill (Bill + all garment tag details)
 *  2. in_process  (Sent to workshop)
 *  3. ready       (Received at store & ready for evening delivery)
 * Logs every notification in SQLite and optionally dispatches to a configured Webhook URL.
 */

const FRIENDLY_ALIASES = {
  'customer name': 'customer_name',
  'customer id': 'customer_id',
  'store name': 'store_name',
  'store code': 'store_code',
  'bill number': 'bill_no',
  'total amount': 'total_amount',
  'paid now': 'advance_paid',
  'paid amount': 'advance_paid',
  'advance paid': 'advance_paid',
  'balance due': 'balance_due',
  'order date': 'order_date',
  'delivery date': 'delivery_date',
  'total clothes': 'item_count',
  'clothes details': 'tag_details',
  'garment details': 'tag_details'
};

export function renderTemplate(template, vars) {
  return String(template || '')
    .replace(/\{\{(\w+)\}\}/g, (_, key) =>
      vars[key] !== undefined && vars[key] !== null ? String(vars[key]) : ''
    )
    .replace(/\[([^\]]+)\]/g, (full, label) => {
      const mapped = FRIENDLY_ALIASES[String(label || '').trim().toLowerCase()];
      if (!mapped) return full;
      return vars[mapped] !== undefined && vars[mapped] !== null ? String(vars[mapped]) : '';
    });
}

export function buildTagDetailsBlock(items, storeName, orderDate, deliveryDate) {
  return items
    .map(
      (item, idx) =>
        `${idx + 1}. ${item.garment_name} (${item.color}) - ${item.service_name} | Rs.${Number(item.price).toFixed(2)}\n` +
        `   Tag: ${item.garment_id} | Note: ${item.defects || 'None'}`
    )
    .join('\n');
}

export function queueWhatsAppMessage(db, { billId = null, customer, store, type, items = [], bill = null }) {
  const templateRow = db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .get(`wa_template_${type}`);

  const defaults = {
    pickup_bill:
      'Hello [Customer Name],\n' +
      'Thank you for visiting [Store Name] - Super Dry Cleaning Studio!\n\n' +
      'Bill Number: [Bill Number]\n' +
      'Total Amount: Rs. [Total Amount]\n' +
      'Paid Now: Rs. [Paid Amount]\n' +
      'Balance Due: Rs. [Balance Due]\n' +
      'Order Date: [Order Date]\n' +
      'Delivery Date: [Delivery Date] (Evening)\n\n' +
      'Your Clothes Details:\n[Clothes Details]',
    in_process:
      'Hello [Customer Name],\n' +
      'Your [Total Clothes] cloth(s) for Bill [Bill Number] from [Store Name] are now in cleaning at our workshop.\n' +
      'Delivery Date: [Delivery Date] (Evening).',
    ready:
      'Hello [Customer Name],\n' +
      'Good news! Your [Total Clothes] cloth(s) for Bill [Bill Number] from [Store Name] are ready for evening delivery.\n' +
      'Balance Due: Rs. [Balance Due]. Thank you!'
  };

  const template = templateRow?.value || defaults[type] || '';
  const orderDate = bill ? String(bill.created_at).slice(0, 10) : '';
  const deliveryDate = bill ? bill.delivery_date : '';
  const balanceDue = bill ? Math.max(0, Number(bill.total_amount) - Number(bill.paid_amount)).toFixed(2) : '0.00';

  const tagDetails =
    items.length > 0 && bill
      ? buildTagDetailsBlock(items, store.name, orderDate, deliveryDate)
      : '';

  const message = renderTemplate(template, {
    customer_name: customer.name,
    customer_id: customer.customer_code,
    store_name: store.name,
    store_code: store.code,
    bill_no: bill?.bill_number || '',
    total_amount: bill ? Number(bill.total_amount).toFixed(2) : '0.00',
    advance_paid: bill ? Number(bill.advance_paid).toFixed(2) : '0.00',
    balance_due: balanceDue,
    order_date: orderDate,
    delivery_date: deliveryDate,
    item_count: items.length,
    tag_details: tagDetails
  });

  const cleanPhone = String(customer.phone || '').replace(/\D/g, '');
  const waPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
  const waLink = `https://wa.me/${waPhone}?text=${encodeURIComponent(message)}`;

  const result = db
    .prepare(
      `INSERT INTO whatsapp_logs (bill_id, store_id, customer_id, phone, message_type, message_body, wa_link, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(billId, store.id, customer.id, customer.phone, type, message, waLink, 'queued');

  // Optional webhook dispatch (non-blocking if configured)
  const webhookRow = db.prepare('SELECT value FROM settings WHERE key = ?').get('wa_webhook_url');
  if (webhookRow?.value && webhookRow.value.startsWith('http')) {
    fetch(webhookRow.value, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: waPhone,
        messageType: type,
        message,
        billNo: bill?.bill_number,
        storeCode: store.code
      })
    })
      .then((res) => {
        if (res.ok) {
          db.prepare('UPDATE whatsapp_logs SET status = ? WHERE id = ?').run('sent_webhook', result.lastInsertRowid);
        }
      })
      .catch(() => {
        // Keep status as 'queued' so staff can still click wa.me link
      });
  }

  return {
    id: result.lastInsertRowid,
    type,
    phone: customer.phone,
    message,
    waLink,
    status: 'queued'
  };
}

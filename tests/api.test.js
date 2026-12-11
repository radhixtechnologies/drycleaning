import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from '../server/index.js';
import { getTimeBoundedDateOptions } from '../src/api.js';

let server;
let baseUrl;
let dbRef;

async function req(path, { method = 'GET', token = null, body = null } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

before(async () => {
  const { app, db } = createApp(':memory:');
  dbRef = db;
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  dbRef.close();
});

describe('Superdrycleaners Multi-Store Blueprint & Security E2E Rules', () => {
  let ownerToken;
  let chambulToken;
  let workshopToken;
  let testCustomerId;
  let testBillId;
  let item1;
  let item2;

  it('logs in across Super Admin, Store Admin, and Workshop roles (no delivery panel role)', async () => {
    const ownerRes = await req('/api/auth/login', { method: 'POST', body: { username: 'owner', password: 'owner123' } });
    assert.equal(ownerRes.status, 200);
    ownerToken = ownerRes.data.token;

    const chaRes = await req('/api/auth/login', { method: 'POST', body: { username: 'chembur', password: 'admin123' } });
    assert.equal(chaRes.status, 200);
    chambulToken = chaRes.data.token;

    const workRes = await req('/api/auth/login', { method: 'POST', body: { username: 'workshop', password: 'work123' } });
    assert.equal(workRes.status, 200);
    workshopToken = workRes.data.token;

    const badRoleRes = await req('/api/admin/users', {
      method: 'POST',
      token: ownerToken,
      body: { username: 'del_test', password: 'password123', full_name: 'Del Test', role: 'delivery', store_id: 1 }
    });
    assert.equal(badRoleRes.status, 400);
  });

  it('enforces role isolation (Store Admin cannot access Super Admin dashboard)', async () => {
    const res = await req('/api/admin/dashboard', { token: chambulToken });
    assert.equal(res.status, 403);

    const okRes = await req('/api/admin/dashboard', { token: ownerToken });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.data.last7DaysRevenue.length, 7);
    assert.equal(okRes.data.storeMetrics.length, 4);
  });

  it('requires mandatory customer address and generates store-prefixed Customer ID', async () => {
    const bad = await req('/api/store/customers', {
      method: 'POST',
      token: chambulToken,
      body: { name: 'Sita Devi', phone: '9988776655', address: '   ' }
    });
    assert.equal(bad.status, 400);

    const good = await req('/api/store/customers', {
      method: 'POST',
      token: chambulToken,
      body: { name: 'Sita Devi', phone: '9988776655', address: '14 Lotus Colony, Chambul' }
    });
    assert.equal(good.status, 201);
    assert.match(good.data.customer.customer_code, /^CHA-\d{6}$/);
    testCustomerId = good.data.customer.id;

    // Duplicate mobile number (even with +91 or spaces) must be blocked
    const checkDup = await req('/api/store/customers/check-phone?phone=%2B91%2099887-76655', { token: chambulToken });
    assert.equal(checkDup.status, 200);
    assert.equal(checkDup.data.exists, true);
    assert.equal(checkDup.data.customer.id, testCustomerId);

    const dupCreate = await req('/api/store/customers', {
      method: 'POST',
      token: chambulToken,
      body: { name: 'Sita Duplicate', phone: '+91 99887-76655', address: 'Another Street' }
    });
    assert.equal(dupCreate.status, 409);
  });

  it('enforces discount limit, 4 PM +1 day delivery rule, and generates separate unique Garment IDs', async () => {
    const boot = await req('/api/store/bootstrap', { token: chambulToken });
    const dryCleanId = boot.data.services.find((s) => s.turnaround_days === 3).id;

    // Exceeding 15% discount limit fails
    const overDisc = await req('/api/store/bills', {
      method: 'POST',
      token: chambulToken,
      body: {
        customerId: testCustomerId,
        discountPercent: 25,
        items: [{ garment_name: 'Skirt', color: 'White', service_id: dryCleanId, price: 180 }]
      }
    });
    assert.equal(overDisc.status, 400);

    // Negative discount or negative advance fails
    const negDisc = await req('/api/store/bills', {
      method: 'POST',
      token: chambulToken,
      body: {
        customerId: testCustomerId,
        discountPercent: -10,
        items: [{ garment_name: 'Skirt', color: 'White', service_id: dryCleanId, price: 180 }]
      }
    });
    assert.equal(negDisc.status, 400);

    const negAdv = await req('/api/store/bills', {
      method: 'POST',
      token: chambulToken,
      body: {
        customerId: testCustomerId,
        advancePaid: -50,
        items: [{ garment_name: 'Skirt', color: 'White', service_id: dryCleanId, price: 180 }]
      }
    });
    assert.equal(negAdv.status, 400);

    // Pickup at 5:00 PM (17:00) on 2026-12-01 with 3-day Dry Clean -> +1 late day = 4 days -> 2026-12-05
    const lateBill = await req('/api/store/bills', {
      method: 'POST',
      token: chambulToken,
      body: {
        customerId: testCustomerId,
        discountPercent: 10,
        advancePaid: 100,
        paymentMode: 'upi',
        pickupTime: '2026-12-01T17:00:00',
        items: [
          { garment_name: 'Skirt', color: 'White', service_id: dryCleanId, price: 180, defects: 'Curry stain', top_ups: 'Hanger' },
          { garment_name: 'Skirt', color: 'Red', service_id: dryCleanId, price: 180, defects: 'Hem fray' }
        ]
      }
    });
    assert.equal(lateBill.status, 201);
    assert.equal(lateBill.data.bill.status, 'tags_pending');
    assert.equal(lateBill.data.deliveryInfo.isLatePickup, true);
    assert.equal(lateBill.data.deliveryInfo.totalDays, 4);
    assert.equal(lateBill.data.bill.delivery_date, '2026-12-05');
    assert.equal(lateBill.data.bill.items.length, 2);

    item1 = lateBill.data.bill.items[0];
    item2 = lateBill.data.bill.items[1];
    assert.notEqual(item1.garment_id, item2.garment_id);
    assert.match(item1.garment_id, /^CHA-1201-\d{5}-01$/);
    assert.match(item2.garment_id, /^CHA-1201-\d{5}-02$/);
    testBillId = lateBill.data.bill.id;
  });

  it('blocks closing or sending garments until all tags are printed and scanned', async () => {
    const blocked = await req('/api/store/scan', {
      method: 'POST',
      token: chambulToken,
      body: { barcode: item1.garment_id, action: 'sent_to_workshop' }
    });
    assert.equal(blocked.status, 400);

    const printed = await req(`/api/store/bills/${testBillId}/print-tags`, { method: 'POST', token: chambulToken });
    assert.equal(printed.status, 200);

    const scan1 = await req(`/api/store/bills/${testBillId}/scan-tag`, {
      method: 'POST',
      token: chambulToken,
      body: { barcode: item1.garment_id }
    });
    assert.equal(scan1.status, 200);
    assert.equal(scan1.data.allScanned, false);

    const scan2 = await req(`/api/store/bills/${testBillId}/scan-tag`, {
      method: 'POST',
      token: chambulToken,
      body: { barcode: item2.garment_id }
    });
    assert.equal(scan2.status, 200);
    assert.equal(scan2.data.allScanned, true);
    assert.equal(scan2.data.bill.status, 'active');
    assert.equal(scan2.data.whatsappMessage.type, 'pickup_bill');
    assert.match(scan2.data.whatsappMessage.message, new RegExp(item1.garment_id));
  });

  it('strictly enforces Increase-Only Price Rule and logs attempts in Audit Log', async () => {
    // Decrease must fail
    const dec = await req(`/api/store/items/${item1.id}/price`, {
      method: 'PATCH',
      token: chambulToken,
      body: { newPrice: 120, reason: 'Try discount' }
    });
    assert.equal(dec.status, 400);

    // Increase without reason must fail
    const noReason = await req(`/api/store/items/${item1.id}/price`, {
      method: 'PATCH',
      token: chambulToken,
      body: { newPrice: 230, reason: '' }
    });
    assert.equal(noReason.status, 400);

    // Increase with reason must succeed and update bill total
    const inc = await req(`/api/store/items/${item1.id}/price`, {
      method: 'PATCH',
      token: chambulToken,
      body: { newPrice: 230, reason: 'Extra curry stain chemical treatment' }
    });
    assert.equal(inc.status, 200);
    assert.equal(inc.data.item.price, 230);
    assert.equal(inc.data.bill.subtotal, 410);
  });

  it('runs end-to-end workshop scanning, QC reprocess, store return, and evening delivery', async () => {
    // Store sends both items to workshop
    const send1 = await req('/api/store/scan', {
      method: 'POST',
      token: chambulToken,
      body: { barcode: item1.garment_id, action: 'sent_to_workshop' }
    });
    assert.equal(send1.status, 200);
    assert.equal(send1.data.whatsappMessage.type, 'in_process');

    const send2 = await req('/api/store/scan', {
      method: 'POST',
      token: chambulToken,
      body: { barcode: item2.garment_id, action: 'sent_to_workshop' }
    });
    assert.equal(send2.status, 200);

    // Workshop QC reject & re-process on item1
    const rej = await req('/api/workshop/scan', {
      method: 'POST',
      token: workshopToken,
      body: { barcode: item1.garment_id, nextStage: 'reprocess', qcNote: 'Faint curry shadow remained' }
    });
    assert.equal(rej.status, 200);
    assert.equal(rej.data.item.reprocess_count, 1);

    // Workshop dispatches both back to store
    await req('/api/workshop/scan', { method: 'POST', token: workshopToken, body: { barcode: item1.garment_id, nextStage: 'dispatched_to_store' } });
    await req('/api/workshop/scan', { method: 'POST', token: workshopToken, body: { barcode: item2.garment_id, nextStage: 'dispatched_to_store' } });

    // Store receives both back -> Ready WhatsApp triggered on last item
    const recv1 = await req('/api/store/scan', {
      method: 'POST',
      token: chambulToken,
      body: { barcode: item1.garment_id, action: 'received_at_store' }
    });
    assert.equal(recv1.status, 200);
    assert.equal(recv1.data.whatsappMessage, null);

    const recv2 = await req('/api/store/scan', {
      method: 'POST',
      token: chambulToken,
      body: { barcode: item2.garment_id, action: 'received_at_store' }
    });
    assert.equal(recv2.status, 200);
    assert.equal(recv2.data.whatsappMessage.type, 'ready');
    assert.equal(recv2.data.bill.status, 'ready');

    // Store assigns in-house rider and settles remaining payment for evening delivery
    const riderRes = await req(`/api/store/bills/${testBillId}/rider`, {
      method: 'PATCH',
      token: chambulToken,
      body: { rider: 'Ramesh' }
    });
    assert.equal(riderRes.status, 200);
    assert.equal(riderRes.data.bill.delivery_rider, 'Ramesh');

    const delivAll = await req(`/api/store/bills/${testBillId}/deliver-all`, {
      method: 'POST',
      token: chambulToken,
      body: { paymentAmount: 269, paymentMode: 'upi' }
    });
    assert.equal(delivAll.status, 200);
    assert.equal(delivAll.data.bill.status, 'delivered');

    // Verify customer order summary stats
    const custSummary = await req(`/api/store/customers/${testCustomerId}`, { token: chambulToken });
    assert.equal(custSummary.status, 200);
    assert.equal(custSummary.data.stats.totalBills, 1);
    assert.equal(custSummary.data.stats.pendingBills, 0);
  });

  it('requires Super Admin approval for bill cancellation / refund', async () => {
    const newBill = await req('/api/store/bills', {
      method: 'POST',
      token: chambulToken,
      body: {
        customerId: testCustomerId,
        advancePaid: 20,
        items: [{ garment_name: 'Scarf', color: 'Yellow', service_id: 3, price: 45 }]
      }
    });
    assert.equal(newBill.status, 201);

    const cancelReq = await req(`/api/store/bills/${newBill.data.bill.id}/cancellation-request`, {
      method: 'POST',
      token: chambulToken,
      body: { requestType: 'refund', reason: 'Wrong garment entered by mistake', refundAmount: 20 }
    });
    assert.equal(cancelReq.status, 201);

    const approve = await req(`/api/admin/cancellations/${cancelReq.data.request.id}/review`, {
      method: 'POST',
      token: ownerToken,
      body: { decision: 'approved', reviewNote: 'Verified mistake with counter staff' }
    });
    assert.equal(approve.status, 200);

    const cancelDrawer = await req('/api/admin/cancellations', { token: ownerToken });
    assert.equal(cancelDrawer.status, 200);
    assert.ok(Array.isArray(cancelDrawer.data.storeSummary));
    assert.ok(Array.isArray(cancelDrawer.data.refundTransactions));
    assert.ok(Array.isArray(cancelDrawer.data.cancelledOrRefundedBills));
    const chaSummary = cancelDrawer.data.storeSummary.find((s) => s.store_code === 'CHA');
    assert.ok(chaSummary && chaSummary.refunded_total >= 20);
    const reqEntry = cancelDrawer.data.requests.find((r) => r.id === cancelReq.data.request.id);
    assert.ok(reqEntry && Array.isArray(reqEntry.payments) && reqEntry.payments.some((p) => p.kind === 'refund'));
  });

  it('supports unlimited dynamic stores, store deactivation, and historical preservation', async () => {
    // Super Admin adds a 5th store dynamically
    const createStore = await req('/api/admin/stores', {
      method: 'POST',
      token: ownerToken,
      body: { code: 'MUM', name: 'Mumbai Flagship', address: 'Bandra West', phone: '9820001122' }
    });
    assert.equal(createStore.status, 201);
    const mumStoreId = createStore.data.store.id;

    // Assign a new Store Admin to MUM
    const createEmp = await req('/api/admin/users', {
      method: 'POST',
      token: ownerToken,
      body: {
        username: 'mumbai_admin',
        password: 'password123',
        full_name: 'Rohan Mumbai',
        role: 'store_admin',
        store_id: mumStoreId
      }
    });
    assert.equal(createEmp.status, 201);

    const mumLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { username: 'mumbai_admin', password: 'password123' }
    });
    assert.equal(mumLogin.status, 200);
    const mumToken = mumLogin.data.token;

    // Create customer in new dynamic store -> MUM-000001
    const mumCust = await req('/api/store/customers', {
      method: 'POST',
      token: mumToken,
      body: { name: 'Kabir Mehta', phone: '9820112233', address: 'Pali Hill, Mumbai' }
    });
    assert.equal(mumCust.status, 201);
    assert.equal(mumCust.data.customer.customer_code, 'MUM-000001');

    // Dashboard reflects 5 configured stores dynamically
    const dash = await req('/api/admin/dashboard', { token: ownerToken });
    assert.equal(dash.status, 200);
    assert.equal(dash.data.storeMetrics.length, 5);
    assert.equal(dash.data.summary.activeStoreCount, 5);

    // Deactivate MUM store -> Store Admin blocked, Super Admin still sees historical data
    const deact = await req(`/api/admin/stores/${mumStoreId}`, {
      method: 'PATCH',
      token: ownerToken,
      body: { is_active: 0 }
    });
    assert.equal(deact.status, 200);

    const blockedMe = await req('/api/auth/me', { token: mumToken });
    assert.equal(blockedMe.status, 403);

    const dashAfter = await req('/api/admin/dashboard', { token: ownerToken });
    assert.equal(dashAfter.data.summary.activeStoreCount, 4);
    assert.equal(dashAfter.data.summary.totalStoreCount, 5);

    // Deleting a store with customers requires force=true, then deletes cleanly
    const delWarn = await req(`/api/admin/stores/${mumStoreId}`, { method: 'DELETE', token: ownerToken });
    assert.equal(delWarn.status, 409);
    assert.equal(delWarn.data.requiresForce, true);

    const delForce = await req(`/api/admin/stores/${mumStoreId}?force=true`, { method: 'DELETE', token: ownerToken });
    assert.equal(delForce.status, 200);
    assert.equal(delForce.data.deletedCode, 'MUM');
  });

  it('enforces failed login lockout, secure password reset code, session logout, and activity logging', async () => {
    // 5 failed attempts on nahar lock the account
    for (let i = 0; i < 4; i++) {
      const fail = await req('/api/auth/login', {
        method: 'POST',
        body: { username: 'nahar', password: 'wrongpassword' }
      });
      assert.equal(fail.status, 401);
    }
    const locked = await req('/api/auth/login', {
      method: 'POST',
      body: { username: 'nahar', password: 'wrongpassword' }
    });
    assert.equal(locked.status, 429);

    // User requests password reset
    const forgot = await req('/api/auth/forgot-password', {
      method: 'POST',
      body: { username: 'nahar', note: 'Locked out and forgot password' }
    });
    assert.equal(forgot.status, 200);

    // Find nahar user ID & issue one-time reset code as Super Admin
    const usersRes = await req('/api/admin/users', { token: ownerToken });
    const naharUser = usersRes.data.users.find((u) => u.username === 'nahar');
    const issueRes = await req(`/api/admin/users/${naharUser.id}/reset-password`, {
      method: 'POST',
      token: ownerToken,
      body: { mode: 'code' }
    });
    assert.equal(issueRes.status, 200);
    assert.ok(issueRes.data.resetCode);

    // Complete password reset using one-time code
    const completeReset = await req('/api/auth/reset-password', {
      method: 'POST',
      body: { username: 'nahar', resetCode: issueRes.data.resetCode, newPassword: 'newSecurePassword99' }
    });
    assert.equal(completeReset.status, 200);

    // Login with new password succeeds, restore shared password, & logout revokes token
    const newLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { username: 'nahar', password: 'newSecurePassword99' }
    });
    assert.equal(newLogin.status, 200);
    const naharToken = newLogin.data.token;

    const restorePwRes = await req('/api/auth/change-password', {
      method: 'POST',
      token: naharToken,
      body: { currentPassword: 'newSecurePassword99', newPassword: 'admin123' }
    });
    assert.equal(restorePwRes.status, 200);

    const logoutRes = await req('/api/auth/logout', { method: 'POST', token: naharToken });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await req('/api/auth/me', { token: naharToken });
    assert.equal(afterLogout.status, 401);

    // Security logs captured failed, locked, reset, login_success, and logout events
    const secLogs = await req('/api/admin/security-logs', { token: ownerToken });
    assert.equal(secLogs.status, 200);
    const events = secLogs.data.loginActivity.map((e) => e.event_type);
    assert.ok(events.includes('login_failed'));
    assert.ok(events.includes('login_locked'));
    assert.ok(events.includes('password_reset_completed'));
    assert.ok(events.includes('logout'));
  });

  it('logs in chembur/admin123 to Chembur store, expands quantity, sends WhatsApp/workshop status, and performs 2-bill partial split', async () => {
    const adminLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { username: 'chembur', password: 'admin123' }
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.data.user.role, 'store_admin');
    assert.equal(adminLogin.data.user.store_code, 'CHA');
    assert.match(adminLogin.data.user.store_name, /Chembur/i);
    const adminToken = adminLogin.data.token;

    const boot = await req('/api/store/bootstrap', { token: adminToken });
    const washFoldId = boot.data.services.find((s) => s.name === 'Wash & Fold').id;

    // Create 10 clothes at Rs.100 each using quantity: 10 -> expands to 10 individual items
    const cust = await req('/api/store/customers', {
      method: 'POST',
      token: adminToken,
      body: { name: 'Rohit Sharma', phone: '9820011223', address: '10 Chembur Naka' }
    });
    assert.equal(cust.status, 201);

    const bulkBill = await req('/api/store/bills', {
      method: 'POST',
      token: adminToken,
      body: {
        customerId: cust.data.customer.id,
        items: [{ garment_name: 'Shirt', color: 'White', service_id: washFoldId, price: 100, quantity: 10 }]
      }
    });
    assert.equal(bulkBill.status, 201);
    assert.equal(bulkBill.data.bill.total_amount, 1000);
    assert.equal(bulkBill.data.bill.items.length, 10);

    // Send WhatsApp Bill & mark Workshop Status
    const waSend = await req(`/api/store/bills/${bulkBill.data.bill.id}/send-whatsapp`, {
      method: 'POST',
      token: adminToken,
      body: {}
    });
    assert.equal(waSend.status, 200);
    assert.equal(waSend.data.ok, true);

    const wsStatus = await req(`/api/store/bills/${bulkBill.data.bill.id}/workshop-status`, {
      method: 'POST',
      token: adminToken,
      body: { action: 'sent_to_workshop' }
    });
    assert.equal(wsStatus.status, 200);
    assert.equal(wsStatus.data.bill.status, 'in_workshop');

    // Partial Bill Split: remove 1 Shirt (Rs.100) -> Bill 1 = Rs.900 (9 pcs), Bill 2 = Rs.100 (1 pc)
    const itemToRemove = bulkBill.data.bill.items[0];
    const splitRes = await req(`/api/store/bills/${bulkBill.data.bill.id}/partial-split`, {
      method: 'POST',
      token: adminToken,
      body: { itemIds: [itemToRemove.id], reason: 'Customer took 1 shirt back' }
    });
    assert.equal(splitRes.status, 200);
    assert.equal(splitRes.data.originalBill.total_amount, 900);
    assert.equal(splitRes.data.originalBill.items.length, 9);
    assert.equal(splitRes.data.originalBill.customer_name, 'Rohit Sharma');
    assert.equal(splitRes.data.partialBill.total_amount, 100);
    assert.equal(splitRes.data.partialBill.items.length, 1);
    assert.match(splitRes.data.partialBill.bill_number, /-P1$/);
  });

  it('captures customer, product, delivery, and workshop feedbacks and supports Super Admin review', async () => {
    // Store Admin submits product quality & customer feedback
    const storeFb = await req('/api/store/feedbacks', {
      method: 'POST',
      token: chambulToken,
      body: {
        customerId: testCustomerId,
        billId: testBillId,
        feedbackType: 'product_quality',
        sourcePanel: 'store_admin',
        rating: 4,
        productName: 'Special Packing & Hanger Top-Up',
        subject: 'Strong hanger & clean poly wrap',
        message: 'Customer liked the special packing on delivered suit.'
      }
    });
    assert.equal(storeFb.status, 201);
    assert.equal(storeFb.data.feedback.store_code, 'CHA');

    // Workshop submits garment QC feedback by barcode
    const wsFb = await req('/api/workshop/feedbacks', {
      method: 'POST',
      token: workshopToken,
      body: {
        barcode: item1.garment_id,
        feedbackType: 'workshop_qc',
        rating: 3,
        productName: 'Fabric Heat-Seal Tag',
        subject: 'Delicate press check',
        message: 'Recommended mild steam cycle for delicate trim.'
      }
    });
    assert.equal(wsFb.status, 201);
    assert.equal(wsFb.data.feedback.garment_id, item1.garment_id);

    // Role isolation: Store Admin cannot access all-store admin feedbacks
    const denied = await req('/api/admin/feedbacks', { token: chambulToken });
    assert.equal(denied.status, 403);

    // Super Admin fetches all feedbacks + summary + store breakdown
    const allFb = await req('/api/admin/feedbacks', { token: ownerToken });
    assert.equal(allFb.status, 200);
    assert.ok(allFb.data.feedbacks.length >= 2);
    assert.ok(Array.isArray(allFb.data.storeSummary));
    assert.ok(allFb.data.summary.typeBreakdown.some((t) => t.feedback_type === 'product_quality' && t.count >= 1));

    // Super Admin responds and resolves feedback
    const resolveRes = await req(`/api/admin/feedbacks/${storeFb.data.feedback.id}`, {
      method: 'PATCH',
      token: ownerToken,
      body: { status: 'resolved', adminReply: 'Thanked customer and noted packing preference.' }
    });
    assert.equal(resolveRes.status, 200);
    assert.equal(resolveRes.data.feedback.status, 'resolved');
    assert.equal(resolveRes.data.feedback.admin_reply, 'Thanked customer and noted packing preference.');
  });

  it('supports complete Super Admin backend: services, catalog, store pricing, customer edit, backup, direct bill cancel, session revoke & diagnostics', async () => {
    // 1. System status & daily reports summary + JSON backup
    const sysRes = await req('/api/admin/system-status', { token: ownerToken });
    assert.equal(sysRes.status, 200);
    assert.equal(sysRes.data.ok, true);
    assert.ok(sysRes.data.counts.stores >= 4);

    const repRes = await req('/api/admin/reports', { token: ownerToken });
    assert.equal(repRes.status, 200);
    assert.ok(repRes.data.summary && typeof repRes.data.summary.netCollection === 'number');

    const backupRes = await req('/api/admin/backup', { token: ownerToken });
    assert.equal(backupRes.status, 200);
    assert.ok(Array.isArray(backupRes.data.stores) && Array.isArray(backupRes.data.bills));
    assert.ok(backupRes.data.users.every((u) => !('password_hash' in u)));

    // 2. Service creation, catalog CRUD & store-wise pricing
    const addSrv = await req('/api/admin/services', {
      method: 'POST',
      token: ownerToken,
      body: { name: 'Express Stain Care', turnaround_days: 2, tag_material: 'fabric_heat_seal', base_price: 210 }
    });
    assert.equal(addSrv.status, 201);

    const addCat = await req('/api/admin/catalog', {
      method: 'POST',
      token: ownerToken,
      body: { name: 'Tuxedo', category: 'Men', wash_price: 300, dry_clean_price: 550, iron_price: 150, wash_iron_price: 360 }
    });
    assert.equal(addCat.status, 201);

    const patchCat = await req(`/api/admin/catalog/${addCat.data.item.id}`, {
      method: 'PATCH',
      token: ownerToken,
      body: { dry_clean_price: 600 }
    });
    assert.equal(patchCat.status, 200);
    assert.equal(patchCat.data.item.dry_clean_price, 600);

    const putPrice = await req('/api/admin/store-prices', {
      method: 'PUT',
      token: ownerToken,
      body: { store_id: 1, garment_catalog_id: addCat.data.item.id, service_id: addSrv.data.service.id, price: 650 }
    });
    assert.equal(putPrice.status, 200);

    const delCat = await req(`/api/admin/catalog/${addCat.data.item.id}`, { method: 'DELETE', token: ownerToken });
    assert.equal(delCat.status, 200);

    // 3. Multi-store CSV customer phone normalization + admin customer edit
    const impRes = await req('/api/admin/import-customers', {
      method: 'POST',
      token: ownerToken,
      body: { storeId: 1, csvText: 'Name,Phone,Address\nVikram Seth,+91 98200-99881,15 Sion Circle' }
    });
    assert.equal(impRes.status, 200);
    assert.equal(impRes.data.imported, 1);

    const custList = await req('/api/admin/customers?q=9820099881', { token: ownerToken });
    assert.equal(custList.status, 200);
    assert.equal(custList.data.customers[0].phone, '9820099881');

    const patchCust = await req(`/api/admin/customers/${custList.data.customers[0].id}`, {
      method: 'PATCH',
      token: ownerToken,
      body: { address: '15 Sion Circle East' }
    });
    assert.equal(patchCust.status, 200);
    assert.equal(patchCust.data.customer.address, '15 Sion Circle East');

    // 4. Direct Super Admin bill status override & cancel+refund
    const directBill = await req('/api/store/bills', {
      method: 'POST',
      token: chambulToken,
      body: { customerId: testCustomerId, advancePaid: 100, items: [{ garment_name: 'Shirt', color: 'White', service_id: 1, price: 140 }] }
    });
    assert.equal(directBill.status, 201);

    const statusUpd = await req(`/api/admin/bills/${directBill.data.bill.id}/status`, {
      method: 'PATCH',
      token: ownerToken,
      body: { status: 'active', reason: 'Verified counter override' }
    });
    assert.equal(statusUpd.status, 200);
    assert.equal(statusUpd.data.bill.status, 'active');

    const directCancel = await req(`/api/admin/bills/${directBill.data.bill.id}/cancel`, {
      method: 'POST',
      token: ownerToken,
      body: { mode: 'refund', reason: 'Super Admin direct refund test', refundAmount: 100 }
    });
    assert.equal(directCancel.status, 200);
    assert.equal(directCancel.data.bill.status, 'refunded');
    assert.equal(directCancel.data.refundAmount, 100);

    // 5. Temp user session revoke + clean deletion vs accounting protection
    const tmpEmp = await req('/api/admin/users', {
      method: 'POST',
      token: ownerToken,
      body: { username: 'temp_staff', password: 'password123', full_name: 'Temp Staff', role: 'workshop' }
    });
    assert.equal(tmpEmp.status, 201);

    const revRes = await req(`/api/admin/users/${tmpEmp.data.user.id}/revoke-sessions`, { method: 'POST', token: ownerToken });
    assert.equal(revRes.status, 200);

    const delTmp = await req(`/api/admin/users/${tmpEmp.data.user.id}`, { method: 'DELETE', token: ownerToken });
    assert.equal(delTmp.status, 200);
  });

  it('supports Store Admin long-term production APIs: analytics pagination, mid-way payments, reschedule/remarks, dynamic riders, shift-close & store FK cleanup', async () => {
    // 1. Server-side paginated analytics & orders + cross-store isolation
    const analyticsRes = await req('/api/store/analytics?filterType=all&page=1&limit=2&storeId=2', { token: chambulToken });
    assert.equal(analyticsRes.status, 200);
    assert.equal(analyticsRes.data.store.id, 1); // store_admin cannot override storeId
    assert.ok(analyticsRes.data.summary.totalBills >= 1);
    assert.ok(analyticsRes.data.pagination.total >= 1);
    assert.equal(analyticsRes.data.last7DaysRevenue.length, 7);

    const pagedBills = await req('/api/store/bills?page=1&limit=2', { token: chambulToken });
    assert.equal(pagedBills.status, 200);
    assert.equal(pagedBills.data.pagination.limit, 2);
    assert.ok(pagedBills.data.bills.length <= 2);

    // 2. Create fresh bill for counter settlement & reschedule verification
    const billCreate = await req('/api/store/bills', {
      method: 'POST',
      token: chambulToken,
      body: {
        customerId: testCustomerId,
        advancePaid: 50,
        paymentMode: 'cash',
        items: [{ garment_name: 'Blazer', color: 'Black', service_id: 1, price: 300 }]
      }
    });
    assert.equal(billCreate.status, 201);
    const payBillId = billCreate.data.bill.id;

    // Overpayment rejection
    const overPay = await req(`/api/store/bills/${payBillId}/payment`, {
      method: 'POST',
      token: chambulToken,
      body: { amount: 500, paymentMode: 'upi' }
    });
    assert.equal(overPay.status, 400);

    // Partial UPI counter payment (100 out of 250 remaining)
    const partialPay = await req(`/api/store/bills/${payBillId}/payment`, {
      method: 'POST',
      token: chambulToken,
      body: { amount: 100, paymentMode: 'upi', note: 'Mid-way counter UPI' }
    });
    assert.equal(partialPay.status, 201);
    assert.equal(partialPay.data.bill.paid_amount, 150);

    // Remaining balance card settlement
    const fullPay = await req(`/api/store/bills/${payBillId}/payment`, {
      method: 'POST',
      token: chambulToken,
      body: { amount: 150, paymentMode: 'card', note: 'Final counter settlement' }
    });
    assert.equal(fullPay.status, 201);
    assert.equal(fullPay.data.bill.paid_amount, 300);
    assert.ok(fullPay.data.bill.payments.length >= 3);

    // 3. Reschedule delivery date & update counter remarks
    const badResched = await req(`/api/store/bills/${payBillId}/reschedule`, {
      method: 'PATCH',
      token: chambulToken,
      body: { deliveryDate: 'bad-date' }
    });
    assert.equal(badResched.status, 400);

    const resched = await req(`/api/store/bills/${payBillId}/reschedule`, {
      method: 'PATCH',
      token: chambulToken,
      body: {
        deliveryDate: '2026-12-25',
        remarks: 'Evening slot requested after 6 PM',
        reason: 'Customer called counter'
      }
    });
    assert.equal(resched.status, 200);
    assert.equal(resched.data.bill.delivery_date, '2026-12-25');
    assert.equal(resched.data.bill.remarks, 'Evening slot requested after 6 PM');

    // 4. Dynamic in-house riders CRUD + assignment
    const ridersInit = await req('/api/store/riders', { token: chambulToken });
    assert.equal(ridersInit.status, 200);
    assert.ok(ridersInit.data.riders.length >= 1);

    const addRider = await req('/api/store/riders', {
      method: 'POST',
      token: chambulToken,
      body: { name: 'Vikram Rider', phone: '9820111222', vehicle_no: 'MH01TR1010' }
    });
    assert.equal(addRider.status, 201);
    assert.equal(addRider.data.rider.name, 'Vikram Rider');

    const assignRider = await req(`/api/store/bills/${payBillId}/rider`, {
      method: 'PATCH',
      token: chambulToken,
      body: { rider: 'Vikram Rider' }
    });
    assert.equal(assignRider.status, 200);
    assert.equal(assignRider.data.bill.delivery_rider, 'Vikram Rider');

    const adminRiders = await req('/api/admin/riders?storeId=1', { token: ownerToken });
    assert.equal(adminRiders.status, 200);
    assert.ok(adminRiders.data.riders.some((r) => r.name === 'Vikram Rider'));

    // 5. Daily Counter Cash Closing (Z-Report) + variance calculation
    const shiftPre = await req('/api/store/shift-close', { token: chambulToken });
    assert.equal(shiftPre.status, 200);
    assert.ok(shiftPre.data.summary.upiTotal >= 100);
    assert.ok(shiftPre.data.summary.cardTotal >= 150);

    const countedCash = Math.max(0, Number(shiftPre.data.summary.expectedCash) - 20);
    const shiftCloseRes = await req('/api/store/shift-close', {
      method: 'POST',
      token: chambulToken,
      body: { actualCash: countedCash, notes: 'E2E evening register close' }
    });
    assert.equal(shiftCloseRes.status, 201);
    assert.equal(
      shiftCloseRes.data.closure.variance,
      Number((countedCash - shiftPre.data.summary.expectedCash).toFixed(2))
    );

    const adminClosures = await req('/api/admin/shift-closures?storeId=1', { token: ownerToken });
    assert.equal(adminClosures.status, 200);
    assert.ok(adminClosures.data.closures.length >= 1);

    // 6. Store creation + rider FK + force delete cleanup check
    const tmpStore = await req('/api/admin/stores', {
      method: 'POST',
      token: ownerToken,
      body: { code: 'TST9', name: 'Temp Branch', address: 'Test Lane', phone: '9000011111' }
    });
    assert.equal(tmpStore.status, 201);
    const tmpStoreId = tmpStore.data.store.id;

    const tmpRider = await req('/api/admin/riders', {
      method: 'POST',
      token: ownerToken,
      body: { store_id: tmpStoreId, name: 'Branch Runner', phone: '9000022222', vehicle_no: 'MH02XX9999' }
    });
    assert.equal(tmpRider.status, 201);

    const forceDelStore = await req(`/api/admin/stores/${tmpStoreId}?force=true`, {
      method: 'DELETE',
      token: ownerToken
    });
    assert.equal(forceDelStore.status, 200);
  });

  it('supports Super Admin lifetime APIs: expenses & net profit, riders CRUD, GST report & CSV export, workshop overview & full JSON restore', async () => {
    // 1. Role guard + Expenses CRUD & Net Profit calculation
    const deniedExp = await req('/api/admin/expenses', { token: chambulToken });
    assert.equal(deniedExp.status, 403);

    const badExp = await req('/api/admin/expenses', {
      method: 'POST',
      token: ownerToken,
      body: { category: 'invalid_cat', title: 'Test', amount: 100 }
    });
    assert.equal(badExp.status, 400);

    const expChem = await req('/api/admin/expenses', {
      method: 'POST',
      token: ownerToken,
      body: { category: 'chemical', title: 'Perchloroethylene 50L Drum', amount: 2200, paymentMode: 'upi', notes: 'Central Workshop' }
    });
    assert.equal(expChem.status, 201);
    assert.equal(expChem.data.expense.store_id, null);

    const expRent = await req('/api/admin/expenses', {
      method: 'POST',
      token: ownerToken,
      body: { storeId: 1, category: 'rent', title: 'Chembur Monthly Rent', amount: 5000, paymentMode: 'bank_transfer' }
    });
    assert.equal(expRent.status, 201);
    assert.equal(expRent.data.expense.store_id, 1);

    const expList = await req('/api/admin/expenses?filterType=all', { token: ownerToken });
    assert.equal(expList.status, 200);
    assert.ok(expList.data.expenses.length >= 2);
    assert.ok(expList.data.profitSummary.totalExpenses >= 7200);
    assert.equal(
      expList.data.profitSummary.netProfitBilled,
      Number((expList.data.profitSummary.billedRevenue - expList.data.profitSummary.totalExpenses).toFixed(2))
    );

    const delExp = await req(`/api/admin/expenses/${expChem.data.expense.id}`, { method: 'DELETE', token: ownerToken });
    assert.equal(delExp.status, 200);

    // 2. Super Admin Riders PATCH & DELETE lifecycle
    const crRider = await req('/api/admin/riders', {
      method: 'POST',
      token: ownerToken,
      body: { store_id: 1, name: 'Sandeep Fleet', phone: '9820001234', vehicle_no: 'MH01AA1001' }
    });
    assert.equal(crRider.status, 201);
    const riderId = crRider.data.rider.id;

    const patchRider = await req(`/api/admin/riders/${riderId}`, {
      method: 'PATCH',
      token: ownerToken,
      body: { is_active: 0, vehicle_no: 'MH01AA2002' }
    });
    assert.equal(patchRider.status, 200);
    assert.equal(patchRider.data.rider.is_active, 0);
    assert.equal(patchRider.data.rider.vehicle_no, 'MH01AA2002');

    const delRider = await req(`/api/admin/riders/${riderId}`, { method: 'DELETE', token: ownerToken });
    assert.equal(delRider.status, 200);

    // 3. GST Settings, Tax Breakup & CSV Export
    const saveGstSet = await req('/api/admin/settings', {
      method: 'PUT',
      token: ownerToken,
      body: { gstin: '27AABCS1429B1Z5', gst_rate_percent: '18', gst_inclusive: 'true', business_name: 'Super Dry Cleaning Studio' }
    });
    assert.equal(saveGstSet.status, 200);

    const gstJson = await req('/api/admin/gst-report?filterType=all', { token: ownerToken });
    assert.equal(gstJson.status, 200);
    assert.equal(gstJson.data.config.gstin, '27AABCS1429B1Z5');
    assert.ok(gstJson.data.summary.invoiceCount >= 1);
    assert.ok(Math.abs((gstJson.data.summary.cgstTotal + gstJson.data.summary.sgstTotal) - gstJson.data.summary.totalGst) <= 0.05);
    assert.ok(Math.abs((gstJson.data.summary.taxableValue + gstJson.data.summary.totalGst) - gstJson.data.summary.invoiceValue) <= 0.1);

    const csvRes = await fetch(`${baseUrl}/api/admin/gst-report?filterType=all&format=csv`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    assert.equal(csvRes.status, 200);
    const csvBody = await csvRes.text();
    assert.ok(csvBody.includes('GSTIN,Invoice Date,Bill Number'));
    assert.ok(csvBody.includes('27AABCS1429B1Z5'));

    // 4. Workshop Overview (overdue + active workshop + QC reprocess)
    const wsBill = await req('/api/store/bills', {
      method: 'POST',
      token: chambulToken,
      body: {
        customerId: testCustomerId,
        advancePaid: 100,
        items: [{ garment_name: 'Coat', color: 'Navy', service_id: 2, price: 320 }]
      }
    });
    assert.equal(wsBill.status, 201);
    const wsBillId = wsBill.data.bill.id;
    const wsGarment = wsBill.data.bill.items[0];

    await req(`/api/store/bills/${wsBillId}/print-tags`, { method: 'POST', token: chambulToken });
    await req(`/api/store/bills/${wsBillId}/scan-tag`, {
      method: 'POST',
      token: chambulToken,
      body: { barcode: wsGarment.garment_id }
    });
    await req(`/api/store/bills/${wsBillId}/reschedule`, {
      method: 'PATCH',
      token: chambulToken,
      body: { deliveryDate: '2020-01-01', reason: 'Overdue simulation for test' }
    });
    await req(`/api/store/bills/${wsBillId}/workshop-status`, {
      method: 'POST',
      token: chambulToken,
      body: { action: 'sent_to_workshop' }
    });
    await req('/api/workshop/scan', {
      method: 'POST',
      token: workshopToken,
      body: { barcode: wsGarment.garment_id, nextStage: 'reprocess', qcNote: 'Collar stain persists' }
    });

    const wsOverview = await req('/api/admin/workshop-overview', { token: ownerToken });
    assert.equal(wsOverview.status, 200);
    assert.ok(wsOverview.data.summary.totalActiveWorkshop >= 1);
    assert.ok(wsOverview.data.summary.activeReprocess >= 1);
    assert.ok(wsOverview.data.summary.delayedCount >= 1);
    assert.ok(wsOverview.data.delayedItems.some((i) => i.garment_id === wsGarment.garment_id && i.days_overdue > 0));
    assert.ok(wsOverview.data.reprocessItems.some((i) => i.garment_id === wsGarment.garment_id && i.last_qc_note === 'Collar stain persists'));

    // 5. Full Backup Snapshot & Atomic Restore
    const badRestore = await req('/api/admin/restore', {
      method: 'POST',
      token: ownerToken,
      body: { snapshot: { broken: true } }
    });
    assert.equal(badRestore.status, 400);

    const backupSnap = await req('/api/admin/backup', { token: ownerToken });
    assert.equal(backupSnap.status, 200);
    const snapCustCount = backupSnap.data.customers.length;

    const postBackupCust = await req('/api/store/customers', {
      method: 'POST',
      token: chambulToken,
      body: { name: 'Temporary Post-Backup Guest', phone: '9777788888', address: 'Will be rolled back by restore' }
    });
    assert.equal(postBackupCust.status, 201);

    const restoreRes = await req('/api/admin/restore', {
      method: 'POST',
      token: ownerToken,
      body: { snapshot: backupSnap.data }
    });
    assert.equal(restoreRes.status, 200);
    assert.equal(restoreRes.data.ok, true);
    assert.equal(restoreRes.data.restored.stores, backupSnap.data.stores.length);
    assert.equal(restoreRes.data.restored.bills, backupSnap.data.bills.length);

    // Confirm post-backup customer was removed by restore AND owner session still works
    const statusPost = await req('/api/admin/system-status', { token: ownerToken });
    assert.equal(statusPost.status, 200);
    assert.equal(statusPost.data.counts.customers, snapCustCount);

    // Verify password preservation after restore (owner can still log in cleanly)
    const reloginOwner = await req('/api/auth/login', {
      method: 'POST',
      body: { username: 'owner', password: 'owner123' }
    });
    assert.equal(reloginOwner.status, 200);

    // 6. Store creation with auto-generated (letters+numbers) & custom Store Login IDs + inline edit
    const autoStoreRes = await req('/api/admin/stores', {
      method: 'POST',
      token: ownerToken,
      body: { code: 'PNQ', name: 'Pune Camp', address: 'MG Road', phone: '9822001122' }
    });
    assert.equal(autoStoreRes.status, 201);
    assert.match(autoStoreRes.data.store.store_username, /^pnq\d{3}$/);

    const autoLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { username: autoStoreRes.data.store.store_username, password: 'store123' }
    });
    assert.equal(autoLogin.status, 200);

    const customStoreRes = await req('/api/admin/stores', {
      method: 'POST',
      token: ownerToken,
      body: {
        code: 'THN',
        name: 'Thane West',
        address: 'Ghodbunder Road',
        phone: '9822003344',
        loginUsername: 'thane_mgr',
        loginPassword: 'custom999'
      }
    });
    assert.equal(customStoreRes.status, 201);
    assert.equal(customStoreRes.data.store.store_username, 'thane_mgr');

    const patchStoreIdRes = await req(`/api/admin/stores/${customStoreRes.data.store.id}`, {
      method: 'PATCH',
      token: ownerToken,
      body: { store_username: 'thane_counter' }
    });
    assert.equal(patchStoreIdRes.status, 200);
    assert.equal(patchStoreIdRes.data.store.store_username, 'thane_counter');

    const editedLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { username: 'thane_counter', password: 'custom999' }
    });
    assert.equal(editedLogin.status, 200);

    // Clean up test stores
    await req(`/api/admin/stores/${autoStoreRes.data.store.id}?force=true`, { method: 'DELETE', token: ownerToken });
    await req(`/api/admin/stores/${customStoreRes.data.store.id}?force=true`, { method: 'DELETE', token: ownerToken });
  });

  it('connects Super Admin directly into any Store Admin counter (overrideStoreId) and syncs bills/customers live', async () => {
    // Super Admin bootstraps Store 2 (Nahar)
    const nhBoot = await req('/api/store/bootstrap?storeId=2', { token: ownerToken });
    assert.equal(nhBoot.status, 200);
    assert.equal(nhBoot.data.store.code, 'NH');

    // Super Admin registers customer under Store 2 -> NH-prefixed code
    const nhCust = await req('/api/store/customers?storeId=2', {
      method: 'POST',
      token: ownerToken,
      body: { name: 'Riya Deshmukh', phone: '9867001122', address: 'Powai Vihar, Nahar' }
    });
    assert.equal(nhCust.status, 201);
    assert.ok(nhCust.data.customer.customer_code.startsWith('NH-'));
    assert.equal(nhCust.data.customer.home_store_id, 2);

    // Super Admin punches a bill & collects counter payment on Store 2
    const nhBill = await req('/api/store/bills?storeId=2', {
      method: 'POST',
      token: ownerToken,
      body: {
        storeId: 2,
        customerId: nhCust.data.customer.id,
        advancePaid: 100,
        paymentMode: 'cash',
        items: [{ garment_name: 'Saree', color: 'Red', service_id: 2, price: 320 }]
      }
    });
    assert.equal(nhBill.status, 201);
    assert.ok(nhBill.data.bill.bill_number.startsWith('NH-'));

    const payRes = await req(`/api/store/bills/${nhBill.data.bill.id}/payment?storeId=2`, {
      method: 'POST',
      token: ownerToken,
      body: { storeId: 2, amount: 220, paymentMode: 'upi', note: 'Settled by Super Admin in Store 2 panel' }
    });
    assert.equal(payRes.status, 201);
    assert.equal(payRes.data.bill.paid_amount, 320);

    // Super Admin Dashboard analytics for Store 2 reflects the new bill immediately
    const nhAnalytics = await req('/api/admin/store-analytics?storeId=2&filterType=all', { token: ownerToken });
    assert.equal(nhAnalytics.status, 200);
    assert.ok(nhAnalytics.data.recentBills.some((b) => b.bill_number === nhBill.data.bill.bill_number));
  });

  it('supports Store Admin GST billing (inclusive & extra) and editing bill GST with live Super Admin GST report sync', async () => {
    const boot = await req('/api/store/bootstrap', { token: chambulToken });
    assert.equal(boot.status, 200);
    assert.ok(boot.data.settings.gstin);
    assert.equal(typeof boot.data.settings.gst_rate_percent, 'number');

    // Create bill with 5% GST Added Extra + Customer GSTIN
    const extraBillRes = await req('/api/store/bills', {
      method: 'POST',
      token: chambulToken,
      body: {
        customerId: testCustomerId,
        discountPercent: 0,
        gstRatePercent: 5,
        gstInclusive: false,
        customerGstin: '27AABCU9603R1ZM',
        advancePaid: 100,
        items: [{ garment_name: 'Coat', color: 'Black', service_id: 2, price: 200 }]
      }
    });
    assert.equal(extraBillRes.status, 201);
    const createdBill = extraBillRes.data.bill;
    assert.equal(createdBill.gst_rate_percent, 5);
    assert.equal(createdBill.gst_inclusive, 0);
    assert.equal(createdBill.taxable_amount, 200);
    assert.equal(createdBill.cgst_amount, 5);
    assert.equal(createdBill.sgst_amount, 5);
    assert.equal(createdBill.gst_amount, 10);
    assert.equal(createdBill.total_amount, 210);
    assert.equal(createdBill.customer_gstin, '27AABCU9603R1ZM');

    // Reject if GST rate is out of 0-28% bounds
    const badGst = await req(`/api/store/bills/${createdBill.id}/gst`, {
      method: 'PATCH',
      token: chambulToken,
      body: { gstRatePercent: 40, gstInclusive: true }
    });
    assert.equal(badGst.status, 400);

    // Edit GST on the existing Store Admin bill to 12% Included in MRP
    const editedGst = await req(`/api/store/bills/${createdBill.id}/gst`, {
      method: 'PATCH',
      token: chambulToken,
      body: { gstRatePercent: 12, gstInclusive: true, customerGstin: '27AAACB2894G1Z1' }
    });
    assert.equal(editedGst.status, 200);
    assert.equal(editedGst.data.bill.gst_rate_percent, 12);
    assert.equal(editedGst.data.bill.gst_inclusive, 1);
    assert.equal(editedGst.data.bill.total_amount, 200);
    assert.equal(editedGst.data.bill.customer_gstin, '27AAACB2894G1Z1');
    assert.ok(Math.abs((editedGst.data.bill.taxable_amount + editedGst.data.bill.gst_amount) - 200) <= 0.02);

    // Verify Super Admin GST report reflects the Store Admin's edited bill rate (12%)
    const report = await req('/api/admin/gst-report?filterType=all', { token: ownerToken });
    assert.equal(report.status, 200);
    const inv = report.data.invoices.find((r) => r.bill_number === createdBill.bill_number);
    assert.ok(inv);
    assert.equal(inv.gst_rate_percent, 12);
    assert.equal(inv.gst_amount, editedGst.data.bill.gst_amount);
  });

  it('exposes UPI settings for dynamic bill QR and persists uploaded garment photos across SQLite & backup restore', async () => {
    // 1. Update UPI VPA & Payee Name in Super Admin settings and verify store bootstrap & bill detail reflect it
    const upiRes = await req('/api/admin/settings', {
      method: 'PUT',
      token: ownerToken,
      body: { upi_id: 'chembur.pay@okaxis', upi_payee_name: 'Super Dry Cleaning Chembur' }
    });
    assert.equal(upiRes.status, 200);

    const storeBoot = await req('/api/store/bootstrap', { token: chambulToken });
    assert.equal(storeBoot.status, 200);
    assert.equal(storeBoot.data.settings.upi_id, 'chembur.pay@okaxis');
    assert.equal(storeBoot.data.settings.upi_payee_name, 'Super Dry Cleaning Chembur');

    // 2. Create bill with garment defect photo data URL (1x1 transparent PNG)
    const tinyPngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    const billRes = await req('/api/store/bills', {
      method: 'POST',
      token: chambulToken,
      body: {
        customerId: testCustomerId,
        discountPercent: 0,
        advancePaid: 50,
        paymentMode: 'upi',
        items: [
          {
            garment_name: 'Bridal Lehenga',
            color: 'Maroon',
            service_id: 2,
            price: 450,
            photoDataUrl: tinyPngDataUrl
          }
        ]
      }
    });
    assert.equal(billRes.status, 201);
    const bill = billRes.data.bill;
    assert.ok(bill.items[0].photo_url.startsWith('/api/uploads/'));

    const adminBillDetail = await req(`/api/admin/bills/${bill.id}`, { token: ownerToken });
    assert.equal(adminBillDetail.status, 200);
    assert.equal(adminBillDetail.data.bill.upi_id, 'chembur.pay@okaxis');
    assert.equal(adminBillDetail.data.bill.upi_payee_name, 'Super Dry Cleaning Chembur');

    // 3. Remove local disk mirror if created so we explicitly verify SQLite uploaded_photos fallback + Netlify route alias
    const fileName = bill.items[0].photo_url.split('/').pop();
    const diskCopy = path.join(process.cwd(), 'uploads', fileName);
    if (fs.existsSync(diskCopy)) fs.unlinkSync(diskCopy);

    const apiPhotoRes = await fetch(`${baseUrl}${bill.items[0].photo_url}`);
    assert.equal(apiPhotoRes.status, 200);
    assert.ok((apiPhotoRes.headers.get('content-type') || '').includes('image/png'));
    const bytes = new Uint8Array(await apiPhotoRes.arrayBuffer());
    assert.equal(bytes[0], 0x89);
    assert.equal(bytes[1], 0x50);

    const legacyPhotoRes = await fetch(`${baseUrl}/uploads/${fileName}`);
    assert.equal(legacyPhotoRes.status, 200);

    // 4. Backup snapshot includes uploaded_photos and restore preserves image serving
    const snap = await req('/api/admin/backup', { token: ownerToken });
    assert.equal(snap.status, 200);
    assert.ok(Array.isArray(snap.data.uploaded_photos));
    assert.ok(snap.data.uploaded_photos.some((p) => p.file_name === fileName));

    const restoreOk = await req('/api/admin/restore', {
      method: 'POST',
      token: ownerToken,
      body: { snapshot: snap.data }
    });
    assert.equal(restoreOk.status, 200);

    const postRestorePhoto = await fetch(`${baseUrl}/api/uploads/${fileName}`);
    assert.equal(postRestorePhoto.status, 200);
  });

  it('uses ONLY the 4 store-name usernames with shared admin123 password and removes legacy store-admin IDs', async () => {
    const storeLogins = [
      { loginId: 'chembur', expectedCode: 'CHA', expectedName: 'Chembur' },
      { loginId: 'nahar', expectedCode: 'NH', expectedName: 'Nahar' },
      { loginId: 'ghatkopar', expectedCode: 'GKP', expectedName: 'Ghatkopar' },
      { loginId: 'Ghat kopar', expectedCode: 'GKP', expectedName: 'Ghatkopar' },
      { loginId: 'store4', expectedCode: 'ST4', expectedName: 'Store 4' },
      { loginId: 'Store 4', expectedCode: 'ST4', expectedName: 'Store 4' }
    ];

    for (const entry of storeLogins) {
      const loginRes = await req('/api/auth/login', {
        method: 'POST',
        body: { username: entry.loginId, password: 'admin123' }
      });
      assert.equal(loginRes.status, 200, `Login failed for ${entry.loginId}`);
      assert.equal(loginRes.data.user.role, 'store_admin');
      assert.equal(loginRes.data.user.store_code, entry.expectedCode);
      assert.equal(loginRes.data.user.store_name, entry.expectedName);

      const bootRes = await req('/api/store/bootstrap', { token: loginRes.data.token });
      assert.equal(bootRes.status, 200);
      assert.equal(bootRes.data.store.code, entry.expectedCode);
    }

    const removedIds = ['admin', 'cha101', 'nh102', 'gkp103', 'st104'];
    for (const oldId of removedIds) {
      const oldRes = await req('/api/auth/login', {
        method: 'POST',
        body: { username: oldId, password: 'admin123' }
      });
      assert.equal(oldRes.status, 401, `Legacy ID ${oldId} should not exist`);
    }

    const storesRes = await req('/api/admin/stores', { token: ownerToken });
    assert.equal(storesRes.status, 200);
    const byCode = Object.fromEntries(storesRes.data.stores.map((s) => [s.code, s.store_username]));
    assert.equal(byCode.CHA, 'chembur');
    assert.equal(byCode.NH, 'nahar');
    assert.equal(byCode.GKP, 'ghatkopar');
    assert.equal(byCode.ST4, 'store4');
  });

  it('prevents user-delete FK crashes, filters cancelled bills out of workshop workload, keeps P&L accurate under category filters, manages store prices, and migrates legacy backup restores', async () => {
    // 1. User delete with cancellation request (requester -> 409) & reviewer (super_admin -> 200)
    const reqUser = await req('/api/admin/users', {
      method: 'POST',
      token: ownerToken,
      body: { username: 'cancel_req_emp', password: 'password123', full_name: 'Cancel Requester', role: 'store_admin', store_id: 1 }
    });
    assert.equal(reqUser.status, 201);
    const reqTok = (await req('/api/auth/login', { method: 'POST', body: { username: 'cancel_req_emp', password: 'password123' } })).data.token;

    const revUser = await req('/api/admin/users', {
      method: 'POST',
      token: ownerToken,
      body: { username: 'cancel_rev_emp', password: 'password123', full_name: 'Cancel Reviewer', role: 'super_admin' }
    });
    assert.equal(revUser.status, 201);
    const revTok = (await req('/api/auth/login', { method: 'POST', body: { username: 'cancel_rev_emp', password: 'password123' } })).data.token;

    const woBefore = await req('/api/admin/workshop-overview?storeId=1', { token: ownerToken });
    const waitBefore = woBefore.data.storeWorkload[0].waiting_at_store;

    const billForCancel = await req('/api/store/bills', {
      method: 'POST',
      token: chambulToken,
      body: { customerId: testCustomerId, items: [{ garment_name: 'Blazer', color: 'Grey', service_id: 2, price: 300 }] }
    });
    assert.equal(billForCancel.status, 201);
    const cBillId = billForCancel.data.bill.id;
    const cGarmentId = billForCancel.data.bill.items[0].garment_id;
    await req(`/api/store/bills/${cBillId}/print-tags`, { method: 'POST', token: chambulToken });
    await req(`/api/store/bills/${cBillId}/scan-tag`, { method: 'POST', token: chambulToken, body: { barcode: cGarmentId } });

    const woActive = await req('/api/admin/workshop-overview?storeId=1', { token: ownerToken });
    assert.equal(woActive.data.storeWorkload[0].waiting_at_store, waitBefore + 1);

    const crRes = await req(`/api/store/bills/${cBillId}/cancellation-request`, {
      method: 'POST',
      token: reqTok,
      body: { requestType: 'cancel', reason: 'Test cancellation guard' }
    });
    assert.equal(crRes.status, 201);

    // Deleting requester must return 409 Conflict instead of 500 FK crash
    const delReqUser = await req(`/api/admin/users/${reqUser.data.user.id}`, { method: 'DELETE', token: ownerToken });
    assert.equal(delReqUser.status, 409);

    const reviewRes = await req(`/api/admin/cancellations/${crRes.data.request.id}/review`, {
      method: 'POST',
      token: revTok,
      body: { decision: 'approved', reviewNote: 'Verified' }
    });
    assert.equal(reviewRes.status, 200);

    // Deleting reviewer should succeed cleanly (reviewed_by_user_id nulled)
    const delRevUser = await req(`/api/admin/users/${revUser.data.user.id}`, { method: 'DELETE', token: ownerToken });
    assert.equal(delRevUser.status, 200);

    // 2. Cancelled bill items must NOT inflate Workshop storeWorkload waiting_at_store; pipelineItems includes bill_id
    const woAfter = await req('/api/admin/workshop-overview?storeId=1', { token: ownerToken });
    assert.equal(woAfter.data.storeWorkload[0].waiting_at_store, waitBefore);
    const woPipe = await req('/api/admin/workshop-overview', { token: ownerToken });
    assert.ok(woPipe.data.pipelineItems.every((p) => Number(p.bill_id) > 0));

    // 3. Expenses category filter preserves accurate store/period P&L Net Profit
    const todayStr = new Date().toISOString().slice(0, 10);
    await req('/api/admin/expenses', {
      method: 'POST',
      token: ownerToken,
      body: { storeId: 2, category: 'chemical', title: 'NH Chemical', amount: 300, expenseDate: todayStr }
    });
    await req('/api/admin/expenses', {
      method: 'POST',
      token: ownerToken,
      body: { storeId: 2, category: 'rent', title: 'NH Shop Rent', amount: 4000, expenseDate: todayStr }
    });
    const expAll = await req('/api/admin/expenses?filterType=all&storeId=2', { token: ownerToken });
    const expCat = await req('/api/admin/expenses?filterType=all&storeId=2&category=chemical', { token: ownerToken });
    assert.equal(expCat.data.profitSummary.filteredCategory, 'chemical');
    assert.equal(expCat.data.profitSummary.filteredExpenses, 300);
    assert.equal(expCat.data.profitSummary.totalExpenses, expAll.data.profitSummary.totalExpenses);
    assert.equal(expCat.data.profitSummary.netProfitBilled, expAll.data.profitSummary.netProfitBilled);

    // 4. Joined storePrices + DELETE /api/admin/store-prices/:id
    const setSp = await req('/api/admin/store-prices', {
      method: 'PUT',
      token: ownerToken,
      body: { store_id: 1, garment_catalog_id: 2, service_id: 2, price: 299 }
    });
    assert.equal(setSp.status, 200);
    const spRow = setSp.data.storePrices.find((p) => Number(p.store_id) === 1 && Number(p.garment_catalog_id) === 2 && Number(p.service_id) === 2);
    assert.ok(spRow && spRow.store_code === 'CHA' && spRow.garment_name && spRow.service_name);
    const delSp = await req(`/api/admin/store-prices/${spRow.id}`, { method: 'DELETE', token: ownerToken });
    assert.equal(delSp.status, 200);

    // 5. Legacy backup restore automatically consolidates old store-admin usernames cleanly
    const curSnap = await req('/api/admin/backup', { token: ownerToken });
    const legacySnap = structuredClone(curSnap.data);
    legacySnap.users = legacySnap.users.map((u) => {
      if (u.username === 'chembur') return { ...u, username: 'cha101', full_name: 'Legacy CHA' };
      if (u.username === 'nahar') return { ...u, username: 'nh102', full_name: 'Legacy NH' };
      return u;
    });
    const legacyRestore = await req('/api/admin/restore', {
      method: 'POST',
      token: ownerToken,
      body: { snapshot: legacySnap }
    });
    assert.equal(legacyRestore.status, 200);
    const migratedChembur = await req('/api/auth/login', { method: 'POST', body: { username: 'chembur', password: 'admin123' } });
    assert.equal(migratedChembur.status, 200);
    const oldCha101 = await req('/api/auth/login', { method: 'POST', body: { username: 'cha101', password: 'admin123' } });
    assert.equal(oldCha101.status, 401);

    // 6. Repeated backup exports keep only ONE BACKUP_EXPORTED entry in audit logs
    await req('/api/admin/backup', { token: ownerToken });
    await req('/api/admin/backup', { token: ownerToken });
    const logsAfterBackups = await req('/api/admin/audit-logs', { token: ownerToken });
    assert.equal(logsAfterBackups.status, 200);
    const backupLogCount = logsAfterBackups.data.logs.filter((l) => l.action_type === 'BACKUP_EXPORTED').length;
    assert.equal(backupLogCount, 1);
  });

  it('syncs storeBreakdown, staffPerformance, anchored last7DaysRevenue, and pagination across lifetime historical & future filters', async () => {
    // 1. Historical date filter (01 Dec 2002) zeroes storeBreakdown, staffPerformance & anchors 7-day trend
    const histRes = await req('/api/admin/store-analytics?filterType=date&date=2002-12-01', { token: ownerToken });
    assert.equal(histRes.status, 200);
    assert.equal(histRes.data.summary.netRevenue, 0);
    assert.equal(histRes.data.filter.anchorDate, '2002-12-01');
    assert.equal(histRes.data.last7DaysRevenue.length, 7);
    assert.equal(histRes.data.last7DaysRevenue[6].date, '2002-12-01');
    assert.ok(Array.isArray(histRes.data.last7DaysRevenue[6].byStore));
    assert.ok(histRes.data.storeBreakdown.length >= 4);
    assert.ok(histRes.data.storeBreakdown.every((s) => s.total_revenue === 0 && s.total_orders === 0));
    assert.ok(histRes.data.storeBreakdown.every((s) => s.collection.cash === 0 && s.collection.upi === 0 && s.collection.card === 0));
    assert.ok(Array.isArray(histRes.data.staffPerformance));
    assert.ok(histRes.data.staffPerformance.every((st) => st.bills_created === 0 && st.revenue_generated === 0));

    // 2. All-time analytics populates storeBreakdown/staffPerformance and supports recentBills pagination
    const page1 = await req('/api/admin/store-analytics?filterType=all&page=1&limit=3', { token: ownerToken });
    assert.equal(page1.status, 200);
    assert.ok(page1.data.summary.totalBills >= 4);
    assert.ok(page1.data.storeBreakdown.some((s) => s.total_revenue > 0));
    assert.ok(page1.data.staffPerformance.some((st) => st.bills_created > 0));
    assert.equal(page1.data.pagination.limit, 3);
    assert.ok(page1.data.pagination.total >= 4);
    assert.ok(page1.data.pagination.totalPages >= 2);
    assert.equal(page1.data.recentBills.length, 3);

    const page2 = await req('/api/admin/store-analytics?filterType=all&page=2&limit=3', { token: ownerToken });
    assert.equal(page2.status, 200);
    assert.ok(page2.data.recentBills.length >= 1);
    const page1Ids = new Set(page1.data.recentBills.map((b) => b.id));
    assert.ok(page2.data.recentBills.every((b) => !page1Ids.has(b.id)));

    // 3. Lifetime future year (2099) & custom range filters work cleanly across analytics, expenses & GST report
    const futureAnalytics = await req('/api/admin/store-analytics?filterType=year&year=2099', { token: ownerToken });
    assert.equal(futureAnalytics.status, 200);
    assert.equal(futureAnalytics.data.filter.anchorDate, '2099-12-31');
    assert.equal(futureAnalytics.data.summary.totalBills, 0);

    const futureExpenses = await req('/api/admin/expenses?filterType=year&year=2099', { token: ownerToken });
    assert.equal(futureExpenses.status, 200);

    const futureGst = await req('/api/admin/gst-report?filterType=year&year=2099', { token: ownerToken });
    assert.equal(futureGst.status, 200);

    const customHist = await req('/api/admin/store-analytics?filterType=custom&from=2002-12-01&to=2002-12-31', { token: ownerToken });
    assert.equal(customHist.status, 200);
    assert.equal(customHist.data.filter.anchorDate, '2002-12-31');
    assert.equal(customHist.data.summary.totalBills, 0);
  });

  it('prevents future years/months/days from appearing beforehand and expands automatically with time', () => {
    const dec2026 = { year: 2026, month: 12, day: 11, iso: '2026-12-11' };
    const staleFuture = getTimeBoundedDateOptions('2088-12-11', { nowParts: dec2026 });
    assert.equal(staleFuture.normalizedValue, '2026-12-11');
    assert.equal(staleFuture.yearOptions[staleFuture.yearOptions.length - 1], '2026');
    assert.ok(!staleFuture.yearOptions.includes('2027'));
    assert.ok(!staleFuture.yearOptions.includes('2088'));
    assert.equal(staleFuture.dayOptions[staleFuture.dayOptions.length - 1], '11');

    // Past years retain full calendar months & leap days
    const pastFeb = getTimeBoundedDateOptions('2024-02-29', { nowParts: dec2026 });
    assert.equal(pastFeb.monthOptions.length, 12);
    assert.equal(pastFeb.dayOptions.length, 29);

    // When wall-clock advances to Feb 5, 2027, 2027 unlocks automatically up to Feb 05 only
    const feb2027 = { year: 2027, month: 2, day: 5, iso: '2027-02-05' };
    const autoExpanded = getTimeBoundedDateOptions('2027-10-28', { nowParts: feb2027 });
    assert.equal(autoExpanded.yearOptions[autoExpanded.yearOptions.length - 1], '2027');
    assert.ok(!autoExpanded.yearOptions.includes('2028'));
    assert.deepEqual(
      autoExpanded.monthOptions.map((m) => m.val),
      ['01', '02']
    );
    assert.deepEqual(autoExpanded.dayOptions, ['01', '02', '03', '04', '05']);
    assert.equal(autoExpanded.normalizedValue, '2027-02-05');
  });
});

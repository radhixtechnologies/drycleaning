import React, { useMemo, useState } from 'react';
import {
  X,
  Ban,
  CheckCircle2,
  XCircle,
  Store,
  IndianRupee,
  Search,
  Scissors,
  Receipt,
  Clock,
  CreditCard
} from 'lucide-react';
import { formatRupees, STAGE_LABELS } from '../api';
import StoreFilterDropdown from './StoreFilterDropdown';

export default function CancellationRefundDrawer({
  open = true,
  asPage = false,
  onClose,
  data,
  onReview,
  onPreviewBill
}) {
  const [drawerTab, setDrawerTab] = useState('queue'); // 'queue' | 'refunds' | 'bills'
  const [storeFilter, setStoreFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [reviewNotes, setReviewNotes] = useState({});

  const requests = data?.requests || [];
  const cancelledOrRefundedBills = data?.cancelledOrRefundedBills || [];
  const refundTransactions = data?.refundTransactions || [];
  const storeSummary = data?.storeSummary || [];

  const totals = useMemo(() => {
    const pending = requests.filter((r) => r.status === 'pending').length;
    const totalRefunded = refundTransactions.reduce((s, t) => s + Number(t.amount || 0), 0);
    const partialSplits = cancelledOrRefundedBills.filter((b) => b.is_partial_split);
    const partialAmount = partialSplits.reduce((s, b) => s + Number(b.total_amount || 0), 0);
    return {
      pending,
      totalRefunded,
      partialCount: partialSplits.length,
      partialAmount,
      totalCancelledBills: cancelledOrRefundedBills.filter((b) => !b.is_partial_split).length
    };
  }, [requests, refundTransactions, cancelledOrRefundedBills]);

  if (!asPage && !open) return null;

  const q = search.trim().toLowerCase();
  const matchStore = (rowStoreId) => storeFilter === 'all' || String(rowStoreId) === String(storeFilter);
  const matchSearch = (fields) =>
    !q || fields.some((f) => String(f || '').toLowerCase().includes(q));

  const filteredRequests = requests.filter((r) => {
    if (!matchStore(r.store_id)) return false;
    if (statusFilter !== 'all' && r.status !== statusFilter) return false;
    return matchSearch([r.bill_number, r.store_code, r.store_name, r.customer_name, r.customer_code, r.customer_phone, r.reason, r.requested_by_name]);
  });

  const filteredRefunds = refundTransactions.filter((t) => {
    if (!matchStore(t.store_id)) return false;
    return matchSearch([t.bill_number, t.store_code, t.store_name, t.customer_name, t.customer_code, t.processed_by_name, t.mode, t.cancel_reason]);
  });

  const filteredBills = cancelledOrRefundedBills.filter((b) => {
    if (!matchStore(b.store_id)) return false;
    return matchSearch([b.bill_number, b.store_code, b.store_name, b.customer_name, b.customer_code, b.customer_phone, b.cancel_reason]);
  });

  const renderPaymentTransactionsTable = (payments = []) => {
    if (!payments.length) {
      return (
        <div className="text-[11px] text-zinc-500 italic py-1.5">
          No payment transactions recorded for this bill (paid amount: ₹0).
        </div>
      );
    }
    return (
      <div className="overflow-x-auto border border-zinc-200 rounded-xl bg-white">
        <table className="w-full text-[11px]">
          <thead className="bg-zinc-100 text-zinc-600 text-left">
            <tr>
              <th className="p-2">Type</th>
              <th className="p-2">Store</th>
              <th className="p-2">Mode</th>
              <th className="p-2">Processed By</th>
              <th className="p-2">Date &amp; Time</th>
              <th className="p-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {payments.map((pt) => (
              <tr key={pt.id}>
                <td className="p-2 uppercase font-bold">
                  <span
                    className={`px-1.5 py-0.5 rounded ${
                      pt.kind === 'refund'
                        ? 'bg-rose-100 text-rose-800'
                        : pt.kind === 'settlement'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-900'
                    }`}
                  >
                    {pt.kind}
                  </span>
                </td>
                <td className="p-2 font-mono font-semibold text-zinc-700">
                  {pt.store_code} — {pt.store_name}
                </td>
                <td className="p-2 uppercase font-semibold">{pt.mode}</td>
                <td className="p-2 text-zinc-700">{pt.user_name}</td>
                <td className="p-2 font-mono text-zinc-500">{pt.created_at}</td>
                <td
                  className={`p-2 text-right font-bold ${
                    pt.kind === 'refund' ? 'text-rose-700' : 'text-emerald-700'
                  }`}
                >
                  {pt.kind === 'refund' ? '-' : '+'}
                  {formatRupees(pt.amount)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  const renderStoreDropdown = (darkContainer = false) => (
    <StoreFilterDropdown
      stores={storeSummary}
      value={storeFilter}
      onChange={setStoreFilter}
      darkContainer={darkContainer}
      allStats={`Refunded: ${formatRupees(totals.totalRefunded)}`}
      renderBadge={(st) =>
        st.pending_requests > 0 ? (
          <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold shrink-0">
            {st.pending_requests} pending
          </span>
        ) : null
      }
      renderMeta={(st) => (
        <>
          Refunded: <strong>{formatRupees(st.refunded_total)}</strong> ({st.refunded_count}) • Splits:{' '}
          <strong>{st.partial_splits_count}</strong> ({formatRupees(st.partial_deducted_total)})
        </>
      )}
    />
  );

  const bodyContent = (
    <>
          {drawerTab === 'queue' && (
            <>
              {filteredRequests.length === 0 ? (
                <div className="bg-white border border-zinc-200 rounded-2xl p-8 text-center text-xs text-zinc-500">
                  No cancellation or refund requests match the selected filters.
                </div>
              ) : (
                filteredRequests.map((req) => {
                  const balance = Math.max(0, Number(req.total_amount || 0) - Number(req.paid_amount || 0));
                  return (
                    <div key={req.id} className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs space-y-3 text-xs">
                      {/* Header: Store + Bill + Status */}
                      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-zinc-100 pb-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1 font-mono text-[11px] font-extrabold px-2.5 py-0.5 rounded-lg bg-zinc-950 text-amber-300">
                              <Store className="w-3 h-3" /> {req.store_code} • {req.store_name}
                            </span>
                            <span className="font-mono font-bold text-sm text-zinc-950">{req.bill_number}</span>
                            <span
                              className={`uppercase text-[11px] font-bold px-2 py-0.5 rounded-full ${
                                req.request_type === 'refund'
                                  ? 'bg-rose-100 text-rose-800'
                                  : 'bg-amber-100 text-amber-900'
                              }`}
                            >
                              {req.request_type}
                            </span>
                            <span
                              className={`uppercase text-[11px] font-bold px-2 py-0.5 rounded-full ${
                                req.status === 'pending'
                                  ? 'bg-amber-200 text-amber-950'
                                  : req.status === 'approved'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-zinc-200 text-zinc-700'
                              }`}
                            >
                              {req.status}
                            </span>
                          </div>
                          <div className="text-zinc-600 flex flex-wrap items-center gap-2">
                            <span>
                              Customer: <strong className="text-zinc-900">{req.customer_name}</strong> ({req.customer_code}) • {req.customer_phone}
                            </span>
                            {req.customer_address && <span className="text-zinc-500">• {req.customer_address}</span>}
                          </div>
                          <div className="text-zinc-500 flex flex-wrap items-center gap-3">
                            <span>
                              Requested by: <strong className="text-zinc-800">{req.requested_by_name}</strong>
                            </span>
                            <span className="inline-flex items-center gap-1 font-mono">
                              <Clock className="w-3 h-3" /> Req: {req.created_at}
                            </span>
                            <span>
                              Reason: <strong className="text-rose-700">{req.reason}</strong>
                            </span>
                          </div>
                          {req.reviewed_by_name && (
                            <div className="text-[11px] text-zinc-500">
                              Reviewed by <strong>{req.reviewed_by_name}</strong> at {req.reviewed_at}
                              {req.review_note ? ` — Note: ${req.review_note}` : ''}
                            </div>
                          )}
                        </div>

                        {onPreviewBill && (
                          <button
                            type="button"
                            onClick={() => onPreviewBill(req.bill_id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-900 font-semibold cursor-pointer"
                          >
                            <Receipt className="w-3.5 h-3.5 text-amber-700" /> View Full Bill
                          </button>
                        )}
                      </div>

                      {/* Complete Payment Details Box */}
                      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 bg-zinc-50 border border-zinc-200 rounded-xl p-2.5">
                        <div>
                          <div className="text-[10px] text-zinc-500 uppercase">Subtotal</div>
                          <div className="font-bold text-zinc-900">{formatRupees(req.subtotal)}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-zinc-500 uppercase">Discount ({req.discount_percent || 0}%)</div>
                          <div className="font-bold text-emerald-700">-{formatRupees(req.discount_amount)}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-zinc-500 uppercase">Net Bill Total</div>
                          <div className="font-extrabold text-zinc-950">{formatRupees(req.total_amount)}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-zinc-500 uppercase">Paid ({String(req.payment_mode || 'cash').toUpperCase()})</div>
                          <div className="font-bold text-emerald-700">{formatRupees(req.paid_amount)}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-zinc-500 uppercase">Balance Due</div>
                          <div className="font-bold text-zinc-800">{formatRupees(balance)}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-rose-700 uppercase font-semibold">Refund Requested</div>
                          <div className="font-extrabold text-rose-700">
                            {formatRupees(req.refund_amount || (req.request_type === 'refund' ? req.paid_amount : 0))}
                          </div>
                        </div>
                      </div>

                      {/* Payment Transactions History */}
                      <div className="space-y-1">
                        <div className="text-[11px] font-bold text-zinc-700 flex items-center gap-1">
                          <CreditCard className="w-3.5 h-3.5 text-amber-600" /> Payment &amp; Refund Ledger ({(req.payments || []).length})
                        </div>
                        {renderPaymentTransactionsTable(req.payments)}
                      </div>

                      {/* Garments Breakdown */}
                      {(req.items || []).length > 0 && (
                        <div className="space-y-1">
                          <div className="text-[11px] font-bold text-zinc-700">
                            Garments in Bill ({req.items.length} pcs)
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {req.items.map((it) => (
                              <span
                                key={it.id}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-100 border border-zinc-200 text-[11px]"
                              >
                                <span className="font-mono font-bold">{it.garment_id}</span>
                                <span>
                                  {it.garment_name} ({it.color}) — {it.service_name}
                                </span>
                                <strong>{formatRupees(it.price)}</strong>
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Approve / Reject Controls */}
                      {req.status === 'pending' && (
                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-100">
                          <input
                            type="text"
                            value={reviewNotes[req.id] || ''}
                            onChange={(e) => setReviewNotes((p) => ({ ...p, [req.id]: e.target.value }))}
                            placeholder="Optional Super Admin review note..."
                            className="flex-1 min-w-[200px] border border-zinc-300 rounded-lg px-3 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => onReview(req.id, 'approved', reviewNotes[req.id] || '')}
                            className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => onReview(req.id, 'rejected', reviewNotes[req.id] || '')}
                            className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" /> Reject
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </>
          )}

          {drawerTab === 'refunds' && (
            <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm text-zinc-950 flex items-center gap-2">
                  <IndianRupee className="w-4 h-4 text-rose-600" /> Store-Wise Refund Transactions Ledger
                </h3>
                <span className="text-xs font-bold text-rose-700">
                  Total Refunded: {formatRupees(filteredRefunds.reduce((s, t) => s + Number(t.amount || 0), 0))}
                </span>
              </div>
              {filteredRefunds.length === 0 ? (
                <p className="text-xs text-zinc-500 py-6 text-center">No refund transactions recorded yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-zinc-100 text-left text-zinc-600">
                      <tr>
                        <th className="p-2.5">Store (Where Refunded)</th>
                        <th className="p-2.5">Bill #</th>
                        <th className="p-2.5">Customer</th>
                        <th className="p-2.5">Pay Mode</th>
                        <th className="p-2.5">Approved By</th>
                        <th className="p-2.5">Date &amp; Time</th>
                        <th className="p-2.5 text-right">Refund Amount</th>
                        <th className="p-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {filteredRefunds.map((tx) => (
                        <tr key={tx.id} className="hover:bg-zinc-50">
                          <td className="p-2.5">
                            <span className="inline-flex items-center gap-1 font-mono font-bold px-2 py-0.5 rounded bg-zinc-900 text-amber-300 text-[11px]">
                              {tx.store_code}
                            </span>{' '}
                            <span className="font-semibold text-zinc-900">{tx.store_name}</span>
                          </td>
                          <td className="p-2.5 font-mono font-bold">{tx.bill_number}</td>
                          <td className="p-2.5">
                            <div className="font-semibold">{tx.customer_name}</div>
                            <div className="text-[11px] text-zinc-500">{tx.customer_code} • {tx.customer_phone}</div>
                          </td>
                          <td className="p-2.5 uppercase font-bold">{tx.mode}</td>
                          <td className="p-2.5 text-zinc-700">{tx.processed_by_name}</td>
                          <td className="p-2.5 font-mono text-[11px] text-zinc-500">{tx.created_at}</td>
                          <td className="p-2.5 text-right font-extrabold text-rose-700">
                            -{formatRupees(tx.amount)}
                          </td>
                          <td className="p-2.5 text-right">
                            {onPreviewBill && (
                              <button
                                type="button"
                                onClick={() => onPreviewBill(tx.bill_id)}
                                className="px-2.5 py-1 rounded bg-zinc-100 hover:bg-zinc-200 font-semibold text-zinc-900 cursor-pointer"
                              >
                                Bill
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {drawerTab === 'bills' && (
            <>
              {filteredBills.length === 0 ? (
                <div className="bg-white border border-zinc-200 rounded-2xl p-8 text-center text-xs text-zinc-500">
                  No cancelled, refunded, or partial-split bills found.
                </div>
              ) : (
                filteredBills.map((b) => (
                  <div key={b.id} className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs space-y-3 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-zinc-100 pb-2.5">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] font-extrabold px-2.5 py-0.5 rounded-lg bg-zinc-950 text-amber-300">
                            <Store className="w-3 h-3" /> {b.store_code} • {b.store_name}
                          </span>
                          <span className="font-mono font-bold text-sm text-zinc-950">{b.bill_number}</span>
                          <span
                            className={`inline-flex items-center gap-1 uppercase text-[11px] font-bold px-2 py-0.5 rounded-full ${
                              b.is_partial_split ? 'bg-blue-100 text-blue-800' : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {b.is_partial_split ? <Scissors className="w-3 h-3" /> : <Ban className="w-3 h-3" />}
                            {b.is_partial_split ? 'Partial Split (Deducted)' : b.status}
                          </span>
                          <span className="text-[11px] font-mono text-zinc-500">{b.created_at}</span>
                        </div>
                        <div className="text-zinc-600">
                          Customer: <strong>{b.customer_name}</strong> ({b.customer_code}) • {b.customer_phone}
                        </div>
                        {b.cancel_reason && (
                          <div className="text-rose-700 font-medium">
                            Note / Reason: {String(b.cancel_reason).replace(/^PARTIAL_SPLIT:\s*/, '')}
                          </div>
                        )}
                      </div>

                      {onPreviewBill && (
                        <button
                          type="button"
                          onClick={() => onPreviewBill(b.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-900 text-amber-300 font-semibold cursor-pointer"
                        >
                          <Receipt className="w-3.5 h-3.5" /> View Full Bill
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 bg-zinc-50 border border-zinc-200 rounded-xl p-2.5">
                      <div>
                        <div className="text-[10px] text-zinc-500 uppercase">Subtotal</div>
                        <div className="font-bold">{formatRupees(b.subtotal)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-zinc-500 uppercase">Discount</div>
                        <div className="font-bold text-emerald-700">-{formatRupees(b.discount_amount)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-zinc-500 uppercase">Net / Deducted Total</div>
                        <div className="font-extrabold text-rose-700">{formatRupees(b.total_amount)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-zinc-500 uppercase">Paid ({String(b.payment_mode || 'cash').toUpperCase()})</div>
                        <div className="font-bold">{formatRupees(b.paid_amount)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-zinc-500 uppercase">Cancelled By</div>
                        <div className="font-semibold text-zinc-800">{b.cancelled_by_name || b.created_by_name || '—'}</div>
                      </div>
                    </div>

                    {renderPaymentTransactionsTable(b.payments)}

                    {(b.items || []).length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {b.items.map((it) => (
                          <span key={it.id} className="px-2.5 py-1 rounded-lg bg-zinc-100 border border-zinc-200 text-[11px]">
                            <strong className="font-mono">{it.garment_id}</strong> • {it.garment_name} ({it.color}) —{' '}
                            {formatRupees(it.price)} ({STAGE_LABELS[it.workflow_stage] || it.workflow_stage})
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </>
          )}
    </>
  );

  if (asPage) {
    return (
      <div className="space-y-4 no-print">
        {/* Page Overview Card — matches Daily Reports & Import layout */}
        <div className="bg-white border border-zinc-200 rounded-2xl p-4 space-y-4 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center shrink-0">
                <Ban className="w-4 h-4 text-rose-600" />
              </div>
              <div>
                <h2 className="font-bold text-sm text-zinc-900">
                  Cancellations, Refunds &amp; Payment Details
                </h2>
                <p className="text-xs text-zinc-500">
                  Store-wise cancellations, partial splits, refund ledger &amp; complete payment history
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              {drawerTab === 'queue' && (
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white font-medium"
                >
                  <option value="all">All Status</option>
                  <option value="pending">Pending Only</option>
                  <option value="approved">Approved Only</option>
                  <option value="rejected">Rejected Only</option>
                </select>
              )}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search bill, store, customer..."
                  className="border border-zinc-300 rounded-lg pl-7 pr-3 py-1.5 w-48 sm:w-56"
                />
              </div>
            </div>
          </div>

          {/* Summary KPI Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3">
              <div className="text-[11px] font-semibold text-amber-900">Pending Approvals</div>
              <div className="text-lg font-extrabold text-zinc-950">{totals.pending}</div>
            </div>
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-3">
              <div className="text-[11px] font-semibold text-rose-800">Total Refunded Paid</div>
              <div className="text-lg font-extrabold text-rose-700">{formatRupees(totals.totalRefunded)}</div>
            </div>
            <div className="bg-zinc-100 border border-zinc-200 rounded-xl p-3">
              <div className="text-[11px] font-semibold text-zinc-700">Full Cancelled Bills</div>
              <div className="text-lg font-extrabold text-zinc-950">{totals.totalCancelledBills}</div>
            </div>
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-3">
              <div className="text-[11px] font-semibold text-blue-900">Partial Splits ({totals.partialCount})</div>
              <div className="text-lg font-extrabold text-blue-900">{formatRupees(totals.partialAmount)}</div>
            </div>
          </div>

          {/* View Switcher Pills */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs pt-1 border-t border-zinc-100">
            {[
              { id: 'queue', label: `Approval Queue (${filteredRequests.length})` },
              { id: 'refunds', label: `Refund Transactions (${filteredRefunds.length})` },
              { id: 'bills', label: `Cancelled & Partial Bills (${filteredBills.length})` }
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setDrawerTab(t.id)}
                className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer transition ${
                  drawerTab === t.id
                    ? 'bg-zinc-900 text-amber-300 shadow-xs'
                    : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Store-Wise Refund & Cancellation Breakdown Dropdown */}
        {storeSummary.length > 0 && (
          <div className="bg-white border border-zinc-200 rounded-2xl p-4 space-y-2.5 shadow-2xs">
            <h3 className="font-bold text-xs uppercase tracking-wider text-zinc-700 flex items-center gap-1.5">
              <Store className="w-3.5 h-3.5 text-amber-600" /> Store-Wise Refund &amp; Cancellation Breakdown (Select Store)
            </h3>
            {renderStoreDropdown(false)}
          </div>
        )}

        {/* Full-Page Body Cards / Tables */}
        <div className="space-y-4">
          {bodyContent}
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs no-print">
      <div className="w-full max-w-4xl bg-zinc-50 h-full shadow-2xl flex flex-col">
        {/* Top Dark Header */}
        <div className="bg-zinc-950 text-white px-5 py-4 flex items-center justify-between border-b border-amber-500/30 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-rose-500/20 border border-rose-400/40 flex items-center justify-center">
              <Ban className="w-5 h-5 text-rose-300" />
            </div>
            <div>
              <h2 className="font-bold text-base text-amber-200">
                Cancellations, Refunds &amp; Payment Details
              </h2>
              <p className="text-xs text-zinc-400">
                Store-wise cancellations, partial splits, refund ledger &amp; complete payment history
              </p>
            </div>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Summary KPI Strip */}
        <div className="bg-white border-b border-zinc-200 px-5 py-3 grid grid-cols-2 sm:grid-cols-4 gap-2.5 shrink-0">
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-2.5">
            <div className="text-[11px] font-semibold text-amber-900">Pending Approvals</div>
            <div className="text-lg font-extrabold text-zinc-950">{totals.pending}</div>
          </div>
          <div className="bg-rose-50 border border-rose-200 rounded-xl p-2.5">
            <div className="text-[11px] font-semibold text-rose-800">Total Refunded Paid</div>
            <div className="text-lg font-extrabold text-rose-700">{formatRupees(totals.totalRefunded)}</div>
          </div>
          <div className="bg-zinc-100 border border-zinc-200 rounded-xl p-2.5">
            <div className="text-[11px] font-semibold text-zinc-700">Full Cancelled Bills</div>
            <div className="text-lg font-extrabold text-zinc-950">{totals.totalCancelledBills}</div>
          </div>
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-2.5">
            <div className="text-[11px] font-semibold text-blue-900">Partial Splits ({totals.partialCount})</div>
            <div className="text-lg font-extrabold text-blue-900">{formatRupees(totals.partialAmount)}</div>
          </div>
        </div>

        {/* Store-Wise Refund Breakdown Dropdown */}
        {storeSummary.length > 0 && (
          <div className="bg-zinc-900 text-zinc-100 px-5 py-3 border-b border-zinc-800 shrink-0">
            <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300 mb-2 flex items-center gap-1.5">
              <Store className="w-3.5 h-3.5" /> Store-Wise Refund &amp; Cancellation Breakdown (Select Store)
            </div>
            {renderStoreDropdown(true)}
          </div>
        )}

        {/* Drawer Controls: Tabs, Status Filter, Search */}
        <div className="bg-white border-b border-zinc-200 px-5 py-3 flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'queue', label: `Approval Queue (${filteredRequests.length})` },
              { id: 'refunds', label: `Refund Transactions (${filteredRefunds.length})` },
              { id: 'bills', label: `Cancelled & Partial Bills (${filteredBills.length})` }
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setDrawerTab(t.id)}
                className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer transition ${
                  drawerTab === t.id
                    ? 'bg-zinc-900 text-amber-300 shadow-xs'
                    : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {drawerTab === 'queue' && (
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white font-medium"
              >
                <option value="all">All Status</option>
                <option value="pending">Pending Only</option>
                <option value="approved">Approved Only</option>
                <option value="rejected">Rejected Only</option>
              </select>
            )}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search bill, store, customer..."
                className="border border-zinc-300 rounded-lg pl-7 pr-3 py-1.5 w-48 sm:w-56"
              />
            </div>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {bodyContent}
        </div>
      </div>
    </div>
  );
}

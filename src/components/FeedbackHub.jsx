import React, { useEffect, useMemo, useState } from 'react';
import {
  MessageSquare,
  Star,
  Store,
  Search,
  Plus,
  X,
  Receipt,
  Send,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Tag,
  Sparkles,
  Trash2
} from 'lucide-react';
import { apiFetch } from '../api';
import StoreFilterDropdown from './StoreFilterDropdown';

export const FEEDBACK_CATEGORIES = [
  { id: 'customer_service', label: 'Customer Service', badge: 'bg-blue-100 text-blue-800 border-blue-200' },
  { id: 'garment_care', label: 'Garment Care & Wash', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  { id: 'product_quality', label: 'Product & Packaging', badge: 'bg-purple-100 text-purple-800 border-purple-200' },
  { id: 'delivery_pickup', label: 'Pickup & Delivery', badge: 'bg-amber-100 text-amber-900 border-amber-200' },
  { id: 'workshop_qc', label: 'Workshop & QC', badge: 'bg-indigo-100 text-indigo-800 border-indigo-200' },
  { id: 'complaint', label: 'Complaint / Issue', badge: 'bg-rose-100 text-rose-800 border-rose-200' },
  { id: 'suggestion', label: 'Suggestion', badge: 'bg-zinc-200 text-zinc-800 border-zinc-300' }
];

const SOURCE_LABELS = {
  store_admin: 'Store Counter',
  workshop: 'Central Workshop',
  super_admin: 'Owner / Direct',
  customer_walkin: 'Customer Walk-In',
  whatsapp: 'WhatsApp Reply'
};

const PRODUCT_QUICK_TAGS = [
  'Dry Clean Finish',
  'Wash & Fold',
  'Wash & Iron',
  'Steam Iron',
  'Stain Removal',
  'Special Packing',
  'Hanger Top-Up',
  'Hard Starch',
  'Fabric Barcode Tag',
  'Evening Delivery'
];

function getCategoryMeta(id) {
  return FEEDBACK_CATEGORIES.find((c) => c.id === id) || FEEDBACK_CATEGORIES[0];
}

function renderStars(count, sizeClass = 'w-3.5 h-3.5') {
  const n = Math.max(0, Math.min(5, Math.round(Number(count) || 0)));
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${n} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          className={`${sizeClass} ${i <= n ? 'text-amber-500 fill-amber-400' : 'text-zinc-300'}`}
        />
      ))}
    </span>
  );
}

export default function FeedbackHub({
  mode = 'super_admin', // 'super_admin' | 'store_admin' | 'workshop'
  stores = [],
  storeId = null,
  customers = [],
  bills = [],
  prefill = null,
  onClearPrefill = null,
  onDataChanged = null,
  onPreviewBill = null,
  compact = false
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);

  // Filters
  const [typeFilter, setTypeFilter] = useState('all');
  const [storeFilter, setStoreFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [ratingFilter, setRatingFilter] = useState('all'); // 'all' | '5' | '4plus' | 'low'
  const [search, setSearch] = useState('');

  // Create new feedback form state
  const [showForm, setShowForm] = useState(Boolean(prefill));
  const [form, setForm] = useState(() => ({
    feedbackType: prefill?.feedbackType || (mode === 'workshop' ? 'workshop_qc' : 'customer_service'),
    sourcePanel: prefill?.sourcePanel || (mode === 'workshop' ? 'workshop' : mode === 'super_admin' ? 'super_admin' : 'store_admin'),
    storeId: prefill?.storeId || storeId || (stores[0]?.id ? String(stores[0].id) : ''),
    customerId: prefill?.customerId ? String(prefill.customerId) : '',
    billId: prefill?.billId ? String(prefill.billId) : '',
    garmentItemId: prefill?.garmentItemId ? String(prefill.garmentItemId) : '',
    barcode: prefill?.barcode || '',
    rating: prefill?.rating || 5,
    productName: prefill?.productName || '',
    subject: prefill?.subject || '',
    message: prefill?.message || ''
  }));

  // Inline Super Admin reply edits per feedback row
  const [replyDrafts, setReplyDrafts] = useState({});

  const showFlash = (msg, type = 'success') => {
    setStatusMsg({ msg, type });
    setTimeout(() => setStatusMsg(null), 3500);
  };

  useEffect(() => {
    if (prefill) {
      setShowForm(true);
      setForm((prev) => ({
        ...prev,
        feedbackType: prefill.feedbackType || prev.feedbackType,
        sourcePanel: prefill.sourcePanel || prev.sourcePanel,
        storeId: prefill.storeId ? String(prefill.storeId) : prev.storeId,
        customerId: prefill.customerId ? String(prefill.customerId) : '',
        billId: prefill.billId ? String(prefill.billId) : '',
        garmentItemId: prefill.garmentItemId ? String(prefill.garmentItemId) : '',
        productName: prefill.productName || '',
        subject: prefill.subject || '',
        message: prefill.message || ''
      }));
    }
  }, [prefill]);

  const endpointBase =
    mode === 'super_admin'
      ? '/api/admin/feedbacks'
      : mode === 'workshop'
        ? '/api/workshop/feedbacks'
        : '/api/store/feedbacks';

  const loadFeedbacks = async () => {
    setLoading(true);
    try {
      const qs = mode === 'store_admin' && storeId ? `?storeId=${storeId}` : '';
      const res = await apiFetch(`${endpointBase}${qs}`);
      setData(res);
    } catch (err) {
      showFlash(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFeedbacks();
  }, [mode, storeId]);

  const feedbacks = data?.feedbacks || [];
  const summary = data?.summary || {
    totalCount: 0,
    openCount: 0,
    inReviewCount: 0,
    resolvedCount: 0,
    complaintsCount: 0,
    positiveCount: 0,
    avgRating: 0,
    ratingBreakdown: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
    typeBreakdown: []
  };
  const storeSummary = data?.storeSummary || [];

  const filteredFeedbacks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return feedbacks.filter((f) => {
      if (typeFilter !== 'all' && f.feedback_type !== typeFilter) return false;
      if (mode === 'super_admin' && storeFilter !== 'all' && String(f.store_id) !== String(storeFilter)) return false;
      if (statusFilter !== 'all' && f.status !== statusFilter) return false;
      if (ratingFilter === '5' && Number(f.rating) !== 5) return false;
      if (ratingFilter === '4plus' && Number(f.rating) < 4) return false;
      if (ratingFilter === 'low' && Number(f.rating) > 2) return false;
      if (!q) return true;
      return [
        f.subject,
        f.message,
        f.product_name,
        f.store_code,
        f.store_name,
        f.customer_name,
        f.customer_code,
        f.customer_phone,
        f.bill_number,
        f.garment_id,
        f.garment_name,
        f.service_name,
        f.submitted_by_name,
        f.admin_reply
      ].some((v) => String(v || '').toLowerCase().includes(q));
    });
  }, [feedbacks, typeFilter, storeFilter, statusFilter, ratingFilter, search, mode]);

  const selectedBillObj = useMemo(
    () => bills.find((b) => String(b.id) === String(form.billId)) || null,
    [bills, form.billId]
  );

  const handleCreateFeedback = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        feedbackType: form.feedbackType,
        sourcePanel: form.sourcePanel,
        storeId: mode === 'store_admin' ? storeId : form.storeId ? Number(form.storeId) : null,
        customerId: form.customerId ? Number(form.customerId) : null,
        billId: form.billId ? Number(form.billId) : null,
        garmentItemId: form.garmentItemId ? Number(form.garmentItemId) : null,
        barcode: form.barcode?.trim() || undefined,
        rating: Number(form.rating),
        productName: form.productName.trim(),
        subject: form.subject.trim(),
        message: form.message.trim()
      };
      await apiFetch(endpointBase, { method: 'POST', body: payload });
      setForm({
        feedbackType: mode === 'workshop' ? 'workshop_qc' : 'customer_service',
        sourcePanel: mode === 'workshop' ? 'workshop' : mode === 'super_admin' ? 'super_admin' : 'store_admin',
        storeId: storeId ? String(storeId) : stores[0]?.id ? String(stores[0].id) : '',
        customerId: '',
        billId: '',
        garmentItemId: '',
        barcode: '',
        rating: 5,
        productName: '',
        subject: '',
        message: ''
      });
      if (!compact) setShowForm(false);
      onClearPrefill?.();
      await loadFeedbacks();
      onDataChanged?.();
      showFlash('Feedback saved successfully');
    } catch (err) {
      showFlash(err.message, 'error');
    }
  };

  const handleSaveReply = async (fb) => {
    const draft = replyDrafts[fb.id] || {};
    const status = draft.status ?? fb.status;
    const adminReply = draft.adminReply ?? fb.admin_reply ?? '';
    try {
      await apiFetch(`/api/admin/feedbacks/${fb.id}`, {
        method: 'PATCH',
        body: { status, adminReply }
      });
      await loadFeedbacks();
      onDataChanged?.();
      showFlash(`Feedback #${fb.id} updated (${status.replace('_', ' ')})`);
    } catch (err) {
      showFlash(err.message, 'error');
    }
  };

  const handleDelete = async (fb) => {
    if (!window.confirm(`Delete feedback #${fb.id}?`)) return;
    try {
      await apiFetch(`/api/admin/feedbacks/${fb.id}`, { method: 'DELETE' });
      await loadFeedbacks();
      onDataChanged?.();
      showFlash(`Feedback #${fb.id} deleted`);
    } catch (err) {
      showFlash(err.message, 'error');
    }
  };

  return (
    <div className="space-y-4 no-print">
      {statusMsg && (
        <div
          className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            statusMsg.type === 'error'
              ? 'bg-rose-50 text-rose-800 border-rose-200'
              : 'bg-emerald-50 text-emerald-900 border-emerald-200'
          }`}
        >
          {statusMsg.type === 'error' ? <AlertTriangle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
          {statusMsg.msg}
        </div>
      )}

      {/* Header + Overview Card (matches Daily Reports & Import clean page styling) */}
      <div className="bg-white border border-zinc-200 rounded-2xl p-4 space-y-4 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center shrink-0">
              <MessageSquare className="w-4 h-4 text-amber-800" />
            </div>
            <div>
              <h2 className="font-bold text-sm text-zinc-900">
                {mode === 'super_admin'
                  ? 'All-Store Customer, Garment & Product Feedback Center'
                  : mode === 'workshop'
                    ? 'Workshop QC, Garment & Product Quality Feedback'
                    : 'Store Customer, Product & Delivery Feedback'}
              </h2>
              <p className="text-xs text-zinc-500">
                Customer service, garment wash/stain care, packaging &amp; product quality, delivery speed, workshop QC, complaints &amp; suggestions
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (showForm) onClearPrefill?.();
              setShowForm((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 bg-zinc-900 hover:bg-zinc-800 text-amber-300 font-semibold px-3.5 py-2 rounded-xl text-xs cursor-pointer"
          >
            {showForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            {showForm ? 'Close Form' : 'Record Feedback'}
          </button>
        </div>

        {/* Summary KPI Strip */}
        {!compact && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <div className="bg-zinc-950 text-white rounded-xl p-3 border border-amber-500/30">
              <div className="text-[11px] font-semibold text-zinc-400">Overall Rating</div>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="text-lg font-extrabold text-amber-300">{summary.avgRating || '0.0'}</span>
                <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
              </div>
              <div className="text-[10px] text-zinc-400">{summary.totalCount} total entries</div>
            </div>
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3">
              <div className="text-[11px] font-semibold text-amber-900">Open / In Review</div>
              <div className="text-lg font-extrabold text-zinc-950">{summary.openCount + summary.inReviewCount}</div>
              <div className="text-[10px] text-amber-800">{summary.openCount} awaiting response</div>
            </div>
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3">
              <div className="text-[11px] font-semibold text-emerald-800">4–5 ★ Positive</div>
              <div className="text-lg font-extrabold text-emerald-700">{summary.positiveCount}</div>
              <div className="text-[10px] text-emerald-700">Happy customers &amp; QC</div>
            </div>
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-3">
              <div className="text-[11px] font-semibold text-rose-800">Complaints / Low ★</div>
              <div className="text-lg font-extrabold text-rose-700">{summary.complaintsCount}</div>
              <div className="text-[10px] text-rose-700">Needs attention</div>
            </div>
            <div className="bg-zinc-100 border border-zinc-200 rounded-xl p-3">
              <div className="text-[11px] font-semibold text-zinc-700">Resolved / Closed</div>
              <div className="text-lg font-extrabold text-zinc-950">{summary.resolvedCount}</div>
              <div className="text-[10px] text-zinc-600">Action completed</div>
            </div>
          </div>
        )}

        {/* Record Feedback Form */}
        {showForm && (
          <form onSubmit={handleCreateFeedback} className="bg-zinc-50 border border-amber-300 rounded-2xl p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-zinc-900 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-600" /> Log New Customer / Product / Service Feedback
              </h3>
              <div className="flex items-center gap-1">
                <span className="text-zinc-600 font-semibold mr-1">Rating:</span>
                {[1, 2, 3, 4, 5].map((starVal) => (
                  <button
                    key={starVal}
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, rating: starVal }))}
                    className="p-0.5 cursor-pointer hover:scale-110 transition"
                    title={`${starVal} Star`}
                  >
                    <Star
                      className={`w-5 h-5 ${
                        starVal <= Number(form.rating) ? 'text-amber-500 fill-amber-400' : 'text-zinc-300'
                      }`}
                    />
                  </button>
                ))}
                <span className="ml-1 font-bold text-zinc-800">{form.rating}/5</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="font-semibold text-zinc-700">Feedback Category *</label>
                <select
                  value={form.feedbackType}
                  onChange={(e) => setForm((p) => ({ ...p, feedbackType: e.target.value }))}
                  className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-2 bg-white"
                >
                  {FEEDBACK_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-semibold text-zinc-700">Source Channel</label>
                <select
                  value={form.sourcePanel}
                  onChange={(e) => setForm((p) => ({ ...p, sourcePanel: e.target.value }))}
                  className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-2 bg-white"
                >
                  {Object.entries(SOURCE_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </div>

              {mode === 'super_admin' && stores.length > 0 && (
                <div>
                  <label className="font-semibold text-zinc-700">Store</label>
                  <select
                    value={form.storeId}
                    onChange={(e) => setForm((p) => ({ ...p, storeId: e.target.value }))}
                    className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-2 bg-white"
                  >
                    <option value="">Central / All Stores</option>
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {mode === 'workshop' && (
                <div>
                  <label className="font-semibold text-zinc-700">Garment ID / Barcode (Optional)</label>
                  <input
                    type="text"
                    value={form.barcode}
                    onChange={(e) => setForm((p) => ({ ...p, barcode: e.target.value.toUpperCase() }))}
                    placeholder="e.g. CHA-1202-00045-01"
                    className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-2 bg-white font-mono"
                  />
                </div>
              )}

              {mode === 'store_admin' && bills.length > 0 && (
                <div>
                  <label className="font-semibold text-zinc-700">Link Bill (Optional)</label>
                  <select
                    value={form.billId}
                    onChange={(e) => {
                      const bId = e.target.value;
                      const found = bills.find((b) => String(b.id) === String(bId));
                      setForm((p) => ({
                        ...p,
                        billId: bId,
                        customerId: found ? String(found.customer_id) : p.customerId,
                        garmentItemId: ''
                      }));
                    }}
                    className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-2 bg-white font-mono"
                  >
                    <option value="">— No specific bill —</option>
                    {bills.slice(0, 60).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bill_number} — {b.customer_name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {mode === 'store_admin' && (customers.length > 0 || selectedBillObj) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {customers.length > 0 && (
                  <div>
                    <label className="font-semibold text-zinc-700">Customer (Optional)</label>
                    <select
                      value={form.customerId}
                      onChange={(e) => setForm((p) => ({ ...p, customerId: e.target.value }))}
                      className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-2 bg-white"
                    >
                      <option value="">— Walk-in / General —</option>
                      {customers.slice(0, 80).map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.customer_code}) • {c.phone}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {selectedBillObj?.items?.length > 0 && (
                  <div>
                    <label className="font-semibold text-zinc-700">Specific Garment / Product (Optional)</label>
                    <select
                      value={form.garmentItemId}
                      onChange={(e) => setForm((p) => ({ ...p, garmentItemId: e.target.value }))}
                      className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-2 bg-white"
                    >
                      <option value="">— Whole Bill —</option>
                      {selectedBillObj.items.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.garment_id} • {it.garment_name} ({it.color}) — {it.service_name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="font-semibold text-zinc-700">Garment / Product / Service Item</label>
                <input
                  type="text"
                  value={form.productName}
                  onChange={(e) => setForm((p) => ({ ...p, productName: e.target.value }))}
                  placeholder="e.g. Silk Saree Dry Clean, Special Packing, Stain Removal..."
                  className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-2 bg-white"
                />
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {PRODUCT_QUICK_TAGS.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, productName: tag }))}
                      className={`text-[10px] px-2 py-0.5 rounded-full border cursor-pointer ${
                        form.productName === tag
                          ? 'bg-zinc-900 text-amber-300 border-zinc-900 font-semibold'
                          : 'bg-white text-zinc-600 border-zinc-300 hover:bg-zinc-100'
                      }`}
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div>
                  <label className="font-semibold text-zinc-700">Subject / Summary</label>
                  <input
                    type="text"
                    value={form.subject}
                    onChange={(e) => setForm((p) => ({ ...p, subject: e.target.value }))}
                    placeholder="Short title (e.g. Fast stain removal or packaging tear)"
                    className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-2 bg-white"
                  />
                </div>
                <div>
                  <label className="font-semibold text-zinc-700">Detailed Feedback *</label>
                  <textarea
                    rows={2}
                    value={form.message}
                    onChange={(e) => setForm((p) => ({ ...p, message: e.target.value }))}
                    placeholder="Write full customer or product feedback details..."
                    className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-2 bg-white"
                    required
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  onClearPrefill?.();
                }}
                className="px-3 py-1.5 rounded-lg border border-zinc-300 bg-white text-zinc-700 font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-zinc-900 text-amber-300 font-semibold cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" /> Submit Feedback
              </button>
            </div>
          </form>
        )}

        {/* Filters & Category Switcher */}
        <div className="space-y-2.5 pt-1 border-t border-zinc-100 text-xs">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setTypeFilter('all')}
              className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer transition ${
                typeFilter === 'all' ? 'bg-zinc-900 text-amber-300 shadow-xs' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
              }`}
            >
              All Types ({summary.totalCount})
            </button>
            {FEEDBACK_CATEGORIES.map((cat) => {
              const stat = summary.typeBreakdown.find((b) => b.feedback_type === cat.id);
              const cnt = stat?.count || 0;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setTypeFilter(cat.id)}
                  className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer transition ${
                    typeFilter === cat.id
                      ? 'bg-zinc-900 text-amber-300 shadow-xs'
                      : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                  }`}
                >
                  {cat.label} ({cnt})
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search customer, garment, product, bill #, or comment..."
                className="w-full border border-zinc-300 rounded-lg pl-8 pr-3 py-1.5 bg-white"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white font-medium"
            >
              <option value="all">All Status</option>
              <option value="open">Open Only</option>
              <option value="in_review">In Review</option>
              <option value="resolved">Resolved</option>
              <option value="closed">Closed</option>
            </select>

            <select
              value={ratingFilter}
              onChange={(e) => setRatingFilter(e.target.value)}
              className="border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white font-medium"
            >
              <option value="all">All Ratings</option>
              <option value="5">5 ★ Only</option>
              <option value="4plus">4★ – 5★ Positive</option>
              <option value="low">1★ – 2★ Needs Action</option>
            </select>
          </div>
        </div>
      </div>

      {/* Store-Wise Feedback Summary Dropdown (Super Admin Only) */}
      {mode === 'super_admin' && storeSummary.length > 0 && (
        <div className="bg-white border border-zinc-200 rounded-2xl p-4 space-y-2.5 shadow-2xs">
          <h3 className="font-bold text-xs uppercase tracking-wider text-zinc-700 flex items-center gap-1.5">
            <Store className="w-3.5 h-3.5 text-amber-600" /> Store-Wise Feedback Summary (Select Store)
          </h3>
          <StoreFilterDropdown
            stores={storeSummary}
            value={storeFilter}
            onChange={setStoreFilter}
            allStats={`Avg: ${summary.avgRating || '0.0'} ★ • Total: ${summary.totalCount}`}
            renderBadge={(st) =>
              st.open_count > 0 ? (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-zinc-950 font-bold text-[10px] shrink-0">
                  {st.open_count} open
                </span>
              ) : null
            }
            renderMeta={(st) => (
              <>
                Avg: <strong>{st.avg_rating || '—'} ★</strong> ({st.total_count}) • Complaints: {st.negative_count}
              </>
            )}
          />
        </div>
      )}

      {/* Feedback List */}
      <div className="space-y-3">
        {loading && feedbacks.length === 0 ? (
          <div className="bg-white border border-zinc-200 rounded-2xl p-8 text-center text-xs text-zinc-500">
            Loading feedbacks...
          </div>
        ) : filteredFeedbacks.length === 0 ? (
          <div className="bg-white border border-zinc-200 rounded-2xl p-8 text-center text-xs text-zinc-500">
            No feedbacks match the selected filters. Click &ldquo;Record Feedback&rdquo; to add customer or product feedback.
          </div>
        ) : (
          filteredFeedbacks.map((fb) => {
            const cat = getCategoryMeta(fb.feedback_type);
            const draft = replyDrafts[fb.id] || { status: fb.status, adminReply: fb.admin_reply || '' };
            return (
              <div key={fb.id} className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs space-y-3 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-zinc-100 pb-3">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {fb.store_code ? (
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] font-extrabold px-2.5 py-0.5 rounded-lg bg-zinc-950 text-amber-300">
                          <Store className="w-3 h-3" /> {fb.store_code} • {fb.store_name}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] font-extrabold px-2.5 py-0.5 rounded-lg bg-zinc-800 text-zinc-100">
                          CENTRAL
                        </span>
                      )}

                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${cat.badge}`}>
                        {cat.label}
                      </span>

                      <span className="px-2 py-0.5 rounded-full bg-zinc-100 border border-zinc-200 text-zinc-700 text-[11px] font-medium">
                        {SOURCE_LABELS[fb.source_panel] || fb.source_panel}
                      </span>

                      <span
                        className={`uppercase text-[11px] font-bold px-2 py-0.5 rounded-full ${
                          fb.status === 'open'
                            ? 'bg-amber-200 text-amber-950'
                            : fb.status === 'in_review'
                              ? 'bg-blue-100 text-blue-900'
                              : fb.status === 'resolved'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-zinc-200 text-zinc-700'
                        }`}
                      >
                        {String(fb.status).replace('_', ' ')}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {renderStars(fb.rating)}
                      <span className="font-bold text-zinc-900">{fb.rating}/5</span>
                      {fb.subject && <span className="font-bold text-sm text-zinc-950">• {fb.subject}</span>}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-zinc-600">
                      {fb.customer_name && (
                        <span>
                          Customer: <strong className="text-zinc-900">{fb.customer_name}</strong> ({fb.customer_code}) •{' '}
                          {fb.customer_phone}
                        </span>
                      )}
                      {fb.bill_number && (
                        <span className="font-mono font-semibold text-zinc-800 bg-zinc-100 px-2 py-0.5 rounded">
                          Bill: {fb.bill_number}
                        </span>
                      )}
                      {fb.garment_id && (
                        <span className="font-mono font-semibold text-amber-900 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                          {fb.garment_id} • {fb.garment_name} ({fb.garment_color}) — {fb.service_name}
                        </span>
                      )}
                      {fb.product_name && (
                        <span className="inline-flex items-center gap-1 bg-purple-50 text-purple-900 border border-purple-200 px-2 py-0.5 rounded font-medium">
                          <Tag className="w-3 h-3" /> {fb.product_name}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-zinc-500">
                      <Clock className="w-3 h-3" /> {fb.created_at}
                    </span>
                    {mode === 'super_admin' && fb.bill_id && onPreviewBill && (
                      <button
                        type="button"
                        onClick={() => onPreviewBill(fb.bill_id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-900 font-semibold cursor-pointer"
                      >
                        <Receipt className="w-3.5 h-3.5 text-amber-700" /> View Bill
                      </button>
                    )}
                    {mode === 'super_admin' && (
                      <button
                        type="button"
                        onClick={() => handleDelete(fb)}
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                        title="Delete Feedback"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Detailed Message */}
                <p className="text-zinc-800 leading-relaxed bg-zinc-50 border border-zinc-200 rounded-xl p-3">
                  {fb.message}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
                  <span>Logged by: <strong className="text-zinc-700">{fb.submitted_by_name || 'System'}</strong></span>
                  {fb.replied_by_name && (
                    <span>Last response by <strong>{fb.replied_by_name}</strong> at {fb.replied_at}</span>
                  )}
                </div>

                {/* Existing Reply for non-super-admin views */}
                {mode !== 'super_admin' && fb.admin_reply && (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5 text-emerald-950">
                    <span className="font-bold">Super Admin Reply: </span>
                    {fb.admin_reply}
                  </div>
                )}

                {/* Super Admin Reply & Status Controls */}
                {mode === 'super_admin' && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-100">
                    <select
                      value={draft.status}
                      onChange={(e) =>
                        setReplyDrafts((p) => ({
                          ...p,
                          [fb.id]: { ...draft, status: e.target.value }
                        }))
                      }
                      className="border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white font-semibold"
                    >
                      <option value="open">Open</option>
                      <option value="in_review">In Review</option>
                      <option value="resolved">Resolved</option>
                      <option value="closed">Closed</option>
                    </select>
                    <input
                      type="text"
                      value={draft.adminReply}
                      onChange={(e) =>
                        setReplyDrafts((p) => ({
                          ...p,
                          [fb.id]: { ...draft, adminReply: e.target.value }
                        }))
                      }
                      placeholder="Write owner action / customer resolution reply..."
                      className="flex-1 min-w-[220px] border border-zinc-300 rounded-lg px-3 py-1.5 bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveReply(fb)}
                      className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-amber-300 font-semibold cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Save Response
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

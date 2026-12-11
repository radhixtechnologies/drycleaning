const TOKEN_KEY = 'sdc_auth_token';

let unauthorizedHandler = null;

export function onUnauthorized(handler) {
  unauthorizedHandler = handler;
}

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function apiFetch(path, options = {}) {
  const token = getToken();
  const headers = {
    ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {})
  };

  const res = await fetch(path, {
    ...options,
    headers,
    body:
      options.body && typeof options.body === 'object' && !(options.body instanceof FormData)
        ? JSON.stringify(options.body)
        : options.body
  });

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/csv')) {
    if (!res.ok) throw new Error('Export failed');
    return await res.text();
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token && !path.startsWith('/api/auth/login') && unauthorizedHandler) {
      unauthorizedHandler(data.error || 'Session expired');
    }
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function toLocalIso(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatRupees(amount) {
  return `₹${Number(amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export function calculateClientBillTax({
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
      gstInclusive: inclusive,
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
      gstInclusive: true,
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
    gstInclusive: false,
    cgstAmount,
    sgstAmount,
    gstAmount,
    totalAmount
  };
}

export function buildUpiPaymentUrl({ upiId, payeeName = 'Super Dry Cleaning Studio', amount = 0, note = '' }) {
  const pa = String(upiId || '').trim();
  const amt = Number(amount || 0);
  if (!pa || !(amt > 0)) return '';
  const params = new URLSearchParams({
    pa,
    pn: String(payeeName || 'Super Dry Cleaning Studio').trim(),
    am: amt.toFixed(2),
    cu: 'INR'
  });
  if (note) params.set('tn', String(note).trim().slice(0, 60));
  return `upi://pay?${params.toString()}`;
}

export function resolveBillTaxBreakdown(bill, gstSettings = null) {
  if (!bill) {
    return calculateClientBillTax({ subtotal: 0, discountPercent: 0, gstRatePercent: 18, gstInclusive: true });
  }
  const upiId = bill.upi_id || gstSettings?.upi_id || 'superdrycleaners@upi';
  const upiPayeeName =
    bill.upi_payee_name || gstSettings?.upi_payee_name || bill.business_name || gstSettings?.business_name || 'Super Dry Cleaning Studio';
  const hasSavedGst = bill.gst_rate_percent !== null && bill.gst_rate_percent !== undefined;
  if (hasSavedGst) {
    const rate = Number(bill.gst_rate_percent);
    const inclusive =
      bill.gst_inclusive === null || bill.gst_inclusive === undefined ? true : Boolean(bill.gst_inclusive);
    const discountAmount =
      bill.discount_amount != null
        ? Number(bill.discount_amount)
        : Math.round((Number(bill.subtotal || 0) * Number(bill.discount_percent || 0)) / 100);
    return {
      subtotal: Number(bill.subtotal || 0),
      discountAmount,
      taxableAmount: Number(bill.taxable_amount || 0),
      gstRatePercent: rate,
      gstInclusive: inclusive,
      cgstAmount: Number(bill.cgst_amount || 0),
      sgstAmount: Number(bill.sgst_amount || 0),
      gstAmount: Number(bill.gst_amount || 0),
      totalAmount: Number(bill.total_amount || 0),
      gstin: bill.gstin || gstSettings?.gstin || '',
      customerGstin: bill.customer_gstin || '',
      businessName: bill.business_name || gstSettings?.business_name || 'Super Dry Cleaning Studio',
      businessAddress: bill.business_address || gstSettings?.business_address || '',
      upiId,
      upiPayeeName
    };
  }

  const fallbackRate = Number(gstSettings?.gst_rate_percent ?? 18);
  const calc = calculateClientBillTax({
    subtotal: Number(bill.subtotal || 0),
    discountPercent: Number(bill.discount_percent || 0),
    gstRatePercent: fallbackRate,
    gstInclusive: true
  });
  return {
    ...calc,
    totalAmount: Number(bill.total_amount ?? calc.totalAmount),
    gstin: bill.gstin || gstSettings?.gstin || '',
    customerGstin: bill.customer_gstin || '',
    businessName: bill.business_name || gstSettings?.business_name || 'Super Dry Cleaning Studio',
    businessAddress: bill.business_address || gstSettings?.business_address || '',
    upiId,
    upiPayeeName
  };
}

export const STAGE_LABELS = {
  billed: 'Billed (At Store)',
  sent_to_workshop: 'Sent to Workshop',
  workshop_arrived: 'Workshop Arrived',
  washing: 'Washing / Dry Cleaning',
  finishing: 'Steam Iron / Finishing',
  quality_check: 'Quality Check',
  reprocess: 'QC Re-process',
  dispatched_to_store: 'Dispatched to Store',
  received_at_store: 'Received at Store (Ready)',
  delivered: 'Delivered'
};

export const FILTER_MONTHS = [
  { val: '01', label: 'Jan' },
  { val: '02', label: 'Feb' },
  { val: '03', label: 'Mar' },
  { val: '04', label: 'Apr' },
  { val: '05', label: 'May' },
  { val: '06', label: 'Jun' },
  { val: '07', label: 'Jul' },
  { val: '08', label: 'Aug' },
  { val: '09', label: 'Sep' },
  { val: '10', label: 'Oct' },
  { val: '11', label: 'Nov' },
  { val: '12', label: 'Dec' }
];

export function getDaysInMonth(yr, mon) {
  const y = Number(yr) || new Date().getFullYear();
  const m = Number(mon) || 1;
  return new Date(y, m, 0).getDate();
}

export function getCurrentDateParts(refDate = new Date()) {
  const year = refDate.getFullYear();
  const month = refDate.getMonth() + 1;
  const day = refDate.getDate();
  return {
    year,
    month,
    day,
    iso: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  };
}

/**
 * Computes selectable Year/Month/Day options capped live to current date unless allowFuture=true,
 * so future years, months, and dates never appear beforehand and unlock automatically with time.
 */
export function getTimeBoundedDateOptions(
  value,
  { showDay = true, showMonth = true, minYear = 2000, allowFuture = false, nowParts = getCurrentDateParts() } = {}
) {
  const rawParts = String(value || nowParts.iso).split('-');
  const parsedYear = Number(rawParts[0]) || nowParts.year;
  const maxYear = allowFuture ? Math.max(nowParts.year + 10, parsedYear) : nowParts.year;
  const safeMinYear = Math.min(minYear, maxYear);

  const clampedYearNum = Math.min(maxYear, Math.max(safeMinYear, parsedYear));
  const yr = String(clampedYearNum);

  const maxMonthNum = !allowFuture && clampedYearNum === nowParts.year ? nowParts.month : 12;
  const parsedMonth = Number(rawParts[1]) || 1;
  const clampedMonthNum = Math.min(maxMonthNum, Math.max(1, parsedMonth));
  const mon = String(clampedMonthNum).padStart(2, '0');

  const daysInCalMonth = getDaysInMonth(clampedYearNum, clampedMonthNum);
  const maxDayNum =
    !allowFuture && clampedYearNum === nowParts.year && clampedMonthNum === nowParts.month
      ? Math.min(daysInCalMonth, nowParts.day)
      : daysInCalMonth;
  const parsedDay = Number(rawParts[2]) || 1;
  const clampedDayNum = Math.min(maxDayNum, Math.max(1, parsedDay));
  const day = String(clampedDayNum).padStart(2, '0');

  const yearOptions = Array.from({ length: maxYear - safeMinYear + 1 }, (_, i) => String(safeMinYear + i));
  const monthOptions = FILTER_MONTHS.slice(0, maxMonthNum);
  const dayOptions = Array.from({ length: maxDayNum }, (_, i) => String(i + 1).padStart(2, '0'));

  let normalizedValue;
  if (!showDay && !showMonth) normalizedValue = yr;
  else if (!showDay) normalizedValue = `${yr}-${mon}`;
  else normalizedValue = `${yr}-${mon}-${day}`;

  return { yr, mon, day, yearOptions, monthOptions, dayOptions, normalizedValue, maxYear, maxMonthNum, maxDayNum };
}

export const ROLE_ROUTES = {
  super_admin: '/admin',
  store_admin: '/store',
  workshop: '/workshop'
};

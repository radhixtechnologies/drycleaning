import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';
import { Printer, CheckCircle2, Tag, Layers, Receipt, MessageCircle, Plus, Scissors, Percent } from 'lucide-react';
import { apiFetch, formatRupees, calculateClientBillTax, resolveBillTaxBreakdown, buildUpiPaymentUrl } from '../api';
import UpiQrBox from './UpiQrBox';

function formatShortTagDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return String(dateStr).slice(0, 10);
  const dd = String(d.getDate()).padStart(2, '0');
  const mon = d.toLocaleDateString('en-US', { month: 'short' });
  const yy = String(d.getFullYear()).slice(-2);
  const wk = d.toLocaleDateString('en-US', { weekday: 'short' });
  return `${dd} ${mon} ${yy} ${wk}`;
}

function numberToIndianWords(num) {
  const n = Math.round(Number(num) || 0);
  if (n <= 0) return 'Rupees Zero Only';
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const twoDigit = (v) => (v < 20 ? ones[v] : `${tens[Math.floor(v / 10)]}${v % 10 ? ` ${ones[v % 10]}` : ''}`);
  const threeDigit = (v) => {
    const h = Math.floor(v / 100);
    const rem = v % 100;
    return [h ? `${ones[h]} Hundred` : '', rem ? twoDigit(rem) : ''].filter(Boolean).join(' ');
  };
  let x = n;
  const parts = [];
  const crore = Math.floor(x / 10000000);
  x %= 10000000;
  const lakh = Math.floor(x / 100000);
  x %= 100000;
  const thousand = Math.floor(x / 1000);
  x %= 1000;
  if (crore) parts.push(`${twoDigit(crore)} Crore`);
  if (lakh) parts.push(`${twoDigit(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigit(thousand)} Thousand`);
  if (x) parts.push(threeDigit(x));
  return `Rupees ${parts.join(' ')} Only`;
}

function getServiceShort(name = '') {
  const l = name.toLowerCase();
  if (l.includes('dry')) return 'DC';
  if (l.includes('wash') && l.includes('iron')) return 'WI';
  if (l.includes('wash')) return 'WF';
  if (l.includes('iron') || l.includes('press')) return 'SI';
  return name.slice(0, 3).toUpperCase();
}

function VectorQrCode({ value, className = 'w-28 h-28' }) {
  const [svgMarkup, setSvgMarkup] = useState('');

  useEffect(() => {
    if (!value) return;
    QRCode.toString(String(value), {
      type: 'svg',
      errorCorrectionLevel: 'H',
      margin: 2,
      color: { dark: '#000000', light: '#ffffff' }
    })
      .then((svg) => setSvgMarkup(svg))
      .catch(() => {});
  }, [value]);

  if (!svgMarkup) return null;
  return (
    <div
      className={`${className} bg-white [&>svg]:w-full [&>svg]:h-full [&>svg]:block`}
      aria-label={`QR Code for ${value}`}
      dangerouslySetInnerHTML={{ __html: svgMarkup }}
    />
  );
}

function ThermalWashTag({ item, index, totalCount, bill, tagLayout = 'grid' }) {
  const orderDate = formatShortTagDate(bill.created_at);
  const deliveryDate = formatShortTagDate(bill.delivery_date);
  const isWashTag = item.tag_material !== 'paper_counter';
  const widthCls =
    tagLayout === 'roll_58'
      ? 'w-[200px] p-2.5'
      : tagLayout === 'roll_80'
        ? 'w-[276px] p-3.5'
        : 'w-[230px] p-3';
  const qrCls = tagLayout === 'roll_58' ? 'w-24 h-24' : tagLayout === 'roll_80' ? 'w-32 h-32' : 'w-28 h-28';

  return (
    <div
      className={`tag-card thermal-tag bg-white text-black border border-zinc-400 rounded-md ${widthCls} mx-auto flex flex-col items-center text-center shadow-2xs font-mono`}
    >
      <div className={`${tagLayout === 'roll_58' ? 'text-sm' : 'text-base'} font-extrabold tracking-wider leading-tight`}>
        {bill.bill_number} {bill.store_code}
      </div>

      <div className="my-1 p-0.5 bg-white">
        <VectorQrCode value={item.garment_id} className={qrCls} />
      </div>

      <div className="text-xs font-bold tracking-tight">{item.garment_id}</div>
      <div className="text-xs font-semibold font-sans mt-0.5">
        {bill.customer_name} <span className="text-[10px] font-mono text-zinc-600">({bill.customer_code})</span>
      </div>

      <div className="w-full flex justify-between items-center text-xs font-bold px-3 mt-1">
        <span>{getServiceShort(item.service_name)} ({item.service_name})</span>
        <span>
          {index + 1}/{totalCount}
        </span>
      </div>

      <div className="text-xs font-bold mt-1.5">{deliveryDate}</div>
      <div className="text-base font-extrabold font-sans leading-tight mt-0.5">{item.garment_name}</div>
      <div className="text-[11px] text-zinc-700">{orderDate}</div>

      <div className="text-[11px] font-sans font-medium mt-1 leading-snug">
        {[item.defects, item.color, item.top_ups].filter(Boolean).join(', ') || item.color}
      </div>

      <div className="w-full border-t border-dashed border-zinc-300 mt-1.5 pt-1 flex justify-between items-center text-[11px] font-sans">
        <span className="font-bold">{formatRupees(item.price)}</span>
        <span className="text-[10px] text-zinc-600">
          {bill.store_name} • {isWashTag ? 'Wash Tag' : 'Counter Tag'}
        </span>
      </div>
    </div>
  );
}

function SingleGarmentTag({ item, index, totalCount, bill }) {
  const barcodeSvgRef = useRef(null);

  useEffect(() => {
    if (barcodeSvgRef.current) {
      try {
        JsBarcode(barcodeSvgRef.current, item.barcode_value || item.garment_id, {
          format: 'CODE128',
          width: 1.4,
          height: 36,
          displayValue: false,
          margin: 2
        });
      } catch {
        // Ignore invalid barcode fallback
      }
    }
  }, [item.barcode_value, item.garment_id]);

  const orderDate = String(bill.created_at || '').slice(0, 10);
  const isWashTag = item.tag_material !== 'paper_counter';

  return (
    <div className="tag-card border-2 border-zinc-800 rounded-lg p-3 bg-white text-zinc-900 shadow-sm flex flex-col justify-between gap-2">
      <div className="flex items-start justify-between border-b border-zinc-300 pb-1.5">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-wider text-amber-800">
            Superdrycleaners • {bill.store_name || bill.store_code} ({index + 1}/{totalCount})
          </div>
          <div className="font-mono text-sm font-extrabold tracking-tight text-zinc-950">
            {item.garment_id}
          </div>
        </div>
        <div className="flex flex-col items-end gap-0.5">
          <span
            className={`text-[9px] font-semibold px-1.5 py-0.5 rounded uppercase ${
              isWashTag ? 'bg-amber-100 text-amber-900 border border-amber-300' : 'bg-zinc-100 text-zinc-700 border border-zinc-300'
            }`}
          >
            {isWashTag ? 'Fabric / Heat-Seal Tag' : 'Paper Counter Tag'}
          </span>
          {item.tag_scanned ? (
            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-700">
              <CheckCircle2 className="w-3 h-3" /> Scanned
            </span>
          ) : (
            <span className="text-[10px] font-semibold text-amber-700">Pending Scan</span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 items-center">
        <div className="col-span-2 space-y-0.5 text-xs">
          <div>
            <span className="text-zinc-500">Customer:</span>{' '}
            <span className="font-semibold">{bill.customer_name}</span>{' '}
            <span className="font-mono text-[11px] bg-zinc-100 px-1 rounded">{bill.customer_code}</span>
          </div>
          <div>
            <span className="text-zinc-500">Garment:</span>{' '}
            <span className="font-bold text-zinc-950">
              {item.garment_name} — {item.color}
            </span>
          </div>
          <div>
            <span className="text-zinc-500">Service:</span>{' '}
            <span className="font-semibold">{item.service_name}</span>{' '}
            <span className="text-zinc-500">| Price:</span>{' '}
            <span className="font-bold">{formatRupees(item.price)}</span>
          </div>
          {item.top_ups && (
            <div className="text-[11px] text-amber-800 font-medium">Top-ups: {item.top_ups}</div>
          )}
          <div>
            <span className="text-zinc-500">Defects:</span>{' '}
            <span className="font-medium text-rose-700">{item.defects || 'None recorded'}</span>
          </div>
          <div className="text-[11px] text-zinc-600">
            Order: <span className="font-medium text-zinc-900">{orderDate}</span> • Delivery:{' '}
            <span className="font-bold text-zinc-950">{bill.delivery_date}</span>
          </div>
        </div>

        <div className="flex flex-col items-center justify-center">
          <VectorQrCode value={item.garment_id} className="w-24 h-24 border border-zinc-200 rounded p-0.5" />
        </div>
      </div>

      <div className="border-t border-dashed border-zinc-300 pt-1 flex flex-col items-center">
        <svg ref={barcodeSvgRef} className="max-w-full" />
      </div>
    </div>
  );
}

function CustomerBillInvoice({ bill, items, gstSettings }) {
  const tax = resolveBillTaxBreakdown(bill, gstSettings);
  const discountAmount = tax.discountAmount;
  const balanceDue = Math.max(0, Number(bill.total_amount || 0) - Number(bill.paid_amount || 0));
  const halfRate = Number((tax.gstRatePercent / 2).toFixed(2));

  return (
    <div className="border-2 border-zinc-800 rounded-xl p-5 bg-white text-zinc-900 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-zinc-200 pb-3">
        <div className="flex items-center gap-3">
          <img src="/logo.png" alt="Logo" className="w-12 h-12 rounded-lg bg-white border border-amber-300/60 p-0.5 object-contain" />
          <div>
            <h3 className="font-extrabold text-zinc-950 text-lg tracking-wide">
              {String(tax.businessName || 'SUPER DRY CLEANING STUDIO').toUpperCase()}
            </h3>
            <p className="text-xs text-zinc-600">
              Clean. Care. Class. • {bill.store_name || bill.store_code} ({bill.store_code})
            </p>
            {(tax.gstin || tax.businessAddress) && (
              <p className="text-[11px] text-zinc-500 mt-0.5">
                {tax.gstin ? (
                  <span className="font-mono font-bold text-zinc-800 mr-2">GSTIN: {tax.gstin}</span>
                ) : null}
                {tax.businessAddress ? <span>{tax.businessAddress}</span> : null}
              </p>
            )}
          </div>
        </div>
        <div className="text-right text-xs space-y-0.5">
          <div className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold">Tax / GST Invoice</div>
          <div className="font-mono font-extrabold text-base text-zinc-950">{bill.bill_number}</div>
          <div>Order Date: {String(bill.created_at || '').slice(0, 16).replace('T', ' ')}</div>
          <div className="font-bold text-amber-800">
            Delivery: {bill.delivery_date} (Evening)
            {bill.is_late_pickup ? ' • +1 Day (After 4 PM)' : ''}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-zinc-50 p-3 rounded-lg border border-zinc-200">
        <div className="space-y-0.5">
          <div>
            <span className="text-zinc-500">Customer:</span>{' '}
            <strong className="text-zinc-950">{bill.customer_name}</strong>{' '}
            <span className="font-mono text-[11px] bg-zinc-200 px-1.5 py-0.5 rounded">{bill.customer_code}</span>
          </div>
          <div>
            <span className="text-zinc-500">Phone:</span> <strong>{bill.customer_phone}</strong>
          </div>
          {bill.customer_address && (
            <div>
              <span className="text-zinc-500">Address:</span> <span>{bill.customer_address}</span>
            </div>
          )}
          {tax.customerGstin && (
            <div>
              <span className="text-zinc-500">Customer GSTIN:</span>{' '}
              <span className="font-mono font-bold text-zinc-900">{tax.customerGstin}</span>
            </div>
          )}
        </div>
        <div className="sm:text-right space-y-0.5">
          <div>
            <span className="text-zinc-500">Payment Mode:</span>{' '}
            <strong className="uppercase">{bill.payment_mode || 'cash'}</strong>
          </div>
          <div>
            <span className="text-zinc-500">Total Garments:</span> <strong>{items.length} pcs</strong>
          </div>
          <div>
            <span className="text-zinc-500">GST Tax Slab:</span>{' '}
            <strong>
              {tax.gstRatePercent}% ({tax.gstInclusive ? 'Included in MRP' : 'Added Extra'})
            </strong>
          </div>
          <div>
            <span className="text-zinc-500">Bill Status:</span>{' '}
            <strong className="uppercase">{String(bill.status || '').replace('_', ' ')}</strong>
          </div>
        </div>
      </div>

      {/* Itemized Garments Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="border-y border-zinc-300 bg-zinc-100 text-zinc-700 text-left">
              <th className="py-2 px-2 font-bold">#</th>
              <th className="py-2 px-2 font-bold">Garment ID</th>
              <th className="py-2 px-2 font-bold">Garment &amp; Color</th>
              <th className="py-2 px-2 font-bold">Service</th>
              <th className="py-2 px-2 font-bold">Specifications / Defects</th>
              <th className="py-2 px-2 font-bold text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200">
            {items.map((item, idx) => {
              const specs = [
                item.brand ? `Brand: ${item.brand}` : '',
                item.top_ups ? `Top-ups: ${item.top_ups}` : '',
                item.defects ? `Defects: ${item.defects}` : ''
              ]
                .filter(Boolean)
                .join(' • ');
              return (
                <tr key={item.id || idx}>
                  <td className="py-2 px-2 text-zinc-500">{idx + 1}</td>
                  <td className="py-2 px-2 font-mono font-semibold text-zinc-900">{item.garment_id}</td>
                  <td className="py-2 px-2">
                    <span className="font-semibold text-zinc-950">{item.garment_name}</span>{' '}
                    <span className="text-zinc-600">({item.color})</span>
                  </td>
                  <td className="py-2 px-2 text-zinc-800">{item.service_name}</td>
                  <td className="py-2 px-2 text-[11px] text-zinc-600">{specs || 'Standard'}</td>
                  <td className="py-2 px-2 text-right font-bold text-zinc-950">{formatRupees(item.price)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Totals Summary & Live UPI QR */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4 border-t-2 border-zinc-200 pt-3 text-xs">
        <div className="text-[11px] text-zinc-500 max-w-md space-y-2">
          {balanceDue > 0 && tax.upiId && (
            <UpiQrBox
              compact
              upiId={tax.upiId}
              payeeName={tax.upiPayeeName}
              amount={balanceDue}
              note={`Bill ${bill.bill_number}`}
              title="Scan & Pay Balance via UPI"
            />
          )}
          <div className="text-xs font-semibold text-zinc-800 bg-zinc-50 border border-zinc-200 rounded-lg px-2.5 py-1.5">
            Amount in Words: <span className="font-bold text-zinc-950">{numberToIndianWords(bill.total_amount)}</span>
          </div>
          <p className="font-semibold text-zinc-700">Terms &amp; Conditions:</p>
          <p>• Please present this bill at the counter at the time of garment pickup/delivery.</p>
          <p>• Pre-existing defects &amp; stains noted at intake are processed at customer&apos;s discretion.</p>
        </div>

        <div className="w-full sm:w-72 space-y-1 bg-zinc-50 p-3 rounded-lg border border-zinc-200">
          <div className="flex justify-between">
            <span className="text-zinc-600">Subtotal ({items.length} pcs):</span>
            <span className="font-semibold">{formatRupees(bill.subtotal)}</span>
          </div>
          {Number(bill.discount_percent || 0) > 0 && (
            <div className="flex justify-between text-emerald-700">
              <span>Discount ({bill.discount_percent}%):</span>
              <span>− {formatRupees(discountAmount)}</span>
            </div>
          )}
          <div className="flex justify-between text-zinc-700 border-t border-dashed border-zinc-200 pt-1">
            <span>Taxable Value:</span>
            <span className="font-medium">{formatRupees(tax.taxableAmount)}</span>
          </div>
          {tax.gstRatePercent > 0 ? (
            <>
              <div className="flex justify-between text-zinc-700">
                <span>CGST ({halfRate}%):</span>
                <span>{formatRupees(tax.cgstAmount)}</span>
              </div>
              <div className="flex justify-between text-zinc-700">
                <span>SGST ({halfRate}%):</span>
                <span>{formatRupees(tax.sgstAmount)}</span>
              </div>
              <div className="flex justify-between text-[11px] font-semibold text-amber-800">
                <span>Total GST ({tax.gstRatePercent}% {tax.gstInclusive ? 'Incl.' : 'Extra'}):</span>
                <span>{formatRupees(tax.gstAmount)}</span>
              </div>
            </>
          ) : (
            <div className="flex justify-between text-[11px] text-zinc-500">
              <span>GST (0% / Exempt):</span>
              <span>₹0</span>
            </div>
          )}
          <div className="flex justify-between text-sm font-extrabold border-t border-zinc-300 pt-1 text-zinc-950">
            <span>Net Total:</span>
            <span>{formatRupees(bill.total_amount)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-zinc-600">Paid / Advance:</span>
            <span className="font-semibold text-emerald-700">{formatRupees(bill.paid_amount)}</span>
          </div>
          <div className="flex justify-between font-bold text-rose-700 border-t border-dashed border-zinc-300 pt-1">
            <span>Balance Due:</span>
            <span>{formatRupees(balanceDue)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function BarcodeTagSheet({
  bill,
  gstSettings = null,
  onPrintTags,
  onStartNextBill,
  onWhatsAppSent,
  onPartialBill,
  onUpdateGst
}) {
  const [viewMode, setViewMode] = useState('bill'); // 'bill' | 'thermal'
  const [tagLayout, setTagLayout] = useState('grid'); // 'grid' | 'roll_58' | 'roll_80'
  const [printTarget, setPrintTarget] = useState('all'); // 'all' | 'bill' | 'tags'
  const [waSending, setWaSending] = useState(false);
  const [editingGst, setEditingGst] = useState(false);
  const [savingGst, setSavingGst] = useState(false);
  const resolvedTax = resolveBillTaxBreakdown(bill, gstSettings);
  const [gstDraft, setGstDraft] = useState({
    gstRatePercent: resolvedTax.gstRatePercent,
    gstInclusive: resolvedTax.gstInclusive,
    customerGstin: resolvedTax.customerGstin || ''
  });

  useEffect(() => {
    const next = resolveBillTaxBreakdown(bill, gstSettings);
    setGstDraft({
      gstRatePercent: next.gstRatePercent,
      gstInclusive: next.gstInclusive,
      customerGstin: next.customerGstin || ''
    });
    setEditingGst(false);
  }, [bill?.id, bill?.gst_rate_percent, bill?.gst_inclusive, bill?.customer_gstin]);

  if (!bill) return null;

  const canEditGst = Boolean(onUpdateGst) && !['cancelled', 'refunded'].includes(bill.status);
  const previewGstCalc = calculateClientBillTax({
    subtotal: Number(bill.subtotal || 0),
    discountPercent: Number(bill.discount_percent || 0),
    gstRatePercent: gstDraft.gstRatePercent,
    gstInclusive: gstDraft.gstInclusive
  });

  const handleSaveGst = async (e) => {
    e.preventDefault();
    if (!onUpdateGst) return;
    setSavingGst(true);
    try {
      const ok = await onUpdateGst(bill.id, {
        gstRatePercent: Number(gstDraft.gstRatePercent) || 0,
        gstInclusive: Boolean(gstDraft.gstInclusive),
        customerGstin: gstDraft.customerGstin
      });
      if (ok !== false) setEditingGst(false);
    } finally {
      setSavingGst(false);
    }
  };

  const triggerPrint = (target) => {
    setPrintTarget(target);
    setTimeout(() => {
      window.print();
      setTimeout(() => setPrintTarget('all'), 300);
    }, 150);
  };

  const handlePrintBill = () => {
    setViewMode('bill');
    triggerPrint('bill');
  };

  const handleDownloadBill = async () => {
    const tax = resolveBillTaxBreakdown(bill, gstSettings);
    const discountAmount = tax.discountAmount;
    const balanceDue = Math.max(0, Number(bill.total_amount || 0) - Number(bill.paid_amount || 0));
    const halfRate = Number((tax.gstRatePercent / 2).toFixed(2));
    const upiPayUrl = balanceDue > 0 ? buildUpiPaymentUrl({ upiId: tax.upiId, payeeName: tax.upiPayeeName, amount: balanceDue, note: `Bill ${bill.bill_number}` }) : '';
    let upiQrSvg = '';
    if (upiPayUrl) {
      try {
        upiQrSvg = await QRCode.toString(upiPayUrl, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 });
      } catch {
        upiQrSvg = '';
      }
    }
    const rowsHtml = (bill.items || [])
      .map((item, idx) => {
        const specs = [
          item.brand ? `Brand: ${item.brand}` : '',
          item.top_ups ? `Top-ups: ${item.top_ups}` : '',
          item.defects ? `Defects: ${item.defects}` : ''
        ]
          .filter(Boolean)
          .join(' • ');
        return `<tr>
          <td>${idx + 1}</td>
          <td style="font-family:monospace;font-weight:700">${item.garment_id}</td>
          <td><strong>${item.garment_name}</strong> (${item.color})</td>
          <td>${item.service_name}</td>
          <td>${specs || 'Standard'}</td>
          <td style="text-align:right;font-weight:700">₹${Number(item.price || 0).toLocaleString('en-IN')}</td>
        </tr>`;
      })
      .join('');

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Bill ${bill.bill_number} - Super Dry Cleaning Studio</title>
  <style>
    body { font-family: Arial, sans-serif; padding: 24px; color: #18181b; max-width: 820px; margin: 0 auto; }
    .hdr { display: flex; justify-content: space-between; border-bottom: 2px solid #18181b; padding-bottom: 12px; margin-bottom: 16px; }
    .box { background: #fafafa; border: 1px solid #e4e4e7; border-radius: 8px; padding: 12px; display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 16px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 16px; }
    th, td { border-bottom: 1px solid #e4e4e7; padding: 8px; text-align: left; }
    th { background: #f4f4f5; }
    .totals { margin-left: auto; width: 260px; background: #fafafa; border: 1px solid #e4e4e7; border-radius: 8px; padding: 12px; font-size: 13px; }
    .row { display: flex; justify-content: space-between; margin-bottom: 4px; }
    .net { font-weight: 800; font-size: 15px; border-top: 1px solid #d4d4d8; padding-top: 6px; margin-top: 6px; }
    @media print { .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="no-print" style="text-align:right;margin-bottom:12px;">
    <button onclick="window.print()" style="padding:8px 14px;background:#18181b;color:#e3c46e;border:none;border-radius:6px;font-weight:700;cursor:pointer;">Print / Save PDF</button>
  </div>
  <div class="hdr">
    <div>
      <h2 style="margin:0;">${String(tax.businessName || 'SUPER DRY CLEANING STUDIO').toUpperCase()}</h2>
      <div style="font-size:12px;color:#52525b;">Clean. Care. Class. • ${bill.store_name || bill.store_code} (${bill.store_code})</div>
      ${tax.gstin ? `<div style="font-size:11px;font-family:monospace;font-weight:700;margin-top:2px;">GSTIN: ${tax.gstin}</div>` : ''}
    </div>
    <div style="text-align:right;font-size:13px;">
      <div style="font-family:monospace;font-weight:800;font-size:16px;">${bill.bill_number}</div>
      <div>Order: ${String(bill.created_at || '').slice(0, 16).replace('T', ' ')}</div>
      <div style="font-weight:700;color:#876312;">Delivery: ${bill.delivery_date} (Evening)</div>
    </div>
  </div>
  <div class="box">
    <div>
      <div><strong>Customer:</strong> ${bill.customer_name} (${bill.customer_code})</div>
      <div><strong>Phone:</strong> ${bill.customer_phone}</div>
      ${bill.customer_address ? `<div><strong>Address:</strong> ${bill.customer_address}</div>` : ''}
      ${tax.customerGstin ? `<div><strong>Customer GSTIN:</strong> ${tax.customerGstin}</div>` : ''}
    </div>
    <div style="text-align:right;">
      <div><strong>Payment Mode:</strong> ${String(bill.payment_mode || 'cash').toUpperCase()}</div>
      <div><strong>Total Garments:</strong> ${(bill.items || []).length} pcs</div>
      <div><strong>GST Slab:</strong> ${tax.gstRatePercent}% (${tax.gstInclusive ? 'Included' : 'Extra'})</div>
      <div><strong>Status:</strong> ${String(bill.status || '').replace('_', ' ').toUpperCase()}</div>
    </div>
  </div>
  <table>
    <thead><tr><th>#</th><th>Garment ID</th><th>Garment & Color</th><th>Service</th><th>Specifications</th><th style="text-align:right">Amount</th></tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:16px;">
    ${
      upiQrSvg
        ? `<div style="display:flex;align-items:center;gap:10px;border:1px solid #86efac;background:#ecfdf5;border-radius:8px;padding:8px 10px;font-size:12px;">
             <div style="width:78px;height:78px;background:#fff;padding:4px;border-radius:6px;border:1px solid #d4d4d8;">${upiQrSvg}</div>
             <div><div style="font-weight:700;color:#065f46;">Scan & Pay Balance via UPI</div><div style="font-weight:800;font-size:14px;">₹${balanceDue.toLocaleString('en-IN')}</div><div style="font-family:monospace;font-size:11px;">${tax.upiId}</div></div>
           </div>`
        : '<div></div>'
    }
    <div class="totals">
    <div class="row"><span>Subtotal:</span><span>₹${Number(bill.subtotal || 0).toLocaleString('en-IN')}</span></div>
    ${Number(bill.discount_percent || 0) > 0 ? `<div class="row"><span>Discount (${bill.discount_percent}%):</span><span>- ₹${discountAmount.toLocaleString('en-IN')}</span></div>` : ''}
    <div class="row"><span>Taxable Value:</span><span>₹${tax.taxableAmount.toLocaleString('en-IN')}</span></div>
    ${
      tax.gstRatePercent > 0
        ? `<div class="row"><span>CGST (${halfRate}%):</span><span>₹${tax.cgstAmount.toLocaleString('en-IN')}</span></div>
           <div class="row"><span>SGST (${halfRate}%):</span><span>₹${tax.sgstAmount.toLocaleString('en-IN')}</span></div>
           <div class="row" style="color:#876312;font-weight:600;"><span>GST (${tax.gstRatePercent}% ${tax.gstInclusive ? 'Incl.' : 'Extra'}):</span><span>₹${tax.gstAmount.toLocaleString('en-IN')}</span></div>`
        : '<div class="row"><span>GST (0%):</span><span>₹0</span></div>'
    }
    <div class="row net"><span>Net Total:</span><span>₹${Number(bill.total_amount || 0).toLocaleString('en-IN')}</span></div>
    <div class="row"><span>Paid / Advance:</span><span>₹${Number(bill.paid_amount || 0).toLocaleString('en-IN')}</span></div>
    <div className="row" style="font-weight:700;color:#be123c;"><span>Balance Due:</span><span>₹${balanceDue.toLocaleString('en-IN')}</span></div>
    </div>
  </div>
</body>
</html>`;

    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Bill-${bill.bill_number}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handlePrintTags = async () => {
    setViewMode('thermal');
    if (onPrintTags) {
      await onPrintTags(bill.id);
    }
    triggerPrint('tags');
  };

  const handleWhatsAppBill = async () => {
    setWaSending(true);
    try {
      const storeParam = bill.store_id ? `?storeId=${bill.store_id}` : '';
      const data = await apiFetch(`/api/store/bills/${bill.id}/send-whatsapp${storeParam}`, {
        method: 'POST'
      });
      onWhatsAppSent?.(data);
      const digits = String(data.phone || bill.customer_phone || '').replace(/\D/g, '');
      if (!data.hasWebhook && digits) {
        const intlPhone = digits.length === 10 ? `91${digits}` : digits;
        const msgText = data.whatsappMessage?.message || `Bill ${bill.bill_number} - Total: ₹${bill.total_amount}`;
        window.open(`https://wa.me/${intlPhone}?text=${encodeURIComponent(msgText)}`, '_blank', 'noopener,noreferrer');
      }
    } catch {
      const digits = String(bill.customer_phone || '').replace(/\D/g, '');
      if (digits) {
        const intlPhone = digits.length === 10 ? `91${digits}` : digits;
        const msgText = `Hello ${bill.customer_name}, Bill No: ${bill.bill_number} | Total: ₹${bill.total_amount} | Delivery: ${bill.delivery_date} - Super Dry Cleaning Studio`;
        window.open(`https://wa.me/${intlPhone}?text=${encodeURIComponent(msgText)}`, '_blank', 'noopener,noreferrer');
      }
    } finally {
      setWaSending(false);
    }
  };

  const items = bill.items || [];
  const showBill = viewMode === 'both' || viewMode === 'bill';
  const showTags = viewMode === 'both' || viewMode === 'thermal';

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 bg-zinc-950 text-amber-100 p-4 rounded-2xl border border-amber-500/30 shadow-sm">
        <div className="flex items-center gap-3">
          <img src="/logo.png" alt="Super Dry Cleaning Studio" className="w-11 h-11 object-contain" />
          <div>
            <div className="font-bold text-sm sm:text-base text-white leading-tight">
              {bill.customer_name}
            </div>
            <div className="text-xs font-mono text-amber-400 font-semibold mt-0.5">
              {bill.bill_number} • {bill.customer_code} ({items.length} pcs)
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEditGst && (
            <button
              type="button"
              onClick={() => {
                setViewMode('bill');
                setEditingGst((v) => !v);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border cursor-pointer transition ${
                editingGst
                  ? 'bg-amber-400 text-zinc-950 border-amber-300'
                  : 'border-amber-400/70 bg-amber-500/20 hover:bg-amber-500/30 text-amber-200'
              }`}
            >
              <Percent className="w-3.5 h-3.5" /> Edit GST ({resolvedTax.gstRatePercent}%)
            </button>
          )}

          {onPartialBill && !['cancelled', 'refunded', 'delivered'].includes(bill.status) && items.length > 1 && (
            <button
              type="button"
              onClick={() => onPartialBill(bill)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-amber-400/70 bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 cursor-pointer transition"
            >
              <Scissors className="w-3.5 h-3.5" /> Partial Bill
            </button>
          )}

          <button
            type="button"
            onClick={() => setViewMode('bill')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border cursor-pointer transition ${
              viewMode === 'bill'
                ? 'bg-amber-400 text-zinc-950 border-amber-400'
                : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border-zinc-700'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" /> Bill
          </button>

          <button
            type="button"
            onClick={() => setViewMode('thermal')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border cursor-pointer transition ${
              viewMode === 'thermal'
                ? 'bg-amber-400 text-zinc-950 border-amber-400'
                : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border-zinc-700'
            }`}
          >
            <Layers className="w-3.5 h-3.5" /> Thermal Tag
          </button>

          <button
            type="button"
            onClick={handlePrintBill}
            className="inline-flex items-center gap-1.5 bg-white hover:bg-zinc-100 text-zinc-950 font-semibold px-3.5 py-2 rounded-xl text-xs shadow cursor-pointer"
          >
            <Receipt className="w-3.5 h-3.5 text-amber-700" /> Print Bill
          </button>

          <button
            type="button"
            onClick={handlePrintTags}
            className="inline-flex items-center gap-1.5 bg-gradient-to-r from-amber-500 to-yellow-600 hover:from-amber-400 hover:to-yellow-500 text-zinc-950 font-semibold px-3.5 py-2 rounded-xl text-xs shadow cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" /> Print Tag
          </button>

          <button
            type="button"
            onClick={handleWhatsAppBill}
            disabled={waSending}
            className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold px-3.5 py-2 rounded-xl text-xs shadow cursor-pointer disabled:opacity-60"
          >
            <MessageCircle className="w-3.5 h-3.5" /> {waSending ? 'Sending...' : 'WhatsApp Bill'}
          </button>

          {onStartNextBill && (
            <button
              type="button"
              onClick={onStartNextBill}
              className="inline-flex items-center gap-1 bg-zinc-800 hover:bg-zinc-700 text-amber-300 border border-zinc-700 font-semibold px-3 py-2 rounded-xl text-xs cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Next Bill
            </button>
          )}
        </div>
      </div>

      {/* Inline Edit GST Panel on Store Bill */}
      {editingGst && canEditGst && (
        <form
          onSubmit={handleSaveGst}
          className="no-print bg-amber-50 border border-amber-300 rounded-2xl p-4 space-y-3 text-xs shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-bold text-sm text-zinc-950 flex items-center gap-1.5">
                <Percent className="w-4 h-4 text-amber-700" /> Edit Bill GST — {bill.bill_number}
              </h4>
              <p className="text-[11px] text-zinc-600">
                Change GST rate, tax mode (Included vs Extra), or Customer GSTIN for this bill.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[0, 5, 12, 18, 28].map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => setGstDraft((p) => ({ ...p, gstRatePercent: rate }))}
                  className={`px-2.5 py-1 rounded-lg font-bold border cursor-pointer transition ${
                    Number(gstDraft.gstRatePercent) === rate
                      ? 'bg-zinc-900 text-amber-300 border-zinc-900'
                      : 'bg-white text-zinc-700 border-amber-300 hover:bg-amber-100'
                  }`}
                >
                  {rate}%
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-zinc-700 font-semibold">GST Rate (%)</label>
              <input
                type="number"
                min="0"
                max="28"
                step="0.5"
                value={gstDraft.gstRatePercent}
                onChange={(e) =>
                  setGstDraft((p) => ({
                    ...p,
                    gstRatePercent: Math.max(0, Math.min(28, Number(e.target.value) || 0))
                  }))
                }
                className="w-full mt-1 border border-zinc-300 rounded-lg px-3 py-1.5 bg-white font-semibold"
              />
            </div>
            <div>
              <label className="text-zinc-700 font-semibold">GST Billing Mode</label>
              <select
                value={gstDraft.gstInclusive ? 'true' : 'false'}
                onChange={(e) => setGstDraft((p) => ({ ...p, gstInclusive: e.target.value === 'true' }))}
                className="w-full mt-1 border border-zinc-300 rounded-lg px-3 py-1.5 bg-white font-semibold"
              >
                <option value="true">GST Included in Price (MRP)</option>
                <option value="false">Add GST Extra on Bill</option>
              </select>
            </div>
            <div>
              <label className="text-zinc-700 font-semibold">Customer GSTIN (Optional)</label>
              <input
                type="text"
                maxLength={20}
                value={gstDraft.customerGstin}
                onChange={(e) =>
                  setGstDraft((p) => ({ ...p, customerGstin: e.target.value.toUpperCase() }))
                }
                placeholder="e.g. 27AABCU9603R1ZM"
                className="w-full mt-1 border border-zinc-300 rounded-lg px-3 py-1.5 bg-white font-mono"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-amber-200 rounded-xl px-3.5 py-2.5">
            <div className="text-zinc-700">
              Taxable: <strong>{formatRupees(previewGstCalc.taxableAmount)}</strong> • CGST:{' '}
              <strong>{formatRupees(previewGstCalc.cgstAmount)}</strong> • SGST:{' '}
              <strong>{formatRupees(previewGstCalc.sgstAmount)}</strong> • Updated Total:{' '}
              <strong className="text-zinc-950 text-sm">{formatRupees(previewGstCalc.totalAmount)}</strong>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditingGst(false)}
                className="px-3 py-1.5 rounded-lg border border-zinc-300 bg-white font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingGst}
                className="px-4 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-amber-300 font-bold cursor-pointer disabled:opacity-60"
              >
                {savingGst ? 'Saving...' : 'Save GST'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Printable Customer Bill / Invoice */}
      {showBill && (
        <div className={printTarget === 'tags' ? 'no-print' : ''}>
          <CustomerBillInvoice bill={bill} items={items} gstSettings={gstSettings} />
        </div>
      )}

      {/* Printable Garment Tags Grid / Thermal Roll */}
      {showTags && (
        <div
          className={`thermal-sheet border border-zinc-300 rounded-xl p-4 bg-white space-y-3 ${
            tagLayout === 'roll_58' ? 'thermal-roll-58' : tagLayout === 'roll_80' ? 'thermal-roll-80' : ''
          } ${printTarget === 'bill' ? 'no-print' : ''}`}
        >
          <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 pb-2">
            <h4 className="font-bold text-xs text-zinc-800 uppercase tracking-wider">
              Garment Tags ({items.length}) — Thermal QR
            </h4>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-zinc-500 font-semibold">Print Size:</span>
              {[
                { id: 'grid', label: 'Sticker Grid' },
                { id: 'roll_58', label: '58mm Roll' },
                { id: 'roll_80', label: '80mm Roll' }
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTagLayout(opt.id)}
                  className={`px-2.5 py-1 rounded-lg font-semibold border cursor-pointer transition ${
                    tagLayout === opt.id
                      ? 'bg-zinc-900 text-amber-300 border-zinc-900'
                      : 'bg-zinc-50 text-zinc-700 border-zinc-300 hover:bg-zinc-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div
            className={`thermal-tags-grid ${
              tagLayout === 'grid'
                ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4'
                : 'flex flex-col items-center gap-4'
            }`}
          >
            {items.map((item, idx) => (
              <ThermalWashTag
                key={item.id}
                item={item}
                index={idx}
                totalCount={items.length}
                bill={bill}
                tagLayout={tagLayout}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { QrCode } from 'lucide-react';
import { buildUpiPaymentUrl, formatRupees } from '../api';

/**
 * Generates an instant scannable UPI QR code SVG for the exact rupee amount.
 */
export default function UpiQrBox({
  upiId = '',
  payeeName = 'Super Dry Cleaning Studio',
  amount = 0,
  note = '',
  title = 'Scan & Pay via UPI',
  compact = false
}) {
  const [svgMarkup, setSvgMarkup] = useState('');
  const upiUrl = buildUpiPaymentUrl({ upiId, payeeName, amount, note });

  useEffect(() => {
    if (!upiUrl) {
      setSvgMarkup('');
      return;
    }
    QRCode.toString(upiUrl, {
      type: 'svg',
      errorCorrectionLevel: 'M',
      margin: 1,
      color: { dark: '#000000', light: '#ffffff' }
    })
      .then((svg) => setSvgMarkup(svg))
      .catch(() => setSvgMarkup(''));
  }, [upiUrl]);

  if (!upiUrl || !svgMarkup) return null;

  return (
    <div
      className={`flex items-center gap-3 rounded-xl border border-emerald-300/80 bg-emerald-50/70 ${
        compact ? 'p-2.5' : 'p-3'
      }`}
    >
      <div
        className={`${
          compact ? 'w-20 h-20' : 'w-24 h-24'
        } shrink-0 bg-white border border-zinc-300 rounded-lg p-1 [&>svg]:w-full [&>svg]:h-full [&>svg]:block`}
        aria-label={`UPI QR for ${formatRupees(amount)}`}
        dangerouslySetInnerHTML={{ __html: svgMarkup }}
      />
      <div className="min-w-0 space-y-0.5 text-xs">
        <div className="font-bold text-emerald-900 flex items-center gap-1">
          <QrCode className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <span>{title}</span>
        </div>
        <div className="text-sm font-extrabold text-zinc-950">{formatRupees(amount)}</div>
        <div className="font-mono text-[10px] text-zinc-700 truncate">UPI ID: {upiId}</div>
        {note && <div className="text-[10px] text-zinc-500 truncate">Ref: {note}</div>}
      </div>
    </div>
  );
}

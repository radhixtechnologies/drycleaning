import React from 'react';
import { X, MessageCircle, ExternalLink, Copy, Check } from 'lucide-react';

export default function WhatsAppDrawer({ open, onClose, logs = [] }) {
  const [copiedId, setCopiedId] = React.useState(null);

  if (!open) return null;

  const badgeLabels = {
    pickup_bill: { label: 'Pickup & Bill + Tags', cls: 'bg-amber-100 text-amber-900 border-amber-300' },
    in_process: { label: 'In Process (Workshop)', cls: 'bg-blue-100 text-blue-900 border-blue-300' },
    ready: { label: 'Ready for Delivery', cls: 'bg-emerald-100 text-emerald-900 border-emerald-300' }
  };

  const handleCopy = (id, text) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs no-print">
      <div className="w-full max-w-xl bg-white h-full shadow-2xl flex flex-col">
        <div className="bg-zinc-950 text-white px-5 py-4 flex items-center justify-between border-b border-amber-500/30">
          <div className="flex items-center gap-2.5">
            <MessageCircle className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="font-semibold text-base text-amber-200">WhatsApp Dispatch Center</h2>
              <p className="text-xs text-zinc-400">Auto-triggered Pickup & Bill, In Process, and Ready updates</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-zinc-50">
          {logs.length === 0 ? (
            <div className="text-center text-zinc-500 py-12 text-sm">
              No WhatsApp messages queued yet. Punch a bill & verify tags, send garments to workshop, or mark them received at store to trigger messages automatically.
            </div>
          ) : (
            logs.map((log) => {
              const badge = badgeLabels[log.message_type] || { label: log.message_type, cls: 'bg-zinc-100 text-zinc-800' };
              return (
                <div key={log.id} className="bg-white border border-zinc-200 rounded-xl p-3.5 shadow-2xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${badge.cls}`}>
                        {badge.label}
                      </span>
                      {log.store_code && (
                        <span className="text-[11px] font-mono bg-zinc-100 px-1.5 py-0.5 rounded text-zinc-700">
                          {log.store_code}
                        </span>
                      )}
                      {log.bill_number && <span className="text-xs font-mono text-zinc-600">{log.bill_number}</span>}
                    </div>
                    <span className="text-[11px] text-zinc-400">{log.created_at}</span>
                  </div>

                  <div className="text-xs text-zinc-700">
                    To: <strong>{log.customer_name || 'Customer'}</strong> ({log.phone})
                  </div>

                  <pre className="text-xs bg-emerald-50/70 border border-emerald-200 rounded-lg p-2.5 whitespace-pre-wrap font-sans text-zinc-800 leading-relaxed">
                    {log.message_body}
                  </pre>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      onClick={() => handleCopy(log.id, log.message_body)}
                      className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-zinc-300 hover:bg-zinc-100 text-zinc-700 cursor-pointer"
                    >
                      {copiedId === log.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedId === log.id ? 'Copied' : 'Copy Text'}
                    </button>
                    <a
                      href={log.wa_link}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Open in WhatsApp
                    </a>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

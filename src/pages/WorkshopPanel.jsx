import React, { useEffect, useRef, useState } from 'react';
import { ScanBarcode, Sparkles, AlertTriangle, CheckCircle2, RotateCcw, Send, Camera, MessageSquare, X, RefreshCw } from 'lucide-react';
import { apiFetch, STAGE_LABELS } from '../api';
import QrCameraModal from '../components/QrCameraModal';
import FeedbackHub from '../components/FeedbackHub';

const STAGE_ACTIONS = [
  { id: 'workshop_arrived', label: '1. Confirm Workshop Arrival' },
  { id: 'washing', label: '2. Washing / Dry Cleaning' },
  { id: 'finishing', label: '3. Steam Iron / Finishing' },
  { id: 'quality_check', label: '4. Quality Check' },
  { id: 'reprocess', label: 'QC Reject → Re-process' },
  { id: 'dispatched_to_store', label: '5. Dispatch Back to Store' }
];

export default function WorkshopPanel() {
  const [items, setItems] = useState([]);
  const [filterStage, setFilterStage] = useState('');
  const [barcode, setBarcode] = useState('');
  const [targetStage, setTargetStage] = useState('workshop_arrived');
  const [qcNote, setQcNote] = useState('');
  const [toast, setToast] = useState(null);
  const [reprocessModal, setReprocessModal] = useState(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [lastSync, setLastSync] = useState(null);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const loadQueue = async ({ silent = false } = {}) => {
    if (!silent) setRefreshing(true);
    try {
      const q = filterStage ? `?stage=${filterStage}` : '';
      const data = await apiFetch(`/api/workshop/queue${q}`);
      setItems(data.items);
      setLastSync(new Date());
    } finally {
      if (!silent) setRefreshing(false);
    }
  };

  const liveQueueRef = useRef(null);
  liveQueueRef.current = () => {
    loadQueue({ silent: true }).catch(() => {});
  };

  useEffect(() => {
    loadQueue().catch((e) => showToast(e.message, 'error'));
  }, [filterStage]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        liveQueueRef.current?.();
      }
    }, 8000);
    const onFocus = () => liveQueueRef.current?.();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  const handleScan = async (code, stage, note = '') => {
    const clean = (code || barcode).trim();
    if (!clean) return;
    try {
      const data = await apiFetch('/api/workshop/scan', {
        method: 'POST',
        body: { barcode: clean, nextStage: stage || targetStage, qcNote: note || qcNote }
      });
      setBarcode('');
      setQcNote('');
      setReprocessModal(null);
      loadQueue();
      showToast(`${data.item.garment_id} updated → ${STAGE_LABELS[data.item.workflow_stage]}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const getNextSuggestedStage = (curr) => {
    if (curr === 'sent_to_workshop') return 'workshop_arrived';
    if (curr === 'workshop_arrived' || curr === 'reprocess') return 'washing';
    if (curr === 'washing') return 'finishing';
    if (curr === 'finishing') return 'quality_check';
    if (curr === 'quality_check') return 'dispatched_to_store';
    return 'dispatched_to_store';
  };

  return (
    <div className="space-y-5">
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl shadow-xl border text-sm font-medium flex items-center gap-2 ${
            toast.type === 'error' ? 'bg-rose-950 text-rose-100 border-rose-500' : 'bg-zinc-900 text-amber-200 border-amber-500/50'
          }`}
        >
          {toast.type === 'error' ? <AlertTriangle className="w-4 h-4 text-rose-400" /> : <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
          {toast.msg}
        </div>
      )}

      <div className="bg-white rounded-2xl border border-zinc-200 p-4 space-y-4 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-bold text-zinc-900 flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-amber-600" /> Central Workshop — Stage Scanning & QC
            </h1>
            <p className="text-xs text-zinc-500">Scanning and stage updates only across all active stores</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-800">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              LIVE{lastSync ? ` • ${lastSync.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : ''}
            </span>
            <button
              type="button"
              onClick={() => loadQueue().catch((e) => showToast(e.message, 'error'))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-300 bg-zinc-50 hover:bg-zinc-100 text-xs font-semibold text-zinc-700 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} /> Refresh
            </button>
            <select
              value={filterStage}
              onChange={(e) => setFilterStage(e.target.value)}
              className="border border-zinc-300 rounded-lg px-3 py-1.5 text-xs bg-white"
            >
              <option value="">All Active Workshop Stages ({items.length})</option>
              <option value="sent_to_workshop">Sent to Workshop</option>
              <option value="workshop_arrived">Workshop Arrived</option>
              <option value="washing">Washing / Dry Cleaning</option>
              <option value="finishing">Finishing / Iron</option>
              <option value="quality_check">Quality Check</option>
              <option value="reprocess">QC Re-process</option>
              <option value="dispatched_to_store">Dispatched to Store</option>
            </select>
            <button
              type="button"
              onClick={() => setShowFeedback((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-amber-300 text-xs font-semibold cursor-pointer"
            >
              {showFeedback ? <X className="w-3.5 h-3.5" /> : <MessageSquare className="w-3.5 h-3.5" />}
              {showFeedback ? 'Close Feedback' : 'Product / QC Feedback'}
            </button>
          </div>
        </div>

        {/* Barcode Scanner Bar */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-2 bg-zinc-900 text-white p-3.5 rounded-xl">
          <div className="md:col-span-2 relative">
            <ScanBarcode className="w-4 h-4 text-amber-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleScan()}
              placeholder="Scan garment barcode / Garment ID..."
              className="w-full bg-zinc-800 border border-zinc-700 rounded-lg pl-9 pr-3 py-2 text-xs font-mono text-white"
            />
          </div>
          <select
            value={targetStage}
            onChange={(e) => setTargetStage(e.target.value)}
            className="bg-zinc-800 border border-zinc-700 rounded-lg px-2.5 py-2 text-xs text-white"
          >
            {STAGE_ACTIONS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <button
              onClick={() => handleScan()}
              className="flex-1 bg-gradient-to-r from-amber-500 to-yellow-600 text-zinc-950 font-bold rounded-lg px-4 py-2 text-xs cursor-pointer"
            >
              Scan &amp; Update Stage
            </button>
            <button
              type="button"
              onClick={() => setCameraOpen(true)}
              className="inline-flex items-center gap-1 bg-zinc-800 hover:bg-zinc-700 border border-amber-500/40 text-amber-300 font-semibold rounded-lg px-3 py-2 text-xs cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" /> QR
            </button>
          </div>
          {targetStage === 'reprocess' && (
            <input
              type="text"
              value={qcNote}
              onChange={(e) => setQcNote(e.target.value)}
              placeholder="Mandatory QC rejection / stain re-process note..."
              className="md:col-span-4 bg-zinc-800 border border-rose-500/60 rounded-lg px-3 py-2 text-xs text-white"
            />
          )}
        </div>
      </div>

      {showFeedback && (
        <FeedbackHub mode="workshop" compact />
      )}

      {/* Workshop Garments Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {items.map((it) => {
          const nextStage = getNextSuggestedStage(it.workflow_stage);
          return (
            <div key={it.id} className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs flex flex-col justify-between gap-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-zinc-900 text-amber-300">
                    {it.store_code}
                  </span>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">
                    {STAGE_LABELS[it.workflow_stage] || it.workflow_stage}
                  </span>
                </div>

                <div className="font-mono font-bold text-sm text-zinc-950">{it.garment_id}</div>
                <div className="text-xs font-semibold text-zinc-800">
                  {it.garment_name} ({it.color}) — {it.service_name}
                </div>
                <div className="text-xs text-zinc-500">
                  Bill: {it.bill_number} • Due: <strong className="text-zinc-800">{it.delivery_date}</strong>
                </div>
                {it.defects && (
                  <div className="text-xs bg-rose-50 border border-rose-200 text-rose-800 rounded-lg px-2.5 py-1">
                    Defect: <strong>{it.defects}</strong>
                  </div>
                )}
                {it.reprocess_count > 0 && (
                  <div className="text-[11px] bg-amber-50 border border-amber-300 text-amber-900 rounded-lg px-2.5 py-1">
                    Re-processed {it.reprocess_count}x — Note: {it.last_qc_note}
                  </div>
                )}
                {it.photo_url && (
                  <img src={it.photo_url} alt={it.garment_id} className="w-full h-24 object-cover rounded-lg border border-zinc-200" />
                )}
              </div>

              {it.workflow_stage !== 'dispatched_to_store' && (
                <div className="flex gap-2 pt-1 border-t border-zinc-100">
                  <button
                    onClick={() => handleScan(it.garment_id, nextStage)}
                    className="flex-1 inline-flex items-center justify-center gap-1 bg-zinc-900 hover:bg-zinc-800 text-amber-300 text-xs font-semibold py-2 rounded-lg cursor-pointer"
                  >
                    <Send className="w-3 h-3" /> {STAGE_LABELS[nextStage]}
                  </button>
                  <button
                    onClick={() => setReprocessModal({ item: it, note: '' })}
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-semibold cursor-pointer"
                    title="Reject at QC / Re-process"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Re-process
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {reprocessModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-2xl">
            <h3 className="font-bold text-sm">QC Reject & Re-process — {reprocessModal.item.garment_id}</h3>
            <p className="text-xs text-zinc-600">
              If a stain did not come out, record the QC note and send the garment back for re-processing.
            </p>
            <textarea
              value={reprocessModal.note}
              onChange={(e) => setReprocessModal((p) => ({ ...p, note: e.target.value }))}
              placeholder="e.g. Curry stain still faint on collar, needs second spot treatment"
              className="w-full border border-zinc-300 rounded-lg px-3 py-2 text-xs"
              rows={3}
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setReprocessModal(null)} className="px-3 py-1.5 text-xs border rounded-lg cursor-pointer">
                Cancel
              </button>
              <button
                onClick={() => handleScan(reprocessModal.item.garment_id, 'reprocess', reprocessModal.note)}
                className="px-4 py-1.5 text-xs bg-rose-600 text-white font-semibold rounded-lg cursor-pointer"
              >
                Mark Re-process
              </button>
            </div>
          </div>
        </div>
      )}
      <QrCameraModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        title={`Scan Garment QR → ${STAGE_LABELS[targetStage] || targetStage}`}
        onDetected={(code) => handleScan(code, targetStage, qcNote)}
      />
    </div>
  );
}

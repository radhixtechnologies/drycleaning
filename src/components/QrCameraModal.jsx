import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, X } from 'lucide-react';

export default function QrCameraModal({ open, onClose, onDetected, title = 'Scan Garment QR Tag' }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    let stream = null;
    let rafId = null;
    let cancelled = false;

    async function start() {
      setError('');
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Camera access is not supported in this browser/context. Use USB QR scanner or manual entry.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        const scanFrame = () => {
          if (cancelled) return;
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const code = jsQR(imgData.data, imgData.width, imgData.height, { inversionAttempts: 'attemptBoth' });
            if (code?.data) {
              onDetected(code.data.trim());
              onClose();
              return;
            }
          }
          rafId = requestAnimationFrame(scanFrame);
        };
        rafId = requestAnimationFrame(scanFrame);
      } catch (err) {
        setError(err.message || 'Unable to access camera. Please allow camera permission or use a USB QR scanner.');
      }
    }

    start();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4 no-print">
      <div className="bg-zinc-950 text-white border border-amber-500/40 rounded-2xl max-w-md w-full p-4 space-y-3 shadow-2xl">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-sm text-amber-200 flex items-center gap-2">
            <Camera className="w-4 h-4 text-amber-400" /> {title}
          </h3>
          <button onClick={onClose} className="p-1 text-zinc-400 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {error ? (
          <div className="bg-rose-950/70 border border-rose-500/50 text-rose-200 text-xs rounded-xl p-3">
            {error}
          </div>
        ) : (
          <div className="relative rounded-xl overflow-hidden bg-black border border-zinc-800">
            <video ref={videoRef} className="w-full h-64 object-cover" playsInline muted />
            <canvas ref={canvasRef} className="hidden" />
            <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
              <div className="w-44 h-44 border-2 border-amber-400/80 rounded-xl shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
            </div>
          </div>
        )}
        <p className="text-[11px] text-zinc-400 text-center">
          Point camera at the garment&apos;s QR code. Scans automatically, or plug in any 2D USB QR/Barcode scanner directly into the input field.
        </p>
      </div>
    </div>
  );
}

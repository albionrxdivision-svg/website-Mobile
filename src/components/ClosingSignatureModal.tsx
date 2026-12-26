import React, { useEffect, useRef, useState } from 'react';
import { Eraser, PenTool, Trash2, Upload, X } from 'lucide-react';

export type SignatureRole = 'preparedBy' | 'checkedBy' | 'rsmAsm';

export const SIGNATURE_ROLE_LABELS: Record<SignatureRole, string> = {
  preparedBy: 'Prepared by (Store Officer)',
  checkedBy: 'Checked by (DIC)',
  rsmAsm: 'RSM/ASM',
};

export const SIGNATURE_HANDWRITING_STYLES: Record<
  SignatureRole,
  {
    className: string;
    canvasFont: string;
    color: string;
    angleRad: number;
  }
> = {
  preparedBy: {
    className: "font-['Caveat',cursive] text-[15px] font-bold -rotate-3 text-[#1e3a5f]",
    canvasFont: "700 34px 'Caveat', cursive",
    color: '#1e3a5f',
    angleRad: -0.06,
  },
  checkedBy: {
    className: "font-['Kalam',cursive] text-[11px] font-bold rotate-2 text-[#0f172a]",
    canvasFont: "700 22px 'Kalam', cursive",
    color: '#0f172a',
    angleRad: 0.04,
  },
  rsmAsm: {
    className: "font-['Patrick_Hand',cursive] text-[13px] -rotate-1 text-[#1d4ed8]",
    canvasFont: "400 26px 'Patrick Hand', cursive",
    color: '#1d4ed8',
    angleRad: -0.025,
  },
};

export function renderHandwrittenDateDataUrl(role: SignatureRole, dateText: string): string {
  const clean = dateText.trim();
  if (!clean || typeof document === 'undefined') return '';
  const style = SIGNATURE_HANDWRITING_STYLES[role];
  const canvas = document.createElement('canvas');
  canvas.width = 180;
  canvas.height = 56;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(6, canvas.height / 2 + 3);
  ctx.rotate(style.angleRad);
  ctx.font = style.canvasFont;
  ctx.fillStyle = style.color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(clean, 0, 0);
  ctx.restore();
  return canvas.toDataURL('image/png');
}

interface ClosingSignatureModalProps {
  role: SignatureRole;
  existingDataUrl?: string;
  existingDate?: string;
  defaultDate: string;
  onSave: (dataUrl: string | undefined, dateText: string) => void;
  onRemove: () => void;
  onClose: () => void;
}

function resizeImageToSignatureDataUrl(img: HTMLImageElement): string {
  const maxW = 280;
  const maxH = 96;
  const ratio = Math.min(maxW / (img.width || maxW), maxH / (img.height || maxH), 1);
  const targetW = Math.max(1, Math.round((img.width || maxW) * ratio));
  const targetH = Math.max(1, Math.round((img.height || maxH) * ratio));
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);
  // JPEG keeps uploaded signature photos tiny for localStorage & cloud sync
  return canvas.toDataURL('image/jpeg', 0.82);
}

export const ClosingSignatureModal: React.FC<ClosingSignatureModalProps> = ({
  role,
  existingDataUrl,
  existingDate,
  defaultDate,
  onSave,
  onRemove,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const uploadRef = useRef<HTMLInputElement | null>(null);
  const isDrawingRef = useRef(false);
  const [hasStroke, setHasStroke] = useState(false);
  const [dateText, setDateText] = useState(existingDate || defaultDate);
  const [uploadError, setUploadError] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = SIGNATURE_HANDWRITING_STYLES[role].color;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }, [role]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.setPointerCapture(e.pointerId);
    const { x, y } = getPoint(e);
    isDrawingRef.current = true;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.1, y + 0.1);
    ctx.stroke();
    setHasStroke(true);
    setUploadError(null);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { x, y } = getPoint(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    isDrawingRef.current = false;
  };

  const handleClearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
  };

  const handleSaveDrawn = () => {
    const cleanDate = dateText.trim() || defaultDate;
    if (!hasStroke) {
      // Allow saving just the updated handwritten date if a signature already exists
      if (existingDataUrl) {
        onSave(existingDataUrl, cleanDate);
        return;
      }
      onSave(undefined, cleanDate);
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Scale down to compact PNG so cloud sync stays tiny
    const out = document.createElement('canvas');
    out.width = 280;
    out.height = 96;
    const octx = out.getContext('2d');
    if (!octx) return;
    octx.fillStyle = '#ffffff';
    octx.fillRect(0, 0, out.width, out.height);
    octx.drawImage(canvas, 0, 0, out.width, out.height);
    onSave(out.toDataURL('image/png'), cleanDate);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setUploadError('শুধু image file (PNG/JPG) দিন।');
      return;
    }
    setUploadError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const dataUrl = resizeImageToSignatureDataUrl(img);
        if (dataUrl) {
          onSave(dataUrl, dateText.trim() || defaultDate);
        } else {
          setUploadError('Signature image process করা যায়নি।');
        }
      };
      img.onerror = () => setUploadError('Signature image পড়া যায়নি।');
      if (typeof reader.result === 'string') {
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`Signature for ${SIGNATURE_ROLE_LABELS[role]}`}
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white text-black shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <PenTool className="h-4 w-4 shrink-0 text-black" />
            <h3 className="text-sm font-bold truncate text-black">{SIGNATURE_ROLE_LABELS[role]}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close signature modal"
            className="rounded-lg p-1 text-black hover:bg-slate-200/70 hover:text-black cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {existingDataUrl && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <img
                src={existingDataUrl}
                alt={`${SIGNATURE_ROLE_LABELS[role]} current signature`}
                className="h-10 max-w-[180px] object-contain"
              />
              <button
                type="button"
                onClick={onRemove}
                className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-black hover:bg-rose-100 cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                <span>Remove</span>
              </button>
            </div>
          )}

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[11px] font-medium text-black">
                Draw signature below
              </span>
              <button
                type="button"
                onClick={handleClearCanvas}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-black hover:text-black cursor-pointer"
              >
                <Eraser className="h-3 w-3" />
                <span>Clear</span>
              </button>
            </div>
            <canvas
              ref={canvasRef}
              width={420}
              height={144}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onPointerLeave={handlePointerUp}
              className="w-full h-[132px] touch-none rounded-lg border border-slate-300 bg-white cursor-crosshair"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
            <div>
              <label className="block text-[11px] font-medium text-black mb-1">
                Date (Handwritten style)
              </label>
              <input
                type="text"
                value={dateText}
                onChange={(e) => setDateText(e.target.value)}
                placeholder={defaultDate}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-black focus:border-sky-600 focus:outline-none"
              />
            </div>
            <div className="flex h-[32px] items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-2">
              <span className={`${SIGNATURE_HANDWRITING_STYLES[role].className} leading-none select-none`}>
                {dateText.trim() || defaultDate}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={uploadRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => uploadRef.current?.click()}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-black hover:bg-slate-50 hover:border-sky-400 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5 text-black" />
              <span>Upload Signature Image</span>
            </button>
          </div>

          {uploadError && <p className="text-[11px] text-black font-medium">{uploadError}</p>}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50/70 px-4 py-2.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-black hover:bg-slate-100 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSaveDrawn}
            className="rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-sky-700 cursor-pointer"
          >
            Save Signature
          </button>
        </div>
      </div>
    </div>
  );
};

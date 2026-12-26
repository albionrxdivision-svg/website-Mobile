import React, { useEffect, useState } from 'react';
import { AlertCircle, Download, FileOutput, Pencil, Trash2, Upload, X } from 'lucide-react';

export type PopupVariant =
  | 'success'
  | 'edit'
  | 'delete'
  | 'upload'
  | 'export'
  | 'download'
  | 'error';

export interface PopupPayload {
  id: number;
  title: string;
  message?: string;
  variant: PopupVariant;
  durationMs?: number;
}

interface SuccessPopupProps {
  popup: PopupPayload | null;
  onClose: () => void;
}

const VARIANT_CONFIG: Record<
  PopupVariant,
  {
    ringBg: string;
    ringBorder: string;
    iconColor: string;
    glow: string;
    cardBorder: string;
    barColor: string;
    titleColor: string;
    badgeBg: string;
    smsLabel: string;
    smsPillClass: string;
  }
> = {
  success: {
    ringBg: 'bg-emerald-500/15',
    ringBorder: 'border-emerald-400/50',
    iconColor: 'text-emerald-700',
    glow: 'shadow-[0_0_40px_rgba(16,185,129,0.28)]',
    cardBorder: 'border-emerald-400/60',
    barColor: 'bg-gradient-to-r from-emerald-500 to-sky-500',
    titleColor: 'text-black',
    badgeBg: 'bg-emerald-50',
    smsLabel: 'SMS · Update',
    smsPillClass: 'bg-emerald-600 text-white',
  },
  edit: {
    ringBg: 'bg-blue-500/15',
    ringBorder: 'border-blue-400',
    iconColor: 'text-blue-700',
    glow: 'shadow-[0_0_40px_rgba(37,99,235,0.25)]',
    cardBorder: 'border-blue-300',
    barColor: 'bg-gradient-to-r from-blue-600 to-sky-400',
    titleColor: 'text-black',
    badgeBg: 'bg-blue-50',
    smsLabel: 'SMS · Edit',
    smsPillClass: 'bg-blue-600 text-white',
  },
  upload: {
    ringBg: 'bg-indigo-500/15',
    ringBorder: 'border-indigo-400',
    iconColor: 'text-indigo-700',
    glow: 'shadow-[0_0_40px_rgba(99,102,241,0.25)]',
    cardBorder: 'border-indigo-300',
    barColor: 'bg-gradient-to-r from-indigo-600 to-blue-500',
    titleColor: 'text-black',
    badgeBg: 'bg-indigo-50',
    smsLabel: 'SMS · Upload',
    smsPillClass: 'bg-indigo-600 text-white',
  },
  export: {
    ringBg: 'bg-sky-500/15',
    ringBorder: 'border-sky-400',
    iconColor: 'text-sky-700',
    glow: 'shadow-[0_0_40px_rgba(2,132,199,0.25)]',
    cardBorder: 'border-sky-300',
    barColor: 'bg-gradient-to-r from-sky-600 to-cyan-400',
    titleColor: 'text-black',
    badgeBg: 'bg-sky-50',
    smsLabel: 'SMS · Export',
    smsPillClass: 'bg-sky-600 text-white',
  },
  download: {
    ringBg: 'bg-sky-500/15',
    ringBorder: 'border-sky-400',
    iconColor: 'text-sky-700',
    glow: 'shadow-[0_0_40px_rgba(2,132,199,0.25)]',
    cardBorder: 'border-sky-300',
    barColor: 'bg-gradient-to-r from-sky-600 to-blue-500',
    titleColor: 'text-black',
    badgeBg: 'bg-sky-50',
    smsLabel: 'SMS · Download',
    smsPillClass: 'bg-sky-600 text-white',
  },
  delete: {
    ringBg: 'bg-rose-500/15',
    ringBorder: 'border-rose-400/60',
    iconColor: 'text-rose-700',
    glow: 'shadow-[0_0_40px_rgba(244,63,94,0.26)]',
    cardBorder: 'border-rose-300',
    barColor: 'bg-gradient-to-r from-rose-500 to-orange-500',
    titleColor: 'text-black',
    badgeBg: 'bg-rose-50',
    smsLabel: 'SMS · Delete',
    smsPillClass: 'bg-rose-600 text-white',
  },
  error: {
    ringBg: 'bg-amber-500/15',
    ringBorder: 'border-amber-400/60',
    iconColor: 'text-amber-700',
    glow: 'shadow-[0_0_40px_rgba(245,158,11,0.25)]',
    cardBorder: 'border-amber-300',
    barColor: 'bg-gradient-to-r from-amber-500 to-rose-500',
    titleColor: 'text-black',
    badgeBg: 'bg-amber-50',
    smsLabel: 'SMS · Alert',
    smsPillClass: 'bg-amber-600 text-white',
  },
};

export const SuccessPopup: React.FC<SuccessPopupProps> = ({ popup, onClose }) => {
  const [renderedPopup, setRenderedPopup] = useState<PopupPayload | null>(null);
  const [closing, setClosing] = useState(false);
  const autoTimerRef = React.useRef<number | null>(null);
  const exitTimerRef = React.useRef<number | null>(null);

  const clearTimers = () => {
    if (autoTimerRef.current !== null) {
      window.clearTimeout(autoTimerRef.current);
      autoTimerRef.current = null;
    }
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
  };

  useEffect(() => {
    clearTimers();
    if (!popup) {
      if (renderedPopup) {
        setClosing(true);
        exitTimerRef.current = window.setTimeout(() => {
          setRenderedPopup(null);
          setClosing(false);
        }, 190);
      }
      return clearTimers;
    }

    setRenderedPopup(popup);
    setClosing(false);

    const duration = popup.durationMs ?? 1500;
    autoTimerRef.current = window.setTimeout(() => {
      setClosing(true);
      exitTimerRef.current = window.setTimeout(() => {
        onClose();
      }, 190);
    }, duration);

    return clearTimers;
  }, [popup?.id]);

  if (!renderedPopup) return null;

  const cfg = VARIANT_CONFIG[renderedPopup.variant];
  const duration = renderedPopup.durationMs ?? 1500;

  const handleDismiss = () => {
    if (closing) return;
    clearTimers();
    setClosing(true);
    exitTimerRef.current = window.setTimeout(() => {
      onClose();
    }, 180);
  };

  return (
    <div
      key={renderedPopup.id}
      role="status"
      aria-live="polite"
      onClick={handleDismiss}
      className={`no-print fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-[2px] ${
        closing ? 'popup-backdrop-out' : 'popup-backdrop-in'
      }`}
    >
      <div
        onClick={(e) => {
          e.stopPropagation();
          handleDismiss();
        }}
        className={`relative w-full max-w-[320px] overflow-hidden rounded-2xl border ${cfg.cardBorder} bg-white/95 px-6 pb-6 pt-7 text-center ${cfg.glow} cursor-pointer select-none ${
          closing ? 'popup-card-out' : 'popup-card-in'
        }`}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleDismiss();
          }}
          aria-label="Close notification"
          className="absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-full text-black hover:bg-slate-100 hover:text-black transition-colors cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Animated Icon Ring */}
        <div className="relative mx-auto mb-3.5 flex h-16 w-16 items-center justify-center">
          <span
            className={`absolute inset-0 rounded-full border ${cfg.ringBorder} ${cfg.ringBg} popup-ring-pulse`}
          />
          <span
            className={`relative flex h-14 w-14 items-center justify-center rounded-full border ${cfg.ringBorder} ${cfg.badgeBg} popup-icon-pop`}
          >
            {renderedPopup.variant === 'success' && (
              <svg
                className={`h-8 w-8 ${cfg.iconColor}`}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M5 13l4 4L19 7" className="popup-check-draw" />
              </svg>
            )}
            {renderedPopup.variant === 'edit' && (
              <Pencil className={`h-6 w-6 ${cfg.iconColor}`} />
            )}
            {renderedPopup.variant === 'upload' && (
              <Upload className={`h-6 w-6 ${cfg.iconColor}`} />
            )}
            {renderedPopup.variant === 'export' && (
              <FileOutput className={`h-6 w-6 ${cfg.iconColor}`} />
            )}
            {renderedPopup.variant === 'download' && (
              <Download className={`h-6 w-6 ${cfg.iconColor}`} />
            )}
            {renderedPopup.variant === 'delete' && (
              <Trash2 className={`h-6 w-6 ${cfg.iconColor}`} />
            )}
            {renderedPopup.variant === 'error' && (
              <AlertCircle className={`h-7 w-7 ${cfg.iconColor}`} />
            )}
          </span>
        </div>

        <span
          className={`mb-2 inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${cfg.smsPillClass}`}
        >
          {cfg.smsLabel}
        </span>

        <h3 className={`text-lg font-bold tracking-tight ${cfg.titleColor}`}>
          {renderedPopup.title}
        </h3>
        {renderedPopup.message && (
          <p className="mt-1.5 text-xs sm:text-[13px] leading-relaxed text-black">
            {renderedPopup.message}
          </p>
        )}

        {/* Auto-dismiss progress bar */}
        <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/10">
          <div
            className={`h-full ${cfg.barColor} origin-left popup-progress-shrink`}
            style={{ animationDuration: `${duration}ms` }}
          />
        </div>
      </div>
    </div>
  );
};

import React, { useEffect } from 'react';
import {
  Download,
  FileOutput,
  MessageSquareText,
  Pencil,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ActivityNotification } from '../utils/adminPermission';

interface ActivityToastBannerProps {
  notification: ActivityNotification | null;
  onDismiss: () => void;
}

export const ActivityToastBanner: React.FC<ActivityToastBannerProps> = ({
  notification,
  onDismiss,
}) => {
  useEffect(() => {
    if (!notification) return;
    const timer = window.setTimeout(() => {
      onDismiss();
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [notification?.id, onDismiss]);

  if (!notification) return null;

  const isDownload = notification.kind === 'download' || notification.tone === 'download';
  const isDelete = notification.tone === 'delete';
  const isUpload = notification.tone === 'upload';
  const isExport = notification.tone === 'export';
  const isEdit = notification.tone === 'edit';

  const frameClass = isDownload || isExport
    ? 'border-sky-500 bg-sky-50'
    : isDelete
      ? 'border-rose-500 bg-rose-50'
      : isUpload
        ? 'border-indigo-500 bg-indigo-50'
        : isEdit
          ? 'border-blue-500 bg-blue-50'
          : 'border-emerald-500 bg-emerald-50';

  const badgeClass = isDownload || isExport
    ? 'bg-sky-600 text-white'
    : isDelete
      ? 'bg-rose-600 text-white'
      : isUpload
        ? 'bg-indigo-600 text-white'
        : isEdit
          ? 'bg-blue-600 text-white'
          : 'bg-emerald-600 text-white';

  const badgeLabel = isDownload
    ? 'SMS · Download'
    : isExport
      ? 'SMS · Export'
      : isUpload
        ? 'SMS · Upload'
        : isDelete
          ? 'SMS · Delete'
          : isEdit
            ? 'SMS · Edit'
            : 'SMS · Update';

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print fixed right-3 top-[56px] z-[95] w-[min(92vw,340px)] pointer-events-auto"
    >
      <div
        className={`relative flex items-start gap-2.5 rounded-xl border-2 p-3 shadow-xl text-black popup-card-in ${frameClass}`}
      >
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-black">
          {isDownload ? (
            <Download className="h-4 w-4 text-sky-700" />
          ) : isExport ? (
            <FileOutput className="h-4 w-4 text-sky-700" />
          ) : isUpload ? (
            <Upload className="h-4 w-4 text-indigo-700" />
          ) : isDelete ? (
            <Trash2 className="h-4 w-4 text-rose-700" />
          ) : isEdit ? (
            <Pencil className="h-4 w-4 text-blue-700" />
          ) : (
            <MessageSquareText className="h-4 w-4 text-emerald-700" />
          )}
        </div>

        <div className="min-w-0 flex-1 pr-5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${badgeClass}`}
            >
              {badgeLabel}
            </span>
            <span className="font-mono-num text-[10px] font-medium text-black">
              {notification.timeLabel}
            </span>
          </div>
          <p className="mt-1 text-xs font-bold text-black leading-snug">
            {notification.title}
          </p>
          <p className="mt-0.5 text-[11px] text-black leading-snug break-words">
            {notification.message}
          </p>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          aria-label="Close alert"
          className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-md text-black hover:bg-white/70 cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};

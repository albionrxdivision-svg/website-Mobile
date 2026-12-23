import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  Mail,
  Plus,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { DepotDetailReportData } from '../types/depot';
import {
  connectGoogleDriveOAuth,
  getDriveAccessToken,
  refreshDriveAccessTokenSilently,
} from '../services/cloudSync';
import {
  ReportMailConfig,
  buildRangpurDailyReportEmail,
  isValidEmailAddress,
  sendGmailReportEmail,
  writeReportMailConfig,
} from '../services/reportMailService';

interface ReportMailModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: ReportMailConfig;
  onChangeConfig: (next: ReportMailConfig) => void;
  reportData: DepotDetailReportData;
  selectedMonth: string;
}

export const ReportMailModal: React.FC<ReportMailModalProps> = ({
  isOpen,
  onClose,
  config,
  onChangeConfig,
  reportData,
  selectedMonth,
}) => {
  const [newEmail, setNewEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [sending, setSending] = useState(false);
  const [showConfirmSend, setShowConfirmSend] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [hasToken, setHasToken] = useState<boolean>(() => Boolean(getDriveAccessToken()));

  useEffect(() => {
    if (isOpen) {
      setHasToken(Boolean(getDriveAccessToken()));
      setShowConfirmSend(false);
      setStatusMsg(null);
      setEmailError(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const saveConfig = (next: ReportMailConfig) => {
    writeReportMailConfig(next);
    onChangeConfig(next);
  };

  const handleAddEmail = () => {
    const clean = newEmail.trim().toLowerCase();
    if (!clean) return;
    if (!isValidEmailAddress(clean)) {
      setEmailError('Valid email address দিন (e.g. manager@company.com)');
      return;
    }
    if (config.recipients.includes(clean)) {
      setEmailError('এই email আগে থেকেই added আছে।');
      return;
    }
    setEmailError(null);
    setNewEmail('');
    saveConfig({ ...config, recipients: [...config.recipients, clean] });
  };

  const handleRemoveEmail = (email: string) => {
    saveConfig({
      ...config,
      recipients: config.recipients.filter((e) => e !== email),
    });
  };

  const handleConnectGmail = async () => {
    setConnecting(true);
    setStatusMsg(null);
    try {
      const result = await connectGoogleDriveOAuth();
      if (result?.accessToken) {
        setHasToken(true);
        setStatusMsg({
          type: 'ok',
          text: `Gmail connected${result.driveEmail ? ` (${result.driveEmail})` : ''}.`,
        });
      }
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Google connection failed.',
      });
    } finally {
      setConnecting(false);
    }
  };

  const handleConfirmSendNow = async () => {
    setShowConfirmSend(false);
    if (config.recipients.length === 0) {
      setStatusMsg({ type: 'err', text: 'আগে অন্তত একটি email address যোগ করুন।' });
      return;
    }
    setSending(true);
    setStatusMsg(null);
    try {
      let token = getDriveAccessToken();
      if (!token) {
        token = await refreshDriveAccessTokenSilently();
      }
      if (!token) {
        const res = await connectGoogleDriveOAuth();
        token = res?.accessToken || null;
      }
      if (!token) {
        throw new Error('Gmail permission পাওয়া যায়নি। আবার Connect Gmail এ ক্লিক করুন।');
      }
      setHasToken(true);
      const built = buildRangpurDailyReportEmail(reportData, selectedMonth);
      await sendGmailReportEmail({
        accessToken: token,
        to: config.recipients,
        subject: built.subject,
        htmlBody: built.htmlBody,
        textBody: built.textBody,
        csvFilename: built.csvFilename,
        csvContent: built.csvContent,
      });
      const nowMs = Date.now();
      const todayKey = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Dhaka',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(nowMs));
      saveConfig({
        ...config,
        lastSentDate: todayKey,
        lastSentAtMs: nowMs,
        lastError: undefined,
      });
      setStatusMsg({
        type: 'ok',
        text: `রিপোর্ট সফলভাবে পাঠানো হয়েছে (${config.recipients.length} টি email-এ)।`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Email পাঠানো যায়নি।';
      saveConfig({ ...config, lastError: msg });
      setStatusMsg({ type: 'err', text: msg });
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Daily Report Mail Settings"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#1D3252] bg-[#0A1526] text-[#F8FBFF] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#1D3252] bg-[#07162B] px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#00D4FF]/40 bg-[#00D4FF]/10 text-[#00D4FF]">
              <Mail className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold leading-tight">Daily Report Mail</h3>
              <p className="text-[11px] text-[#8FA8C8]">Rangpur Depot · Day-Wise CSV</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close mail settings"
            className="rounded-lg p-1.5 text-[#8FA8C8] hover:bg-[#132642] hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 p-4 max-h-[75vh] overflow-y-auto">
          {/* Recipient Email List */}
          <div>
            <label className="block text-xs font-semibold text-[#CBD9EB] mb-1.5">
              Recipient Email Addresses
            </label>
            <div className="flex items-center gap-2">
              <input
                type="email"
                value={newEmail}
                onChange={(e) => {
                  setNewEmail(e.target.value);
                  if (emailError) setEmailError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddEmail();
                  }
                }}
                placeholder="example@gmail.com"
                className="flex-1 rounded-lg border border-[#243B5E] bg-[#07111F] px-3 py-2 text-xs text-[#F8FBFF] placeholder:text-[#5F7B9E] focus:border-[#00D4FF] focus:outline-none"
              />
              <button
                type="button"
                onClick={handleAddEmail}
                className="inline-flex items-center gap-1 rounded-lg bg-[#00D4FF] px-3 py-2 text-xs font-bold text-[#041423] hover:bg-[#38E0FF] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </div>
            {emailError && <p className="mt-1 text-[11px] text-[#FDA4AF]">{emailError}</p>}

            <div className="mt-2.5 space-y-1.5">
              {config.recipients.length === 0 ? (
                <p className="rounded-lg border border-dashed border-[#243B5E] bg-[#07111F]/60 px-3 py-2.5 text-center text-[11px] text-[#738BA8]">
                  এখনো কোনো email যোগ করা হয়নি।
                </p>
              ) : (
                config.recipients.map((email) => (
                  <div
                    key={email}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#1D3252] bg-[#07111F] px-3 py-1.5 text-xs"
                  >
                    <span className="truncate text-[#E2ECF9]">{email}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveEmail(email)}
                      aria-label={`Remove ${email}`}
                      className="text-[#8FA8C8] hover:text-[#FB7185] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Schedule Controls */}
          <div className="rounded-xl border border-[#1D3252] bg-[#07111F] p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-[#00D4FF]" />
                <div>
                  <p className="text-xs font-semibold text-[#F8FBFF]">Daily Auto Mail</p>
                  <p className="text-[11px] text-[#8FA8C8]">Time zone: Asia/Dhaka</p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={config.enabled}
                onClick={() => saveConfig({ ...config, enabled: !config.enabled })}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
                  config.enabled ? 'bg-[#34F59B]' : 'bg-[#243B5E]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full bg-[#07111F] transition-transform ${
                    config.enabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <label className="text-xs text-[#CBD9EB]" htmlFor="report-mail-time">
                প্রতিদিন পাঠানোর সময়
              </label>
              <input
                id="report-mail-time"
                type="time"
                value={config.sendTime}
                onChange={(e) => saveConfig({ ...config, sendTime: e.target.value || '09:00' })}
                className="rounded-lg border border-[#243B5E] bg-[#0A1526] px-2.5 py-1 font-mono-num text-xs text-[#00D4FF] focus:border-[#00D4FF] focus:outline-none"
              />
            </div>

            <p className="text-[11px] leading-relaxed text-[#7E99BA]">
              অ্যাপটি খোলা ও Google-এ signed in থাকলে প্রতিদিন {config.sendTime} (Asia/Dhaka)-এ রিপোর্ট অটোমেটিক পাঠানো হবে।
            </p>
          </div>

          {/* Gmail Connection Status */}
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#1D3252] bg-[#07111F] px-3 py-2">
            <div className="flex items-center gap-2 text-xs">
              <span
                className={`h-2 w-2 rounded-full ${hasToken ? 'bg-[#34F59B]' : 'bg-amber-400'}`}
              />
              <span className="text-[#CBD9EB]">
                {hasToken ? 'Gmail Ready' : 'Gmail permission needed'}
              </span>
            </div>
            <button
              type="button"
              disabled={connecting}
              onClick={() => void handleConnectGmail()}
              className="rounded-md border border-[#00D4FF]/50 bg-[#00D4FF]/10 px-2.5 py-1 text-[11px] font-semibold text-[#00D4FF] hover:bg-[#00D4FF]/20 disabled:opacity-60 cursor-pointer"
            >
              {connecting ? 'Connecting...' : hasToken ? 'Reconnect' : 'Connect Gmail'}
            </button>
          </div>

          {config.lastSentDate && (
            <p className="text-[11px] text-[#8FA8C8]">
              Last sent: <span className="font-mono-num text-[#34F59B]">{config.lastSentDate}</span>
            </p>
          )}

          {statusMsg && (
            <div
              className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                statusMsg.type === 'ok'
                  ? 'border-[#34F59B]/40 bg-[#34F59B]/10 text-[#6EE7B7]'
                  : 'border-[#FB7185]/40 bg-[#FB7185]/10 text-[#FDA4AF]'
              }`}
            >
              {statusMsg.type === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              )}
              <span>{statusMsg.text}</span>
            </div>
          )}

          {/* Explicit Confirmation Step before sending email */}
          {showConfirmSend && (
            <div className="rounded-xl border border-amber-400/50 bg-amber-500/10 p-3 space-y-2">
              <p className="text-xs font-semibold text-amber-200">
                নিচের {config.recipients.length} টি email-এ {selectedMonth || 'current'} মাসের Rangpur Depot Report এখনই পাঠাবেন?
              </p>
              <p className="text-[11px] text-amber-100/80 break-all">
                {config.recipients.join(', ')}
              </p>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowConfirmSend(false)}
                  className="rounded-lg border border-[#243B5E] bg-[#0F1E34] px-3 py-1.5 text-xs font-medium text-[#CBD9EB] hover:bg-[#172C4A] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmSendNow()}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#34F59B] px-3 py-1.5 text-xs font-bold text-[#041D14] hover:bg-[#5EF8AF] cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Confirm & Send</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-2 border-t border-[#1D3252] bg-[#07162B] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#243B5E] bg-[#0F1E34] px-3 py-2 text-xs font-medium text-[#CBD9EB] hover:border-[#00D4FF] cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            disabled={sending || config.recipients.length === 0 || showConfirmSend}
            onClick={() => {
              setStatusMsg(null);
              setShowConfirmSend(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#00D4FF] px-3.5 py-2 text-xs font-bold text-[#041423] hover:bg-[#38E0FF] disabled:opacity-50 cursor-pointer"
          >
            {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            <span>{sending ? 'Sending...' : 'Send Report Now'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

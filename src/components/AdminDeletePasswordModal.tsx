import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Loader2, ShieldAlert, ShieldCheck, Trash2, X } from 'lucide-react';
import { isDestructiveActionTitle } from '../utils/adminPermission';

interface AdminDeletePasswordModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  adminLoginId: string;
  onVerifyPassword: (password: string) => Promise<boolean>;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}

export const AdminDeletePasswordModal: React.FC<AdminDeletePasswordModalProps> = ({
  isOpen,
  title,
  description,
  adminLoginId,
  onVerifyPassword,
  onConfirm,
  onCancel,
}) => {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setPassword('');
      setShowPassword(false);
      setError('');
      setSubmitting(false);
      return;
    }
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [isOpen, title, description]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, submitting, onCancel]);

  if (!isOpen) return null;

  const isDestructive = isDestructiveActionTitle(title);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!password) {
      setError('Please enter the Admin permission password.');
      inputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const ok = await onVerifyPassword(password);
      if (!ok) {
        setError('Incorrect Admin permission password. Action cancelled.');
        setSubmitting(false);
        inputRef.current?.focus();
        inputRef.current?.select();
        return;
      }
      await onConfirm();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed. Please try again.');
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Admin Permission Required'}
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-sm"
      onClick={() => {
        if (!submitting) onCancel();
      }}
    >
      <div
        className={`w-full max-w-md rounded-2xl border-2 bg-white p-5 shadow-2xl space-y-4 ${
          isDestructive ? 'border-rose-300' : 'border-sky-300'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-lg border text-black shrink-0 ${
                isDestructive ? 'border-rose-300 bg-rose-50' : 'border-sky-300 bg-sky-50'
              }`}
            >
              {isDestructive ? (
                <ShieldAlert className="h-4 w-4 text-rose-700" />
              ) : (
                <ShieldCheck className="h-4 w-4 text-sky-700" />
              )}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-black truncate">
                {title || 'Admin Permission Required'}
              </h3>
              <p className="text-[11px] text-black">
                Admin Permission · ID:{' '}
                <span className="font-mono-num font-semibold text-black">
                  {adminLoginId || 'rangpur'}
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            aria-label="Close permission modal"
            className="rounded-lg border border-slate-200 p-1.5 text-black hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs text-black leading-relaxed ${
            isDestructive
              ? 'border-rose-200 bg-rose-50/60'
              : 'border-sky-200 bg-sky-50/60'
          }`}
        >
          {description}
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <div>
            <label
              htmlFor="admin-delete-password-input"
              className="block text-xs font-semibold text-black mb-1.5"
            >
              Enter Admin Permission Password
            </label>
            <div className="relative">
              <input
                id="admin-delete-password-input"
                ref={inputRef}
                type={showPassword ? 'text' : 'password'}
                autoComplete="off"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError('');
                }}
                placeholder="Permission password"
                disabled={submitting}
                className={`w-full rounded-lg border border-slate-300 bg-slate-50 pl-3 pr-10 py-2.5 text-sm text-black placeholder:text-slate-500 focus:outline-none min-h-[42px] ${
                  isDestructive ? 'focus:border-rose-500' : 'focus:border-sky-500'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-black hover:text-black cursor-pointer"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {error && (
              <p className="mt-1.5 text-xs font-semibold text-rose-700">{error}</p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={onCancel}
              className="rounded-lg border border-slate-300 bg-slate-50 px-4 py-2 text-xs font-medium text-black hover:bg-slate-100 disabled:opacity-50 min-h-[38px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 min-h-[38px] cursor-pointer ${
                isDestructive
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-sky-600 hover:bg-sky-700'
              }`}
            >
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Verifying...</span>
                </>
              ) : isDestructive ? (
                <>
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Confirm Delete</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>Confirm Permission</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

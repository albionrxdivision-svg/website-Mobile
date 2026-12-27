import React, { useMemo, useState } from 'react';
import { Check, CheckCircle2, Clock3, Copy, Pencil, Trash2, Upload, X, XCircle } from 'lucide-react';
import { ALL_PAYMENT_METHODS } from '../data/bankDirectory';
import {
  Member,
  MemberTakaJoma,
  MonthlySalesRecord,
  OnlinePaymentConfig,
  TakaJomaStatus,
} from '../types/depot';
import {
  buildDayWiseDepositSummaries,
  classifyPaymentMethodLabel,
  compareMembersByHierarchy,
  copyTextToClipboard,
  formatDisplayDate,
  formatTaka,
  normalizeCodeKey,
  todayIso,
} from '../utils/depotCalculators';
import {
  findDuplicateDepositSubmission,
  prepareSlipImageFile,
  saveSlipPhoto,
} from '../utils/slipPhotoStore';
import { buildSlipSubmissionNote, scanDepositSlipImage } from '../utils/slipScanner';
import { SlipPhotoCell, SlipPhotoModal } from './SlipPhotoViewer';
import { TablePaginationBar, useTablePagination } from './TablePaginationBar';

interface DepositsTabProps {
  members: Member[];
  monthlySales?: MonthlySalesRecord[];
  submissions: MemberTakaJoma[];
  onlinePaymentConfig: OnlinePaymentConfig;
  onSubmitDeposit: (entry: Omit<MemberTakaJoma, 'id'>) => Promise<void>;
  onUpdateStatus: (id: string, nextStatus: TakaJomaStatus) => Promise<void>;
  onUpdateDeposit?: (
    id: string,
    patch: {
      date?: string;
      code?: string;
      name?: string;
      bankName?: string;
      amount?: number;
      note?: string;
    }
  ) => Promise<void>;
  onDeleteDeposit?: (id: string) => Promise<void>;
}

export const DepositsTab: React.FC<DepositsTabProps> = ({
  members,
  monthlySales = [],
  submissions,
  onlinePaymentConfig,
  onSubmitDeposit,
  onUpdateStatus,
  onUpdateDeposit,
  onDeleteDeposit,
}) => {
  const [date, setDate] = useState(todayIso());
  const [memberId, setMemberId] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [isCustomName, setIsCustomName] = useState(false);
  const [selectedBank, setSelectedBank] = useState('Cash');
  const [slipHash, setSlipHash] = useState('');
  const [slipPreviewUrl, setSlipPreviewUrl] = useState('');
  const [scannedTrxId, setScannedTrxId] = useState('');
  const [slipError, setSlipError] = useState('');
  const [slipScanInfo, setSlipScanInfo] = useState('');
  const [slipUploading, setSlipUploading] = useState(false);
  const [viewerPhotoUrl, setViewerPhotoUrl] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [viewMode, setViewMode] = useState<'submissions' | 'daywise'>('submissions');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingDepositId, setEditingDepositId] = useState<string | null>(null);
  const [editDepositDraft, setEditDepositDraft] = useState<{
    date: string;
    code: string;
    name: string;
    bankName: string;
    amount: string;
    note: string;
  } | null>(null);
  const [savingDepositEdit, setSavingDepositEdit] = useState(false);
  const [editDepositError, setEditDepositError] = useState('');

  const orderedMembers = useMemo(
    () => [...members].sort(compareMembersByHierarchy),
    [members]
  );

  const codeOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ key: string; code: string; name: string; designation: string }> = [];
    for (const m of orderedMembers) {
      const c = String(m.code || '').trim();
      const k = normalizeCodeKey(c);
      if (!c || !k || seen.has(k)) continue;
      seen.add(k);
      list.push({ key: m.id, code: c, name: m.name, designation: m.designation || '' });
    }
    for (const s of monthlySales) {
      const c = String(s.code || '').trim();
      const k = normalizeCodeKey(c);
      if (!c || !k || seen.has(k)) continue;
      seen.add(k);
      list.push({ key: `sale_${k}`, code: c, name: s.name, designation: s.designation || '' });
    }
    return list;
  }, [orderedMembers, monthlySales]);

  const dayWiseList = useMemo(
    () => buildDayWiseDepositSummaries(submissions),
    [submissions]
  );

  const enabledOnlineAccounts = useMemo(
    () =>
      onlinePaymentConfig.isOnlinePaymentEnabled
        ? onlinePaymentConfig.accounts.filter(
            (a) => a.isEnabled && a.channel !== 'ROCKET' && a.accountNumber.trim()
          )
        : [],
    [onlinePaymentConfig]
  );

  const handleCopyAccount = async (id: string, number: string) => {
    const ok = await copyTextToClipboard(number);
    if (ok) {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    }
  };

  const handleCodeChange = (rawCode: string) => {
    setCode(rawCode);
    const key = normalizeCodeKey(rawCode);
    if (!key) {
      setMemberId('');
      return;
    }
    const match = orderedMembers.find((m) => normalizeCodeKey(m.code) === key);
    if (match) {
      setMemberId(match.id);
      setName(match.name);
      setIsCustomName(false);
      return;
    }
    const saleMatch = monthlySales.find((s) => normalizeCodeKey(s.code) === key);
    if (saleMatch) {
      setMemberId('');
      setName(saleMatch.name || '');
      setIsCustomName(true);
    } else {
      setMemberId('');
    }
  };

  const handleMemberNameSelect = (nextValue: string) => {
    if (nextValue === '__custom__') {
      setMemberId('');
      setName('');
      setIsCustomName(true);
      return;
    }
    const match = orderedMembers.find((m) => m.id === nextValue);
    if (match) {
      setMemberId(match.id);
      setCode(match.code || '');
      setName(match.name);
      setIsCustomName(false);
    } else {
      setMemberId('');
      setName('');
    }
  };

  const startEditDeposit = (dep: MemberTakaJoma) => {
    setEditingDepositId(dep.id);
    setEditDepositDraft({
      date: dep.date || todayIso(),
      code: dep.code || '',
      name: dep.name || '',
      bankName: classifyPaymentMethodLabel(dep.bankName || 'Cash').channelLabel,
      amount: String(dep.amount || 0),
      note: dep.note || '',
    });
    setEditDepositError('');
  };

  const handleEditDraftCodeChange = (nextCode: string) => {
    const key = normalizeCodeKey(nextCode);
    const matched = key
      ? orderedMembers.find((m) => normalizeCodeKey(m.code) === key)
      : undefined;
    const matchedSale =
      !matched && key
        ? monthlySales.find((s) => normalizeCodeKey(s.code) === key)
        : undefined;
    const resolvedName = matched?.name || matchedSale?.name;
    setEditDepositDraft((prev) =>
      prev
        ? {
            ...prev,
            code: nextCode,
            name: resolvedName ? resolvedName : prev.name,
          }
        : prev
    );
  };

  const reversedSubmissions = useMemo(() => [...submissions].reverse(), [submissions]);
  const depositsPagination = useTablePagination(reversedSubmissions, 20);

  const cancelEditDeposit = () => {
    if (savingDepositEdit) return;
    setEditingDepositId(null);
    setEditDepositDraft(null);
    setEditDepositError('');
  };

  const saveEditDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateDeposit || !editingDepositId || !editDepositDraft) return;
    const parsedAmount = Number.parseFloat(editDepositDraft.amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setEditDepositError('Please enter a valid positive amount.');
      return;
    }
    setSavingDepositEdit(true);
    setEditDepositError('');
    try {
      await onUpdateDeposit(editingDepositId, {
        date: editDepositDraft.date.trim() || todayIso(),
        code: editDepositDraft.code.trim(),
        name: editDepositDraft.name.trim(),
        bankName: classifyPaymentMethodLabel(editDepositDraft.bankName || 'Cash').channelLabel,
        amount: parsedAmount,
        note: editDepositDraft.note.trim(),
      });
      setEditingDepositId(null);
      setEditDepositDraft(null);
    } catch (err) {
      setEditDepositError(
        err instanceof Error ? err.message : 'Could not update deposit record.'
      );
    } finally {
      setSavingDepositEdit(false);
    }
  };

  const handleSlipFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSlipError('');
    setSlipScanInfo('');
    setSlipUploading(true);
    try {
      const { slipHash: nextHash, dataUrl } = await prepareSlipImageFile(file);

      const imageDupCheck = findDuplicateDepositSubmission(submissions, nextHash);
      if (imageDupCheck.isDuplicate) {
        setSlipHash('');
        setSlipPreviewUrl('');
        setScannedTrxId('');
        setSlipError(imageDupCheck.reason);
        return;
      }

      const scan = await scanDepositSlipImage(dataUrl);

      if (scan.isAiGeneratedOrTampered) {
        setSlipHash('');
        setSlipPreviewUrl('');
        setScannedTrxId('');
        setSlipError(
          `AI-generated or digitally altered photo detected. AI-created slips cannot be submitted.${scan.aiDetectionReason ? ` (${scan.aiDetectionReason})` : ''}`
        );
        return;
      }

      if (!scan.isValidDepositSlip) {
        setSlipHash('');
        setSlipPreviewUrl('');
        setScannedTrxId('');
        setSlipError(
          `Uploaded photo does not appear to be a valid bank or mobile banking deposit slip.${scan.aiDetectionReason ? ` (${scan.aiDetectionReason})` : ''}`
        );
        return;
      }

      const trxDupCheck = findDuplicateDepositSubmission(
        submissions,
        nextHash,
        scan.transactionId,
        scan.amount
      );
      if (trxDupCheck.isDuplicate) {
        setSlipHash('');
        setSlipPreviewUrl('');
        setScannedTrxId('');
        setSlipError(trxDupCheck.reason);
        return;
      }

      await saveSlipPhoto(nextHash, dataUrl);
      setSlipHash(nextHash);
      setSlipPreviewUrl(dataUrl);
      setScannedTrxId(scan.transactionId);

      if (scan.detectedChannel) {
        setSelectedBank(scan.detectedChannel);
      }
      if (scan.amount > 0) {
        setAmount(String(scan.amount));
      }
      if (scan.depositDate) {
        setDate(scan.depositDate);
      }

      if (!memberId && !code.trim() && scan.memberCodeOrName) {
        const refNorm = scan.memberCodeOrName.trim().toLowerCase();
        const digitsMatch = /(\d{3,6})/.exec(refNorm)?.[1] || '';
        const matched = orderedMembers.find((m) => {
          const mCode = (m.code || '').trim().toLowerCase();
          const mName = m.name.trim().toLowerCase();
          return (
            (mCode && (mCode === refNorm || (digitsMatch && mCode === digitsMatch))) ||
            mName === refNorm
          );
        });
        if (matched) {
          setMemberId(matched.id);
          setCode(matched.code || '');
          setName(matched.name);
          setIsCustomName(false);
        }
      }

      const summaryParts = [
        `Bank: ${scan.detectedChannel}`,
        scan.amount > 0 ? `Amount: ${formatTaka(scan.amount)}` : 'Amount not detected',
        scan.transactionId ? `TrxID: ${scan.transactionId}` : '',
      ].filter(Boolean);
      setSlipScanInfo(`Slip verified · ${summaryParts.join(' · ')}`);
    } catch (err) {
      setSlipHash('');
      setSlipPreviewUrl('');
      setScannedTrxId('');
      setSlipError(
        err instanceof Error ? err.message : 'Failed to scan slip photo. Please try again.'
      );
    } finally {
      setSlipUploading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (slipUploading) return;
    setSlipError('');

    const num = Number.parseFloat(amount);
    if (!Number.isFinite(num) || num <= 0) return;

    if (slipHash || scannedTrxId) {
      const dupCheck = findDuplicateDepositSubmission(
        submissions,
        slipHash,
        scannedTrxId,
        num
      );
      if (dupCheck.isDuplicate) {
        setSlipError(dupCheck.reason);
        return;
      }
    }

    const trimmedCode = code.trim();
    const codeKey = normalizeCodeKey(trimmedCode);
    const trimmedName = name.trim();
    const chosenMember =
      orderedMembers.find((m) => m.id === memberId) ||
      (codeKey
        ? orderedMembers.find((m) => normalizeCodeKey(m.code) === codeKey)
        : undefined) ||
      (trimmedName
        ? orderedMembers.find(
            (m) => m.name.trim().toLowerCase() === trimmedName.toLowerCase()
          )
        : undefined) ||
      null;
    const chosenSale =
      !chosenMember && codeKey
        ? monthlySales.find((s) => normalizeCodeKey(s.code) === codeKey)
        : undefined;

    const finalName = trimmedName || chosenMember?.name || chosenSale?.name || 'Admin Entry';
    const finalCode = trimmedCode || chosenMember?.code || chosenSale?.code || '';

    const payload: Omit<MemberTakaJoma, 'id'> = {
      memberId: chosenMember?.id || 'admin_manual',
      name: finalName,
      code: finalCode,
      depot: chosenMember?.depot || chosenMember?.zone || chosenSale?.zone || 'Rangpur Depot',
      designation: chosenMember?.designation || chosenSale?.designation || '',
      area: chosenMember?.area || chosenSale?.area || '',
      bankName: classifyPaymentMethodLabel(selectedBank || 'Cash').channelLabel,
      amount: num,
      date: date || todayIso(),
      note: buildSlipSubmissionNote(scannedTrxId, Boolean(slipHash)),
      slipHash: slipHash || undefined,
      submittedByRole: 'ADMIN',
      createdAtMs: Date.now(),
      approvalStatus: 'APPROVED',
      reviewedAtMs: Date.now(),
    };

    setCode('');
    setMemberId('');
    setName('');
    setIsCustomName(false);
    setAmount('');
    setSlipHash('');
    setSlipPreviewUrl('');
    setScannedTrxId('');
    setSlipError('');
    setSlipScanInfo('');

    void Promise.resolve(onSubmitDeposit(payload)).catch((err) => {
      setSlipError(err instanceof Error ? err.message : 'Failed to submit deposit.');
    });
  };

  return (
    <div className="flex-1 flex flex-col divide-y divide-slate-200">
      {/* Online Payment Channels (Nagad / Bkash / IBBL / Transfer) */}
      {enabledOnlineAccounts.length > 0 && (
        <section>
          <div className="px-4 py-3 sm:px-5 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-black">
              Depot Online Payment Numbers
            </h2>
          </div>
          <div className="divide-y divide-slate-200 bg-slate-50">
            {enabledOnlineAccounts.map((acc) => {
              const channelLabel =
                acc.channel === 'NAGAD'
                  ? 'Nagad'
                  : acc.channel === 'BKASH'
                    ? 'Bkash'
                    : 'IBBL / Transfer';
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => handleCopyAccount(acc.id, acc.accountNumber)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-100 transition-colors min-h-[48px] cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-black">
                      {channelLabel} · {acc.accountType}
                    </p>
                    <p className="mt-0.5 truncate font-mono-num text-xs text-black">
                      {acc.accountNumber}
                    </p>
                  </div>
                  {copiedId === acc.id ? (
                    <Check className="h-4 w-4 text-black shrink-0" />
                  ) : (
                    <Copy className="h-4 w-4 text-black shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Member Deposit Form: Date, Code, Name, Bank, Slip, Amount */}
      <section className="p-4 sm:p-5">
        <h2 className="text-base font-semibold text-black">Member Deposit Form</h2>
        <form
          onSubmit={handleSubmit}
          className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5"
        >
          <div>
            <label className="block text-xs font-medium text-black mb-1">Date</label>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-black focus:border-sky-500 focus:outline-none min-h-[42px]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-black mb-1">Code</label>
            <input
              type="text"
              list="deposit-member-codes"
              value={code}
              onChange={(e) => handleCodeChange(e.target.value)}
              placeholder="Enter Code (e.g. 2501)"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-sm text-black focus:border-sky-500 focus:outline-none min-h-[42px]"
            />
            <datalist id="deposit-member-codes">
              {codeOptions.map((item) => (
                <option key={item.key} value={item.code}>
                  {item.name} {item.designation ? `(${item.designation})` : ''}
                </option>
              ))}
            </datalist>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-medium text-black">Name</label>
              {isCustomName && orderedMembers.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setIsCustomName(false);
                    setName('');
                    setMemberId('');
                  }}
                  className="text-[11px] font-medium text-black hover:underline cursor-pointer"
                >
                  Select from list
                </button>
              )}
            </div>
            {orderedMembers.length > 0 && !isCustomName ? (
              <select
                required
                value={memberId}
                onChange={(e) => handleMemberNameSelect(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-black focus:border-sky-500 focus:outline-none min-h-[42px]"
              >
                <option value="">Select Member Name...</option>
                {orderedMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                    {m.code ? ` (${m.code})` : ''}
                  </option>
                ))}
                <option value="__custom__">+ Enter Custom Name</option>
              </select>
            ) : (
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Member Name"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-black focus:border-sky-500 focus:outline-none min-h-[42px]"
              />
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-black mb-1">Bank</label>
            <select
              value={selectedBank}
              onChange={(e) => setSelectedBank(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-black focus:border-sky-500 focus:outline-none min-h-[42px]"
            >
              {ALL_PAYMENT_METHODS.map((item) => (
                <option key={item.shortCode} value={item.enName}>
                  {item.enName}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-black mb-1">Slip</label>
            {slipPreviewUrl ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-sky-300 bg-slate-50 px-2.5 py-1.5 min-h-[42px]">
                <button
                  type="button"
                  onClick={() => setViewerPhotoUrl(slipPreviewUrl)}
                  className="flex items-center gap-2 min-w-0 cursor-pointer"
                >
                  <img
                    src={slipPreviewUrl}
                    alt="Slip preview"
                    className="h-7 w-7 rounded object-cover border border-slate-200 shrink-0"
                  />
                  <span className="truncate text-xs font-medium text-black">
                    Slip Photo
                  </span>
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  <label
                    title="Change slip photo"
                    aria-label="Change slip photo"
                    className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-black hover:text-black cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => void handleSlipFileChange(e)}
                      className="hidden"
                    />
                  </label>
                    <button
                    type="button"
                    onClick={() => {
                      setSlipHash('');
                      setSlipPreviewUrl('');
                      setScannedTrxId('');
                      setSlipError('');
                      setSlipScanInfo('');
                    }}
                    aria-label="Remove slip photo"
                    className="flex h-7 w-7 items-center justify-center rounded-md border border-rose-200 bg-white text-black hover:bg-rose-50 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <label className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-black hover:border-sky-500 hover:text-black transition-colors min-h-[42px] cursor-pointer">
                <Upload className="h-4 w-4 text-black shrink-0" />
                <span>{slipUploading ? 'Scanning slip...' : 'Upload Slip Photo'}</span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={slipUploading}
                  onChange={(e) => void handleSlipFileChange(e)}
                  className="hidden"
                />
              </label>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-black mb-1">Amount</label>
            <input
              type="number"
              min="1"
              step="any"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-sm text-black focus:border-sky-500 focus:outline-none min-h-[42px]"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-2 flex flex-wrap items-center gap-2">
            {ALL_PAYMENT_METHODS.map((item) => (
              <button
                key={`${item.category}-${item.shortCode}`}
                type="button"
                onClick={() => setSelectedBank(item.enName)}
                className={`rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer min-h-[38px] ${
                  selectedBank === item.enName
                    ? 'border-sky-500 bg-sky-50 text-black'
                    : 'border-slate-200 bg-slate-50 text-black hover:text-black'
                }`}
              >
                {item.enName}
              </button>
            ))}
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={slipUploading}
              className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 min-h-[42px] cursor-pointer"
            >
              {slipUploading ? 'Scanning Slip...' : 'Submit Deposit'}
            </button>
          </div>
        </form>
        {slipError && (
          <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-black">
            {slipError}
          </p>
        )}
        {slipScanInfo && !slipError && (
          <p className="mt-3 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-black">
            {slipScanInfo}
          </p>
        )}
      </section>

      {/* Submissions & Day-Wise View */}
      <section className="flex-1 flex flex-col p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-base font-semibold text-black">Transaction Records</h2>
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <div className="flex items-center gap-1 rounded-lg bg-slate-50 p-1 border border-slate-200">
              <button
                type="button"
                onClick={() => setViewMode('submissions')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  viewMode === 'submissions' ? 'bg-sky-50 text-black' : 'text-black hover:text-black'
                }`}
              >
                All Slips ({submissions.length})
              </button>
              <button
                type="button"
                onClick={() => setViewMode('daywise')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  viewMode === 'daywise' ? 'bg-sky-50 text-black' : 'text-black hover:text-black'
                }`}
              >
                Day-Wise Summary ({dayWiseList.length})
              </button>
            </div>
          </div>
        </div>

        {viewMode === 'daywise' ? (
          dayWiseList.length === 0 ? (
            <p className="mt-6 text-center text-sm text-black py-6">No deposits recorded yet.</p>
          ) : (
            <div className="mt-4 divide-y divide-slate-200">
              {dayWiseList.map((day) => (
                <div key={day.date} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                  <div>
                    <p className="text-sm font-semibold text-black">{formatDisplayDate(day.date)}</p>
                    <p className="mt-0.5 text-xs text-black">
                      {day.entryCount} slips · {day.memberCount} {day.memberCount === 1 ? 'member' : 'members'}
                      {day.pendingCount > 0 ? ` · ${day.pendingCount} pending` : ''}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono-num text-sm font-bold text-black">
                      {formatTaka(day.approvedAmount)}
                    </p>
                    {day.pendingAmount > 0 && (
                      <p className="font-mono-num text-xs text-black">
                        Pending {formatTaka(day.pendingAmount)}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )
        ) : submissions.length === 0 ? (
          <p className="mt-6 text-center text-sm text-black py-6">
            No Taka Joma slips submitted yet.
          </p>
        ) : (
          <>
            <div className="mt-4 hidden md:block flex-1 min-h-[calc(100dvh-280px)] overflow-auto rounded-t-lg border border-slate-200">
              <table className="w-full border-collapse text-left text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-50 text-xs font-semibold text-black">
                    <th className="border-b border-r border-slate-200 px-3 py-2.5">Date</th>
                    <th className="border-b border-r border-slate-200 px-3 py-2.5">Code</th>
                    <th className="border-b border-r border-slate-200 px-3 py-2.5">Name</th>
                    <th className="border-b border-r border-slate-200 px-3 py-2.5">Bank</th>
                    <th className="border-b border-r border-slate-200 px-3 py-2.5">Slip</th>
                    <th className="border-b border-r border-slate-200 px-3 py-2.5 text-right">Amount</th>
                    <th className="border-b border-r border-slate-200 px-3 py-2.5">Status</th>
                    <th className="border-b border-slate-200 px-3 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {depositsPagination.paginatedItems.map((dep) => {
                    const status = (dep.approvalStatus || 'APPROVED').toUpperCase() as TakaJomaStatus;
                    const bankLabel = classifyPaymentMethodLabel(dep.bankName || 'Cash').channelLabel;
                    return (
                      <tr key={dep.id} className="hover:bg-slate-100/80">
                        <td className="border-b border-r border-slate-200 px-3 py-2.5 font-mono-num text-xs text-black whitespace-nowrap">
                          {formatDisplayDate(dep.date)}
                        </td>
                        <td className="border-b border-r border-slate-200 px-3 py-2.5 font-mono-num text-xs font-semibold text-black whitespace-nowrap">
                          {dep.code || '-'}
                        </td>
                        <td className="border-b border-r border-slate-200 px-3 py-2.5 font-medium text-black whitespace-nowrap">
                          {dep.name}
                        </td>
                        <td className="border-b border-r border-slate-200 px-3 py-2.5 text-xs text-black whitespace-nowrap">
                          {bankLabel}
                        </td>
                        <td className="border-b border-r border-slate-200 px-3 py-2.5 text-xs text-black">
                          <SlipPhotoCell
                            slipHash={dep.slipHash}
                            fallbackText={dep.note}
                            onOpenPhoto={setViewerPhotoUrl}
                          />
                        </td>
                        <td className="border-b border-r border-slate-200 px-3 py-2.5 text-right font-mono-num font-semibold text-black whitespace-nowrap">
                          {formatTaka(dep.amount)}
                        </td>
                        <td className="border-b border-r border-slate-200 px-3 py-2.5 text-xs font-medium whitespace-nowrap">
                          {status === 'APPROVED' && (
                            <span className="inline-flex items-center gap-1 text-black">
                              <CheckCircle2 className="h-3.5 w-3.5" /> Approved
                            </span>
                          )}
                          {status === 'PENDING' && (
                            <span className="inline-flex items-center gap-1 text-black">
                              <Clock3 className="h-3.5 w-3.5" /> Pending
                            </span>
                          )}
                          {status === 'REJECTED' && (
                            <span className="inline-flex items-center gap-1 text-black">
                              <XCircle className="h-3.5 w-3.5" /> Rejected
                            </span>
                          )}
                        </td>
                        <td className="border-b border-slate-200 px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {status === 'PENDING' ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onUpdateStatus(dep.id, 'APPROVED')}
                                  className="rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onUpdateStatus(dep.id, 'REJECTED')}
                                  className="rounded-md border border-rose-200 px-2.5 py-1 text-xs font-medium text-black hover:bg-rose-50 cursor-pointer"
                                >
                                  Reject
                                </button>
                              </>
                            ) : (
                              <span className="text-xs text-black">Done</span>
                            )}
                            {onUpdateDeposit && (
                              <button
                                type="button"
                                onClick={() => startEditDeposit(dep)}
                                aria-label="Edit deposit slip"
                                title="Edit deposit slip by Code"
                                className="rounded-md p-1.5 text-black hover:text-black cursor-pointer"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {onDeleteDeposit && (
                              <button
                                type="button"
                                onClick={() => void onDeleteDeposit(dep.id)}
                                aria-label="Delete deposit slip"
                                title="Delete deposit slip"
                                className="rounded-md p-1.5 text-black hover:text-black cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <TablePaginationBar
              totalItems={depositsPagination.totalItems}
              page={depositsPagination.page}
              pageSize={depositsPagination.pageSize}
              onPageChange={depositsPagination.setPage}
              onPageSizeChange={depositsPagination.setPageSize}
              className="mt-auto rounded-b-lg"
            />

            <div className="md:hidden mt-4 divide-y divide-slate-200">
              {depositsPagination.paginatedItems.map((dep) => {
                const status = (dep.approvalStatus || 'APPROVED').toUpperCase() as TakaJomaStatus;
                const bankLabel = classifyPaymentMethodLabel(dep.bankName || 'Cash').channelLabel;
                return (
                  <div key={dep.id} className="py-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          {dep.code && (
                            <span className="font-mono-num text-xs font-bold text-black shrink-0">
                              {dep.code}
                            </span>
                          )}
                          <p className="truncate text-sm font-semibold text-black">
                            {dep.name}
                          </p>
                        </div>
                        <p className="mt-0.5 text-xs text-black">
                          {formatDisplayDate(dep.date)} · {bankLabel}
                        </p>
                        {(dep.slipHash || dep.note) && (
                          <div className="mt-1">
                            <SlipPhotoCell
                              slipHash={dep.slipHash}
                              fallbackText={dep.note}
                              onOpenPhoto={setViewerPhotoUrl}
                            />
                          </div>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono-num text-sm font-bold text-black">
                          {formatTaka(dep.amount)}
                        </p>
                        <p
                          className={`text-xs font-medium ${
                            status === 'APPROVED'
                              ? 'text-black'
                              : status === 'PENDING'
                                ? 'text-black'
                                : 'text-black'
                          }`}
                        >
                          {status}
                        </p>
                      </div>
                    </div>
                    {(status === 'PENDING' || onUpdateDeposit || onDeleteDeposit) && (
                      <div className="flex items-center gap-2 pt-1">
                        {status === 'PENDING' && (
                          <>
                            <button
                              type="button"
                              onClick={() => onUpdateStatus(dep.id, 'APPROVED')}
                              className="flex-1 rounded-lg bg-emerald-600 py-2 text-xs font-semibold text-white min-h-[40px] cursor-pointer"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => onUpdateStatus(dep.id, 'REJECTED')}
                              className="flex-1 rounded-lg border border-rose-200 py-2 text-xs font-medium text-black min-h-[40px] cursor-pointer"
                            >
                              Reject
                            </button>
                          </>
                        )}
                        {onUpdateDeposit && (
                          <button
                            type="button"
                            onClick={() => startEditDeposit(dep)}
                            aria-label="Edit deposit slip"
                            className="inline-flex items-center justify-center gap-1 rounded-lg border border-sky-300 px-3 py-2 text-xs font-medium text-black hover:bg-sky-50 min-h-[40px] cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Edit</span>
                          </button>
                        )}
                        {onDeleteDeposit && (
                          <button
                            type="button"
                            onClick={() => void onDeleteDeposit(dep.id)}
                            aria-label="Delete deposit slip"
                            className="inline-flex items-center justify-center gap-1 rounded-lg border border-rose-200 px-3 py-2 text-xs font-medium text-black hover:bg-rose-50 min-h-[40px] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Delete</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      {editingDepositId && editDepositDraft && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Deposit Record"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-black">
                Edit Deposit Record (Code Based)
              </h3>
              <button
                type="button"
                onClick={cancelEditDeposit}
                disabled={savingDepositEdit}
                aria-label="Close edit dialog"
                className="rounded-md p-1 text-black hover:text-black cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void saveEditDeposit(e)} className="mt-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-black mb-1">
                    Date
                  </label>
                  <input
                    type="date"
                    required
                    value={editDepositDraft.date}
                    onChange={(e) =>
                      setEditDepositDraft((prev) =>
                        prev ? { ...prev, date: e.target.value } : prev
                      )
                    }
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-black focus:border-sky-500 focus:outline-none min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-black mb-1">
                    Code
                  </label>
                  <input
                    type="text"
                    list="deposit-member-codes"
                    value={editDepositDraft.code}
                    onChange={(e) => handleEditDraftCodeChange(e.target.value)}
                    placeholder="Employee Code"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-sm text-black focus:border-sky-500 focus:outline-none min-h-[40px]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-black mb-1">
                    Name
                  </label>
                  <input
                    type="text"
                    required
                    value={editDepositDraft.name}
                    onChange={(e) =>
                      setEditDepositDraft((prev) =>
                        prev ? { ...prev, name: e.target.value } : prev
                      )
                    }
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-black focus:border-sky-500 focus:outline-none min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-black mb-1">
                    Payment Method / Bank
                  </label>
                  <select
                    value={editDepositDraft.bankName}
                    onChange={(e) =>
                      setEditDepositDraft((prev) =>
                        prev ? { ...prev, bankName: e.target.value } : prev
                      )
                    }
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-black focus:border-sky-500 focus:outline-none min-h-[40px]"
                  >
                    {!ALL_PAYMENT_METHODS.some(
                      (item) => item.enName === editDepositDraft.bankName
                    ) && (
                      <option value={editDepositDraft.bankName}>
                        {editDepositDraft.bankName}
                      </option>
                    )}
                    {ALL_PAYMENT_METHODS.map((item) => (
                      <option key={`edit-${item.category}-${item.shortCode}`} value={item.enName}>
                        {item.enName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-black mb-1">
                    Amount
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    value={editDepositDraft.amount}
                    onChange={(e) =>
                      setEditDepositDraft((prev) =>
                        prev ? { ...prev, amount: e.target.value } : prev
                      )
                    }
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-sm text-black focus:border-sky-500 focus:outline-none min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-black mb-1">
                    Note / Slip Ref
                  </label>
                  <input
                    type="text"
                    value={editDepositDraft.note}
                    onChange={(e) =>
                      setEditDepositDraft((prev) =>
                        prev ? { ...prev, note: e.target.value } : prev
                      )
                    }
                    placeholder="Optional note or TrxID"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-black focus:border-sky-500 focus:outline-none min-h-[40px]"
                  />
                </div>
              </div>
              {editDepositError && (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-black">
                  {editDepositError}
                </p>
              )}
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={cancelEditDeposit}
                  disabled={savingDepositEdit}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-black hover:text-black min-h-[38px] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingDepositEdit}
                  className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-[#04182B] hover:bg-[#4EE3FF] disabled:opacity-60 min-h-[38px] cursor-pointer"
                >
                  {savingDepositEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <SlipPhotoModal
        dataUrl={viewerPhotoUrl}
        onClose={() => setViewerPhotoUrl(null)}
      />
    </div>
  );
};

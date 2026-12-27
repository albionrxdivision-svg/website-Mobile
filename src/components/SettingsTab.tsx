import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Clipboard,
  Cloud,
  CloudOff,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  History,
  ImageDown,
  KeyRound,
  Loader2,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { AuthorizedDomainAlert } from './AuthorizedDomainAlert';
import { TablePaginationBar, useTablePagination } from './TablePaginationBar';
import {
  DepotAppState,
  DepotNetSummary,
  HisabTransaction,
  Member,
  MemberLiveLocation,
  MemberTakaJoma,
  MonthlySalesRecord,
  OnlinePaymentConfig,
  PaymentChannel,
  ReportScope,
  SettingsSubPage,
  TakaJomaStatus,
  VoiceCallCenterPrefs,
} from '../types/depot';
import {
  buildAllDaSummaries,
  buildScopedMemberSummaries,
  buildWebsiteMemberUrl,
  calculateSalesSheetMpoTotals,
  copyTextToClipboard,
  formatDisplayMonth,
  formatTaka,
  getRoleRowStyle,
  isDaDesignation,
  isDepotLeaderDesignation,
  isDistributionDesignation,
  isDistributionMember,
  isMpoDesignation,
  normalizeDepotGroupKey,
  sortTeamByHierarchy,
  todayIso,
} from '../utils/depotCalculators';
import {
  buildMemberSheetCsv,
  buildSampleMemberSheetCsv,
  isMemberImageFile,
  parseMemberSheetFile,
  parseMemberSheetText,
} from '../utils/memberSheetParser';
import { downloadDepotReportPng, downloadSalesSheetPng } from '../utils/reportImageExporter';
import {
  buildSalesCsv,
  buildSampleSalesCsv,
  isImageSheetFile,
  parseSalesSheetFile,
  parseSalesSheetText,
} from '../utils/salesSheetParser';
import { hashPasswordPbkdf2, normalizeMemberCode } from '../utils/passwordHasher';
import { DepositsTab } from './DepositsTab';
import { GoogleDrivePanel } from './GoogleDrivePanel';
import { buildSettingsMenuItems } from './SettingsPopupModal';
import { VoiceCallCenterPanel } from './VoiceCallCenterPanel';
import { CyberSecurityPanel } from './CyberSecurityPanel';
import { LiveLocationPanel } from './LiveLocationPanel';
import { CyberSecurityConfig } from '../utils/cyberSecurity';
import { DriveBackupPayload, DriveBackupPrefs } from '../services/googleDriveSync';

function suggestRoleTitle(designation: string): string {
  switch (designation.toUpperCase()) {
    case 'AM':
      return 'Area Manager';
    case 'MPO':
      return 'RX_MPO';
    case 'ASM':
      return 'Area Sales Manager';
    case 'RSC':
      return 'Regional Sales Coordinator';
    case 'RSM':
      return 'Regional Sales Manager';
    case 'DA':
      return 'Delivery Assistant';
    case 'DIC':
      return 'Depot In-Charge';
    case 'ASST:DIC':
      return 'Assistant DIC';
    case 'DRIVER':
      return 'Driver';
    case 'STORE OFFICER':
      return 'Store Officer';
    case 'PACKER':
      return 'Packer';
    default:
      return designation;
  }
}

interface SettingsTabProps {
  appState: DepotAppState;
  activeSubPage: SettingsSubPage;
  onSelectSubPage: (sub: SettingsSubPage) => void;
  onOpenSettingsPopup: () => void;
  selectedMonth: string;
  scope: ReportScope;
  netSummary: DepotNetSummary;
  cloudUser: User | null;
  cloudError: string;
  cloudBusy: boolean;
  autoSyncEnabled: boolean;
  lastCloudSyncAtMs: number;
  preferredCloudEmail: string;
  driveAccessToken: string | null;
  driveBusy: boolean;
  driveSyncing: boolean;
  driveError: string;
  drivePrefs: DriveBackupPrefs;
  voicePrefs: VoiceCallCenterPrefs;
  onToggleAutoSync: (enabled: boolean) => void;
  onUpdateVoicePrefs: (next: VoiceCallCenterPrefs) => void;
  onUpdatePreferredCloudEmail: (email: string) => void;
  onGoogleSignIn: (overrideHintEmail?: string) => Promise<void>;
  onGoogleRefresh: () => void;
  onPushLocalToCloud: () => Promise<number>;
  onGoogleSignOut: () => Promise<void>;
  onConnectDrive: (overrideHintEmail?: string) => Promise<void>;
  onDisconnectDrive: () => void;
  onUpdateDrivePrefs: (next: Partial<DriveBackupPrefs>) => void;
  onClearDriveError: () => void;
  onApplyDriveRestore: (payload: DriveBackupPayload) => Promise<void>;
  onSyncDriveMetaToCloud: (meta: {
    driveConnected: boolean;
    driveEmail: string;
    driveFileId: string;
    lastBackupAtMs: number;
    lastBackupSummary: string;
  }) => Promise<void>;
  onImportBackupJson: (file: File) => Promise<void>;
  onExportBackupJson: () => void;
  onDownloadBundleZip?: () => Promise<void>;
  onUpdateOnlinePayment: (config: OnlinePaymentConfig) => void;
  onAddTransaction: (tx: Omit<HisabTransaction, 'id'>) => Promise<void>;
  onSaveMember: (member: Omit<Member, 'id'>, editingId?: string) => Promise<void>;
  onBulkSaveMembers: (members: Array<Omit<Member, 'id'>>) => Promise<void>;
  onToggleMemberActive: (id: string) => Promise<void>;
  onDeleteMember: (id: string) => Promise<void>;
  onSubmitDeposit: (entry: Omit<MemberTakaJoma, 'id'>) => Promise<void>;
  onUpdateDepositStatus: (id: string, nextStatus: TakaJomaStatus) => Promise<void>;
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
  hasPreResetBackup?: boolean;
  onRestorePreResetBackup?: () => Promise<string>;
  onSaveSalesRecord: (record: MonthlySalesRecord) => Promise<void>;
  onBulkSaveSales: (records: MonthlySalesRecord[], replaceMonth?: boolean) => Promise<void>;
  onDeleteSalesRecord: (id: string) => Promise<void>;
  onClearSalesMonth?: (yearMonth: string) => Promise<void>;
  onSetAdminPin: (pin: string) => void;
  onUpdateAdminAuth: (options: {
    loginId?: string;
    newPassword?: string;
    resetPassword?: boolean;
  }) => Promise<void>;
  onUpdateMemberCredentials: (
    memberId: string,
    payload: {
      code: string;
      passwordHash?: string;
      isDefaultPassword?: boolean;
    }
  ) => Promise<void>;
  cyberSecurityConfig: CyberSecurityConfig;
  onUpdateCyberSecurityConfig: (next: CyberSecurityConfig) => void;
  memberLocations?: MemberLiveLocation[];
  onDeleteMemberLocation?: (memberId: string) => Promise<void>;
  onLockSession: () => void;
  onLoadSampleData: () => void;
  onResetLocalData: () => void;
  onRequireAdminDelete?: (
    title: string,
    description: string,
    action: () => Promise<void>
  ) => Promise<boolean>;
}

export const SettingsTab: React.FC<SettingsTabProps> = ({
  appState,
  activeSubPage,
  onOpenSettingsPopup,
  selectedMonth,
  scope,
  netSummary,
  cloudUser,
  cloudError,
  cloudBusy,
  autoSyncEnabled,
  lastCloudSyncAtMs,
  preferredCloudEmail,
  driveAccessToken,
  driveBusy,
  driveSyncing,
  driveError,
  drivePrefs,
  voicePrefs,
  onToggleAutoSync,
  onUpdateVoicePrefs,
  onUpdatePreferredCloudEmail,
  onGoogleSignIn,
  onGoogleRefresh,
  onPushLocalToCloud,
  onGoogleSignOut,
  onConnectDrive,
  onDisconnectDrive,
  onUpdateDrivePrefs,
  onClearDriveError,
  onApplyDriveRestore,
  onSyncDriveMetaToCloud,
  onImportBackupJson,
  onExportBackupJson,
  onDownloadBundleZip,
  onUpdateOnlinePayment,
  onAddTransaction,
  onSaveMember,
  onBulkSaveMembers,
  onToggleMemberActive,
  onDeleteMember,
  onSubmitDeposit,
  onUpdateDepositStatus,
  onUpdateDeposit,
  onDeleteDeposit,
  hasPreResetBackup = false,
  onRestorePreResetBackup,
  onSaveSalesRecord,
  onBulkSaveSales,
  onDeleteSalesRecord,
  onClearSalesMonth,
  onSetAdminPin,
  onUpdateAdminAuth,
  onUpdateMemberCredentials,
  cyberSecurityConfig,
  onUpdateCyberSecurityConfig,
  memberLocations = [],
  onDeleteMemberLocation,
  onLockSession,
  onLoadSampleData,
  onResetLocalData,
  onRequireAdminDelete,
}) => {
  const [memberSearch, setMemberSearch] = useState('');
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newDesignation, setNewDesignation] = useState('MPO');
  const [newMarket, setNewMarket] = useState('');
  const [newArea, setNewArea] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRoleTitle, setNewRoleTitle] = useState('RX_MPO');
  const [roleEditedManually, setRoleEditedManually] = useState(false);
  const [newJoiningDate, setNewJoiningDate] = useState(todayIso());
  const [newZone, setNewZone] = useState('RANGPUR');
  const [newActiveStatus, setNewActiveStatus] = useState<'Yes' | 'No'>('Yes');
  const [newMemberPassword, setNewMemberPassword] = useState('');
  const [showNewMemberPassword, setShowNewMemberPassword] = useState(false);
  const [distDesignation, setDistDesignation] = useState('DA');
  const [distSearch, setDistSearch] = useState('');
  const [savingMember, setSavingMember] = useState(false);

  // Member Login ID (Code) & Password Modal State
  const [credMember, setCredMember] = useState<Member | null>(null);
  const [credCodeInput, setCredCodeInput] = useState('');
  const [credPasswordInput, setCredPasswordInput] = useState('');
  const [showCredPassword, setShowCredPassword] = useState(false);
  const [credSaving, setCredSaving] = useState(false);
  const [credError, setCredError] = useState('');
  const [credStatus, setCredStatus] = useState('');
  const [copiedCredLink, setCopiedCredLink] = useState(false);

  const [showAddMemberForm, setShowAddMemberForm] = useState(false);
  const memberFormRef = useRef<HTMLFormElement | null>(null);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteRowsText, setPasteRowsText] = useState('');
  const [uploadingMemberSheet, setUploadingMemberSheet] = useState(false);
  const [memberImportStatus, setMemberImportStatus] = useState('');
  const [memberImportError, setMemberImportError] = useState('');
  const [preResetRestoreBusy, setPreResetRestoreBusy] = useState(false);
  const [downloadingBundleZip, setDownloadingBundleZip] = useState(false);
  const [preResetRestoreNotice, setPreResetRestoreNotice] = useState('');

  const [salesMemberId, setSalesMemberId] = useState('');
  const [salesMonth, setSalesMonth] = useState(selectedMonth);
  const [tpSales, setTpSales] = useState('');
  const [tpPlusVat, setTpPlusVat] = useState('');
  const [salesSearch, setSalesSearch] = useState('');
  const [salesDepotFilter, setSalesDepotFilter] = useState<string>('AUTO');
  const [showSalesPasteBox, setShowSalesPasteBox] = useState(false);
  const [salesPasteText, setSalesPasteText] = useState('');
  const [uploadingSheet, setUploadingSheet] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [savingSales, setSavingSales] = useState(false);
  const [editingSalesId, setEditingSalesId] = useState<string | null>(null);
  const [editSalesDraft, setEditSalesDraft] = useState<{
    name: string;
    code: string;
    designation: string;
    zone: string;
    area: string;
    tpPlusVat: string;
    tpSales: string;
  } | null>(null);
  const [updatingSalesRow, setUpdatingSalesRow] = useState(false);

  useEffect(() => {
    if (selectedMonth) {
      setSalesMonth(selectedMonth);
    }
  }, [selectedMonth]);

  useEffect(() => {
    setEditingSalesId(null);
    setEditSalesDraft(null);
  }, [salesMonth, selectedMonth, scope]);

  const [paymentQuickAmount, setPaymentQuickAmount] = useState<Record<string, string>>({});
  const [paymentQuickNote, setPaymentQuickNote] = useState('');

  const [cloudSyncNotice, setCloudSyncNotice] = useState('');

  const salesMembers = useMemo(
    () =>
      sortTeamByHierarchy(
        appState.members.filter((m) => !isDistributionMember(m)),
        (m) => ({
          designation: m.designation || '',
          area: m.area || '',
          depot: m.depot || m.zone || '',
          name: m.name || '',
          code: m.code || '',
        })
      ),
    [appState.members]
  );

  const daSummaries = useMemo(
    () => buildAllDaSummaries(appState.members, appState.monthlySales, selectedMonth, scope, true),
    [appState.members, appState.monthlySales, selectedMonth, scope]
  );

  const filteredDaSummaries = useMemo(() => {
    const q = distSearch.trim().toLowerCase();
    if (!q) return daSummaries;
    return daSummaries.filter(({ daMember }) => {
      return (
        daMember.name.toLowerCase().includes(q) ||
        (daMember.code || '').toLowerCase().includes(q) ||
        (daMember.designation || '').toLowerCase().includes(q) ||
        (daMember.role || '').toLowerCase().includes(q) ||
        (daMember.area || '').toLowerCase().includes(q) ||
        (daMember.zone || daMember.depot || '').toLowerCase().includes(q) ||
        (daMember.phone || '').toLowerCase().includes(q)
      );
    });
  }, [daSummaries, distSearch]);

  const daPagination = useTablePagination(filteredDaSummaries, 20);


  const allScopedItems = useMemo(
    () =>
      buildScopedMemberSummaries(
        appState.members,
        appState.monthlySales,
        appState.memberTakaJoma,
        selectedMonth,
        scope
      ),
    [appState.members, appState.monthlySales, appState.memberTakaJoma, selectedMonth, scope]
  );

  const activeSalesMonth = salesMonth || selectedMonth;
  const scopedSales = useMemo(
    () =>
      scope === 'selected_month' && activeSalesMonth
        ? appState.monthlySales.filter((s) => s.yearMonth === activeSalesMonth)
        : appState.monthlySales,
    [appState.monthlySales, activeSalesMonth, scope]
  );

  const filteredSalesMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return salesMembers;
    return salesMembers.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        (m.code || '').toLowerCase().includes(q) ||
        (m.designation || '').toLowerCase().includes(q) ||
        (m.market || '').toLowerCase().includes(q) ||
        (m.area || '').toLowerCase().includes(q) ||
        (m.phone || '').toLowerCase().includes(q) ||
        (m.role || '').toLowerCase().includes(q) ||
        (m.zone || m.depot || '').toLowerCase().includes(q)
    );
  }, [salesMembers, memberSearch]);

  const enrichedAllScopedSales = useMemo(() => {
    const mapped = sortTeamByHierarchy(
      scopedSales.map((s) => {
        const matched = appState.members.find(
          (m) =>
            (m.code && s.code && m.code.trim().toLowerCase() === s.code.trim().toLowerCase()) ||
            (m.name && s.name && m.name.trim().toLowerCase() === s.name.trim().toLowerCase())
        );
        return {
          ...s,
          designation: s.designation || matched?.designation || '',
          area: s.area || matched?.area || '',
          market: s.market || matched?.market || '',
          zone: s.zone || matched?.zone || matched?.depot || '',
        };
      }),
      (s) => ({
        designation: s.designation || '',
        area: s.area || '',
        depot: s.zone || '',
        name: s.name || '',
        code: s.code || '',
      })
    );

    const byDepot = new Map<string, typeof mapped>();
    for (const row of mapped) {
      const dk = normalizeDepotGroupKey(row.zone);
      if (!dk) continue;
      if (!byDepot.has(dk)) byDepot.set(dk, []);
      byDepot.get(dk)!.push(row);
    }

    return mapped.map((row) => {
      if (
        isDepotLeaderDesignation(row.designation) &&
        (Number(row.tpPlusVat) || 0) === 0 &&
        (Number(row.tpSales) || 0) === 0
      ) {
        const dk = normalizeDepotGroupKey(row.zone);
        const depotRows = dk ? byDepot.get(dk) || [] : [];
        const depotTotals = calculateSalesSheetMpoTotals(depotRows);
        if (depotTotals.saleValue > 0 || depotTotals.salesTp > 0) {
          return {
            ...row,
            tpPlusVat: depotTotals.saleValue,
            tpSales: depotTotals.salesTp,
          };
        }
      }
      return row;
    });
  }, [scopedSales, appState.members]);

  const visibleAllScopedSales = useMemo(
    () => enrichedAllScopedSales.filter((s) => !isMpoDesignation(s.designation)),
    [enrichedAllScopedSales]
  );

  const availableSalesDepots = useMemo(() => {
    const map = new Map<string, { key: string; label: string; count: number }>();
    for (const s of visibleAllScopedSales) {
      const key = normalizeDepotGroupKey(s.zone);
      if (!key) continue;
      const cleanLabel =
        (s.zone || '')
          .trim()
          .replace(/(?:\s+(?:head\s*office|depot|zone|head|office))+$/i, '')
          .trim() || key.toUpperCase();
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, { key, label: cleanLabel, count: 1 });
      }
    }
    return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [visibleAllScopedSales]);

  const effectiveSalesDepotFilter = useMemo(() => {
    if (salesDepotFilter === 'ALL') return 'ALL';
    if (salesDepotFilter === 'AUTO') {
      return availableSalesDepots.some((d) => d.key === 'rangpur') ? 'rangpur' : 'ALL';
    }
    return availableSalesDepots.some((d) => d.key === salesDepotFilter) ? salesDepotFilter : 'ALL';
  }, [salesDepotFilter, availableSalesDepots]);

  const matchesSalesDepotAndSearch = (
    s: MonthlySalesRecord,
    depotFilter: string,
    queryText: string
  ): boolean => {
    if (depotFilter !== 'ALL' && normalizeDepotGroupKey(s.zone) !== depotFilter) {
      return false;
    }
    if (!queryText) return true;
    return (
      s.name.toLowerCase().includes(queryText) ||
      s.code.toLowerCase().includes(queryText) ||
      (s.designation || '').toLowerCase().includes(queryText) ||
      (s.area || '').toLowerCase().includes(queryText) ||
      (s.market || '').toLowerCase().includes(queryText) ||
      (s.zone || '').toLowerCase().includes(queryText)
    );
  };

  const enrichedScopedSales = useMemo(() => {
    const q = salesSearch.trim().toLowerCase();
    return visibleAllScopedSales.filter((s) =>
      matchesSalesDepotAndSearch(s, effectiveSalesDepotFilter, q)
    );
  }, [visibleAllScopedSales, effectiveSalesDepotFilter, salesSearch]);

  const membersPagination = useTablePagination(filteredSalesMembers, 20);
  const salesUploadPagination = useTablePagination(enrichedScopedSales, 20);


  const salesTotals = useMemo(() => {
    const q = salesSearch.trim().toLowerCase();
    const underlyingRows = enrichedAllScopedSales.filter((s) =>
      matchesSalesDepotAndSearch(s, effectiveSalesDepotFilter, q)
    );
    const computed = calculateSalesSheetMpoTotals(underlyingRows);
    if (computed.mpoCount === 0 && enrichedScopedSales.length > 0) {
      return {
        ...computed,
        saleValue: enrichedScopedSales.reduce((acc, r) => acc + (Number(r.tpPlusVat) || 0), 0),
        salesTp: enrichedScopedSales.reduce((acc, r) => acc + Math.max(0, Number(r.tpSales) || 0), 0),
      };
    }
    return computed;
  }, [enrichedAllScopedSales, enrichedScopedSales, effectiveSalesDepotFilter, salesSearch]);

  const menuItems = useMemo(
    () =>
      buildSettingsMenuItems(
        appState,
        cloudUser,
        Boolean(driveAccessToken),
        cyberSecurityConfig,
        memberLocations
      ),
    [appState, cloudUser, driveAccessToken, cyberSecurityConfig, memberLocations]
  );

  const effectiveDesktopPage: Exclude<SettingsSubPage, 'main'> =
    activeSubPage === 'main' ? 'member_list' : activeSubPage;

  const activeMenuItem =
    menuItems.find((item) => item.id === effectiveDesktopPage) || menuItems[0];

  const resetMemberForm = () => {
    setEditingMemberId(null);
    setShowAddMemberForm(false);
    setNewName('');
    setNewCode('');
    setNewDesignation('MPO');
    setDistDesignation('DA');
    setNewMarket('');
    setNewArea('');
    setNewPhone('');
    setNewRoleTitle('RX_MPO');
    setRoleEditedManually(false);
    setNewJoiningDate(todayIso());
    setNewZone('RANGPUR');
    setNewActiveStatus('Yes');
    setNewMemberPassword('');
    setShowNewMemberPassword(false);
  };

  const handleStartEditMember = (m: Member) => {
    setEditingMemberId(m.id);
    setShowAddMemberForm(false);
    setNewName(m.name || '');
    setNewCode(m.code || '');
    setNewDesignation(m.designation || 'MPO');
    setDistDesignation(m.designation || 'DA');
    setNewMarket(m.market || '');
    setNewArea(m.area || '');
    setNewPhone(m.phone || '');
    setNewRoleTitle(m.role || suggestRoleTitle(m.designation || 'MPO'));
    setRoleEditedManually(true);
    setNewJoiningDate(m.joiningDate || '');
    setNewZone(m.zone || m.depot || 'RANGPUR');
    setNewActiveStatus((m.active ?? m.isActive ?? true) ? 'Yes' : 'No');
    setNewMemberPassword('');
    setShowNewMemberPassword(false);
    setMemberImportError('');
    setMemberImportStatus('');
    requestAnimationFrame(() => {
      memberFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const handleOpenCredModal = (m: Member) => {
    setCredMember(m);
    setCredCodeInput(m.code || '');
    setCredPasswordInput('');
    setShowCredPassword(false);
    setCredError('');
    setCredStatus('');
    setCopiedCredLink(false);
  };

  const handleSaveCredModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!credMember || credSaving) return;
    setCredError('');
    setCredStatus('');
    const nextCode = normalizeMemberCode(credCodeInput);
    const trimmedPass = credPasswordInput.trim();
    if (trimmedPass && (trimmedPass.length < 4 || trimmedPass.length > 128)) {
      setCredError('Password must be between 4 and 128 characters.');
      return;
    }

    setCredSaving(true);
    try {
      const nextHash = trimmedPass ? await hashPasswordPbkdf2(trimmedPass, 4) : undefined;
      await onUpdateMemberCredentials(credMember.id, {
        code: nextCode,
        ...(nextHash !== undefined
          ? { passwordHash: nextHash, isDefaultPassword: false }
          : {}),
      });
      setCredMember((prev) =>
        prev
          ? {
              ...prev,
              code: nextCode,
              ...(nextHash !== undefined
                ? { passwordHash: nextHash, isDefaultPassword: false }
                : {}),
            }
          : null
      );
      setCredPasswordInput('');
      setCredStatus(
        trimmedPass
          ? `Saved Code "${nextCode}" and new password.`
          : `Updated Login ID (Code) to "${nextCode}".`
      );
    } catch (err) {
      setCredError(err instanceof Error ? err.message : 'Could not update credentials.');
    } finally {
      setCredSaving(false);
    }
  };

  const handleResetCredPasswordToDefault = async () => {
    if (!credMember || credSaving) return;
    setCredError('');
    setCredStatus('');
    setCredSaving(true);
    try {
      const nextCode = normalizeMemberCode(credCodeInput || credMember.code);
      await onUpdateMemberCredentials(credMember.id, {
        code: nextCode,
        passwordHash: '',
        isDefaultPassword: true,
      });
      setCredMember((prev) =>
        prev
          ? { ...prev, code: nextCode, passwordHash: '', isDefaultPassword: true }
          : null
      );
      setCredPasswordInput('');
      setCredStatus(`Password reset to default (same as Code: ${nextCode}).`);
    } catch (err) {
      setCredError(err instanceof Error ? err.message : 'Could not reset password.');
    } finally {
      setCredSaving(false);
    }
  };

  const handleDesignationSelect = (val: string) => {
    setNewDesignation(val);
    if (!roleEditedManually) {
      setNewRoleTitle(suggestRoleTitle(val));
    }
  };

  const handleSaveNewMember = async (e: React.FormEvent, forceDistribution = false) => {
    e.preventDefault();
    if (!newName.trim() || !newCode.trim()) return;
    const rawPass = newMemberPassword.trim();
    if (rawPass && (rawPass.length < 4 || rawPass.length > 128)) {
      setMemberImportError('Login password must be between 4 and 128 characters.');
      return;
    }

    setSavingMember(true);
    setMemberImportError('');
    try {
      const desig = forceDistribution ? distDesignation : newDesignation;
      const zoneValue = newZone.trim();
      const activeBool =
        forceDistribution && !editingMemberId ? true : newActiveStatus === 'Yes';
      const customHash = rawPass ? await hashPasswordPbkdf2(rawPass, 4) : undefined;
      await onSaveMember(
        {
          name: newName.trim(),
          code: newCode.trim(),
          designation: desig,
          market: forceDistribution ? '' : newMarket.trim(),
          area: newArea.trim(),
          phone: newPhone.trim(),
          role: forceDistribution
            ? suggestRoleTitle(desig)
            : newRoleTitle.trim() || suggestRoleTitle(desig),
          joiningDate: newJoiningDate.trim(),
          zone: zoneValue,
          depot: zoneValue || 'Rangpur Depot',
          active: activeBool,
          isActive: activeBool,
          salesAmount: 0,
          memberCategory:
            forceDistribution ||
            isDistributionMember({
              id: '',
              name: newName.trim(),
              code: newCode.trim(),
              designation: desig,
              role: forceDistribution ? suggestRoleTitle(desig) : newRoleTitle.trim(),
              phone: newPhone.trim(),
              depot: zoneValue,
              area: newArea.trim(),
            })
              ? 'distribution'
              : 'sales',
          ...(customHash !== undefined
            ? { passwordHash: customHash, isDefaultPassword: false }
            : {}),
        },
        editingMemberId || undefined
      );
      setMemberImportStatus(
        editingMemberId
          ? `Updated member "${newName.trim()}"${customHash ? ' & password' : ''}.`
          : `Added member "${newName.trim()}" (Login Code: ${newCode.trim()}).`
      );
      resetMemberForm();
    } catch (err) {
      setMemberImportStatus('');
      setMemberImportError(err instanceof Error ? err.message : 'Could not save member.');
    } finally {
      setSavingMember(false);
    }
  };

  const handleMemberFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    forceDistribution = false
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMemberImportError('');
    setMemberImportStatus(
      isMemberImageFile(file)
        ? `Scanning member list photo (${file.name})...`
        : `Reading ${file.name}...`
    );
    setUploadingMemberSheet(true);
    try {
      const parsed = await parseMemberSheetFile(file);
      const normalized = forceDistribution
        ? parsed.map((m) => ({
            ...m,
            designation: isDistributionDesignation(m.designation) ? m.designation : 'DA',
            role: m.role || suggestRoleTitle(isDistributionDesignation(m.designation) ? m.designation : 'DA'),
            memberCategory: 'distribution',
          }))
        : parsed;
      await onBulkSaveMembers(normalized);
      setMemberImportStatus(`Imported ${normalized.length} member records from ${file.name}.`);
    } catch (err) {
      setMemberImportStatus('');
      setMemberImportError(err instanceof Error ? err.message : 'Could not parse member sheet file.');
    } finally {
      setUploadingMemberSheet(false);
      e.target.value = '';
    }
  };

  const handleImportPastedMembers = async () => {
    setMemberImportError('');
    setMemberImportStatus('');
    try {
      const parsed = parseMemberSheetText(pasteRowsText);
      await onBulkSaveMembers(parsed);
      setMemberImportStatus(`Imported ${parsed.length} member records from pasted rows.`);
      setPasteRowsText('');
      setShowPasteBox(false);
    } catch (err) {
      setMemberImportError(err instanceof Error ? err.message : 'Could not parse pasted member rows.');
    }
  };

  const handleDownloadSampleMemberCsv = () => {
    const csv = buildSampleMemberSheetCsv();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'sample-member-list.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const handleExportMemberCsv = () => {
    const csv = buildMemberSheetCsv(filteredSalesMembers);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'member-list.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const handleSaveSingleSale = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = salesMembers.find((m) => m.id === salesMemberId) || salesMembers[0];
    if (!target) return;
    const tp = Number.parseFloat(tpSales) || 0;
    const tpVat = Number.parseFloat(tpPlusVat) || 0;
    const ym = salesMonth || selectedMonth;
    setSavingSales(true);
    try {
      await onSaveSalesRecord({
        id: `web_sales_${(target.code || target.id).replace(/[^a-zA-Z0-9_-]/g, '_')}_${ym}`,
        yearMonth: ym,
        code: target.code || '',
        name: target.name || '',
        designation: target.designation || '',
        area: target.area || '',
        market: target.market || '',
        zone: target.zone || target.depot || '',
        tpSales: tp,
        tpPlusVat: tpVat > 0 ? tpVat : tp,
        updatedAtMs: Date.now(),
      });
      setTpSales('');
      setTpPlusVat('');
    } finally {
      setSavingSales(false);
    }
  };

  const handleStartEditSalesRow = (s: MonthlySalesRecord) => {
    const rawRecord = scopedSales.find((r) => r.id === s.id);
    setUploadError('');
    setEditingSalesId(s.id);
    setEditSalesDraft({
      name: rawRecord?.name ?? s.name ?? '',
      code: rawRecord?.code ?? s.code ?? '',
      designation: s.designation || rawRecord?.designation || '',
      zone: s.zone || rawRecord?.zone || '',
      area: s.area || rawRecord?.area || '',
      tpPlusVat: String(rawRecord ? rawRecord.tpPlusVat || 0 : s.tpPlusVat || 0),
      tpSales: String(rawRecord ? rawRecord.tpSales || 0 : s.tpSales || 0),
    });
  };

  const handleCancelEditSalesRow = () => {
    setEditingSalesId(null);
    setEditSalesDraft(null);
  };

  const handleSaveEditedSalesRow = async (s: MonthlySalesRecord) => {
    if (!editSalesDraft || updatingSalesRow) return;
    const rawRecord = scopedSales.find((r) => r.id === s.id);
    const nextTpPlusVat = Math.max(0, Number.parseFloat(editSalesDraft.tpPlusVat) || 0);
    const nextTpSales = Math.max(0, Number.parseFloat(editSalesDraft.tpSales) || 0);
    const updatedRecord: MonthlySalesRecord = {
      id: s.id,
      yearMonth: s.yearMonth,
      name: editSalesDraft.name.trim() || s.name,
      code: editSalesDraft.code.trim(),
      designation: editSalesDraft.designation.trim(),
      zone: editSalesDraft.zone.trim(),
      area: editSalesDraft.area.trim(),
      market: rawRecord?.market || s.market || '',
      tpPlusVat: nextTpPlusVat,
      tpSales: nextTpSales,
      createdAtMs: rawRecord?.createdAtMs ?? s.createdAtMs ?? Date.now(),
      updatedAtMs: Date.now(),
    };

    setUpdatingSalesRow(true);
    setUploadError('');
    try {
      await onSaveSalesRecord(updatedRecord);
      setEditingSalesId(null);
      setEditSalesDraft(null);
      setUploadStatus(
        `Updated sales row for ${updatedRecord.name || updatedRecord.code || 'employee'}.`
      );
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Failed to update monthly sales row.'
      );
    } finally {
      setUpdatingSalesRow(false);
    }
  };

  const handleSheetUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const targetMonth = salesMonth || selectedMonth;
    setUploadError('');
    setUploadStatus(
      isImageSheetFile(file)
        ? `Scanning sales sheet photo (${file.name})...`
        : `Reading ${file.name}...`
    );
    setUploadingSheet(true);
    try {
      const parsed = await parseSalesSheetFile(file, targetMonth);
      await onBulkSaveSales(parsed, false);
      setUploadStatus(
        `Uploaded ${parsed.length} sales records for ${formatDisplayMonth(targetMonth)} (existing non-matching rows preserved).`
      );
    } catch (err) {
      setUploadStatus('');
      setUploadError(err instanceof Error ? err.message : 'Could not parse sales sheet file.');
    } finally {
      setUploadingSheet(false);
      e.target.value = '';
    }
  };

  const handleImportPastedSales = async () => {
    const targetMonth = salesMonth || selectedMonth;
    setUploadError('');
    setUploadStatus('');
    setUploadingSheet(true);
    try {
      const parsed = parseSalesSheetText(salesPasteText, targetMonth);
      await onBulkSaveSales(parsed, false);
      setUploadStatus(
        `Uploaded ${parsed.length} sales records for ${formatDisplayMonth(targetMonth)} (existing non-matching rows preserved).`
      );
      setSalesPasteText('');
      setShowSalesPasteBox(false);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not parse pasted sales rows.');
    } finally {
      setUploadingSheet(false);
    }
  };

  const handleDownloadSampleCsv = () => {
    const csv = buildSampleSalesCsv(appState.members);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sample-sales-${salesMonth || selectedMonth}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const handleExportSalesCsv = () => {
    const csv = buildSalesCsv(enrichedScopedSales, appState.members);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `monthly-sales-${salesMonth || selectedMonth}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const handleAccountChange = (
    channel: PaymentChannel,
    patch: Partial<{ accountNumber: string; accountType: string; isEnabled: boolean }>
  ) => {
    const nextAccounts = appState.onlinePaymentConfig.accounts.map((acc) =>
      acc.channel === channel ? { ...acc, ...patch } : acc
    );
    onUpdateOnlinePayment({
      ...appState.onlinePaymentConfig,
      accounts: nextAccounts,
    });
  };

  const handleRecordChannelPayment = async (channel: PaymentChannel, accNum: string) => {
    const rawAmt = Number.parseFloat(paymentQuickAmount[channel] || '');
    if (!Number.isFinite(rawAmt) || rawAmt <= 0) return;
    const methodLabel =
      channel === 'NAGAD' ? 'Nagad' : channel === 'BKASH' ? 'Bkash' : 'Transfer';
    await onAddTransaction({
      type: 'income',
      amount: rawAmt,
      account: channel === 'BANK' ? 'bank' : 'mobile_bank',
      date: todayIso(),
      category: `Online Payment (${methodLabel})`,
      note: `${methodLabel}${accNum ? ` ${accNum}` : ''}${paymentQuickNote ? ` · ${paymentQuickNote}` : ''}`,
    });
    setPaymentQuickAmount((prev) => ({ ...prev, [channel]: '' }));
  };

  const renderActiveSubPage = (page: Exclude<SettingsSubPage, 'main'>) => {
    switch (page) {
      case 'member_list':
        return (
          <div className="flex-1 flex flex-col divide-y divide-slate-200">
            <section className="p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-3 min-w-0 flex-1">
                  <h3 className="text-base font-semibold text-black whitespace-nowrap">
                    {editingMemberId ? `Edit Member: ${newName || newCode}` : 'Member List Upload & Entry'}
                  </h3>
                  <div className="relative flex-1 min-w-[200px] max-w-sm">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-black" />
                    <input
                      type="search"
                      value={memberSearch}
                      onChange={(e) => setMemberSearch(e.target.value)}
                      placeholder="Search name, code, market, area, zone..."
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-black min-h-[36px] focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <label
                    title="Upload Excel / CSV"
                    aria-label="Upload Excel / CSV"
                    className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-300 bg-slate-50 text-black hover:bg-slate-100 cursor-pointer ${
                      uploadingMemberSheet ? 'opacity-60 pointer-events-none' : ''
                    }`}
                  >
                    {uploadingMemberSheet ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <FileSpreadsheet className="h-4 w-4" />
                    )}
                    <input
                      type="file"
                      accept=".csv,.tsv,.txt,.xlsx,.xls,image/*,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                      onChange={(e) => void handleMemberFileUpload(e, false)}
                      disabled={uploadingMemberSheet}
                      className="hidden"
                    />
                  </label>

                  <label
                    title="Scan Sheet Photo"
                    aria-label="Scan Sheet Photo"
                    className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border border-sky-300 bg-slate-50 text-black hover:bg-slate-100 cursor-pointer ${
                      uploadingMemberSheet ? 'opacity-60 pointer-events-none' : ''
                    }`}
                  >
                    {uploadingMemberSheet ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Camera className="h-4 w-4" />
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => void handleMemberFileUpload(e, false)}
                      disabled={uploadingMemberSheet}
                      className="hidden"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => setShowPasteBox((v) => !v)}
                    title="Paste Excel Rows"
                    aria-label="Paste Excel Rows"
                    className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border bg-slate-50 hover:bg-slate-100 cursor-pointer ${
                      showPasteBox
                        ? 'border-sky-500 text-black'
                        : 'border-slate-200 text-black'
                    }`}
                  >
                    <Clipboard className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={handleExportMemberCsv}
                    title="Export CSV"
                    aria-label="Export CSV"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-black hover:bg-slate-100 cursor-pointer"
                  >
                    <Download className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (editingMemberId) {
                        resetMemberForm();
                      } else {
                        setShowAddMemberForm((v) => !v);
                      }
                    }}
                    title={editingMemberId || showAddMemberForm ? 'Close Member Form' : 'Add Member'}
                    aria-label={editingMemberId || showAddMemberForm ? 'Close Member Form' : 'Add Member'}
                    className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border bg-slate-50 hover:bg-slate-100 cursor-pointer ${
                      editingMemberId || showAddMemberForm
                        ? 'border-sky-500 text-black'
                        : 'border-slate-200 text-black'
                    }`}
                  >
                    {editingMemberId || showAddMemberForm ? (
                      <X className="h-4 w-4" />
                    ) : (
                      <Plus className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {showPasteBox && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-black">
                      Copy rows from Excel (SN · Code · Name · Designation · Area · Market · Role · Mobile · Joining Date · Zone · Active) and paste below:
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowPasteBox(false)}
                      aria-label="Close paste box"
                      className="text-black hover:text-black cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <textarea
                    rows={5}
                    value={pasteRowsText}
                    onChange={(e) => setPasteRowsText(e.target.value)}
                    placeholder={`SN\tCode\tName\tDesignation\tArea\tMarket\tRole\tMobile\tJoining Date\tZone\tActive\n1\t2500\tAbdul Aziz\tAM\tLalmonir hat\t\tArea Manager\t01786976220\t10/1/2026\tRANGPUR\tYes\n2\t2505\tAbdus Salam\tMPO\tKishoregonj\tMedilab\tRX_MPO\t01920183557\t11/1/2026\tKishoregonj\tYes`}
                    className="w-full rounded-lg border border-slate-200 bg-white p-2.5 font-mono-num text-xs text-black focus:border-sky-500 focus:outline-none"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadSampleMemberCsv}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-black hover:bg-slate-100 min-h-[36px] cursor-pointer"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5 text-black" />
                      <span>Sample CSV</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleImportPastedMembers()}
                      disabled={!pasteRowsText.trim()}
                      className="rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 min-h-[36px] cursor-pointer"
                    >
                      Import Pasted Rows
                    </button>
                  </div>
                </div>
              )}

              {memberImportStatus && (
                <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-medium text-black">
                  {memberImportStatus}
                </div>
              )}
              {memberImportError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-black">
                  {memberImportError}
                </div>
              )}

              {(editingMemberId || showAddMemberForm) && (
              <form
                ref={memberFormRef}
                onSubmit={(e) => void handleSaveNewMember(e, false)}
                className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3"
              >
                <div>
                  <label className="block text-[11px] font-medium text-black mb-1">
                    Name <span className="text-black">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Abdul Aziz"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-black min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-black mb-1">
                    Code <span className="text-black">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    placeholder="2500"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-sm text-black min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-black mb-1">
                    Designation
                  </label>
                  <select
                    value={newDesignation}
                    onChange={(e) => handleDesignationSelect(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-black min-h-[40px]"
                  >
                    <option value="MPO">MPO</option>
                    <option value="Sr. MPO">Sr. MPO</option>
                    <option value="AM">AM</option>
                    <option value="Sr. AM">Sr. AM</option>
                    <option value="ASM">ASM</option>
                    <option value="RSC">RSC</option>
                    <option value="RSM">RSM</option>
                    {![
                      'MPO',
                      'Sr. MPO',
                      'AM',
                      'Sr. AM',
                      'ASM',
                      'RSC',
                      'RSM',
                    ].includes(newDesignation) && (
                      <option value={newDesignation}>{newDesignation}</option>
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-black mb-1">
                    Market
                  </label>
                  <input
                    type="text"
                    value={newMarket}
                    onChange={(e) => setNewMarket(e.target.value)}
                    placeholder="Medilab"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-black min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-black mb-1">
                    Area
                  </label>
                  <input
                    type="text"
                    value={newArea}
                    onChange={(e) => setNewArea(e.target.value)}
                    placeholder="Lalmonirhat"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-black min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-black mb-1">
                    Mobile
                  </label>
                  <input
                    type="tel"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="01786976220"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-sm text-black min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-black mb-1">
                    Role
                  </label>
                  <input
                    type="text"
                    value={newRoleTitle}
                    onChange={(e) => {
                      setRoleEditedManually(true);
                      setNewRoleTitle(e.target.value);
                    }}
                    placeholder="RX_MPO / Area Manager"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-black min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-black mb-1">
                    Joining Date
                  </label>
                  <input
                    type="date"
                    value={newJoiningDate}
                    onChange={(e) => setNewJoiningDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-sm text-black min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-black mb-1">
                    Zone
                  </label>
                  <input
                    type="text"
                    value={newZone}
                    onChange={(e) => setNewZone(e.target.value)}
                    placeholder="RANGPUR"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-black min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-black mb-1">
                    Login Password (Optional)
                  </label>
                  <div className="relative">
                    <input
                      type={showNewMemberPassword ? 'text' : 'password'}
                      value={newMemberPassword}
                      onChange={(e) => setNewMemberPassword(e.target.value)}
                      placeholder={editingMemberId ? 'Blank = keep current' : 'Default = Code'}
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-3 pr-9 py-2 text-sm text-black min-h-[40px]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewMemberPassword((v) => !v)}
                      aria-label={showNewMemberPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-black hover:text-black cursor-pointer"
                    >
                      {showNewMemberPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-black mb-1">
                    Active
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={newActiveStatus}
                      onChange={(e) => setNewActiveStatus(e.target.value === 'No' ? 'No' : 'Yes')}
                      className="w-24 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm text-black min-h-[40px]"
                    >
                      <option value="Yes">Yes</option>
                      <option value="No">No</option>
                    </select>
                    <button
                      type="submit"
                      disabled={savingMember}
                      className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-700 min-h-[40px] cursor-pointer"
                    >
                      <Plus className="h-4 w-4" />
                      <span>{editingMemberId ? 'Update' : 'Add'}</span>
                    </button>
                    {(editingMemberId || showAddMemberForm) && (
                      <button
                        type="button"
                        onClick={resetMemberForm}
                        aria-label="Cancel"
                        className="rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-black hover:text-black min-h-[40px] cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              </form>
              )}
            </section>

            <section className="flex-1 flex flex-col p-4 sm:p-5">
              {filteredSalesMembers.length === 0 ? (
                <p className="py-6 text-center text-sm text-black">No members found.</p>
              ) : (
                <>
                <div className="flex-1 min-h-[calc(100dvh-235px)] overflow-auto rounded-lg border border-slate-200 bg-slate-50">
                  <table className="w-full border-separate border-spacing-0 text-left text-xs">
                    <thead>
                      <tr className="bg-sky-50 text-black font-bold">
                        <th className="sticky top-0 left-0 z-30 w-[40px] min-w-[40px] max-w-[40px] sm:w-[48px] sm:min-w-[48px] sm:max-w-[48px] bg-sky-50 border-b border-r border-slate-200 px-1.5 sm:px-2.5 py-2.5 text-center whitespace-nowrap">
                          SN
                        </th>
                        <th className="sticky top-0 left-[40px] sm:left-[48px] z-30 w-[62px] min-w-[62px] max-w-[62px] sm:w-[82px] sm:min-w-[82px] sm:max-w-[82px] bg-sky-50 border-b border-r border-slate-200 px-2 sm:px-3 py-2.5 whitespace-nowrap">
                          Code
                        </th>
                        <th className="sticky top-0 left-[102px] sm:left-[130px] z-30 w-[108px] min-w-[108px] max-w-[108px] sm:w-[190px] sm:min-w-[190px] sm:max-w-[190px] bg-sky-50 border-b border-r border-slate-200 px-2 sm:px-3 py-2.5 whitespace-nowrap shadow-[4px_0_8px_rgba(4,9,18,0.65)]">
                          Name
                        </th>
                        <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">Designation</th>
                        <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">Area</th>
                        <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">Market</th>
                        <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">Role</th>
                        <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">Mobile</th>
                        <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">Joining Date</th>
                        <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">Zone</th>
                        <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 text-center whitespace-nowrap">Login</th>
                        <th className="sticky top-0 right-[88px] sm:right-[98px] z-30 w-[52px] min-w-[52px] max-w-[52px] sm:w-[64px] sm:min-w-[64px] sm:max-w-[64px] bg-sky-50 border-b border-l border-r border-slate-200 px-1.5 sm:px-3 py-2.5 text-center whitespace-nowrap shadow-[-4px_0_8px_rgba(4,9,18,0.65)]">
                          Active
                        </th>
                        <th className="sticky top-0 right-0 z-30 w-[88px] min-w-[88px] max-w-[88px] sm:w-[98px] sm:min-w-[98px] sm:max-w-[98px] bg-sky-50 border-b border-slate-200 px-1.5 sm:px-2.5 py-2.5 text-center whitespace-nowrap">
                          Action
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {membersPagination.paginatedItems.map((m, idx) => {
                        const isActive = m.active ?? m.isActive ?? true;
                        const hasCustomPass =
                          Boolean(m.passwordHash) && m.isDefaultPassword === false;
                        const roleStyle = getRoleRowStyle(m.designation);
                        const isLeaderTier =
                          roleStyle.tier === 'AM' ||
                          roleStyle.tier === 'ASM' ||
                          roleStyle.tier === 'RSC' ||
                          roleStyle.tier === 'RSM';
                        const stickyCellBgClass =
                          roleStyle.tier === 'AM'
                            ? 'bg-amber-50 group-hover:bg-[#5E3C0B]'
                            : roleStyle.tier === 'ASM'
                              ? 'bg-violet-50 group-hover:bg-[#412377]'
                              : roleStyle.tier === 'RSC'
                                ? 'bg-cyan-50 group-hover:bg-cyan-100'
                                : roleStyle.tier === 'RSM'
                                  ? 'bg-rose-50 group-hover:bg-rose-100'
                                  : idx % 2 === 0
                                    ? 'bg-slate-50 group-hover:bg-sky-50'
                                    : 'bg-white group-hover:bg-sky-50';
                        return (
                          <tr key={m.id} className={`group ${roleStyle.trClass} transition-colors`}>
                            <td
                              className={`sticky left-0 z-10 w-[40px] min-w-[40px] max-w-[40px] sm:w-[48px] sm:min-w-[48px] sm:max-w-[48px] border-b border-r border-slate-200 px-1.5 sm:px-2.5 py-2 text-center font-mono-num text-black whitespace-nowrap transition-colors ${stickyCellBgClass} ${roleStyle.firstCellBorderClass}`}
                            >
                              {membersPagination.startIndex + idx + 1}
                            </td>
                            <td
                              title={m.code || '-'}
                              className={`sticky left-[40px] sm:left-[48px] z-10 w-[62px] min-w-[62px] max-w-[62px] sm:w-[82px] sm:min-w-[82px] sm:max-w-[82px] truncate border-b border-r border-slate-200 px-2 sm:px-3 py-2 font-mono-num font-semibold text-black whitespace-nowrap transition-colors ${stickyCellBgClass}`}
                            >
                              {m.code || '-'}
                            </td>
                            <td
                              title={m.name}
                              className={`sticky left-[102px] sm:left-[130px] z-10 w-[108px] min-w-[108px] max-w-[108px] sm:w-[190px] sm:min-w-[190px] sm:max-w-[190px] truncate border-b border-r border-slate-200 px-2 sm:px-3 py-2 font-medium text-black whitespace-nowrap shadow-[4px_0_8px_rgba(4,9,18,0.6)] transition-colors ${stickyCellBgClass}`}
                            >
                              {m.name}
                            </td>
                            <td className="border-b border-r border-slate-200 px-3 py-2 whitespace-nowrap">
                              {isLeaderTier ? (
                                <span
                                  className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold ${roleStyle.badgeClass}`}
                                >
                                  {m.designation || 'MPO'}
                                </span>
                              ) : (
                                <span className="text-black">{m.designation || 'MPO'}</span>
                              )}
                            </td>
                            <td className="border-b border-r border-slate-200 px-3 py-2 text-black whitespace-nowrap">
                              {m.area || ''}
                            </td>
                            <td className="border-b border-r border-slate-200 px-3 py-2 text-black whitespace-nowrap">
                              {m.market || ''}
                            </td>
                            <td className="border-b border-r border-slate-200 px-3 py-2 text-black whitespace-nowrap">
                              {m.role || suggestRoleTitle(m.designation || 'MPO')}
                            </td>
                            <td className="border-b border-r border-slate-200 px-3 py-2 font-mono-num text-black whitespace-nowrap">
                              {m.phone || '-'}
                            </td>
                            <td className="border-b border-r border-slate-200 px-3 py-2 font-mono-num text-black whitespace-nowrap">
                              {m.joiningDate || '-'}
                            </td>
                            <td className="border-b border-r border-slate-200 px-3 py-2 text-black whitespace-nowrap">
                              {m.zone || m.depot || '-'}
                            </td>
                            <td className="border-b border-r border-slate-200 px-2.5 py-1.5 text-center whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => handleOpenCredModal(m)}
                                title="Set or change Member Login Code & Password"
                                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                                  hasCustomPass
                                    ? 'border-sky-300 bg-sky-50 text-black'
                                    : 'border-slate-200 bg-white text-black hover:text-black'
                                }`}
                              >
                                <KeyRound className="h-3 w-3" />
                                <span>{hasCustomPass ? 'Custom Pass' : 'Default (Code)'}</span>
                              </button>
                            </td>
                            <td
                              className={`sticky right-[88px] sm:right-[98px] z-10 w-[52px] min-w-[52px] max-w-[52px] sm:w-[64px] sm:min-w-[64px] sm:max-w-[64px] border-b border-l border-r border-slate-200 px-1.5 sm:px-2.5 py-1.5 text-center whitespace-nowrap shadow-[-4px_0_8px_rgba(4,9,18,0.6)] transition-colors ${stickyCellBgClass}`}
                            >
                              <button
                                type="button"
                                role="switch"
                                aria-checked={isActive}
                                aria-label={isActive ? `Deactivate ${m.name}` : `Activate ${m.name}`}
                                title={isActive ? 'Active (click to deactivate)' : 'Inactive (click to activate)'}
                                onClick={() => onToggleMemberActive(m.id)}
                                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                                  isActive
                                    ? 'border-emerald-600 bg-emerald-500'
                                    : 'border-slate-300 bg-slate-300'
                                }`}
                              >
                                <span
                                  aria-hidden="true"
                                  className={`pointer-events-none inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${
                                    isActive ? 'translate-x-[18px]' : 'translate-x-[2px]'
                                  }`}
                                />
                              </button>
                            </td>
                            <td
                              className={`sticky right-0 z-10 w-[88px] min-w-[88px] max-w-[88px] sm:w-[98px] sm:min-w-[98px] sm:max-w-[98px] border-b border-slate-200 px-1.5 sm:px-2.5 py-1.5 text-center whitespace-nowrap transition-colors ${stickyCellBgClass}`}
                            >
                              <div className="inline-flex items-center gap-1 sm:gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleOpenCredModal(m)}
                                  title="Change Login Code / Password"
                                  aria-label="Change Login Code or Password"
                                  className="inline-flex items-center justify-center rounded border border-slate-200 bg-white p-1 text-black hover:bg-slate-100 cursor-pointer"
                                >
                                  <KeyRound className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleStartEditMember(m)}
                                  aria-label="Edit member"
                                  className="inline-flex items-center justify-center rounded border border-slate-200 bg-white p-1 text-black hover:bg-slate-100 cursor-pointer"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteMember(m.id)}
                                  aria-label="Delete member"
                                  className="inline-flex items-center justify-center rounded border border-slate-200 bg-white p-1 text-black hover:border-rose-200 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <TablePaginationBar
                  totalItems={membersPagination.totalItems}
                  page={membersPagination.page}
                  pageSize={membersPagination.pageSize}
                  onPageChange={membersPagination.setPage}
                  onPageSizeChange={membersPagination.setPageSize}
                />
                </>
              )}
            </section>
          </div>
        );

      case 'distribution_members':
        return (
          <div className="divide-y divide-slate-200">
            <section className="p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-black">
                  Add Distribution Member (DA)
                </h3>
                <label
                  title="Upload Excel / CSV (DA)"
                  aria-label="Upload Excel / CSV (DA)"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-300 bg-slate-50 text-black hover:bg-slate-100 shrink-0 cursor-pointer"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <input
                    type="file"
                    accept=".xlsx,.csv,.tsv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    onChange={(e) => void handleMemberFileUpload(e, true)}
                    className="hidden"
                  />
                </label>
              </div>
              {memberImportStatus && (
                <p className="mt-3 text-xs font-medium text-black">{memberImportStatus}</p>
              )}
              {memberImportError && (
                <p className="mt-3 text-xs font-medium text-black">{memberImportError}</p>
              )}
              <form
                ref={memberFormRef}
                onSubmit={(e) => void handleSaveNewMember(e, true)}
                className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
              >
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Full Name"
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-black min-h-[42px]"
                />
                <input
                  type="text"
                  required
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  placeholder="Code (e.g. DA-01)"
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-black min-h-[42px]"
                />
                <select
                  value={distDesignation}
                  onChange={(e) => setDistDesignation(e.target.value)}
                  aria-label="Distribution Designation"
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-black min-h-[42px]"
                >
                  <option value="DA">DA</option>
                  <option value="DIC">DIC</option>
                  <option value="Asst:DIC">Asst:DIC</option>
                  <option value="Driver">Driver</option>
                  <option value="Store Officer">Store Officer</option>
                  <option value="Packer">Packer</option>
                  {![
                    'DA',
                    'DIC',
                    'Asst:DIC',
                    'Driver',
                    'Store Officer',
                    'Packer',
                  ].includes(distDesignation) && (
                    <option value={distDesignation}>{distDesignation}</option>
                  )}
                </select>
                <input
                  type="text"
                  value={newArea}
                  onChange={(e) => setNewArea(e.target.value)}
                  placeholder="Matched Code (e.g. 2501, 2502)"
                  aria-label="Matched Member Code"
                  title="Enter one or more Member Codes separated by commas"
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-black min-h-[42px]"
                />
                <input
                  type="text"
                  value={newZone}
                  onChange={(e) => setNewZone(e.target.value)}
                  placeholder="Zone / Depot"
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-black min-h-[42px]"
                />
                <input
                  type="tel"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="Mobile"
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-black min-h-[42px]"
                />
                <input
                  type="password"
                  value={newMemberPassword}
                  onChange={(e) => setNewMemberPassword(e.target.value)}
                  placeholder={editingMemberId ? 'New Password (optional)' : 'Login Password (optional)'}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-black min-h-[42px]"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={savingMember}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 min-h-[42px] cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    <span>{editingMemberId ? 'Update Member' : 'Add Distribution Member'}</span>
                  </button>
                  {editingMemberId && (
                    <button
                      type="button"
                      onClick={resetMemberForm}
                      aria-label="Cancel edit"
                      className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-black hover:text-black min-h-[42px] cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </form>
            </section>

            <section className="p-4 sm:p-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-3">
                <h3 className="text-base font-semibold text-black">
                  Distribution Team &amp; 2% Commission ({filteredDaSummaries.length})
                </h3>
                <div className="relative flex-1 sm:max-w-xs w-full">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-black" />
                  <input
                    type="search"
                    value={distSearch}
                    onChange={(e) => setDistSearch(e.target.value)}
                    placeholder="Search name, code, role, matched code..."
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-black min-h-[36px]"
                  />
                </div>
              </div>
              {filteredDaSummaries.length === 0 ? (
                <p className="py-6 text-center text-sm text-black">
                  {daSummaries.length === 0
                    ? 'No distribution members added yet.'
                    : 'No matching distribution members found.'}
                </p>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-slate-50 divide-y divide-slate-200 overflow-hidden">
                  {daPagination.paginatedItems.map((da, idx) => {
                    const isActive = da.daMember.active ?? da.daMember.isActive ?? true;
                    const isDa =
                      isDaDesignation(da.daMember.designation) ||
                      isDaDesignation(da.daMember.role);
                    return (
                      <div
                        key={da.daMember.id}
                        className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 px-3.5 py-3 hover:bg-slate-100/80 transition-colors"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-sm font-semibold text-black">
                            <span className="font-mono-num text-xs text-black mr-1.5">
                              #{daPagination.startIndex + idx + 1}
                            </span>
                            {da.daMember.name}{' '}
                            <span className="font-mono-num text-xs text-black">
                              ({da.daMember.code || '-'} · {da.daMember.designation || 'DA'})
                            </span>
                          </p>
                          <p className="text-xs text-black break-words">
                            Depot: {da.daMember.zone || da.daMember.depot || 'Rangpur Depot'}
                            {da.daMember.phone ? ` · ${da.daMember.phone}` : ''}
                            {da.area ? ` · Matched Code: ${da.area}` : ''}
                            {isDa ? (
                              <>
                                {' '}
                                · Members: {da.mpoRows.length} · Sales TP+VAT:{' '}
                                <span className="font-mono-num text-black">
                                  {formatTaka(da.totalMpoTpPlusVatSales)}
                                </span>{' '}
                                · 2% Comm:{' '}
                                <span className="font-mono-num font-semibold text-black">
                                  {formatTaka(da.totalTwoPercentCommission)}
                                </span>
                              </>
                            ) : (
                              <> · {da.daMember.role || da.daMember.designation || 'Distribution Staff'}</>
                            )}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onToggleMemberActive(da.daMember.id)}
                            className={`rounded border px-2 py-1 text-[11px] font-semibold min-h-[32px] cursor-pointer ${
                              isActive
                                ? 'border-emerald-300 bg-emerald-50 text-black'
                                : 'border-rose-200 bg-rose-50 text-black'
                            }`}
                          >
                            {isActive ? 'Active' : 'Inactive'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStartEditMember(da.daMember)}
                            aria-label="Edit distribution member"
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-black hover:bg-slate-100 min-h-[32px] cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenCredModal(da.daMember)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-black hover:border-emerald-300 min-h-[32px] cursor-pointer"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            <span>Code / Pass</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteMember(da.daMember.id)}
                            aria-label="Delete DA member"
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-black min-h-[32px] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  <TablePaginationBar
                    totalItems={daPagination.totalItems}
                    page={daPagination.page}
                    pageSize={daPagination.pageSize}
                    onPageChange={daPagination.setPage}
                    onPageSizeChange={daPagination.setPageSize}
                  />
                </div>
              )}
            </section>
          </div>
        );

      case 'member_taka_joma':
        return (
          <DepositsTab
            members={appState.members}
            monthlySales={appState.monthlySales}
            submissions={appState.memberTakaJoma}
            onlinePaymentConfig={appState.onlinePaymentConfig}
            onSubmitDeposit={onSubmitDeposit}
            onUpdateStatus={onUpdateDepositStatus}
            onUpdateDeposit={onUpdateDeposit}
            onDeleteDeposit={onDeleteDeposit}
          />
        );

      case 'sales_upload':
        return (
          <div className="flex-1 flex flex-col divide-y divide-slate-200">
            <section className="p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-black">
                    Monthly Sales Upload
                  </h3>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="month"
                    value={salesMonth}
                    onChange={(e) => setSalesMonth(e.target.value)}
                    aria-label="Target Sales Month"
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-num text-xs text-black min-h-[36px]"
                  />

                  <div className="flex items-center gap-1.5 shrink-0">
                    <label
                      title="Upload Excel / CSV"
                      aria-label="Upload Excel / CSV"
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-300 bg-slate-50 text-black hover:bg-slate-100 cursor-pointer ${
                        uploadingSheet ? 'opacity-60 pointer-events-none' : ''
                      }`}
                    >
                      {uploadingSheet ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <FileSpreadsheet className="h-4 w-4" />
                      )}
                      <input
                        type="file"
                        accept=".csv,.tsv,.txt,.xlsx,.xls,image/*,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                        onChange={(e) => void handleSheetUpload(e)}
                        disabled={uploadingSheet}
                        className="hidden"
                      />
                    </label>

                    <label
                      title="Scan Sheet Photo"
                      aria-label="Scan Sheet Photo"
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border border-sky-300 bg-slate-50 text-black hover:bg-slate-100 cursor-pointer ${
                        uploadingSheet ? 'opacity-60 pointer-events-none' : ''
                      }`}
                    >
                      {uploadingSheet ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Camera className="h-4 w-4" />
                      )}
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => void handleSheetUpload(e)}
                        disabled={uploadingSheet}
                        className="hidden"
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() => setShowSalesPasteBox((v) => !v)}
                      title="Paste Excel Rows"
                      aria-label="Paste Excel Rows"
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border bg-slate-50 hover:bg-slate-100 cursor-pointer ${
                        showSalesPasteBox
                          ? 'border-sky-500 text-black'
                          : 'border-slate-200 text-black'
                      }`}
                    >
                      <Clipboard className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={handleExportSalesCsv}
                      title="Export CSV"
                      aria-label="Export CSV"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-black hover:bg-slate-100 cursor-pointer"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>

              {showSalesPasteBox && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-black">
                      Copy rows from Excel (SN · Employee Name · Code · Designation · Zone · Area · Sale Value · Sales TP) and paste below:
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowSalesPasteBox(false)}
                      aria-label="Close paste box"
                      className="text-black hover:text-black cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <textarea
                    rows={5}
                    value={salesPasteText}
                    onChange={(e) => setSalesPasteText(e.target.value)}
                    placeholder={`SN\tEmployee Name\tCode\tDesignation\tZone\tArea\tSale Value\tSales TP\n1\tMd.Nowshad Ali, Nikhil Chandra Dey\t743, 721\tZonal Manager, Assistant Sales Manager\tGaibandha\t\t611847\t542077.07\n2\tMd. Asrafuzzaman\t1512\tArea manager\tGaibandha\tGaibandha -3\t247690\t219912.14`}
                    className="w-full rounded-lg border border-slate-200 bg-white p-2.5 font-mono-num text-xs text-black focus:border-sky-500 focus:outline-none"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadSampleCsv}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-black hover:bg-slate-100 min-h-[36px] cursor-pointer"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5 text-black" />
                      <span>Sample CSV</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleImportPastedSales()}
                      disabled={!salesPasteText.trim() || uploadingSheet}
                      className="rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 min-h-[36px] cursor-pointer"
                    >
                      {uploadingSheet ? 'Uploading...' : 'Import Pasted Rows'}
                    </button>
                  </div>
                </div>
              )}

              {uploadStatus && (
                <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-medium text-black">
                  {uploadStatus}
                </div>
              )}
              {uploadError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-black">
                  {uploadError}
                </div>
              )}

              {/* Quick Manual Single-Row Entry */}
              <form onSubmit={handleSaveSingleSale} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
                <select
                  value={salesMemberId || salesMembers[0]?.id || ''}
                  onChange={(e) => setSalesMemberId(e.target.value)}
                  disabled={salesMembers.length === 0}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-black min-h-[40px]"
                >
                  {salesMembers.length === 0 ? (
                    <option value="">Add members first</option>
                  ) : (
                    salesMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.code || m.designation || 'MPO'})
                      </option>
                    ))
                  )}
                </select>
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={tpPlusVat}
                  onChange={(e) => setTpPlusVat(e.target.value)}
                  placeholder="Sale Value (৳)"
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-sm text-black min-h-[40px]"
                />
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={tpSales}
                  onChange={(e) => setTpSales(e.target.value)}
                  placeholder="Sales TP (৳)"
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-sm text-black min-h-[40px]"
                />
                <button
                  type="submit"
                  disabled={savingSales || salesMembers.length === 0}
                  className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 min-h-[40px] cursor-pointer"
                >
                  {savingSales ? 'Saving...' : '+ Add Single Sale'}
                </button>
              </form>
            </section>

            {/* Spreadsheet-Style Sales Sheet View matching Screenshot Columns */}
            <section className="p-4 sm:p-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold text-black">
                    Monthly Sales Sheet ({enrichedScopedSales.length})
                  </h3>
                  <span className="font-mono-num text-xs font-medium text-black">
                    {scope === 'selected_month'
                      ? formatDisplayMonth(activeSalesMonth)
                      : 'All Months'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  {availableSalesDepots.length > 0 && (
                    <select
                      aria-label="Filter sales sheet by Depot"
                      value={effectiveSalesDepotFilter}
                      onChange={(e) => setSalesDepotFilter(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-black focus:border-sky-500 focus:outline-none min-h-[36px] cursor-pointer"
                    >
                      {availableSalesDepots.map((d) => (
                        <option key={d.key} value={d.key}>
                          {d.label} Depot ({d.count})
                        </option>
                      ))}
                      <option value="ALL">
                        All Depots ({visibleAllScopedSales.length})
                      </option>
                    </select>
                  )}
                  <div className="relative flex-1 sm:w-56">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-black" />
                    <input
                      type="search"
                      value={salesSearch}
                      onChange={(e) => setSalesSearch(e.target.value)}
                      placeholder="Search name, code, zone, area..."
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-black min-h-[36px]"
                    />
                  </div>
                  {enrichedScopedSales.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        downloadSalesSheetPng({
                          selectedMonth: scope === 'selected_month' ? activeSalesMonth : '',
                          records: enrichedScopedSales,
                          totals: {
                            saleValue: salesTotals.saleValue,
                            salesTp: salesTotals.salesTp,
                          },
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-black hover:bg-slate-100 min-h-[36px] cursor-pointer"
                    >
                      <ImageDown className="h-3.5 w-3.5" />
                      <span>PNG</span>
                    </button>
                  )}
                  {onClearSalesMonth && scopedSales.length > 0 && scope === 'selected_month' && (
                    <button
                      type="button"
                      onClick={() => void onClearSalesMonth(activeSalesMonth)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-black hover:bg-rose-50 min-h-[36px] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Clear Month</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1.5 rounded border border-amber-400 bg-amber-50 px-2.5 py-1 font-bold text-black">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                  AM
                </span>
                <span className="inline-flex items-center gap-1.5 rounded border border-violet-400 bg-violet-50 px-2.5 py-1 font-bold text-black">
                  <span className="h-2.5 w-2.5 rounded-full bg-violet-400" />
                  ASM
                </span>
                <span className="inline-flex items-center gap-1.5 rounded border border-cyan-400 bg-cyan-50 px-2.5 py-1 font-bold text-black">
                  <span className="h-2.5 w-2.5 rounded-full bg-cyan-400" />
                  RSC
                </span>
                <span className="inline-flex items-center gap-1.5 rounded border border-rose-400 bg-rose-50 px-2.5 py-1 font-bold text-black">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
                  RSM / Zonal
                </span>
              </div>

              {enrichedScopedSales.length === 0 ? (
                <p className="py-8 text-center text-sm text-black">
                  No monthly sales uploaded for {scope === 'selected_month' ? formatDisplayMonth(activeSalesMonth) : 'this period'} yet.
                </p>
              ) : (
                <>
                <div className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="bg-sky-50 text-black font-bold">
                        <th className="border-b border-r border-slate-200 px-2.5 py-2.5 text-center w-12 whitespace-nowrap">
                          SN
                        </th>
                        <th className="border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">
                          Employee Name
                        </th>
                        <th className="border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">
                          Code
                        </th>
                        <th className="border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">
                          Designation
                        </th>
                        <th className="border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">
                          Zone
                        </th>
                        <th className="border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">
                          Area
                        </th>
                        <th className="border-b border-r border-slate-200 px-3 py-2.5 text-right whitespace-nowrap">
                          Sale Value
                        </th>
                        <th className="border-b border-r border-slate-200 px-3 py-2.5 text-right whitespace-nowrap">
                          Sales TP
                        </th>
                        <th className="border-b border-slate-200 px-2.5 py-2.5 text-center whitespace-nowrap">
                          Action
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {salesUploadPagination.paginatedItems.map((s, idx) => {
                        const roleStyle = getRoleRowStyle(s.designation);
                        const isLeaderTier =
                          roleStyle.tier === 'AM' ||
                          roleStyle.tier === 'ASM' ||
                          roleStyle.tier === 'RSC' ||
                          roleStyle.tier === 'RSM';
                        const isEditing = editingSalesId === s.id && editSalesDraft !== null;
                        const handleEditKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleSaveEditedSalesRow(s);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            handleCancelEditSalesRow();
                          }
                        };
                        return (
                          <tr key={s.id} className={`${roleStyle.trClass} transition-colors`}>
                            <td
                              className={`border-b border-r border-slate-200 px-2.5 py-2 text-center font-mono-num text-black whitespace-nowrap ${roleStyle.firstCellBorderClass}`}
                            >
                              {idx + 1}
                            </td>
                            <td className="border-b border-r border-slate-200 px-3 py-2 font-medium text-black whitespace-nowrap">
                              {isEditing ? (
                                <input
                                  type="text"
                                  aria-label="Edit employee name"
                                  value={editSalesDraft.name}
                                  onChange={(e) =>
                                    setEditSalesDraft((prev) =>
                                      prev ? { ...prev, name: e.target.value } : prev
                                    )
                                  }
                                  onKeyDown={handleEditKeyDown}
                                  className="w-40 rounded border border-sky-300 bg-slate-50 px-2 py-1 text-xs text-black focus:border-sky-500 focus:outline-none"
                                />
                              ) : (
                                s.name || '-'
                              )}
                            </td>
                            <td className="border-b border-r border-slate-200 px-3 py-2 font-mono-num text-black whitespace-nowrap">
                              {isEditing ? (
                                <input
                                  type="text"
                                  aria-label="Edit employee code"
                                  value={editSalesDraft.code}
                                  onChange={(e) =>
                                    setEditSalesDraft((prev) =>
                                      prev ? { ...prev, code: e.target.value } : prev
                                    )
                                  }
                                  onKeyDown={handleEditKeyDown}
                                  className="w-24 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-mono-num text-black focus:border-sky-500 focus:outline-none"
                                />
                              ) : (
                                s.code || '-'
                              )}
                            </td>
                            <td className="border-b border-r border-slate-200 px-3 py-2 whitespace-nowrap">
                              {isEditing ? (
                                <input
                                  type="text"
                                  aria-label="Edit designation"
                                  value={editSalesDraft.designation}
                                  onChange={(e) =>
                                    setEditSalesDraft((prev) =>
                                      prev ? { ...prev, designation: e.target.value } : prev
                                    )
                                  }
                                  onKeyDown={handleEditKeyDown}
                                  className="w-24 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-black focus:border-sky-500 focus:outline-none"
                                />
                              ) : isLeaderTier ? (
                                <span
                                  className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold ${roleStyle.badgeClass}`}
                                >
                                  {s.designation || '-'}
                                </span>
                              ) : (
                                <span className="text-black">{s.designation || '-'}</span>
                              )}
                            </td>
                            <td className="border-b border-r border-slate-200 px-3 py-2 text-black whitespace-nowrap">
                              {isEditing ? (
                                <input
                                  type="text"
                                  aria-label="Edit zone"
                                  value={editSalesDraft.zone}
                                  onChange={(e) =>
                                    setEditSalesDraft((prev) =>
                                      prev ? { ...prev, zone: e.target.value } : prev
                                    )
                                  }
                                  onKeyDown={handleEditKeyDown}
                                  className="w-28 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-black focus:border-sky-500 focus:outline-none"
                                />
                              ) : (
                                s.zone || '-'
                              )}
                            </td>
                            <td className="border-b border-r border-slate-200 px-3 py-2 text-black whitespace-nowrap">
                              {isEditing ? (
                                <input
                                  type="text"
                                  aria-label="Edit area"
                                  value={editSalesDraft.area}
                                  onChange={(e) =>
                                    setEditSalesDraft((prev) =>
                                      prev ? { ...prev, area: e.target.value } : prev
                                    )
                                  }
                                  onKeyDown={handleEditKeyDown}
                                  className="w-28 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-black focus:border-sky-500 focus:outline-none"
                                />
                              ) : (
                                s.area || ''
                              )}
                            </td>
                            <td className="border-b border-r border-slate-200 px-3 py-2 text-right font-mono-num font-semibold text-black whitespace-nowrap">
                              {isEditing ? (
                                <input
                                  type="number"
                                  step="any"
                                  min="0"
                                  aria-label="Edit sale value"
                                  value={editSalesDraft.tpPlusVat}
                                  onChange={(e) =>
                                    setEditSalesDraft((prev) =>
                                      prev ? { ...prev, tpPlusVat: e.target.value } : prev
                                    )
                                  }
                                  onKeyDown={handleEditKeyDown}
                                  className="w-28 rounded border border-sky-300 bg-slate-50 px-2 py-1 text-right text-xs font-mono-num text-black focus:border-sky-500 focus:outline-none"
                                />
                              ) : (
                                (Number(s.tpPlusVat) || 0).toLocaleString('en-IN', {
                                  maximumFractionDigits: 2,
                                })
                              )}
                            </td>
                            <td className="border-b border-r border-slate-200 px-3 py-2 text-right font-mono-num text-black whitespace-nowrap">
                              {isEditing ? (
                                <input
                                  type="number"
                                  step="any"
                                  min="0"
                                  aria-label="Edit sales TP"
                                  value={editSalesDraft.tpSales}
                                  onChange={(e) =>
                                    setEditSalesDraft((prev) =>
                                      prev ? { ...prev, tpSales: e.target.value } : prev
                                    )
                                  }
                                  onKeyDown={handleEditKeyDown}
                                  className="w-28 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-right text-xs font-mono-num text-black focus:border-sky-500 focus:outline-none"
                                />
                              ) : (
                                (Number(s.tpSales) || 0).toLocaleString('en-IN', {
                                  minimumFractionDigits: (Number(s.tpSales) || 0) % 1 === 0 ? 0 : 2,
                                  maximumFractionDigits: 2,
                                })
                              )}
                            </td>
                            <td className="border-b border-slate-200 px-2.5 py-1.5 text-center whitespace-nowrap">
                              {isEditing ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={updatingSalesRow}
                                    onClick={() => void handleSaveEditedSalesRow(s)}
                                    aria-label="Save sales record"
                                    title="Save changes"
                                    className="inline-flex items-center justify-center rounded border border-emerald-300 bg-emerald-50 p-1 text-black hover:bg-emerald-100 disabled:opacity-60 cursor-pointer"
                                  >
                                    {updatingSalesRow ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <Check className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={updatingSalesRow}
                                    onClick={handleCancelEditSalesRow}
                                    aria-label="Cancel editing sales record"
                                    title="Cancel"
                                    className="inline-flex items-center justify-center rounded border border-slate-200 bg-white p-1 text-black hover:border-rose-200 hover:text-black disabled:opacity-60 cursor-pointer"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleStartEditSalesRow(s)}
                                    aria-label="Edit sales record"
                                    title="Edit sales row"
                                    className="inline-flex items-center justify-center rounded border border-slate-200 bg-white p-1 text-black hover:border-sky-300 hover:text-black cursor-pointer"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onDeleteSalesRecord(s.id)}
                                    aria-label="Delete sales record"
                                    title="Delete sales row"
                                    className="inline-flex items-center justify-center rounded border border-slate-200 bg-white p-1 text-black hover:border-rose-200 hover:text-black cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-50 font-bold text-black">
                        <td
                          colSpan={6}
                          className="border-t-2 border-r border-slate-200 px-3 py-2.5 text-right text-xs text-black"
                        >
                          {`Total (${enrichedScopedSales.length} rows)`}
                        </td>
                        <td className="border-t-2 border-r border-slate-200 px-3 py-2.5 text-right font-mono-num text-black whitespace-nowrap">
                          {salesTotals.saleValue.toLocaleString('en-IN', {
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        <td className="border-t-2 border-r border-slate-200 px-3 py-2.5 text-right font-mono-num text-black whitespace-nowrap">
                          {salesTotals.salesTp.toLocaleString('en-IN', {
                            minimumFractionDigits: salesTotals.salesTp % 1 === 0 ? 0 : 2,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        <td className="border-t-2 border-slate-200" />
                      </tr>
                    </tfoot>
                  </table>
                </div>
                <TablePaginationBar
                  totalItems={salesUploadPagination.totalItems}
                  page={salesUploadPagination.page}
                  pageSize={salesUploadPagination.pageSize}
                  onPageChange={salesUploadPagination.setPage}
                  onPageSizeChange={salesUploadPagination.setPageSize}
                />
                </>
              )}
            </section>
          </div>
        );

      case 'online_payment':
        return (
          <section className="divide-y divide-slate-200">
            <div className="flex items-center justify-between gap-3 p-4 sm:p-5">
              <h3 className="text-base font-semibold text-black">Online Payment Channels</h3>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-black cursor-pointer">
                <input
                  type="checkbox"
                  checked={appState.onlinePaymentConfig.isOnlinePaymentEnabled}
                  onChange={(e) =>
                    onUpdateOnlinePayment({
                      ...appState.onlinePaymentConfig,
                      isOnlinePaymentEnabled: e.target.checked,
                    })
                  }
                  className="h-4 w-4 accent-emerald-600"
                />
                <span>{appState.onlinePaymentConfig.isOnlinePaymentEnabled ? 'Enabled' : 'Disabled'}</span>
              </label>
            </div>

            <div className="p-4 sm:p-5">
              <label className="block text-xs text-black mb-1">
                Optional Note for Quick Ledger Recording
              </label>
              <input
                type="text"
                value={paymentQuickNote}
                onChange={(e) => setPaymentQuickNote(e.target.value)}
                placeholder="TrxID or sender name..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-black"
              />
            </div>

            <div className="divide-y divide-slate-200 bg-slate-50">
              {appState.onlinePaymentConfig.accounts
                .filter((acc) => acc.channel !== 'ROCKET')
                .map((acc) => {
                  const channelLabel =
                    acc.channel === 'NAGAD'
                      ? 'Nagad'
                      : acc.channel === 'BKASH'
                        ? 'Bkash'
                        : 'IBBL / Transfer';
                  return (
                    <div
                      key={acc.id}
                      className="p-4 sm:p-5 space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-black">{channelLabel}</span>
                        <label className="inline-flex items-center gap-2 text-xs text-black cursor-pointer">
                          <input
                            type="checkbox"
                            checked={acc.isEnabled}
                            onChange={(e) =>
                              handleAccountChange(acc.channel, { isEnabled: e.target.checked })
                            }
                            className="h-4 w-4 accent-sky-600"
                          />
                          <span>Active</span>
                        </label>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={acc.accountNumber}
                          onChange={(e) =>
                            handleAccountChange(acc.channel, { accountNumber: e.target.value })
                          }
                          placeholder={`${channelLabel} A/C Number`}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono-num text-xs text-black min-h-[38px]"
                        />
                        <input
                          type="text"
                          value={acc.accountType}
                          onChange={(e) =>
                            handleAccountChange(acc.channel, { accountType: e.target.value })
                          }
                          placeholder="Type (Personal / IBBL / Transfer)"
                          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-black min-h-[38px]"
                        />
                      </div>
                      <div className="flex items-center gap-2 pt-1 border-t border-slate-200">
                        <input
                          type="number"
                          min="1"
                          step="any"
                          value={paymentQuickAmount[acc.channel] || ''}
                          onChange={(e) =>
                            setPaymentQuickAmount((prev) => ({
                              ...prev,
                              [acc.channel]: e.target.value,
                            }))
                          }
                          placeholder="Quick entry ৳"
                          className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono-num text-xs text-black min-h-[36px]"
                        />
                        <button
                          type="button"
                          onClick={() => void handleRecordChannelPayment(acc.channel, acc.accountNumber)}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 min-h-[36px] cursor-pointer"
                        >
                          Record Income
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          </section>
        );

      case 'voice_call_center':
        return (
          <VoiceCallCenterPanel
            members={appState.members}
            monthlySales={appState.monthlySales}
            submissions={appState.memberTakaJoma}
            selectedMonth={selectedMonth}
            scope={scope}
            prefs={voicePrefs}
            onUpdatePrefs={onUpdateVoicePrefs}
          />
        );

      case 'cloud_sync':
        return (
          <section className="p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-black">Google Cloud Sync</h3>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium shrink-0 ${
                  cloudUser
                    ? autoSyncEnabled
                      ? 'border-emerald-300 bg-emerald-50 text-black'
                      : 'border-amber-400/40 bg-amber-400/10 text-black'
                    : 'border-slate-200 bg-slate-50 text-black'
                }`}
              >
                {cloudUser ? <Cloud className="h-3.5 w-3.5" /> : <CloudOff className="h-3.5 w-3.5" />}
                {cloudUser
                  ? `${cloudUser.email || 'Google'} · ${autoSyncEnabled ? 'Auto-Sync ON' : 'Paused'}`
                  : 'Local Mode'}
              </span>
            </div>

            <label className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 cursor-pointer w-full">
              <div className="space-y-0.5">
                <span className="block text-xs font-semibold text-black">
                  Auto-Sync Google Account Data (Real-time)
                </span>
                {lastCloudSyncAtMs > 0 && (
                  <span className="block text-[11px] text-black">
                    Last synced:{' '}
                    {new Date(lastCloudSyncAtMs).toLocaleTimeString('en-GB', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                )}
              </div>
              <input
                type="checkbox"
                checked={autoSyncEnabled}
                onChange={(e) => onToggleAutoSync(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-sky-600 shrink-0"
              />
            </label>

            <div className="w-full">
              <label className="block text-xs font-medium text-black mb-1">
                Optional Preferred Gmail Hint (leave blank for any Gmail)
              </label>
              <input
                type="email"
                value={preferredCloudEmail}
                onChange={(e) => onUpdatePreferredCloudEmail(e.target.value)}
                placeholder="Leave blank to choose any Gmail account"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-black focus:border-sky-500 focus:outline-none min-h-[38px]"
              />
            </div>
            <div className="flex flex-wrap gap-2.5">
              {!cloudUser ? (
                <>
                  <button
                    type="button"
                    disabled={cloudBusy}
                    onClick={() => void onGoogleSignIn(preferredCloudEmail || '')}
                    className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-60 min-h-[42px] cursor-pointer"
                  >
                    <Cloud className="h-4 w-4" />
                    <span>
                      {cloudBusy
                        ? 'Connecting...'
                        : preferredCloudEmail
                          ? `Sign in with ${preferredCloudEmail}`
                          : 'Sign in with Google (Any Gmail)'}
                    </span>
                  </button>
                  {preferredCloudEmail && (
                    <button
                      type="button"
                      disabled={cloudBusy}
                      onClick={() => void onGoogleSignIn('')}
                      className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-black hover:bg-slate-100 disabled:opacity-60 min-h-[42px] cursor-pointer"
                    >
                      <span>Choose Any Gmail Account</span>
                    </button>
                  )}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={cloudBusy}
                    onClick={() => {
                      setCloudSyncNotice('');
                      onGoogleRefresh();
                      setCloudSyncNotice('Cloud listeners refreshed & synced.');
                      setTimeout(() => setCloudSyncNotice(''), 2500);
                    }}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-black hover:bg-slate-100 disabled:opacity-60 min-h-[42px] cursor-pointer"
                  >
                    <RefreshCw className="h-4 w-4 text-black" />
                    <span>Sync Now</span>
                  </button>
                  <button
                    type="button"
                    disabled={cloudBusy}
                    onClick={async () => {
                      setCloudSyncNotice('');
                      const count = await onPushLocalToCloud();
                      if (count > 0) {
                        setCloudSyncNotice(`Uploaded ${count} local record(s) to Google Cloud.`);
                        setTimeout(() => setCloudSyncNotice(''), 3000);
                      }
                    }}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-black hover:bg-slate-100 disabled:opacity-60 min-h-[42px] cursor-pointer"
                  >
                    <Upload className="h-4 w-4" />
                    <span>{cloudBusy ? 'Syncing...' : 'Push Local to Cloud'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onGoogleSignOut}
                    className="inline-flex items-center gap-2 rounded-lg border border-rose-200 px-4 py-2 text-xs font-medium text-black hover:bg-rose-50 min-h-[42px] cursor-pointer"
                  >
                    <span>Disconnect Cloud</span>
                  </button>
                </>
              )}
            </div>
            {cloudSyncNotice && (
              <p className="text-xs font-medium text-black">{cloudSyncNotice}</p>
            )}
            {cloudError && <AuthorizedDomainAlert error={cloudError} className="mt-2" />}
          </section>
        );

      case 'google_drive':
        return (
          <GoogleDrivePanel
            appState={appState}
            cloudUser={cloudUser}
            driveAccessToken={driveAccessToken}
            driveBusy={driveBusy}
            driveSyncing={driveSyncing}
            driveError={driveError}
            drivePrefs={drivePrefs}
            preferredCloudEmail={preferredCloudEmail}
            onConnectDrive={onConnectDrive}
            onDisconnectDrive={onDisconnectDrive}
            onUpdateDrivePrefs={onUpdateDrivePrefs}
            onClearDriveError={onClearDriveError}
            onApplyDriveRestore={onApplyDriveRestore}
            onSyncDriveMetaToCloud={onSyncDriveMetaToCloud}
            onRequireAdminDelete={onRequireAdminDelete}
          />
        );

      case 'backup_restore':
        return (
          <section className="p-4 sm:p-5">
            <h3 className="text-base font-semibold text-black">
              JSON Backup, Picture Report &amp; Local Storage
            </h3>
            <div className="mt-4 flex flex-wrap gap-2.5">
              <label className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-black hover:bg-slate-100 min-h-[42px] cursor-pointer">
                <Upload className="h-4 w-4 text-black" />
                <span>Import JSON Backup</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void onImportBackupJson(file);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={onExportBackupJson}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-black hover:bg-slate-100 min-h-[42px] cursor-pointer"
              >
                <Download className="h-4 w-4 text-black" />
                <span>Export JSON Backup</span>
              </button>

              {onDownloadBundleZip && (
                <button
                  type="button"
                  disabled={downloadingBundleZip}
                  onClick={async () => {
                    if (downloadingBundleZip) return;
                    setDownloadingBundleZip(true);
                    try {
                      await onDownloadBundleZip();
                    } finally {
                      setDownloadingBundleZip(false);
                    }
                  }}
                  className="inline-flex items-center gap-2 rounded-lg border border-sky-300 bg-sky-50 px-4 py-2 text-xs font-semibold text-black hover:bg-sky-600/25 disabled:opacity-60 min-h-[42px] cursor-pointer"
                >
                  {downloadingBundleZip ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  <span>
                    {downloadingBundleZip ? 'Packing ZIP...' : 'Download as .zip (Live + APK)'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => downloadDepotReportPng(selectedMonth, netSummary, allScopedItems)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-black hover:bg-slate-100 min-h-[42px] cursor-pointer"
              >
                <ImageDown className="h-4 w-4 text-black" />
                <span>Picture Export (.png)</span>
              </button>

              <button
                type="button"
                onClick={onLoadSampleData}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-black hover:bg-slate-100 min-h-[42px] cursor-pointer"
              >
                <Database className="h-4 w-4 text-black" />
                <span>Load Sample Data</span>
              </button>

              {hasPreResetBackup && onRestorePreResetBackup && (
                <button
                  type="button"
                  disabled={preResetRestoreBusy}
                  onClick={async () => {
                    setPreResetRestoreBusy(true);
                    setPreResetRestoreNotice('');
                    try {
                      const msg = await onRestorePreResetBackup();
                      setPreResetRestoreNotice(msg);
                    } finally {
                      setPreResetRestoreBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2 text-xs font-semibold text-black hover:bg-emerald-100 disabled:opacity-60 min-h-[42px] cursor-pointer"
                >
                  {preResetRestoreBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <History className="h-4 w-4" />
                  )}
                  <span>Restore Pre-Reset Backup</span>
                </button>
              )}

              <button
                type="button"
                onClick={onResetLocalData}
                className="inline-flex items-center gap-2 rounded-lg border border-rose-200 px-4 py-2 text-xs font-medium text-black hover:bg-rose-50 min-h-[42px] cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                <span>Clear Local Data</span>
              </button>
            </div>
            {preResetRestoreNotice && (
              <p className="mt-3 text-xs font-medium text-black">{preResetRestoreNotice}</p>
            )}
          </section>
        );

      case 'live_location':
        return (
          <LiveLocationPanel
            members={appState.members}
            memberLocations={memberLocations}
            memberAppDownloadUrl={appState.memberAppDownloadUrl}
            onDeleteLocation={onDeleteMemberLocation}
          />
        );

      case 'security':
        return (
          <CyberSecurityPanel
            appState={appState}
            cloudUser={cloudUser}
            cyberSecurityConfig={cyberSecurityConfig}
            onUpdateCyberSecurityConfig={onUpdateCyberSecurityConfig}
            onUpdateAdminAuth={onUpdateAdminAuth}
            onSetAdminPin={onSetAdminPin}
            onLockSession={onLockSession}
            onRequireAdminDelete={onRequireAdminDelete}
          />
        );
    }
  };

  return (
    <div className="w-full flex-1 flex flex-col">
      <div className="w-full flex-1 flex flex-col border-b border-slate-200 bg-white overflow-hidden divide-y divide-slate-200">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4">
          <div className="flex items-center gap-2.5 min-w-0">
            {activeMenuItem && (
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 shrink-0">
                <activeMenuItem.Icon className="h-4 w-4 text-black" />
              </div>
            )}
            <h2 className="truncate text-sm sm:text-base font-bold text-black">
              {activeMenuItem?.label || 'Settings'}
            </h2>
          </div>

          <button
            type="button"
            onClick={onOpenSettingsPopup}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-black hover:border-sky-300 hover:bg-slate-100 min-h-[34px] cursor-pointer"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Settings Menu</span>
          </button>
        </div>

        {renderActiveSubPage(effectiveDesktopPage)}
      </div>

      {/* Member Login ID (Code) & Password Modal */}
      {credMember && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Member Login ID and Password"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-black" />
                  <h3 className="text-base font-bold text-black truncate">
                    {credMember.name}
                  </h3>
                </div>
                <p className="text-xs text-black mt-0.5">
                  {[credMember.designation, credMember.area, credMember.depot || credMember.zone]
                    .filter(Boolean)
                    .join(' · ') || 'Member Login Access (View Only)'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCredMember(null)}
                aria-label="Close modal"
                className="rounded-lg border border-slate-200 p-1.5 text-black hover:text-black cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveCredModal(e)} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-black mb-1">
                  Member Login ID (Code)
                </label>
                <input
                  type="text"
                  required
                  value={credCodeInput}
                  onChange={(e) => setCredCodeInput(e.target.value)}
                  placeholder="e.g. 2505"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-sm text-black min-h-[42px]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-black mb-1">
                  New Password (leave blank to keep current)
                </label>
                <div className="relative">
                  <input
                    type={showCredPassword ? 'text' : 'password'}
                    value={credPasswordInput}
                    onChange={(e) => setCredPasswordInput(e.target.value)}
                    placeholder={
                      credMember.passwordHash && credMember.isDefaultPassword === false
                        ? 'Custom password active · enter new to replace'
                        : `Default password is Code (${credMember.code || '-'})`
                    }
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-3 pr-9 py-2 text-sm text-black min-h-[42px]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCredPassword((v) => !v)}
                    aria-label={showCredPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-black hover:text-black cursor-pointer"
                  >
                    {showCredPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                <span className="text-black truncate font-mono-num">
                  {buildWebsiteMemberUrl(credCodeInput || credMember.code)}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyTextToClipboard(
                      buildWebsiteMemberUrl(credCodeInput || credMember.code)
                    );
                    if (ok) {
                      setCopiedCredLink(true);
                      setTimeout(() => setCopiedCredLink(false), 1600);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] text-black shrink-0 cursor-pointer"
                >
                  {copiedCredLink ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedCredLink ? 'Copied' : 'Copy Link'}</span>
                </button>
              </div>

              {credError && <p className="text-xs text-black">{credError}</p>}
              {credStatus && <p className="text-xs text-black">{credStatus}</p>}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={credSaving}
                  onClick={() => void handleResetCredPasswordToDefault()}
                  className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-medium text-black hover:bg-rose-50 min-h-[40px] cursor-pointer"
                >
                  Reset Password to Code
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCredMember(null)}
                    className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-black hover:bg-slate-100 min-h-[40px] cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={credSaving}
                    className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-60 min-h-[40px] cursor-pointer"
                  >
                    {credSaving ? 'Saving...' : 'Save Code & Password'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

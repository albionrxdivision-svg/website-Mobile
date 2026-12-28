import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import {
  Bell,
  Cloud,
  Download,
  LogIn,
  LogOut,
  MessageSquareText,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { AccountsPopupModal } from './components/AccountsPopupModal';
import { AccountsTab } from './components/AccountsTab';
import { ActivityToastBanner } from './components/ActivityToastBanner';
import { AdminDeletePasswordModal } from './components/AdminDeletePasswordModal';
import { AppLoginScreen } from './components/AppLoginScreen';
import { AuthorizedDomainAlert } from './components/AuthorizedDomainAlert';
import { DepotWiseDetailReport } from './components/DepotWiseDetailReport';
import { DesktopSidebar } from './components/DesktopSidebar';
import { DoctorsHonorariumPanel } from './components/DoctorsHonorariumPanel';
import { LedgerTab } from './components/LedgerTab';
import { MemberPortalApp } from './components/MemberPortalApp';
import { MobileBottomNav } from './components/MobileBottomNav';
import { OverviewTab } from './components/OverviewTab';
import { OfflineIndicator } from './components/PWAInstallButton';
import { ReportsPopupModal } from './components/ReportsPopupModal';
import { ReportsTab } from './components/ReportsTab';
import { SettingsPopupModal } from './components/SettingsPopupModal';
import { SettingsTab } from './components/SettingsTab';
import { PopupPayload, PopupVariant, SuccessPopup } from './components/SuccessPopup';
import { NationalForecastTab } from './components/NationalForecastTab';
import { StockPopupModal } from './components/StockPopupModal';
import { WeeklyCollectionPopupModal } from './components/WeeklyCollectionPopupModal';
import { StoreTab } from './components/StoreTab';
import { WeeklyCollectionTab } from './components/WeeklyCollectionTab';
import {
  ACTIVITY_SMS_EVENT,
  ActivityNotification,
  ActivityNotificationTone,
  ActivitySmsEventDetail,
  formatNotificationTime,
  verifyAdminPermissionPassword,
} from './utils/adminPermission';
import {
  parseRouteFromLocation,
  syncBrowserUrl,
} from './utils/appRoutes';
import { cascadeMemberCodeChange } from './utils/accountCodeSync';
import {
  appendSecurityAuditLog,
  CyberSecurityConfig,
  formatRemainingLockout,
  getLoginLockoutState,
  loadCyberSecurityConfig,
  recordLoginFailure,
  recordLoginSuccess,
  saveCyberSecurityConfig,
  validateStrongPasswordPolicy,
  verifyAndConsumeRecoveryCode,
  verifyTotpCode,
} from './utils/cyberSecurity';
import {
  cloneDefaultAppState,
  createSampleDepotState,
  DEFAULT_APP_STATE,
  DEFAULT_ONLINE_PAYMENT_CONFIG,
  WEBSITE_BASE_URL,
} from './data/bankDirectory';
import {
  DEFAULT_CLOUD_SYNC_EMAIL,
  WORKSPACE_SCOPES,
  attachDepotCloudListeners,
  clearDriveAccessToken,
  connectGoogleDriveOAuth,
  consumeGoogleRedirectResult,
  deleteCloudMember,
  deleteCloudMonthlySales,
  deleteCloudTakaJoma,
  deleteCloudTransaction,
  extractCloudErrorMessage,
  fetchLatestCloudDepotSnapshot,
  getDriveAccessToken,
  hasAnyCloudDepotData,
  pushAllLocalStateToCloud,
  pushAllLocalStateToCloudDetailed,
  readLocalSheetPrefs,
  refreshDriveAccessTokenSilently,
  WEB_AUTH_MSG_TYPE,
  isAllowedWebAuthReturnOrigin,
  setupCapacitorGoogleAuthListener,
  signInWithGoogleCloud,
  signInWithGoogleForApkBridge,
  signInWithGoogleForWebBridge,
  signOutGoogleCloud,
  subscribeAuthUser,
  updateCloudTakaJomaStatus,
  writeCloudAdminAuth,
  writeCloudDriveBackupMeta,
  deleteCloudMemberLocation,
  writeCloudMember,
  writeCloudMemberAppLink,
  writeCloudMemberLocation,
  writeCloudMonthlySales,
  writeCloudOnlinePaymentConfig,
  writeCloudSheetPrefs,
  writeCloudTakaJoma,
  writeCloudTransaction,
} from './services/cloudSync';
import {
  DRIVE_PRIMARY_FILE_NAME,
  DriveAuthExpiredError,
  DriveBackupPayload,
  DriveBackupPrefs,
  computeDepotDataFingerprint,
  downloadDepotBackupFromDrive,
  formatDriveSummaryText,
  hasLocalDepotData,
  isBackupableLocalStorageKey,
  listDepotDriveBackups,
  saveDepotBackupToDrive,
} from './services/googleDriveSync';
import {
  backupCorruptRawState,
  mergeCloudListPreservingLocal,
  savePreResetSnapshot,
  shouldClearDirtySyncFlag,
} from './utils/dataProtection';
import { downloadLivePageAndApkBundleZip } from './utils/bundleZipExporter';
import {
  hashPasswordPbkdf2,
  normalizeMemberCode,
  validateMemberCode,
  verifyAdminCredentials,
  verifyAdminPassword,
  verifyMemberCredentials,
} from './utils/passwordHasher';
import {
  DepotAppState,
  HisabTransaction,
  Member,
  MemberLiveLocation,
  MemberTakaJoma,
  MonthlySalesRecord,
  OnlinePaymentAccount,
  OnlinePaymentConfig,
  PortalTab,
  ReportCategory,
  ReportScope,
  SettingsSubPage,
  AccountSubPage,
  StockSubPage,
  TakaJomaStatus,
  VoiceCallCenterPrefs,
} from './types/depot';
import {
  buildAccountsBreakdown,
  buildTransactionFromDeposit,
  calculateDepotNetSummary,
  currentYearMonth,
  formatDisplayDate,
  formatDisplayMonth,
  formatTaka,
  getLiveWebsiteBaseUrl,
  normalizeCodeKey,
  todayIso,
} from './utils/depotCalculators';
import {
  isMobileApkRuntime,
} from './utils/platformMode';

function numericCodeAlias(raw: string | undefined | null): string {
  const key = normalizeCodeKey(raw);
  if (!key || !/^\d+$/.test(key)) return '';
  return key.replace(/^0+(?=\d)/, '');
}

function codesMatchNormalized(
  a: string | undefined | null,
  b: string | undefined | null
): boolean {
  const ka = normalizeCodeKey(a);
  const kb = normalizeCodeKey(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  const na = numericCodeAlias(ka);
  const nb = numericCodeAlias(kb);
  return Boolean(na && nb && na === nb);
}

function isCodeOnlyName(raw: string | undefined | null): boolean {
  const s = String(raw || '').trim();
  return !s || /^(?:code\s*[:#-]?\s*)?\d[\d\s\-_/,]*$/i.test(s);
}

function pickNonBlank(incoming: string | undefined, existing: string | undefined): string {
  const inc = (incoming ?? '').trim();
  if (inc) return inc;
  return (existing ?? '').trim();
}

function findMatchingMemberIndex(
  list: Member[],
  item: Partial<Member> & { id?: string; code?: string; name?: string }
): number {
  const normName = (item.name || '').trim().toLowerCase();
  const hasCode = Boolean(normalizeCodeKey(item.code));
  return list.findIndex((m) => {
    if (item.id && m.id === item.id) return true;
    if (hasCode && codesMatchNormalized(m.code, item.code)) return true;
    if (
      !hasCode &&
      !normalizeCodeKey(m.code) &&
      normName &&
      (m.name || '').trim().toLowerCase() === normName
    ) {
      return true;
    }
    return false;
  });
}

function mergeMemberInPlace(
  existing: Member,
  incoming: Partial<Member>,
  now: number
): Member {
  const incomingCode = incoming.code !== undefined ? incoming.code.trim() : '';
  const mergedCode = incomingCode || existing.code || '';
  const incomingName = (incoming.name ?? '').trim();
  const mergedName =
    incomingName &&
    !codesMatchNormalized(incomingName, mergedCode) &&
    !isCodeOnlyName(incomingName)
      ? incomingName
      : existing.name || incomingName || '';

  return {
    ...existing,
    id: existing.id,
    name: mergedName,
    code: mergedCode,
    designation: pickNonBlank(incoming.designation, existing.designation),
    role: pickNonBlank(incoming.role, existing.role),
    area: pickNonBlank(incoming.area, existing.area),
    market: pickNonBlank(incoming.market, existing.market),
    zone: pickNonBlank(incoming.zone, existing.zone),
    depot: pickNonBlank(incoming.depot, existing.depot),
    phone: pickNonBlank(incoming.phone, existing.phone),
    email: pickNonBlank(incoming.email, existing.email),
    memberCategory:
      pickNonBlank(incoming.memberCategory, existing.memberCategory) || existing.memberCategory,
    passwordHash:
      incoming.passwordHash && incoming.passwordHash.trim()
        ? incoming.passwordHash
        : existing.passwordHash,
    isDefaultPassword:
      incoming.passwordHash && incoming.passwordHash.trim()
        ? incoming.isDefaultPassword ?? false
        : existing.isDefaultPassword,
    active: incoming.active ?? existing.active,
    isActive: incoming.isActive ?? existing.isActive,
    salesAmount:
      incoming.salesAmount !== undefined && Number(incoming.salesAmount) > 0
        ? incoming.salesAmount
        : existing.salesAmount,
    createdAtMs: existing.createdAtMs || now,
  };
}

function findMatchingSalesIndex(
  list: MonthlySalesRecord[],
  rec: MonthlySalesRecord
): number {
  return list.findIndex((s) => {
    if (s.yearMonth !== rec.yearMonth) return false;
    if (s.id === rec.id) return true;
    if (s.code && rec.code && codesMatchNormalized(s.code, rec.code)) return true;
    if (!normalizeCodeKey(s.code) && !normalizeCodeKey(rec.code)) {
      const recName = rec.name.trim().toLowerCase();
      return Boolean(recName) && s.name.trim().toLowerCase() === recName;
    }
    return false;
  });
}

function mergeSalesInPlace(
  existing: MonthlySalesRecord,
  incoming: MonthlySalesRecord,
  now: number
): MonthlySalesRecord {
  const mergedCode = (incoming.code || '').trim() || existing.code || '';
  const incName = (incoming.name || '').trim();
  const mergedName =
    incName && !codesMatchNormalized(incName, mergedCode) && !isCodeOnlyName(incName)
      ? incName
      : existing.name || incName || '';
  return {
    ...existing,
    ...incoming,
    id: existing.id,
    yearMonth: existing.yearMonth || incoming.yearMonth,
    code: mergedCode,
    name: mergedName,
    designation: pickNonBlank(incoming.designation, existing.designation),
    zone: pickNonBlank(incoming.zone, existing.zone),
    area: pickNonBlank(incoming.area, existing.area),
    market: pickNonBlank(incoming.market, existing.market),
    tpSales: incoming.tpSales,
    tpPlusVat: incoming.tpPlusVat,
    createdAtMs: existing.createdAtMs ?? incoming.createdAtMs ?? now,
    updatedAtMs: now,
  };
}

function findMatchingDepositIndex(
  list: MemberTakaJoma[],
  dep: MemberTakaJoma
): number {
  const dCode = normalizeCodeKey(dep.code);
  const dName = (dep.name || '').trim().toLowerCase();
  const dBank = (dep.bankName || '').trim().toLowerCase();
  const dDate = (dep.date || '').trim();
  const dAmt = Number(dep.amount) || 0;
  return list.findIndex((item) => {
    if (item.id === dep.id) return true;
    if ((item.date || '').trim() !== dDate) return false;
    if ((Number(item.amount) || 0) !== dAmt) return false;
    if ((item.bankName || '').trim().toLowerCase() !== dBank) return false;
    if (dCode && codesMatchNormalized(item.code, dep.code)) return true;
    if (!dCode && !normalizeCodeKey(item.code) && dName && (item.name || '').trim().toLowerCase() === dName) {
      return true;
    }
    return false;
  });
}

function findMatchingTxIndex(
  list: HisabTransaction[],
  tx: HisabTransaction
): number {
  const tDate = (tx.date || '').trim();
  const tCat = (tx.category || '').trim().toLowerCase();
  const tNote = (tx.note || '').trim().toLowerCase();
  const tAmt = Number(tx.amount) || 0;
  return list.findIndex((item) => {
    if (item.id === tx.id) return true;
    return (
      (item.date || '').trim() === tDate &&
      item.type === tx.type &&
      item.account === tx.account &&
      (Number(item.amount) || 0) === tAmt &&
      (item.category || '').trim().toLowerCase() === tCat &&
      (item.note || '').trim().toLowerCase() === tNote
    );
  });
}

interface AndroidHydrationPayload {
  preferMobileLayout?: boolean;
  transactions?: HisabTransaction[];
  members?: Member[];
  memberTakaJoma?: MemberTakaJoma[];
  monthlySales?: MonthlySalesRecord[];
  adminAuth?: {
    loginId?: string;
    passwordHash?: string;
    defaultPassword?: boolean;
  };
  session?: {
    role?: string;
    memberId?: string;
    memberCode?: string;
    name?: string;
  };
}

declare global {
  interface Window {
    __hisabHydrateFromAndroid?: (payload: AndroidHydrationPayload) => void;
    __hisabSetLayoutMode?: (mode: 'website' | 'mobile') => void;
  }
}

const STORAGE_STATE_KEY = 'rangpur_depot_web_state_v1';
const STORAGE_SESSION_KEY = 'rangpur_depot_session_v1';
const VOICE_PREFS_KEY = 'rangpur_depot_voice_prefs_v1';
const CLOUD_EMAIL_HINT_KEY = 'rangpur_depot_cloud_email_v1';
const DRIVE_PREFS_KEY = 'rangpur_depot_drive_prefs_v1';
const AUTO_SYNC_KEY = 'rangpur_depot_auto_sync_v1';
const AUTO_APP_UPDATE_KEY = 'rangpur_depot_auto_app_update_v1';
const DIRTY_CLOUD_SYNC_KEY = 'rangpur_depot_dirty_cloud_v1';
const PRE_RESET_BACKUP_KEY = 'rangpur_depot_pre_reset_backup_v1';
const CORRUPT_STATE_BACKUP_KEY = 'rangpur_depot_corrupt_backup_v1';
const EXPLICIT_DELETED_IDS_KEY = 'rangpur_depot_explicit_deleted_ids_v1';

function loadBooleanPref(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return raw !== 'false' && raw !== '0';
  } catch {
    return fallback;
  }
}

const DEFAULT_DRIVE_PREFS: DriveBackupPrefs = {
  driveConnected: false,
  autoBackupEnabled: true,
  lastBackupAtMs: 0,
  lastBackupSummary: '',
  lastFileId: '',
  lastFileName: '',
  driveEmail: DEFAULT_CLOUD_SYNC_EMAIL,
};

function loadDrivePrefs(): DriveBackupPrefs {
  try {
    const raw = localStorage.getItem(DRIVE_PREFS_KEY);
    if (!raw) {
      return {
        ...DEFAULT_DRIVE_PREFS,
        driveConnected: Boolean(getDriveAccessToken()),
      };
    }
    const parsed = JSON.parse(raw) as Partial<DriveBackupPrefs>;
    const hasSavedConnection =
      typeof parsed.driveConnected === 'boolean'
        ? parsed.driveConnected
        : Boolean(getDriveAccessToken() || parsed.lastFileId || parsed.driveEmail);
    return {
      ...DEFAULT_DRIVE_PREFS,
      ...parsed,
      driveConnected: hasSavedConnection || Boolean(getDriveAccessToken()),
      autoBackupEnabled: parsed.autoBackupEnabled !== false,
    };
  } catch {
    return DEFAULT_DRIVE_PREFS;
  }
}

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

interface SavedAppSession {
  role: 'admin' | 'member';
  memberId?: string;
  memberSnapshot?: Member;
  expiresAtMs?: number;
}

function loadSavedSession(isMobileApk: boolean): SavedAppSession | null {
  try {
    const raw = localStorage.getItem(STORAGE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedAppSession>;
    if (typeof parsed.expiresAtMs === 'number' && Date.now() > parsed.expiresAtMs) {
      localStorage.removeItem(STORAGE_SESSION_KEY);
      return null;
    }
    if (parsed.role === 'admin') {
      return { role: 'admin', expiresAtMs: parsed.expiresAtMs };
    }
    if (parsed.role === 'member' && isMobileApk && parsed.memberId) {
      return {
        role: 'member',
        memberId: String(parsed.memberId),
        memberSnapshot: parsed.memberSnapshot,
        expiresAtMs: parsed.expiresAtMs,
      };
    }
    localStorage.removeItem(STORAGE_SESSION_KEY);
    return null;
  } catch {
    return null;
  }
}

function saveAppSession(session: SavedAppSession | null) {
  try {
    if (!session) {
      localStorage.removeItem(STORAGE_SESSION_KEY);
    } else {
      localStorage.setItem(
        STORAGE_SESSION_KEY,
        JSON.stringify({
          ...session,
          expiresAtMs: session.expiresAtMs ?? Date.now() + SESSION_TTL_MS,
        })
      );
    }
  } catch {
    // Ignore storage errors
  }
}

const DEFAULT_VOICE_PREFS: VoiceCallCenterPrefs = {
  autoScheduleEnabled: true,
  enabledDays: [1], // Monday default
  scheduledHour: 10,
  scheduledMinute: 0,
  selectedVoice: 'nadia',
  callStatuses: {},
};

function loadSavedState(): DepotAppState {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_STATE_KEY);
    if (!raw) return cloneDefaultAppState();
    const parsed = JSON.parse(raw);
    return {
      ...cloneDefaultAppState(),
      ...parsed,
      onlinePaymentConfig: parsed.onlinePaymentConfig || DEFAULT_ONLINE_PAYMENT_CONFIG,
      adminAuth: {
        ...DEFAULT_APP_STATE.adminAuth,
        ...(parsed.adminAuth || {}),
      },
    };
  } catch {
    if (raw) {
      backupCorruptRawState(CORRUPT_STATE_BACKUP_KEY, raw);
    }
    return cloneDefaultAppState();
  }
}

function loadVoicePrefs(): VoiceCallCenterPrefs {
  try {
    const raw = localStorage.getItem(VOICE_PREFS_KEY);
    if (!raw) return DEFAULT_VOICE_PREFS;
    return { ...DEFAULT_VOICE_PREFS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_VOICE_PREFS;
  }
}

function applyViewportLayoutMode(mode: 'website' | 'mobile') {
  if (typeof document === 'undefined') return;
  const meta = document.querySelector('meta[name="viewport"]');
  if (!meta) return;
  if (mode === 'website') {
    meta.setAttribute('content', 'width=1180, initial-scale=0.35, viewport-fit=cover');
  } else {
    meta.setAttribute('content', 'width=device-width, initial-scale=1.0, viewport-fit=cover');
  }
}

export default function App() {
  const [appState, setAppState] = useState<DepotAppState>(loadSavedState);
  const [voicePrefs, setVoicePrefs] = useState<VoiceCallCenterPrefs>(loadVoicePrefs);
  const [cyberSecurityConfig, setCyberSecurityConfig] = useState<CyberSecurityConfig>(
    loadCyberSecurityConfig
  );
  const [pendingAdmin2FALoginId, setPendingAdmin2FALoginId] = useState<string | null>(null);
  const [privacyBlurred, setPrivacyBlurred] = useState<boolean>(false);
  const [memberLocations, setMemberLocations] = useState<MemberLiveLocation[]>([]);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState<boolean>(false);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);
  const initialRoute = useMemo(() => parseRouteFromLocation(), []);
  const [activeTab, setActiveTab] = useState<PortalTab>(() => initialRoute.tab || 'home');
  const [settingsSubPage, setSettingsSubPage] = useState<SettingsSubPage>(
    () => initialRoute.settingsSubPage || 'member_list'
  );
  const [isSettingsPopupOpen, setIsSettingsPopupOpen] = useState<boolean>(false);
  const [reportCategory, setReportCategory] = useState<ReportCategory>(
    () => initialRoute.reportCategory || 'monthly'
  );
  const [isReportsPopupOpen, setIsReportsPopupOpen] = useState<boolean>(false);
  const [stockSubPage, setStockSubPage] = useState<StockSubPage>(
    () => initialRoute.stockSubPage || 'closing_stock'
  );
  const [isStockPopupOpen, setIsStockPopupOpen] = useState<boolean>(false);
  const [isWeeklyPopupOpen, setIsWeeklyPopupOpen] = useState<boolean>(false);
  const [accountSubPage, setAccountSubPage] = useState<AccountSubPage>(
    () => initialRoute.accountSubPage || 'overview'
  );
  const [isAccountsPopupOpen, setIsAccountsPopupOpen] = useState<boolean>(false);
  const [headerPopover, setHeaderPopover] = useState<'none' | 'notifications' | 'account'>('none');
  const headerPopoverRef = useRef<HTMLDivElement | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string>(currentYearMonth);
  const [reportScope, setReportScope] = useState<ReportScope>('selected_month');
  const [memberQueryCode, setMemberQueryCode] = useState<string>('');
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudError, setCloudError] = useState<string>('');
  const [cloudBusy, setCloudBusy] = useState<boolean>(false);
  // Persisted Google Drive OAuth token state across reloads until explicit disconnect
  const [driveAccessToken, setDriveAccessToken] = useState<string | null>(() => getDriveAccessToken());
  const [driveLocalVersion, setDriveLocalVersion] = useState<number>(0);
  const isRestoringDriveRef = useRef<boolean>(false);
  const [driveBusy, setDriveBusy] = useState<boolean>(false);
  const [driveSyncing, setDriveSyncing] = useState<boolean>(false);
  const [driveError, setDriveError] = useState<string>('');
  const [drivePrefs, setDrivePrefs] = useState<DriveBackupPrefs>(loadDrivePrefs);
  const [preferredCloudEmail, setPreferredCloudEmail] = useState<string>(() => {
    try {
      const saved = (localStorage.getItem(CLOUD_EMAIL_HINT_KEY) || '').trim();
      return saved || DEFAULT_CLOUD_SYNC_EMAIL;
    } catch {
      return DEFAULT_CLOUD_SYNC_EMAIL;
    }
  });
  const [cloudRefreshNonce, setCloudRefreshNonce] = useState<number>(0);
  const [lastCloudSyncAtMs, setLastCloudSyncAtMs] = useState<number>(0);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(() =>
    loadBooleanPref(AUTO_SYNC_KEY, true)
  );
  const [autoAppUpdateEnabled, setAutoAppUpdateEnabled] = useState<boolean>(() =>
    loadBooleanPref(AUTO_APP_UPDATE_KEY, true)
  );
  const [apkBridgeReturnUrl, setApkBridgeReturnUrl] = useState<string>('');
  const [sheetAdjResetNonce, setSheetAdjResetNonce] = useState<number>(0);
  const sheetPrefsSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleSheetPrefsCloudSync = useCallback(() => {
    if (sheetPrefsSyncTimerRef.current) {
      clearTimeout(sheetPrefsSyncTimerRef.current);
    }
    sheetPrefsSyncTimerRef.current = setTimeout(() => {
      const activeUid = cloudUserRef.current?.uid;
      if (!activeUid) return;
      void writeCloudSheetPrefs(activeUid, readLocalSheetPrefs()).catch(() => {
        // Retry automatically on next dirty cloud sync
        try {
          localStorage.setItem(DIRTY_CLOUD_SYNC_KEY, '1');
        } catch {
          // Ignore storage errors
        }
      });
    }, 1200);
  }, []);
  const [hasPreResetBackup, setHasPreResetBackup] = useState<boolean>(() => {
    try {
      return Boolean(localStorage.getItem(PRE_RESET_BACKUP_KEY));
    } catch {
      return false;
    }
  });
  const isApkAuthBridge = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('apk_auth') === '1';
  }, []);
  const webAuthBridgeParams = useMemo(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    if (params.get('web_auth_bridge') !== '1') return null;
    return {
      origin: (params.get('origin') || '').trim(),
      scope: params.get('scope') === 'drive' ? ('drive' as const) : ('basic' as const),
      hint: (params.get('hint') || '').trim(),
      selectAccount: params.get('select_account') === '1',
    };
  }, []);
  const [webAuthBridgeDone, setWebAuthBridgeDone] = useState<boolean>(false);

  const isMobileApk = useMemo(() => isMobileApkRuntime(), []);

  // Persistent auto-login session (Website => Admin only, Mobile APK => Member & Admin)
  const initialSession = useMemo(
    () => loadSavedSession(isMobileApk),
    [isMobileApk]
  );
  const [appViewMode, setAppViewMode] = useState<'admin' | 'member' | 'login'>(() =>
    initialSession ? initialSession.role : 'login'
  );
  const [showApkAdminSwitch, setShowApkAdminSwitch] = useState<boolean>(false);
  const [activeMemberId, setActiveMemberId] = useState<string | null>(() =>
    initialSession?.role === 'member' ? initialSession.memberId || null : null
  );
  const [savedMemberSnapshot, setSavedMemberSnapshot] = useState<Member | null>(() =>
    initialSession?.role === 'member' ? initialSession.memberSnapshot || null : null
  );
  const [pendingDeleteAction, setPendingDeleteAction] = useState<{
    title: string;
    description: string;
    execute: () => Promise<void>;
    resolve: (confirmed: boolean) => void;
  } | null>(null);
  const [popup, setPopup] = useState<PopupPayload | null>(null);
  const popupSeqRef = useRef(0);
  const lastPopupAtRef = useRef(0);
  const showPopup = useCallback(
    (title: string, message?: string, variant: PopupVariant = 'success', durationMs = 2000) => {
      lastPopupAtRef.current = Date.now();
      popupSeqRef.current += 1;
      setPopup({ id: popupSeqRef.current, title, message, variant, durationMs });
    },
    []
  );

  const [activityNotifications, setActivityNotifications] = useState<ActivityNotification[]>([]);
  const [activeToast, setActiveToast] = useState<ActivityNotification | null>(null);
  const lastDownloadRef = useRef<{ file: string; at: number }>({ file: '', at: 0 });
  const activitySeqRef = useRef(0);

  const pushActivityNotification = useCallback(
    (
      kind: 'sms' | 'download',
      tone: ActivityNotificationTone,
      title: string,
      message: string
    ) => {
      const now = Date.now();
      activitySeqRef.current += 1;
      const entry: ActivityNotification = {
        id: `act_${now}_${activitySeqRef.current}`,
        kind,
        tone,
        title,
        message,
        timeLabel: formatNotificationTime(now),
        createdAtMs: now,
      };
      setActiveToast(entry);
      setActivityNotifications((prev) => [entry, ...prev].slice(0, 25));

      // Also display the centered animated Pop-up SMS unless one was just triggered for this action
      if (now - lastPopupAtRef.current > 350) {
        const variant: PopupVariant =
          tone === 'delete'
            ? 'delete'
            : tone === 'edit'
              ? 'edit'
              : tone === 'upload'
                ? 'upload'
                : tone === 'export'
                  ? 'export'
                  : tone === 'download' || kind === 'download'
                    ? 'download'
                    : 'success';
        showPopup(title, message, variant, 2000);
      }
    },
    [showPopup]
  );

  const pushSmsNotification = useCallback(
    (
      title: string,
      message: string,
      tone: 'delete' | 'edit' | 'update' | 'upload' | 'export' = 'update'
    ) => {
      pushActivityNotification('sms', tone, title, message);
    },
    [pushActivityNotification]
  );

  // Listen for SMS notifications emitted from child components (Stock, Product Price, Forecast, etc.)
  useEffect(() => {
    const handleGlobalSms = (ev: Event) => {
      const detail = (ev as CustomEvent<ActivitySmsEventDetail>).detail;
      if (!detail || !detail.title) return;
      pushActivityNotification(
        detail.kind || (detail.tone === 'download' ? 'download' : 'sms'),
        detail.tone,
        detail.title,
        detail.message || ''
      );
    };
    window.addEventListener(ACTIVITY_SMS_EVENT, handleGlobalSms);
    return () => window.removeEventListener(ACTIVITY_SMS_EVENT, handleGlobalSms);
  }, [pushActivityNotification]);

  const pushDownloadNotification = useCallback(
    (rawFileName: string) => {
      const cleanName = (rawFileName || 'file').trim() || 'file';
      const now = Date.now();
      if (
        lastDownloadRef.current.file === cleanName &&
        now - lastDownloadRef.current.at < 450
      ) {
        return;
      }
      lastDownloadRef.current = { file: cleanName, at: now };
      pushActivityNotification(
        'download',
        'download',
        'Download Complete',
        `${cleanName} downloaded successfully.`
      );
    },
    [pushActivityNotification]
  );

  // Intercept every <a download="..."> click (including detached anchors used by CSV/PNG/Excel/PDF/JSON exports)
  useEffect(() => {
    const originalClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function patchedAnchorClick(this: HTMLAnchorElement) {
      if (this.hasAttribute('download')) {
        const dlName =
          this.getAttribute('download')?.trim() ||
          this.getAttribute('href')?.split('/').pop()?.split('?')[0] ||
          'file';
        window.setTimeout(() => {
          pushDownloadNotification(dlName);
        }, 0);
      }
      return originalClick.call(this);
    };
    return () => {
      HTMLAnchorElement.prototype.click = originalClick;
    };
  }, [pushDownloadNotification]);

  const cloudUserRef = useRef<User | null>(null);
  cloudUserRef.current = cloudUser;
  const appStateRef = useRef<DepotAppState>(appState);
  appStateRef.current = appState;
  const autoSyncEnabledRef = useRef<boolean>(autoSyncEnabled);
  autoSyncEnabledRef.current = autoSyncEnabled;
  const drivePrefsRef = useRef<DriveBackupPrefs>(drivePrefs);
  drivePrefsRef.current = drivePrefs;
  const autoLinkedUidRef = useRef<string | null>(null);
  const lastDriveFingerprintRef = useRef<string>('');
  const driveInitialCheckedRef = useRef<boolean>(false);
  const exportingBackupRef = useRef<boolean>(false);
  const memberLocationsRef = useRef<MemberLiveLocation[]>(memberLocations);
  memberLocationsRef.current = memberLocations;
  const voicePrefsRef = useRef<VoiceCallCenterPrefs>(voicePrefs);
  voicePrefsRef.current = voicePrefs;
  const explicitlyDeletedIdsRef = useRef<Set<string>>(
    (() => {
      try {
        const raw = localStorage.getItem(EXPLICIT_DELETED_IDS_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return new Set<string>(Array.isArray(parsed) ? parsed.map(String) : []);
      } catch {
        return new Set<string>();
      }
    })()
  );

  const markExplicitDelete = useCallback((ids: string[]) => {
    const set = explicitlyDeletedIdsRef.current;
    let changed = false;
    for (const id of ids) {
      if (id && !set.has(id)) {
        set.add(id);
        changed = true;
      }
    }
    if (!changed) return;
    try {
      const trimmed = Array.from(set).slice(-500);
      localStorage.setItem(EXPLICIT_DELETED_IDS_KEY, JSON.stringify(trimmed));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const persistState = useCallback(
    (updater: (prev: DepotAppState) => DepotAppState, options?: { fromCloud?: boolean }) => {
      if (
        !options?.fromCloud &&
        (!cloudUserRef.current ||
          !autoSyncEnabledRef.current ||
          (typeof navigator !== 'undefined' && !navigator.onLine))
      ) {
        try {
          localStorage.setItem(DIRTY_CLOUD_SYNC_KEY, '1');
        } catch {
          // Ignore storage errors
        }
      }
      setAppState((prev) => {
        const next = updater(prev);
        try {
          localStorage.setItem(STORAGE_STATE_KEY, JSON.stringify(next));
        } catch {
          // Ignore quota errors
        }
        return next;
      });
    },
    []
  );

  const appViewModeRef = useRef(appViewMode);
  appViewModeRef.current = appViewMode;

  const requestAdminDeleteConfirm = useCallback(
    (title: string, description: string, execute: () => Promise<void>): Promise<boolean> => {
      if (appViewModeRef.current !== 'admin') {
        return Promise.resolve(false);
      }
      return new Promise<boolean>((resolve) => {
        setPendingDeleteAction((prev) => {
          if (prev) prev.resolve(false);
          return { title, description, execute, resolve };
        });
      });
    },
    []
  );

  const handleUpdateVoicePrefs = useCallback((next: VoiceCallCenterPrefs) => {
    setVoicePrefs(next);
    try {
      localStorage.setItem(VOICE_PREFS_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  }, []);

  const handleToggleAutoSync = useCallback((enabled: boolean) => {
    setAutoSyncEnabled(enabled);
    try {
      localStorage.setItem(AUTO_SYNC_KEY, String(enabled));
    } catch {
      // Ignore
    }
  }, []);

  const handleToggleAutoAppUpdate = useCallback((enabled: boolean) => {
    setAutoAppUpdateEnabled(enabled);
    try {
      localStorage.setItem(AUTO_APP_UPDATE_KEY, String(enabled));
    } catch {
      // Ignore
    }
  }, []);

  const handleCheckAppUpdate = useCallback(async (): Promise<
    'updated' | 'up_to_date' | 'unavailable'
  > => {
    if (typeof window !== 'undefined' && typeof window.__checkDepotAppUpdate === 'function') {
      return window.__checkDepotAppUpdate();
    }
    return 'unavailable';
  }, []);

  // Read ?member=CODE URL query param (only used in Mobile APK)
  useEffect(() => {
    if (!isMobileApk) return;
    const params = new URLSearchParams(window.location.search);
    const code = (params.get('member') || '').trim();
    if (code) setMemberQueryCode(code);
  }, [isMobileApk]);

  // Register Android WebView hydration & layout bridges
  useEffect(() => {
    window.__hisabSetLayoutMode = (mode) => {
      applyViewportLayoutMode(mode === 'website' ? 'website' : 'mobile');
    };

    window.__hisabHydrateFromAndroid = (payload) => {
      if (!payload || typeof payload !== 'object') return;
      if (typeof payload.preferMobileLayout === 'boolean') {
        applyViewportLayoutMode(payload.preferMobileLayout ? 'mobile' : 'website');
      }
      const queryCode = String(payload.session?.memberCode || '').trim();
      if (queryCode && isMobileApk) {
        setMemberQueryCode(queryCode);
      }

      if (payload.session?.role) {
        const sessionRole = payload.session.role.trim().toUpperCase();
        if (sessionRole === 'ADMIN') {
          saveAppSession({ role: 'admin' });
          setActiveMemberId(null);
          setShowApkAdminSwitch(false);
          setAppViewMode('admin');
        } else if (sessionRole === 'MEMBER' && isMobileApk) {
          const memberList = Array.isArray(payload.members) ? payload.members : [];
          const targetId =
            payload.session.memberId ||
            memberList.find(
              (m) =>
                queryCode &&
                (m.code || '').trim().toLowerCase() === queryCode.toLowerCase()
            )?.id ||
            '';
          if (targetId) {
            saveAppSession({ role: 'member', memberId: targetId });
            setActiveMemberId(targetId);
            setShowApkAdminSwitch(false);
            setAppViewMode('member');
          }
        }
      }

      // Skip overwriting live Firestore data when cloud sync is actively signed in
      const isLocalAssetHost =
        typeof window !== 'undefined' && window.location.hostname === 'appassets.local';
      if (cloudUserRef.current && !isLocalAssetHost) return;

      persistState((prev) => {
        const deleted = explicitlyDeletedIdsRef.current;
        const incomingMembers = Array.isArray(payload.members)
          ? payload.members.map((m) => ({
              ...m,
              zone: m.zone || m.depot || '',
              active: m.active ?? m.isActive ?? true,
              isActive: m.isActive ?? m.active ?? true,
            }))
          : null;

        return {
          ...prev,
          transactions: Array.isArray(payload.transactions)
            ? mergeCloudListPreservingLocal(prev.transactions, payload.transactions, deleted)
            : prev.transactions,
          members: incomingMembers
            ? mergeCloudListPreservingLocal(prev.members, incomingMembers, deleted)
            : prev.members,
          memberTakaJoma: Array.isArray(payload.memberTakaJoma)
            ? mergeCloudListPreservingLocal(prev.memberTakaJoma, payload.memberTakaJoma, deleted)
            : prev.memberTakaJoma,
          monthlySales: Array.isArray(payload.monthlySales)
            ? mergeCloudListPreservingLocal(prev.monthlySales, payload.monthlySales, deleted)
            : prev.monthlySales,
          adminAuth: payload.adminAuth
            ? {
                loginId: String(payload.adminAuth.loginId || prev.adminAuth.loginId || 'rangpur'),
                passwordHash: String(
                  payload.adminAuth.passwordHash ?? prev.adminAuth.passwordHash ?? ''
                ),
                defaultPassword:
                  typeof payload.adminAuth.defaultPassword === 'boolean'
                    ? payload.adminAuth.defaultPassword
                    : prev.adminAuth.defaultPassword,
              }
            : prev.adminAuth,
        };
      });
    };

    return () => {
      delete window.__hisabHydrateFromAndroid;
      delete window.__hisabSetLayoutMode;
    };
  }, [persistState]);

  // Firebase Auth & Firestore Live Sync
  useEffect(() => {
    let active = true;
    const unsubAuth = subscribeAuthUser((user, accessToken) => {
      if (!active) return;
      setCloudUser(user);
      if (accessToken) {
        setDriveAccessToken(accessToken);
      }
      if (user) {
        setCloudError('');
        setDriveError('');
      }
    });

    const unsubCapacitorAuth = setupCapacitorGoogleAuthListener(
      (user) => {
        if (!active) return;
        setCloudUser(user);
        const token = getDriveAccessToken();
        if (token) {
          driveInitialCheckedRef.current = false;
          setDriveAccessToken(token);
          setDrivePrefs((prev) => {
            const next: DriveBackupPrefs = {
              ...prev,
              driveConnected: true,
              autoBackupEnabled: prev.autoBackupEnabled !== false,
              driveEmail: user.email || prev.driveEmail,
            };
            try {
              localStorage.setItem(DRIVE_PREFS_KEY, JSON.stringify(next));
            } catch {
              // Ignore storage errors
            }
            return next;
          });
        }
        setCloudError('');
        setDriveError('');
        setCloudBusy(false);
        setDriveBusy(false);
      },
      (err) => {
        if (!active) return;
        setCloudBusy(false);
        setDriveBusy(false);
        setCloudError(extractCloudErrorMessage(err, 'Google Sign-In failed in mobile app.'));
      }
    );

    void consumeGoogleRedirectResult().then(({ user, accessToken, apkDeepLinkUrl, error }) => {
      if (!active) return;
      if (apkDeepLinkUrl && isApkAuthBridge) {
        setApkBridgeReturnUrl(apkDeepLinkUrl);
        window.location.href = apkDeepLinkUrl;
        return;
      }
      if (user) {
        setCloudUser(user);
        if (accessToken) {
          driveInitialCheckedRef.current = false;
          setDriveAccessToken(accessToken);
          setDrivePrefs((prev) => {
            const next: DriveBackupPrefs = {
              ...prev,
              driveConnected: true,
              autoBackupEnabled: prev.autoBackupEnabled !== false,
              driveEmail: user.email || prev.driveEmail,
            };
            try {
              localStorage.setItem(DRIVE_PREFS_KEY, JSON.stringify(next));
            } catch {
              // Ignore storage errors
            }
            return next;
          });
        }
        setCloudError('');
        setDriveError('');
      } else if (error) {
        const firebaseErr = error as { code?: string; message?: string };
        if (firebaseErr?.code === 'auth/unauthorized-domain') {
          setCloudError(
            `Google Sign-In is blocked on "${window.location.hostname}" because it is not listed under Firebase Authorized domains.`
          );
        } else if (
          firebaseErr?.code === 'auth/access-denied' ||
          firebaseErr?.code === 'auth/unauthorized-client'
        ) {
          setCloudError(
            'Access blocked: This project is in Google OAuth Testing mode. Open Google Cloud Audience below and click "Publish App" (or add the Gmail under Test users) so any Gmail can sign in.'
          );
        } else {
          setCloudError(
            firebaseErr?.message || 'Google Sign-In redirect failed. Please try again.'
          );
        }
      }
    });

    return () => {
      active = false;
      unsubAuth();
      unsubCapacitorAuth();
    };
  }, [isApkAuthBridge]);

  useEffect(() => {
    if (!cloudUser || !autoSyncEnabled) return;
    let cancelled = false;
    let detach: (() => void) | null = null;

    const startSync = async () => {
      try {
        const cloudHasData = await hasAnyCloudDepotData(cloudUser.uid);
        if (cancelled) return;
        const hasDirtyLocal = loadBooleanPref(DIRTY_CLOUD_SYNC_KEY, false);
        if ((!cloudHasData && hasLocalDepotData(appStateRef.current)) || hasDirtyLocal) {
          const pushResult = await pushAllLocalStateToCloudDetailed(
            cloudUser.uid,
            appStateRef.current
          );
          if (shouldClearDirtySyncFlag(pushResult.failedCount)) {
            try {
              localStorage.removeItem(DIRTY_CLOUD_SYNC_KEY);
            } catch {
              // Ignore
            }
          }
        }
      } catch {
        // Proceed with attaching listeners
      }
      if (cancelled) return;

      detach = attachDepotCloudListeners(cloudUser.uid, {
        onTransactions: (transactions) => {
          setCloudError('');
          setLastCloudSyncAtMs(Date.now());
          persistState(
            (prev) => ({
              ...prev,
              transactions: mergeCloudListPreservingLocal(
                prev.transactions,
                transactions,
                explicitlyDeletedIdsRef.current
              ),
            }),
            { fromCloud: true }
          );
        },
        onMembers: (members) => {
          setCloudError('');
          setLastCloudSyncAtMs(Date.now());
          persistState(
            (prev) => {
              const existingByCode = new Map(
                prev.members
                  .filter((m) => m.code && m.code.trim())
                  .map((m) => [m.code.trim().toLowerCase(), m])
              );
              const mergedMembers = mergeCloudListPreservingLocal(
                prev.members,
                members,
                explicitlyDeletedIdsRef.current,
                (localMatch, incoming) => ({
                  ...localMatch,
                  ...incoming,
                  market: incoming.market || localMatch.market || '',
                  role: incoming.role || localMatch.role || '',
                  joiningDate: incoming.joiningDate || localMatch.joiningDate || '',
                  zone: incoming.zone || incoming.depot || localMatch.zone || localMatch.depot || '',
                  active:
                    incoming.active ??
                    incoming.isActive ??
                    localMatch.active ??
                    localMatch.isActive ??
                    true,
                }),
                (prevById, incoming) =>
                  prevById.get(incoming.id) ||
                  (incoming.code ? existingByCode.get(incoming.code.trim().toLowerCase()) : undefined)
              );
              return { ...prev, members: mergedMembers };
            },
            { fromCloud: true }
          );
        },
        onTakaJoma: (memberTakaJoma) => {
          setCloudError('');
          setLastCloudSyncAtMs(Date.now());
          persistState(
            (prev) => ({
              ...prev,
              memberTakaJoma: mergeCloudListPreservingLocal(
                prev.memberTakaJoma,
                memberTakaJoma,
                explicitlyDeletedIdsRef.current
              ),
            }),
            { fromCloud: true }
          );
        },
        onMemberLocations: (items) => {
          setMemberLocations(items);
        },
        onMonthlySales: (monthlySales) => {
          setCloudError('');
          setLastCloudSyncAtMs(Date.now());
          persistState(
            (prev) => {
              const prevByCodeMonth = new Map(
                prev.monthlySales
                  .filter((s) => s.code && s.yearMonth)
                  .map((s) => [`${s.yearMonth}:${s.code.trim().toLowerCase()}`, s])
              );
              const mergedSales = mergeCloudListPreservingLocal(
                prev.monthlySales,
                monthlySales,
                explicitlyDeletedIdsRef.current,
                (localMatch, incoming) => ({
                  ...localMatch,
                  ...incoming,
                  designation: incoming.designation || localMatch.designation || '',
                  area: incoming.area || localMatch.area || '',
                  market: incoming.market || localMatch.market || '',
                  zone: incoming.zone || localMatch.zone || '',
                }),
                (prevById, incoming) =>
                  prevById.get(incoming.id) ||
                  (incoming.code
                    ? prevByCodeMonth.get(
                        `${incoming.yearMonth}:${incoming.code.trim().toLowerCase()}`
                      )
                    : undefined)
              );
              return { ...prev, monthlySales: mergedSales };
            },
            { fromCloud: true }
          );
        },
        onAppConfig: (docs) => {
          setLastCloudSyncAtMs(Date.now());
          const authDoc = docs.find((d) => d.id === 'admin_auth');
          const linkDoc = docs.find((d) => d.id === 'member_app_link');
          const payDoc = docs.find((d) => d.id === 'online_payment');
          const driveDoc = docs.find((d) => d.id === 'drive_backup');
          const sheetPrefsDoc = docs.find((d) => d.id === 'sheet_prefs');

          if (sheetPrefsDoc) {
            try {
              let changedLocalSheetPrefs = false;
              if (
                typeof sheetPrefsDoc.sheetAdjustmentsJson === 'string' &&
                sheetPrefsDoc.sheetAdjustmentsJson.trim()
              ) {
                const parsedAdj = JSON.parse(sheetPrefsDoc.sheetAdjustmentsJson) as Record<
                  string,
                  unknown
                >;
                if (parsedAdj && typeof parsedAdj === 'object') {
                  for (const [k, v] of Object.entries(parsedAdj)) {
                    if (
                      (k.startsWith('rangpur_depot_sheet_adj_v1:') ||
                        k.startsWith('rangpur_depot_weekly_ranges_v1:') ||
                        k.startsWith('rangpur_depot_national_forecast_v1:') ||
                        k.startsWith('rangpur_depot_report_mail_v1:') ||
                        k.startsWith('rangpur_depot_store_v1:')) &&
                      typeof v === 'string' &&
                      v.trim()
                    ) {
                      const prevRaw = localStorage.getItem(k);
                      if (prevRaw !== v) {
                        localStorage.setItem(k, v);
                        changedLocalSheetPrefs = true;
                      }
                    } else if (
                      k.startsWith('rangpur_depot_salary_col_label_v1:') &&
                      typeof v === 'string'
                    ) {
                      const cleanLabel = v.trim().slice(0, 32);
                      const prevLabel = (localStorage.getItem(k) || '').trim();
                      if (!cleanLabel || cleanLabel === 'Salary') {
                        if (prevLabel) {
                          localStorage.removeItem(k);
                          changedLocalSheetPrefs = true;
                        }
                      } else if (prevLabel !== cleanLabel) {
                        localStorage.setItem(k, cleanLabel);
                        changedLocalSheetPrefs = true;
                      }
                    }
                  }
                }
              }

              if (changedLocalSheetPrefs) {
                setSheetAdjResetNonce((n) => n + 1);
              }
            } catch {
              // Keep local sheet prefs untouched on malformed JSON
            }
          }

          if (driveDoc) {
            setDrivePrefs((prev) => {
              const cloudTime = Number(driveDoc.lastBackupAtMs) || 0;
              const shouldAdoptCloudMeta = cloudTime > (prev.lastBackupAtMs || 0);
              const next: DriveBackupPrefs = {
                ...prev,
                driveEmail:
                  prev.driveEmail ||
                  (typeof driveDoc.driveEmail === 'string' ? driveDoc.driveEmail : ''),
                lastFileId:
                  shouldAdoptCloudMeta && typeof driveDoc.driveFileId === 'string'
                    ? driveDoc.driveFileId
                    : prev.lastFileId ||
                      (typeof driveDoc.driveFileId === 'string' ? driveDoc.driveFileId : ''),
                lastBackupAtMs: shouldAdoptCloudMeta ? cloudTime : prev.lastBackupAtMs,
                lastBackupSummary:
                  shouldAdoptCloudMeta && typeof driveDoc.lastBackupSummary === 'string'
                    ? driveDoc.lastBackupSummary
                    : prev.lastBackupSummary,
              };
              try {
                localStorage.setItem(DRIVE_PREFS_KEY, JSON.stringify(next));
              } catch {
                // Ignore
              }
              return next;
            });
          }

          // Auto-register public live website URL into appConfig/member_app_link when empty
          // or still pointing to a temporary dev host / legacy repo (never overwrite with ais-dev-)
          const liveUrl = getLiveWebsiteBaseUrl();
          const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
          const isPublicWebHost =
            typeof window !== 'undefined' &&
            window.location.protocol === 'https:' &&
            hostname !== 'appassets.local' &&
            !hostname.startsWith('ais-dev-');
          const remoteLinkUrl =
            linkDoc && typeof linkDoc.downloadUrl === 'string' ? linkDoc.downloadUrl.trim() : '';
          const isLegacyOrTempUrl =
            !remoteLinkUrl ||
            remoteLinkUrl.includes('ais-dev-') ||
            remoteLinkUrl.includes('netaichandroroy-droid.github.io');
          if (
            isPublicWebHost &&
            autoLinkedUidRef.current !== cloudUser.uid &&
            isLegacyOrTempUrl
          ) {
            autoLinkedUidRef.current = cloudUser.uid;
            void writeCloudMemberAppLink(cloudUser.uid, liveUrl).catch(() => {
              // Non-blocking background auto-link
            });
          }

          persistState(
            (prev) => {
              let nextOnlinePayment = prev.onlinePaymentConfig;
              if (payDoc) {
                let parsedAccounts: OnlinePaymentAccount[] = prev.onlinePaymentConfig.accounts;
                if (typeof payDoc.accountsJson === 'string' && payDoc.accountsJson.trim()) {
                  try {
                    const rawList = JSON.parse(payDoc.accountsJson);
                    if (Array.isArray(rawList)) {
                      parsedAccounts = rawList;
                    }
                  } catch {
                    // Keep existing accounts if JSON is malformed
                  }
                }
                nextOnlinePayment = {
                  isOnlinePaymentEnabled:
                    typeof payDoc.onlinePaymentEnabled === 'boolean'
                      ? payDoc.onlinePaymentEnabled
                      : prev.onlinePaymentConfig.isOnlinePaymentEnabled,
                  accounts: parsedAccounts,
                };
              }

              return {
                ...prev,
                adminAuth:
                  authDoc &&
                  typeof authDoc.loginId === 'string' &&
                  typeof authDoc.passwordHash === 'string'
                    ? {
                        loginId: authDoc.loginId,
                        passwordHash: authDoc.passwordHash,
                        defaultPassword: Boolean(authDoc.defaultPassword),
                      }
                    : prev.adminAuth,
                memberAppDownloadUrl: remoteLinkUrl || prev.memberAppDownloadUrl || liveUrl,
                onlinePaymentConfig: nextOnlinePayment,
              };
            },
            { fromCloud: true }
          );
        },
        onError: (msg) => setCloudError(msg),
      });
    };

    void startSync();

    return () => {
      cancelled = true;
      if (detach) detach();
    };
  }, [cloudUser, autoSyncEnabled, cloudRefreshNonce, persistState]);

  // Cross-tab localStorage sync + foreground/online resume flush (never logs out or tears down live listeners)
  useEffect(() => {
    const handleStorageSync = (e: StorageEvent) => {
      if (e.key !== STORAGE_STATE_KEY || !e.newValue) return;
      try {
        const parsed = JSON.parse(e.newValue);
        setAppState((prev) => ({
          ...prev,
          ...parsed,
          onlinePaymentConfig: parsed.onlinePaymentConfig || prev.onlinePaymentConfig,
          adminAuth: {
            ...prev.adminAuth,
            ...(parsed.adminAuth || {}),
          },
        }));
      } catch {
        // Ignore malformed storage payload
      }
    };

    const handleResumeSync = () => {
      if (autoAppUpdateEnabled) {
        void handleCheckAppUpdate();
      }
      if (isMobileApk && autoSyncEnabled && cloudUserRef.current) {
        setCloudRefreshNonce((n) => n + 1);
      }
      if (autoSyncEnabled && cloudUserRef.current && loadBooleanPref(DIRTY_CLOUD_SYNC_KEY, false)) {
        void pushAllLocalStateToCloudDetailed(cloudUserRef.current.uid, appStateRef.current)
          .then((pushResult) => {
            if (shouldClearDirtySyncFlag(pushResult.failedCount)) {
              try {
                localStorage.removeItem(DIRTY_CLOUD_SYNC_KEY);
              } catch {
                // Ignore
              }
            }
            setLastCloudSyncAtMs(Date.now());
          })
          .catch(() => {});
      }
      if (drivePrefsRef.current.driveConnected && !getDriveAccessToken()) {
        void refreshDriveAccessTokenSilently(
          drivePrefsRef.current.driveEmail || cloudUserRef.current?.email || undefined
        ).then((fresh) => {
          if (fresh) {
            setDriveAccessToken(fresh);
          }
        });
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        handleResumeSync();
      }
    };

    window.addEventListener('storage', handleStorageSync);
    window.addEventListener('online', handleResumeSync);
    document.addEventListener('visibilitychange', handleVisibility);

    let appStateHandle: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          handleResumeSync();
        }
      }).then((h) => {
        appStateHandle = h;
      });
    }

    return () => {
      window.removeEventListener('storage', handleStorageSync);
      window.removeEventListener('online', handleResumeSync);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (appStateHandle) {
        void appStateHandle.remove().catch(() => {});
      }
    };
  }, [autoSyncEnabled, autoAppUpdateEnabled, handleCheckAppUpdate, isMobileApk]);

  // Calculations
  const netSummary = useMemo(
    () =>
      calculateDepotNetSummary(
        appState.members,
        appState.monthlySales,
        appState.memberTakaJoma,
        selectedMonth,
        reportScope
      ),
    [appState.members, appState.monthlySales, appState.memberTakaJoma, selectedMonth, reportScope]
  );

  const accountsBreakdown = useMemo(
    () => buildAccountsBreakdown(appState.transactions, appState.memberTakaJoma),
    [appState.transactions, appState.memberTakaJoma]
  );

  const pendingDepositItems = useMemo(
    () =>
      appState.memberTakaJoma
        .filter((d) => (d.approvalStatus || '').toUpperCase() === 'PENDING')
        .sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    [appState.memberTakaJoma]
  );

  const pendingDepositCount = pendingDepositItems.length;

  useEffect(() => {
    if (headerPopover === 'none') return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        headerPopoverRef.current &&
        !headerPopoverRef.current.contains(event.target as Node)
      ) {
        setHeaderPopover('none');
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setHeaderPopover('none');
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [headerPopover]);

  const urlInitializedRef = useRef(false);
  const skipNextPushRef = useRef(false);

  useEffect(() => {
    const state = {
      tab: activeTab,
      settingsSubPage,
      reportCategory,
      stockSubPage,
      accountSubPage,
    };
    if (!urlInitializedRef.current) {
      urlInitializedRef.current = true;
      syncBrowserUrl(state, 'replace');
      return;
    }
    if (skipNextPushRef.current) {
      skipNextPushRef.current = false;
      syncBrowserUrl(state, 'replace');
      return;
    }
    syncBrowserUrl(state, 'push');
  }, [activeTab, settingsSubPage, reportCategory, stockSubPage, accountSubPage]);

  useEffect(() => {
    const handlePopState = () => {
      const next = parseRouteFromLocation();
      skipNextPushRef.current = true;
      setIsSettingsPopupOpen(false);
      setIsReportsPopupOpen(false);
      setIsStockPopupOpen(false);
      setIsWeeklyPopupOpen(false);
      setIsAccountsPopupOpen(false);
      setActiveTab(next.tab || 'home');
      if (next.settingsSubPage) setSettingsSubPage(next.settingsSubPage);
      if (next.reportCategory) setReportCategory(next.reportCategory);
      if (next.stockSubPage) setStockSubPage(next.stockSubPage);
      if (next.accountSubPage) setAccountSubPage(next.accountSubPage);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleNavigate = useCallback(
    (
      tab: PortalTab,
      subPage?: SettingsSubPage,
      nextReportCategory?: ReportCategory,
      nextStockSubPage?: StockSubPage,
      nextAccountSubPage?: AccountSubPage
    ) => {
      if (tab === 'settings' && (!subPage || subPage === 'main')) {
        setIsReportsPopupOpen(false);
        setIsStockPopupOpen(false);
        setIsWeeklyPopupOpen(false);
        setIsAccountsPopupOpen(false);
        setIsSettingsPopupOpen(true);
        return;
      }
      if (tab === 'reports' && !nextReportCategory) {
        setIsSettingsPopupOpen(false);
        setIsStockPopupOpen(false);
        setIsWeeklyPopupOpen(false);
        setIsAccountsPopupOpen(false);
        setIsReportsPopupOpen(true);
        return;
      }
      if (tab === 'store' && !nextStockSubPage) {
        setIsSettingsPopupOpen(false);
        setIsReportsPopupOpen(false);
        setIsWeeklyPopupOpen(false);
        setIsAccountsPopupOpen(false);
        setIsStockPopupOpen(true);
        return;
      }
      if (tab === 'accounts' && !nextAccountSubPage) {
        setIsSettingsPopupOpen(false);
        setIsReportsPopupOpen(false);
        setIsStockPopupOpen(false);
        setIsWeeklyPopupOpen(false);
        setIsAccountsPopupOpen(true);
        return;
      }
      setIsSettingsPopupOpen(false);
      setIsReportsPopupOpen(false);
      setIsStockPopupOpen(false);
      setIsWeeklyPopupOpen(false);
      setIsAccountsPopupOpen(false);
      setActiveTab(tab);
      if (tab === 'settings') {
        setSettingsSubPage(subPage || 'member_list');
      }
      if (tab === 'reports' && nextReportCategory) {
        setReportCategory(nextReportCategory);
      }
      if (tab === 'store' && nextStockSubPage) {
        setStockSubPage(nextStockSubPage);
      }
      if (tab === 'accounts' && nextAccountSubPage) {
        setAccountSubPage(nextAccountSubPage);
      }
    },
    []
  );

  // Handlers
  const handleSaveMember = async (memberInput: Omit<Member, 'id'>, editingId?: string) => {
    const cleanCode = normalizeMemberCode(memberInput.code);
    const codeErr = validateMemberCode(cleanCode, appStateRef.current.members, {
      excludeMemberId: editingId,
      adminLoginId: appStateRef.current.adminAuth.loginId,
    });
    if (codeErr) {
      throw new Error(codeErr);
    }

    if (editingId) {
      const targetExisting = appStateRef.current.members.find((m) => m.id === editingId);
      const editLabel = targetExisting
        ? `${targetExisting.name || 'Member'}${targetExisting.code ? ` (Code: ${targetExisting.code})` : ''}`
        : memberInput.name || 'Member';
      await requestAdminDeleteConfirm(
        'Edit / Update Member',
        `Enter Admin permission password to save changes for ${editLabel}.`,
        async () => {
          let updatedMember: Member | undefined;
          let oldCodeLower = '';
          const updatedSalesRecords: MonthlySalesRecord[] = [];
          const updatedDeposits: MemberTakaJoma[] = [];

          persistState((prev) => {
            const existing = prev.members.find((m) => m.id === editingId);
            oldCodeLower = normalizeMemberCode(existing?.code).toLowerCase();
            const codeChanged = Boolean(oldCodeLower && oldCodeLower !== cleanCode.toLowerCase());

            const nextMembers = prev.members.map((m) => {
              if (m.id !== editingId) return m;
              const nextIsDefault =
                memberInput.isDefaultPassword !== undefined
                  ? memberInput.isDefaultPassword
                  : m.isDefaultPassword;
              const nextPasswordHash =
                memberInput.passwordHash !== undefined
                  ? memberInput.passwordHash
                  : nextIsDefault
                    ? ''
                    : m.passwordHash;
              updatedMember = {
                ...m,
                ...memberInput,
                code: cleanCode,
                passwordHash: nextPasswordHash,
                isDefaultPassword: nextIsDefault,
                id: m.id,
                createdAtMs: m.createdAtMs || Date.now(),
              };
              return updatedMember;
            });

            const nextSales = codeChanged
              ? prev.monthlySales.map((s) => {
                  if (normalizeMemberCode(s.code).toLowerCase() === oldCodeLower) {
                    const patched = { ...s, code: cleanCode, updatedAtMs: Date.now() };
                    updatedSalesRecords.push(patched);
                    return patched;
                  }
                  return s;
                })
              : prev.monthlySales;

            const nextDeposits = codeChanged
              ? prev.memberTakaJoma.map((d) => {
                  const matchesMember =
                    d.memberId === editingId ||
                    normalizeMemberCode(d.code).toLowerCase() === oldCodeLower;
                  if (matchesMember) {
                    const patched = { ...d, code: cleanCode };
                    updatedDeposits.push(patched);
                    return patched;
                  }
                  return d;
                })
              : prev.memberTakaJoma;

            return {
              ...prev,
              members: nextMembers,
              monthlySales: nextSales,
              memberTakaJoma: nextDeposits,
            };
          });

          if (cleanCode && updatedMember) {
            cascadeMemberCodeChange(oldCodeLower, updatedMember.name || memberInput.name, cleanCode);
          }

          const activeUid = cloudUserRef.current?.uid;
          if (activeUid && updatedMember) {
            const memberToSync = updatedMember;
            const salesToSync = [...updatedSalesRecords];
            const depsToSync = [...updatedDeposits];
            void (async () => {
              try {
                await writeCloudMember(activeUid, memberToSync);
                await Promise.allSettled([
                  ...salesToSync.map((rec) => writeCloudMonthlySales(activeUid, rec)),
                  ...depsToSync.map((dep) => writeCloudTakaJoma(activeUid, dep)),
                ]);
              } catch (err) {
                setCloudError(extractCloudErrorMessage(err, 'Saved locally; cloud sync failed.'));
              }
            })();
          }
          const updMsg = `${updatedMember?.name || memberInput.name || 'Member'} info has been updated.`;
          showPopup('Updated Successfully!', updMsg, 'edit');
          pushSmsNotification('Member Updated', updMsg, 'edit');
        }
      );
      return;
    }

    const newMember: Member = {
      ...memberInput,
      code: cleanCode,
      passwordHash: memberInput.passwordHash || '',
      isDefaultPassword:
        memberInput.isDefaultPassword ?? !(memberInput.passwordHash && memberInput.passwordHash.length > 0),
      id: `web_m_${Date.now()}`,
      createdAtMs: Date.now(),
    };
    persistState((prev) => ({ ...prev, members: [...prev.members, newMember] }));
    const activeUid = cloudUserRef.current?.uid;
    if (activeUid) {
      void (async () => {
        try {
          await writeCloudMember(activeUid, newMember);
        } catch (err) {
          setCloudError(extractCloudErrorMessage(err, 'Saved locally; cloud sync failed.'));
        }
      })();
    }
    const addedMsg = `${newMember.name || 'Member'}${newMember.code ? ` (${newMember.code})` : ''} saved successfully.`;
    showPopup('Member Added!', addedMsg, 'success');
    pushSmsNotification('Member Added', addedMsg, 'update');
  };

  const handleBulkSaveMembers = async (importedMembers: Array<Omit<Member, 'id'>>) => {
    const syncedById = new Map<string, Member>();
    let addedCount = 0;
    let replacedCount = 0;
    const now = Date.now();
    persistState((prev) => {
      const next = [...prev.members];
      importedMembers.forEach((item, idx) => {
        const existingIdx = findMatchingMemberIndex(next, item);
        if (existingIdx >= 0) {
          const existing = next[existingIdx];
          const updated = mergeMemberInPlace(existing, item, now);
          next[existingIdx] = updated;
          if (!syncedById.has(updated.id)) replacedCount += 1;
          syncedById.set(updated.id, updated);
        } else {
          const created: Member = {
            ...item,
            code: (item.code || '').trim(),
            name: (item.name || '').trim(),
            id: `web_m_${now}_${idx}`,
            createdAtMs: now + idx,
          };
          next.push(created);
          addedCount += 1;
          syncedById.set(created.id, created);
        }
      });
      return { ...prev, members: next };
    });

    const syncedList = Array.from(syncedById.values());
    const activeUid = cloudUserRef.current?.uid;
    if (activeUid && syncedList.length > 0) {
      void Promise.allSettled(
        syncedList.map((m) => writeCloudMember(activeUid, m))
      );
    }
    const importMsg = `${replacedCount} replaced, ${addedCount} added (previous records preserved).`;
    showPopup('Import Successful!', importMsg, 'success');
    pushSmsNotification('Members Uploaded', importMsg, 'upload');
  };

  const handleToggleMemberActive = async (id: string) => {
    const target = appStateRef.current.members.find((m) => m.id === id);
    if (!target) return;
    const willActivate = !(target.active ?? target.isActive ?? true);
    await requestAdminDeleteConfirm(
      willActivate ? 'Update Member Status' : 'Update Member Status',
      `Enter Admin permission password to ${willActivate ? 'activate' : 'deactivate'} ${target.name || 'this member'}.`,
      async () => {
        let updated: Member | undefined;
        persistState((prev) => ({
          ...prev,
          members: prev.members.map((m) => {
            if (m.id !== id) return m;
            const nextActive = !(m.active ?? m.isActive ?? true);
            updated = { ...m, active: nextActive, isActive: nextActive };
            return updated;
          }),
        }));
        const activeUid = cloudUserRef.current?.uid;
        if (activeUid && updated) {
          const memberToSync = updated;
          void (async () => {
            try {
              await writeCloudMember(activeUid, memberToSync);
            } catch (err) {
              setCloudError(extractCloudErrorMessage(err, 'Cloud member update failed.'));
            }
          })();
        }
        if (updated) {
          const msg = `${updated.name || 'Member'} marked as ${updated.active ? 'active' : 'inactive'}.`;
          showPopup(
            updated.active ? 'Member Activated!' : 'Member Deactivated!',
            msg,
            'edit'
          );
          pushSmsNotification('Member Status Updated', msg, 'update');
        }
      }
    );
  };

  const handleDeleteMember = async (id: string) => {
    const target = appStateRef.current.members.find((m) => m.id === id);
    const label = target
      ? `${target.name || 'Member'}${target.code ? ` (Code: ${target.code})` : ''}`
      : 'this member';
    await requestAdminDeleteConfirm(
      'Delete Member',
      `Are you sure you want to delete ${label}?`,
      async () => {
        markExplicitDelete([id]);
        persistState((prev) => ({
          ...prev,
          members: prev.members.filter((m) => m.id !== id),
        }));
        showPopup('Deleted Successfully!', `${label} has been deleted.`, 'delete');
        pushSmsNotification('Member Deleted', `${label} deleted successfully.`, 'delete');
        const activeUid = cloudUserRef.current?.uid;
        if (activeUid) {
          void (async () => {
            try {
              await deleteCloudMember(activeUid, id);
            } catch (err) {
              setCloudError(extractCloudErrorMessage(err, 'Cloud delete member failed.'));
            }
          })();
        }
      }
    );
  };

  const handleAddTransaction = async (txInput: Omit<HisabTransaction, 'id'>) => {
    const newTx: HisabTransaction = {
      ...txInput,
      id: `web_tx_${Date.now()}`,
      userId: txInput.userId || 'local_rafiqul',
      createdAtMs: Date.now(),
    };
    persistState((prev) => ({ ...prev, transactions: [newTx, ...prev.transactions] }));
    const txMsg = `${newTx.type === 'expense' ? 'Expense' : 'Income'} entry of ৳${(Number(newTx.amount) || 0).toLocaleString('en-IN')} added.`;
    showPopup('Submitted Successfully!', txMsg, 'success');
    pushSmsNotification('Transaction Added', txMsg, 'update');
    const activeUid = cloudUserRef.current?.uid;
    if (activeUid) {
      void (async () => {
        try {
          await writeCloudTransaction(activeUid, newTx);
        } catch (err) {
          setCloudError(extractCloudErrorMessage(err, 'Saved locally; cloud sync failed.'));
        }
      })();
    }
  };

  const handleDeleteTransaction = async (id: string) => {
    const target = appStateRef.current.transactions.find((t) => t.id === id);
    const amountLabel = target ? `৳${(Number(target.amount) || 0).toLocaleString('en-IN')}` : '';
    const desc = target
      ? `Delete ledger entry: ${target.category || target.note || 'Transaction'}${amountLabel ? ` (${amountLabel})` : ''}?`
      : 'Delete this ledger entry?';
    await requestAdminDeleteConfirm('Delete Ledger Entry', desc, async () => {
      markExplicitDelete([id]);
      persistState((prev) => ({
        ...prev,
        transactions: prev.transactions.filter((t) => t.id !== id),
      }));
      showPopup('Deleted Successfully!', 'Ledger entry removed.', 'delete');
      pushSmsNotification(
        'Transaction Deleted',
        `${target?.category || target?.note || 'Ledger entry'}${amountLabel ? ` (${amountLabel})` : ''} deleted.`,
        'delete'
      );
      const activeUid = cloudUserRef.current?.uid;
      if (activeUid) {
        void (async () => {
          try {
            await deleteCloudTransaction(activeUid, id);
          } catch (err) {
            setCloudError(extractCloudErrorMessage(err, 'Cloud transaction delete failed.'));
          }
        })();
      }
    });
  };

  const handleSubmitDeposit = async (depInput: Omit<MemberTakaJoma, 'id'>) => {
    const newDep: MemberTakaJoma = {
      ...depInput,
      id: `web_dep_${Date.now()}`,
    };
    const isApproved = (newDep.approvalStatus || '').toUpperCase() === 'APPROVED';
    const linkedTx = isApproved ? buildTransactionFromDeposit(newDep) : null;
    const validLinkedTx = linkedTx && linkedTx.amount > 0 ? linkedTx : null;

    persistState((prev) => ({
      ...prev,
      memberTakaJoma: [...prev.memberTakaJoma, newDep],
      transactions: validLinkedTx
        ? [validLinkedTx, ...prev.transactions.filter((t) => t.id !== validLinkedTx.id)]
        : prev.transactions,
    }));

    const activeCloudUser = cloudUserRef.current;
    if (activeCloudUser) {
      void (async () => {
        try {
          await writeCloudTakaJoma(activeCloudUser.uid, newDep);
          if (validLinkedTx) {
            await writeCloudTransaction(activeCloudUser.uid, validLinkedTx);
          }
        } catch (err) {
          setCloudError(extractCloudErrorMessage(err, 'Saved locally; cloud deposit failed.'));
        }
      })();
    }
    const depMsg = `${newDep.name || 'Deposit'} — ৳${(Number(newDep.amount) || 0).toLocaleString('en-IN')} submitted.`;
    showPopup('Submitted Successfully!', depMsg, 'success');
    pushSmsNotification('Deposit Submitted', depMsg, 'update');
  };

  const handleUpdateDepositStatus = async (id: string, nextStatus: TakaJomaStatus) => {
    const currentDep = appStateRef.current.memberTakaJoma.find((d) => d.id === id);
    const linkedTxId = `taka_joma_${id}`;
    const hadLinkedTx = appStateRef.current.transactions.some((t) => t.id === linkedTxId);
    const linkedTx =
      nextStatus === 'APPROVED' && currentDep
        ? buildTransactionFromDeposit({
            ...currentDep,
            approvalStatus: 'APPROVED',
            reviewedAtMs: Date.now(),
          })
        : null;
    const validLinkedTx = linkedTx && linkedTx.amount > 0 ? linkedTx : null;

    const executeStatusChange = async () => {
      if (nextStatus === 'REJECTED' && hadLinkedTx) {
        markExplicitDelete([linkedTxId]);
      }
      persistState((prev) => {
        const nextDeposits = prev.memberTakaJoma.map((d) =>
          d.id === id ? { ...d, approvalStatus: nextStatus, reviewedAtMs: Date.now() } : d
        );
        let nextTransactions = prev.transactions;
        if (nextStatus === 'APPROVED' && validLinkedTx) {
          nextTransactions = [
            validLinkedTx,
            ...prev.transactions.filter((t) => t.id !== linkedTxId),
          ];
        } else if (nextStatus === 'REJECTED') {
          nextTransactions = prev.transactions.filter((t) => t.id !== linkedTxId);
        }
        return {
          ...prev,
          memberTakaJoma: nextDeposits,
          transactions: nextTransactions,
        };
      });

      const statusMsg = `${currentDep?.name || 'Deposit'} marked as ${nextStatus.toLowerCase()}.`;
      showPopup(
        nextStatus === 'APPROVED'
          ? 'Approved!'
          : nextStatus === 'REJECTED'
            ? 'Rejected!'
            : 'Status Updated!',
        statusMsg,
        nextStatus === 'APPROVED' ? 'success' : nextStatus === 'REJECTED' ? 'delete' : 'edit'
      );
      pushSmsNotification(
        nextStatus === 'REJECTED' ? 'Deposit Rejected' : 'Deposit Status Updated',
        statusMsg,
        nextStatus === 'REJECTED' ? 'delete' : 'update'
      );
      const activeUid = cloudUserRef.current?.uid;
      if (activeUid) {
        void (async () => {
          try {
            await updateCloudTakaJomaStatus(activeUid, id, nextStatus);
            if (nextStatus === 'APPROVED' && validLinkedTx) {
              await writeCloudTransaction(activeUid, validLinkedTx);
            } else if (nextStatus === 'REJECTED' && hadLinkedTx) {
              await deleteCloudTransaction(activeUid, linkedTxId);
            }
          } catch (err) {
            setCloudError(extractCloudErrorMessage(err, 'Could not update deposit status in cloud.'));
          }
        })();
      }
    };

    const actionTitle =
      nextStatus === 'REJECTED'
        ? 'Reject Deposit'
        : nextStatus === 'APPROVED'
          ? 'Update Deposit Status (Approve)'
          : 'Update Deposit Status';
    const actionDesc =
      nextStatus === 'REJECTED' && hadLinkedTx
        ? `Rejecting ${currentDep?.name || 'this deposit'} (৳${(Number(currentDep?.amount) || 0).toLocaleString('en-IN')}) will remove its linked ledger income entry. Enter Admin permission password to confirm.`
        : `Enter Admin permission password to update ${currentDep?.name || 'this deposit'} (৳${(Number(currentDep?.amount) || 0).toLocaleString('en-IN')}) to ${nextStatus.toLowerCase()}.`;

    await requestAdminDeleteConfirm(actionTitle, actionDesc, executeStatusChange);
  };

  const handleUpdateDeposit = async (
    id: string,
    patch: {
      date?: string;
      code?: string;
      name?: string;
      bankName?: string;
      amount?: number;
      note?: string;
    }
  ) => {
    const existing = appStateRef.current.memberTakaJoma.find((d) => d.id === id);
    if (!existing) return;

    const nextCode = patch.code !== undefined ? patch.code.trim() : existing.code || '';
    const nextCodeKey = normalizeCodeKey(nextCode);
    const matchedMember = nextCodeKey
      ? appStateRef.current.members.find((m) => normalizeCodeKey(m.code) === nextCodeKey)
      : undefined;
    const matchedSale =
      !matchedMember && nextCodeKey
        ? appStateRef.current.monthlySales.find((s) => normalizeCodeKey(s.code) === nextCodeKey)
        : undefined;

    const nextName =
      matchedMember?.name ||
      matchedSale?.name ||
      (patch.name !== undefined ? patch.name.trim() : existing.name) ||
      existing.name;
    const nextDepot =
      matchedMember?.depot ||
      matchedMember?.zone ||
      matchedSale?.zone ||
      existing.depot ||
      'Rangpur Depot';
    const nextDesignation =
      matchedMember?.designation || matchedSale?.designation || existing.designation || '';
    const nextArea = matchedMember?.area || matchedSale?.area || existing.area || '';
    const nextMemberId = matchedMember?.id || (nextCodeKey ? 'admin_manual' : existing.memberId);

    const updatedDep: MemberTakaJoma = {
      ...existing,
      memberId: nextMemberId,
      code: matchedMember?.code || matchedSale?.code || nextCode,
      name: nextName,
      depot: nextDepot,
      designation: nextDesignation,
      area: nextArea,
      date: patch.date !== undefined ? patch.date.trim() || existing.date : existing.date,
      bankName:
        patch.bankName !== undefined
          ? patch.bankName.trim() || existing.bankName
          : existing.bankName,
      amount:
        patch.amount !== undefined && Number.isFinite(patch.amount)
          ? Math.max(0, patch.amount)
          : existing.amount,
      note: patch.note !== undefined ? patch.note.trim() : existing.note,
      reviewedAtMs: Date.now(),
    };

    const isApproved = (updatedDep.approvalStatus || 'APPROVED').toUpperCase() === 'APPROVED';
    const linkedTxId = `taka_joma_${id}`;
    const hadLinkedTx = appStateRef.current.transactions.some((t) => t.id === linkedTxId);
    const linkedTx = isApproved ? buildTransactionFromDeposit(updatedDep) : null;
    const validLinkedTx = linkedTx && linkedTx.amount > 0 ? linkedTx : null;

    const executeUpdate = async () => {
      if (hadLinkedTx && !validLinkedTx) {
        markExplicitDelete([linkedTxId]);
      }
      persistState((prev) => ({
        ...prev,
        memberTakaJoma: prev.memberTakaJoma.map((d) => (d.id === id ? updatedDep : d)),
        transactions: validLinkedTx
          ? prev.transactions.some((t) => t.id === linkedTxId)
            ? prev.transactions.map((t) => (t.id === linkedTxId ? validLinkedTx : t))
            : [validLinkedTx, ...prev.transactions]
          : prev.transactions.filter((t) => t.id !== linkedTxId),
      }));

      const updMsg = `${updatedDep.name || 'Deposit'} — ৳${(Number(updatedDep.amount) || 0).toLocaleString('en-IN')} updated.`;
      showPopup('Updated Successfully!', updMsg, 'edit');
      pushSmsNotification('Deposit Updated', updMsg, 'edit');
      const activeUid = cloudUserRef.current?.uid;
      if (activeUid) {
        void (async () => {
          try {
            await writeCloudTakaJoma(activeUid, updatedDep);
            if (validLinkedTx) {
              await writeCloudTransaction(activeUid, validLinkedTx);
            } else if (hadLinkedTx) {
              await deleteCloudTransaction(activeUid, linkedTxId).catch(() => {});
            }
          } catch (err) {
            setCloudError(
              extractCloudErrorMessage(err, 'Saved locally; cloud deposit update failed.')
            );
          }
        })();
      }
    };

    const editTitle =
      hadLinkedTx && !validLinkedTx ? 'Remove Linked Ledger Entry' : 'Edit / Update Deposit';
    const editDesc =
      hadLinkedTx && !validLinkedTx
        ? `Saving this edit for ${updatedDep.name || 'this deposit'} will remove its linked ledger income entry. Enter Admin permission password to confirm.`
        : `Enter Admin permission password to update ${updatedDep.name || 'this deposit'} (৳${(Number(updatedDep.amount) || 0).toLocaleString('en-IN')}).`;

    await requestAdminDeleteConfirm(editTitle, editDesc, executeUpdate);
  };

  const handleDeleteDeposit = async (id: string) => {
    const target = appStateRef.current.memberTakaJoma.find((d) => d.id === id);
    const amountLabel = target ? `৳${(Number(target.amount) || 0).toLocaleString('en-IN')}` : '';
    const desc = target
      ? `Delete deposit entry: ${target.name || 'Member'}${target.code ? ` (${target.code})` : ''}${amountLabel ? ` — ${amountLabel}` : ''}?`
      : 'Delete this deposit entry?';
    await requestAdminDeleteConfirm('Delete Deposit Entry', desc, async () => {
      const linkedTxId = `taka_joma_${id}`;
      const hadLinkedTx = appStateRef.current.transactions.some((t) => t.id === linkedTxId);
      markExplicitDelete(hadLinkedTx ? [id, linkedTxId] : [id]);
      persistState((prev) => ({
        ...prev,
        memberTakaJoma: prev.memberTakaJoma.filter((d) => d.id !== id),
        transactions: prev.transactions.filter((t) => t.id !== linkedTxId),
      }));
      showPopup('Deleted Successfully!', `${target?.name || 'Deposit'} entry deleted.`, 'delete');
      pushSmsNotification(
        'Deposit Deleted',
        `${target?.name || 'Deposit'}${amountLabel ? ` (${amountLabel})` : ''} deleted successfully.`,
        'delete'
      );
      const activeUid = cloudUserRef.current?.uid;
      if (activeUid) {
        void (async () => {
          try {
            await deleteCloudTakaJoma(activeUid, id);
            if (hadLinkedTx) {
              await deleteCloudTransaction(activeUid, linkedTxId);
            }
          } catch (err) {
            setCloudError(extractCloudErrorMessage(err, 'Cloud deposit delete failed.'));
          }
        })();
      }
    });
  };

  const handleSaveSalesRecord = async (record: MonthlySalesRecord) => {
    const existingMatchIdx = findMatchingSalesIndex(appStateRef.current.monthlySales, record);
    const isUpdate = existingMatchIdx >= 0;

    const executeSave = async () => {
      const now = Date.now();
      let finalRecord = record;
      persistState((prev) => {
        const idx = findMatchingSalesIndex(prev.monthlySales, record);
        const next = [...prev.monthlySales];
        if (idx >= 0) {
          finalRecord = mergeSalesInPlace(next[idx], record, now);
          next[idx] = finalRecord;
        } else {
          finalRecord = {
            ...record,
            createdAtMs: record.createdAtMs ?? now,
            updatedAtMs: now,
          };
          next.push(finalRecord);
        }
        return { ...prev, monthlySales: next };
      });
      const saveMsg = `${finalRecord.name || 'Sales record'} (${formatDisplayMonth(finalRecord.yearMonth)}) ${isUpdate ? 'updated' : 'saved'}.`;
      showPopup(
        isUpdate ? 'Updated Successfully!' : 'Saved Successfully!',
        saveMsg,
        isUpdate ? 'edit' : 'success'
      );
      if (isUpdate) {
        pushSmsNotification('Sales Updated', saveMsg, 'update');
      } else {
        pushSmsNotification('Sales Added', saveMsg, 'update');
      }
      const activeUid = cloudUserRef.current?.uid;
      if (activeUid) {
        const toSync = finalRecord;
        void (async () => {
          try {
            await writeCloudMonthlySales(activeUid, toSync);
          } catch (err) {
            setCloudError(extractCloudErrorMessage(err, 'Saved locally; cloud sales write failed.'));
          }
        })();
      }
    };

    if (isUpdate) {
      await requestAdminDeleteConfirm(
        'Update Sales Record',
        `Enter Admin permission password to update ${record.name || 'this sales row'} (${formatDisplayMonth(record.yearMonth)}).`,
        executeSave
      );
      return;
    }

    await executeSave();
  };

  const handleBulkSaveSales = async (
    records: MonthlySalesRecord[],
    _replaceMonth = false
  ) => {
    const now = Date.now();
    const syncedById = new Map<string, MonthlySalesRecord>();
    let addedCount = 0;
    let replacedCount = 0;

    // Always keep unrelated previous rows untouched, deduplicate by month + normalized code/name,
    // and replace matching rows in-place preserving their existing IDs so zero duplicates occur locally or in cloud.
    persistState((prev) => {
      const next = [...prev.monthlySales];
      for (const rec of records) {
        const idx = findMatchingSalesIndex(next, rec);
        if (idx >= 0) {
          const updated = mergeSalesInPlace(next[idx], rec, now);
          next[idx] = updated;
          if (!syncedById.has(updated.id)) replacedCount += 1;
          syncedById.set(updated.id, updated);
        } else {
          const created: MonthlySalesRecord = {
            ...rec,
            createdAtMs: rec.createdAtMs ?? now,
            updatedAtMs: now,
          };
          next.push(created);
          addedCount += 1;
          syncedById.set(created.id, created);
        }
      }
      return { ...prev, monthlySales: next };
    });

    const syncedList = Array.from(syncedById.values());
    const activeUid = cloudUserRef.current?.uid;
    if (activeUid && syncedList.length > 0) {
      void Promise.allSettled(
        syncedList.map((rec) => writeCloudMonthlySales(activeUid, rec))
      );
    }
    const salesImpMsg = `${replacedCount} replaced, ${addedCount} added (previous records preserved).`;
    showPopup('Sales Imported!', salesImpMsg, 'success');
    pushSmsNotification('Sales Uploaded', salesImpMsg, 'upload');
  };

  const handleClearSalesMonth = async (yearMonth: string) => {
    const targetIds = appStateRef.current.monthlySales
      .filter((s) => s.yearMonth === yearMonth)
      .map((s) => s.id);
    if (targetIds.length === 0) return;

    await requestAdminDeleteConfirm(
      'Clear Monthly Sales',
      `Delete all ${targetIds.length} sales records for ${formatDisplayMonth(yearMonth)}?`,
      async () => {
        markExplicitDelete(targetIds);
        persistState((prev) => ({
          ...prev,
          monthlySales: prev.monthlySales.filter((s) => s.yearMonth !== yearMonth),
        }));
        showPopup(
          'Deleted Successfully!',
          `Cleared ${targetIds.length} sales records for ${formatDisplayMonth(yearMonth)}.`,
          'delete'
        );
        pushSmsNotification(
          'Monthly Sales Cleared',
          `Deleted ${targetIds.length} sales records for ${formatDisplayMonth(yearMonth)}.`,
          'delete'
        );
        const activeUid = cloudUserRef.current?.uid;
        if (activeUid) {
          void Promise.allSettled(
            targetIds.map((id) => deleteCloudMonthlySales(activeUid, id))
          ).then((results) => {
            const firstErr = results.find((r) => r.status === 'rejected');
            if (firstErr && firstErr.status === 'rejected') {
              setCloudError(
                extractCloudErrorMessage(firstErr.reason, 'Cloud sales delete failed.')
              );
            }
          });
        }
      }
    );
  };

  const handleDeleteSalesRecord = async (id: string) => {
    const target = appStateRef.current.monthlySales.find((s) => s.id === id);
    const desc = target
      ? `Delete sales row: ${target.name || 'Employee'}${target.code ? ` (${target.code})` : ''} — ${formatDisplayMonth(target.yearMonth)}?`
      : 'Delete this monthly sales record?';
    await requestAdminDeleteConfirm('Delete Sales Row', desc, async () => {
      markExplicitDelete([id]);
      persistState((prev) => ({
        ...prev,
        monthlySales: prev.monthlySales.filter((s) => s.id !== id),
      }));
      showPopup('Deleted Successfully!', `${target?.name || 'Sales row'} deleted.`, 'delete');
      pushSmsNotification(
        'Sales Row Deleted',
        `${target?.name || 'Sales row'} (${formatDisplayMonth(target?.yearMonth || '')}) deleted.`,
        'delete'
      );
      const activeUid = cloudUserRef.current?.uid;
      if (activeUid) {
        void (async () => {
          try {
            await deleteCloudMonthlySales(activeUid, id);
          } catch (err) {
            setCloudError(extractCloudErrorMessage(err, 'Cloud sales delete failed.'));
          }
        })();
      }
    });
  };

  const handleUpdatePreferredCloudEmail = useCallback((email: string) => {
    const clean = email.trim();
    setPreferredCloudEmail(clean);
    try {
      if (clean) {
        localStorage.setItem(CLOUD_EMAIL_HINT_KEY, clean);
      } else {
        localStorage.removeItem(CLOUD_EMAIL_HINT_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleGoogleSignIn = async (overrideHintEmail?: string) => {
    setCloudError('');
    setCloudBusy(true);
    try {
      const hint =
        overrideHintEmail !== undefined
          ? overrideHintEmail
          : preferredCloudEmail || undefined;
      const user = await signInWithGoogleCloud(
        appState.memberAppDownloadUrl,
        hint,
        WORKSPACE_SCOPES,
        true
      );
      if (user) {
        setCloudUser(user);
        let token = getDriveAccessToken();
        if (!token) {
          token = await refreshDriveAccessTokenSilently(user.email || hint || undefined).catch(
            () => null
          );
        }
        setDriveAccessToken(token);
        if (token) {
          driveInitialCheckedRef.current = false;
          setDrivePrefs((prev) => {
            const next: DriveBackupPrefs = {
              ...prev,
              driveConnected: true,
              autoBackupEnabled: prev.autoBackupEnabled !== false,
              driveEmail: user.email || prev.driveEmail,
            };
            try {
              localStorage.setItem(DRIVE_PREFS_KEY, JSON.stringify(next));
            } catch {
              // Ignore storage errors
            }
            return next;
          });
        }
      }
    } catch (err: unknown) {
      const firebaseErr = err as { code?: string; message?: string };
      if (firebaseErr?.code === 'auth/unauthorized-domain') {
        setCloudError(
          `Google Sign-In is blocked on "${window.location.hostname}" because it is not listed under Firebase Authorized domains.`
        );
      } else if (firebaseErr?.code === 'auth/network-request-failed') {
        setCloudError(
          'Network connection failed while contacting Google Sign-In. Check your internet and try again.'
        );
      } else {
        setCloudError(
          firebaseErr?.message || 'Google Sign-In failed. You can still use local mode & JSON Backup.'
        );
      }
    } finally {
      setCloudBusy(false);
    }
  };

  const handleUpdateDrivePrefs = useCallback((patch: Partial<DriveBackupPrefs>) => {
    setDrivePrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(DRIVE_PREFS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const ensureValidDriveToken = useCallback(async (): Promise<string | null> => {
    const cached = getDriveAccessToken();
    if (cached) return cached;
    const refreshed = await refreshDriveAccessTokenSilently(
      drivePrefsRef.current.driveEmail || cloudUserRef.current?.email || undefined
    );
    if (refreshed) {
      setDriveAccessToken(refreshed);
    }
    return refreshed;
  }, []);

  // Keep Google Drive session warm across page reloads until explicit Disconnect
  useEffect(() => {
    if (!drivePrefs.driveConnected || driveAccessToken) return;
    void ensureValidDriveToken();
  }, [drivePrefs.driveConnected, driveAccessToken, cloudUser?.email, ensureValidDriveToken]);

  const handleApplyDriveRestore = useCallback(
    async (payload: DriveBackupPayload) => {
      const nextTransactions: HisabTransaction[] | undefined = Array.isArray(payload.transactions)
        ? payload.transactions
        : undefined;
      const nextMembers: Member[] | undefined = Array.isArray(payload.members)
        ? payload.members
        : undefined;
      const nextDeposits: MemberTakaJoma[] | undefined = Array.isArray(payload.memberTakaJoma)
        ? payload.memberTakaJoma
        : undefined;
      const nextSales: MonthlySalesRecord[] | undefined = Array.isArray(payload.monthlySales)
        ? payload.monthlySales
        : undefined;
      const nextPayConfig: OnlinePaymentConfig | undefined = payload.onlinePaymentConfig;

      const restoredSnapshot: DepotAppState = {
        ...appStateRef.current,
        transactions: nextTransactions || appStateRef.current.transactions,
        members: nextMembers || appStateRef.current.members,
        memberTakaJoma: nextDeposits || appStateRef.current.memberTakaJoma,
        monthlySales: nextSales || appStateRef.current.monthlySales,
        onlinePaymentConfig: nextPayConfig || appStateRef.current.onlinePaymentConfig,
        memberAppDownloadUrl:
          payload.memberAppDownloadUrl || appStateRef.current.memberAppDownloadUrl,
      };
      lastDriveFingerprintRef.current = computeDepotDataFingerprint(restoredSnapshot);

      const restoredIds = [
        ...(nextTransactions || []).map((x) => x.id),
        ...(nextMembers || []).map((x) => x.id),
        ...(nextDeposits || []).map((x) => x.id),
        ...(nextSales || []).map((x) => x.id),
      ];
      if (restoredIds.length > 0 && explicitlyDeletedIdsRef.current.size > 0) {
        let removedAny = false;
        for (const id of restoredIds) {
          if (explicitlyDeletedIdsRef.current.delete(id)) removedAny = true;
        }
        if (removedAny) {
          try {
            localStorage.setItem(
              EXPLICIT_DELETED_IDS_KEY,
              JSON.stringify(Array.from(explicitlyDeletedIdsRef.current).slice(-500))
            );
          } catch {
            // Ignore storage quota errors
          }
        }
      }

      if (payload.sheetAdjustments && typeof payload.sheetAdjustments === 'object') {
        isRestoringDriveRef.current = true;
        try {
          for (const [k, v] of Object.entries(payload.sheetAdjustments)) {
            if (
              k.startsWith('rangpur_depot_salary_col_label_v1:') &&
              typeof v === 'string'
            ) {
              const cleanLabel = v.trim().slice(0, 32);
              if (!cleanLabel || cleanLabel === 'Salary') {
                localStorage.removeItem(k);
              } else {
                localStorage.setItem(k, cleanLabel);
              }
            } else if (isBackupableLocalStorageKey(k) && typeof v === 'string') {
              localStorage.setItem(k, v);
            }
          }
          window.dispatchEvent(new CustomEvent('rangpur_depot_account_codes_updated'));
          window.dispatchEvent(new CustomEvent('rangpur_depot_salary_records_updated'));
          window.dispatchEvent(new CustomEvent('rangpur-depot-product-prices-updated'));
          window.dispatchEvent(new CustomEvent('rangpur-depot-mpo-returns-updated'));
        } catch {
          // Ignore storage quota errors
        } finally {
          isRestoringDriveRef.current = false;
        }
      }
      if (typeof payload.salaryColLabel === 'string') {
        try {
          localStorage.removeItem('rangpur_depot_salary_col_label_v1');
        } catch {
          // Ignore storage errors
        }
      }
      if (payload.sheetAdjustments || typeof payload.salaryColLabel === 'string') {
        setSheetAdjResetNonce((n) => n + 1);
      }

      persistState(() => restoredSnapshot);

      const activeCloud = cloudUserRef.current;
      if (activeCloud) {
        const runInBatches = async <T,>(items: T[], fn: (item: T) => Promise<void>) => {
          const batchSize = 10;
          for (let i = 0; i < items.length; i += batchSize) {
            await Promise.all(items.slice(i, i + batchSize).map((item) => fn(item).catch(() => {})));
          }
        };
        if (nextMembers) {
          await runInBatches(nextMembers, (m) => writeCloudMember(activeCloud.uid, m));
        }
        if (nextTransactions) {
          await runInBatches(nextTransactions, (tx) => writeCloudTransaction(activeCloud.uid, tx));
        }
        if (nextDeposits) {
          await runInBatches(nextDeposits, (d) => writeCloudTakaJoma(activeCloud.uid, d));
        }
        if (nextSales) {
          await runInBatches(nextSales, (s) => writeCloudMonthlySales(activeCloud.uid, s));
        }
        if (nextPayConfig) {
          await writeCloudOnlinePaymentConfig(activeCloud.uid, nextPayConfig).catch(() => {});
        }
        await writeCloudSheetPrefs(activeCloud.uid, readLocalSheetPrefs()).catch(() => {});
      }
    },
    [persistState]
  );

  const handleRestorePreResetBackup = useCallback(async (): Promise<string> => {
    try {
      const raw = localStorage.getItem(PRE_RESET_BACKUP_KEY);
      if (!raw) {
        return 'No pre-reset safety backup found on this browser.';
      }
      const parsed = JSON.parse(raw) as DriveBackupPayload & {
        sheetAdjustments?: Record<string, string>;
      };
      if (parsed.sheetAdjustments && typeof parsed.sheetAdjustments === 'object') {
        Object.entries(parsed.sheetAdjustments).forEach(([k, v]) => {
          if (
            (k.startsWith('rangpur_depot_sheet_adj_v1:') ||
              k.startsWith('rangpur_depot_weekly_ranges_v1:') ||
              k.startsWith('rangpur_depot_national_forecast_v1:') ||
              k.startsWith('rangpur_depot_report_mail_v1:') ||
              k.startsWith('rangpur_depot_store_v1:')) &&
            typeof v === 'string'
          ) {
            try {
              localStorage.setItem(k, v);
            } catch {
              // Ignore storage quota errors
            }
          } else if (
            k.startsWith('rangpur_depot_salary_col_label_v1:') &&
            typeof v === 'string'
          ) {
            try {
              const cleanLabel = v.trim().slice(0, 32);
              if (!cleanLabel || cleanLabel === 'Salary') {
                localStorage.removeItem(k);
              } else {
                localStorage.setItem(k, cleanLabel);
              }
            } catch {
              // Ignore storage quota errors
            }
          }
        });
        setSheetAdjResetNonce((n) => n + 1);
      }
      await handleApplyDriveRestore(parsed);
      const msg = `Restored pre-reset backup (${Array.isArray(parsed.members) ? parsed.members.length : 0} members · ${
        Array.isArray(parsed.memberTakaJoma) ? parsed.memberTakaJoma.length : 0
      } deposits · ${Array.isArray(parsed.monthlySales) ? parsed.monthlySales.length : 0} sales).`;
      showPopup('Backup Restored!', msg, 'success', 2600);
      pushSmsNotification('Backup Restored', msg, 'update');
      return msg;
    } catch {
      showPopup('Restore Failed', 'Could not read the pre-reset backup snapshot.', 'error');
      return 'Could not read the pre-reset backup snapshot.';
    }
  }, [handleApplyDriveRestore, showPopup]);

  // Track edits across all localStorage modules (Salary, TA/DA, Incentive, MPO Returns, Prices, Stock, etc.)
  // so Google Drive auto-sync immediately backs up any change everywhere in the app.
  useEffect(() => {
    const bumpIfActive = () => {
      if (isRestoringDriveRef.current) return;
      setDriveLocalVersion((v) => v + 1);
    };
    const handleStorage = (e: StorageEvent) => {
      if (!e.key || isBackupableLocalStorageKey(e.key)) {
        bumpIfActive();
      }
    };
    const handleOnline = () => {
      lastDriveFingerprintRef.current = '';
      bumpIfActive();
    };
    window.addEventListener('rangpur_depot_salary_records_updated', bumpIfActive);
    window.addEventListener('rangpur_depot_account_codes_updated', bumpIfActive);
    window.addEventListener('rangpur-depot-product-prices-updated', bumpIfActive);
    window.addEventListener('rangpur-depot-mpo-returns-updated', bumpIfActive);
    window.addEventListener('storage', handleStorage);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('rangpur_depot_salary_records_updated', bumpIfActive);
      window.removeEventListener('rangpur_depot_account_codes_updated', bumpIfActive);
      window.removeEventListener('rangpur-depot-product-prices-updated', bumpIfActive);
      window.removeEventListener('rangpur-depot-mpo-returns-updated', bumpIfActive);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  // Automatic two-way / continuous Google Drive Storage Sync when Drive login is active
  useEffect(() => {
    if (!drivePrefs.driveConnected || drivePrefs.autoBackupEnabled === false) return;

    const currentFingerprint = computeDepotDataFingerprint(appState);
    if (driveInitialCheckedRef.current && currentFingerprint === lastDriveFingerprintRef.current) {
      return;
    }

    let cancelled = false;
    const delayMs = driveInitialCheckedRef.current ? 2500 : 500;

    const timer = setTimeout(async () => {
      if (cancelled) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      let token = await ensureValidDriveToken();
      if (!token || cancelled) return;

      const runWithRetry = async <T,>(task: (activeToken: string) => Promise<T>): Promise<T> => {
        try {
          return await task(token as string);
        } catch (err) {
          if (err instanceof DriveAuthExpiredError) {
            clearDriveAccessToken();
            setDriveAccessToken(null);
            const nextToken = await refreshDriveAccessTokenSilently(
              drivePrefsRef.current.driveEmail || cloudUserRef.current?.email || undefined
            );
            if (nextToken) {
              token = nextToken;
              setDriveAccessToken(nextToken);
              return await task(nextToken);
            }
          }
          throw err;
        }
      };

      setDriveSyncing(true);
      try {
        let targetFileId = drivePrefsRef.current.lastFileId || '';
        let targetFileName = drivePrefsRef.current.lastFileName || DRIVE_PRIMARY_FILE_NAME;

        if (!driveInitialCheckedRef.current) {
          driveInitialCheckedRef.current = true;
          const files = await runWithRetry((t) => listDepotDriveBackups(t));
          if (cancelled) return;

          const matchedFile =
            files.find((f) => f.id === targetFileId) ||
            files.find((f) => f.name === DRIVE_PRIMARY_FILE_NAME) ||
            files[0] ||
            null;

          if (matchedFile) {
            targetFileId = matchedFile.id;
            targetFileName = matchedFile.name;

            const payload = await runWithRetry((t) =>
              downloadDepotBackupFromDrive(t, matchedFile.id)
            );
            if (cancelled) return;

            const remoteMembers = Array.isArray(payload.members) ? payload.members.length : 0;
            const remoteTx = Array.isArray(payload.transactions) ? payload.transactions.length : 0;
            const remoteDeposits = Array.isArray(payload.memberTakaJoma)
              ? payload.memberTakaJoma.length
              : 0;
            const remoteSales = Array.isArray(payload.monthlySales) ? payload.monthlySales.length : 0;

            if (!hasLocalDepotData(appStateRef.current)) {
              await handleApplyDriveRestore(payload);
              const restoredSummary = `${remoteMembers} members · ${remoteTx} ledger · ${remoteDeposits} deposits · ${remoteSales} sales`;
              handleUpdateDrivePrefs({
                driveConnected: true,
                autoBackupEnabled: true,
                lastFileId: matchedFile.id,
                lastFileName: matchedFile.name,
                lastBackupAtMs: Date.now(),
                lastBackupSummary: restoredSummary,
              });
              setDriveError('');
              return;
            }

            const local = appStateRef.current;
            const driveHasMoreData =
              remoteDeposits > local.memberTakaJoma.length ||
              remoteSales > local.monthlySales.length ||
              remoteTx > local.transactions.length ||
              remoteMembers > local.members.length;

            if (driveHasMoreData) {
              // Protect existing Drive backup from being silently overwritten by reset/smaller local data
              lastDriveFingerprintRef.current = currentFingerprint;
              handleUpdateDrivePrefs({
                driveConnected: true,
                lastFileId: matchedFile.id,
                lastFileName: matchedFile.name,
              });
              setDriveError(
                `Protected Google Drive backup "${matchedFile.name}" (${remoteMembers} members · ${remoteDeposits} deposits · ${remoteSales} sales · ${remoteTx} ledger). Auto-overwrite paused because Drive has more records than this device — open Settings → Google Drive Storage to Restore.`
              );
              return;
            }
          }
        }

        const latestState = appStateRef.current;
        if (!hasLocalDepotData(latestState)) return;

        const emailForMeta =
          drivePrefsRef.current.driveEmail || cloudUserRef.current?.email || '';
        const saved = await runWithRetry((t) =>
          saveDepotBackupToDrive(t, latestState, {
            existingFileId: targetFileId || undefined,
            fileName: targetFileName || DRIVE_PRIMARY_FILE_NAME,
            userEmail: emailForMeta,
          })
        );
        if (cancelled) return;

        const nowMs = Date.now();
        const summary = formatDriveSummaryText(latestState);
        lastDriveFingerprintRef.current = computeDepotDataFingerprint(latestState);
        handleUpdateDrivePrefs({
          driveConnected: true,
          autoBackupEnabled: true,
          lastFileId: saved.id,
          lastFileName: saved.name,
          lastBackupAtMs: nowMs,
          lastBackupSummary: summary,
          driveEmail: emailForMeta,
        });
        setDriveError('');

        if (cloudUserRef.current) {
          void writeCloudDriveBackupMeta(cloudUserRef.current.uid, {
            driveConnected: true,
            driveEmail: emailForMeta,
            driveFileId: saved.id,
            driveAutoBackupEnabled: true,
            lastBackupAtMs: nowMs,
            lastBackupSummary: summary,
          }).catch(() => {});
        }
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          // Keep driveConnected=true (never auto-logout); just keep token cleared until silent/manual refresh
          clearDriveAccessToken();
          setDriveAccessToken(null);
        }
      } finally {
        if (!cancelled) {
          setDriveSyncing(false);
        }
      }
    }, delayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    drivePrefs.driveConnected,
    drivePrefs.autoBackupEnabled,
    driveAccessToken,
    driveLocalVersion,
    sheetAdjResetNonce,
    appState.transactions,
    appState.members,
    appState.memberTakaJoma,
    appState.monthlySales,
    appState.onlinePaymentConfig,
    appState.memberAppDownloadUrl,
    ensureValidDriveToken,
    handleApplyDriveRestore,
    handleUpdateDrivePrefs,
  ]);

  const handleConnectDrive = async (overrideHintEmail?: string) => {
    setDriveError('');
    setDriveBusy(true);
    try {
      const hint =
        overrideHintEmail !== undefined
          ? overrideHintEmail
          : preferredCloudEmail || undefined;
      const result = await connectGoogleDriveOAuth(appState.memberAppDownloadUrl, hint);
      if (result) {
        const emailForMeta =
          result.driveEmail || result.user.email || hint || preferredCloudEmail || '';
        setCloudUser(result.user);
        setDriveAccessToken(result.accessToken);
        driveInitialCheckedRef.current = false;

        // Immediately enable auto-sync and run a full backup/restore right on login
        handleUpdateDrivePrefs({
          driveConnected: true,
          autoBackupEnabled: true,
          driveEmail: emailForMeta,
        });

        setDriveSyncing(true);
        try {
          const files = await listDepotDriveBackups(result.accessToken);
          let targetFileId = drivePrefsRef.current.lastFileId || '';
          let targetFileName = drivePrefsRef.current.lastFileName || DRIVE_PRIMARY_FILE_NAME;

          const matchedFile =
            files.find((f) => f.id === targetFileId) ||
            files.find((f) => f.name === DRIVE_PRIMARY_FILE_NAME) ||
            files[0] ||
            null;

          const latestState = appStateRef.current;
          const localHasData = hasLocalDepotData(latestState);

          if (matchedFile) {
            targetFileId = matchedFile.id;
            targetFileName = matchedFile.name;

            if (!localHasData) {
              const payload = await downloadDepotBackupFromDrive(result.accessToken, matchedFile.id);
              await handleApplyDriveRestore(payload);
              const restoredSummary = formatDriveSummaryText(appStateRef.current);
              const nowMs = Date.now();
              lastDriveFingerprintRef.current = computeDepotDataFingerprint(appStateRef.current);
              driveInitialCheckedRef.current = true;
              handleUpdateDrivePrefs({
                driveConnected: true,
                autoBackupEnabled: true,
                lastFileId: matchedFile.id,
                lastFileName: matchedFile.name,
                lastBackupAtMs: nowMs,
                lastBackupSummary: restoredSummary,
                driveEmail: emailForMeta,
              });
              showPopup(
                'Google Drive Restored!',
                `Auto-sync enabled & all data restored (${restoredSummary}).`,
                'success',
                3000
              );
              return;
            }
          }

          if (localHasData) {
            const saved = await saveDepotBackupToDrive(result.accessToken, latestState, {
              existingFileId: targetFileId || undefined,
              fileName: targetFileName || DRIVE_PRIMARY_FILE_NAME,
              userEmail: emailForMeta,
            });
            const nowMs = Date.now();
            const summary = formatDriveSummaryText(latestState);
            lastDriveFingerprintRef.current = computeDepotDataFingerprint(latestState);
            driveInitialCheckedRef.current = true;
            handleUpdateDrivePrefs({
              driveConnected: true,
              autoBackupEnabled: true,
              lastFileId: saved.id,
              lastFileName: saved.name,
              lastBackupAtMs: nowMs,
              lastBackupSummary: summary,
              driveEmail: emailForMeta,
            });
            void writeCloudDriveBackupMeta(result.user.uid, {
              driveConnected: true,
              driveEmail: emailForMeta,
              driveFileId: saved.id,
              driveAutoBackupEnabled: true,
              lastBackupAtMs: nowMs,
              lastBackupSummary: summary,
            }).catch(() => {});
            showPopup(
              'Google Drive Backed Up!',
              `All data backed up & auto-sync is ON (${summary}).`,
              'success',
              3200
            );
          } else {
            driveInitialCheckedRef.current = true;
          }
        } catch (backupErr) {
          const msg = backupErr instanceof Error ? backupErr.message : '';
          if (msg) {
            setDriveError(`Connected, but initial backup could not finish: ${msg}`);
          }
        } finally {
          setDriveSyncing(false);
        }
      }
    } catch (err: unknown) {
      const firebaseErr = err as { code?: string; message?: string };
      if (firebaseErr?.code === 'auth/unauthorized-domain') {
        setDriveError(
          `Google Sign-In is blocked on "${window.location.hostname}" because it is not listed under Firebase Authorized domains.`
        );
      } else if (firebaseErr?.code === 'auth/network-request-failed') {
        setDriveError(
          'Network connection failed while connecting Google Drive. Check your internet and try again.'
        );
      } else {
        setDriveError(
          firebaseErr?.message || 'Could not connect Google Drive. Please try again.'
        );
      }
    } finally {
      setDriveBusy(false);
    }
  };

  const handleDisconnectDrive = useCallback(() => {
    driveInitialCheckedRef.current = false;
    lastDriveFingerprintRef.current = '';
    clearDriveAccessToken();
    setDriveAccessToken(null);
    setDriveError('');
    handleUpdateDrivePrefs({
      driveConnected: false,
    });
    if (cloudUserRef.current) {
      void writeCloudDriveBackupMeta(cloudUserRef.current.uid, {
        driveConnected: false,
        driveEmail: drivePrefsRef.current.driveEmail || '',
        driveFileId: drivePrefsRef.current.lastFileId || '',
        driveAutoBackupEnabled: false,
        lastBackupAtMs: drivePrefsRef.current.lastBackupAtMs || 0,
        lastBackupSummary: drivePrefsRef.current.lastBackupSummary || '',
      }).catch(() => {});
    }
  }, [handleUpdateDrivePrefs]);

  const handleSyncDriveMetaToCloud = async (meta: {
    driveConnected: boolean;
    driveEmail: string;
    driveFileId: string;
    lastBackupAtMs: number;
    lastBackupSummary: string;
  }) => {
    if (!cloudUser) return;
    await writeCloudDriveBackupMeta(cloudUser.uid, {
      ...meta,
      driveAutoBackupEnabled: drivePrefsRef.current.autoBackupEnabled !== false,
    });
  };

  const handlePushLocalToCloud = async (): Promise<number> => {
    if (!cloudUser) return 0;
    setCloudError('');
    setCloudBusy(true);
    try {
      const { syncedCount, failedCount } = await pushAllLocalStateToCloudDetailed(
        cloudUser.uid,
        appState
      );
      if (shouldClearDirtySyncFlag(failedCount)) {
        try {
          localStorage.removeItem(DIRTY_CLOUD_SYNC_KEY);
        } catch {
          // Ignore
        }
      } else {
        setCloudError(
          `${syncedCount} synced; ${failedCount} record(s) stayed safe locally and will retry automatically.`
        );
      }
      setCloudRefreshNonce((n) => n + 1);
      return syncedCount;
    } catch (err) {
      setCloudError(extractCloudErrorMessage(err, 'Failed to push local data to Google Cloud.'));
      return 0;
    } finally {
      setCloudBusy(false);
    }
  };

  const handleGoogleSignOut = async () => {
    driveInitialCheckedRef.current = false;
    lastDriveFingerprintRef.current = '';
    await signOutGoogleCloud();
    clearDriveAccessToken();
    setDriveAccessToken(null);
    setCloudUser(null);
    setCloudError('');
    setDriveError('');
    handleUpdateDrivePrefs({
      driveConnected: false,
    });
  };

  const handleImportBackupJson = async (file: File) => {
    setCloudError('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const now = Date.now();
      const syncedMembers = new Map<string, Member>();
      const syncedTxs = new Map<string, HisabTransaction>();
      const syncedDeps = new Map<string, MemberTakaJoma>();
      const syncedSales = new Map<string, MonthlySalesRecord>();
      let payConfigToSync: OnlinePaymentConfig | undefined;

      const mergeTxList = (existing: HisabTransaction[], incoming: HisabTransaction[]) => {
        const next = [...existing];
        for (const tx of incoming) {
          if (!tx || typeof tx !== 'object') continue;
          const idx = findMatchingTxIndex(next, tx);
          if (idx >= 0) {
            const merged = { ...next[idx], ...tx, id: next[idx].id };
            next[idx] = merged;
            syncedTxs.set(merged.id, merged);
          } else {
            next.push(tx);
            syncedTxs.set(tx.id, tx);
          }
        }
        return next;
      };

      if (Array.isArray(parsed)) {
        persistState((prev) => ({
          ...prev,
          transactions: mergeTxList(prev.transactions, parsed),
        }));
      } else if (parsed && typeof parsed === 'object') {
        const incTxs: HisabTransaction[] = Array.isArray(parsed.transactions)
          ? parsed.transactions
          : [];
        const incMembers: Member[] = Array.isArray(parsed.members) ? parsed.members : [];
        const incDeps: MemberTakaJoma[] = Array.isArray(parsed.memberTakaJoma)
          ? parsed.memberTakaJoma
          : [];
        const incSales: MonthlySalesRecord[] = Array.isArray(parsed.monthlySales)
          ? parsed.monthlySales
          : [];
        const nextPayConfig: OnlinePaymentConfig | undefined = parsed.onlinePaymentConfig;
        payConfigToSync = nextPayConfig;

        persistState((prev) => {
          const nextMembers = [...prev.members];
          for (const m of incMembers) {
            if (!m || typeof m !== 'object') continue;
            const idx = findMatchingMemberIndex(nextMembers, m);
            if (idx >= 0) {
              const merged = mergeMemberInPlace(nextMembers[idx], m, now);
              nextMembers[idx] = merged;
              syncedMembers.set(merged.id, merged);
            } else {
              nextMembers.push(m);
              syncedMembers.set(m.id, m);
            }
          }

          const nextSales = [...prev.monthlySales];
          for (const s of incSales) {
            if (!s || typeof s !== 'object') continue;
            const idx = findMatchingSalesIndex(nextSales, s);
            if (idx >= 0) {
              const merged = mergeSalesInPlace(nextSales[idx], s, now);
              nextSales[idx] = merged;
              syncedSales.set(merged.id, merged);
            } else {
              nextSales.push(s);
              syncedSales.set(s.id, s);
            }
          }

          const nextDeposits = [...prev.memberTakaJoma];
          for (const d of incDeps) {
            if (!d || typeof d !== 'object') continue;
            const idx = findMatchingDepositIndex(nextDeposits, d);
            if (idx >= 0) {
              const merged = { ...nextDeposits[idx], ...d, id: nextDeposits[idx].id };
              nextDeposits[idx] = merged;
              syncedDeps.set(merged.id, merged);
            } else {
              nextDeposits.push(d);
              syncedDeps.set(d.id, d);
            }
          }

          if (parsed.sheetAdjustments && typeof parsed.sheetAdjustments === 'object') {
            try {
              for (const [k, v] of Object.entries(parsed.sheetAdjustments as Record<string, unknown>)) {
                if (
                  (k.startsWith('rangpur_depot_sheet_adj_v1:') ||
                    k.startsWith('rangpur_depot_weekly_ranges_v1:') ||
                    k.startsWith('rangpur_depot_national_forecast_v1:') ||
                    k.startsWith('rangpur_depot_report_mail_v1:') ||
                    k.startsWith('rangpur_depot_store_v1:')) &&
                  typeof v === 'string'
                ) {
                  localStorage.setItem(k, v);
                } else if (
                  k.startsWith('rangpur_depot_salary_col_label_v1:') &&
                  typeof v === 'string'
                ) {
                  const cleanLabel = v.trim().slice(0, 32);
                  if (!cleanLabel || cleanLabel === 'Salary') {
                    localStorage.removeItem(k);
                  } else {
                    localStorage.setItem(k, cleanLabel);
                  }
                }
              }
            } catch {
              // Ignore storage quota errors
            }
          }

          if (typeof parsed.salaryColLabel === 'string') {
            try {
              localStorage.removeItem('rangpur_depot_salary_col_label_v1');
            } catch {
              // Ignore storage errors
            }
          }

          if (parsed.voicePrefs && typeof parsed.voicePrefs === 'object') {
            handleUpdateVoicePrefs({
              ...DEFAULT_VOICE_PREFS,
              ...(parsed.voicePrefs as Partial<VoiceCallCenterPrefs>),
            });
          }

          setSheetAdjResetNonce((n) => n + 1);

          return {
            ...prev,
            members: nextMembers,
            monthlySales: nextSales,
            memberTakaJoma: nextDeposits,
            transactions: mergeTxList(prev.transactions, incTxs),
            onlinePaymentConfig: nextPayConfig || prev.onlinePaymentConfig,
            memberAppDownloadUrl: parsed.memberAppDownloadUrl || prev.memberAppDownloadUrl,
          };
        });
      }

      const activeUid = cloudUserRef.current?.uid;
      if (activeUid) {
        void Promise.allSettled([
          ...Array.from(syncedMembers.values()).map((m) => writeCloudMember(activeUid, m)),
          ...Array.from(syncedTxs.values()).map((tx) => writeCloudTransaction(activeUid, tx)),
          ...Array.from(syncedDeps.values()).map((d) => writeCloudTakaJoma(activeUid, d)),
          ...Array.from(syncedSales.values()).map((s) => writeCloudMonthlySales(activeUid, s)),
          ...(payConfigToSync ? [writeCloudOnlinePaymentConfig(activeUid, payConfigToSync)] : []),
          writeCloudSheetPrefs(activeUid, readLocalSheetPrefs()),
        ]);
      }

      void appendSecurityAuditLog(
        'BACKUP_IMPORTED',
        'warning',
        'JSON backup file imported and merged into depot data.'
      );
      showPopup(
        'Backup Merged!',
        'Matching records replaced in-place; all previous data preserved.',
        'success'
      );
      pushSmsNotification(
        'Backup Uploaded',
        'Matching records replaced in-place; all previous data preserved.',
        'upload'
      );
    } catch {
      setCloudError(
        'Could not parse backup JSON. Please choose a valid rangpur-depot-full-backup.json file.'
      );
      showPopup('Import Failed', 'Invalid backup JSON file.', 'error');
    }
  };

  const handleExportBackupJson = async () => {
    if (exportingBackupRef.current) return;
    exportingBackupRef.current = true;
    try {
      let latestState: DepotAppState = appStateRef.current;
      let latestLocations: MemberLiveLocation[] = memberLocationsRef.current;

      const activeCloud = cloudUserRef.current;
      if (activeCloud && (typeof navigator === 'undefined' || navigator.onLine)) {
        try {
          const serverSnap = await Promise.race([
            fetchLatestCloudDepotSnapshot(activeCloud.uid),
            new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 6000)),
          ]);
          if (serverSnap) {
            const existingByCode = new Map(
              latestState.members
                .filter((m) => m.code && m.code.trim())
                .map((m) => [m.code.trim().toLowerCase(), m])
            );
            const mergedMembers = mergeCloudListPreservingLocal(
              latestState.members,
              serverSnap.members,
              explicitlyDeletedIdsRef.current,
              (localMatch, incoming) => ({
                ...localMatch,
                ...incoming,
                market: incoming.market || localMatch.market || '',
                role: incoming.role || localMatch.role || '',
                joiningDate: incoming.joiningDate || localMatch.joiningDate || '',
                zone:
                  incoming.zone || incoming.depot || localMatch.zone || localMatch.depot || '',
                active:
                  incoming.active ??
                  incoming.isActive ??
                  localMatch.active ??
                  localMatch.isActive ??
                  true,
              }),
              (prevById, incoming) =>
                prevById.get(incoming.id) ||
                (incoming.code
                  ? existingByCode.get(incoming.code.trim().toLowerCase())
                  : undefined)
            );
            const prevSalesByCodeMonth = new Map(
              latestState.monthlySales
                .filter((s) => s.code && s.yearMonth)
                .map((s) => [`${s.yearMonth}:${s.code.trim().toLowerCase()}`, s])
            );
            const mergedSales = mergeCloudListPreservingLocal(
              latestState.monthlySales,
              serverSnap.monthlySales,
              explicitlyDeletedIdsRef.current,
              (localMatch, incoming) => ({
                ...localMatch,
                ...incoming,
                designation: incoming.designation || localMatch.designation || '',
                area: incoming.area || localMatch.area || '',
                market: incoming.market || localMatch.market || '',
                zone: incoming.zone || localMatch.zone || '',
              }),
              (prevById, incoming) =>
                prevById.get(incoming.id) ||
                (incoming.code
                  ? prevSalesByCodeMonth.get(
                      `${incoming.yearMonth}:${incoming.code.trim().toLowerCase()}`
                    )
                  : undefined)
            );
            const mergedTransactions = mergeCloudListPreservingLocal(
              latestState.transactions,
              serverSnap.transactions,
              explicitlyDeletedIdsRef.current
            );
            const mergedDeposits = mergeCloudListPreservingLocal(
              latestState.memberTakaJoma,
              serverSnap.memberTakaJoma,
              explicitlyDeletedIdsRef.current
            );

            const payDoc = serverSnap.appConfig.find((d) => d.id === 'online_payment');
            const linkDoc = serverSnap.appConfig.find((d) => d.id === 'member_app_link');
            let nextOnlinePayment = latestState.onlinePaymentConfig;
            if (payDoc) {
              let parsedAccounts: OnlinePaymentAccount[] = nextOnlinePayment.accounts;
              if (typeof payDoc.accountsJson === 'string' && payDoc.accountsJson.trim()) {
                try {
                  const rawList = JSON.parse(payDoc.accountsJson);
                  if (Array.isArray(rawList)) parsedAccounts = rawList;
                } catch {
                  // Keep existing accounts
                }
              }
              nextOnlinePayment = {
                isOnlinePaymentEnabled:
                  typeof payDoc.onlinePaymentEnabled === 'boolean'
                    ? payDoc.onlinePaymentEnabled
                    : nextOnlinePayment.isOnlinePaymentEnabled,
                accounts: parsedAccounts,
              };
            }
            const remoteLinkUrl =
              linkDoc && typeof linkDoc.downloadUrl === 'string'
                ? linkDoc.downloadUrl.trim()
                : '';

            latestState = {
              ...latestState,
              transactions: mergedTransactions,
              members: mergedMembers,
              memberTakaJoma: mergedDeposits,
              monthlySales: mergedSales,
              onlinePaymentConfig: nextOnlinePayment,
              memberAppDownloadUrl: remoteLinkUrl || latestState.memberAppDownloadUrl,
            };
            latestLocations = serverSnap.memberLocations;
            setMemberLocations(latestLocations);
            setLastCloudSyncAtMs(Date.now());
            persistState(() => latestState, { fromCloud: true });
          }
        } catch {
          // Fall back gracefully to the latest local state
        }
      }

      const sheetAdjustments: Record<string, string> = {};
      try {
        for (let i = 0; i < localStorage.length; i += 1) {
          const key = localStorage.key(i);
          if (
            key &&
            (key.startsWith('rangpur_depot_sheet_adj_v1:') ||
              key.startsWith('rangpur_depot_salary_col_label_v1:') ||
              key.startsWith('rangpur_depot_weekly_ranges_v1:') ||
              key.startsWith('rangpur_depot_national_forecast_v1:') ||
              key.startsWith('rangpur_depot_report_mail_v1:') ||
              key.startsWith('rangpur_depot_store_v1:'))
          ) {
            const val = localStorage.getItem(key);
            if (typeof val === 'string' && val.trim()) {
              sheetAdjustments[key] = key.startsWith('rangpur_depot_salary_col_label_v1:')
                ? val.trim().slice(0, 32)
                : val;
            }
          }
        }
      } catch {
        // Ignore storage read errors
      }

      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(
        now.getHours()
      )}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;

      const payload = {
        formatVersion: 3,
        appName: 'RANGPUR DEPOT',
        exportedAtMs: now.getTime(),
        exportedAtIso: now.toISOString(),
        summary: {
          members: latestState.members.length,
          transactions: latestState.transactions.length,
          memberTakaJoma: latestState.memberTakaJoma.length,
          monthlySales: latestState.monthlySales.length,
          memberLocations: latestLocations.length,
        },
        transactions: latestState.transactions,
        members: latestState.members,
        memberTakaJoma: latestState.memberTakaJoma,
        monthlySales: latestState.monthlySales,
        onlinePaymentConfig: latestState.onlinePaymentConfig,
        memberAppDownloadUrl: latestState.memberAppDownloadUrl || WEBSITE_BASE_URL,
        sheetAdjustments,
        voicePrefs: voicePrefsRef.current,
        memberLocations: latestLocations,
      };

      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `rangpur-depot-full-backup-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);

      void appendSecurityAuditLog(
        'BACKUP_EXPORTED',
        'info',
        'Full JSON depot backup exported with latest data by admin.'
      );
      const expMsg = `${latestState.members.length} members · ${latestState.monthlySales.length} sales · ${latestState.memberTakaJoma.length} deposits · ${latestState.transactions.length} ledger`;
      showPopup('Backup Downloaded!', expMsg, 'success', 2600);
      pushSmsNotification('Backup Exported', expMsg, 'export');
    } finally {
      exportingBackupRef.current = false;
    }
  };

  const handleDownloadBundleZip = async () => {
    if (exportingBackupRef.current) return;
    exportingBackupRef.current = true;
    try {
      let latestState = appStateRef.current;
      let latestLocations = memberLocationsRef.current;
      const activeUid = cloudUserRef.current?.uid;
      if (activeUid) {
        try {
          const timeoutPromise = new Promise<null>((resolve) =>
            window.setTimeout(() => resolve(null), 6000)
          );
          const serverSnap = await Promise.race([
            fetchLatestCloudDepotSnapshot(activeUid),
            timeoutPromise,
          ]);
          if (serverSnap) {
            const mergedMembers = mergeCloudListPreservingLocal(
              latestState.members,
              serverSnap.members,
              explicitlyDeletedIdsRef.current
            );
            const mergedSales = mergeCloudListPreservingLocal(
              latestState.monthlySales,
              serverSnap.monthlySales,
              explicitlyDeletedIdsRef.current
            );
            const mergedTransactions = mergeCloudListPreservingLocal(
              latestState.transactions,
              serverSnap.transactions,
              explicitlyDeletedIdsRef.current
            );
            const mergedDeposits = mergeCloudListPreservingLocal(
              latestState.memberTakaJoma,
              serverSnap.memberTakaJoma,
              explicitlyDeletedIdsRef.current
            );
            latestState = {
              ...latestState,
              members: mergedMembers,
              monthlySales: mergedSales,
              transactions: mergedTransactions,
              memberTakaJoma: mergedDeposits,
            };
            latestLocations = serverSnap.memberLocations;
          }
        } catch {
          // Proceed with local state
        }
      }

      const sheetAdjustments: Record<string, string> = {};
      try {
        for (let i = 0; i < localStorage.length; i += 1) {
          const key = localStorage.key(i);
          if (
            key &&
            (key.startsWith('rangpur_depot_sheet_adj_v1:') ||
              key.startsWith('rangpur_depot_salary_col_label_v1:') ||
              key.startsWith('rangpur_depot_weekly_ranges_v1:') ||
              key.startsWith('rangpur_depot_national_forecast_v1:') ||
              key.startsWith('rangpur_depot_report_mail_v1:') ||
              key.startsWith('rangpur_depot_store_v1:'))
          ) {
            const val = localStorage.getItem(key);
            if (typeof val === 'string' && val.trim()) {
              sheetAdjustments[key] = key.startsWith('rangpur_depot_salary_col_label_v1:')
                ? val.trim().slice(0, 32)
                : val;
            }
          }
        }
      } catch {
        // Ignore storage read errors
      }

      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(
        now.getHours()
      )}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;

      const backupPayload = {
        formatVersion: 3,
        appName: 'RANGPUR DEPOT',
        exportedAtMs: now.getTime(),
        exportedAtIso: now.toISOString(),
        summary: {
          members: latestState.members.length,
          transactions: latestState.transactions.length,
          memberTakaJoma: latestState.memberTakaJoma.length,
          monthlySales: latestState.monthlySales.length,
          memberLocations: latestLocations.length,
        },
        transactions: latestState.transactions,
        members: latestState.members,
        memberTakaJoma: latestState.memberTakaJoma,
        monthlySales: latestState.monthlySales,
        onlinePaymentConfig: latestState.onlinePaymentConfig,
        memberAppDownloadUrl: latestState.memberAppDownloadUrl || WEBSITE_BASE_URL,
        sheetAdjustments,
        voicePrefs: voicePrefsRef.current,
        memberLocations: latestLocations,
      };

      const result = await downloadLivePageAndApkBundleZip({
        backupPayload,
        livePageUrl: latestState.memberAppDownloadUrl || WEBSITE_BASE_URL,
        stamp,
      });

      const zipMsg = result.includedApkBinary
        ? `live-page/ + apk/ (RangpurDepot.apk ${(result.apkBytes / (1024 * 1024)).toFixed(1)} MB) + backup/`
        : 'live-page/ + apk/ (download links) + backup/';
      showPopup('ZIP Package Downloaded!', zipMsg, 'success', 3200);
      pushSmsNotification('ZIP Exported', zipMsg, 'export');
    } catch {
      showPopup('ZIP Export Failed', 'Could not create the .zip package. Please try again.', 'error');
    } finally {
      exportingBackupRef.current = false;
    }
  };

  const handleLoadSampleData = async () => {
    const applySample = async () => {
      if (hasLocalDepotData(appStateRef.current)) {
        if (savePreResetSnapshot(PRE_RESET_BACKUP_KEY, appStateRef.current)) {
          setHasPreResetBackup(true);
        }
      }
      const sample = createSampleDepotState(selectedMonth, todayIso());
      persistState(() => sample);
      if (cloudUser && autoSyncEnabled) {
        void pushAllLocalStateToCloud(cloudUser.uid, sample).catch(() => {});
      }
      showPopup('Sample Data Loaded!', 'Demo records added for preview.', 'success');
      pushSmsNotification('Sample Data Uploaded', 'Demo records added for preview.', 'upload');
    };

    if (hasLocalDepotData(appStateRef.current)) {
      await requestAdminDeleteConfirm(
        'Replace Data with Sample Data',
        'Loading sample data will replace your existing local records (a safety backup will be saved first). Enter Admin password to continue.',
        applySample
      );
      return;
    }
    await applySample();
  };

  const handleResetLocalData = async () => {
    await requestAdminDeleteConfirm(
      'Clear Local Data',
      'This will delete all locally stored members, deposits, ledger entries, and monthly sales in this browser. A safety backup will be saved first so you can restore it.',
      async () => {
        if (hasLocalDepotData(appStateRef.current)) {
          if (savePreResetSnapshot(PRE_RESET_BACKUP_KEY, appStateRef.current)) {
            setHasPreResetBackup(true);
          }
        }
        persistState(() => cloneDefaultAppState());
        showPopup('Cleared!', 'Local data removed. Safety backup saved for restore.', 'delete');
        pushSmsNotification(
          'Local Data Reset',
          'All local records cleared (safety backup saved).',
          'delete'
        );
      }
    );
  };

  const handleUpdateOnlinePayment = async (onlinePaymentConfig: OnlinePaymentConfig) => {
    await requestAdminDeleteConfirm(
      'Update Online Payment Settings',
      'Enter Admin permission password to save online payment changes.',
      async () => {
        persistState((prev) => ({ ...prev, onlinePaymentConfig }));
        showPopup('Settings Saved!', 'Online payment details updated successfully.', 'edit');
        pushSmsNotification(
          'Payment Settings Updated',
          'Online payment configuration saved.',
          'update'
        );
        const activeUid = cloudUserRef.current?.uid;
        if (activeUid) {
          void (async () => {
            try {
              await writeCloudOnlinePaymentConfig(activeUid, onlinePaymentConfig);
            } catch (err) {
              setCloudError(
                extractCloudErrorMessage(err, 'Saved locally; online payment cloud sync failed.')
              );
            }
          })();
        }
      }
    );
  };

  const handleUpdateAdminAuth = async (options: {
    loginId?: string;
    newPassword?: string;
    resetPassword?: boolean;
  }) => {
    const rawLoginId = (options.loginId ?? appStateRef.current.adminAuth.loginId ?? 'rangpur')
      .trim()
      .replace(/[^a-zA-Z0-9_.-]/g, '')
      .slice(0, 30);
    if (rawLoginId.length < 3) {
      throw new Error('Admin Login ID must be at least 3 valid characters (letters, digits, _, ., -).');
    }
    const memberCollision = appStateRef.current.members.find(
      (m) => normalizeMemberCode(m.code).toLowerCase() === rawLoginId.toLowerCase()
    );
    if (memberCollision) {
      throw new Error(
        `Login ID "${rawLoginId}" is already used by member ${memberCollision.name}.`
      );
    }

    let nextHash = appStateRef.current.adminAuth.passwordHash || '';
    let nextDefault = appStateRef.current.adminAuth.defaultPassword ?? true;

    if (options.resetPassword) {
      nextHash = await hashPasswordPbkdf2('rangpur', 4);
      nextDefault = true;
    } else if (options.newPassword && options.newPassword.trim().length > 0) {
      const candidatePassword = options.newPassword.trim();
      if (cyberSecurityConfig.strongPasswordPolicyEnabled) {
        const policyErr = validateStrongPasswordPolicy(candidatePassword);
        if (policyErr) {
          throw new Error(policyErr);
        }
      }
      nextHash = await hashPasswordPbkdf2(candidatePassword, 4);
      nextDefault = false;
    } else if (!nextHash) {
      nextHash = await hashPasswordPbkdf2('rangpur', 4);
      nextDefault = true;
    }

    persistState((prev) => ({
      ...prev,
      adminAuth: {
        ...prev.adminAuth,
        loginId: rawLoginId,
        passwordHash: nextHash,
        defaultPassword: nextDefault,
      },
    }));

    void appendSecurityAuditLog(
      'PASSWORD_CHANGED',
      options.resetPassword ? 'warning' : 'info',
      options.resetPassword
        ? `Admin password reset to default (Login ID: ${rawLoginId}).`
        : options.newPassword
          ? `Admin password updated (Login ID: ${rawLoginId}).`
          : `Admin Login ID updated to ${rawLoginId}.`
    );

    showPopup('Credentials Updated!', 'Admin login settings saved successfully.', 'edit');
    pushSmsNotification('Admin Settings Updated', 'Admin login credentials updated.', 'update');
    const activeUid = cloudUserRef.current?.uid;
    if (activeUid) {
      void (async () => {
        try {
          await writeCloudAdminAuth(activeUid, rawLoginId, nextHash, nextDefault);
        } catch (err) {
          setCloudError(
            extractCloudErrorMessage(err, 'Saved locally; cloud auth sync failed.')
          );
        }
      })();
    }
  };

  const handleSetAdminPin = async (pin: string) => {
    if (!pin) {
      await handleUpdateAdminAuth({ resetPassword: true });
    } else {
      await handleUpdateAdminAuth({ newPassword: pin });
    }
  };

  const handleUpdateMemberCredentials = async (
    memberId: string,
    payload: {
      code: string;
      passwordHash?: string;
      isDefaultPassword?: boolean;
    }
  ) => {
    const existing = appStateRef.current.members.find((m) => m.id === memberId);
    if (!existing) {
      throw new Error('Member account not found.');
    }
    const cleanCode = normalizeMemberCode(payload.code);
    const codeErr = validateMemberCode(cleanCode, appStateRef.current.members, {
      excludeMemberId: memberId,
      adminLoginId: appStateRef.current.adminAuth.loginId,
    });
    if (codeErr) {
      throw new Error(codeErr);
    }

    await handleSaveMember(
      {
        ...existing,
        code: cleanCode,
        passwordHash:
          payload.passwordHash !== undefined ? payload.passwordHash : existing.passwordHash,
        isDefaultPassword:
          payload.isDefaultPassword !== undefined
            ? payload.isDefaultPassword
            : existing.isDefaultPassword,
      },
      memberId
    );
  };

  const handleUpdateCyberSecurityConfig = useCallback((next: CyberSecurityConfig) => {
    setCyberSecurityConfig(next);
    saveCyberSecurityConfig(next);
  }, []);

  const handleAppLogout = useCallback((reason: 'manual' | 'auto_lock' = 'manual') => {
    saveAppSession(null);
    setPendingAdmin2FALoginId(null);
    setActiveMemberId(null);
    setSavedMemberSnapshot(null);
    setShowApkAdminSwitch(false);
    setAppViewMode('login');
    void appendSecurityAuditLog(
      reason === 'auto_lock' ? 'SESSION_AUTO_LOCKED' : 'SESSION_LOGOUT',
      'info',
      reason === 'auto_lock'
        ? 'Session automatically locked due to inactivity.'
        : 'User signed out and locked session.'
    );
  }, []);

  // Inactivity auto-lock effect
  useEffect(() => {
    const minutes = cyberSecurityConfig.autoLockMinutes;
    if (minutes <= 0 || appViewMode === 'login') return;
    let lastActivityMs = Date.now();
    const markActive = () => {
      lastActivityMs = Date.now();
    };
    const events: Array<keyof WindowEventMap> = [
      'mousedown',
      'keydown',
      'touchstart',
      'scroll',
      'pointerdown',
    ];
    events.forEach((ev) => window.addEventListener(ev, markActive, { passive: true }));
    const checker = window.setInterval(() => {
      if (Date.now() - lastActivityMs >= minutes * 60_000) {
        handleAppLogout('auto_lock');
      }
    }, 15_000);
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, markActive));
      window.clearInterval(checker);
    };
  }, [cyberSecurityConfig.autoLockMinutes, appViewMode, handleAppLogout]);

  // Privacy Blur Shield when switching tabs or minimizing window
  useEffect(() => {
    if (!cyberSecurityConfig.privacyBlurEnabled || appViewMode === 'login') {
      setPrivacyBlurred(false);
      return;
    }
    const onBlur = () => setPrivacyBlurred(true);
    const onFocus = () => setPrivacyBlurred(false);
    const onVisibility = () => setPrivacyBlurred(document.hidden);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [cyberSecurityConfig.privacyBlurEnabled, appViewMode]);

  const completeAdminSignIn = useCallback((loginId: string) => {
    recordLoginSuccess(loginId, 'admin');
    saveAppSession({ role: 'admin' });
    setPendingAdmin2FALoginId(null);
    setActiveMemberId(null);
    setSavedMemberSnapshot(null);
    setShowApkAdminSwitch(false);
    setAppViewMode('admin');
  }, []);

  const handleVerifyAdmin2FA = async (
    code: string,
    isRecoveryCode: boolean
  ): Promise<string | null> => {
    const lock = getLoginLockoutState();
    if (lock.isLocked) {
      return `Too many failed attempts. Try again in ${formatRemainingLockout(lock.remainingMs)}.`;
    }
    const loginId = pendingAdmin2FALoginId || appState.adminAuth.loginId || 'rangpur';

    if (isRecoveryCode) {
      const res = await verifyAndConsumeRecoveryCode(
        code,
        cyberSecurityConfig.recoveryCodeHashes
      );
      if (res.matched) {
        const nextCfg: CyberSecurityConfig = {
          ...cyberSecurityConfig,
          recoveryCodeHashes: res.remainingHashes,
          updatedAtMs: Date.now(),
        };
        handleUpdateCyberSecurityConfig(nextCfg);
        void appendSecurityAuditLog(
          'RECOVERY_CODE_USED',
          'warning',
          `One-time backup recovery code used to sign in (${res.remainingHashes.length} remaining).`
        );
        completeAdminSignIn(loginId);
        return null;
      }
    } else if (
      cyberSecurityConfig.totpSecretBase32 &&
      verifyTotpCode(cyberSecurityConfig.totpSecretBase32, code, 1)
    ) {
      completeAdminSignIn(loginId);
      return null;
    }

    const failed = recordLoginFailure(
      cyberSecurityConfig,
      loginId,
      isRecoveryCode ? 'Invalid recovery code' : 'Invalid 2FA code'
    );
    if (failed.isLocked) {
      setPendingAdmin2FALoginId(null);
      return `Too many failed attempts. Login locked for ${formatRemainingLockout(failed.remainingMs)}.`;
    }
    return isRecoveryCode
      ? 'Invalid or already used backup recovery code.'
      : 'Invalid 6-digit Authenticator code. Please try again.';
  };

  const handleAppLoginAttempt = async (
    loginId: string,
    password: string
  ): Promise<string | null> => {
    const lock = getLoginLockoutState();
    if (lock.isLocked) {
      return `Too many failed attempts. Please wait ${formatRemainingLockout(lock.remainingMs)}.`;
    }

    if (isMobileApk) {
      const isAdminAttempt = await verifyAdminCredentials(loginId, password, appState.adminAuth);
      if (isAdminAttempt) {
        if (cyberSecurityConfig.twoFactorEnabled && cyberSecurityConfig.totpSecretBase32) {
          setPendingAdmin2FALoginId(loginId.trim());
          return null;
        }
        completeAdminSignIn(loginId);
        return null;
      }

      const memberRes = await verifyMemberCredentials(loginId, password, appState.members);
      if (memberRes.status === 'success') {
        recordLoginSuccess(memberRes.member.code || loginId, 'member');
        saveAppSession({
          role: 'member',
          memberId: memberRes.member.id,
          memberSnapshot: memberRes.member,
        });
        setActiveMemberId(memberRes.member.id);
        setSavedMemberSnapshot(memberRes.member);
        setShowApkAdminSwitch(false);
        setAppViewMode('member');
        return null;
      }
      if (memberRes.status === 'inactive') {
        recordLoginFailure(cyberSecurityConfig, loginId, 'Inactive member account');
        return 'Your member account is inactive. Please contact the admin.';
      }
      if (memberRes.status === 'not_found' && appState.members.length === 0) {
        return 'No member accounts loaded yet. Connect Google Sync above first, or sign in with your Admin ID.';
      }
      const failed = recordLoginFailure(cyberSecurityConfig, loginId, 'Invalid credentials');
      if (failed.isLocked) {
        return `Too many failed attempts. Login locked for ${formatRemainingLockout(failed.remainingMs)}.`;
      }
      return 'Invalid Login ID or password.';
    }

    // Website: Admin ONLY
    const isAdmin = await verifyAdminCredentials(loginId, password, appState.adminAuth);
    if (isAdmin) {
      if (cyberSecurityConfig.twoFactorEnabled && cyberSecurityConfig.totpSecretBase32) {
        setPendingAdmin2FALoginId(loginId.trim());
        return null;
      }
      completeAdminSignIn(loginId);
      return null;
    }

    const memberAttempt = await verifyMemberCredentials(loginId, password, appState.members);
    if (memberAttempt.status === 'success' || memberAttempt.status === 'inactive') {
      recordLoginFailure(cyberSecurityConfig, loginId, 'Member attempted website login');
      return 'Member accounts can only sign in from the Mobile APK. This Website is for Admin only.';
    }
    const failed = recordLoginFailure(cyberSecurityConfig, loginId, 'Invalid admin credentials');
    if (failed.isLocked) {
      return `Too many failed attempts. Login locked for ${formatRemainingLockout(failed.remainingMs)}.`;
    }
    return 'Invalid Admin Login ID or password.';
  };

  const activeMember = useMemo(() => {
    if (!activeMemberId || !isMobileApk) return null;
    const savedCodeKey = normalizeCodeKey(savedMemberSnapshot?.code);
    const found =
      appState.members.find((m) => m.id === activeMemberId) ||
      (savedCodeKey
        ? appState.members.find((m) => normalizeCodeKey(m.code) === savedCodeKey)
        : undefined) ||
      null;
    if (found) {
      const isActive = found.active ?? found.isActive ?? true;
      return isActive ? found : null;
    }
    // Keep member logged in across cloud sync transitions until explicit logout or admin deactivation
    if (savedMemberSnapshot && savedMemberSnapshot.id === activeMemberId) {
      return savedMemberSnapshot;
    }
    return null;
  }, [activeMemberId, appState.members, savedMemberSnapshot, isMobileApk]);

  useEffect(() => {
    if (!isMobileApk || appViewMode !== 'member' || !activeMember) return;
    saveAppSession({
      role: 'member',
      memberId: activeMember.id,
      memberSnapshot: activeMember,
    });
  }, [isMobileApk, appViewMode, activeMember]);

  if (isApkAuthBridge) {
    return (
      <div className="min-h-dvh bg-[#F8FAFC] text-black flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-5 shadow-xl">
          <div className="space-y-1 text-center">
            <h1 className="text-lg font-bold text-black">RANGPUR DEPOT</h1>
          </div>

          <button
            type="button"
            disabled={cloudBusy}
            onClick={async () => {
              setCloudError('');
              setCloudBusy(true);
              try {
                const deepLink = await signInWithGoogleForApkBridge(preferredCloudEmail);
                if (deepLink) {
                  setApkBridgeReturnUrl(deepLink);
                  window.location.href = deepLink;
                }
              } catch (err: unknown) {
                const firebaseErr = err as { code?: string; message?: string };
                if (firebaseErr?.code === 'auth/unauthorized-domain') {
                  setCloudError(
                    `Google Sign-In is blocked on "${window.location.hostname}" because it is not listed under Firebase Authorized domains.`
                  );
                } else {
                  setCloudError(
                    firebaseErr?.message || 'Google Sign-In failed. Please try again.'
                  );
                }
              } finally {
                setCloudBusy(false);
              }
            }}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-3 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-60 min-h-[46px] cursor-pointer"
          >
            <Cloud className="h-4 w-4" />
            <span>{cloudBusy ? 'Connecting Google...' : 'Continue with Google'}</span>
          </button>

          {apkBridgeReturnUrl && (
            <a
              href={apkBridgeReturnUrl}
              className="w-full inline-flex items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-black"
            >
              Return to Mobile App
            </a>
          )}

          {cloudError && <AuthorizedDomainAlert error={cloudError} />}
        </div>
      </div>
    );
  }

  if (webAuthBridgeParams) {
    const trustedOrigin = isAllowedWebAuthReturnOrigin(webAuthBridgeParams.origin)
      ? new URL(webAuthBridgeParams.origin).origin
      : '';
    return (
      <div className="min-h-dvh bg-[#F8FAFC] text-black flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-5 shadow-xl">
          <div className="space-y-1 text-center">
            <h1 className="text-lg font-bold text-black">RANGPUR DEPOT</h1>
            <p className="text-xs text-black">
              {webAuthBridgeParams.scope === 'drive'
                ? 'Connect Google account & Google Drive'
                : 'Sign in with Google'}
            </p>
          </div>

          {!trustedOrigin ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-black text-center">
              Untrusted return origin. Close this window and try again from the official site.
            </div>
          ) : webAuthBridgeDone ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-black text-center font-medium">
              Connected! Closing window...
            </div>
          ) : (
            <button
              type="button"
              disabled={cloudBusy}
              onClick={async () => {
                setCloudError('');
                setCloudBusy(true);
                try {
                  const result = await signInWithGoogleForWebBridge(
                    webAuthBridgeParams.scope === 'drive',
                    webAuthBridgeParams.selectAccount
                      ? ''
                      : webAuthBridgeParams.hint || preferredCloudEmail
                  );
                  if (window.opener) {
                    window.opener.postMessage(
                      { type: WEB_AUTH_MSG_TYPE, ...result },
                      trustedOrigin
                    );
                    setWebAuthBridgeDone(true);
                    window.setTimeout(() => window.close(), 250);
                  } else {
                    setCloudError('Original browser tab was closed. Return to the app and try again.');
                  }
                } catch (err: unknown) {
                  const firebaseErr = err as { code?: string; message?: string };
                  const message =
                    firebaseErr?.code === 'auth/unauthorized-domain'
                      ? `Google Sign-In is blocked on "${window.location.hostname}" because it is not listed under Firebase Authorized domains.`
                      : firebaseErr?.message || 'Google Sign-In failed. Please try again.';
                  if (window.opener) {
                    window.opener.postMessage(
                      { type: WEB_AUTH_MSG_TYPE, error: message },
                      trustedOrigin
                    );
                  }
                  setCloudError(message);
                } finally {
                  setCloudBusy(false);
                }
              }}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-3 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-60 min-h-[46px] cursor-pointer"
            >
              <Cloud className="h-4 w-4" />
              <span>{cloudBusy ? 'Connecting Google...' : 'Continue with Google'}</span>
            </button>
          )}

          {cloudError && <AuthorizedDomainAlert error={cloudError} />}
        </div>
      </div>
    );
  }

  if (appViewMode === 'login' || (!isMobileApk && appViewMode === 'member') || (isMobileApk && showApkAdminSwitch)) {
    const canReturnToMember = Boolean(isMobileApk && showApkAdminSwitch && activeMember);
    return (
      <AppLoginScreen
        isMobileApk={isMobileApk}
        preferAdminPrompt={Boolean(isMobileApk && showApkAdminSwitch)}
        initialLoginId={isMobileApk && !showApkAdminSwitch ? memberQueryCode || '' : ''}
        cloudUser={cloudUser}
        cloudError={cloudError}
        cloudBusy={cloudBusy}
        preferredCloudEmail={preferredCloudEmail}
        canDismiss={canReturnToMember}
        onDismiss={canReturnToMember ? () => setShowApkAdminSwitch(false) : undefined}
        onGoogleSignIn={handleGoogleSignIn}
        onLoginAttempt={handleAppLoginAttempt}
        twoFactorRequired={Boolean(pendingAdmin2FALoginId)}
        onVerifyTwoFactor={handleVerifyAdmin2FA}
        onCancelTwoFactor={() => setPendingAdmin2FALoginId(null)}
      />
    );
  }

  if (isMobileApk && appViewMode === 'member') {
    if (!activeMember) {
      return (
        <AppLoginScreen
          isMobileApk={true}
          initialLoginId={memberQueryCode || ''}
          cloudUser={cloudUser}
          cloudError={cloudError}
          cloudBusy={cloudBusy}
          preferredCloudEmail={preferredCloudEmail}
          canDismiss={false}
          onGoogleSignIn={handleGoogleSignIn}
          onLoginAttempt={handleAppLoginAttempt}
          twoFactorRequired={Boolean(pendingAdmin2FALoginId)}
          onVerifyTwoFactor={handleVerifyAdmin2FA}
          onCancelTwoFactor={() => setPendingAdmin2FALoginId(null)}
        />
      );
    }

    return (
      <>
        <MemberPortalApp
          member={activeMember}
          appState={appState}
          cloudUser={cloudUser}
          cloudBusy={cloudBusy}
          cloudError={cloudError}
          autoSyncEnabled={autoSyncEnabled}
          autoAppUpdateEnabled={autoAppUpdateEnabled}
          lastCloudSyncAtMs={lastCloudSyncAtMs}
          onToggleAutoSync={handleToggleAutoSync}
          onToggleAutoAppUpdate={handleToggleAutoAppUpdate}
          onConnectCloudSync={() => handleGoogleSignIn()}
          onSyncNow={() => setCloudRefreshNonce((n) => n + 1)}
          onCheckAppUpdate={handleCheckAppUpdate}
          onUpdateMemberCredentials={(payload) =>
            handleUpdateMemberCredentials(activeMember.id, payload)
          }
          onSubmitDeposit={handleSubmitDeposit}
          onPublishLiveLocation={async (loc) => {
            setMemberLocations((prev) => {
              const filtered = prev.filter((item) => item.memberId !== loc.memberId);
              return [loc, ...filtered].sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
            });
            const activeUid = cloudUserRef.current?.uid;
            if (activeUid) {
              await writeCloudMemberLocation(activeUid, loc);
            }
          }}
          onOpenAdminLogin={() => setShowApkAdminSwitch(true)}
          onLogout={handleAppLogout}
        />
        <SuccessPopup popup={popup} onClose={() => setPopup(null)} />
      </>
    );
  }

  return (
    <div className="min-h-dvh bg-[#F8FAFC] text-black">
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-black px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-black hover:text-black"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      <DesktopSidebar
        activeTab={activeTab}
        highlightedTab={
          isAccountsPopupOpen
            ? 'accounts'
            : isWeeklyPopupOpen
              ? 'weekly_collection'
              : isStockPopupOpen
                ? 'store'
                : isSettingsPopupOpen
                  ? 'settings'
                  : isReportsPopupOpen
                    ? 'reports'
                    : null
        }
        onSelectTab={(tab) => {
          if (tab === 'weekly_collection') {
            setIsSettingsPopupOpen(false);
            setIsReportsPopupOpen(false);
            setIsStockPopupOpen(false);
            setIsAccountsPopupOpen(false);
            setIsWeeklyPopupOpen(true);
            return;
          }
          handleNavigate(tab);
        }}
        pendingDepositCount={pendingDepositCount}
        cloudSynced={Boolean(cloudUser)}
        driveConnected={Boolean(drivePrefs.driveConnected || driveAccessToken)}
        driveActive={Boolean(driveAccessToken)}
        driveBusy={driveBusy}
        onOneClickDrive={() => {
          if (driveAccessToken || drivePrefs.driveConnected) {
            handleNavigate('settings', 'google_drive');
          } else {
            void handleConnectDrive(cloudUser?.email || preferredCloudEmail || undefined);
          }
        }}
        onOpenCloudSync={() => handleNavigate('settings', 'cloud_sync')}
        onExportBackup={handleExportBackupJson}
        onLogout={handleAppLogout}
      />

      <div className="md:pl-52 print:pl-0 min-h-dvh flex flex-col">
        <main className="w-full flex-1 flex flex-col px-0 pt-0 pb-16 md:pb-0 print:pb-0">

          {/* Frozen Top Bar */}
          <section
            aria-label="Top header"
            className="no-print sticky top-0 z-40 flex h-[48px] items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 sm:px-4 shadow-xs"
          >
            <div className="flex items-center gap-2 shrink-0">
              <span className="md:hidden text-sm font-bold tracking-tight text-black whitespace-nowrap">
                RANGPUR DEPOT
              </span>
              <span className="hidden md:inline text-sm font-bold tracking-tight text-black whitespace-nowrap">
                {activeTab === 'home'
                  ? 'Dashboard'
                  : activeTab === 'rangpur_report'
                    ? 'Rangpur Depot Report'
                    : activeTab === 'weekly_collection'
                      ? 'Weekly Collection'
                      : activeTab === 'national_forecast'
                        ? 'National Forecast'
                        : activeTab === 'store'
                          ? 'Stock'
                          : activeTab === 'ledger'
                            ? 'Transaction'
                            : activeTab === 'reports'
                              ? 'Reports'
                              : activeTab === 'accounts'
                                ? accountSubPage === 'salary'
                                  ? 'Salary'
                                  : accountSubPage === 'ta_da'
                                    ? 'TA/DA'
                                    : accountSubPage === 'incentive'
                                      ? 'Incentive'
                                      : 'Accounts'
                                : activeTab === 'doctors_honorarium'
                                  ? 'Doctors Honorarium'
                                  : 'Settings'}
              </span>
            </div>

            {/* Sliding Animated Company Name in Blank Header Space */}
            <div
              aria-label="ALBION LABORATORIES LIMITED ( Rx Division ), RANGPUR DEPOT"
              className="albion-marquee-wrap flex-1 min-w-0 mx-1 sm:mx-2"
            >
              <span className="albion-marquee-track text-[13px] sm:text-base md:text-lg font-black tracking-[0.08em] leading-none">
                {'ALBION LABORATORIES LIMITED ( Rx Division ), RANGPUR DEPOT'.split('').map((ch, idx) => (
                  <span key={idx} className="albion-char">
                    {ch === ' ' ? '\u00A0' : ch}
                  </span>
                ))}
              </span>
            </div>

            {/* Right Header Icons: Notification & Login / Account */}
            <div ref={headerPopoverRef} className="relative flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                aria-label={`Notifications${pendingDepositCount > 0 ? ` (${pendingDepositCount} pending)` : ''}`}
                title="Notifications"
                aria-expanded={headerPopover === 'notifications'}
                onClick={() =>
                  setHeaderPopover((prev) => (prev === 'notifications' ? 'none' : 'notifications'))
                }
                className={`relative flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                  headerPopover === 'notifications'
                    ? 'border-amber-400 bg-amber-50 text-black'
                    : 'border-slate-300 bg-white text-black hover:bg-slate-100'
                }`}
              >
                <Bell className="h-4 w-4" />
                {pendingDepositCount + activityNotifications.length > 0 && (
                  <span className="absolute -right-1 -top-1 flex min-w-[16px] h-4 items-center justify-center rounded-full bg-rose-600 px-1 font-mono-num text-[9px] font-bold leading-none text-white">
                    {pendingDepositCount + activityNotifications.length > 99
                      ? '99+'
                      : pendingDepositCount + activityNotifications.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                aria-label={cloudUser ? 'Account & Logout' : 'Login'}
                title={cloudUser ? cloudUser.email || 'Account' : 'Login'}
                aria-expanded={headerPopover === 'account'}
                onClick={() =>
                  setHeaderPopover((prev) => (prev === 'account' ? 'none' : 'account'))
                }
                className={`relative flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                  headerPopover === 'account'
                    ? 'border-sky-400 bg-sky-50 text-black'
                    : 'border-slate-300 bg-white text-black hover:bg-slate-100'
                }`}
              >
                {cloudUser ? (
                  <>
                    <UserCheck className="h-4 w-4" />
                    <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border border-white bg-emerald-600" />
                  </>
                ) : (
                  <LogIn className="h-4 w-4" />
                )}
              </button>

              {/* Notification Popover */}
              {headerPopover === 'notifications' && (
                <div
                  role="dialog"
                  aria-label="Notifications panel"
                  className="fixed right-2 top-[52px] sm:absolute sm:right-0 sm:top-[calc(100%+6px)] z-50 w-[min(92vw,340px)] rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden text-black"
                >
                  <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3.5 py-2.5">
                    <p className="text-xs font-bold text-black">
                      Notifications ({pendingDepositCount + activityNotifications.length})
                    </p>
                    <div className="flex items-center gap-2.5">
                      {activityNotifications.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setActivityNotifications([])}
                          className="text-[11px] font-semibold text-black underline underline-offset-2 cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                      {pendingDepositCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setHeaderPopover('none');
                            handleNavigate('home');
                          }}
                          className="text-[11px] font-semibold text-black underline underline-offset-2 cursor-pointer"
                        >
                          View All
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="max-h-[340px] overflow-y-auto divide-y divide-slate-200">
                    {pendingDepositItems.length === 0 && activityNotifications.length === 0 ? (
                      <p className="px-4 py-6 text-center text-xs text-black">
                        No pending notifications.
                      </p>
                    ) : (
                      <>
                        {pendingDepositItems.slice(0, 6).map((dep) => (
                          <div key={dep.id} className="px-3.5 py-2.5 space-y-1.5 bg-white hover:bg-amber-50/40">
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-semibold text-black truncate">
                                {dep.name} {dep.code ? `(${dep.code})` : ''}
                              </p>
                              <span className="font-mono-num text-xs font-bold text-black shrink-0">
                                {formatTaka(dep.amount)}
                              </span>
                            </div>
                            <p className="text-[11px] text-black truncate">
                              {formatDisplayDate(dep.date)} · {dep.bankName || 'Cash'}
                            </p>
                            <div className="flex items-center gap-1.5 pt-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  void handleUpdateDepositStatus(dep.id, 'APPROVED');
                                }}
                                className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  void handleUpdateDepositStatus(dep.id, 'REJECTED');
                                }}
                                className="rounded border border-rose-300 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-black hover:bg-rose-100 cursor-pointer"
                              >
                                Reject
                              </button>
                            </div>
                          </div>
                        ))}
                        {activityNotifications.map((item) => (
                          <div
                            key={item.id}
                            className={`flex items-start gap-2.5 px-3.5 py-2.5 ${
                              item.kind === 'download'
                                ? 'bg-sky-50/60'
                                : item.tone === 'delete'
                                  ? 'bg-rose-50/50'
                                  : 'bg-emerald-50/50'
                            }`}
                          >
                            <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-black">
                              {item.kind === 'download' ? (
                                <Download className="h-3.5 w-3.5 text-sky-700" />
                              ) : (
                                <MessageSquareText
                                  className={`h-3.5 w-3.5 ${
                                    item.tone === 'delete' ? 'text-rose-700' : 'text-emerald-700'
                                  }`}
                                />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-[11px] font-bold text-black truncate">
                                  {item.kind === 'download' ? 'Notification' : 'SMS'} · {item.title}
                                </p>
                                <span className="font-mono-num text-[10px] text-black shrink-0">
                                  {item.timeLabel}
                                </span>
                              </div>
                              <p className="mt-0.5 text-[11px] text-black leading-snug break-words">
                                {item.message}
                              </p>
                            </div>
                          </div>
                        ))}
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Login / Account Popover */}
              {headerPopover === 'account' && (
                <div
                  role="dialog"
                  aria-label="Account menu"
                  className="fixed right-2 top-[52px] sm:absolute sm:right-0 sm:top-[calc(100%+6px)] z-50 w-[min(90vw,260px)] rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden text-black"
                >
                  <div className="border-b border-slate-200 bg-slate-50 px-3.5 py-2.5">
                    <p className="text-xs font-bold text-black">
                      {cloudUser ? 'Signed In' : 'Not Signed In'}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-black">
                      {cloudUser ? cloudUser.email || 'Google Account Connected' : 'Local Mode'}
                    </p>
                  </div>
                  <div className="p-2 space-y-1.5">
                    {!cloudUser ? (
                      <button
                        type="button"
                        disabled={cloudBusy}
                        onClick={() => {
                          setHeaderPopover('none');
                          void handleGoogleSignIn();
                        }}
                        className="flex w-full items-center justify-center gap-2 rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-60 cursor-pointer"
                      >
                        <LogIn className="h-3.5 w-3.5" />
                        <span>{cloudBusy ? 'Connecting...' : 'Login with Google'}</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setHeaderPopover('none');
                            handleNavigate('settings', 'cloud_sync');
                          }}
                          className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-black hover:bg-slate-50 cursor-pointer"
                        >
                          <Cloud className="h-3.5 w-3.5" />
                          <span>Account &amp; Sync</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setHeaderPopover('none');
                            void handleGoogleSignOut();
                          }}
                          className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-black hover:bg-slate-100 cursor-pointer"
                        >
                          <LogOut className="h-3.5 w-3.5" />
                          <span>Google Sign Out</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setHeaderPopover('none');
                        handleAppLogout('manual');
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-black hover:bg-rose-100 cursor-pointer"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>App Logout</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          {driveError && !(activeTab === 'settings' && settingsSubPage === 'google_drive') && (
            <div className="no-print mb-2.5 relative">
              <AuthorizedDomainAlert error={driveError} className="pr-16" />
              <button
                type="button"
                onClick={() => setDriveError('')}
                className="absolute right-2.5 top-2.5 rounded border border-rose-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-black hover:bg-rose-50 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Active Tab View matching Mobile 5 Tabs: Home, Ledger, Reports, Accounts, Settings */}
          {activeTab === 'home' && (
            <OverviewTab
              members={appState.members}
              transactions={appState.transactions}
              monthlySales={appState.monthlySales}
              submissions={appState.memberTakaJoma}
              netSummary={netSummary}
              selectedMonth={selectedMonth}
              scope={reportScope}
              onChangeMonth={(ym) => {
                setSelectedMonth(ym);
                setReportScope('selected_month');
              }}
              onAddMember={handleSaveMember}
              onUpdateDepositStatus={handleUpdateDepositStatus}
              onDeleteDeposit={handleDeleteDeposit}
              onLoadSampleData={handleLoadSampleData}
              onNavigate={handleNavigate}
            />
          )}

          {activeTab === 'rangpur_report' && (
            <DepotWiseDetailReport
              members={appState.members}
              monthlySales={appState.monthlySales}
              submissions={appState.memberTakaJoma}
              selectedMonth={selectedMonth}
              scope={reportScope}
              onSelectMonth={(nextMonth) => setSelectedMonth(nextMonth || currentYearMonth())}
              onChangeScope={setReportScope}
              adjResetNonce={sheetAdjResetNonce}
              onSheetPrefsChange={scheduleSheetPrefsCloudSync}
              onNavigateToDeposits={() => handleNavigate('settings', 'member_taka_joma')}
              onUpdateDeposit={handleUpdateDeposit}
              onUpdateDepositStatus={handleUpdateDepositStatus}
              onDeleteDeposit={handleDeleteDeposit}
            />
          )}

          {activeTab === 'weekly_collection' && (
            <WeeklyCollectionTab
              members={appState.members}
              monthlySales={appState.monthlySales}
              submissions={appState.memberTakaJoma}
              selectedMonth={selectedMonth}
              onSelectMonth={(nextMonth) => setSelectedMonth(nextMonth || currentYearMonth())}
              onNavigateToDeposits={() => handleNavigate('settings', 'member_taka_joma')}
              adjResetNonce={sheetAdjResetNonce}
              onSheetPrefsChange={scheduleSheetPrefsCloudSync}
            />
          )}

          {activeTab === 'national_forecast' && (
            <NationalForecastTab
              members={appState.members}
              monthlySales={appState.monthlySales}
              submissions={appState.memberTakaJoma}
              selectedMonth={selectedMonth}
              onSelectMonth={(nextMonth) => setSelectedMonth(nextMonth || currentYearMonth())}
              adjResetNonce={sheetAdjResetNonce}
              onSheetPrefsChange={scheduleSheetPrefsCloudSync}
            />
          )}

          {activeTab === 'store' && (
            <StoreTab
              members={appState.members}
              selectedSubPage={stockSubPage}
              adjResetNonce={sheetAdjResetNonce}
              onSheetPrefsChange={scheduleSheetPrefsCloudSync}
              onRequireAdminReset={requestAdminDeleteConfirm}
            />
          )}

          {activeTab === 'ledger' && (
            <LedgerTab
              transactions={appState.transactions}
              submissions={appState.memberTakaJoma}
              selectedMonth={selectedMonth}
              scope={reportScope}
              onAddTransaction={handleAddTransaction}
              onDeleteTransaction={handleDeleteTransaction}
              onUpdateDepositStatus={handleUpdateDepositStatus}
              onDeleteDeposit={handleDeleteDeposit}
              onNavigate={handleNavigate}
            />
          )}

          {activeTab === 'reports' && (
            <ReportsTab
              members={appState.members}
              transactions={appState.transactions}
              monthlySales={appState.monthlySales}
              submissions={appState.memberTakaJoma}
              netSummary={netSummary}
              selectedMonth={selectedMonth}
              scope={reportScope}
              selectedCategory={reportCategory}
              onSelectMonth={(nextMonth) => setSelectedMonth(nextMonth || currentYearMonth())}
              onChangeScope={setReportScope}
              onOpenReportsPopup={() => setIsReportsPopupOpen(true)}
              onNavigate={handleNavigate}
            />
          )}

          {activeTab === 'accounts' && (
            <AccountsTab
              accountsBreakdown={accountsBreakdown}
              transactions={appState.transactions}
              submissions={appState.memberTakaJoma}
              members={appState.members}
              selectedMonth={selectedMonth}
              activeSubPage={accountSubPage}
              onDeleteTransaction={handleDeleteTransaction}
              onDeleteDeposit={handleDeleteDeposit}
            />
          )}

          {activeTab === 'doctors_honorarium' && (
            <DoctorsHonorariumPanel
              members={appState.members}
              monthlySales={appState.monthlySales}
              defaultMonth={selectedMonth}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsTab
              appState={appState}
              activeSubPage={settingsSubPage}
              onSelectSubPage={(sub) => {
                if (sub === 'main') {
                  setIsSettingsPopupOpen(true);
                } else {
                  setSettingsSubPage(sub);
                }
              }}
              onOpenSettingsPopup={() => setIsSettingsPopupOpen(true)}
              selectedMonth={selectedMonth}
              scope={reportScope}
              netSummary={netSummary}
              cloudUser={cloudUser}
              cloudError={cloudError}
              cloudBusy={cloudBusy}
              autoSyncEnabled={autoSyncEnabled}
              lastCloudSyncAtMs={lastCloudSyncAtMs}
              preferredCloudEmail={preferredCloudEmail}
              driveAccessToken={driveAccessToken}
              driveBusy={driveBusy}
              driveSyncing={driveSyncing}
              driveError={driveError}
              drivePrefs={drivePrefs}
              voicePrefs={voicePrefs}
              onToggleAutoSync={handleToggleAutoSync}
              onUpdateVoicePrefs={handleUpdateVoicePrefs}
              onUpdatePreferredCloudEmail={handleUpdatePreferredCloudEmail}
              onGoogleSignIn={handleGoogleSignIn}
              onGoogleRefresh={() => setCloudRefreshNonce((n) => n + 1)}
              onPushLocalToCloud={handlePushLocalToCloud}
              onGoogleSignOut={handleGoogleSignOut}
              onConnectDrive={handleConnectDrive}
              onDisconnectDrive={handleDisconnectDrive}
              onUpdateDrivePrefs={handleUpdateDrivePrefs}
              onClearDriveError={() => setDriveError('')}
              onApplyDriveRestore={handleApplyDriveRestore}
              onSyncDriveMetaToCloud={handleSyncDriveMetaToCloud}
              onImportBackupJson={handleImportBackupJson}
              onExportBackupJson={handleExportBackupJson}
              onDownloadBundleZip={handleDownloadBundleZip}
              onUpdateOnlinePayment={handleUpdateOnlinePayment}
              onAddTransaction={handleAddTransaction}
              onSaveMember={handleSaveMember}
              onBulkSaveMembers={handleBulkSaveMembers}
              onToggleMemberActive={handleToggleMemberActive}
              onDeleteMember={handleDeleteMember}
              onSubmitDeposit={handleSubmitDeposit}
              onUpdateDepositStatus={handleUpdateDepositStatus}
              onUpdateDeposit={handleUpdateDeposit}
              onDeleteDeposit={handleDeleteDeposit}
              hasPreResetBackup={hasPreResetBackup}
              onRestorePreResetBackup={handleRestorePreResetBackup}
              onSaveSalesRecord={handleSaveSalesRecord}
              onBulkSaveSales={handleBulkSaveSales}
              onDeleteSalesRecord={handleDeleteSalesRecord}
              onClearSalesMonth={handleClearSalesMonth}
              onSetAdminPin={handleSetAdminPin}
              onUpdateAdminAuth={handleUpdateAdminAuth}
              onUpdateMemberCredentials={handleUpdateMemberCredentials}
              cyberSecurityConfig={cyberSecurityConfig}
              onUpdateCyberSecurityConfig={handleUpdateCyberSecurityConfig}
              memberLocations={memberLocations}
              onDeleteMemberLocation={async (memberId) => {
                const targetLoc = memberLocations.find((item) => item.memberId === memberId);
                const label = targetLoc?.name || 'this member';
                await requestAdminDeleteConfirm(
                  'Delete Live Location Record',
                  `Remove the saved GPS location record for ${label}? Enter Admin password to confirm.`,
                  async () => {
                    setMemberLocations((prev) =>
                      prev.filter((item) => item.memberId !== memberId)
                    );
                    const activeUid = cloudUserRef.current?.uid;
                    if (activeUid) {
                      await deleteCloudMemberLocation(activeUid, memberId);
                    }
                    showPopup('Deleted Successfully!', `Location removed for ${label}.`, 'delete');
                    pushSmsNotification('Location Deleted', `Location removed for ${label}.`, 'delete');
                  }
                );
              }}
              onLockSession={() => handleAppLogout('manual')}
              onLoadSampleData={handleLoadSampleData}
              onResetLocalData={handleResetLocalData}
              onRequireAdminDelete={requestAdminDeleteConfirm}
            />
          )}
        </main>
      </div>

      <MobileBottomNav
        activeTab={activeTab}
        highlightedTab={
          isAccountsPopupOpen
            ? 'accounts'
            : isWeeklyPopupOpen
              ? 'weekly_collection'
              : isStockPopupOpen
                ? 'store'
                : isSettingsPopupOpen
                  ? 'settings'
                  : isReportsPopupOpen
                    ? 'reports'
                    : null
        }
        onSelectTab={(tab) => {
          if (tab === 'weekly_collection') {
            setIsSettingsPopupOpen(false);
            setIsReportsPopupOpen(false);
            setIsStockPopupOpen(false);
            setIsAccountsPopupOpen(false);
            setIsWeeklyPopupOpen(true);
            return;
          }
          handleNavigate(tab);
        }}
        pendingDepositCount={pendingDepositCount}
      />

      <SettingsPopupModal
        isOpen={isSettingsPopupOpen}
        appState={appState}
        cloudUser={cloudUser}
        driveConnected={Boolean(drivePrefs.driveConnected || driveAccessToken)}
        cyberSecurityConfig={cyberSecurityConfig}
        memberLocations={memberLocations}
        activeSubPage={settingsSubPage}
        isSettingsTabActive={activeTab === 'settings'}
        onSelectSubPage={(sub) => handleNavigate('settings', sub)}
        onClose={() => setIsSettingsPopupOpen(false)}
      />

      <ReportsPopupModal
        isOpen={isReportsPopupOpen}
        selectedCategory={reportCategory}
        isReportsTabActive={activeTab === 'reports'}
        periodLabel={
          reportScope === 'selected_month' ? formatDisplayMonth(selectedMonth) : 'All Months'
        }
        onSelectCategory={(cat) => handleNavigate('reports', undefined, cat)}
        onClose={() => setIsReportsPopupOpen(false)}
      />

      <StockPopupModal
        isOpen={isStockPopupOpen}
        selectedSubPage={stockSubPage}
        isStockTabActive={activeTab === 'store'}
        onSelectSubPage={(sub) => handleNavigate('store', undefined, undefined, sub)}
        onClose={() => setIsStockPopupOpen(false)}
      />

      <WeeklyCollectionPopupModal
        isOpen={isWeeklyPopupOpen}
        activeTab={activeTab}
        onSelectItem={(target) => handleNavigate(target)}
        onClose={() => setIsWeeklyPopupOpen(false)}
      />

      <AccountsPopupModal
        isOpen={isAccountsPopupOpen}
        activeSubPage={accountSubPage}
        isAccountsTabActive={activeTab === 'accounts'}
        onSelectSubPage={(sub) => handleNavigate('accounts', undefined, undefined, undefined, sub)}
        onClose={() => setIsAccountsPopupOpen(false)}
      />

      <AdminDeletePasswordModal
        isOpen={Boolean(pendingDeleteAction)}
        title={pendingDeleteAction?.title || 'Admin Permission Required'}
        description={pendingDeleteAction?.description || ''}
        adminLoginId={appState.adminAuth.loginId || 'rangpur'}
        onVerifyPassword={(password) => verifyAdminPermissionPassword(password)}
        onConfirm={async () => {
          const current = pendingDeleteAction;
          if (!current) return;
          setPendingDeleteAction(null);
          void current.execute();
          current.resolve(true);
        }}
        onCancel={() => {
          const current = pendingDeleteAction;
          setPendingDeleteAction(null);
          current?.resolve(false);
        }}
      />

      {privacyBlurred && (
        <div
          className="no-print fixed inset-0 z-[100] flex flex-col items-center justify-center bg-white/95 backdrop-blur-xl text-center p-6"
          onClick={() => setPrivacyBlurred(false)}
        >
          <ShieldCheck className="h-12 w-12 text-black mb-3" />
          <p className="text-base font-bold text-black">Privacy Shield Active</p>
          <p className="text-xs text-black mt-1">
            Click anywhere or return to this tab to continue.
          </p>
        </div>
      )}

      <OfflineIndicator />
      <ActivityToastBanner
        notification={activeToast}
        onDismiss={() => setActiveToast(null)}
      />
      <SuccessPopup popup={popup} onClose={() => setPopup(null)} />
    </div>
  );
}

import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { FirebaseApp, getApp, getApps, initializeApp } from 'firebase/app';
import {
  Auth,
  GoogleAuthProvider,
  User,
  browserLocalPersistence,
  browserSessionPersistence,
  getAuth,
  getRedirectResult,
  inMemoryPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import {
  getLiveWebsiteBaseUrl,
  getPublicWebsiteBaseUrl,
  isDistributionMember,
} from '../utils/depotCalculators';
import {
  Firestore,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  initializeFirestore,
  limit,
  memoryLocalCache,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  getFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  AccountType,
  DepotAppState,
  HisabTransaction,
  Member,
  MemberLiveLocation,
  MemberTakaJoma,
  MonthlySalesRecord,
  OnlinePaymentConfig,
  TakaJomaStatus,
  TxType,
} from '../types/depot';

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
const RAW_FIRESTORE_DATABASE_ID = (
  firebaseConfig as { firestoreDatabaseId?: string }
).firestoreDatabaseId;
export const FIRESTORE_DATABASE_ID = RAW_FIRESTORE_DATABASE_ID || '';
export const DEFAULT_CLOUD_SYNC_EMAIL = 'albionrxdivision@gmail.com';
export const GOOGLE_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
export const WORKSPACE_SCOPES = [GOOGLE_DRIVE_SCOPE, GMAIL_SEND_SCOPE] as const;

export const DEFAULT_WEB_AUTH_BRIDGE_ORIGIN =
  'https://ais-pre-btgdmdznddcfkdqv5ri5nb-694116387771.asia-northeast1.run.app';
export const WEB_AUTH_MSG_TYPE = 'rangpur_depot_web_auth';
const ALLOWED_WEB_AUTH_RETURN_HOSTS = new Set<string>([
  'albionrxdivision-svg.github.io',
]);

export function getWebAuthBridgeOrigin(): string {
  const configured = String(import.meta.env.VITE_AUTH_BRIDGE_URL || '').trim();
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'https:') return parsed.origin;
    } catch {
      // Fall through to default
    }
  }
  return DEFAULT_WEB_AUTH_BRIDGE_ORIGIN;
}

export function isAllowedWebAuthReturnOrigin(rawOrigin: string): boolean {
  if (!rawOrigin || typeof rawOrigin !== 'string') return false;
  try {
    const parsed = new URL(rawOrigin);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (ALLOWED_WEB_AUTH_RETURN_HOSTS.has(host)) return true;
    if (typeof window !== 'undefined' && host === window.location.hostname.toLowerCase()) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

const COL_TRANSACTIONS = 'transactions';
const COL_MEMBERS = 'members';
const COL_TAKA_JOMA = 'takaJoma';
const COL_MONTHLY_SALES = 'monthlySales';
const COL_APP_CONFIG = 'appConfig';
const COL_MEMBER_LOCATIONS = 'memberLocations';

const MAX_AMOUNT = 1_000_000_000;
const ISO_DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const YEAR_MONTH_RE = /^[0-9]{4}-[0-9]{2}$/;
const PBKDF2_RE = /^pbkdf2_sha256\$[0-9]+\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;
let connectionTested = false;
let cachedDriveAccessToken: string | null = null;
let cachedDriveTokenExpiresAtMs = 0;
let gsiLoadPromise: Promise<boolean> | null = null;

async function testConnection(db: Firestore): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export function setDriveAccessToken(token: string | null, expiresInSec = 3500): void {
  if (!token) {
    cachedDriveAccessToken = null;
    cachedDriveTokenExpiresAtMs = 0;
    return;
  }
  const safeExpiresInSec = Number.isFinite(expiresInSec) && expiresInSec > 60 ? expiresInSec : 3500;
  const expiresAtMs = Date.now() + safeExpiresInSec * 1000;
  cachedDriveAccessToken = token;
  cachedDriveTokenExpiresAtMs = expiresAtMs;
}

export function getDriveAccessToken(): string | null {
  if (cachedDriveAccessToken) {
    if (!cachedDriveTokenExpiresAtMs || cachedDriveTokenExpiresAtMs > Date.now() + 15_000) {
      return cachedDriveAccessToken;
    }
    setDriveAccessToken(null);
  }
  return null;
}

export function clearDriveAccessToken(): void {
  setDriveAccessToken(null);
}

function ensureFirebase(): { app: FirebaseApp; auth: Auth; db: Firestore } {
  if (!cachedApp) {
    cachedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  }
  if (!cachedAuth) {
    cachedAuth = getAuth(cachedApp);
    if (typeof window !== 'undefined') {
      void setPersistence(cachedAuth, browserLocalPersistence)
        .catch(() => setPersistence(cachedAuth!, browserSessionPersistence))
        .catch(() => setPersistence(cachedAuth!, inMemoryPersistence))
        .catch(() => {});
    }
  }
  if (!cachedDb) {
    const canUseIndexedDb = (() => {
      try {
        return typeof window !== 'undefined' && Boolean(window.indexedDB);
      } catch {
        return false;
      }
    })();
    const initDbWithMemoryFallback = () => {
      const memSettings = {
        experimentalAutoDetectLongPolling: true,
        localCache: memoryLocalCache(),
      };
      try {
        return RAW_FIRESTORE_DATABASE_ID
          ? initializeFirestore(cachedApp!, memSettings, RAW_FIRESTORE_DATABASE_ID)
          : initializeFirestore(cachedApp!, memSettings);
      } catch {
        return RAW_FIRESTORE_DATABASE_ID
          ? getFirestore(cachedApp!, RAW_FIRESTORE_DATABASE_ID)
          : getFirestore(cachedApp!);
      }
    };
    if (canUseIndexedDb) {
      try {
        const persistentSettings = {
          experimentalAutoDetectLongPolling: true,
          localCache: persistentLocalCache({
            tabManager: persistentMultipleTabManager(),
          }),
        };
        cachedDb = RAW_FIRESTORE_DATABASE_ID
          ? initializeFirestore(cachedApp, persistentSettings, RAW_FIRESTORE_DATABASE_ID)
          : initializeFirestore(cachedApp, persistentSettings);
      } catch {
        cachedDb = initDbWithMemoryFallback();
      }
    } else {
      cachedDb = initDbWithMemoryFallback();
    }
  }
  if (!connectionTested && typeof window !== 'undefined') {
    connectionTested = true;
    void testConnection(cachedDb);
  }
  return { app: cachedApp, auth: cachedAuth, db: cachedDb };
}

function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const currentUser = cachedAuth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

if (typeof window !== 'undefined') {
  ensureFirebase();
  if (shouldUseGsiForCurrentHost()) {
    void loadGoogleGsiScript();
  }
}

export function sanitizeId(rawId: string): string {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  return cleaned || `web_${Date.now()}`;
}

function todayIsoFallback(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function clampAmount(raw: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, MAX_AMOUNT);
}

function normalizeTxType(raw: unknown): TxType {
  const v = String(raw || '').trim().toLowerCase();
  return v === 'expense' ? 'expense' : 'income';
}

function normalizeAccountType(raw: unknown): AccountType {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'bank') return 'bank';
  if (v === 'mobile_bank' || v === 'mobilebank' || v === 'mfs') return 'mobile_bank';
  return 'cash';
}

function normalizeStatus(raw: unknown): TakaJomaStatus {
  const v = String(raw || '').trim().toUpperCase();
  if (v === 'PENDING') return 'PENDING';
  if (v === 'REJECTED') return 'REJECTED';
  return 'APPROVED';
}

export function extractCloudErrorMessage(err: unknown, fallback: string): string {
  if (!err) return fallback;
  const rawMessage =
    typeof err === 'string'
      ? err
      : typeof err === 'object' && 'message' in err
        ? String((err as { message?: unknown }).message || '').trim()
        : '';
  if (!rawMessage) return fallback;
  if (rawMessage.startsWith('{') && rawMessage.includes('"operationType"')) {
    try {
      const parsed = JSON.parse(rawMessage) as Partial<FirestoreErrorInfo>;
      if (parsed.error && typeof parsed.error === 'string') {
        return parsed.error;
      }
    } catch {
      // Fall through to raw message
    }
  }
  return rawMessage;
}

export function subscribeAuthUser(
  callback: (user: User | null, accessToken: string | null) => void
): () => void {
  const { auth } = ensureFirebase();
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      clearDriveAccessToken();
      callback(null, null);
      return;
    }
    callback(user, getDriveAccessToken());
  });
}

export function isNativeCapacitor(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export async function consumeGoogleRedirectResult(): Promise<{
  user: User | null;
  accessToken?: string | null;
  apkDeepLinkUrl?: string;
  error?: unknown;
}> {
  const { auth } = ensureFirebase();
  try {
    const res = await getRedirectResult(auth);
    let apkDeepLinkUrl: string | undefined;
    let accessToken: string | null = null;
    if (res) {
      const cred = GoogleAuthProvider.credentialFromResult(res);
      if (cred?.accessToken) {
        setDriveAccessToken(cred.accessToken);
        accessToken = cred.accessToken;
      }
      if (cred?.idToken || cred?.accessToken) {
        const params = new URLSearchParams();
        if (cred.idToken) params.set('idToken', cred.idToken);
        if (cred.accessToken) params.set('accessToken', cred.accessToken);
        apkDeepLinkUrl = `rangpurdepot://google-auth#${params.toString()}`;
      }
    }
    return { user: res?.user || null, accessToken, apkDeepLinkUrl };
  } catch (err: unknown) {
    return { user: null, accessToken: null, error: err };
  }
}

export async function signInWithGoogleForApkBridge(loginHintEmail?: string): Promise<string> {
  const { auth } = ensureFirebase();
  const provider = new GoogleAuthProvider();
  const customParams: Record<string, string> = { prompt: 'select_account' };
  const cleanHint = (loginHintEmail || '').trim();
  if (cleanHint && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanHint)) {
    customParams.login_hint = cleanHint;
  }
  provider.setCustomParameters(customParams);
  try {
    const res = await signInWithPopup(auth, provider);
    const cred = GoogleAuthProvider.credentialFromResult(res);
    if (!cred?.idToken && !cred?.accessToken) {
      throw new Error('Could not obtain Google OAuth token.');
    }
    const params = new URLSearchParams();
    if (cred.idToken) params.set('idToken', cred.idToken);
    if (cred.accessToken) params.set('accessToken', cred.accessToken);
    return `rangpurdepot://google-auth#${params.toString()}`;
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      await signInWithRedirect(auth, provider);
      return '';
    }
    throw err;
  }
}

export async function signInWithGoogleForWebBridge(
  includeDriveScope = false,
  loginHintEmail?: string
): Promise<{ idToken?: string; accessToken?: string; email?: string }> {
  const { auth } = ensureFirebase();
  const provider = new GoogleAuthProvider();
  if (includeDriveScope) {
    for (const scope of WORKSPACE_SCOPES) {
      provider.addScope(scope);
    }
  }
  const customParams: Record<string, string> = {};
  const cleanHint = (loginHintEmail || '').trim();
  if (loginHintEmail === '') {
    customParams.prompt = 'select_account';
  } else if (cleanHint && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanHint)) {
    customParams.login_hint = cleanHint;
  }
  if (Object.keys(customParams).length > 0) {
    provider.setCustomParameters(customParams);
  }
  const res = await signInWithPopup(auth, provider);
  const cred = GoogleAuthProvider.credentialFromResult(res);
  if (!cred?.idToken && !cred?.accessToken) {
    throw new Error('Could not obtain Google sign-in token.');
  }
  return {
    idToken: cred.idToken || undefined,
    accessToken: cred.accessToken || undefined,
    email: res.user.email || undefined,
  };
}

export async function signInWithGoogleViaWebBridge(
  loginHintEmail?: string,
  includeDriveScope = false
): Promise<User> {
  if (typeof window === 'undefined') {
    throw new Error('Web Auth Bridge requires a browser window.');
  }
  const bridgeOrigin = getWebAuthBridgeOrigin();
  if (bridgeOrigin === window.location.origin) {
    throw new Error(
      `Google Sign-In is blocked on "${window.location.hostname}" because it is not listed under Firebase Authorized domains.`
    );
  }

  const params = new URLSearchParams({
    web_auth_bridge: '1',
    origin: window.location.origin,
    scope: includeDriveScope ? 'drive' : 'basic',
  });
  if (loginHintEmail === '') {
    params.set('select_account', '1');
  } else if (loginHintEmail && loginHintEmail.trim()) {
    params.set('hint', loginHintEmail.trim());
  }
  const bridgeUrl = `${bridgeOrigin}/?${params.toString()}`;

  const width = 500;
  const height = 640;
  const left = Math.max(0, window.screenX + (window.outerWidth - width) / 2);
  const top = Math.max(0, window.screenY + (window.outerHeight - height) / 2);
  const popup = window.open(
    bridgeUrl,
    'rangpur_depot_google_auth_bridge',
    `width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`
  );
  if (!popup) {
    throw new Error(
      'Popup was blocked by your browser. Please allow popups for this site and click Sign in with Google again.'
    );
  }

  const tokenPayload = await new Promise<{
    idToken?: string;
    accessToken?: string;
    email?: string;
  }>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      window.clearInterval(closedPoll);
      window.clearTimeout(timeoutId);
    };
    const finishOk = (data: { idToken?: string; accessToken?: string; email?: string }) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(data);
    };
    const finishErr = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== bridgeOrigin) return;
      if (event.source !== popup) return;
      const data = event.data as {
        type?: string;
        idToken?: string;
        accessToken?: string;
        email?: string;
        error?: string;
      } | null;
      if (!data || data.type !== WEB_AUTH_MSG_TYPE) return;
      if (data.error) {
        finishErr(new Error(data.error));
        return;
      }
      if (!data.idToken && !data.accessToken) {
        finishErr(new Error('Google Sign-In bridge did not return credentials.'));
        return;
      }
      finishOk({
        idToken: data.idToken,
        accessToken: data.accessToken,
        email: data.email,
      });
    };

    window.addEventListener('message', onMessage);
    const closedPoll = window.setInterval(() => {
      if (popup.closed) {
        finishErr(
          new Error('Google Sign-In window was closed before finishing. Please try again.')
        );
      }
    }, 450);
    const timeoutId = window.setTimeout(() => {
      finishErr(new Error('Google Sign-In timed out. Please try again.'));
    }, 180_000);
  });

  const { auth } = ensureFirebase();
  let res;
  try {
    const credential = GoogleAuthProvider.credential(
      tokenPayload.idToken || null,
      tokenPayload.accessToken || undefined
    );
    res = await signInWithCredential(auth, credential);
  } catch (credErr) {
    if (tokenPayload.accessToken && tokenPayload.idToken) {
      const accessOnlyCred = GoogleAuthProvider.credential(null, tokenPayload.accessToken);
      res = await signInWithCredential(auth, accessOnlyCred);
    } else {
      throw credErr;
    }
  }
  if (tokenPayload.accessToken && includeDriveScope) {
    setDriveAccessToken(tokenPayload.accessToken);
  }
  return res.user;
}

export function setupCapacitorGoogleAuthListener(
  onUser: (user: User) => void,
  onError: (err: unknown) => void
): () => void {
  if (!isNativeCapacitor()) return () => {};
  let removed = false;
  const listenerPromise = CapacitorApp.addListener('appUrlOpen', async ({ url }) => {
    if (removed || !url || !url.startsWith('rangpurdepot://google-auth')) return;
    try {
      const fragment = url.includes('#') ? url.split('#')[1] : url.split('?')[1] || '';
      const params = new URLSearchParams(fragment);
      const idToken = params.get('idToken') || undefined;
      const accessToken = params.get('accessToken') || undefined;
      if (!idToken && !accessToken) {
        throw new Error('Missing Google credentials in deep link response.');
      }
      const { auth } = ensureFirebase();
      const credential = GoogleAuthProvider.credential(idToken, accessToken);
      const res = await signInWithCredential(auth, credential);
      if (accessToken) {
        setDriveAccessToken(accessToken);
      }
      await Browser.close().catch(() => {});
      onUser(res.user);
    } catch (err) {
      await Browser.close().catch(() => {});
      onError(err);
    }
  });

  return () => {
    removed = true;
    void listenerPromise.then((handle) => handle.remove()).catch(() => {});
  };
}

function isLocalEmbeddedAssetHost(): boolean {
  if (typeof window === 'undefined') return false;
  if (isNativeCapacitor()) return false;
  if (window.location.hostname === 'appassets.local') return true;
  if (window.location.hostname === 'localhost' && !window.location.port) return true;
  return false;
}

function isInsideIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

function shouldUseGsiForCurrentHost(): boolean {
  if (typeof window === 'undefined') return false;
  if (isNativeCapacitor() || isLocalEmbeddedAssetHost()) return false;
  const host = window.location.hostname.toLowerCase();
  // GIS initTokenClient requires the exact page origin in Google Cloud Authorized JavaScript origins.
  // Firebase Auth signInWithPopup/Redirect routes via firebaseapp.com/__/auth/handler, so external
  // hosts like *.github.io work with zero Error 400: origin_mismatch once added to Firebase Authorized domains.
  return (
    host.endsWith('.run.app') ||
    host.endsWith('.firebaseapp.com') ||
    host.endsWith('.web.app') ||
    host === 'localhost' ||
    host === '127.0.0.1'
  );
}

export async function signInWithGoogleCloud(
  overrideWebsiteUrl?: string,
  loginHintEmail?: string,
  extraScopes: readonly string[] = [],
  allowScopeFallback = true
): Promise<User | null> {
  if (isNativeCapacitor()) {
    const cleanOverride = (overrideWebsiteUrl || '').trim();
    const isUsablePublicOverride =
      Boolean(cleanOverride) &&
      /^https:\/\//i.test(cleanOverride) &&
      !cleanOverride.includes('localhost') &&
      !cleanOverride.includes('appassets.local') &&
      !cleanOverride.includes('ais-dev-');
    const baseUrl = isUsablePublicOverride ? cleanOverride : getPublicWebsiteBaseUrl();
    const sep = baseUrl.includes('?') ? '&' : '?';
    const bridgeUrl = `${baseUrl}${sep}apk_auth=1`;
    await Browser.open({ url: bridgeUrl });
    return null;
  }

  if (isLocalEmbeddedAssetHost()) {
    throw new Error(
      'Google Sign-In cannot run on an offline local asset host. Open the live website in any browser (Chrome, Safari, Edge, Firefox) to connect Google Sync.'
    );
  }
  const { auth } = ensureFirebase();
  const buildProvider = (scopes: readonly string[]) => {
    const provider = new GoogleAuthProvider();
    for (const scope of scopes) {
      provider.addScope(scope);
    }
    const customParams: Record<string, string> = {
      prompt: 'select_account',
    };
    const cleanHint = (loginHintEmail || '').trim();
    if (cleanHint && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanHint)) {
      customParams.login_hint = cleanHint;
    }
    provider.setCustomParameters(customParams);
    return provider;
  };

  const provider = buildProvider(extraScopes);
  try {
    const res = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(res);
    if (credential?.accessToken && extraScopes.includes(GOOGLE_DRIVE_SCOPE)) {
      setDriveAccessToken(credential.accessToken);
    }
    return res.user;
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';

    if (
      allowScopeFallback &&
      extraScopes.length > 0 &&
      (code === 'auth/access-denied' || code === 'auth/unauthorized-client')
    ) {
      const basicRes = await signInWithPopup(auth, buildProvider([]));
      return basicRes.user;
    }

    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      code === 'auth/web-storage-unsupported'
    ) {
      if (isInsideIframe()) {
        throw new Error(
          'Sign-in popup was blocked inside this embedded frame. Please allow popups or open this website in a new browser tab to sign in with any Gmail account.'
        );
      }
      try {
        await signInWithRedirect(auth, provider);
        return null;
      } catch (redirectErr: unknown) {
        const redirectCode =
          typeof redirectErr === 'object' && redirectErr && 'code' in redirectErr
            ? String((redirectErr as { code?: unknown }).code || '')
            : '';
        if (redirectCode === 'auth/disallowed-useragent') {
          throw new Error(
            'This in-app browser blocks Google Sign-In. Please open the website in Chrome, Safari, Edge, or Firefox in a new tab.'
          );
        }
        throw new Error(
          'This browser blocked the Google Sign-In popup. Please allow popups or open the website in a standard browser tab (Chrome/Safari).'
        );
      }
    }

    if (code === 'auth/disallowed-useragent') {
      throw new Error(
        'This in-app browser blocks Google Sign-In. Please open the website in a standard browser tab (Chrome, Safari, Edge, or Firefox).'
      );
    }

    if (code === 'auth/cancelled-popup-request') {
      throw new Error('Previous Google Sign-In popup was cancelled. Please click Sign in with Google once.');
    }

    if (code === 'auth/popup-closed-by-user') {
      const isDriveFlow = extraScopes.includes(GOOGLE_DRIVE_SCOPE);
      if (isInsideIframe()) {
        throw new Error(
          isDriveFlow
            ? 'Google Drive popup was closed before finishing inside this embedded preview (or showed Error 403: access_denied). Open App in New Tab or add your Gmail under Google Cloud Test users / Publish App below.'
            : 'Google Sign-In popup was closed before finishing inside this embedded preview. Click "Open App in New Tab" below to sign in smoothly with any Gmail account.'
        );
      }
      throw new Error(
        isDriveFlow
          ? 'Google Drive popup was closed before finishing. If Google showed Error 403: access_denied (Testing mode), open Google Cloud Audience below to add your Gmail to Test users or click "Publish App".'
          : 'Google Sign-In popup was closed before finishing. Click Sign in with Google again or use Redirect Sign-In below.'
      );
    }

    if (code === 'auth/access-denied' || code === 'auth/unauthorized-client') {
      throw new Error(
        'Access blocked: This project is in Google OAuth Testing mode. Open Google Cloud Audience below and click "Publish App" (or add the Gmail under Test users) so any Gmail can sign in.'
      );
    }

    if (code === 'auth/unauthorized-domain') {
      const isDriveFlow = extraScopes.includes(GOOGLE_DRIVE_SCOPE);
      // Go straight to the authorized Web Auth Bridge popup to preserve browser user activation
      // and avoid a second origin_mismatch popup from GIS on unauthorized origins.
      try {
        return await signInWithGoogleViaWebBridge(loginHintEmail, isDriveFlow);
      } catch (bridgeErr: unknown) {
        const bridgeMsg =
          bridgeErr instanceof Error ? bridgeErr.message : String(bridgeErr || '');
        const enriched = new Error(
          `Google Sign-In is blocked on "${window.location.hostname}" because it is not listed under Firebase Authorized domains.${
            bridgeMsg ? ` (${bridgeMsg})` : ''
          }`
        ) as Error & { code?: string };
        enriched.code = 'auth/unauthorized-domain';
        throw enriched;
      }
    }

    throw err;
  }
}

export async function signInWithGoogleRedirectFallback(
  loginHintEmail?: string,
  includeDriveScope = false
): Promise<void> {
  if (isInsideIframe()) {
    throw new Error(
      'Redirect sign-in cannot run inside an embedded frame. Click "Open App in New Tab" first.'
    );
  }
  const { auth } = ensureFirebase();
  const provider = new GoogleAuthProvider();
  if (includeDriveScope) {
    for (const scope of WORKSPACE_SCOPES) {
      provider.addScope(scope);
    }
  }
  const customParams: Record<string, string> = {};
  const cleanHint = (loginHintEmail || '').trim();
  if (loginHintEmail === '') {
    customParams.prompt = 'select_account';
  } else if (cleanHint && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanHint)) {
    customParams.login_hint = cleanHint;
  }
  if (Object.keys(customParams).length > 0) {
    provider.setCustomParameters(customParams);
  }
  await signInWithRedirect(auth, provider);
}

interface GoogleGsiWindow extends Window {
  google?: {
    accounts?: {
      oauth2?: {
        initTokenClient: (config: {
          client_id: string;
          scope: string;
          hint?: string;
          prompt?: string;
          callback: (resp: {
            access_token?: string;
            expires_in?: number;
            error?: string;
          }) => void;
          error_callback?: (err: { type?: string; message?: string }) => void;
        }) => {
          requestAccessToken: (overrideConfig?: { prompt?: string; hint?: string }) => void;
        };
      };
    };
  };
}

function loadGoogleGsiScript(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(false);
  }
  const w = window as GoogleGsiWindow;
  if (w.google?.accounts?.oauth2?.initTokenClient) {
    return Promise.resolve(true);
  }
  if (gsiLoadPromise) return gsiLoadPromise;

  gsiLoadPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      const started = Date.now();
      const poll = () => {
        if ((window as GoogleGsiWindow).google?.accounts?.oauth2?.initTokenClient) {
          resolve(true);
          return;
        }
        if (Date.now() - started > 4500) {
          resolve(false);
          return;
        }
        setTimeout(poll, 120);
      };
      poll();
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(Boolean((window as GoogleGsiWindow).google?.accounts?.oauth2));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });

  return gsiLoadPromise;
}

export async function refreshDriveAccessTokenSilently(
  loginHintEmail?: string
): Promise<string | null> {
  const existing = getDriveAccessToken();
  if (existing) return existing;

  const clientId = (firebaseConfig as { oAuthClientId?: string }).oAuthClientId || '';
  if (!clientId || !shouldUseGsiForCurrentHost()) {
    return null;
  }

  const loaded = await loadGoogleGsiScript();
  if (!loaded) return null;

  const oauth2 = (window as GoogleGsiWindow).google?.accounts?.oauth2;
  if (!oauth2?.initTokenClient) return null;

  return new Promise<string | null>((resolve) => {
    let settled = false;
    const finish = (token: string | null) => {
      if (settled) return;
      settled = true;
      resolve(token);
    };

    const timer = setTimeout(() => finish(null), 6500);
    const cleanHint = (loginHintEmail || cachedAuth?.currentUser?.email || '').trim();

    try {
      const tokenClient = oauth2.initTokenClient({
        client_id: clientId,
        scope: WORKSPACE_SCOPES.join(' '),
        ...(cleanHint ? { hint: cleanHint } : {}),
        prompt: '',
        callback: (resp) => {
          clearTimeout(timer);
          if (resp?.access_token && !resp.error) {
            setDriveAccessToken(resp.access_token, Number(resp.expires_in) || 3500);
            finish(resp.access_token);
          } else {
            finish(null);
          }
        },
        error_callback: () => {
          clearTimeout(timer);
          finish(null);
        },
      });
      tokenClient.requestAccessToken({
        prompt: '',
        ...(cleanHint ? { hint: cleanHint } : {}),
      });
    } catch {
      clearTimeout(timer);
      finish(null);
    }
  });
}

async function requestDriveAccessViaGsi(
  loginHintEmail?: string,
  skipRedirectOnPopupError = false
): Promise<{ user: User; accessToken: string; driveEmail?: string } | null> {
  const clientId = (firebaseConfig as { oAuthClientId?: string }).oAuthClientId || '';
  const oauth2 = (window as GoogleGsiWindow).google?.accounts?.oauth2;
  if (!clientId || !oauth2?.initTokenClient || !shouldUseGsiForCurrentHost()) {
    return null;
  }

  const { auth } = ensureFirebase();
  const forceSelectAccount = loginHintEmail === '';
  const cleanHint = forceSelectAccount
    ? ''
    : (loginHintEmail || auth.currentUser?.email || '').trim();

  const accessToken = await new Promise<string>((resolve, reject) => {
    let settled = false;
    const finishOk = (token: string) => {
      if (settled) return;
      settled = true;
      resolve(token);
    };
    const finishErr = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    try {
      const tokenClient = oauth2.initTokenClient({
        client_id: clientId,
        scope: `${WORKSPACE_SCOPES.join(' ')} openid email profile`,
        ...(cleanHint ? { hint: cleanHint } : {}),
        prompt: forceSelectAccount ? 'select_account' : '',
        callback: (resp) => {
          if (resp?.access_token && !resp.error) {
            setDriveAccessToken(resp.access_token, Number(resp.expires_in) || 3500);
            finishOk(resp.access_token);
            return;
          }
          const errName = String(resp?.error || '');
          if (errName === 'access_denied') {
            finishErr(
              new Error(
                'Access blocked: This project is in Google OAuth Testing mode. Open Google Cloud Audience below and click "Publish App" (or add the Gmail under Test users) to allow Google Drive access.'
              )
            );
            return;
          }
          finishErr(
            new Error(
              'Google Drive permission was not granted. Please allow Google Drive file access to continue.'
            )
          );
        },
        error_callback: (err) => {
          const errType = String(err?.type || '');
          if (errType === 'popup_failed_to_open') {
            if (!skipRedirectOnPopupError && !isInsideIframe()) {
              void signInWithGoogleRedirectFallback(
                forceSelectAccount ? '' : cleanHint,
                true
              ).catch(() => {
                finishErr(
                  new Error(
                    'Google Drive popup was blocked. Please allow popups or use Redirect Sign-In below.'
                  )
                );
              });
              return;
            }
            finishErr(
              new Error(
                isInsideIframe()
                  ? 'Google Drive popup was blocked inside this embedded frame. Click "Open App in New Tab" below to connect Google Drive smoothly.'
                  : 'Google Drive popup was blocked. Please allow popups for this site and try again.'
              )
            );
            return;
          }
          if (errType === 'popup_closed') {
            finishErr(
              new Error(
                isInsideIframe()
                  ? 'Google Drive popup was closed before finishing inside this embedded preview (or showed Error 403: access_denied). Click "Open App in New Tab" or add your Gmail under Google Cloud Test users / Publish App below.'
                  : 'Google Drive popup was closed before finishing. If Google showed Error 403: access_denied (Testing mode), open Google Cloud Audience below to add your Gmail to Test users or click "Publish App".'
              )
            );
            return;
          }
          finishErr(
            new Error(err?.message || 'Could not authorize Google Drive access. Please try again.')
          );
        },
      });

      tokenClient.requestAccessToken({
        prompt: forceSelectAccount ? 'select_account' : '',
        ...(cleanHint ? { hint: cleanHint } : {}),
      });
    } catch (err) {
      finishErr(
        err instanceof Error ? err : new Error('Could not start Google Drive authorization.')
      );
    }
  });

  let resolvedDriveEmail = cleanHint;
  try {
    const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (infoRes.ok) {
      const info = (await infoRes.json()) as { email?: string };
      if (info?.email) {
        resolvedDriveEmail = info.email.trim();
      }
    }
  } catch {
    // Keep hint fallback
  }

  if (auth.currentUser) {
    return {
      user: auth.currentUser,
      accessToken,
      driveEmail: resolvedDriveEmail || auth.currentUser.email || '',
    };
  }

  const credential = GoogleAuthProvider.credential(null, accessToken);
  const res = await signInWithCredential(auth, credential);
  return {
    user: res.user,
    accessToken,
    driveEmail: resolvedDriveEmail || res.user.email || '',
  };
}

export async function connectGoogleDriveOAuth(
  overrideWebsiteUrl?: string,
  loginHintEmail?: string
): Promise<{ user: User; accessToken: string; driveEmail?: string } | null> {
  if (shouldUseGsiForCurrentHost() && cachedAuth?.currentUser) {
    const loaded = await loadGoogleGsiScript();
    if (loaded && (window as GoogleGsiWindow).google?.accounts?.oauth2?.initTokenClient) {
      try {
        const gsiResult = await requestDriveAccessViaGsi(loginHintEmail, true);
        if (gsiResult) {
          return gsiResult;
        }
      } catch (gsiErr: unknown) {
        const gsiMsg = gsiErr instanceof Error ? gsiErr.message : String(gsiErr || '');
        const isUserCancel =
          /closed before finishing|permission was not granted|testing mode|access_denied/i.test(
            gsiMsg
          );
        if (isUserCancel) {
          throw gsiErr;
        }
        // Fall through to signInWithGoogleCloud (and Web Auth Bridge if domain is unauthorized)
      }
    }
  }

  const user = await signInWithGoogleCloud(
    overrideWebsiteUrl,
    loginHintEmail,
    WORKSPACE_SCOPES,
    false
  );
  if (!user) return null;
  const activeToken = getDriveAccessToken();
  if (!activeToken) {
    throw new Error(
      'Google Drive permission was not granted. Please select your Google account and allow Google Drive file access.'
    );
  }
  return {
    user,
    accessToken: activeToken,
    driveEmail: user.email || (loginHintEmail || '').trim() || undefined,
  };
}

export async function signOutGoogleCloud(): Promise<void> {
  const { auth } = ensureFirebase();
  clearDriveAccessToken();
  await signOut(auth);
}

export async function hasAnyCloudDepotData(uid: string): Promise<boolean> {
  const { db } = ensureFirebase();
  const cleanUid = sanitizeId(uid);
  const cols = [COL_MEMBERS, COL_TRANSACTIONS, COL_TAKA_JOMA, COL_MONTHLY_SALES];
  try {
    for (const colName of cols) {
      const snap = await getDocs(query(collection(db, 'users', cleanUid, colName), limit(1)));
      if (!snap.empty) return true;
    }
    return false;
  } catch {
    // On offline/network uncertainty, behave conservatively so we don't duplicate/overwrite
    return true;
  }
}

export async function pushAllLocalStateToCloudDetailed(
  uid: string,
  state: DepotAppState
): Promise<{ syncedCount: number; failedCount: number }> {
  let syncedCount = 0;
  let failedCount = 0;

  for (const m of state.members) {
    try {
      await writeCloudMember(uid, m);
      syncedCount++;
    } catch {
      failedCount++;
    }
  }

  for (const tx of state.transactions) {
    try {
      await writeCloudTransaction(uid, tx);
      syncedCount++;
    } catch {
      failedCount++;
    }
  }

  for (const dep of state.memberTakaJoma) {
    try {
      await writeCloudTakaJoma(uid, dep);
      syncedCount++;
    } catch {
      failedCount++;
    }
  }

  for (const rec of state.monthlySales) {
    try {
      await writeCloudMonthlySales(uid, rec);
      syncedCount++;
    } catch {
      failedCount++;
    }
  }

  try {
    await writeCloudOnlinePaymentConfig(uid, state.onlinePaymentConfig);
    syncedCount++;
  } catch {
    failedCount++;
  }

  if (state.adminAuth?.passwordHash && PBKDF2_RE.test(state.adminAuth.passwordHash)) {
    try {
      await writeCloudAdminAuth(
        uid,
        state.adminAuth.loginId || 'rangpur',
        state.adminAuth.passwordHash,
        Boolean(state.adminAuth.defaultPassword)
      );
      syncedCount++;
    } catch {
      failedCount++;
    }
  }

  if (state.memberAppDownloadUrl) {
    try {
      await writeCloudMemberAppLink(uid, state.memberAppDownloadUrl);
      syncedCount++;
    } catch {
      failedCount++;
    }
  }

  const localSheetPrefs = readLocalSheetPrefs();
  if (localSheetPrefs.salaryColLabel || Object.keys(localSheetPrefs.sheetAdjustments).length > 0) {
    try {
      await writeCloudSheetPrefs(uid, localSheetPrefs);
      syncedCount++;
    } catch {
      failedCount++;
    }
  }

  return { syncedCount, failedCount };
}

export async function pushAllLocalStateToCloud(
  uid: string,
  state: DepotAppState
): Promise<number> {
  const result = await pushAllLocalStateToCloudDetailed(uid, state);
  return result.syncedCount;
}

export interface AppConfigCloudDoc {
  id: string;
  [key: string]: unknown;
}

export interface DepotCloudHandlers {
  onTransactions: (items: HisabTransaction[]) => void;
  onMembers: (items: Member[]) => void;
  onTakaJoma: (items: MemberTakaJoma[]) => void;
  onMonthlySales: (items: MonthlySalesRecord[]) => void;
  onAppConfig: (docs: AppConfigCloudDoc[]) => void;
  onMemberLocations?: (items: MemberLiveLocation[]) => void;
  onError: (message: string) => void;
}

export function attachDepotCloudListeners(
  uid: string,
  handlers: DepotCloudHandlers
): () => void {
  const { db } = ensureFirebase();
  const cleanUid = sanitizeId(uid);

  const reportSnapshotError = (err: unknown, path: string, fallback: string) => {
    try {
      handleFirestoreError(err, OperationType.LIST, path);
    } catch (structuredErr) {
      handlers.onError(extractCloudErrorMessage(structuredErr, fallback));
    }
  };

  const unsubTx = onSnapshot(
    collection(db, 'users', cleanUid, COL_TRANSACTIONS),
    (snap) => {
      const items: HisabTransaction[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const amount = Number(d.amount) || 0;
        if (amount <= 0) return;
        items.push({
          id: docSnap.id,
          userId: String(d.ownerScope || d.userId || 'local_rafiqul'),
          type: normalizeTxType(d.type),
          amount,
          category: String(d.category || 'Other'),
          note: String(d.note || ''),
          date: String(d.date || todayIsoFallback()),
          account: normalizeAccountType(d.account),
        });
      });
      items.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      handlers.onTransactions(items);
    },
    (err) =>
      reportSnapshotError(
        err,
        `users/${cleanUid}/${COL_TRANSACTIONS}`,
        'Cloud transactions sync error.'
      )
  );

  const unsubMembers = onSnapshot(
    collection(db, 'users', cleanUid, COL_MEMBERS),
    (snap) => {
      const items: Member[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const name = String(d.name || '').trim();
        if (!name) return;
        const activeFlag = d.active !== false;
        const depotVal = String(d.depot || '').trim();
        const desigStr = String(d.designation || '');
        const roleStr = String(d.role || '');
        const rawCategory = String(d.memberCategory || '').trim().toLowerCase();
        const inferredDistribution =
          rawCategory === 'distribution' ||
          isDistributionMember({
            id: docSnap.id,
            name,
            designation: desigStr,
            role: roleStr,
            phone: String(d.phone || ''),
            depot: depotVal,
            code: String(d.code || ''),
            area: String(d.area || ''),
            memberCategory: rawCategory,
          });
        items.push({
          id: docSnap.id,
          name,
          designation: desigStr,
          role: roleStr,
          phone: String(d.phone || ''),
          depot: depotVal,
          zone: depotVal,
          code: String(d.code || ''),
          area: String(d.area || ''),
          market: String(d.market || ''),
          active: activeFlag,
          isActive: activeFlag,
          createdAtMs: Number(d.clientCreatedAtMs) || Date.now(),
          passwordHash: String(d.passwordHash || ''),
          isDefaultPassword: d.defaultPassword !== false,
          email: String(d.email || ''),
          address: String(d.address || ''),
          joiningDate: String(d.joiningDate || ''),
          salesAmount: Math.max(0, Number(d.salesAmount) || 0),
          memberCategory: inferredDistribution ? 'distribution' : 'sales',
        });
      });
      handlers.onMembers(items);
    },
    (err) =>
      reportSnapshotError(err, `users/${cleanUid}/${COL_MEMBERS}`, 'Cloud members sync error.')
  );

  const unsubTakaJoma = onSnapshot(
    collection(db, 'users', cleanUid, COL_TAKA_JOMA),
    (snap) => {
      const items: MemberTakaJoma[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const name = String(d.name || '').trim();
        const amount = Number(d.amount) || 0;
        if (!name || amount <= 0) return;
        items.push({
          id: docSnap.id,
          memberId: String(d.memberId || 'admin_manual'),
          name,
          code: String(d.code || ''),
          depot: String(d.depot || ''),
          designation: String(d.designation || ''),
          area: String(d.area || ''),
          bankName: String(d.bankName || 'Cash'),
          amount,
          date: String(d.date || todayIsoFallback()),
          note: String(d.note || ''),
          slipHash: String(d.slipHash || ''),
          submittedByRole: String(d.submittedByRole || 'MEMBER'),
          createdAtMs: Number(d.clientCreatedAtMs) || Date.now(),
          approvalStatus: normalizeStatus(d.approvalStatus),
          reviewedAtMs: Number(d.reviewedAtMs) || 0,
        });
      });
      handlers.onTakaJoma(items);
    },
    (err) =>
      reportSnapshotError(
        err,
        `users/${cleanUid}/${COL_TAKA_JOMA}`,
        'Cloud deposits sync error.'
      )
  );

  const unsubSales = onSnapshot(
    collection(db, 'users', cleanUid, COL_MONTHLY_SALES),
    (snap) => {
      const items: MonthlySalesRecord[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const yearMonth = String(d.yearMonth || '').trim();
        const code = String(d.code || '').trim();
        const name = String(d.name || '').trim();
        if (!yearMonth || (!code && !name)) return;
        items.push({
          id: docSnap.id,
          yearMonth,
          code,
          name: name || code,
          designation: String(d.designation || '').trim(),
          area: String(d.area || '').trim(),
          market: String(d.market || '').trim(),
          zone: String(d.zone || '').trim(),
          tpSales: Math.max(0, Number(d.tpSales) || 0),
          tpPlusVat: Math.max(0, Number(d.tpPlusVat) || 0),
          createdAtMs: Number(d.clientCreatedAtMs) || Date.now(),
        });
      });
      handlers.onMonthlySales(items);
    },
    (err) =>
      reportSnapshotError(
        err,
        `users/${cleanUid}/${COL_MONTHLY_SALES}`,
        'Cloud sales sync error.'
      )
  );

  const unsubConfig = onSnapshot(
    collection(db, 'users', cleanUid, COL_APP_CONFIG),
    (snap) => {
      const docs: AppConfigCloudDoc[] = [];
      snap.forEach((docSnap) => {
        docs.push({ id: docSnap.id, ...docSnap.data() });
      });
      handlers.onAppConfig(docs);
    },
    (err) =>
      reportSnapshotError(
        err,
        `users/${cleanUid}/${COL_APP_CONFIG}`,
        'Cloud config sync error.'
      )
  );

  const unsubMemberLocations = handlers.onMemberLocations
    ? onSnapshot(
        query(collection(db, 'users', cleanUid, COL_MEMBER_LOCATIONS), limit(300)),
        (snap) => {
          const items: MemberLiveLocation[] = [];
          snap.forEach((docSnap) => {
            const d = docSnap.data();
            const lat = Number(d.lat);
            const lng = Number(d.lng);
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
            items.push({
              memberId: String(d.memberId || docSnap.id),
              name: String(d.name || '').trim(),
              code: String(d.code || '').trim(),
              phone: String(d.phone || '').trim(),
              designation: String(d.designation || '').trim(),
              area: String(d.area || '').trim(),
              lat,
              lng,
              accuracy: Math.max(0, Number(d.accuracy) || 0),
              place: String(d.place || '').trim(),
              road: String(d.road || '').trim(),
              fullAddress: String(d.fullAddress || '').trim(),
              sharingEnabled: Boolean(d.sharingEnabled),
              updatedAtMs: Math.max(0, Number(d.updatedAtMs) || 0),
            });
          });
          items.sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
          handlers.onMemberLocations?.(items);
        },
        (err) =>
          reportSnapshotError(
            err,
            `users/${cleanUid}/${COL_MEMBER_LOCATIONS}`,
            'Cloud live location sync error.'
          )
      )
    : () => {};

  return () => {
    unsubTx();
    unsubMembers();
    unsubTakaJoma();
    unsubSales();
    unsubConfig();
    unsubMemberLocations();
  };
}

export interface LatestCloudDepotSnapshot {
  transactions: HisabTransaction[];
  members: Member[];
  memberTakaJoma: MemberTakaJoma[];
  monthlySales: MonthlySalesRecord[];
  appConfig: AppConfigCloudDoc[];
  memberLocations: MemberLiveLocation[];
}

export async function fetchLatestCloudDepotSnapshot(
  uid: string
): Promise<LatestCloudDepotSnapshot> {
  const { db } = ensureFirebase();
  const cleanUid = sanitizeId(uid);
  const isOnline = typeof navigator === 'undefined' || navigator.onLine;

  const readCollection = async (colName: string, maxDocs?: number) => {
    const baseRef = collection(db, 'users', cleanUid, colName);
    const targetRef = maxDocs ? query(baseRef, limit(maxDocs)) : baseRef;
    if (isOnline) {
      try {
        return await getDocsFromServer(targetRef);
      } catch {
        return await getDocs(targetRef);
      }
    }
    return await getDocs(targetRef);
  };

  const [txSnap, memberSnap, jomaSnap, salesSnap, cfgSnap, locSnap] = await Promise.all([
    readCollection(COL_TRANSACTIONS),
    readCollection(COL_MEMBERS),
    readCollection(COL_TAKA_JOMA),
    readCollection(COL_MONTHLY_SALES),
    readCollection(COL_APP_CONFIG),
    readCollection(COL_MEMBER_LOCATIONS, 300),
  ]);

  const transactions: HisabTransaction[] = [];
  txSnap.forEach((docSnap) => {
    const d = docSnap.data();
    const amount = Number(d.amount) || 0;
    if (amount <= 0) return;
    transactions.push({
      id: docSnap.id,
      userId: String(d.ownerScope || d.userId || 'local_rafiqul'),
      type: normalizeTxType(d.type),
      amount,
      category: String(d.category || 'Other'),
      note: String(d.note || ''),
      date: String(d.date || todayIsoFallback()),
      account: normalizeAccountType(d.account),
    });
  });
  transactions.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const members: Member[] = [];
  memberSnap.forEach((docSnap) => {
    const d = docSnap.data();
    const name = String(d.name || '').trim();
    if (!name) return;
    const activeFlag = d.active !== false;
    const depotVal = String(d.depot || '').trim();
    const desigStr = String(d.designation || '');
    const roleStr = String(d.role || '');
    const rawCategory = String(d.memberCategory || '').trim().toLowerCase();
    const inferredDistribution =
      rawCategory === 'distribution' ||
      isDistributionMember({
        id: docSnap.id,
        name,
        designation: desigStr,
        role: roleStr,
        phone: String(d.phone || ''),
        depot: depotVal,
        code: String(d.code || ''),
        area: String(d.area || ''),
        memberCategory: rawCategory,
      });
    members.push({
      id: docSnap.id,
      name,
      designation: desigStr,
      role: roleStr,
      phone: String(d.phone || ''),
      depot: depotVal,
      zone: depotVal,
      code: String(d.code || ''),
      area: String(d.area || ''),
      market: String(d.market || ''),
      active: activeFlag,
      isActive: activeFlag,
      createdAtMs: Number(d.clientCreatedAtMs) || Date.now(),
      passwordHash: String(d.passwordHash || ''),
      isDefaultPassword: d.defaultPassword !== false,
      email: String(d.email || ''),
      address: String(d.address || ''),
      joiningDate: String(d.joiningDate || ''),
      salesAmount: Math.max(0, Number(d.salesAmount) || 0),
      memberCategory: inferredDistribution ? 'distribution' : 'sales',
    });
  });

  const memberTakaJoma: MemberTakaJoma[] = [];
  jomaSnap.forEach((docSnap) => {
    const d = docSnap.data();
    const name = String(d.name || '').trim();
    const amount = Number(d.amount) || 0;
    if (!name || amount <= 0) return;
    memberTakaJoma.push({
      id: docSnap.id,
      memberId: String(d.memberId || 'admin_manual'),
      name,
      code: String(d.code || ''),
      depot: String(d.depot || ''),
      designation: String(d.designation || ''),
      area: String(d.area || ''),
      bankName: String(d.bankName || 'Cash'),
      amount,
      date: String(d.date || todayIsoFallback()),
      note: String(d.note || ''),
      slipHash: String(d.slipHash || ''),
      submittedByRole: String(d.submittedByRole || 'MEMBER'),
      createdAtMs: Number(d.clientCreatedAtMs) || Date.now(),
      approvalStatus: normalizeStatus(d.approvalStatus),
      reviewedAtMs: Number(d.reviewedAtMs) || 0,
    });
  });

  const monthlySales: MonthlySalesRecord[] = [];
  salesSnap.forEach((docSnap) => {
    const d = docSnap.data();
    const yearMonth = String(d.yearMonth || '').trim();
    const code = String(d.code || '').trim();
    const name = String(d.name || '').trim();
    if (!yearMonth || (!code && !name)) return;
    monthlySales.push({
      id: docSnap.id,
      yearMonth,
      code,
      name: name || code,
      designation: String(d.designation || '').trim(),
      area: String(d.area || '').trim(),
      market: String(d.market || '').trim(),
      zone: String(d.zone || '').trim(),
      tpSales: Math.max(0, Number(d.tpSales) || 0),
      tpPlusVat: Math.max(0, Number(d.tpPlusVat) || 0),
      createdAtMs: Number(d.clientCreatedAtMs) || Date.now(),
    });
  });

  const appConfig: AppConfigCloudDoc[] = [];
  cfgSnap.forEach((docSnap) => {
    appConfig.push({ id: docSnap.id, ...docSnap.data() });
  });

  const memberLocations: MemberLiveLocation[] = [];
  locSnap.forEach((docSnap) => {
    const d = docSnap.data();
    const lat = Number(d.lat);
    const lng = Number(d.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    memberLocations.push({
      memberId: String(d.memberId || docSnap.id),
      name: String(d.name || '').trim(),
      code: String(d.code || '').trim(),
      phone: String(d.phone || '').trim(),
      designation: String(d.designation || '').trim(),
      area: String(d.area || '').trim(),
      lat,
      lng,
      accuracy: Math.max(0, Number(d.accuracy) || 0),
      place: String(d.place || '').trim(),
      road: String(d.road || '').trim(),
      fullAddress: String(d.fullAddress || '').trim(),
      sharingEnabled: Boolean(d.sharingEnabled),
      updatedAtMs: Math.max(0, Number(d.updatedAtMs) || 0),
    });
  });
  memberLocations.sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));

  return {
    transactions,
    members,
    memberTakaJoma,
    monthlySales,
    appConfig,
    memberLocations,
  };
}

function isPermissionDeniedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  return code === 'permission-denied' || code.endsWith('/permission-denied');
}

function shouldRepairLegacyDoc(
  data: Record<string, unknown> | undefined,
  cleanUid: string,
  collectionName: string,
  expectedKeys: string[]
): boolean {
  if (!data) return false;
  if (String(data.userId || '').trim() !== cleanUid) return true;
  if (!data.createdAt) return true;
  if (collectionName === COL_APP_CONFIG) {
    const existingKeys = Object.keys(data);
    if (
      existingKeys.length !== expectedKeys.length ||
      expectedKeys.some((k) => !(k in data))
    ) {
      return true;
    }
  }
  return false;
}

async function upsertCompliantDoc(
  uid: string,
  collectionName: string,
  rawDocId: string,
  updatePayload: Record<string, unknown>
): Promise<void> {
  const { db } = ensureFirebase();
  const cleanUid = sanitizeId(uid);
  const docId = sanitizeId(rawDocId);
  const docPath = `users/${cleanUid}/${collectionName}/${docId}`;
  const docRef = doc(db, 'users', cleanUid, collectionName, docId);
  const createPayload: Record<string, unknown> = {
    userId: cleanUid,
    ...updatePayload,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  let existingSnap;
  try {
    existingSnap = await getDoc(docRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, docPath);
  }

  if (existingSnap.exists()) {
    try {
      await updateDoc(docRef, {
        ...updatePayload,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      if (
        isPermissionDeniedError(err) &&
        shouldRepairLegacyDoc(
          existingSnap.data() as Record<string, unknown> | undefined,
          cleanUid,
          collectionName,
          Object.keys(createPayload)
        )
      ) {
        // Never auto-delete an existing Firestore document during upsert repair.
        // Try a non-destructive merge write; if still denied, surface the error safely.
        try {
          await setDoc(docRef, createPayload, { merge: true });
        } catch (repairErr) {
          handleFirestoreError(repairErr, OperationType.WRITE, docPath);
        }
      } else {
        handleFirestoreError(err, OperationType.UPDATE, docPath);
      }
    }
  } else {
    try {
      await setDoc(docRef, createPayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, docPath);
    }
  }
}

export async function writeCloudTransaction(
  uid: string,
  tx: HisabTransaction
): Promise<void> {
  const amount = clampAmount(tx.amount);
  if (amount <= 0) throw new Error('Invalid transaction amount.');
  const date = ISO_DATE_RE.test((tx.date || '').trim())
    ? tx.date.trim()
    : todayIsoFallback();
  const category = String(tx.category || 'Other').trim().slice(0, 60) || 'Other';
  const note = String(tx.note || '').trim().slice(0, 200);
  const ownerScope = sanitizeId(tx.userId || 'local_rafiqul');

  await upsertCompliantDoc(uid, COL_TRANSACTIONS, tx.id, {
    ownerScope,
    type: normalizeTxType(tx.type),
    amount,
    category,
    note,
    date,
    account: normalizeAccountType(tx.account),
  });
}

export async function deleteCloudTransaction(uid: string, id: string): Promise<void> {
  const { db } = ensureFirebase();
  const cleanUid = sanitizeId(uid);
  const docId = sanitizeId(id);
  const docPath = `users/${cleanUid}/${COL_TRANSACTIONS}/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', cleanUid, COL_TRANSACTIONS, docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, docPath);
  }
}

export async function writeCloudMember(uid: string, member: Member): Promise<void> {
  const cleanName = String(member.name || '').trim().slice(0, 100);
  if (!cleanName) throw new Error('Member name is required.');
  const rawHash = String(member.passwordHash || '').trim();
  const cleanHash = PBKDF2_RE.test(rawHash) ? rawHash : '';
  const activeFlag = member.active ?? member.isActive ?? true;
  const depotValue = String(member.depot || member.zone || '').trim().slice(0, 100);
  const categoryValue =
    member.memberCategory === 'distribution' || isDistributionMember(member)
      ? 'distribution'
      : 'sales';

  await upsertCompliantDoc(uid, COL_MEMBERS, member.id, {
    name: cleanName,
    designation: String(member.designation || '').trim().slice(0, 100),
    role: String(member.role || '').trim().slice(0, 100),
    phone: String(member.phone || '').trim().slice(0, 40),
    depot: depotValue,
    code: String(member.code || '').trim().slice(0, 50),
    area: String(member.area || '').trim().slice(0, 100),
    market: String(member.market || '').trim().slice(0, 100),
    active: Boolean(activeFlag),
    clientCreatedAtMs: Math.max(0, Math.round(Number(member.createdAtMs) || Date.now())),
    passwordHash: cleanHash,
    defaultPassword: member.isDefaultPassword ?? true,
    email: String(member.email || '').trim().slice(0, 120),
    address: String(member.address || '').trim().slice(0, 250),
    joiningDate: String(member.joiningDate || '').trim().slice(0, 40),
    salesAmount: clampAmount(member.salesAmount || 0),
    memberCategory: categoryValue,
  });
}

export async function deleteCloudMember(uid: string, id: string): Promise<void> {
  const { db } = ensureFirebase();
  const cleanUid = sanitizeId(uid);
  const docId = sanitizeId(id);
  const docPath = `users/${cleanUid}/${COL_MEMBERS}/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', cleanUid, COL_MEMBERS, docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, docPath);
  }
}

export async function writeCloudTakaJoma(
  uid: string,
  entry: MemberTakaJoma
): Promise<void> {
  const cleanName = String(entry.name || '').trim().slice(0, 100);
  const amount = clampAmount(entry.amount);
  if (!cleanName || amount <= 0) throw new Error('Invalid deposit entry.');
  const cleanMemberId = String(entry.memberId || 'admin_manual').trim().slice(0, 128) || 'admin_manual';
  const cleanRole =
    String(entry.submittedByRole || '').trim().toUpperCase() === 'ADMIN'
      ? 'ADMIN'
      : 'MEMBER';
  const cleanDate = String(entry.date || todayIsoFallback()).trim().slice(0, 40) || todayIsoFallback();

  await upsertCompliantDoc(uid, COL_TAKA_JOMA, entry.id, {
    memberId: cleanMemberId,
    name: cleanName,
    code: String(entry.code || '').trim().slice(0, 50),
    depot: String(entry.depot || '').trim().slice(0, 100),
    designation: String(entry.designation || '').trim().slice(0, 100),
    area: String(entry.area || '').trim().slice(0, 100),
    bankName: String(entry.bankName || 'Cash').trim().slice(0, 120),
    amount,
    date: cleanDate,
    note: String(entry.note || '').trim().slice(0, 300),
    slipHash: String(entry.slipHash || '').trim().slice(0, 128),
    submittedByRole: cleanRole,
    clientCreatedAtMs: Math.max(0, Math.round(Number(entry.createdAtMs) || Date.now())),
    approvalStatus: normalizeStatus(entry.approvalStatus),
    reviewedAtMs: Math.max(0, Math.round(Number(entry.reviewedAtMs) || 0)),
  });
}

export async function updateCloudTakaJomaStatus(
  uid: string,
  id: string,
  nextStatus: TakaJomaStatus
): Promise<void> {
  const { db } = ensureFirebase();
  const cleanUid = sanitizeId(uid);
  const docId = sanitizeId(id);
  const docPath = `users/${cleanUid}/${COL_TAKA_JOMA}/${docId}`;
  const docRef = doc(db, 'users', cleanUid, COL_TAKA_JOMA, docId);
  try {
    await updateDoc(docRef, {
      approvalStatus: normalizeStatus(nextStatus),
      reviewedAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, docPath);
  }
}

export async function deleteCloudTakaJoma(uid: string, id: string): Promise<void> {
  const { db } = ensureFirebase();
  const cleanUid = sanitizeId(uid);
  const docId = sanitizeId(id);
  const docPath = `users/${cleanUid}/${COL_TAKA_JOMA}/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', cleanUid, COL_TAKA_JOMA, docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, docPath);
  }
}

export async function writeCloudMonthlySales(
  uid: string,
  record: MonthlySalesRecord
): Promise<void> {
  const cleanMonth = String(record.yearMonth || '').trim();
  const cleanCode = String(record.code || '').trim().slice(0, 50);
  const cleanName = (String(record.name || '').trim() || cleanCode).slice(0, 120);
  if (!YEAR_MONTH_RE.test(cleanMonth) || !cleanName) {
    throw new Error('Invalid sales month or member name.');
  }

  await upsertCompliantDoc(uid, COL_MONTHLY_SALES, record.id, {
    yearMonth: cleanMonth,
    code: cleanCode,
    name: cleanName,
    designation: String(record.designation || '').trim().slice(0, 100),
    area: String(record.area || '').trim().slice(0, 100),
    market: String(record.market || '').trim().slice(0, 100),
    zone: String(record.zone || '').trim().slice(0, 100),
    tpSales: clampAmount(record.tpSales),
    tpPlusVat: clampAmount(record.tpPlusVat),
    clientCreatedAtMs: Math.max(0, Math.round(Number(record.createdAtMs) || Date.now())),
  });
}

export async function deleteCloudMonthlySales(uid: string, id: string): Promise<void> {
  const { db } = ensureFirebase();
  const cleanUid = sanitizeId(uid);
  const docId = sanitizeId(id);
  const docPath = `users/${cleanUid}/${COL_MONTHLY_SALES}/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', cleanUid, COL_MONTHLY_SALES, docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, docPath);
  }
}

export async function writeCloudOnlinePaymentConfig(
  uid: string,
  config: OnlinePaymentConfig
): Promise<void> {
  const accountsJson = JSON.stringify(config.accounts || []).slice(0, 10000);
  await upsertCompliantDoc(uid, COL_APP_CONFIG, 'online_payment', {
    onlinePaymentEnabled: Boolean(config.isOnlinePaymentEnabled),
    accountsJson,
  });
}

export async function writeCloudAdminAuth(
  uid: string,
  loginId: string,
  passwordHash: string,
  defaultPassword: boolean
): Promise<void> {
  const cleanLoginId = String(loginId || 'rangpur')
    .trim()
    .replace(/[^a-zA-Z0-9_.-]/g, '')
    .slice(0, 30);
  if (cleanLoginId.length < 3) {
    throw new Error('Login ID must be at least 3 valid characters.');
  }
  if (!PBKDF2_RE.test(passwordHash)) {
    throw new Error('Password hash must use PBKDF2-SHA256 format.');
  }
  await upsertCompliantDoc(uid, COL_APP_CONFIG, 'admin_auth', {
    loginId: cleanLoginId,
    passwordHash,
    defaultPassword: Boolean(defaultPassword),
  });
}

export async function writeCloudMemberAppLink(
  uid: string,
  downloadUrl: string
): Promise<void> {
  const cleanUrl = String(downloadUrl || '').trim().slice(0, 500);
  if (cleanUrl && !/^https?:\/\//i.test(cleanUrl)) {
    throw new Error('Download URL must start with http:// or https://');
  }
  await upsertCompliantDoc(uid, COL_APP_CONFIG, 'member_app_link', {
    downloadUrl: cleanUrl,
  });
}

export interface LocalSheetPrefs {
  salaryColLabel: string;
  sheetAdjustments: Record<string, string>;
  updatedAtMs: number;
}

const SHEET_ADJ_PREFIX = 'rangpur_depot_sheet_adj_v1:';
const SHEET_SALARY_LABEL_PREFIX = 'rangpur_depot_salary_col_label_v1:';
const SHEET_WEEKLY_RANGES_PREFIX = 'rangpur_depot_weekly_ranges_v1:';
const SHEET_NATIONAL_FORECAST_PREFIX = 'rangpur_depot_national_forecast_v1:';
const SHEET_REPORT_MAIL_PREFIX = 'rangpur_depot_report_mail_v1:';
const SHEET_STORE_PREFIX = 'rangpur_depot_store_v1:';

export function readLocalSheetPrefs(): LocalSheetPrefs {
  const sheetAdjustments: Record<string, string> = {};
  try {
    if (typeof localStorage !== 'undefined') {
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (
          key &&
          (key.startsWith(SHEET_ADJ_PREFIX) ||
            key.startsWith(SHEET_SALARY_LABEL_PREFIX) ||
            key.startsWith(SHEET_WEEKLY_RANGES_PREFIX) ||
            key.startsWith(SHEET_NATIONAL_FORECAST_PREFIX) ||
            key.startsWith(SHEET_REPORT_MAIL_PREFIX) ||
            key.startsWith(SHEET_STORE_PREFIX))
        ) {
          const val = localStorage.getItem(key);
          if (typeof val === 'string' && val.trim()) {
            sheetAdjustments[key] = key.startsWith(SHEET_SALARY_LABEL_PREFIX)
              ? val.trim().slice(0, 32)
              : val;
          }
        }
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return {
    salaryColLabel: '',
    sheetAdjustments,
    updatedAtMs: Date.now(),
  };
}

export async function writeCloudSheetPrefs(
  uid: string,
  prefs?: Partial<LocalSheetPrefs>
): Promise<void> {
  const source = prefs || readLocalSheetPrefs();
  const cleanMap: Record<string, string> = {};
  if (source.sheetAdjustments && typeof source.sheetAdjustments === 'object') {
    for (const [k, v] of Object.entries(source.sheetAdjustments)) {
      if (
        (k.startsWith(SHEET_ADJ_PREFIX) ||
          k.startsWith(SHEET_SALARY_LABEL_PREFIX) ||
          k.startsWith(SHEET_WEEKLY_RANGES_PREFIX) ||
          k.startsWith(SHEET_NATIONAL_FORECAST_PREFIX) ||
          k.startsWith(SHEET_REPORT_MAIL_PREFIX) ||
          k.startsWith(SHEET_STORE_PREFIX)) &&
        typeof v === 'string' &&
        v.trim()
      ) {
        cleanMap[k] = k.startsWith(SHEET_SALARY_LABEL_PREFIX) ? v.trim().slice(0, 32) : v;
      }
    }
  }
  let sheetAdjustmentsJson = JSON.stringify(cleanMap);
  if (sheetAdjustmentsJson.length > 100_000) {
    // Trim oldest month keys only if payload exceeds Firestore rule cap (100k chars)
    const keys = Object.keys(cleanMap).sort();
    while (sheetAdjustmentsJson.length > 100_000 && keys.length > 0) {
      const dropKey = keys.shift();
      if (dropKey) delete cleanMap[dropKey];
      sheetAdjustmentsJson = JSON.stringify(cleanMap);
    }
  }
  await upsertCompliantDoc(uid, COL_APP_CONFIG, 'sheet_prefs', {
    salaryColLabel: '',
    sheetAdjustmentsJson,
    updatedAtMs: Math.max(0, Math.round(Number(source.updatedAtMs) || Date.now())),
  });
}

export async function writeCloudDriveBackupMeta(
  uid: string,
  meta: {
    driveConnected: boolean;
    driveEmail: string;
    driveFileId: string;
    driveAutoBackupEnabled: boolean;
    lastBackupAtMs: number;
    lastBackupSummary: string;
  }
): Promise<void> {
  await upsertCompliantDoc(uid, COL_APP_CONFIG, 'drive_backup', {
    driveConnected: Boolean(meta.driveConnected),
    driveEmail: String(meta.driveEmail || '').trim().slice(0, 120),
    driveFileId: String(meta.driveFileId || '').trim().slice(0, 200),
    driveAutoBackupEnabled: Boolean(meta.driveAutoBackupEnabled),
    lastBackupAtMs: Math.max(0, Math.round(Number(meta.lastBackupAtMs) || 0)),
    lastBackupSummary: String(meta.lastBackupSummary || '').trim().slice(0, 250),
  });
}

export async function writeCloudMemberLocation(
  uid: string,
  loc: MemberLiveLocation
): Promise<void> {
  const { db } = ensureFirebase();
  const cleanUid = sanitizeId(uid);
  const memberId = sanitizeId(loc.memberId);
  const docPath = `users/${cleanUid}/${COL_MEMBER_LOCATIONS}/${memberId}`;
  const docRef = doc(db, 'users', cleanUid, COL_MEMBER_LOCATIONS, memberId);

  const safeLat = Math.max(-90, Math.min(90, Number(loc.lat) || 0));
  const safeLng = Math.max(-180, Math.min(180, Number(loc.lng) || 0));
  const safeAccuracy = Math.max(0, Math.min(50_000, Number(loc.accuracy) || 0));
  const commonFields = {
    name: String(loc.name || 'Member').trim().slice(0, 100) || 'Member',
    code: String(loc.code || '').trim().slice(0, 50),
    phone: String(loc.phone || '').trim().slice(0, 40),
    designation: String(loc.designation || '').trim().slice(0, 100),
    area: String(loc.area || '').trim().slice(0, 100),
    lat: safeLat,
    lng: safeLng,
    accuracy: safeAccuracy,
    place: String(loc.place || '').trim().slice(0, 160),
    road: String(loc.road || '').trim().slice(0, 160),
    fullAddress: String(loc.fullAddress || '').trim().slice(0, 320),
    sharingEnabled: Boolean(loc.sharingEnabled),
    updatedAtMs: Math.max(0, Math.round(Number(loc.updatedAtMs) || Date.now())),
  };

  let existingSnap;
  try {
    existingSnap = await getDoc(docRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, docPath);
  }

  if (existingSnap.exists()) {
    try {
      await updateDoc(docRef, {
        ...commonFields,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, docPath);
    }
  } else {
    try {
      await setDoc(docRef, {
        userId: cleanUid,
        memberId,
        ...commonFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, docPath);
    }
  }
}

export async function deleteCloudMemberLocation(
  uid: string,
  rawMemberId: string
): Promise<void> {
  const { db } = ensureFirebase();
  const cleanUid = sanitizeId(uid);
  const memberId = sanitizeId(rawMemberId);
  const docPath = `users/${cleanUid}/${COL_MEMBER_LOCATIONS}/${memberId}`;
  try {
    await deleteDoc(doc(db, 'users', cleanUid, COL_MEMBER_LOCATIONS, memberId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, docPath);
  }
}



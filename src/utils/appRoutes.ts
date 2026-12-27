import {
  AccountSubPage,
  PortalTab,
  ReportCategory,
  SettingsSubPage,
  StockSubPage,
} from '../types/depot';

export interface RouteState {
  tab: PortalTab;
  settingsSubPage: SettingsSubPage;
  reportCategory: ReportCategory;
  stockSubPage: StockSubPage;
  accountSubPage?: AccountSubPage;
}

const APP_TITLE_SUFFIX = 'RANGPUR DEPOT';

const REPORT_SLUGS: Record<ReportCategory, string> = {
  monthly: 'monthly',
  mpo_wise: 'mpo-wise',
  depot_wise: 'depot-wise',
  asm_depot_wise: 'asm-depot-wise',
  asm_name_wise: 'asm-name-wise',
  rsm_wise: 'rsm-area',
  rsc_wise: 'rsc-area',
  am_wise: 'am-area',
  region_wise: 'region-wise',
  da_commission: 'da-commission',
  sales_sheet: 'monthly-sales-sheet',
  mpo_return_list: 'mpo-return-list',
};

const REPORT_TITLES: Record<ReportCategory, string> = {
  monthly: 'Monthly Report',
  mpo_wise: 'MPO Wise Report',
  depot_wise: 'Depot Wise Report',
  asm_depot_wise: 'ASM Depot Wise Report',
  asm_name_wise: 'ASM Name Wise Report',
  rsm_wise: 'RSM Area Report',
  rsc_wise: 'RSC Area Report',
  am_wise: 'AM Area Report',
  region_wise: 'Region Wise Report',
  da_commission: 'DA (2%) Commission',
  sales_sheet: 'Monthly Sales Sheet',
  mpo_return_list: 'MPO Return List',
};

const STOCK_SLUGS: Record<StockSubPage, string> = {
  closing_stock: 'closing-stock-monthly',
  factory_to_depot: 'factory-to-depot-monthly',
  market_returns: 'market-returns-monthly',
  depot_received: 'depot-received-monthly',
  depot_transfer: 'depot-transfer-monthly',
  software_stock: 'software-stock-monthly',
  sample_monthly: 'sample-monthly',
  product_price: 'product-price',
};

const STOCK_TITLES: Record<StockSubPage, string> = {
  closing_stock: 'Closing Stock Monthly',
  factory_to_depot: 'Factory To Depot Monthly',
  market_returns: 'Market Returns Monthly',
  depot_received: 'Depot Received Monthly',
  depot_transfer: 'Depot Transfer Monthly',
  software_stock: 'Software Stock Monthly',
  sample_monthly: 'Sample Monthly',
  product_price: 'Product Price',
};

const SETTINGS_SLUGS: Record<Exclude<SettingsSubPage, 'main'>, string> = {
  member_list: 'member-list',
  distribution_members: 'distribution-members',
  member_taka_joma: 'member-deposit-form',
  sales_upload: 'monthly-sales-upload',
  online_payment: 'online-payment',
  voice_call_center: 'voice-call-center',
  backup_restore: 'export-backup',
  google_drive: 'google-drive',
  cloud_sync: 'cloud-sync',
  live_location: 'live-location',
  security: 'security',
};

const SETTINGS_TITLES: Record<Exclude<SettingsSubPage, 'main'>, string> = {
  member_list: 'Member List',
  distribution_members: 'Distribution Member',
  member_taka_joma: 'Member Deposit Form',
  sales_upload: 'Monthly Sales Upload',
  online_payment: 'Online Payment',
  voice_call_center: 'Voice Summary & Call Queue',
  backup_restore: 'Export Backup',
  google_drive: 'Google Drive Backup',
  cloud_sync: 'Cloud Sync',
  live_location: 'Live Location',
  security: 'Cyber Security',
};

function getNormalizedBasePath(): string {
  const raw = (import.meta.env.BASE_URL || '/').trim();
  if (!raw || raw === '/') return '';
  return `/${raw.replace(/^\/+|\/+$/g, '')}`;
}

function invertMap<K extends string>(map: Record<K, string>): Record<string, K> {
  const out: Record<string, K> = {};
  for (const [k, v] of Object.entries(map) as Array<[K, string]>) {
    out[v] = k;
  }
  return out;
}

const REPORT_BY_SLUG = invertMap(REPORT_SLUGS);
const STOCK_BY_SLUG = invertMap(STOCK_SLUGS);
const SETTINGS_BY_SLUG = invertMap(SETTINGS_SLUGS);

export function buildRoutePath(state: RouteState): string {
  const base = getNormalizedBasePath();
  let subPath = '/dashboard';

  switch (state.tab) {
    case 'home':
      subPath = '/dashboard';
      break;
    case 'rangpur_report':
      subPath = '/rangpur-report';
      break;
    case 'weekly_collection':
      subPath = '/weekly-collection';
      break;
    case 'national_forecast':
      subPath = '/national-forecast';
      break;
    case 'store':
      subPath = `/stock/${STOCK_SLUGS[state.stockSubPage] || STOCK_SLUGS.closing_stock}`;
      break;
    case 'ledger':
      subPath = '/transactions';
      break;
    case 'reports':
      subPath = `/reports/${REPORT_SLUGS[state.reportCategory] || REPORT_SLUGS.monthly}`;
      break;
    case 'accounts':
      subPath =
        state.accountSubPage === 'salary'
          ? '/accounts/salary'
          : state.accountSubPage === 'ta_da'
            ? '/accounts/ta-da'
            : state.accountSubPage === 'incentive'
              ? '/accounts/incentive'
              : '/accounts';
      break;
    case 'doctors_honorarium':
      subPath = '/doctors-honorarium';
      break;
    case 'settings': {
      const key: Exclude<SettingsSubPage, 'main'> =
        state.settingsSubPage === 'main' ? 'member_list' : state.settingsSubPage;
      subPath = `/settings/${SETTINGS_SLUGS[key] || SETTINGS_SLUGS.member_list}`;
      break;
    }
  }

  return `${base}${subPath}`;
}

export function buildPageTitle(state: RouteState): string {
  let label = 'Dashboard';
  switch (state.tab) {
    case 'home':
      label = 'Dashboard';
      break;
    case 'rangpur_report':
      label = 'Rangpur Depot Report';
      break;
    case 'weekly_collection':
      label = 'Weekly Collection';
      break;
    case 'national_forecast':
      label = 'National Forecast';
      break;
    case 'store':
      label = STOCK_TITLES[state.stockSubPage] || 'Stock';
      break;
    case 'ledger':
      label = 'Transactions';
      break;
    case 'reports':
      label = REPORT_TITLES[state.reportCategory] || 'Reports';
      break;
    case 'accounts':
      label =
        state.accountSubPage === 'salary'
          ? 'Salary'
          : state.accountSubPage === 'ta_da'
            ? 'TA/DA'
            : state.accountSubPage === 'incentive'
              ? 'Incentive'
              : 'Accounts';
      break;
    case 'doctors_honorarium':
      label = 'Doctors Honorarium';
      break;
    case 'settings': {
      const key: Exclude<SettingsSubPage, 'main'> =
        state.settingsSubPage === 'main' ? 'member_list' : state.settingsSubPage;
      label = SETTINGS_TITLES[key] || 'Settings';
      break;
    }
  }
  return `${label} — ${APP_TITLE_SUFFIX}`;
}

export function parseRouteFromLocation(): Partial<RouteState> {
  if (typeof window === 'undefined') return {};

  const params = new URLSearchParams(window.location.search);
  const legacySettings = params.get('open_settings');
  if (legacySettings === 'google_drive' || legacySettings === 'cloud_sync') {
    return { tab: 'settings', settingsSubPage: legacySettings };
  }

  const base = getNormalizedBasePath();
  let pathname = window.location.pathname || '/';
  if (base && pathname.startsWith(base)) {
    pathname = pathname.slice(base.length) || '/';
  }

  const segments = pathname
    .split('/')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  if (segments.length === 0 || segments[0] === 'dashboard' || segments[0] === 'home') {
    return { tab: 'home' };
  }

  const [first, second] = segments;
  if (first === 'rangpur-report') return { tab: 'rangpur_report' };
  if (first === 'weekly-collection') return { tab: 'weekly_collection' };
  if (first === 'national-forecast') return { tab: 'national_forecast' };
  if (first === 'transactions' || first === 'ledger') return { tab: 'ledger' };
  if (first === 'doctors-honorarium' || first === 'doctor-honorarium' || first === 'honorarium') {
    return { tab: 'doctors_honorarium' };
  }
  if (first === 'accounts') {
    if (second === 'salary') return { tab: 'accounts', accountSubPage: 'salary' };
    if (second === 'ta-da' || second === 'tada') return { tab: 'accounts', accountSubPage: 'ta_da' };
    if (second === 'incentive') return { tab: 'accounts', accountSubPage: 'incentive' };
    return { tab: 'accounts', accountSubPage: 'overview' };
  }

  if (first === 'stock' || first === 'store') {
    const sub = second && STOCK_BY_SLUG[second];
    return { tab: 'store', stockSubPage: sub || 'closing_stock' };
  }

  if (first === 'reports') {
    const cat = second && REPORT_BY_SLUG[second];
    return { tab: 'reports', reportCategory: cat || 'monthly' };
  }

  if (first === 'settings') {
    const sub = second && SETTINGS_BY_SLUG[second];
    return { tab: 'settings', settingsSubPage: sub || 'member_list' };
  }

  return {};
}

const TRACKING_QUERY_KEYS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'twclid',
  'igshid',
  'mc_cid',
  'mc_eid',
  'ref',
  'ref_src',
  '_ga',
  '_gl',
]);

function stripTrackingParams(params: URLSearchParams): void {
  const toDelete: string[] = [];
  params.forEach((_val, key) => {
    const lower = key.toLowerCase();
    if (lower.startsWith('utm_') || TRACKING_QUERY_KEYS.has(lower)) {
      toDelete.push(key);
    }
  });
  for (const k of toDelete) params.delete(k);
}

export function getCanonicalPageUrl(state: RouteState): string {
  const path = buildRoutePath(state);
  const configured = String(import.meta.env.VITE_PUBLIC_SITE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) {
    return `${configured}${path}`;
  }
  if (typeof window !== 'undefined' && window.location.protocol.startsWith('http')) {
    return `${window.location.origin}${path}`;
  }
  return path;
}

export function syncBrowserUrl(state: RouteState, mode: 'push' | 'replace' = 'push'): void {
  if (typeof window === 'undefined') return;
  if (!window.location.protocol.startsWith('http')) return;
  if (window.location.hostname === 'appassets.local') return;

  const targetPath = buildRoutePath(state);
  document.title = buildPageTitle(state);

  const canonicalUrl = getCanonicalPageUrl(state);
  if (canonicalUrl && /^https?:\/\//i.test(canonicalUrl)) {
    let canonicalLink = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonicalLink) {
      canonicalLink = document.createElement('link');
      canonicalLink.setAttribute('rel', 'canonical');
      document.head.appendChild(canonicalLink);
    }
    canonicalLink.setAttribute('href', canonicalUrl);

    let ogUrlMeta = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    if (!ogUrlMeta) {
      ogUrlMeta = document.createElement('meta');
      ogUrlMeta.setAttribute('property', 'og:url');
      document.head.appendChild(ogUrlMeta);
    }
    ogUrlMeta.setAttribute('content', canonicalUrl);
  }

  const params = new URLSearchParams(window.location.search);
  params.delete('open_settings');
  stripTrackingParams(params);
  const query = params.toString();
  const nextUrl = `${targetPath}${query ? `?${query}` : ''}${window.location.hash || ''}`;
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;

  if (currentUrl === nextUrl) return;
  try {
    if (mode === 'replace') {
      window.history.replaceState(state, '', nextUrl);
    } else {
      window.history.pushState(state, '', nextUrl);
    }
  } catch {
    // Ignore history API restrictions in embedded sandboxes
  }
}

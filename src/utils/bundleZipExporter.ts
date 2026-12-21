import JSZip from 'jszip';
import { WEBSITE_BASE_URL } from '../data/bankDirectory';
import { buildApkDownloadUrl } from './depotCalculators';

const DEFAULT_GITHUB_RELEASE_APK_URL =
  'https://github.com/albionrxdivision-svg/website-Mobile/releases/tag/latest';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildLivePageLauncherHtml(liveUrl: string): string {
  const safe = escapeHtml(liveUrl);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>RANGPUR DEPOT — Live Page</title>
    <meta http-equiv="refresh" content="2; url=${safe}" />
    <style>
      body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#070e1a;color:#f8fbff;font-family:system-ui,-apple-system,sans-serif;padding:20px}
      .card{width:100%;max-width:460px;background:#0e1b2e;border:1px solid #243b5e;border-radius:16px;padding:28px;text-align:center;box-shadow:0 24px 48px rgba(0,0,0,.45)}
      h1{margin:0 0 8px;font-size:20px}
      p{margin:0 0 20px;color:#94a3b8;font-size:13px;line-height:1.5}
      a.btn{display:inline-block;background:#00d4ff;color:#061325;text-decoration:none;font-weight:700;font-size:14px;padding:12px 22px;border-radius:10px}
      .url{margin-top:16px;font-size:12px;color:#cbd5e1;word-break:break-all}
    </style>
  </head>
  <body>
    <div class="card">
      <h1>RANGPUR DEPOT — Live Page</h1>
      <p>Opening the live website automatically. If it does not open, click the button below.</p>
      <a class="btn" href="${safe}">Open Live Page</a>
      <div class="url">${safe}</div>
    </div>
  </body>
</html>
`;
}

function buildApkLauncherHtml(apkUrl: string, releaseUrl: string): string {
  const safeApk = escapeHtml(apkUrl);
  const safeRelease = escapeHtml(releaseUrl);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>RANGPUR DEPOT — Android APK</title>
    <style>
      body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#070e1a;color:#f8fbff;font-family:system-ui,-apple-system,sans-serif;padding:20px}
      .card{width:100%;max-width:480px;background:#0e1b2e;border:1px solid #243b5e;border-radius:16px;padding:28px;text-align:center;box-shadow:0 24px 48px rgba(0,0,0,.45)}
      h1{margin:0 0 8px;font-size:20px}
      p{margin:0 0 20px;color:#94a3b8;font-size:13px;line-height:1.5}
      .actions{display:flex;flex-direction:column;gap:10px}
      a.btn{display:block;background:#34f59b;color:#061325;text-decoration:none;font-weight:700;font-size:14px;padding:12px 20px;border-radius:10px}
      a.btn-alt{display:block;border:1px solid #243b5e;background:#091322;color:#f8fbff;text-decoration:none;font-weight:600;font-size:13px;padding:11px 20px;border-radius:10px}
      .url{margin-top:16px;font-size:11px;color:#94a3b8;word-break:break-all}
    </style>
  </head>
  <body>
    <div class="card">
      <h1>RANGPUR DEPOT — Android APK</h1>
      <p>Download the latest Android APK directly from the links below.</p>
      <div class="actions">
        <a class="btn" href="${safeApk}">Download RangpurDepot.apk</a>
        <a class="btn-alt" href="${safeRelease}">Open GitHub Release (latest)</a>
      </div>
      <div class="url">${safeApk}</div>
    </div>
  </body>
</html>
`;
}

async function fetchApkBlobWithTimeout(url: string, timeoutMs = 25000): Promise<Blob | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, mode: 'cors', cache: 'no-store' });
    if (!res.ok) return null;
    const blob = await res.blob();
    // Guard against HTML 404 pages accidentally returned with 200
    if (blob.size < 100_000) return null;
    return blob;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export interface BundleZipExportResult {
  fileName: string;
  includedApkBinary: boolean;
  apkBytes: number;
}

export async function downloadLivePageAndApkBundleZip(options: {
  backupPayload: unknown;
  livePageUrl?: string;
  stamp: string;
}): Promise<BundleZipExportResult> {
  const rawLiveUrl = (options.livePageUrl || '').trim();
  const liveUrl =
    /^https?:\/\//i.test(rawLiveUrl) && !rawLiveUrl.includes('ais-dev-')
      ? rawLiveUrl
      : WEBSITE_BASE_URL;
  const normalizedLiveUrl = liveUrl.endsWith('/') ? liveUrl : `${liveUrl}/`;
  const apkUrl = buildApkDownloadUrl(normalizedLiveUrl);

  const zip = new JSZip();

  // 1. live-page/ folder
  const liveFolder = zip.folder('live-page');
  liveFolder?.file('index.html', buildLivePageLauncherHtml(normalizedLiveUrl));
  liveFolder?.file('LIVE-PAGE-URL.txt', `${normalizedLiveUrl}\n`);
  liveFolder?.file(
    'README.txt',
    `RANGPUR DEPOT — Live Page\n\nLive URL:\n${normalizedLiveUrl}\n\nOpen index.html in any browser to launch the live page.\n`
  );

  // 2. apk/ folder (embed the real RangpurDepot.apk binary when reachable)
  const apkFolder = zip.folder('apk');
  const apkCandidates = Array.from(
    new Set([apkUrl, buildApkDownloadUrl(WEBSITE_BASE_URL)])
  );
  let apkBlob: Blob | null = null;
  for (const candidate of apkCandidates) {
    apkBlob = await fetchApkBlobWithTimeout(candidate);
    if (apkBlob) break;
  }
  if (apkBlob) {
    apkFolder?.file('RangpurDepot.apk', apkBlob);
  }
  apkFolder?.file('index.html', buildApkLauncherHtml(apkUrl, DEFAULT_GITHUB_RELEASE_APK_URL));
  apkFolder?.file(
    'APK-LINK.txt',
    `Direct APK Download Link:\n${apkUrl}\n\nGitHub Release (latest):\n${DEFAULT_GITHUB_RELEASE_APK_URL}\n`
  );
  apkFolder?.file(
    'README.txt',
    apkBlob
      ? `RANGPUR DEPOT — Android APK\n\nRangpurDepot.apk (${(apkBlob.size / (1024 * 1024)).toFixed(2)} MB) is included right inside this folder.\nDirect link: ${apkUrl}\n`
      : `RANGPUR DEPOT — Android APK\n\nCould not fetch the APK binary while offline or blocked.\nOpen index.html or visit:\n${apkUrl}\n${DEFAULT_GITHUB_RELEASE_APK_URL}\n`
  );

  // 3. backup/ folder with latest full depot JSON backup
  const backupFolder = zip.folder('backup');
  backupFolder?.file(
    'rangpur-depot-latest-backup.json',
    JSON.stringify(options.backupPayload, null, 2)
  );

  // 4. Root README
  zip.file(
    'README.txt',
    [
      'RANGPUR DEPOT — Complete Package (.zip)',
      '========================================',
      '',
      'Folders inside this ZIP:',
      `1. live-page/  -> Open live-page/index.html (Live URL: ${normalizedLiveUrl})`,
      apkBlob
        ? `2. apk/        -> Install apk/RangpurDepot.apk (${(apkBlob.size / (1024 * 1024)).toFixed(2)} MB included!)`
        : `2. apk/        -> Open apk/index.html to download RangpurDepot.apk`,
      '3. backup/     -> Full JSON backup (rangpur-depot-latest-backup.json)',
      '',
      `Exported: ${new Date().toLocaleString()}`,
    ].join('\n')
  );

  const zipBlob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const fileName = `rangpur-depot-live-and-apk-${options.stamp}.zip`;
  const blobUrl = URL.createObjectURL(zipBlob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);

  return {
    fileName,
    includedApkBinary: Boolean(apkBlob),
    apkBytes: apkBlob?.size || 0,
  };
}

import React, { useState } from 'react';
import { Check, Copy, ExternalLink, RefreshCw } from 'lucide-react';
import { copyTextToClipboard, getLiveWebsiteBaseUrl } from '../utils/depotCalculators';
import { FIREBASE_PROJECT_ID, signInWithGoogleRedirectFallback } from '../services/cloudSync';

interface AuthorizedDomainAlertProps {
  error: string;
  className?: string;
}

const FIREBASE_AUTH_SETTINGS_URL = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings`;
const GCP_AUTH_AUDIENCE_URL = `https://console.cloud.google.com/auth/audience?project=${FIREBASE_PROJECT_ID}`;
const GCP_OAUTH_CONSENT_URL = `https://console.cloud.google.com/apis/credentials/consent?project=${FIREBASE_PROJECT_ID}`;
const GCP_CREDENTIALS_URL = `https://console.cloud.google.com/apis/credentials?project=${FIREBASE_PROJECT_ID}`;
const GCP_DRIVE_API_URL = `https://console.cloud.google.com/apis/library/drive.googleapis.com?project=${FIREBASE_PROJECT_ID}`;

export const AuthorizedDomainAlert: React.FC<AuthorizedDomainAlertProps> = ({
  error,
  className = '',
}) => {
  const [copiedValue, setCopiedValue] = useState<string>('');

  if (!error) return null;

  const lower = error.toLowerCase();
  const isUnauthorizedDomain =
    lower.includes('authorized domains') || lower.includes('unauthorized-domain');
  const isVerificationBlocked =
    lower.includes('verification') ||
    lower.includes('access blocked') ||
    lower.includes('access_denied') ||
    lower.includes('403') ||
    lower.includes('test users');
  const isDriveApiDisabled =
    lower.includes('drive.googleapis.com') ||
    lower.includes('has not been used in project') ||
    (lower.includes('disabled') && lower.includes('google drive'));
  const needsNewTab =
    lower.includes('new browser tab') ||
    lower.includes('new tab') ||
    lower.includes('popup') ||
    lower.includes('closed before finishing') ||
    lower.includes('embedded') ||
    lower.includes('chrome') ||
    lower.includes('safari') ||
    lower.includes('firefox') ||
    lower.includes('disallowed-useragent') ||
    lower.includes('in-app browser') ||
    lower.includes('standard browser');

  const inIframe = (() => {
    try {
      return typeof window !== 'undefined' && window.self !== window.top;
    } catch {
      return true;
    }
  })();

  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
  const companionHost = currentHost.startsWith('ais-dev-')
    ? currentHost.replace(/^ais-dev-/, 'ais-pre-')
    : currentHost.startsWith('ais-pre-')
      ? currentHost.replace(/^ais-pre-/, 'ais-dev-')
      : '';

  const hostsToAuthorize = Array.from(
    new Set([currentHost, companionHost].filter(Boolean))
  ).filter((h) => h !== 'localhost' && h !== 'appassets.local');

  const publicBrowserUrl = getLiveWebsiteBaseUrl();
  const currentAppUrl = typeof window !== 'undefined' ? window.location.href : publicBrowserUrl;
  const newTabUrl = (() => {
    if (typeof window === 'undefined') return currentAppUrl;
    if (!lower.includes('google drive')) return currentAppUrl;
    try {
      const u = new URL(window.location.href);
      u.searchParams.set('open_settings', 'google_drive');
      return u.toString();
    } catch {
      return currentAppUrl;
    }
  })();

  const handleCopy = (value: string) => {
    void copyTextToClipboard(value);
    setCopiedValue(value);
    setTimeout(() => setCopiedValue(''), 2000);
  };

  return (
    <div
      className={`rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-black space-y-2.5 ${className}`}
    >
      <p className="leading-relaxed">{error}</p>

      {isDriveApiDisabled && (
        <div className="space-y-2 border-t border-rose-200 pt-2.5">
          <p className="text-[11px] text-black leading-relaxed">
            Google Drive API is being enabled for project{' '}
            <code className="font-mono-num text-black">{FIREBASE_PROJECT_ID}</code>. If this message still appears after a minute, open the Google Cloud API page below and verify <strong>Google Drive API</strong> shows <strong>Enabled</strong>, then retry.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <a
              href={GCP_DRIVE_API_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-700"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Enable Google Drive API</span>
            </a>
          </div>
        </div>
      )}

      {isVerificationBlocked && (
        <div className="space-y-2 border-t border-rose-200 pt-2.5">
          <p className="text-[11px] text-black leading-relaxed">
            Google shows <strong>&ldquo;has not completed the Google verification process&rdquo;</strong> while the app is in{' '}
            <strong>Testing</strong> mode and your Gmail is not yet listed under{' '}
            <strong>Test users</strong> for project{' '}
            <code className="font-mono-num text-black">{FIREBASE_PROJECT_ID}</code>:
          </p>
          <ol className="list-decimal list-inside space-y-1 text-[11px] text-black">
            <li>
              Open <strong>Google Cloud Console → Google Auth Platform → Audience</strong> below.
            </li>
            <li>
              Under <strong>Test users</strong>, click <strong>+ Add users</strong> to add a Gmail account and click <strong>Save</strong> — or click <strong>Publish App</strong> under <strong>Publishing status</strong> so any Gmail account can connect Google Drive.
            </li>
          </ol>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <a
              href={GCP_AUTH_AUDIENCE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-700"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Open Test Users (Audience)</span>
            </a>
            <a
              href={GCP_OAUTH_CONSENT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-medium text-black hover:bg-slate-100"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Open Consent Screen</span>
            </a>
          </div>
        </div>
      )}

      {isUnauthorizedDomain && (
        <div className="space-y-2 border-t border-rose-200 pt-2.5">
          <p className="text-[11px] text-black leading-relaxed">
            Sign in to Firebase Console as the project owner, then copy these domain(s) and add them under{' '}
            <strong>Authentication → Settings → Authorized domains</strong>{' '}
            (Project: <code className="font-mono-num text-black">{FIREBASE_PROJECT_ID}</code>):
          </p>
          {hostsToAuthorize.map((host) => (
            <div
              key={host}
              className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5"
            >
              <code className="truncate font-mono-num text-[11px] text-black">{host}</code>
              <button
                type="button"
                onClick={() => handleCopy(host)}
                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-black hover:bg-slate-100 shrink-0 cursor-pointer"
              >
                {copiedValue === host ? (
                  <>
                    <Check className="h-3 w-3 text-black" />
                    <span className="text-black">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          ))}

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <a
              href={FIREBASE_AUTH_SETTINGS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-700"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Open Firebase Authorized Domains</span>
            </a>
            <a
              href={GCP_CREDENTIALS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-medium text-black hover:bg-slate-100"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Open OAuth JS Origins (Drive)</span>
            </a>
            {publicBrowserUrl && !currentAppUrl.startsWith(publicBrowserUrl) && (
              <a
                href={publicBrowserUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-medium text-black hover:bg-slate-100"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open Live Website</span>
              </a>
            )}
          </div>
          {currentHost && currentHost !== 'localhost' && currentHost !== 'appassets.local' && (
            <p className="text-[10px] text-[#94A3B8] leading-relaxed">
              For Google Drive on GitHub Pages, also add{' '}
              <code className="font-mono-num text-black">https://{currentHost}</code> under{' '}
              <strong>OAuth 2.0 Client ID → Authorized JavaScript origins</strong> in Google Cloud Console.
            </p>
          )}
        </div>
      )}

      {!isUnauthorizedDomain && !isVerificationBlocked && needsNewTab && typeof window !== 'undefined' && (
        <div className="flex flex-wrap items-center gap-2 border-t border-rose-200 pt-2">
          {!inIframe && (
            <button
              type="button"
              onClick={() => void signInWithGoogleRedirectFallback('', lower.includes('google drive'))}
              className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-700 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Use Redirect Sign-In (No Popup)</span>
            </button>
          )}
          <a
            href={newTabUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[11px] font-semibold ${
              inIframe
                ? 'bg-sky-600 text-white hover:bg-sky-700'
                : 'border border-slate-200 bg-slate-50 text-black hover:bg-slate-100'
            }`}
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Open App in New Tab</span>
          </a>
          {(lower.includes('google drive') || lower.includes('google sign-in')) && (
            <a
              href={GCP_AUTH_AUDIENCE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-amber-400/40 bg-amber-400/10 px-3 py-1.5 text-[11px] font-medium text-black hover:bg-amber-400/20"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Test Users / Publish App</span>
            </a>
          )}
          {publicBrowserUrl && !currentAppUrl.startsWith(publicBrowserUrl) && (
            <a
              href={publicBrowserUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-medium text-black hover:bg-slate-100"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Open Live Website</span>
            </a>
          )}
        </div>
      )}
    </div>
  );
};

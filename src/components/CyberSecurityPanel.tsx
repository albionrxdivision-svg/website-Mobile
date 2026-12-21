import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unlock,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { DepotAppState } from '../types/depot';
import {
  appendSecurityAuditLog,
  buildOtpAuthUri,
  clearLoginLockout,
  clearSecurityAuditLog,
  computeSecurityScore,
  CyberSecurityConfig,
  evaluatePasswordStrength,
  formatRemainingLockout,
  generateRecoveryCodes,
  generateTotpSecretBase32,
  getLoginLockoutState,
  hashRecoveryCodes,
  loadSecurityAuditLog,
  SecurityAuditEntry,
  validateStrongPasswordPolicy,
  verifyAuditLogIntegrity,
  verifyTotpCode,
} from '../utils/cyberSecurity';
import { verifyAdminPassword } from '../utils/passwordHasher';
import { copyTextToClipboard } from '../utils/depotCalculators';

interface CyberSecurityPanelProps {
  appState: DepotAppState;
  cloudUser: User | null;
  cyberSecurityConfig: CyberSecurityConfig;
  onUpdateCyberSecurityConfig: (next: CyberSecurityConfig) => void;
  onUpdateAdminAuth: (options: {
    loginId?: string;
    newPassword?: string;
    resetPassword?: boolean;
  }) => Promise<void>;
  onSetAdminPin: (pin: string) => void;
  onLockSession: () => void;
  onRequireAdminDelete?: (
    title: string,
    description: string,
    execute: () => Promise<void>
  ) => Promise<boolean>;
}

export const CyberSecurityPanel: React.FC<CyberSecurityPanelProps> = ({
  appState,
  cloudUser,
  cyberSecurityConfig,
  onUpdateCyberSecurityConfig,
  onUpdateAdminAuth,
  onSetAdminPin,
  onLockSession,
  onRequireAdminDelete,
}) => {
  // Credentials state
  const [loginIdInput, setLoginIdInput] = useState(appState.adminAuth.loginId || 'rangpur');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [credError, setCredError] = useState('');
  const [credSuccess, setCredSuccess] = useState('');
  const [savingCreds, setSavingCreds] = useState(false);
  const [confirmResetDefault, setConfirmResetDefault] = useState(false);

  // 2FA setup & management state
  const [setupSecret, setSetupSecret] = useState('');
  const [setupQrDataUrl, setSetupQrDataUrl] = useState('');
  const [setupVerifyCode, setSetupVerifyCode] = useState('');
  const [setupError, setSetupError] = useState('');
  const [setupBusy, setSetupBusy] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);

  const [freshRecoveryCodes, setFreshRecoveryCodes] = useState<string[] | null>(null);
  const [copiedCodes, setCopiedCodes] = useState(false);

  const [disablePromptOpen, setDisablePromptOpen] = useState(false);
  const [disableVerifyInput, setDisableVerifyInput] = useState('');
  const [disableError, setDisableError] = useState('');
  const [disableBusy, setDisableBusy] = useState(false);

  const [regenPromptOpen, setRegenPromptOpen] = useState(false);
  const [regenVerifyInput, setRegenVerifyInput] = useState('');
  const [regenError, setRegenError] = useState('');
  const [regenBusy, setRegenBusy] = useState(false);

  // Lockout live state
  const [lockoutState, setLockoutState] = useState(() => getLoginLockoutState());

  // Audit log state
  const [auditEntries, setAuditEntries] = useState<SecurityAuditEntry[]>(() =>
    loadSecurityAuditLog()
  );
  const [integrityResult, setIntegrityResult] = useState<{
    checked: boolean;
    valid: boolean;
    brokenIndex: number;
  } | null>(null);
  const [confirmClearLog, setConfirmClearLog] = useState(false);

  useEffect(() => {
    setLoginIdInput(appState.adminAuth.loginId || 'rangpur');
  }, [appState.adminAuth.loginId]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setLockoutState(getLoginLockoutState());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const securityScore = useMemo(
    () => computeSecurityScore(appState, cyberSecurityConfig, cloudUser),
    [appState, cyberSecurityConfig, cloudUser]
  );

  const passwordStrength = useMemo(() => evaluatePasswordStrength(newPassword), [newPassword]);

  const refreshAuditLog = () => {
    setAuditEntries(loadSecurityAuditLog());
  };

  const updateCfg = (patch: Partial<CyberSecurityConfig>, logDetail?: string) => {
    const next: CyberSecurityConfig = {
      ...cyberSecurityConfig,
      ...patch,
      updatedAtMs: Date.now(),
    };
    onUpdateCyberSecurityConfig(next);
    if (logDetail) {
      void appendSecurityAuditLog('SETTINGS_CHANGED', 'info', logDetail).then(refreshAuditLog);
    }
  };

  const handleSaveCredentials = async () => {
    setCredError('');
    setCredSuccess('');
    const trimmedPass = newPassword.trim();

    if (trimmedPass) {
      if (trimmedPass !== confirmPassword.trim()) {
        setCredError('New password and Confirm Password do not match.');
        return;
      }
      if (cyberSecurityConfig.strongPasswordPolicyEnabled) {
        const policyErr = validateStrongPasswordPolicy(trimmedPass);
        if (policyErr) {
          setCredError(policyErr);
          return;
        }
      } else if (trimmedPass.length < 4) {
        setCredError('Admin password must be at least 4 characters.');
        return;
      }
    }

    setSavingCreds(true);
    try {
      await onUpdateAdminAuth({
        loginId: loginIdInput,
        ...(trimmedPass ? { newPassword: trimmedPass } : {}),
      });
      setNewPassword('');
      setConfirmPassword('');
      setCredSuccess('Admin Login ID & password updated and synced.');
      refreshAuditLog();
      window.setTimeout(() => setCredSuccess(''), 3500);
    } catch (err) {
      setCredError(err instanceof Error ? err.message : 'Could not update Admin credentials.');
    } finally {
      setSavingCreds(false);
    }
  };

  const handleResetPasswordDefault = async () => {
    setCredError('');
    setCredSuccess('');
    setConfirmResetDefault(false);
    try {
      await onSetAdminPin('');
      setCredSuccess('Admin password reset to default (rangpur). Please set a strong password soon.');
      refreshAuditLog();
      window.setTimeout(() => setCredSuccess(''), 4000);
    } catch (err) {
      setCredError(err instanceof Error ? err.message : 'Could not reset password.');
    }
  };

  const handleStart2FASetup = async () => {
    setSetupError('');
    setSetupVerifyCode('');
    setFreshRecoveryCodes(null);
    try {
      const secret = generateTotpSecretBase32(20);
      const uri = buildOtpAuthUri(appState.adminAuth.loginId || 'Admin', secret, 'RANGPUR DEPOT');
      const qrDataUrl = await QRCode.toDataURL(uri, {
        width: 220,
        margin: 2,
        color: {
          dark: '#061325',
          light: '#FFFFFF',
        },
        errorCorrectionLevel: 'M',
      });
      setSetupSecret(secret);
      setSetupQrDataUrl(qrDataUrl);
    } catch (err) {
      setSetupError(err instanceof Error ? err.message : 'Could not generate 2FA QR code.');
    }
  };

  const handleCancel2FASetup = () => {
    setSetupSecret('');
    setSetupQrDataUrl('');
    setSetupVerifyCode('');
    setSetupError('');
  };

  const handleConfirmEnable2FA = async () => {
    setSetupError('');
    if (!setupSecret) return;
    const cleanCode = setupVerifyCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleanCode)) {
      setSetupError('Please enter the 6-digit code from your Authenticator app.');
      return;
    }
    if (!verifyTotpCode(setupSecret, cleanCode, 1)) {
      setSetupError('Invalid 6-digit code. Check your phone time sync and try again.');
      return;
    }

    setSetupBusy(true);
    try {
      const codes = generateRecoveryCodes(8);
      const hashes = await hashRecoveryCodes(codes);
      onUpdateCyberSecurityConfig({
        ...cyberSecurityConfig,
        twoFactorEnabled: true,
        totpSecretBase32: setupSecret,
        recoveryCodeHashes: hashes,
        updatedAtMs: Date.now(),
      });
      setFreshRecoveryCodes(codes);
      setSetupSecret('');
      setSetupQrDataUrl('');
      setSetupVerifyCode('');
      await appendSecurityAuditLog(
        'TWO_FACTOR_ENABLED',
        'info',
        'Authenticator 2FA (TOTP) enabled with 8 backup recovery codes.'
      );
      refreshAuditLog();
    } catch (err) {
      setSetupError(err instanceof Error ? err.message : 'Failed to enable 2FA.');
    } finally {
      setSetupBusy(false);
    }
  };

  const verifyAdminIdentityForSensitiveAction = async (input: string): Promise<boolean> => {
    const trimmed = input.trim();
    if (!trimmed) return false;
    if (
      cyberSecurityConfig.twoFactorEnabled &&
      cyberSecurityConfig.totpSecretBase32 &&
      /^\d{6}$/.test(trimmed.replace(/\s+/g, '')) &&
      verifyTotpCode(cyberSecurityConfig.totpSecretBase32, trimmed, 1)
    ) {
      return true;
    }
    return verifyAdminPassword(trimmed, appState.adminAuth);
  };

  const handleDisable2FA = async () => {
    setDisableError('');
    setDisableBusy(true);
    try {
      const ok = await verifyAdminIdentityForSensitiveAction(disableVerifyInput);
      if (!ok) {
        setDisableError('Verification failed. Enter your current Admin password or live 6-digit 2FA code.');
        return;
      }
      onUpdateCyberSecurityConfig({
        ...cyberSecurityConfig,
        twoFactorEnabled: false,
        totpSecretBase32: '',
        recoveryCodeHashes: [],
        updatedAtMs: Date.now(),
      });
      setDisablePromptOpen(false);
      setDisableVerifyInput('');
      setFreshRecoveryCodes(null);
      await appendSecurityAuditLog(
        'TWO_FACTOR_DISABLED',
        'warning',
        'Authenticator 2FA (TOTP) was disabled by admin.'
      );
      refreshAuditLog();
    } finally {
      setDisableBusy(false);
    }
  };

  const handleRegenerateRecoveryCodes = async () => {
    setRegenError('');
    setRegenBusy(true);
    try {
      const ok = await verifyAdminIdentityForSensitiveAction(regenVerifyInput);
      if (!ok) {
        setRegenError('Verification failed. Enter your current Admin password or live 6-digit 2FA code.');
        return;
      }
      const codes = generateRecoveryCodes(8);
      const hashes = await hashRecoveryCodes(codes);
      onUpdateCyberSecurityConfig({
        ...cyberSecurityConfig,
        recoveryCodeHashes: hashes,
        updatedAtMs: Date.now(),
      });
      setFreshRecoveryCodes(codes);
      setRegenPromptOpen(false);
      setRegenVerifyInput('');
      await appendSecurityAuditLog(
        'SETTINGS_CHANGED',
        'info',
        '2FA backup recovery codes regenerated (previous codes invalidated).'
      );
      refreshAuditLog();
    } finally {
      setRegenBusy(false);
    }
  };

  const handleDownloadRecoveryCodes = (codes: string[]) => {
    const content = [
      'RANGPUR DEPOT — 2FA Backup Recovery Codes',
      `Generated: ${new Date().toLocaleString()}`,
      'Each code can be used ONCE if you lose access to your Authenticator app.',
      'Store this file somewhere private and offline.',
      '',
      ...codes.map((c, i) => `${i + 1}. ${c}`),
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rangpur-depot-2fa-recovery-codes.txt`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleVerifyAuditIntegrity = async () => {
    const result = await verifyAuditLogIntegrity(auditEntries);
    setIntegrityResult({ checked: true, ...result });
  };

  const handleExportAuditLog = () => {
    const blob = new Blob([JSON.stringify(auditEntries, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rangpur-depot-security-log-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleClearAuditLog = () => {
    const executeClear = async () => {
      clearSecurityAuditLog();
      setAuditEntries([]);
      setIntegrityResult(null);
      setConfirmClearLog(false);
    };
    if (onRequireAdminDelete) {
      void onRequireAdminDelete(
        'Clear Security Audit Log',
        'This will permanently clear all recorded security audit log entries on this browser. Enter Admin password to confirm.',
        executeClear
      );
      return;
    }
    setConfirmClearLog(false);
  };

  const scoreTone =
    securityScore.score >= 85
      ? { text: 'text-[#34F59B]', bar: 'bg-[#34F59B]', border: 'border-[#34F59B]/40' }
      : securityScore.score >= 65
        ? { text: 'text-[#00D4FF]', bar: 'bg-[#00D4FF]', border: 'border-[#00D4FF]/40' }
        : securityScore.score >= 45
          ? { text: 'text-[#FBBF24]', bar: 'bg-[#FBBF24]', border: 'border-[#FBBF24]/40' }
          : { text: 'text-[#FB7185]', bar: 'bg-[#FB7185]', border: 'border-[#FB7185]/40' };

  const strengthColor =
    passwordStrength.score >= 85
      ? 'bg-[#34F59B]'
      : passwordStrength.score >= 65
        ? 'bg-[#00D4FF]'
        : passwordStrength.score >= 40
          ? 'bg-[#FBBF24]'
          : 'bg-[#FB7185]';

  const activeDefenses = [
    { label: 'Password Encryption', value: 'PBKDF2-SHA256 (210k rounds)' },
    { label: 'Timing Attack Guard', value: 'Constant-time ID & hash verify' },
    { label: 'API Rate Limiter', value: 'Per-IP flood & abuse protection' },
    { label: 'Cross-Site Guard', value: 'Strict Origin check on API POST' },
    { label: 'HTTP Security Headers', value: 'No-sniff, Referrer, Permissions, HSTS' },
    { label: 'Payload Sanitizer', value: 'Prototype-pollution key blocker' },
    { label: 'Database Access Rules', value: 'Owner-only strict schema validation' },
    { label: 'Session Expiration', value: '24h TTL + idle auto-lock' },
  ];

  return (
    <section className="p-3 sm:p-5 space-y-5">
      {/* Header & Logout */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#00D4FF]/35 bg-[#091322]">
            <ShieldCheck className="h-5 w-5 text-[#00D4FF]" />
          </div>
          <div className="min-w-0">
            <h3 className="text-base font-bold text-[#F8FBFF]">Cyber Security Center</h3>
            <p className="text-xs text-[#9CB3D1]">
              Multi-layer protection for Admin login, 2FA, brute-force blocking &amp; audit logs
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onLockSession}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#FB7185]/40 bg-[#FB7185]/10 px-3.5 py-2 text-xs font-semibold text-[#FDA4AF] hover:bg-[#FB7185]/20 min-h-[38px] cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Logout &amp; Lock Now</span>
        </button>
      </div>

      {/* 1. Live Security Score Banner */}
      <div className={`rounded-xl border ${scoreTone.border} bg-[#091322] p-4 space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9CB3D1]">
              Overall Security Score
            </p>
            <div className="flex items-baseline gap-2.5">
              <span className={`font-mono-num text-2xl font-bold ${scoreTone.text}`}>
                {securityScore.score}/100
              </span>
              <span className={`text-sm font-semibold ${scoreTone.text}`}>
                Grade {securityScore.grade} · {securityScore.label}
              </span>
            </div>
          </div>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-[#172842]">
          <div
            className={`h-full rounded-full transition-all duration-300 ${scoreTone.bar}`}
            style={{ width: `${securityScore.score}%` }}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
          {securityScore.items.map((item) => (
            <div
              key={item.id}
              className="flex items-start gap-2 rounded-lg border border-[#1E3352] bg-[#0E1B2E] px-3 py-2"
            >
              {item.passed ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#34F59B] mt-0.5" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#FBBF24] mt-0.5" />
              )}
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#F8FBFF] leading-snug">
                  {item.label}{' '}
                  <span className="font-mono-num text-[10px] text-[#738BA8]">
                    (+{item.points})
                  </span>
                </p>
                {!item.passed && (
                  <p className="text-[11px] text-[#9CB3D1] leading-snug mt-0.5">{item.hint}</p>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 2. Admin Credentials & Strong Password Policy */}
      <div className="rounded-xl border border-[#1E3352] bg-[#091322] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[#00D4FF]" />
            <h4 className="text-sm font-semibold text-[#F8FBFF]">
              Admin Login ID &amp; Strong Password
            </h4>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-[#9CB3D1] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={cyberSecurityConfig.strongPasswordPolicyEnabled}
              onChange={(e) =>
                updateCfg(
                  { strongPasswordPolicyEnabled: e.target.checked },
                  `Strong password policy turned ${e.target.checked ? 'ON' : 'OFF'}.`
                )
              }
              className="h-4 w-4 rounded border-[#243B5E] accent-[#00D4FF]"
            />
            <span>Enforce Strong Password Policy</span>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-[#9CB3D1] mb-1">
              Admin Login ID
            </label>
            <input
              type="text"
              autoComplete="username"
              value={loginIdInput}
              onChange={(e) => setLoginIdInput(e.target.value)}
              placeholder="rangpur"
              className="w-full rounded-lg border border-[#243B5E] bg-[#0E1B2E] px-3 py-2 font-mono-num text-sm text-[#F8FBFF] focus:border-[#00D4FF] focus:outline-none min-h-[42px]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#9CB3D1] mb-1">
              New Password (Optional)
            </label>
            <div className="relative">
              <input
                type={showNewPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Leave blank to keep current"
                className="w-full rounded-lg border border-[#243B5E] bg-[#0E1B2E] pl-3 pr-9 py-2 text-sm text-[#F8FBFF] focus:border-[#00D4FF] focus:outline-none min-h-[42px]"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((v) => !v)}
                aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#738BA8] hover:text-[#F8FBFF] cursor-pointer"
              >
                {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#9CB3D1] mb-1">
              Confirm New Password
            </label>
            <input
              type={showNewPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-type new password"
              className="w-full rounded-lg border border-[#243B5E] bg-[#0E1B2E] px-3 py-2 text-sm text-[#F8FBFF] focus:border-[#00D4FF] focus:outline-none min-h-[42px]"
            />
          </div>
        </div>

        {newPassword.length > 0 && (
          <div className="rounded-lg border border-[#1E3352] bg-[#0E1B2E] p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#9CB3D1]">Password Strength</span>
              <span className="font-semibold text-[#F8FBFF]">
                {passwordStrength.label} ({passwordStrength.score}%)
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#172842]">
              <div
                className={`h-full rounded-full transition-all duration-200 ${strengthColor}`}
                style={{ width: `${passwordStrength.score}%` }}
              />
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
              {[
                { ok: passwordStrength.checks.minLength, text: '10+ chars' },
                { ok: passwordStrength.checks.hasUpper, text: 'Uppercase (A-Z)' },
                { ok: passwordStrength.checks.hasLower, text: 'Lowercase (a-z)' },
                { ok: passwordStrength.checks.hasNumber, text: 'Number (0-9)' },
                { ok: passwordStrength.checks.hasSymbol, text: 'Symbol (@#$!)' },
                { ok: passwordStrength.checks.notCommon, text: 'Not common' },
              ].map((c) => (
                <span
                  key={c.text}
                  className={`inline-flex items-center gap-1 ${
                    c.ok ? 'text-[#34F59B]' : 'text-[#738BA8]'
                  }`}
                >
                  <Check className={`h-3 w-3 ${c.ok ? 'opacity-100' : 'opacity-30'}`} />
                  {c.text}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={savingCreds}
            onClick={() => void handleSaveCredentials()}
            className="rounded-lg bg-[#00D4FF] px-4 py-2 text-xs font-semibold text-[#061325] hover:bg-[#38E1FF] disabled:opacity-60 min-h-[40px] cursor-pointer"
          >
            {savingCreds ? 'Saving...' : 'Save Admin Credentials'}
          </button>

          {appState.adminAuth.passwordHash && !confirmResetDefault && (
            <button
              type="button"
              onClick={() => setConfirmResetDefault(true)}
              className="rounded-lg border border-[#FB7185]/40 px-3.5 py-2 text-xs font-medium text-[#FB7185] hover:bg-[#FB7185]/10 min-h-[40px] cursor-pointer"
            >
              Reset Password to Default
            </button>
          )}

          {confirmResetDefault && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#FB7185]/40 bg-[#FB7185]/10 px-3 py-1.5">
              <span className="text-[11px] text-[#FDA4AF]">
                Reset password to weak default &quot;rangpur&quot;?
              </span>
              <button
                type="button"
                onClick={() => void handleResetPasswordDefault()}
                className="rounded bg-[#FB7185] px-2.5 py-1 text-[11px] font-semibold text-[#061325] cursor-pointer"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetDefault(false)}
                className="rounded border border-[#243B5E] px-2.5 py-1 text-[11px] text-[#9CB3D1] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>

        {credError && <p className="text-xs text-[#FDA4AF]">{credError}</p>}
        {credSuccess && <p className="text-xs text-[#34F59B]">{credSuccess}</p>}
      </div>

      {/* 3. Two-Factor Authentication (TOTP 2FA) */}
      <div className="rounded-xl border border-[#1E3352] bg-[#091322] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-[#00D4FF]" />
            <div>
              <h4 className="text-sm font-semibold text-[#F8FBFF]">
                Two-Factor Authentication (2FA — Authenticator App)
              </h4>
              <p className="text-[11px] text-[#9CB3D1]">
                Works with Google Authenticator, Authy, or Microsoft Authenticator (offline 6-digit code)
              </p>
            </div>
          </div>
          <span
            className={`text-xs font-bold px-2.5 py-1 rounded-md border ${
              cyberSecurityConfig.twoFactorEnabled
                ? 'border-[#34F59B]/40 bg-[#34F59B]/10 text-[#34F59B]'
                : 'border-[#FBBF24]/40 bg-[#FBBF24]/10 text-[#FBBF24]'
            }`}
          >
            {cyberSecurityConfig.twoFactorEnabled ? '2FA ACTIVE' : '2FA OFF'}
          </span>
        </div>

        {/* One-time freshly generated recovery codes */}
        {freshRecoveryCodes && (
          <div className="rounded-lg border border-[#FBBF24]/45 bg-[#FBBF24]/10 p-3.5 space-y-3">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-[#FBBF24] shrink-0 mt-0.5" />
              <div className="text-xs text-[#FDE68A]">
                <p className="font-semibold">Save your 8 one-time Backup Recovery Codes now!</p>
                <p className="text-[11px] text-[#FCD34D] mt-0.5">
                  Each code works once if you lose your phone. These codes are stored securely
                  hashed and will NOT be shown again after you leave this screen.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {freshRecoveryCodes.map((code) => (
                <div
                  key={code}
                  className="rounded border border-[#243B5E] bg-[#070E1A] px-2.5 py-1.5 text-center font-mono-num text-xs font-semibold text-[#F8FBFF]"
                >
                  {code}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  await copyTextToClipboard(freshRecoveryCodes.join('\n'));
                  setCopiedCodes(true);
                  window.setTimeout(() => setCopiedCodes(false), 2000);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5E] bg-[#0E1B2E] px-3 py-1.5 text-xs font-medium text-[#F8FBFF] hover:border-[#00D4FF]/60 cursor-pointer"
              >
                {copiedCodes ? <Check className="h-3.5 w-3.5 text-[#34F59B]" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedCodes ? 'Copied' : 'Copy All'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadRecoveryCodes(freshRecoveryCodes)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5E] bg-[#0E1B2E] px-3 py-1.5 text-xs font-medium text-[#F8FBFF] hover:border-[#00D4FF]/60 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download .txt</span>
              </button>
              <button
                type="button"
                onClick={() => setFreshRecoveryCodes(null)}
                className="rounded-lg bg-[#00D4FF] px-3 py-1.5 text-xs font-semibold text-[#061325] cursor-pointer"
              >
                I Have Saved Them
              </button>
            </div>
          </div>
        )}

        {/* Not enabled yet: Setup trigger or QR setup */}
        {!cyberSecurityConfig.twoFactorEnabled && !setupSecret && (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handleStart2FASetup()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#00D4FF] px-4 py-2 text-xs font-semibold text-[#061325] hover:bg-[#38E1FF] min-h-[40px] cursor-pointer"
            >
              <Smartphone className="h-4 w-4" />
              <span>Enable Authenticator 2FA</span>
            </button>
            {setupError && <p className="text-xs text-[#FDA4AF]">{setupError}</p>}
          </div>
        )}

        {!cyberSecurityConfig.twoFactorEnabled && setupSecret && (
          <div className="rounded-xl border border-[#00D4FF]/35 bg-[#0E1B2E] p-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-4 items-center">
              <div className="mx-auto sm:mx-0 rounded-xl bg-white p-2.5 w-fit">
                {setupQrDataUrl && (
                  <img
                    src={setupQrDataUrl}
                    alt="Scan this QR code with Google Authenticator or Authy"
                    className="h-[180px] w-[180px] block"
                  />
                )}
              </div>
              <div className="space-y-3">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-[#F8FBFF]">
                    Step 1: Scan QR code in your Authenticator app
                  </p>
                  <p className="text-[11px] text-[#9CB3D1]">
                    Generated 100% locally in your browser — never sent to any external QR website.
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-[11px] font-medium text-[#9CB3D1]">
                    Or enter this secret key manually:
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 truncate rounded-lg border border-[#243B5E] bg-[#070E1A] px-2.5 py-2 font-mono-num text-xs text-[#00D4FF]">
                      {setupSecret}
                    </code>
                    <button
                      type="button"
                      onClick={async () => {
                        await copyTextToClipboard(setupSecret);
                        setCopiedSecret(true);
                        window.setTimeout(() => setCopiedSecret(false), 1800);
                      }}
                      className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#243B5E] bg-[#091322] px-2.5 text-xs text-[#F8FBFF] hover:border-[#00D4FF]/60 cursor-pointer"
                    >
                      {copiedSecret ? <Check className="h-3.5 w-3.5 text-[#34F59B]" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedSecret ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#F8FBFF]">
                    Step 2: Enter the 6-digit code to verify &amp; activate
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={setupVerifyCode}
                      onChange={(e) => setSetupVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      className="w-36 rounded-lg border border-[#243B5E] bg-[#070E1A] px-3 py-2 text-center font-mono-num text-base tracking-widest text-[#F8FBFF] focus:border-[#00D4FF] focus:outline-none min-h-[42px]"
                    />
                    <button
                      type="button"
                      disabled={setupBusy}
                      onClick={() => void handleConfirmEnable2FA()}
                      className="rounded-lg bg-[#34F59B] px-4 py-2 text-xs font-semibold text-[#061325] hover:bg-[#5AF9B0] disabled:opacity-60 min-h-[42px] cursor-pointer"
                    >
                      {setupBusy ? 'Activating...' : 'Verify & Activate 2FA'}
                    </button>
                    <button
                      type="button"
                      onClick={handleCancel2FASetup}
                      className="rounded-lg border border-[#243B5E] px-3 py-2 text-xs text-[#9CB3D1] hover:text-[#F8FBFF] min-h-[42px] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                  {setupError && <p className="text-xs text-[#FDA4AF]">{setupError}</p>}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Active 2FA controls */}
        {cyberSecurityConfig.twoFactorEnabled && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#1E3352] bg-[#0E1B2E] px-3.5 py-2.5">
              <div className="text-xs text-[#9CB3D1]">
                Remaining backup recovery codes:{' '}
                <span className="font-mono-num font-bold text-[#F8FBFF]">
                  {cyberSecurityConfig.recoveryCodeHashes.length}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRegenPromptOpen((v) => !v);
                    setDisablePromptOpen(false);
                    setRegenError('');
                    setRegenVerifyInput('');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5E] bg-[#091322] px-3 py-1.5 text-xs font-medium text-[#F8FBFF] hover:border-[#00D4FF]/60 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Regenerate Recovery Codes</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDisablePromptOpen((v) => !v);
                    setRegenPromptOpen(false);
                    setDisableError('');
                    setDisableVerifyInput('');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#FB7185]/40 bg-[#FB7185]/10 px-3 py-1.5 text-xs font-medium text-[#FDA4AF] hover:bg-[#FB7185]/20 cursor-pointer"
                >
                  <Unlock className="h-3.5 w-3.5" />
                  <span>Disable 2FA</span>
                </button>
              </div>
            </div>

            {regenPromptOpen && (
              <div className="rounded-lg border border-[#243B5E] bg-[#0E1B2E] p-3 space-y-2">
                <p className="text-xs text-[#9CB3D1]">
                  Confirm your identity (current Admin password OR live 6-digit 2FA code) to generate new recovery codes:
                </p>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="password"
                    value={regenVerifyInput}
                    onChange={(e) => setRegenVerifyInput(e.target.value)}
                    placeholder="Admin password or 6-digit code"
                    className="flex-1 min-w-[200px] rounded-lg border border-[#243B5E] bg-[#070E1A] px-3 py-2 text-xs text-[#F8FBFF] min-h-[38px]"
                  />
                  <button
                    type="button"
                    disabled={regenBusy}
                    onClick={() => void handleRegenerateRecoveryCodes()}
                    className="rounded-lg bg-[#00D4FF] px-3.5 py-1.5 text-xs font-semibold text-[#061325] cursor-pointer"
                  >
                    {regenBusy ? 'Checking...' : 'Generate New Codes'}
                  </button>
                </div>
                {regenError && <p className="text-xs text-[#FDA4AF]">{regenError}</p>}
              </div>
            )}

            {disablePromptOpen && (
              <div className="rounded-lg border border-[#FB7185]/40 bg-[#FB7185]/10 p-3 space-y-2">
                <p className="text-xs text-[#FDA4AF]">
                  Enter your current Admin password OR live 6-digit 2FA code to turn OFF 2FA:
                </p>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="password"
                    value={disableVerifyInput}
                    onChange={(e) => setDisableVerifyInput(e.target.value)}
                    placeholder="Admin password or 6-digit code"
                    className="flex-1 min-w-[200px] rounded-lg border border-[#FB7185]/40 bg-[#070E1A] px-3 py-2 text-xs text-[#F8FBFF] min-h-[38px]"
                  />
                  <button
                    type="button"
                    disabled={disableBusy}
                    onClick={() => void handleDisable2FA()}
                    className="rounded-lg bg-[#FB7185] px-3.5 py-1.5 text-xs font-semibold text-[#061325] cursor-pointer"
                  >
                    {disableBusy ? 'Checking...' : 'Confirm Disable'}
                  </button>
                </div>
                {disableError && <p className="text-xs text-[#FDA4AF]">{disableError}</p>}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 4. Brute-Force Protection, Auto-Lock & Privacy Shield */}
      <div className="rounded-xl border border-[#1E3352] bg-[#091322] p-4 space-y-4">
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-[#00D4FF]" />
          <h4 className="text-sm font-semibold text-[#F8FBFF]">
            Brute-Force Lockout, Auto-Lock &amp; Privacy Shield
          </h4>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Brute-force */}
          <div className="rounded-lg border border-[#1E3352] bg-[#0E1B2E] p-3.5 space-y-3">
            <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
              <div>
                <p className="text-xs font-semibold text-[#F8FBFF]">Brute-Force Login Lockout</p>
                <p className="text-[11px] text-[#9CB3D1]">
                  Locks sign-in progressively after repeated wrong attempts (up to 4x duration)
                </p>
              </div>
              <input
                type="checkbox"
                checked={cyberSecurityConfig.bruteForceProtectionEnabled}
                onChange={(e) =>
                  updateCfg(
                    { bruteForceProtectionEnabled: e.target.checked },
                    `Brute-force protection turned ${e.target.checked ? 'ON' : 'OFF'}.`
                  )
                }
                className="h-4 w-4 rounded border-[#243B5E] accent-[#00D4FF]"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-[#9CB3D1] mb-1">Max Failed Attempts</label>
                <select
                  value={cyberSecurityConfig.maxFailedAttempts}
                  onChange={(e) =>
                    updateCfg(
                      { maxFailedAttempts: Number(e.target.value) },
                      `Max failed login attempts set to ${e.target.value}.`
                    )
                  }
                  className="w-full rounded-lg border border-[#243B5E] bg-[#070E1A] px-2.5 py-2 text-xs text-[#F8FBFF]"
                >
                  <option value={3}>3 attempts (Strict)</option>
                  <option value={5}>5 attempts (Recommended)</option>
                  <option value={8}>8 attempts</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-[#9CB3D1] mb-1">Lockout Duration</label>
                <select
                  value={cyberSecurityConfig.lockoutMinutes}
                  onChange={(e) =>
                    updateCfg(
                      { lockoutMinutes: Number(e.target.value) },
                      `Lockout duration set to ${e.target.value} minutes.`
                    )
                  }
                  className="w-full rounded-lg border border-[#243B5E] bg-[#070E1A] px-2.5 py-2 text-xs text-[#F8FBFF]"
                >
                  <option value={5}>5 minutes</option>
                  <option value={15}>15 minutes (Recommended)</option>
                  <option value={30}>30 minutes</option>
                  <option value={60}>60 minutes</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1E3352] pt-2.5 text-[11px]">
              <span className="text-[#9CB3D1]">
                {lockoutState.isLocked ? (
                  <span className="font-semibold text-[#FB7185]">
                    Locked ({formatRemainingLockout(lockoutState.remainingMs)} remaining)
                  </span>
                ) : (
                  <>
                    Failed attempts:{' '}
                    <span className="font-mono-num font-semibold text-[#F8FBFF]">
                      {lockoutState.failedAttempts}
                    </span>
                  </>
                )}
              </span>
              {(lockoutState.isLocked || lockoutState.failedAttempts > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    clearLoginLockout(true);
                    setLockoutState(getLoginLockoutState());
                    refreshAuditLog();
                  }}
                  className="rounded border border-[#243B5E] bg-[#091322] px-2.5 py-1 text-[11px] font-medium text-[#00D4FF] hover:border-[#00D4FF]/60 cursor-pointer"
                >
                  Clear Lockout
                </button>
              )}
            </div>
          </div>

          {/* Session & Privacy */}
          <div className="rounded-lg border border-[#1E3352] bg-[#0E1B2E] p-3.5 space-y-3">
            <div>
              <label className="block text-xs font-semibold text-[#F8FBFF] mb-1">
                Inactivity Auto-Lock Timer
              </label>
              <select
                value={cyberSecurityConfig.autoLockMinutes}
                onChange={(e) =>
                  updateCfg(
                    { autoLockMinutes: Number(e.target.value) },
                    `Inactivity auto-lock set to ${e.target.value === '0' ? 'OFF' : `${e.target.value}m`}.`
                  )
                }
                className="w-full rounded-lg border border-[#243B5E] bg-[#070E1A] px-2.5 py-2 text-xs text-[#F8FBFF]"
              >
                <option value={0}>Off (Manual logout only)</option>
                <option value={10}>10 minutes (Strict)</option>
                <option value={15}>15 minutes</option>
                <option value={30}>30 minutes (Recommended)</option>
                <option value={60}>1 hour</option>
                <option value={120}>2 hours</option>
              </select>
            </div>

            <label className="flex items-center justify-between gap-2 pt-1 cursor-pointer select-none">
              <div>
                <p className="text-xs font-semibold text-[#F8FBFF]">Privacy Blur Shield</p>
                <p className="text-[11px] text-[#9CB3D1]">
                  Automatically blurs screen when you switch tab or minimize window
                </p>
              </div>
              <input
                type="checkbox"
                checked={cyberSecurityConfig.privacyBlurEnabled}
                onChange={(e) =>
                  updateCfg(
                    { privacyBlurEnabled: e.target.checked },
                    `Privacy blur shield turned ${e.target.checked ? 'ON' : 'OFF'}.`
                  )
                }
                className="h-4 w-4 rounded border-[#243B5E] accent-[#00D4FF]"
              />
            </label>

            <label className="flex items-center justify-between gap-2 pt-1 cursor-pointer select-none">
              <div>
                <p className="text-xs font-semibold text-[#F8FBFF]">Tamper-Evident Audit Log</p>
                <p className="text-[11px] text-[#9CB3D1]">
                  Records security events in a SHA-256 hash chain
                </p>
              </div>
              <input
                type="checkbox"
                checked={cyberSecurityConfig.auditLogEnabled}
                onChange={(e) =>
                  updateCfg(
                    { auditLogEnabled: e.target.checked },
                    undefined
                  )
                }
                className="h-4 w-4 rounded border-[#243B5E] accent-[#00D4FF]"
              />
            </label>
          </div>
        </div>
      </div>

      {/* 5. Active Built-In Defenses Status */}
      <div className="rounded-xl border border-[#1E3352] bg-[#091322] p-4 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#34F59B]" />
          <h4 className="text-sm font-semibold text-[#F8FBFF]">
            Active Server &amp; Application Defenses
          </h4>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {activeDefenses.map((d) => (
            <div
              key={d.label}
              className="rounded-lg border border-[#1E3352] bg-[#0E1B2E] px-3 py-2 space-y-0.5"
            >
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#34F59B] shrink-0" />
                <p className="text-[11px] font-semibold text-[#F8FBFF] truncate">{d.label}</p>
              </div>
              <p className="text-[10px] text-[#9CB3D1] leading-snug">{d.value}</p>
            </div>
          ))}
        </div>
      </div>

      {/* 6. Tamper-Evident Security Activity Log */}
      <div className="rounded-xl border border-[#1E3352] bg-[#091322] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-[#00D4FF]" />
            <div>
              <h4 className="text-sm font-semibold text-[#F8FBFF]">
                Security Activity Log ({auditEntries.length})
              </h4>
              <p className="text-[11px] text-[#9CB3D1]">
                Hash-chained records detect any manual tampering or deletion in storage
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleVerifyAuditIntegrity()}
              className="inline-flex items-center gap-1 rounded-lg border border-[#243B5E] bg-[#0E1B2E] px-2.5 py-1.5 text-[11px] font-medium text-[#00D4FF] hover:border-[#00D4FF]/60 cursor-pointer"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Verify Integrity</span>
            </button>
            <button
              type="button"
              disabled={auditEntries.length === 0}
              onClick={handleExportAuditLog}
              className="inline-flex items-center gap-1 rounded-lg border border-[#243B5E] bg-[#0E1B2E] px-2.5 py-1.5 text-[11px] font-medium text-[#F8FBFF] hover:border-[#00D4FF]/60 disabled:opacity-40 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export JSON</span>
            </button>
            {auditEntries.length > 0 && !confirmClearLog && (
              <button
                type="button"
                onClick={() => setConfirmClearLog(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#FB7185]/40 bg-[#FB7185]/10 px-2.5 py-1.5 text-[11px] font-medium text-[#FDA4AF] cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear</span>
              </button>
            )}
            {confirmClearLog && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleClearAuditLog}
                  className="rounded bg-[#FB7185] px-2 py-1 text-[11px] font-semibold text-[#061325] cursor-pointer"
                >
                  Confirm Clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearLog(false)}
                  className="rounded border border-[#243B5E] px-2 py-1 text-[11px] text-[#9CB3D1] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>

        {integrityResult?.checked && (
          <div
            className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
              integrityResult.valid
                ? 'border-[#34F59B]/40 bg-[#34F59B]/10 text-[#34F59B]'
                : 'border-[#FB7185]/40 bg-[#FB7185]/10 text-[#FDA4AF]'
            }`}
          >
            {integrityResult.valid ? (
              <>
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  Hash chain verified — all {auditEntries.length} security log entries are intact and untampered.
                </span>
              </>
            ) : (
              <>
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>
                  Warning: Tampering detected at entry #{integrityResult.brokenIndex + 1}! Someone modified the stored log.
                </span>
              </>
            )}
          </div>
        )}

        {auditEntries.length === 0 ? (
          <p className="rounded-lg border border-[#1E3352] bg-[#0E1B2E] px-3 py-4 text-center text-xs text-[#738BA8]">
            No security events recorded yet. Sign-in attempts, 2FA updates, and settings changes will appear here.
          </p>
        ) : (
          <div className="max-h-72 overflow-y-auto rounded-lg border border-[#1E3352] bg-[#0E1B2E] divide-y divide-[#1E3352]">
            {[...auditEntries].reverse().map((entry) => {
              const sevClass =
                entry.severity === 'critical'
                  ? 'text-[#FB7185] border-[#FB7185]/40 bg-[#FB7185]/10'
                  : entry.severity === 'warning'
                    ? 'text-[#FBBF24] border-[#FBBF24]/40 bg-[#FBBF24]/10'
                    : 'text-[#00D4FF] border-[#00D4FF]/35 bg-[#00D4FF]/10';
              return (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-start justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono-num text-[10px] font-semibold uppercase ${sevClass}`}
                      >
                        {entry.type}
                      </span>
                      <span className="text-[#F8FBFF]">{entry.detail}</span>
                    </div>
                    <p className="font-mono-num text-[10px] text-[#657D9D]">
                      Hash: {entry.entryHash.slice(0, 14)}…
                    </p>
                  </div>
                  <span className="font-mono-num text-[10px] text-[#738BA8] shrink-0">
                    {new Date(entry.timestampMs).toLocaleString()}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};

import { User } from 'firebase/auth';
import { DepotAppState } from '../types/depot';
import { hashPasswordPbkdf2, verifyPasswordPbkdf2 } from './passwordHasher';

const SECURITY_CONFIG_KEY = 'rangpur_cyber_security_cfg_v1';
const LOCKOUT_STATE_KEY = 'rangpur_cyber_lockout_v1';
const AUDIT_LOG_KEY = 'rangpur_cyber_audit_log_v1';
const MAX_AUDIT_ENTRIES = 100;

export interface CyberSecurityConfig {
  bruteForceProtectionEnabled: boolean;
  maxFailedAttempts: number;
  lockoutMinutes: number;
  autoLockMinutes: number;
  strongPasswordPolicyEnabled: boolean;
  privacyBlurEnabled: boolean;
  auditLogEnabled: boolean;
  twoFactorEnabled: boolean;
  totpSecretBase32: string;
  recoveryCodeHashes: string[];
  updatedAtMs: number;
}

export const DEFAULT_CYBER_SECURITY_CONFIG: CyberSecurityConfig = {
  bruteForceProtectionEnabled: true,
  maxFailedAttempts: 5,
  lockoutMinutes: 15,
  autoLockMinutes: 30,
  strongPasswordPolicyEnabled: true,
  privacyBlurEnabled: false,
  auditLogEnabled: true,
  twoFactorEnabled: false,
  totpSecretBase32: '',
  recoveryCodeHashes: [],
  updatedAtMs: 0,
};

export interface LoginLockoutState {
  failedAttempts: number;
  lockedUntilMs: number;
  lastFailedAtMs: number;
  totalLockouts: number;
}

export type SecurityAuditEventType =
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'LOGIN_LOCKOUT'
  | 'LOCKOUT_CLEARED'
  | 'TWO_FACTOR_ENABLED'
  | 'TWO_FACTOR_DISABLED'
  | 'TWO_FACTOR_FAILED'
  | 'RECOVERY_CODE_USED'
  | 'PASSWORD_CHANGED'
  | 'SESSION_AUTO_LOCKED'
  | 'SESSION_LOGOUT'
  | 'BACKUP_EXPORTED'
  | 'BACKUP_IMPORTED'
  | 'SETTINGS_CHANGED'
  | 'SECURITY_ALERT';

export type SecurityAuditSeverity = 'info' | 'warning' | 'critical';

export interface SecurityAuditEntry {
  id: string;
  timestampMs: number;
  type: SecurityAuditEventType;
  severity: SecurityAuditSeverity;
  detail: string;
  prevHash: string;
  entryHash: string;
}

export interface PasswordStrengthResult {
  score: number;
  label: 'Weak' | 'Fair' | 'Strong' | 'Very Strong';
  checks: {
    minLength: boolean;
    hasUpper: boolean;
    hasLower: boolean;
    hasNumber: boolean;
    hasSymbol: boolean;
    notCommon: boolean;
  };
}

export interface SecurityScoreItem {
  id: string;
  label: string;
  passed: boolean;
  points: number;
  hint: string;
}

export interface SecurityScoreResult {
  score: number;
  grade: 'A+' | 'A' | 'B' | 'C' | 'D';
  label: string;
  items: SecurityScoreItem[];
}

export function loadCyberSecurityConfig(): CyberSecurityConfig {
  try {
    const raw = localStorage.getItem(SECURITY_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_CYBER_SECURITY_CONFIG };
    const parsed = JSON.parse(raw) as Partial<CyberSecurityConfig>;
    return {
      bruteForceProtectionEnabled:
        typeof parsed.bruteForceProtectionEnabled === 'boolean'
          ? parsed.bruteForceProtectionEnabled
          : DEFAULT_CYBER_SECURITY_CONFIG.bruteForceProtectionEnabled,
      maxFailedAttempts: [3, 5, 8].includes(Number(parsed.maxFailedAttempts))
        ? Number(parsed.maxFailedAttempts)
        : DEFAULT_CYBER_SECURITY_CONFIG.maxFailedAttempts,
      lockoutMinutes: [5, 15, 30, 60].includes(Number(parsed.lockoutMinutes))
        ? Number(parsed.lockoutMinutes)
        : DEFAULT_CYBER_SECURITY_CONFIG.lockoutMinutes,
      autoLockMinutes: [0, 10, 15, 30, 60, 120].includes(Number(parsed.autoLockMinutes))
        ? Number(parsed.autoLockMinutes)
        : DEFAULT_CYBER_SECURITY_CONFIG.autoLockMinutes,
      strongPasswordPolicyEnabled:
        typeof parsed.strongPasswordPolicyEnabled === 'boolean'
          ? parsed.strongPasswordPolicyEnabled
          : DEFAULT_CYBER_SECURITY_CONFIG.strongPasswordPolicyEnabled,
      privacyBlurEnabled:
        typeof parsed.privacyBlurEnabled === 'boolean'
          ? parsed.privacyBlurEnabled
          : DEFAULT_CYBER_SECURITY_CONFIG.privacyBlurEnabled,
      auditLogEnabled:
        typeof parsed.auditLogEnabled === 'boolean'
          ? parsed.auditLogEnabled
          : DEFAULT_CYBER_SECURITY_CONFIG.auditLogEnabled,
      twoFactorEnabled: Boolean(parsed.twoFactorEnabled && parsed.totpSecretBase32),
      totpSecretBase32:
        typeof parsed.totpSecretBase32 === 'string'
          ? parsed.totpSecretBase32.replace(/[^A-Z2-7]/gi, '').toUpperCase()
          : '',
      recoveryCodeHashes: Array.isArray(parsed.recoveryCodeHashes)
        ? parsed.recoveryCodeHashes.filter((h): h is string => typeof h === 'string' && h.length > 0)
        : [],
      updatedAtMs: Number(parsed.updatedAtMs) || 0,
    };
  } catch {
    return { ...DEFAULT_CYBER_SECURITY_CONFIG };
  }
}

export function saveCyberSecurityConfig(cfg: CyberSecurityConfig): void {
  try {
    localStorage.setItem(
      SECURITY_CONFIG_KEY,
      JSON.stringify({ ...cfg, updatedAtMs: Date.now() })
    );
  } catch {
    // Ignore storage quota errors
  }
}

// ---------- Password Strength Evaluator ----------

const COMMON_WEAK_PASSWORDS = new Set([
  'rangpur',
  'admin',
  'admin123',
  'password',
  'password123',
  '1234',
  '12345',
  '123456',
  '12345678',
  'qwerty',
  'albion',
  'depot123',
  'letmein',
]);

export function evaluatePasswordStrength(rawPassword: string): PasswordStrengthResult {
  const pwd = String(rawPassword || '');
  const lower = pwd.trim().toLowerCase();
  const checks = {
    minLength: pwd.length >= 10,
    hasUpper: /[A-Z]/.test(pwd),
    hasLower: /[a-z]/.test(pwd),
    hasNumber: /[0-9]/.test(pwd),
    hasSymbol: /[^A-Za-z0-9\s]/.test(pwd),
    notCommon: pwd.length > 0 && !COMMON_WEAK_PASSWORDS.has(lower),
  };

  let score = 0;
  if (pwd.length >= 8) score += 15;
  if (checks.minLength) score += 15;
  if (pwd.length >= 14) score += 10;
  if (checks.hasUpper) score += 15;
  if (checks.hasLower) score += 10;
  if (checks.hasNumber) score += 15;
  if (checks.hasSymbol) score += 20;
  if (!checks.notCommon) score = Math.min(score, 15);
  score = Math.max(0, Math.min(100, score));

  const label: PasswordStrengthResult['label'] =
    score >= 85 ? 'Very Strong' : score >= 65 ? 'Strong' : score >= 40 ? 'Fair' : 'Weak';

  return { score, label, checks };
}

export function validateStrongPasswordPolicy(rawPassword: string): string | null {
  const pwd = String(rawPassword || '');
  if (pwd.length < 8) {
    return 'Strong Password Policy: password must be at least 8 characters long.';
  }
  const result = evaluatePasswordStrength(pwd);
  if (!result.checks.notCommon) {
    return 'Strong Password Policy: please do not use a common or default password like "rangpur".';
  }
  if (!result.checks.hasUpper && !result.checks.hasLower) {
    return 'Strong Password Policy: include letters in your password.';
  }
  if (!result.checks.hasNumber) {
    return 'Strong Password Policy: include at least one number (0-9).';
  }
  if (!result.checks.hasSymbol && pwd.length < 12) {
    return 'Strong Password Policy: include a symbol (e.g. @, #, $, !) or use 12+ characters.';
  }
  return null;
}

// ---------- Brute-Force Login Lockout ----------

export function getLoginLockoutState(): LoginLockoutState & {
  isLocked: boolean;
  remainingMs: number;
} {
  try {
    const raw = localStorage.getItem(LOCKOUT_STATE_KEY);
    if (!raw) {
      return {
        failedAttempts: 0,
        lockedUntilMs: 0,
        lastFailedAtMs: 0,
        totalLockouts: 0,
        isLocked: false,
        remainingMs: 0,
      };
    }
    const parsed = JSON.parse(raw) as Partial<LoginLockoutState>;
    const lockedUntilMs = Number(parsed.lockedUntilMs) || 0;
    const now = Date.now();
    const remainingMs = Math.max(0, lockedUntilMs - now);
    return {
      failedAttempts: Math.max(0, Number(parsed.failedAttempts) || 0),
      lockedUntilMs,
      lastFailedAtMs: Number(parsed.lastFailedAtMs) || 0,
      totalLockouts: Math.max(0, Number(parsed.totalLockouts) || 0),
      isLocked: remainingMs > 0,
      remainingMs,
    };
  } catch {
    return {
      failedAttempts: 0,
      lockedUntilMs: 0,
      lastFailedAtMs: 0,
      totalLockouts: 0,
      isLocked: false,
      remainingMs: 0,
    };
  }
}

function saveLockoutState(state: LoginLockoutState): void {
  try {
    localStorage.setItem(LOCKOUT_STATE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearLoginLockout(logEvent = true): void {
  saveLockoutState({
    failedAttempts: 0,
    lockedUntilMs: 0,
    lastFailedAtMs: 0,
    totalLockouts: 0,
  });
  if (logEvent) {
    void appendSecurityAuditLog('LOCKOUT_CLEARED', 'info', 'Login lockout cleared by admin.');
  }
}

export function recordLoginFailure(
  cfg: CyberSecurityConfig,
  attemptedId: string,
  reason = 'Invalid credentials'
): LoginLockoutState & { isLocked: boolean; remainingMs: number; justLocked: boolean } {
  const safeId = String(attemptedId || '').trim().slice(0, 40) || '(blank)';
  const current = getLoginLockoutState();
  const nextAttempts = current.failedAttempts + 1;
  let lockedUntilMs = current.lockedUntilMs;
  let totalLockouts = current.totalLockouts;
  let justLocked = false;

  if (cfg.bruteForceProtectionEnabled && nextAttempts >= cfg.maxFailedAttempts) {
    // Progressive multiplier on repeat lockouts (up to 4x)
    const multiplier = Math.min(4, Math.pow(2, Math.min(2, totalLockouts)));
    const lockDurationMs = cfg.lockoutMinutes * 60_000 * multiplier;
    lockedUntilMs = Date.now() + lockDurationMs;
    totalLockouts += 1;
    justLocked = true;
    void appendSecurityAuditLog(
      'LOGIN_LOCKOUT',
      'critical',
      `Login locked for ${Math.round(lockDurationMs / 60_000)}m after ${nextAttempts} failed attempts (ID: ${safeId}).`
    );
  } else {
    void appendSecurityAuditLog(
      'LOGIN_FAILED',
      'warning',
      `Failed sign-in #${nextAttempts} (ID: ${safeId}) — ${reason}.`
    );
  }

  const nextState: LoginLockoutState = {
    failedAttempts: nextAttempts,
    lockedUntilMs,
    lastFailedAtMs: Date.now(),
    totalLockouts,
  };
  saveLockoutState(nextState);
  const remainingMs = Math.max(0, lockedUntilMs - Date.now());
  return {
    ...nextState,
    isLocked: remainingMs > 0,
    remainingMs,
    justLocked,
  };
}

export function recordLoginSuccess(loginId: string, role: 'admin' | 'member'): void {
  const safeId = String(loginId || '').trim().slice(0, 40) || role;
  saveLockoutState({
    failedAttempts: 0,
    lockedUntilMs: 0,
    lastFailedAtMs: 0,
    totalLockouts: 0,
  });
  void appendSecurityAuditLog(
    'LOGIN_SUCCESS',
    'info',
    `${role === 'admin' ? 'Admin' : 'Member'} signed in successfully (ID: ${safeId}).`
  );
}

// ---------- Pure-JS SHA-1 & HMAC-SHA1 + WebCrypto SHA-256 ----------

function rotl(x: number, n: number): number {
  return (x << n) | (x >>> (32 - n));
}

function sha1Bytes(message: Uint8Array): Uint8Array {
  const ml = message.length;
  const bitLen = ml * 8;
  const paddedLen = Math.ceil((ml + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(message);
  padded[ml] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = dv.getUint32(offset + i * 4, false);
    for (let i = 16; i < 80; i += 1) {
      w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;

    for (let i = 0; i < 80; i += 1) {
      let f = 0;
      let k = 0;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = (rotl(a, 5) + f + e + k + w[i]) >>> 0;
      e = d;
      d = c;
      c = rotl(b, 30) >>> 0;
      b = a;
      a = temp;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }

  const out = new Uint8Array(20);
  const outDv = new DataView(out.buffer);
  outDv.setUint32(0, h0, false);
  outDv.setUint32(4, h1, false);
  outDv.setUint32(8, h2, false);
  outDv.setUint32(12, h3, false);
  outDv.setUint32(16, h4, false);
  return out;
}

function hmacSha1Bytes(key: Uint8Array, msg: Uint8Array): Uint8Array {
  const blockSize = 64;
  const normKey = new Uint8Array(blockSize);
  normKey.set(key.length > blockSize ? sha1Bytes(key) : key);
  const iPad = new Uint8Array(blockSize + msg.length);
  const oPad = new Uint8Array(blockSize + 20);
  for (let i = 0; i < blockSize; i += 1) {
    iPad[i] = normKey[i] ^ 0x36;
    oPad[i] = normKey[i] ^ 0x5c;
  }
  iPad.set(msg, blockSize);
  oPad.set(sha1Bytes(iPad), blockSize);
  return sha1Bytes(oPad);
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateTotpSecretBase32(byteLength = 20): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    throw new Error('Secure random generator is unavailable in this browser.');
  }
  let bits = 0;
  let value = 0;
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

function base32ToBytes(input: string): Uint8Array {
  const cleaned = String(input || '')
    .toUpperCase()
    .replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < cleaned.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export function buildOtpAuthUri(
  accountName: string,
  secretBase32: string,
  issuer = 'RANGPUR DEPOT'
): string {
  const safeIssuer = encodeURIComponent(issuer);
  const safeAccount = encodeURIComponent(accountName || 'Admin');
  const safeSecret = secretBase32.replace(/[^A-Z2-7]/gi, '').toUpperCase();
  return `otpauth://totp/${safeIssuer}:${safeAccount}?secret=${safeSecret}&issuer=${safeIssuer}&algorithm=SHA1&digits=6&period=30`;
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function generateTotpCode(secretBase32: string, timestampMs = Date.now()): string {
  const key = base32ToBytes(secretBase32);
  if (key.length === 0) return '';
  const counter = Math.floor(timestampMs / 30_000);
  const counterBytes = new Uint8Array(8);
  const dv = new DataView(counterBytes.buffer);
  dv.setUint32(0, Math.floor(counter / 0x100000000), false);
  dv.setUint32(4, counter >>> 0, false);

  const digest = hmacSha1Bytes(key, counterBytes);
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(
  secretBase32: string,
  userCode: string,
  windowSteps = 1
): boolean {
  const cleanCode = String(userCode || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode) || !secretBase32) return false;
  const now = Date.now();
  for (let step = -windowSteps; step <= windowSteps; step += 1) {
    const candidate = generateTotpCode(secretBase32, now + step * 30_000);
    if (candidate && constantTimeEquals(candidate, cleanCode)) {
      return true;
    }
  }
  return false;
}

export function generateRecoveryCodes(count = 8): string[] {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const codes: string[] = [];
  const buf = new Uint8Array(8);
  for (let i = 0; i < count; i += 1) {
    globalThis.crypto.getRandomValues(buf);
    const chars = Array.from(buf, (b) => alphabet[b % alphabet.length]);
    codes.push(`${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}`);
  }
  return codes;
}

export async function hashRecoveryCodes(codes: string[]): Promise<string[]> {
  const hashes: string[] = [];
  for (const c of codes) {
    const normalized = c.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (normalized.length >= 6) {
      hashes.push(await hashPasswordPbkdf2(normalized, 6));
    }
  }
  return hashes;
}

export async function verifyAndConsumeRecoveryCode(
  rawCode: string,
  storedHashes: string[]
): Promise<{ matched: boolean; remainingHashes: string[] }> {
  const normalized = String(rawCode || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (normalized.length < 6 || storedHashes.length === 0) {
    return { matched: false, remainingHashes: storedHashes };
  }
  for (let i = 0; i < storedHashes.length; i += 1) {
    const ok = await verifyPasswordPbkdf2(normalized, storedHashes[i]);
    if (ok) {
      const remainingHashes = storedHashes.filter((_, idx) => idx !== i);
      return { matched: true, remainingHashes };
    }
  }
  return { matched: false, remainingHashes: storedHashes };
}

// ---------- Tamper-Evident Hash-Chained Audit Log ----------

async function computeSha256Hex(text: string): Promise<string> {
  const enc = new TextEncoder().encode(text);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', enc);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic lightweight fallback digest for non-subtle contexts
  let h1 = 0xdeadbeef ^ enc.length;
  let h2 = 0x41c6ce57 ^ enc.length;
  for (let i = 0; i < enc.length; i += 1) {
    const ch = enc[i];
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  return (
    ((h1 >>> 0).toString(16).padStart(8, '0')) +
    ((h2 >>> 0).toString(16).padStart(8, '0'))
  );
}

export function loadSecurityAuditLog(): SecurityAuditEntry[] {
  try {
    const raw = localStorage.getItem(AUDIT_LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is SecurityAuditEntry =>
        Boolean(e) &&
        typeof e.id === 'string' &&
        typeof e.timestampMs === 'number' &&
        typeof e.type === 'string' &&
        typeof e.detail === 'string' &&
        typeof e.prevHash === 'string' &&
        typeof e.entryHash === 'string'
    );
  } catch {
    return [];
  }
}

function saveSecurityAuditLog(entries: SecurityAuditEntry[]): void {
  try {
    localStorage.setItem(AUDIT_LOG_KEY, JSON.stringify(entries.slice(-MAX_AUDIT_ENTRIES)));
  } catch {
    // Ignore storage quota errors
  }
}

export async function appendSecurityAuditLog(
  type: SecurityAuditEventType,
  severity: SecurityAuditSeverity,
  detail: string
): Promise<void> {
  const cfg = loadCyberSecurityConfig();
  if (!cfg.auditLogEnabled) return;

  const existing = loadSecurityAuditLog();
  const prevHash = existing.length > 0 ? existing[existing.length - 1].entryHash : 'GENESIS';
  const timestampMs = Date.now();
  const safeDetail = String(detail || '').trim().slice(0, 220);
  const randBytes = new Uint8Array(4);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(randBytes);
  }
  const suffix = Array.from(randBytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const id = `sec_${timestampMs}_${suffix}`;
  const entryHash = await computeSha256Hex(
    `${prevHash}|${id}|${timestampMs}|${type}|${severity}|${safeDetail}`
  );
  const next: SecurityAuditEntry[] = [
    ...existing,
    { id, timestampMs, type, severity, detail: safeDetail, prevHash, entryHash },
  ];
  saveSecurityAuditLog(next);
}

export async function verifyAuditLogIntegrity(
  entries: SecurityAuditEntry[]
): Promise<{ valid: boolean; brokenIndex: number }> {
  if (entries.length === 0) return { valid: true, brokenIndex: -1 };
  for (let i = 0; i < entries.length; i += 1) {
    const e = entries[i];
    if (i > 0 && e.prevHash !== entries[i - 1].entryHash) {
      return { valid: false, brokenIndex: i };
    }
    const recomputed = await computeSha256Hex(
      `${e.prevHash}|${e.id}|${e.timestampMs}|${e.type}|${e.severity}|${e.detail}`
    );
    if (!constantTimeEquals(recomputed, e.entryHash)) {
      return { valid: false, brokenIndex: i };
    }
  }
  return { valid: true, brokenIndex: -1 };
}

export function clearSecurityAuditLog(): void {
  saveSecurityAuditLog([]);
}

// ---------- Overall Security Score ----------

export function computeSecurityScore(
  appState: DepotAppState,
  cfg: CyberSecurityConfig,
  cloudUser: User | null
): SecurityScoreResult {
  const hasCustomPassword =
    Boolean(appState.adminAuth.passwordHash) && appState.adminAuth.defaultPassword === false;
  const items: SecurityScoreItem[] = [
    {
      id: 'custom_password',
      label: 'Custom Admin Password (Non-Default)',
      passed: hasCustomPassword,
      points: 25,
      hint: 'Change default "rangpur" password to a unique strong password.',
    },
    {
      id: 'two_factor',
      label: 'Authenticator 2FA (TOTP)',
      passed: Boolean(cfg.twoFactorEnabled && cfg.totpSecretBase32),
      points: 25,
      hint: 'Enable 6-digit Authenticator App verification (Google Authenticator / Authy).',
    },
    {
      id: 'brute_force',
      label: 'Brute-Force Login Lockout',
      passed: cfg.bruteForceProtectionEnabled,
      points: 20,
      hint: 'Keep automatic lockout ON to block repeated password guessing.',
    },
    {
      id: 'auto_lock',
      label: 'Auto-Lock on Inactivity',
      passed: cfg.autoLockMinutes > 0,
      points: 10,
      hint: 'Set auto-lock (e.g. 15–30 minutes) so idle tabs lock automatically.',
    },
    {
      id: 'strong_policy',
      label: 'Strong Password Policy',
      passed: cfg.strongPasswordPolicyEnabled,
      points: 10,
      hint: 'Keep policy ON to prevent weak passwords.',
    },
    {
      id: 'cloud_auth',
      label: 'Encrypted Cloud Account Sync',
      passed: Boolean(cloudUser),
      points: 10,
      hint: 'Sign in with Google for Firebase-authenticated cloud storage & backup.',
    },
  ];

  const score = items.reduce((acc, item) => acc + (item.passed ? item.points : 0), 0);
  const grade: SecurityScoreResult['grade'] =
    score >= 95 ? 'A+' : score >= 80 ? 'A' : score >= 65 ? 'B' : score >= 45 ? 'C' : 'D';
  const label =
    score >= 95
      ? 'Maximum Defense'
      : score >= 80
        ? 'High Security'
        : score >= 65
          ? 'Good Protection'
          : score >= 45
            ? 'Moderate — Strengthen Soon'
            : 'Needs Immediate Protection';

  return { score, grade, label, items };
}

export function isSafeHttpOrRelativeUrl(rawUrl: string | undefined | null): boolean {
  const clean = String(rawUrl || '').trim();
  if (!clean) return false;
  if (clean.startsWith('/') || clean.startsWith('./') || clean.startsWith('../')) return true;
  try {
    const parsed = new URL(clean);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function formatRemainingLockout(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

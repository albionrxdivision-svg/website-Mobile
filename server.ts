import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function getGeminiApiKey(): string {
  return (process.env.GEMINI_API_KEY || process.env.API_KEY || '').trim();
}

function createGeminiClient(apiKey: string, apiVersion?: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isTransientDemandError(err: unknown): boolean {
  const errStatus =
    typeof err === 'object' && err && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : NaN;
  const rawMessage = err instanceof Error ? err.message : String(err || '');
  return (
    errStatus === 503 ||
    errStatus === 429 ||
    /UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|try again later|503|429/i.test(
      rawMessage
    )
  );
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractGeminiError(err: unknown, fallback: string): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : String(err || '');
  let cleanMessage = rawMessage.trim() || fallback;

  if (cleanMessage.startsWith('{')) {
    try {
      const parsed = JSON.parse(cleanMessage) as { error?: { message?: string; code?: number; status?: string } };
      if (parsed?.error?.message) {
        cleanMessage = parsed.error.message;
      }
    } catch {
      // Keep original string
    }
  }

  const errStatus =
    typeof err === 'object' && err && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : NaN;

  if (errStatus === 403 || /PERMISSION_DENIED|API_KEY_INVALID|403/i.test(cleanMessage)) {
    return {
      status: 403,
      message: `${cleanMessage} — Please check your GEMINI_API_KEY in AI Studio Settings > Secrets.`,
    };
  }
  if (errStatus === 503 || /UNAVAILABLE|high demand|overloaded|503/i.test(cleanMessage)) {
    return {
      status: 503,
      message:
        'AI slip scanner is temporarily experiencing high demand. Please try uploading the photo again in a few seconds.',
    };
  }
  if (errStatus === 429 || /RESOURCE_EXHAUSTED|429/i.test(cleanMessage)) {
    return { status: 429, message: cleanMessage };
  }
  if (errStatus === 400 || /INVALID_ARGUMENT|400/i.test(cleanMessage)) {
    return { status: 400, message: cleanMessage };
  }
  return { status: 500, message: cleanMessage };
}

const FEMALE_VOICE_CONFIG: Record<
  string,
  { voiceName: 'Kore' | 'Zephyr'; style: string }
> = {
  nadia: {
    voiceName: 'Kore',
    style:
      'Natural, clear, polite young Bangladeshi female voice speaking fluent Dhaka/Rangpur Bengali.',
  },
  farhana: {
    voiceName: 'Zephyr',
    style:
      'Soft, calm, formal Bangladeshi female voice speaking polite Bengali gently.',
  },
  sumaiya: {
    voiceName: 'Kore',
    style:
      'Crisp, confident, bright Bangladeshi female coordinator voice speaking clear Bengali.',
  },
  nusrat: {
    voiceName: 'Zephyr',
    style:
      'Warm, friendly, caring Bangladeshi female voice speaking natural conversational Bengali.',
  },
};

type AllowedChannel = 'Cash' | 'Nagad' | 'Bkash' | 'IBBL' | 'Transfer';

function normalizeDetectedChannel(rawChannel: string, rawLabel: string): AllowedChannel {
  const combined = `${rawChannel} ${rawLabel}`.toLowerCase();
  if (combined.includes('nagad') || combined.includes('নগদ')) return 'Nagad';
  if (combined.includes('bkash') || combined.includes('bikash') || combined.includes('বিকাশ')) {
    return 'Bkash';
  }
  if (
    combined.includes('cellfin') ||
    combined.includes('bank a/c to bank a/c') ||
    combined.includes('fund transfer') ||
    combined.includes('online transfer') ||
    combined.includes('npsb') ||
    combined.includes('beftn') ||
    combined.includes('rtgs') ||
    rawChannel.trim().toLowerCase() === 'transfer'
  ) {
    return 'Transfer';
  }
  if (
    combined.includes('ibbl') ||
    combined.includes('islami bank') ||
    combined.includes('ইসলামী ব্যাংক') ||
    combined.includes('agent banking') ||
    combined.includes('cash deposit to cbs')
  ) {
    return 'IBBL';
  }
  if (combined.includes('cash') && !combined.includes('cash deposit to cbs')) {
    return 'Cash';
  }
  if (rawChannel === 'IBBL' || rawChannel === 'Transfer' || rawChannel === 'Nagad' || rawChannel === 'Bkash' || rawChannel === 'Cash') {
    return rawChannel;
  }
  return 'Transfer';
}

async function generateGeminiJsonWithFallback(
  ai: GoogleGenAI,
  mimeType: string,
  base64Data: string,
  prompt: string,
  responseSchema: Record<string, unknown>,
  fallbackError: string
): Promise<Record<string, unknown>> {
  const attemptConfigs: Array<{ model: string; thinkingLevel: ThinkingLevel; delayMs: number }> = [
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.MEDIUM, delayMs: 0 },
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, delayMs: 700 },
    { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.LOW, delayMs: 400 },
    { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL, delayMs: 1000 },
  ];

  let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
  let lastErr: unknown = null;

  for (const attempt of attemptConfigs) {
    if (attempt.delayMs > 0) {
      await sleepMs(attempt.delayMs);
    }
    try {
      response = await ai.models.generateContent({
        model: attempt.model,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: base64Data,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: attempt.thinkingLevel },
          responseMimeType: 'application/json',
          responseSchema,
        },
      });
      break;
    } catch (err) {
      lastErr = err;
      if (!isTransientDemandError(err)) {
        throw err;
      }
    }
  }

  if (!response) {
    throw lastErr ?? new Error(fallbackError);
  }

  const rawJson = (response.text ?? '{}').trim();
  return JSON.parse(rawJson) as Record<string, unknown>;
}

const DANGEROUS_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function stripDangerousKeys(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripDangerousKeys(item, depth + 1));
  }
  const clean: Record<string, unknown> = Object.create(null);
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (DANGEROUS_OBJECT_KEYS.has(k)) continue;
    clean[k] = stripDangerousKeys(v, depth + 1);
  }
  return clean;
}

const rateBuckets = new Map<string, number[]>();
let lastRateCleanupMs = Date.now();

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  return (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

function createRateLimiter(bucketName: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    if (now - lastRateCleanupMs > 120_000) {
      lastRateCleanupMs = now;
      for (const [key, timestamps] of rateBuckets.entries()) {
        const fresh = timestamps.filter((t) => now - t < 120_000);
        if (fresh.length === 0) rateBuckets.delete(key);
        else rateBuckets.set(key, fresh);
      }
    }

    const key = `${bucketName}:${getClientIp(req)}`;
    const timestamps = (rateBuckets.get(key) || []).filter((t) => now - t < windowMs);
    if (timestamps.length >= maxRequests) {
      const oldest = timestamps[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `Too many requests. Please wait ${retryAfterSec} seconds and try again.`,
      });
      return;
    }
    timestamps.push(now);
    rateBuckets.set(key, timestamps);
    next();
  };
}

function isAllowedApiOrigin(req: Request): boolean {
  const originHeader = req.headers.origin;
  if (!originHeader || typeof originHeader !== 'string') return true;
  let parsed: URL;
  try {
    parsed = new URL(originHeader);
  } catch {
    return false;
  }
  if (parsed.protocol === 'capacitor:') return true;
  const originHost = parsed.hostname.toLowerCase();
  if (
    originHost === 'localhost' ||
    originHost === '127.0.0.1' ||
    originHost === 'appassets.local'
  ) {
    return true;
  }
  const forwardedHost = String(req.headers['x-forwarded-host'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase()
    .split(':')[0];
  const hostHeader = String(req.headers.host || '')
    .trim()
    .toLowerCase()
    .split(':')[0];
  if (forwardedHost && originHost === forwardedHost) return true;
  if (hostHeader && originHost === hostHeader) return true;
  return false;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(self), microphone=(self), geolocation=(self), payment=(), usb=()'
    );
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    if (
      req.secure ||
      req.headers['x-forwarded-proto'] === 'https' ||
      process.env.NODE_ENV === 'production'
    ) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'POST' && !isAllowedApiOrigin(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked by security policy.' });
      return;
    }
    next();
  });

  app.use(express.json({ limit: '15mb' }));

  app.use('/api', (req: Request, _res: Response, next: NextFunction) => {
    if (req.body && typeof req.body === 'object') {
      req.body = stripDangerousKeys(req.body);
    }
    next();
  });

  app.use('/api', createRateLimiter('api_general', 120, 60_000));
  const aiScanLimiter = createRateLimiter('ai_scan', 20, 60_000);
  const ttsLimiter = createRateLimiter('ai_tts', 30, 60_000);
  app.use(['/api/scan-slip', '/api/scan-sales-sheet', '/api/scan-member-sheet', '/api/scan-salary-sheet', '/api/scan-tada-sheet', '/api/scan-incentive-sheet'], aiScanLimiter);
  app.use('/api/tts', ttsLimiter);

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(getGeminiApiKey()),
    });
  });

  app.post('/api/scan-slip', async (req: Request, res: Response) => {
    try {
      const apiKey = getGeminiApiKey();
      if (!apiKey) {
        res.status(403).json({
          error:
            'GEMINI_API_KEY is not configured. Please add your key in AI Studio Settings > Secrets.',
        });
        return;
      }

      const imageDataUrl =
        typeof req.body?.imageDataUrl === 'string' ? req.body.imageDataUrl.trim() : '';
      const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(
        imageDataUrl
      );
      if (!match) {
        res.status(400).json({
          error: 'Invalid image payload. Please upload a JPEG, PNG, or WebP slip photo.',
        });
        return;
      }

      const rawMime = match[1].toLowerCase();
      const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      const base64Data = match[2].replace(/\s+/g, '');

      // Enforce max ~3MB decoded binary size
      if (base64Data.length > 4_200_000) {
        res.status(400).json({
          error: 'Image file is too large. Please upload a smaller deposit slip photo.',
        });
        return;
      }

      const prompt = [
        'You are a strict financial deposit slip scanner and image-authenticity inspector for a Bangladeshi pharmaceutical distribution depot (Albion Laboratories Limited / Rangpur Depot).',
        'Analyze the uploaded image carefully and return JSON matching the schema.',
        '',
        '1. AUTHENTICITY & AI-GENERATED IMAGE CHECK (isAiGeneratedOrTampered, isValidDepositSlip):',
        '- Genuine inputs include: official banking/MFS mobile app screenshots (CellFin, IBBL iBanking, bKash, Nagad), real camera photos of smartphone screens showing a receipt (screen glare/moiré is normal), and real camera photos of physical paper deposit slips / agent banking thermal receipts (handwritten notes/signatures on paper are normal).',
        '- Set isAiGeneratedOrTampered = true if the image shows signs of AI generation (Midjourney/DALL-E/Gemini/Diffusion artifacts, garbled/melted Bengali or English letters, distorted bank logos or icons, synthetic plastic paper/lighting, nonsensical UI layout, fake QR codes) OR obvious digital splicing/photoshop editing over the amount, date, or transaction ID.',
        '- Set isValidDepositSlip = false if the photo is NOT a bank deposit slip, bank transfer receipt, or mobile banking payment receipt (e.g., selfie, random photo, meme, blank page).',
        '',
        '2. BANK / PAYMENT CHANNEL DETECTION (detectedChannel):',
        'Must be EXACTLY one of: "Cash", "Nagad", "Bkash", "IBBL", "Transfer".',
        '- "Nagad": Nagad / নগদ receipts, Nagad Bill Payment Receipt, Nagad Send Money / Payment.',
        '- "Bkash": bKash / বিকাশ receipts or screenshots.',
        '- "Transfer": Digital/app Bank A/C to Bank A/C transfer screenshots (e.g. CellFin "Bank A/C to Bank A/C", NPSB, BEFTN, EFT, RTGS, online bank-to-bank fund transfer).',
        '- "IBBL": Islami Bank Bangladesh PLC (ইসলামী ব্যাংক) physical branch deposit slip, Islami Bank Agent Banking receipt ("ইসলামী ব্যাংক এজেন্ট ব্যাংকিং", "নগদ জমার রশিদ", "Cash Deposit to CBS Account"), or other physical bank deposit slips.',
        '- "Cash": Hand-cash receipt or cash voucher with no bank or MFS channel.',
        '',
        '3. AMOUNT EXTRACTION (amount):',
        '- Extract the principal deposit/transfer amount in BDT as a plain number (no commas, no currency symbol).',
        '- IMPORTANT: If both a principal amount AND fees/charges/VAT/total are shown, ALWAYS extract the principal deposit amount (labeled "Amount" or "টাকার পরিমাণ" or "Payment Received"), NOT the fee-inclusive "Total" / "মোট টাকার পরিমাণ".',
        '  * Example: Amount 71,580.00, Fee 17.90, Vat 2.68, Total 71,600.58 -> amount = 71580.',
        '  * Example: টাকার পরিমাণ 42,960.00, চার্জ 40.00, মোট টাকার পরিমাণ 43,000.00 -> amount = 42960.',
        '  * Example: Amount 6,500 Tk. -> amount = 6500.',
        '- If no valid deposit amount can be read, return 0.',
        '',
        '4. TRANSACTION ID, DATE & REFERENCE:',
        '- transactionId: Extract Tr Id / Transaction ID / লেনদেনের আইডি exactly as printed (empty string if none).',
        '- depositDate: Convert the receipt date to YYYY-MM-DD. Note: Bangladeshi slips use DD/MM/YYYY (e.g. "05/12/2026" is 2026-12-05, "07/12/2026" is 2026-12-07). Return empty string if unreadable.',
        '- memberCodeOrName: Extract depositor/reference code or name if visible (e.g. Reference code, handwritten ID, User ID, or sender/note name).',
      ].join('\n');

      const ai = createGeminiClient(apiKey);
      const scanSchema = {
        type: Type.OBJECT,
        properties: {
          isValidDepositSlip: {
            type: Type.BOOLEAN,
            description: 'True if the image is a real bank or mobile banking deposit receipt/slip.',
          },
          isAiGeneratedOrTampered: {
            type: Type.BOOLEAN,
            description: 'True if the image appears AI-generated, synthetic, or digitally forged/tampered.',
          },
          aiDetectionReason: {
            type: Type.STRING,
            description: 'Brief explanation if rejected as AI-generated, tampered, or invalid slip; empty string otherwise.',
          },
          detectedChannel: {
            type: Type.STRING,
            description: 'One of: Cash, Nagad, Bkash, IBBL, Transfer.',
          },
          rawBankLabel: {
            type: Type.STRING,
            description: 'Human-readable bank or MFS label detected on the slip (e.g. Nagad, CellFin Transfer, Islami Bank Agent Banking).',
          },
          amount: {
            type: Type.NUMBER,
            description: 'Principal deposited amount in BDT excluding fees/charges/VAT.',
          },
          transactionId: {
            type: Type.STRING,
            description: 'Transaction ID / Tr Id / লেনদেনের আইডি if present.',
          },
          depositDate: {
            type: Type.STRING,
            description: 'Deposit date formatted as YYYY-MM-DD if readable, else empty string.',
          },
          memberCodeOrName: {
            type: Type.STRING,
            description: 'Visible depositor reference code or name if readable.',
          },
        },
        required: [
          'isValidDepositSlip',
          'isAiGeneratedOrTampered',
          'aiDetectionReason',
          'detectedChannel',
          'rawBankLabel',
          'amount',
          'transactionId',
          'depositDate',
          'memberCodeOrName',
        ],
      };

      let parsed: Record<string, unknown>;
      try {
        parsed = await generateGeminiJsonWithFallback(
          ai,
          mimeType,
          base64Data,
          prompt,
          scanSchema,
          'Slip scanner is temporarily unavailable.'
        );
      } catch (err) {
        if (err instanceof SyntaxError) {
          res.status(502).json({
            error: 'Could not read structured slip details from the image. Please try a clearer photo.',
          });
          return;
        }
        throw err;
      }

      const rawChannel = String(parsed.detectedChannel || '').trim();
      const rawBankLabel = String(parsed.rawBankLabel || rawChannel || '').trim().slice(0, 80);
      const detectedChannel = normalizeDetectedChannel(rawChannel, rawBankLabel);
      const numericAmount = Number(parsed.amount);
      const safeAmount =
        Number.isFinite(numericAmount) && numericAmount > 0 && numericAmount <= 1_000_000_000
          ? Math.round(numericAmount * 100) / 100
          : 0;
      const rawDate = String(parsed.depositDate || '').trim();
      const depositDate = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(rawDate) ? rawDate : '';
      const transactionId = String(parsed.transactionId || '')
        .trim()
        .replace(/[^\w\-./]/g, '')
        .slice(0, 80);

      res.json({
        isValidDepositSlip: Boolean(parsed.isValidDepositSlip),
        isAiGeneratedOrTampered: Boolean(parsed.isAiGeneratedOrTampered),
        aiDetectionReason: String(parsed.aiDetectionReason || '').trim().slice(0, 240),
        detectedChannel,
        rawBankLabel,
        amount: safeAmount,
        transactionId,
        depositDate,
        memberCodeOrName: String(parsed.memberCodeOrName || '').trim().slice(0, 100),
      });
    } catch (err: unknown) {
      const { status, message } = extractGeminiError(
        err,
        'Failed to scan deposit slip photo.'
      );
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/scan-sales-sheet', async (req: Request, res: Response) => {
    try {
      const apiKey = getGeminiApiKey();
      if (!apiKey) {
        res.status(403).json({
          error:
            'GEMINI_API_KEY is not configured. Please add your key in AI Studio Settings > Secrets.',
        });
        return;
      }

      const imageDataUrl =
        typeof req.body?.imageDataUrl === 'string' ? req.body.imageDataUrl.trim() : '';
      const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(
        imageDataUrl
      );
      if (!match) {
        res.status(400).json({
          error: 'Invalid image payload. Please upload a PNG, JPEG, or WebP sales sheet photo.',
        });
        return;
      }

      const rawMime = match[1].toLowerCase();
      const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      const base64Data = match[2].replace(/\s+/g, '');

      if (base64Data.length > 5_600_000) {
        res.status(400).json({
          error: 'Image file is too large. Please upload a smaller screenshot or photo.',
        });
        return;
      }

      const prompt = [
        'You are a precision tabular OCR extractor for Bangladeshi pharmaceutical depot monthly sales sheets.',
        'Read EVERY employee/member row from this spreadsheet screenshot or printed sheet photo and output structured JSON.',
        '',
        'Rules:',
        '- Preserve exact columns: SN, Employee Name, Code, Designation, Zone, Area, Sale Value (TP+VAT), Sales TP.',
        '- If multiple names/codes/designations appear in a single row cell (e.g. "Md.Nowshad Ali, Nikhil Chandra Dey" | "743, 721" | "Zonal Manager, Assistant Sales Manager"), keep them together in that row exactly as written.',
        '- Copy all numeric values carefully without commas (e.g. "542077.07" -> 542077.07, "611847" -> 611847).',
        '- Note: "Sale Value" / "TP+VAT" / "Total Value" maps to saleValue. "Sales TP" / "TP Sales" / "TP" maps to salesTp.',
        '- If a table only has one sales amount column, put it in saleValue and set salesTp = saleValue.',
        '- Do NOT include summary "Total" or "Grand Total" rows at the bottom.',
        '- Leave area/zone/designation/code as empty string "" if that cell is blank.',
        '- Set isValidSalesSheet = false only if the image is clearly not a sales table/sheet.',
      ].join('\n');

      const ai = createGeminiClient(apiKey);
      const salesSheetSchema = {
        type: Type.OBJECT,
        properties: {
          isValidSalesSheet: {
            type: Type.BOOLEAN,
            description: 'True if the image contains a sales sheet or employee sales table.',
          },
          rows: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sn: { type: Type.STRING, description: 'Serial number if shown.' },
                employeeName: { type: Type.STRING, description: 'Employee or member name(s).' },
                code: { type: Type.STRING, description: 'Employee code(s).' },
                designation: { type: Type.STRING, description: 'Designation(s).' },
                zone: { type: Type.STRING, description: 'Zone or depot name.' },
                area: { type: Type.STRING, description: 'Area name.' },
                saleValue: { type: Type.NUMBER, description: 'Sale Value (TP+VAT) numeric amount.' },
                salesTp: { type: Type.NUMBER, description: 'Sales TP numeric amount.' },
              },
              required: [
                'sn',
                'employeeName',
                'code',
                'designation',
                'zone',
                'area',
                'saleValue',
                'salesTp',
              ],
            },
          },
        },
        required: ['isValidSalesSheet', 'rows'],
      };

      let parsed: Record<string, unknown>;
      try {
        parsed = await generateGeminiJsonWithFallback(
          ai,
          mimeType,
          base64Data,
          prompt,
          salesSheetSchema,
          'Sales sheet scanner is temporarily unavailable.'
        );
      } catch (err) {
        if (err instanceof SyntaxError) {
          res.status(502).json({
            error: 'Could not read sales rows from the image. Please try a clearer screenshot.',
          });
          return;
        }
        throw err;
      }

      const rawRows = Array.isArray(parsed.rows) ? parsed.rows : [];
      const sanitizedRows = rawRows
        .map((item) => {
          const row = (item || {}) as Record<string, unknown>;
          const employeeName = String(row.employeeName || '').trim().slice(0, 120);
          const code = String(row.code || '').trim().slice(0, 50);
          const designation = String(row.designation || '').trim().slice(0, 100);
          const zone = String(row.zone || '').trim().slice(0, 100);
          const area = String(row.area || '').trim().slice(0, 100);
          const rawSaleVal = Number(row.saleValue);
          const rawSalesTp = Number(row.salesTp);
          const saleValue =
            Number.isFinite(rawSaleVal) && rawSaleVal >= 0 && rawSaleVal <= 1_000_000_000
              ? Math.round(rawSaleVal * 100) / 100
              : 0;
          const salesTp =
            Number.isFinite(rawSalesTp) && rawSalesTp >= 0 && rawSalesTp <= 1_000_000_000
              ? Math.round(rawSalesTp * 100) / 100
              : 0;
          return {
            sn: String(row.sn || '').trim().slice(0, 16),
            employeeName,
            code,
            designation,
            zone,
            area,
            saleValue,
            salesTp,
          };
        })
        .filter((r) => Boolean(r.employeeName || r.code));

      res.json({
        isValidSalesSheet: Boolean(parsed.isValidSalesSheet),
        rows: sanitizedRows,
      });
    } catch (err: unknown) {
      const { status, message } = extractGeminiError(
        err,
        'Failed to scan sales sheet image.'
      );
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/scan-salary-sheet', async (req: Request, res: Response) => {
    try {
      const apiKey = getGeminiApiKey();
      if (!apiKey) {
        res.status(403).json({
          error:
            'GEMINI_API_KEY is not configured. Please add your key in AI Studio Settings > Secrets.',
        });
        return;
      }

      const rawMime =
        typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : '';
      const rawBase64 =
        typeof req.body?.base64Data === 'string'
          ? req.body.base64Data.replace(/\s+/g, '')
          : '';
      const extractedText =
        typeof req.body?.extractedText === 'string' ? req.body.extractedText.trim() : '';
      const fileName =
        typeof req.body?.fileName === 'string' ? req.body.fileName.trim().slice(0, 180) : '';

      type ContentBlock =
        | { type: 'document'; mime_type: string; data: string }
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'text'; text: string };

      const contentBlocks: ContentBlock[] = [];

      if (extractedText) {
        contentBlocks.push({
          type: 'text',
          text: `DOCUMENT CONTENT (${fileName || 'salary-sheet.docx'}):\n\n${extractedText.slice(0, 180_000)}`,
        });
      } else if (rawBase64) {
        if (rawBase64.length > 14_000_000) {
          res.status(400).json({
            error: 'File is too large. Please upload a smaller PDF or image (under ~10 MB).',
          });
          return;
        }
        const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
        if (normalizedMime === 'application/pdf') {
          contentBlocks.push({
            type: 'document',
            mime_type: 'application/pdf',
            data: rawBase64,
          });
        } else if (
          normalizedMime === 'image/png' ||
          normalizedMime === 'image/jpeg' ||
          normalizedMime === 'image/webp'
        ) {
          contentBlocks.push({
            type: 'image',
            mime_type: normalizedMime,
            data: rawBase64,
          });
        } else {
          res.status(400).json({
            error: 'Unsupported file format. Please upload a PDF, PNG/JPG/WebP image, or DOCX file.',
          });
          return;
        }
      } else {
        res.status(400).json({
          error: 'No file content provided. Please upload a PDF, image, or DOCX salary sheet.',
        });
        return;
      }

      const prompt = [
        'Extract EVERY employee salary row from this Bangladeshi pharmaceutical depot / company monthly salary sheet (including Albion Rx Brand Division ASM-AM Salary Sheets).',
        'Ignore header banners, page numbers, signatures (Prepared by / Checked by / Approved by), and summary/Grand Total footer rows.',
        'Ignore "Joining Date", "Sales", and blank "Payment Details" columns — do NOT put Sales values into basicSalary or allowance.',
        'Also extract document-level metadata:',
        '- billMonth: Billing month from the title formatted as YYYY-MM (e.g. "For The Month Of Nov\'26" -> "2026-11"; "" if absent).',
        '- regionDepot: Region/Depot name from the header (e.g. "Region: Rangpur" -> "Rangpur"; "" if absent).',
        'For each employee row return exact values mapped to:',
        '- code: Employee ID / Code / MPO Code (string; "" if blank — do NOT skip rows with blank code like "Md. Harisur Rahman").',
        '- name: Full employee name (string).',
        '- designation: Desg. / Designation such as ASM, RSC, Sr.AM, AM, Sr.MPO, MPO, RSM, DIC, DA, Driver, Peon, etc. (string; "" if missing).',
        '- area: Area / Market / Territory / Depot / HQ (string; "" if missing).',
        '- basicSalary: Monthly Salary (Tk.) / Basic / Fixed / Gross Salary numeric amount (0 if missing; strip commas/Tk/৳).',
        '- allowance: Allowance / TA / DA / Incentive / Bonus / Mobile / Conveyance numeric sum (0 if missing).',
        '- deduction: Deduction Salary. / Deduction / Fine / Advance / Loan / Absence / PF / Tax numeric sum (0 if blank).',
        '- netSalary: Total Amount Payable (Tk.) / Net Payable / Net Salary numeric amount. If not shown explicitly, compute basicSalary + allowance - deduction.',
        '- status: "Paid" if explicitly marked Paid/Disbursed/Sent, otherwise "Pending".',
        '- note: Remarks (including small colored/handwritten notes like "Bike Loan - 2.5k / (-) Bike Service Charges - 500" or "Due to short Sales"; "" if blank).',
        'Do NOT skip any bold or regular employee row across any page.',
      ].join('\n');

      contentBlocks.push({ type: 'text', text: prompt });

      const salarySchema = {
        type: 'object',
        properties: {
          billMonth: { type: 'string' },
          regionDepot: { type: 'string' },
          rows: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                code: { type: 'string' },
                name: { type: 'string' },
                designation: { type: 'string' },
                area: { type: 'string' },
                basicSalary: { type: 'number' },
                allowance: { type: 'number' },
                deduction: { type: 'number' },
                netSalary: { type: 'number' },
                status: { type: 'string', enum: ['Paid', 'Pending'] },
                note: { type: 'string' },
              },
              required: [
                'code',
                'name',
                'designation',
                'area',
                'basicSalary',
                'allowance',
                'deduction',
                'netSalary',
                'status',
                'note',
              ],
            },
          },
        },
        required: ['billMonth', 'regionDepot', 'rows'],
      };

      const ai = createGeminiClient(apiKey);
      let rawJsonText = '';
      let lastErr: unknown = null;
      const attemptLevels: Array<'low' | 'medium'> = ['low', 'medium'];

      for (let i = 0; i < attemptLevels.length; i += 1) {
        try {
          const interaction = await ai.interactions.create({
            model: 'gemini-helium',
            input: contentBlocks as unknown as string,
            system_instruction:
              'You are a precision tabular document parser for monthly salary sheets. Output strictly valid JSON matching the requested schema.',
            generation_config: { thinking_level: attemptLevels[i] },
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: salarySchema,
            },
          });
          rawJsonText = (interaction.output_text ?? '').trim();
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          if (!isTransientDemandError(err)) {
            throw err;
          }
          await sleepMs(600);
        }
      }

      if (lastErr) {
        throw lastErr;
      }

      let parsed: { billMonth?: unknown; regionDepot?: unknown; rows?: unknown } = {};
      try {
        parsed = JSON.parse(rawJsonText || '{}') as {
          billMonth?: unknown;
          regionDepot?: unknown;
          rows?: unknown;
        };
      } catch {
        res.status(502).json({
          error: 'Could not parse extracted salary rows. Please try a clearer PDF, image, or DOCX.',
        });
        return;
      }

      const rawBillMonth = String(parsed.billMonth ?? '').trim();
      const billMonth = /^[0-9]{4}-[0-9]{2}$/.test(rawBillMonth) ? rawBillMonth : '';
      const regionDepot = String(parsed.regionDepot ?? '')
        .replace(/\bdepot\b/gi, '')
        .trim()
        .slice(0, 60);

      const rawRows = Array.isArray(parsed.rows) ? parsed.rows : [];
      const sanitizedRows = rawRows
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
        .map((r) => {
          const clean = stripDangerousKeys(r) as Record<string, unknown>;
          const toNum = (v: unknown) => {
            const n =
              typeof v === 'number'
                ? v
                : Number.parseFloat(String(v ?? '').replace(/,/g, '').replace(/[^\d.-]/g, ''));
            return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
          };
          const basicSalary = toNum(clean.basicSalary);
          const allowance = toNum(clean.allowance);
          const deduction = toNum(clean.deduction);
          const rawNet = toNum(clean.netSalary);
          const netSalary =
            rawNet > 0 || (basicSalary === 0 && allowance === 0 && deduction === 0)
              ? rawNet
              : Math.round((basicSalary + allowance - deduction) * 100) / 100;
          const status = String(clean.status || '').trim().toLowerCase() === 'paid' ? 'Paid' : 'Pending';
          return {
            code: String(clean.code ?? '').trim(),
            name: String(clean.name ?? '').trim(),
            designation: String(clean.designation ?? '').trim(),
            area: String(clean.area ?? '').trim(),
            basicSalary,
            allowance,
            deduction,
            netSalary,
            status,
            note: String(clean.note ?? '').trim(),
          };
        })
        .filter((r) => r.name !== '' || r.code !== '');

      res.json({ billMonth, regionDepot, rows: sanitizedRows });
    } catch (err) {
      const mapped = extractGeminiError(
        err,
        'Failed to extract salary sheet data. Please try again.'
      );
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/scan-tada-sheet', async (req: Request, res: Response) => {
    try {
      const apiKey = getGeminiApiKey();
      if (!apiKey) {
        res.status(403).json({
          error:
            'GEMINI_API_KEY is not configured. Please add your key in AI Studio Settings > Secrets.',
        });
        return;
      }

      const rawMime =
        typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : '';
      const rawBase64 =
        typeof req.body?.base64Data === 'string'
          ? req.body.base64Data.replace(/\s+/g, '')
          : '';
      const extractedText =
        typeof req.body?.extractedText === 'string' ? req.body.extractedText.trim() : '';
      const fileName =
        typeof req.body?.fileName === 'string' ? req.body.fileName.trim().slice(0, 180) : '';

      type ContentBlock =
        | { type: 'document'; mime_type: string; data: string }
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'text'; text: string };

      const contentBlocks: ContentBlock[] = [];

      if (extractedText) {
        contentBlocks.push({
          type: 'text',
          text: `DOCUMENT CONTENT (${fileName || 'tada-sheet.docx'}):\n\n${extractedText.slice(0, 180_000)}`,
        });
      } else if (rawBase64) {
        if (rawBase64.length > 14_000_000) {
          res.status(400).json({
            error: 'File is too large. Please upload a smaller PDF or image (under ~10 MB).',
          });
          return;
        }
        const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
        if (normalizedMime === 'application/pdf') {
          contentBlocks.push({
            type: 'document',
            mime_type: 'application/pdf',
            data: rawBase64,
          });
        } else if (
          normalizedMime === 'image/png' ||
          normalizedMime === 'image/jpeg' ||
          normalizedMime === 'image/webp'
        ) {
          contentBlocks.push({
            type: 'image',
            mime_type: normalizedMime,
            data: rawBase64,
          });
        } else {
          res.status(400).json({
            error: 'Unsupported file format. Please upload a PDF, PNG/JPG/WebP image, or DOCX file.',
          });
          return;
        }
      } else {
        res.status(400).json({
          error: 'No file content provided. Please upload a PDF, image, or DOCX TA/DA sheet.',
        });
        return;
      }

      const prompt = [
        'Extract EVERY employee TA/DA bill row from this Bangladeshi pharmaceutical depot / company monthly TA/DA sheet (including Albion Rx Brand ASM/RSM/RSC/AM TADA Bill formats).',
        'Ignore header banners, page numbers, "In word: ..." text, signatures (Prepared by / Checked by / Approved by), and summary/"Total payable"/"Grand Total" footer rows.',
        'Also extract document-level metadata:',
        '- documentDate: Printed sheet date from the header (e.g. "Date: 02/12/2026" -> "2026-12-02"; Bangladeshi DD/MM/YYYY format; "" if absent).',
        '- billMonth: Billing month from the title formatted as YYYY-MM (e.g. "Month Of Nov\'26" -> "2026-11"; "" if absent).',
        'For each employee row return exact values mapped to:',
        '- date: Row bill/tour date formatted as YYYY-MM-DD ("" if the table has no per-row Date column).',
        '- code: Employee ID / Code / MPO Code. If an employee code is glued to the end of the name (e.g. "Mahabub Alam1412"), split it into code="1412" and name="Mahabub Alam". ("" if blank).',
        '- name: Full employee name (clean without trailing glued code digits).',
        '- designation: Desg. / Designation such as RSM, ASM, RSC, Sr.AM, AM, Sr.MPO, MPO, DIC, DA, Driver, etc. ("" if missing).',
        '- area: Area / Market / Region / Territory / Route / HQ / Depot ("" if missing).',
        '- taAmount: TA / Travel / Conveyance / Transport / Fare / Fuel amount (0 if missing; strip commas/Tk/৳).',
        '- daAmount: DA / Daily Allowance / Food / Halt amount (0 if missing).',
        '- otherAmount: Other / Misc / Hotel / Lodging / Mobile amount (0 if missing).',
        '- totalAmount: Total TA/DA payable amount (e.g. "Payable TADA" column). If not shown explicitly, compute taAmount + daAmount + otherAmount.',
        '- status: "Paid" ONLY if explicitly marked Paid/Disbursed/Sent, otherwise "Pending".',
        '- note: Remarks / Purpose / Route details, OR any non-status text inside the "Payment Status" column (such as "Extra Allowance" or "Arrear Oct\'26 TADA - 8133/-"). Do NOT drop remarks.',
        'If a row only shows a single combined "Payable TADA" / "TA/DA" amount, put it in taAmount and totalAmount with daAmount = 0 and otherAmount = 0.',
        'Do NOT skip any bold or regular employee row across any page.',
      ].join('\n');

      contentBlocks.push({ type: 'text', text: prompt });

      const tadaSchema = {
        type: 'object',
        properties: {
          documentDate: { type: 'string' },
          billMonth: { type: 'string' },
          rows: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                date: { type: 'string' },
                code: { type: 'string' },
                name: { type: 'string' },
                designation: { type: 'string' },
                area: { type: 'string' },
                taAmount: { type: 'number' },
                daAmount: { type: 'number' },
                otherAmount: { type: 'number' },
                totalAmount: { type: 'number' },
                status: { type: 'string', enum: ['Paid', 'Pending'] },
                note: { type: 'string' },
              },
              required: [
                'date',
                'code',
                'name',
                'designation',
                'area',
                'taAmount',
                'daAmount',
                'otherAmount',
                'totalAmount',
                'status',
                'note',
              ],
            },
          },
        },
        required: ['documentDate', 'billMonth', 'rows'],
      };

      const ai = createGeminiClient(apiKey);
      let rawJsonText = '';
      let lastErr: unknown = null;
      const attemptLevels: Array<'low' | 'medium'> = ['low', 'medium'];

      for (let i = 0; i < attemptLevels.length; i += 1) {
        try {
          const interaction = await ai.interactions.create({
            model: 'gemini-helium',
            input: contentBlocks as unknown as string,
            system_instruction:
              'You are a precision tabular document parser for monthly TA/DA sheets. Output strictly valid JSON matching the requested schema.',
            generation_config: { thinking_level: attemptLevels[i] },
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: tadaSchema,
            },
          });
          rawJsonText = (interaction.output_text ?? '').trim();
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          if (!isTransientDemandError(err)) {
            throw err;
          }
          await sleepMs(600);
        }
      }

      if (lastErr) {
        throw lastErr;
      }

      let parsed: { documentDate?: unknown; billMonth?: unknown; rows?: unknown } = {};
      try {
        parsed = JSON.parse(rawJsonText || '{}') as {
          documentDate?: unknown;
          billMonth?: unknown;
          rows?: unknown;
        };
      } catch {
        res.status(502).json({
          error: 'Could not parse extracted TA/DA rows. Please try a clearer PDF, image, or DOCX.',
        });
        return;
      }

      const rawDocDate = String(parsed.documentDate ?? '').trim();
      const documentDate = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(rawDocDate) ? rawDocDate : '';
      const rawBillMonth = String(parsed.billMonth ?? '').trim();
      const billMonth = /^[0-9]{4}-[0-9]{2}$/.test(rawBillMonth) ? rawBillMonth : '';

      const rawRows = Array.isArray(parsed.rows) ? parsed.rows : [];
      const sanitizedRows = rawRows
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
        .map((r) => {
          const clean = stripDangerousKeys(r) as Record<string, unknown>;
          const toNum = (v: unknown) => {
            const n =
              typeof v === 'number'
                ? v
                : Number.parseFloat(String(v ?? '').replace(/,/g, '').replace(/[^\d.-]/g, ''));
            return Number.isFinite(n) && n >= 0 && n <= 1_000_000_000 ? Math.round(n * 100) / 100 : 0;
          };
          const taAmount = toNum(clean.taAmount);
          const daAmount = toNum(clean.daAmount);
          const otherAmount = toNum(clean.otherAmount);
          const rawTotal = toNum(clean.totalAmount);
          const totalAmount =
            rawTotal > 0 || (taAmount === 0 && daAmount === 0 && otherAmount === 0)
              ? rawTotal
              : Math.round((taAmount + daAmount + otherAmount) * 100) / 100;
          const rawDate = String(clean.date ?? '').trim();
          const date = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(rawDate) ? rawDate : '';
          const status = String(clean.status || '').trim().toLowerCase() === 'paid' ? 'Paid' : 'Pending';
          return {
            date,
            code: String(clean.code ?? '').trim().slice(0, 50),
            name: String(clean.name ?? '').trim().slice(0, 120),
            designation: String(clean.designation ?? '').trim().slice(0, 100),
            area: String(clean.area ?? '').trim().slice(0, 100),
            taAmount,
            daAmount,
            otherAmount,
            totalAmount,
            status,
            note: String(clean.note ?? '').trim().slice(0, 300),
          };
        })
        .filter((r) => r.name !== '' || r.code !== '');

      res.json({ documentDate, billMonth, rows: sanitizedRows });
    } catch (err) {
      const mapped = extractGeminiError(
        err,
        'Failed to extract TA/DA sheet data. Please try again.'
      );
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/scan-incentive-sheet', async (req: Request, res: Response) => {
    try {
      const apiKey = getGeminiApiKey();
      if (!apiKey) {
        res.status(403).json({
          error:
            'GEMINI_API_KEY is not configured. Please add your key in AI Studio Settings > Secrets.',
        });
        return;
      }

      const rawMime =
        typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : '';
      const rawBase64 =
        typeof req.body?.base64Data === 'string'
          ? req.body.base64Data.replace(/\s+/g, '')
          : '';
      const extractedText =
        typeof req.body?.extractedText === 'string' ? req.body.extractedText.trim() : '';
      const fileName =
        typeof req.body?.fileName === 'string' ? req.body.fileName.trim().slice(0, 180) : '';

      type ContentBlock =
        | { type: 'document'; mime_type: string; data: string }
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'text'; text: string };

      const contentBlocks: ContentBlock[] = [];

      if (extractedText) {
        contentBlocks.push({
          type: 'text',
          text: `DOCUMENT CONTENT (${fileName || 'incentive-sheet.docx'}):\n\n${extractedText.slice(0, 180_000)}`,
        });
      } else if (rawBase64) {
        if (rawBase64.length > 14_000_000) {
          res.status(400).json({
            error: 'File is too large. Please upload a smaller PDF or image (under ~10 MB).',
          });
          return;
        }
        const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
        if (normalizedMime === 'application/pdf') {
          contentBlocks.push({
            type: 'document',
            mime_type: 'application/pdf',
            data: rawBase64,
          });
        } else if (
          normalizedMime === 'image/png' ||
          normalizedMime === 'image/jpeg' ||
          normalizedMime === 'image/webp'
        ) {
          contentBlocks.push({
            type: 'image',
            mime_type: normalizedMime,
            data: rawBase64,
          });
        } else {
          res.status(400).json({
            error: 'Unsupported file format. Please upload a PDF, PNG/JPG/WebP image, or DOCX file.',
          });
          return;
        }
      } else {
        res.status(400).json({
          error: 'No file content provided. Please upload a PDF, image, or DOCX incentive sheet.',
        });
        return;
      }

      const prompt = [
        'Extract EVERY employee incentive row from this Bangladeshi pharmaceutical depot / company incentive sheet (including Albion Rx Brand Incentive & Quarterly formats).',
        'Ignore header banners, page numbers, "In Word: ..." text, signatures (Prepared by / Checked by / Approved by), and summary/"Grand Total" footer rows.',
        'Also extract document-level metadata:',
        '- documentDate: Printed sheet date from the header (e.g. "Date: 03/12/2026" -> "2026-12-03"; Bangladeshi DD/MM/YYYY format; "" if absent).',
        '- billMonth: Billing month from the title formatted as YYYY-MM (e.g. "Incentive Month Of Sep \'26" -> "2026-09"; "" if absent).',
        '- quarterlyLabel: Quarterly column/header label if present (e.g. "3rd Quarterly"; "" if absent).',
        'For each employee row return exact values mapped to:',
        '- date: Row date formatted as YYYY-MM-DD ("" if no per-row date column).',
        '- code: Employee ID / Code. If the Code cell is blank but the Name contains a trailing code like "(1363)" or "1415", extract it into code. ("" if absent).',
        '- name: Full employee name (preserve exact name; strip redundant trailing code digits if extracted into code).',
        '- region: Region / Depot (e.g. "Rangpur Region", "Gaibanda Region", "Dinajpur Region", "MYM Region", "Tangail Region", "Kishoregonj Region", "Dhaka").',
        '- payableAmount: Monthly incentive amount from "Total Payable Amount (Tk)" / "Total Payable Amonut (Tk)" (0 if blank; strip commas/Tk/৳).',
        '- quarterlyAmount: Quarterly bonus amount from "3rd Quarterly" / "Quarterly" column (0 if blank).',
        '- grandTotal: Total from "Grand Total" column (or payableAmount + quarterlyAmount if blank).',
        '- paymentMethod: Value from "Payment Method" / "Payment Methood" column ("" if blank).',
        '- status: "Paid" ONLY if explicitly marked Paid/Disbursed/Sent, otherwise "Pending".',
        '- note: Any extra remarks/notes ("" if blank).',
        'Do NOT shift Grand Total left into the Quarterly column when Quarterly is blank.',
        'Do NOT skip any employee row across any page.',
      ].join('\n');

      contentBlocks.push({ type: 'text', text: prompt });

      const incentiveSchema = {
        type: 'object',
        properties: {
          documentDate: { type: 'string' },
          billMonth: { type: 'string' },
          quarterlyLabel: { type: 'string' },
          rows: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                date: { type: 'string' },
                code: { type: 'string' },
                name: { type: 'string' },
                region: { type: 'string' },
                payableAmount: { type: 'number' },
                quarterlyAmount: { type: 'number' },
                grandTotal: { type: 'number' },
                paymentMethod: { type: 'string' },
                status: { type: 'string', enum: ['Paid', 'Pending'] },
                note: { type: 'string' },
              },
              required: [
                'date',
                'code',
                'name',
                'region',
                'payableAmount',
                'quarterlyAmount',
                'grandTotal',
                'paymentMethod',
                'status',
                'note',
              ],
            },
          },
        },
        required: ['documentDate', 'billMonth', 'quarterlyLabel', 'rows'],
      };

      const ai = createGeminiClient(apiKey);
      let rawJsonText = '';
      let lastErr: unknown = null;
      const attemptLevels: Array<'low' | 'medium'> = ['low', 'medium'];

      for (let i = 0; i < attemptLevels.length; i += 1) {
        try {
          const interaction = await ai.interactions.create({
            model: 'gemini-helium',
            input: contentBlocks as unknown as string,
            system_instruction:
              'You are a precision tabular document parser for monthly and quarterly incentive sheets. Output strictly valid JSON matching the requested schema.',
            generation_config: { thinking_level: attemptLevels[i] },
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: incentiveSchema,
            },
          });
          rawJsonText = (interaction.output_text ?? '').trim();
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          if (!isTransientDemandError(err)) {
            throw err;
          }
          await sleepMs(600);
        }
      }

      if (lastErr) {
        throw lastErr;
      }

      let parsed: {
        documentDate?: unknown;
        billMonth?: unknown;
        quarterlyLabel?: unknown;
        rows?: unknown;
      } = {};
      try {
        parsed = JSON.parse(rawJsonText || '{}') as {
          documentDate?: unknown;
          billMonth?: unknown;
          quarterlyLabel?: unknown;
          rows?: unknown;
        };
      } catch {
        res.status(502).json({
          error: 'Could not parse extracted incentive rows. Please try a clearer PDF, image, or DOCX.',
        });
        return;
      }

      const rawDocDate = String(parsed.documentDate ?? '').trim();
      const documentDate = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(rawDocDate) ? rawDocDate : '';
      const rawBillMonth = String(parsed.billMonth ?? '').trim();
      const billMonth = /^[0-9]{4}-[0-9]{2}$/.test(rawBillMonth) ? rawBillMonth : '';
      const quarterlyLabel = String(parsed.quarterlyLabel ?? '').trim().slice(0, 60);

      const rawRows = Array.isArray(parsed.rows) ? parsed.rows : [];
      const sanitizedRows = rawRows
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
        .map((r) => {
          const clean = stripDangerousKeys(r) as Record<string, unknown>;
          const toNum = (v: unknown) => {
            const n =
              typeof v === 'number'
                ? v
                : Number.parseFloat(String(v ?? '').replace(/,/g, '').replace(/[^\d.-]/g, ''));
            return Number.isFinite(n) && n >= 0 && n <= 1_000_000_000 ? Math.round(n * 100) / 100 : 0;
          };
          const payableAmount = toNum(clean.payableAmount);
          const quarterlyAmount = toNum(clean.quarterlyAmount);
          const rawGrand = toNum(clean.grandTotal);
          const grandTotal =
            rawGrand > 0 || (payableAmount === 0 && quarterlyAmount === 0)
              ? rawGrand
              : Math.round((payableAmount + quarterlyAmount) * 100) / 100;
          const rawDate = String(clean.date ?? '').trim();
          const date = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(rawDate) ? rawDate : '';
          const status = String(clean.status || '').trim().toLowerCase() === 'paid' ? 'Paid' : 'Pending';
          return {
            date,
            code: String(clean.code ?? '').trim().slice(0, 50),
            name: String(clean.name ?? '').trim().slice(0, 160),
            region: String(clean.region ?? '').trim().slice(0, 100),
            payableAmount,
            quarterlyAmount,
            grandTotal,
            paymentMethod: String(clean.paymentMethod ?? '').trim().slice(0, 80),
            status,
            note: String(clean.note ?? '').trim().slice(0, 300),
          };
        })
        .filter((r) => r.name !== '' || r.code !== '');

      res.json({ documentDate, billMonth, quarterlyLabel, rows: sanitizedRows });
    } catch (err) {
      const mapped = extractGeminiError(
        err,
        'Failed to extract incentive sheet data. Please try again.'
      );
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/scan-member-sheet', async (req: Request, res: Response) => {
    try {
      const apiKey = getGeminiApiKey();
      if (!apiKey) {
        res.status(403).json({
          error:
            'GEMINI_API_KEY is not configured. Please add your key in AI Studio Settings > Secrets.',
        });
        return;
      }

      const imageDataUrl =
        typeof req.body?.imageDataUrl === 'string' ? req.body.imageDataUrl.trim() : '';
      const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(
        imageDataUrl
      );
      if (!match) {
        res.status(400).json({
          error: 'Invalid image payload. Please upload a PNG, JPEG, or WebP member list photo.',
        });
        return;
      }

      const rawMime = match[1].toLowerCase();
      const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      const base64Data = match[2].replace(/\s+/g, '');

      if (base64Data.length > 5_600_000) {
        res.status(400).json({
          error: 'Image file is too large. Please upload a smaller screenshot or photo.',
        });
        return;
      }

      const prompt = [
        'You are a precision tabular OCR extractor for Bangladeshi pharmaceutical depot member list spreadsheets.',
        'Read EVERY employee/member row from this spreadsheet screenshot or printed table photo and output structured JSON.',
        '',
        'Expected columns (preserve exact values, even when cells are partially truncated or empty):',
        '- sn: Serial number (SN)',
        '- code: Employee code (e.g. 2500, 2505, 2310, 1032)',
        '- name: Employee full name (e.g. Abdul Aziz, Abdus Salam, Abul Kashem Sarker)',
        '- designation: Designation (e.g. AM, MPO, Assistant Sales Manager, Area Manager, RSC, RSM, DA)',
        '- area: Area name (e.g. Lalmonir hat, Kishoregonj, Sundorgonj; empty string "" if blank)',
        '- market: Market name (e.g. Medilab, Sundargonj; empty string "" if blank)',
        '- role: Role title (e.g. Area Manager, RX_MPO, Zonal Manager)',
        '- mobile: Mobile phone number as exact string preserving leading 0 (e.g. 01786976220)',
        '- joiningDate: Joining Date formatted as YYYY-MM-DD when possible (e.g. "10/1/2026" -> "2026-10-01", "8/1/2025" -> "2025-08-01", "7/1/2021" -> "2021-07-01")',
        '- zone: Zone or depot name (e.g. RANGPUR, Kishoregonj, Gaibandha, Tangail)',
        '- active: "Yes" or "No"',
        '',
        'Rules:',
        '- Do NOT invent columns or skip rows.',
        '- Leave blank cells as empty string "".',
        '- Set isValidMemberSheet = false only if the image clearly does not contain an employee/member list or table.',
      ].join('\n');

      const ai = createGeminiClient(apiKey);
      const memberSheetSchema = {
        type: Type.OBJECT,
        properties: {
          isValidMemberSheet: {
            type: Type.BOOLEAN,
            description: 'True if the image contains a member list or employee directory table.',
          },
          rows: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sn: { type: Type.STRING, description: 'Serial number if shown.' },
                code: { type: Type.STRING, description: 'Member/employee code.' },
                name: { type: Type.STRING, description: 'Member full name.' },
                designation: { type: Type.STRING, description: 'Designation.' },
                area: { type: Type.STRING, description: 'Area name.' },
                market: { type: Type.STRING, description: 'Market name.' },
                role: { type: Type.STRING, description: 'Role title.' },
                mobile: { type: Type.STRING, description: 'Mobile number.' },
                joiningDate: { type: Type.STRING, description: 'Joining date (YYYY-MM-DD or original).' },
                zone: { type: Type.STRING, description: 'Zone or depot.' },
                active: { type: Type.STRING, description: 'Yes or No.' },
              },
              required: [
                'sn',
                'code',
                'name',
                'designation',
                'area',
                'market',
                'role',
                'mobile',
                'joiningDate',
                'zone',
                'active',
              ],
            },
          },
        },
        required: ['isValidMemberSheet', 'rows'],
      };

      let parsed: Record<string, unknown>;
      try {
        parsed = await generateGeminiJsonWithFallback(
          ai,
          mimeType,
          base64Data,
          prompt,
          memberSheetSchema,
          'Member list scanner is temporarily unavailable.'
        );
      } catch (err) {
        if (err instanceof SyntaxError) {
          res.status(502).json({
            error: 'Could not read member rows from the image. Please try a clearer screenshot.',
          });
          return;
        }
        throw err;
      }

      const rawRows = Array.isArray(parsed.rows) ? parsed.rows : [];
      const sanitizedRows = rawRows
        .map((item) => {
          const row = (item || {}) as Record<string, unknown>;
          return {
            sn: String(row.sn || '').trim().slice(0, 16),
            code: String(row.code || '').trim().slice(0, 50),
            name: String(row.name || '').trim().slice(0, 120),
            designation: String(row.designation || '').trim().slice(0, 100),
            area: String(row.area || '').trim().slice(0, 100),
            market: String(row.market || '').trim().slice(0, 100),
            role: String(row.role || '').trim().slice(0, 100),
            mobile: String(row.mobile || '').trim().slice(0, 30),
            joiningDate: String(row.joiningDate || '').trim().slice(0, 30),
            zone: String(row.zone || '').trim().slice(0, 100),
            active: String(row.active || 'Yes').trim().slice(0, 16),
          };
        })
        .filter((r) => Boolean(r.name || r.code));

      res.json({
        isValidMemberSheet: Boolean(parsed.isValidMemberSheet),
        rows: sanitizedRows,
      });
    } catch (err: unknown) {
      const { status, message } = extractGeminiError(
        err,
        'Failed to scan member list image.'
      );
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/tts', async (req: Request, res: Response) => {
    try {
      const apiKey = getGeminiApiKey();
      if (!apiKey) {
        res.status(403).json({
          error:
            'GEMINI_API_KEY is not configured. Please add your key in AI Studio Settings > Secrets.',
        });
        return;
      }

      const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      const voiceId = typeof req.body?.voiceId === 'string' ? req.body.voiceId : 'nadia';

      if (!rawText) {
        res.status(400).json({ error: 'Speech text is required.' });
        return;
      }

      const safeText = rawText.slice(0, 2500);
      const voicePreset = FEMALE_VOICE_CONFIG[voiceId] || FEMALE_VOICE_CONFIG.nadia;
      const ttsAi = createGeminiClient(apiKey, 'v1beta');

      const ttsModels = [
        { model: 'gemini-3.8-flash-lite-tts', delayMs: 0 },
        { model: 'gemini-3.8-flash-lite-tts', delayMs: 600 },
        { model: 'gemini-3.8-flash-tts', delayMs: 400 },
      ];

      let response: Awaited<ReturnType<typeof ttsAi.models.generateContent>> | null = null;
      let lastTtsErr: unknown = null;

      for (const attempt of ttsModels) {
        if (attempt.delayMs > 0) {
          await sleepMs(attempt.delayMs);
        }
        try {
          response = await ttsAi.models.generateContent({
            model: attempt.model,
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: safeText,
                    speechMetadata: {
                      style: voicePreset.style,
                    },
                  },
                ],
              },
            ],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: voicePreset.voiceName,
                  },
                },
              },
            },
          });
          break;
        } catch (err) {
          lastTtsErr = err;
          if (!isTransientDemandError(err)) {
            throw err;
          }
        }
      }

      if (!response) {
        throw lastTtsErr ?? new Error('Voice service is temporarily busy. Please try again.');
      }

      const inlinePart = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      const audioBase64 = inlinePart?.data;
      const mimeType = inlinePart?.mimeType || 'audio/wav';

      if (!audioBase64) {
        res.status(502).json({
          error: 'No audio was returned by the voice service. Please try again.',
        });
        return;
      }

      res.json({ audioBase64, mimeType });
    } catch (err: unknown) {
      const { status, message } = extractGeminiError(
        err,
        'Failed to generate female Bangla voice.'
      );
      res.status(status).json({ error: message });
    }
  });

  const reverseGeocodeLimiter = createRateLimiter('reverse_geocode', 30, 60_000);
  app.post('/api/reverse-geocode', reverseGeocodeLimiter, async (req: Request, res: Response) => {
    try {
      const apiKey = (
        process.env.VITE_GOOGLE_MAPS_API_KEY ||
        process.env.GOOGLE_MAPS_API_KEY ||
        ''
      ).trim();
      if (!apiKey) {
        res.status(503).json({
          error: 'Google Maps API key is not configured on the server.',
        });
        return;
      }

      const lat = Number(req.body?.lat);
      const lng = Number(req.body?.lng);
      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        lat < -90 ||
        lat > 90 ||
        lng < -180 ||
        lng > 180
      ) {
        res.status(400).json({ error: 'Valid latitude and longitude coordinates are required.' });
        return;
      }

      const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
      url.searchParams.set('latlng', `${lat},${lng}`);
      url.searchParams.set('language', 'en');
      url.searchParams.set('key', apiKey);

      const apiRes = await fetch(url.toString());
      if (apiRes.status === 429) {
        res.status(429).json({
          error: 'Google Maps Geocoding quota reached. Please try again later.',
          status: 'RESOURCE_EXHAUSTED',
        });
        return;
      }

      const payload = (await apiRes.json()) as {
        status?: string;
        error_message?: string;
        results?: Array<{
          formatted_address?: string;
          address_components?: Array<{
            long_name?: string;
            short_name?: string;
            types?: string[];
          }>;
        }>;
      };

      if (payload.status === 'OVER_QUERY_LIMIT' || payload.status === 'RESOURCE_EXHAUSTED') {
        res.status(429).json({
          error: payload.error_message || 'Google Maps Geocoding quota reached.',
          status: 'RESOURCE_EXHAUSTED',
        });
        return;
      }
      if (payload.status === 'REQUEST_DENIED') {
        res.status(403).json({
          error: payload.error_message || 'Geocoding API request denied. Check key restrictions.',
        });
        return;
      }
      if (!payload.results || payload.results.length === 0) {
        res.json({
          place: '',
          road: '',
          fullAddress: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
          status: payload.status || 'ZERO_RESULTS',
        });
        return;
      }

      const primary = payload.results[0];
      const allComponents = primary.address_components || [];
      const findComponent = (wantedTypes: string[]): string => {
        for (const t of wantedTypes) {
          const hit = allComponents.find((c) => Array.isArray(c.types) && c.types.includes(t));
          if (hit?.long_name) return hit.long_name.trim();
        }
        for (const r of payload.results || []) {
          for (const t of wantedTypes) {
            const hit = (r.address_components || []).find(
              (c) => Array.isArray(c.types) && c.types.includes(t)
            );
            if (hit?.long_name) return hit.long_name.trim();
          }
        }
        return '';
      };

      const streetNumber = findComponent(['street_number']);
      const route = findComponent(['route']);
      const premise = findComponent(['premise', 'point_of_interest', 'establishment']);
      const road =
        [streetNumber, route].filter(Boolean).join(' ').trim() ||
        premise ||
        findComponent(['plus_code']) ||
        '';

      const sublocality = findComponent([
        'sublocality_level_1',
        'sublocality',
        'neighborhood',
        'colloquial_area',
      ]);
      const locality = findComponent(['locality', 'administrative_area_level_3']);
      const district = findComponent(['administrative_area_level_2']);
      const placeParts: string[] = [];
      for (const p of [sublocality, locality, district]) {
        if (p && !placeParts.some((x) => x.toLowerCase() === p.toLowerCase())) {
          placeParts.push(p);
        }
      }
      const place = placeParts.slice(0, 2).join(', ');
      const fullAddress = String(primary.formatted_address || '').trim();

      res.json({
        place: place.slice(0, 160),
        road: road.slice(0, 160),
        fullAddress: (fullAddress || `${lat.toFixed(6)}, ${lng.toFixed(6)}`).slice(0, 320),
        status: payload.status || 'OK',
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Reverse geocoding failed.',
      });
    }
  });

  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const noCachePaths = /\/(index\.html|sw\.js|version\.json|manifest\.webmanifest)$/i;
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (noCachePaths.test(filePath)) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

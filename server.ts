import 'dotenv/config';
import express, { Request, Response } from 'express';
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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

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
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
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
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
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
          },
        },
      });

      const rawJson = (response.text ?? '{}').trim();
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawJson) as Record<string, unknown>;
      } catch {
        res.status(502).json({
          error: 'Could not read structured slip details from the image. Please try a clearer photo.',
        });
        return;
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

      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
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
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

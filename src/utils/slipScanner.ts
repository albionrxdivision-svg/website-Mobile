export type ScannedBankChannel = 'Cash' | 'Nagad' | 'Bkash' | 'IBBL' | 'Transfer';

export interface SlipScanResult {
  isValidDepositSlip: boolean;
  isAiGeneratedOrTampered: boolean;
  aiDetectionReason: string;
  detectedChannel: ScannedBankChannel;
  rawBankLabel: string;
  amount: number;
  transactionId: string;
  depositDate: string;
  memberCodeOrName: string;
}

export async function scanDepositSlipImage(imageDataUrl: string): Promise<SlipScanResult> {
  const response = await fetch('/api/scan-slip', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ imageDataUrl }),
  });

  const rawText = await response.text().catch(() => '');
  let data: Partial<SlipScanResult> & { error?: string } = {};
  if (rawText) {
    try {
      data = JSON.parse(rawText) as Partial<SlipScanResult> & { error?: string };
    } catch {
      // Response was non-JSON (e.g. proxy or static host HTML error page)
    }
  }

  if (!response.ok) {
    if (data.error) {
      throw new Error(data.error);
    }
    if (response.status === 403) {
      const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
      const isStaticHost =
        hostname === 'appassets.local' ||
        hostname.endsWith('.github.io') ||
        (hostname === 'localhost' && typeof window !== 'undefined' && !window.location.port);
      if (isStaticHost) {
        throw new Error(
          'Slip scanning is unavailable on offline/static hosting. Open the live AI Studio app URL with GEMINI_API_KEY configured in Settings > Secrets.'
        );
      }
      throw new Error(
        'Access denied (HTTP 403). Please verify GEMINI_API_KEY is added in AI Studio Settings > Secrets and reload the app.'
      );
    }
    throw new Error(`Slip scan failed (HTTP ${response.status}).`);
  }

  return {
    isValidDepositSlip: Boolean(data.isValidDepositSlip),
    isAiGeneratedOrTampered: Boolean(data.isAiGeneratedOrTampered),
    aiDetectionReason: String(data.aiDetectionReason || ''),
    detectedChannel: (data.detectedChannel as ScannedBankChannel) || 'Transfer',
    rawBankLabel: String(data.rawBankLabel || ''),
    amount: Number(data.amount) || 0,
    transactionId: String(data.transactionId || ''),
    depositDate: String(data.depositDate || ''),
    memberCodeOrName: String(data.memberCodeOrName || ''),
  };
}

export function buildSlipSubmissionNote(trxId?: string, hasSlipPhoto?: boolean): string {
  const cleanTrx = String(trxId || '').trim().slice(0, 80);
  if (cleanTrx) {
    return `TrxID: ${cleanTrx}`.slice(0, 300);
  }
  return hasSlipPhoto ? 'Slip Photo' : '';
}

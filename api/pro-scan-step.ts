import { GeminiEngineError, runProScanStepWithGemini } from '../server-lib/geminiEngine';

interface VercelLikeReq {
  method?: string;
  body?: unknown;
}

interface VercelLikeRes {
  status: (code: number) => VercelLikeRes;
  json: (payload: unknown) => void;
}

export default async function handler(req: VercelLikeReq, res: VercelLikeRes) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Metodo non consentito. Usa POST.' });
    return;
  }
  try {
    const body =
      typeof req.body === 'string'
        ? (JSON.parse(req.body) as Record<string, unknown>)
        : ((req.body ?? {}) as Record<string, unknown>);
    const result = await runProScanStepWithGemini(body);
    res.status(200).json(result);
  } catch (error) {
    const status = error instanceof GeminiEngineError ? error.status : 500;
    const message =
      error instanceof Error
        ? error.message
        : 'Errore imprevisto durante PRO SCAN LIVE Gemini.';
    res.status(status).json({ error: message });
  }
}

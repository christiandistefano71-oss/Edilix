import { GEMINI_MODEL, resolveServerGeminiApiKey } from '../src/utils/geminiPayload';

interface VercelLikeReq {
  method?: string;
}

interface VercelLikeRes {
  status: (code: number) => VercelLikeRes;
  json: (payload: unknown) => void;
}

export default function handler(_req: VercelLikeReq, res: VercelLikeRes) {
  const configured = Boolean(resolveServerGeminiApiKey(process.env));
  res.status(200).json({
    ok: true,
    model: GEMINI_MODEL,
    apiKeyConfigured: configured,
  });
}

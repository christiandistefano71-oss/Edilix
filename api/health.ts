interface VercelReq {
  method?: string;
}

interface VercelRes {
  status: (code: number) => VercelRes;
  json: (payload: unknown) => void;
}

export default function handler(_req: VercelReq, res: VercelRes) {
  const key = (process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '').trim();
  const configured = Boolean(key && key !== 'MY_GEMINI_API_KEY' && key !== 'your_api_key_here');
  res.status(200).json({
    ok: true,
    model: (process.env.GEMINI_MODEL || process.env.VITE_GEMINI_MODEL || 'gemini-3.5-flash-lite').trim(),
    apiKeyConfigured: configured,
  });
}

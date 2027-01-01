import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  GeminiEngineError,
  runAnalyzeWithGemini,
  runProScanStepWithGemini,
} from './server-lib/geminiEngine.ts';
import { attachLiveWebSocketBridge } from './server-lib/liveBridge.ts';
import { GEMINI_MODEL, resolveServerGeminiApiKey } from './src/utils/geminiPayload.ts';
import { GEMINI_LIVE_MODEL } from './src/utils/liveEngine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      model: GEMINI_MODEL,
      liveModel: (process.env.GEMINI_LIVE_MODEL || '').trim() || GEMINI_LIVE_MODEL,
      apiKeyConfigured: Boolean(resolveServerGeminiApiKey(process.env)),
    });
  });

  app.post('/api/analyze', async (req, res) => {
    try {
      const result = await runAnalyzeWithGemini((req.body ?? {}) as Record<string, unknown>);
      res.json(result);
    } catch (error) {
      console.error('Errore /api/analyze:', error);
      const statusCode = error instanceof GeminiEngineError ? error.status : 500;
      const message =
        error instanceof Error
          ? error.message
          : 'Errore durante l’analisi multimodale con Gemini.';
      res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/pro-scan-step', async (req, res) => {
    try {
      const result = await runProScanStepWithGemini((req.body ?? {}) as Record<string, unknown>);
      res.json(result);
    } catch (error) {
      console.error('Errore /api/pro-scan-step:', error);
      const statusCode = error instanceof GeminiEngineError ? error.status : 500;
      const message =
        error instanceof Error
          ? error.message
          : 'Errore durante la chiamata PRO SCAN LIVE con Gemini.';
      res.status(statusCode).json({ error: message });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*path}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  attachLiveWebSocketBridge(httpServer);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(
      `EDILIX server attivo su http://localhost:${PORT} (model: ${GEMINI_MODEL}, live: ${GEMINI_LIVE_MODEL})`,
    );
  });
}

startServer().catch((err) => {
  console.error('Avvio server fallito:', err);
  process.exit(1);
});

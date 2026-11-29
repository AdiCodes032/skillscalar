import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getApiKey, getConfig, getLiveModel, mintEphemeralToken } from './tokenService.js';

// Load local .env in development if present; never fail when absent (e.g. Docker without .env).
try {
  process.loadEnvFile?.();
} catch {
  // Intentionally ignored when .env does not exist.
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const PORT = Number(process.env.PORT) || 3000;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 20;

const tokenRateLimits = new Map();

function isRateLimited(ip) {
  const now = Date.now();
  const entry = tokenRateLimits.get(ip);

  if (!entry || now >= entry.resetAt) {
    tokenRateLimits.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    // Prune expired buckets occasionally to keep memory bounded.
    if (tokenRateLimits.size > 500) {
      for (const [key, value] of tokenRateLimits.entries()) {
        if (now >= value.resetAt) {
          tokenRateLimits.delete(key);
        }
      }
    }
    return false;
  }

  entry.count += 1;
  return entry.count > RATE_LIMIT_MAX_REQUESTS;
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));

app.get('/api/config', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(getConfig());
});

app.post('/api/token', async (req, res) => {
  if (!getApiKey()) {
    res.status(400).json({ error: 'GEMINI_API_KEY not set' });
    return;
  }

  const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
  if (isRateLimited(clientIp)) {
    res.status(429).json({ error: 'Too many token requests. Please wait a few minutes.' });
    return;
  }

  try {
    const token = await mintEphemeralToken();
    res.set('Cache-Control', 'no-store');
    res.json(token);
  } catch (err) {
    // Log only high-level reason; never log headers, env, or API keys.
    const message = err instanceof Error ? err.message : 'Unknown error';
    const status = err?.statusCode === 400 ? 400 : 502;
    console.error('[api/token] Failed to mint ephemeral token:', message);
    res.status(status).json({
      error: status === 400 ? message : 'Failed to create session token',
    });
  }
});

if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api/')) {
      res.sendFile(path.join(DIST_DIR, 'index.html'));
      return;
    }
    next();
  });
} else {
  app.get('/', (_req, res) => {
    res
      .status(503)
      .type('text/plain')
      .send('Frontend not built yet. Run "npm run build" or use Vite dev server.');
  });
}

app.listen(PORT, () => {
  console.log(
    `SkillScalar server listening on http://localhost:${PORT} (model: ${getLiveModel()}, serverKeyConfigured: ${Boolean(getApiKey())})`
  );
});

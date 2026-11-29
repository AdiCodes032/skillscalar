import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Modality } from '@google/genai';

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
const PROMPT_PATH = path.join(ROOT_DIR, 'prompts', 'system.md');

const PORT = Number(process.env.PORT) || 3000;
const DEFAULT_LIVE_MODEL = 'gemini-3.8-live';
const GEMINI_LIVE_MODEL = process.env.GEMINI_LIVE_MODEL?.trim() || DEFAULT_LIVE_MODEL;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY?.trim() || '';

const TOKEN_TTL_MS = 30 * 60 * 1000;
const NEW_SESSION_TTL_MS = 60 * 1000;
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
  res.json({
    serverKeyConfigured: Boolean(GEMINI_API_KEY),
    model: GEMINI_LIVE_MODEL,
  });
});

app.get('/prompts/system.md', (_req, res) => {
  if (!fs.existsSync(PROMPT_PATH)) {
    res.status(404).type('text/plain').send('System prompt not found.');
    return;
  }
  res.type('text/markdown; charset=utf-8').sendFile(PROMPT_PATH);
});

app.post('/api/token', async (req, res) => {
  if (!GEMINI_API_KEY) {
    res.status(400).json({ error: 'GEMINI_API_KEY not set' });
    return;
  }

  const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
  if (isRateLimited(clientIp)) {
    res.status(429).json({ error: 'Too many token requests. Please wait a few minutes.' });
    return;
  }

  try {
    const client = new GoogleGenAI({
      apiKey: GEMINI_API_KEY,
      httpOptions: { apiVersion: 'v1beta' },
    });

    const now = Date.now();
    const expireTime = new Date(now + TOKEN_TTL_MS).toISOString();
    const newSessionExpireTime = new Date(now + NEW_SESSION_TTL_MS).toISOString();

    const token = await client.authTokens.create({
      config: {
        uses: 1,
        expireTime,
        newSessionExpireTime,
        liveConnectConstraints: {
          model: GEMINI_LIVE_MODEL,
          config: {
            sessionResumption: {},
            responseModalities: [Modality.AUDIO],
          },
        },
        lockAdditionalFields: [],
      },
    });

    if (!token?.name) {
      throw new Error('Auth token response missing token name');
    }

    res.json({
      name: token.name,
      expireTime: token.expireTime || expireTime,
      newSessionExpireTime: token.newSessionExpireTime || newSessionExpireTime,
      model: GEMINI_LIVE_MODEL,
    });
  } catch (err) {
    // Log only high-level reason; never log headers, env, or API keys.
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error('[api/token] Failed to mint ephemeral token:', message);
    res.status(502).json({ error: 'Failed to create session token' });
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
    `SkillScalar server listening on http://localhost:${PORT} (model: ${GEMINI_LIVE_MODEL}, serverKeyConfigured: ${Boolean(GEMINI_API_KEY)})`
  );
});

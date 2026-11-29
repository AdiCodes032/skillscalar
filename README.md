# SkillScalar

Voice-first computer tutor prototype for elderly and cognitively-impaired users. Watch-and-speak guidance in desktop Google Chrome, teaching any digital task one step at a time in English, Hindi, Bengali, Marathi, or code-mixed speech.

## Quick start (Docker)

```bash
docker compose up --build
```

Open `http://localhost:3000` in desktop Chrome.

- With no `.env` file or `GEMINI_API_KEY`, the home screen loads with a memory-only **Paste your Gemini API key** field.
- With `GEMINI_API_KEY` set (in `.env` or environment), the server mints single-use ephemeral tokens at `POST /api/token` and never sends the real key to the browser.

## Vercel deployment

The same app can be deployed on Vercel as a static Vite frontend plus serverless API functions:

- `GET /api/config` → `api/config.js`
- `POST /api/token` → `api/token.js`
- Static frontend is built from Vite (`dist/`).

Set environment variables in Vercel (Project Settings → Environment Variables):

- `GEMINI_API_KEY` (optional on server; if omitted, users can paste a key in-browser)
- `GEMINI_LIVE_MODEL` (optional, defaults to `gemini-3.8-live`)

Deploy with Vercel CLI or Git integration. `vercel.json` is included for build/output/SPA rewrites. Docker/Express (`server/index.js`) remains supported.

## Local development (Node 24+)

```bash
cp .env.example .env
npm install
npm run build
npm start
```

For Vite hot-reload during development, run `npm run dev:server` and `npm run dev:client` in separate terminals.

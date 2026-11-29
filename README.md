# SkillScalar

Voice-first computer tutor prototype for elderly and cognitively-impaired users. Watch-and-speak guidance in desktop Google Chrome, teaching any digital task one step at a time in English, Hindi, Bengali, Marathi, or code-mixed speech.

## Quick start (Docker)

```bash
docker compose up --build
```

Open `http://localhost:3000` in desktop Chrome.

- With no `.env` file or `GEMINI_API_KEY`, the home screen loads with a memory-only **Paste your Gemini API key** field.
- With `GEMINI_API_KEY` set (in `.env` or environment), the server mints single-use ephemeral tokens at `POST /api/token` and never sends the real key to the browser.

## Local development (Node 24+)

```bash
cp .env.example .env
npm install
npm run build
npm start
```

For Vite hot-reload during development, run `npm run dev:server` and `npm run dev:client` in separate terminals.

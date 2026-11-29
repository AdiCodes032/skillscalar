
# SkillScalar

**A patient, voice-first guide that teaches older adults to use their computer, one step at a time.**

SkillScalar doesn't do the task for you. It teaches you how to do it yourself.

[Live demo](https://skillscalar.vercel.app) · [Demo video](YOUR_VIDEO_URL)

---

## Why this exists

A 2025 HelpAge India study found that 66% of the elders surveyed find digital tools too confusing, and 51% are afraid of making mistakes while using them.

This one is personal for me. My Grandma has Dementia. Dementia can make familiar things unfamiliar. Someone who once sent photos on WhatsApp without a second thought may slowly lose the steps, forget what an icon means, or freeze at a screen they've seen a thousand times. When the family isn't around, even sending a photograph to a daughter can turn into a frustrating, lonely moment.

Most voice assistants would just do it for you. That helps today, but it makes you a little more dependent tomorrow. SkillScalar takes the opposite approach. It TEACHES you. It sits beside you, looks at what you're looking at, and walks you through it. Patiently, in your own language, as many times as you need.

## What it does

You say what you want: *"I want to send a photo to my daughter on WhatsApp."*

SkillScalar looks at the window you've shared and speaks back, one small step at a time:

> "Open WhatsApp." *(you do it)* "Good. Now find your daughter's name. It's the second one in the list. Tap on it."

It checks the screen after every step before moving on. If you say "I can't find it," it rephrases, then points to a landmark, then gets more explicit. It never rushes, and it never makes you feel silly for asking twice.

- **Speaks your language.** Hindi, Bengali, Marathi, English, any mix of them and many many more.
- **Works on any task.** It reads the screen rather than relying on app-specific scripts, so emails, WhatsApp Web, ticket booking and more all work through the same loop.
- **Floats above everything.** A small always-on-top window shows the mic state and captions, even when you switch tabs or apps.
- **Looks out for you.** If a password, OTP or card number appears on screen, it pauses and warns you. If a task smells like a scam, it says so.
- **Gets you to independence.** At the end it recaps what you did and offers to let you try again with fewer hints.

## Try it

**Hosted version:** open [vercel](https://skillscalar.vercel.app) in **desktop Chrome** (or another Chromium browser such as Edge).

For the best experience:

1. Use **headphones** if you can. Laptop speakers can cause echo.
2. Set your browser zoom to **125–150%**. The model sees a fairly small version of your screen, and bigger text helps it read labels correctly.
3. Click **Start**, allow the microphone, and when asked, share a **single window** (not the whole screen).
4. Say what you'd like to learn, then follow along.

## Run it yourself

You'll need Docker and a free Gemini API key from [Google AI Studio](https://aistudio.google.com/).

```bash
git clone https://github.com/AdiCodes032/skillscalar
cd skillscalar
cp .env.example .env
# open .env and paste your key after GEMINI_API_KEY=
docker compose up --build
```

Then open **http://localhost:3000**.

**No key?** The app still starts and shows its full home screen. It will tell you a key is needed, and you can paste one into the field on the page. A pasted key lives in your browser's memory only. It isn't saved and goes nowhere except Google.

**Without Docker:**

```bash
npm install
npm run build
npm start
```

### Configuration

| Variable | Required | What it does |
|---|---|---|
| `GEMINI_API_KEY` | For live use | Your Gemini API key. Stays on the server and never reaches the browser. |
| `GEMINI_LIVE_MODEL` | No | Live model to use. Defaults to `gemini-3.8-live`. |

Copy `.env.example` to `.env` to set these. The `.env` file is gitignored on purpose.

> **Heads up:** microphone access and screen sharing only work on `https://` pages or `localhost`. If you open the app by IP address, the browser will block them.

## How it works

Three parts, deliberately simple:

1. **A tiny server** serves the app and hands out short-lived access tokens. Your real API key stays on the server. The browser only ever gets a token that expires quickly and works only with the Live API.
2. **The browser app** captures your microphone and your shared window, plays back the spoken replies, and shows captions in a floating Picture-in-Picture window.
3. **Gemini's Live API** receives your voice and a screen image about once per second. It hears you, looks at the screen, and answers out loud. The browser connects to Google directly, so the server never handles your audio or screen.

As the model teaches, it also calls three small tools (`report_step`, `request_help`, `complete_task`) so the interface can show progress, offer a family-help button, and wrap up with a recap.

The teaching personality, the one-step-at-a-time rule and the safety behaviour all live in one readable file: [`prompts/system.md`](prompts/system.md).

## Privacy

- Screen images and audio are streamed to Google's Gemini Live API only while a session is active.
- SkillScalar itself stores nothing: no accounts, no database, no recordings.
- You choose what's shared. Stopping the session or closing the window ends it.
- The hosted demo runs on a Gemini API key I provide. If you're sharing sensitive content, run it yourself with your own key, and check Google's current terms for how API data is handled.

## Known limitations

I'd rather be upfront about these:

- **Desktop Chrome only.** Browsers on phones can't capture other apps' screens, so a mobile version would need a native app. That's the next milestone.
- **Small text can be misread.** The model sees a downscaled frame, so tiny labels and unlabeled icons are the weak spot. Zooming in helps a lot.
- **It's a prototype.** Live API models are still evolving, and long sessions may occasionally need to reconnect.
- **The "Ask my family" button is a demo.** It shows the idea but doesn't send a real message yet.
- **Advanced dementia is out of reach.** Step-by-step guidance suits early to moderate stages and everyday digital hesitancy, but it isn't a substitute for a caregiver.

## What's next

- An Android version with a floating guide, since that's where most of these struggles actually happen.
- A real family notification when someone gets stuck.
- Highlighting the right button directly on the screen.
- Pilot testing with real older adults, tracking whether they need less help each time they repeat a task. That's the real measure of success.

## Built with

Gemini Live API (`gemini-3.8-live`), the Document Picture-in-Picture API, Web Audio, Node.js and Express, Vite, Docker.

Built for the Everyday Access track of the Scaler × Wispr Flow *India Runs on Voice* hackathon.

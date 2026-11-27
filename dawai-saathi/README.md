# Dawai Saathi

Dawai Saathi is a voice-first medicine companion for people in India. It helps a patient read a prescription, hear the schedule in Tamil, Hindi, or Indian English, keep a local copy of the plan, and get dose reminders.

## The problem it addresses

Prescription shorthand, small print, and unfamiliar medicine names can make it hard to remember what to take and when. Dawai Saathi turns information stated on a prescription into a large-text plan, reads that plan aloud, and offers reminders and voice questions grounded in the saved plan.

## Setup

Requirements: Node.js 18 or newer, npm, and a current Chrome browser for voice features.

1. Copy `.env.example` to `.env`.
2. Set `GEMINI_API_KEY` in `.env` to a Google Gemini API key. The key is read only by the Express server and is never sent to the browser.
3. Optionally change `GEMINI_MODEL`; it defaults to `gemini-3.8-flash` and is used for transcript parsing, prescription image parsing, voice Q&A, and the health check.
4. Install dependencies and start the app:

```sh
npm install
npm start
```

5. Open `http://localhost:3000` in Chrome and allow microphone access when prompted. Set `PORT` in `.env` if port 3000 is in use.

The server uses Google's `@google/generative-ai` SDK. Without a Gemini API key, the sample plan and local reminder UI still work; parsing and Q&A return a clear setup error. Visit `http://localhost:3000/api/health` to make a small Gemini test request and see the actual result or API error.

To list the models enabled for your API key that support content generation, run `npm run list-models` from the project folder. The script reads `GEMINI_API_KEY` from `.env` and prints model names only.

## Demo by voice

Choose Tamil, Hindi, or English. Saathi greets you in that language. Tap the large microphone and describe a medicine schedule, or upload a JPEG, PNG, or WebP prescription photo under 4 MB. You can also choose **Load sample prescription** to try Metformin 500 mg (1-0-1, before food), Amlodipine 5 mg (0-0-1), and Amoxicillin 500 mg (1-1-1, after food, for five days) without an API call.

Saathi reads the plan back and listens for yes or no. Save the plan to enable daily reminders. Use **Demo: trigger next reminder now** to show the full-screen reminder immediately. Confirm by voice or with the buttons. Select **Ask Saathi a question** and ask about a dose in your saved plan.

## Safety design

The parser returns only a validated plan with per-item confidence and a review flag. Unclear details are marked for review; check uncertain details with a doctor or pharmacist. Q&A receives only the saved plan, uses a short-answer limit, and is instructed not to alter doses or recommend medicines. Missed-dose questions receive generic safe guidance; questions outside the plan are referred to a doctor or pharmacist. Plans and dose logs are stored in this browser's local storage. This tool does not diagnose, prescribe, or replace a clinician. Reminders are browser timers and require the app to remain open; they are not a substitute for a medical alarm system.

## Built with Wispr Flow

I dictated the prompts for this app by voice using Wispr Flow. I dictated bug reports by voice using Wispr Flow while checking the implementation. I dictated this README by voice using Wispr Flow.

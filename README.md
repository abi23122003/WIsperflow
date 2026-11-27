# WIsperflow — Dawai Saathi

This monorepo hosts **Dawai Saathi**, a voice-first medicine companion for patients in India. It reads prescriptions by voice or photo, speaks the schedule in Tamil, Hindi, or English, keeps a local plan, and gives hands-free dose reminders and Q&A.

## Repository layout

```
WIsperflow/
└── dawai-saathi/   ← the app lives here
    ├── server.js        Express + Gemini API backend
    ├── public/
    │   ├── index.html
    │   ├── app.js       Voice-first frontend
    │   └── style.css
    ├── .env.example
    └── package.json
```

## Quick start

```sh
# 1. Enter the project folder
cd dawai-saathi

# 2. Install dependencies
npm install

# 3. Create your local env file
copy .env.example .env       # Windows
# cp .env.example .env       # macOS / Linux

# 4. Add your Gemini API key to .env
#    GEMINI_API_KEY=AIza...

# 5. Start the server
npm start
```

Open **http://localhost:3000** in Chrome and allow microphone access when prompted.

## Requirements

- Node.js 18 or newer
- npm
- A current Chrome browser (Web Speech API for voice input/output)
- A [Google Gemini API key](https://aistudio.google.com/app/apikey)

## Voice demo (hands-free flow)

1. Choose **Tamil**, **Hindi**, or **English**.
2. Tap the microphone and describe your prescription, or upload a JPEG/PNG/WebP photo.
3. Saathi reads the plan back. Say **yes** — the plan is saved automatically, Saathi says *"Plan saved"* then *"You can ask me a question now"*, and starts listening.
4. Ask a question about your dose. After each answer Saathi listens again for a follow-up. Say **stop / bas / nirutthu** or stay silent for 8 seconds to end.
5. Say **reminder / yaad dilao / ninaivoottu** at any time to trigger the demo reminder.

## Safety note

Saathi repeats your prescription. It is not a doctor. Check any item marked *"Please confirm"* with your doctor or pharmacist.

## Built with Wispr Flow

The prompts, bug reports, and this README were dictated by voice using Wispr Flow.

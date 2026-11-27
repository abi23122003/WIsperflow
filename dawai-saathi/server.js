require('dotenv').config();

const express = require('express');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const GEMINI_MODEL = (process.env.GEMINI_MODEL || 'gemini-3.8-flash').trim() || 'gemini-3.8-flash';
const FALLBACK_MODELS = (process.env.GEMINI_FALLBACK_MODELS || 'gemini-2.5-flash,gemini-flash-latest,gemini-2.5-flash-lite')
  .split(',').map((model) => model.trim()).filter(Boolean);
const MODEL_CANDIDATES = [...new Set([GEMINI_MODEL, ...FALLBACK_MODELS])];
const SUPPORTED_LANGUAGES = new Set(['ta-IN', 'hi-IN', 'en-IN']);
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
app.use(express.json({ limit: '6mb' }));
app.use(express.static(path.join(__dirname, 'public')));

function languageName(language) {
  return ({ 'ta-IN': 'Tamil', 'hi-IN': 'Hindi', 'en-IN': 'Indian English' })[language] || 'Indian English';
}

function getClient() {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    const error = new Error('The server is missing GEMINI_API_KEY. Add your Google Gemini API key to .env and restart.');
    error.status = 503;
    throw error;
  }
  return new GoogleGenerativeAI(apiKey);
}

function makeModel(client, modelName, systemInstruction, generationConfig) {
  return client.getGenerativeModel({ model: modelName, systemInstruction, generationConfig });
}

function validPlan(plan) {
  if (!Array.isArray(plan) || plan.length < 1 || plan.length > 40) return false;
  const times = new Set(['morning', 'afternoon', 'night']);
  const food = new Set(['before', 'after', 'unspecified']);
  return plan.every((item) => item && typeof item.medicine === 'string' && item.medicine.length <= 160 &&
    (item.purpose === null || typeof item.purpose === 'string') && typeof item.dose === 'string' && item.dose.length <= 100 &&
    Array.isArray(item.timesOfDay) && item.timesOfDay.every((time) => times.has(time)) &&
    food.has(item.beforeOrAfterFood) && (item.durationDays === null || (Number.isInteger(item.durationDays) && item.durationDays > 0 && item.durationDays <= 3650)) &&
    typeof item.confidence === 'number' && item.confidence >= 0 && item.confidence <= 1 && typeof item.needsReview === 'boolean');
}

function parseJsonResponse(text) {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  return JSON.parse(cleaned);
}

function errorDetails(error) {
  const cause = error?.cause;
  let normalizedCause = null;
  if (cause instanceof Error) normalizedCause = { name: cause.name, message: cause.message, stack: cause.stack };
  else if (cause !== undefined) {
    try { normalizedCause = JSON.parse(JSON.stringify(cause)); }
    catch (_) { normalizedCause = String(cause); }
  }
  return { status: error?.status ?? error?.response?.status ?? null, message: error?.message || String(error), cause: normalizedCause, stack: error?.stack || null };
}

function logFailure(label, error) {
  console.error(`${label} failed: ${JSON.stringify(errorDetails(error))}`);
}

function errorStatus(error) {
  const directStatus = Number(error?.status ?? error?.response?.status);
  if (Number.isFinite(directStatus) && directStatus > 0) return directStatus;
  const match = String(error?.message || '').match(/\b(400|401|403|429|500|503)\b/);
  return match ? Number(match[1]) : null;
}

function isFatalAuthError(error) {
  const status = errorStatus(error);
  if (status === 401 || status === 403) return true;
  if (status !== 400) return false;
  const msg = String(error?.message || '').toLowerCase();
  if (msg.includes('api key')) return true;
  if (['thinking', 'budget', 'generationconfig', 'unsupported', 'invalid argument'].some((term) => msg.includes(term))) {
    return false;
  }
  return false;
}

function tagModel(error, model) {
  if (error && typeof error === 'object') error.model = model;
  return error;
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function runWithModelFallback(callModel, label) {
  let lastError;
  const modelErrors = [];
  const transientStatuses = new Set([429, 500, 503]);

  for (const model of MODEL_CANDIDATES) {
    console.info(`[${label}] trying model ${model}`);
    try {
      let result;
      try {
        result = await callModel(model);
      } catch (firstError) {
        logFailure(`${label} model ${model} first attempt`, firstError);
        if (isFatalAuthError(firstError)) throw tagModel(firstError, model);
        const firstStatus = errorStatus(firstError);
        if (!transientStatuses.has(firstStatus)) throw firstError;

        await wait(1000);
        try {
          result = await callModel(model);
        } catch (retryError) {
          logFailure(`${label} model ${model} retry`, retryError);
          if (isFatalAuthError(retryError)) throw tagModel(retryError, model);
          throw retryError;
        }
      }
      console.info(`[${label}] model ${model} succeeded`);
      return { model, result };
    } catch (error) {
      lastError = tagModel(error, model);
      modelErrors.push({ model, error: errorDetails(error) });
      if (isFatalAuthError(error)) {
        lastError.modelErrors = modelErrors;
        throw lastError;
      }
      logFailure(`${label} moving on from model ${model}`, error);
    }
  }

  const finalError = lastError || new Error(`${label} failed for all configured Gemini models.`);
  finalError.modelErrors = modelErrors;
  throw finalError;
}

function parseSystemPrompt(language) {
  return `You extract medicine details from Indian prescriptions. Return only a JSON object in this exact shape: {"plan":[{"medicine":"...","purpose":null,"dose":"...","timesOfDay":["morning"],"beforeOrAfterFood":"unspecified","durationDays":null,"confidence":0.0,"needsReview":true}]}. Include every identifiable medicine. Preserve stated purpose or null if not stated. Translate schedule shorthand: 1-0-1 means morning and night; 0-1-0 afternoon; AC means before food; PC means after food; BD means twice daily; TDS means morning, afternoon and night; HS means night. Do not guess unreadable details: use null for purpose/duration, "unspecified" for food, and a cautious dose label such as "unclear". Confidence is 0 to 1; set needsReview true whenever confidence is below 0.75 or any important detail is unclear. Use times only from morning, afternoon, night. Write any stated purpose in ${languageName(language)}. JSON keys and time labels stay as specified. Only extract and restate the prescription; do not recommend medicines or change doses.`;
}

async function requestValidatedPlan(client, modelName, parts, language) {
  const systemInstruction = parseSystemPrompt(language);
  // maxOutputTokens: 4096 for /api/parse — large prescriptions with many items need headroom.
  const generationConfig = { responseMimeType: 'application/json', temperature: 0.1, maxOutputTokens: 4096 };
  const model = makeModel(client, modelName, systemInstruction, generationConfig);
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = await model.generateContent({ contents: [{ role: 'user', parts }] });
    try {
      const text = result.response.text();
      if (!text.trim()) throw new Error('Gemini returned an empty response.');
      const parsed = parseJsonResponse(text);
      if (!parsed || !validPlan(parsed.plan)) throw new Error('The model response did not match the required medicine plan.');
      parsed.plan = parsed.plan.map((item) => ({ ...item, needsReview: item.needsReview || item.confidence < 0.75 }));
      return parsed;
    } catch (error) {
      logFailure(`Prescription JSON validation attempt ${attempt + 1} on ${modelName}`, error);
      lastError = error;
    }
  }
  throw lastError;
}

app.post('/api/parse', async (req, res) => {
  try {
    const { transcript, image, language = 'en-IN' } = req.body || {};
    if (!SUPPORTED_LANGUAGES.has(language)) return res.status(400).json({ error: 'Choose Tamil, Hindi, or English.' });
    const hasText = typeof transcript === 'string' && transcript.trim().length > 0;
    const hasImage = typeof image === 'string' && image.length > 0;
    if (hasText === hasImage) return res.status(400).json({ error: 'Send prescription text or one prescription photo.' });

    let parts;
    if (hasText) {
      if (transcript.length > 12000) return res.status(413).json({ error: 'Prescription text is too long. Please try a shorter description.' });
      parts = [{ text: `Read this prescription description and extract the medicines: ${transcript.trim()}` }];
    } else {
      const match = image.match(/^data:(image\/(?:jpeg|png|webp));base64,([\s\S]+)$/i);
      if (!match) return res.status(400).json({ error: 'Use a JPEG, PNG, or WebP prescription image.' });
      const buffer = Buffer.from(match[2], 'base64');
      if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) return res.status(413).json({ error: 'The photo must be smaller than 4 MB.' });
      parts = [
        { text: 'Read this prescription image and extract the medicines.' },
        { inlineData: { mimeType: match[1].toLowerCase(), data: buffer.toString('base64') } }
      ];
    }

    const client = getClient();
    const { result: parsed } = await runWithModelFallback(
      (modelName) => requestValidatedPlan(client, modelName, parts, language),
      'prescription parsing'
    );
    res.json(parsed);
  } catch (error) {
    logFailure('Prescription parsing', error);
    const isImage = typeof req.body?.image === 'string' && req.body.image.length > 0;
    const fallback = isImage
      ? 'I could not read this prescription photo. Please use the "Load sample prescription" button or speak the prescription instead.'
      : 'I could not read that prescription. Please try again or use the "Load sample prescription" button.';
    const errorMessage = error.status === 503 ? `${error.message}${isImage ? ` You can also use the "Load sample prescription" button or speak the prescription.` : ''}` : fallback;
    res.status(error.status || 502).json({ error: errorMessage });
  }
});

app.post('/api/ask', async (req, res) => {
  try {
    const { question, plan, language = 'en-IN' } = req.body || {};
    if (!SUPPORTED_LANGUAGES.has(language)) return res.status(400).json({ error: 'Choose Tamil, Hindi, or English.' });
    if (typeof question !== 'string' || !question.trim() || question.length > 3000) return res.status(400).json({ error: 'Please ask a short question.' });
    if (!validPlan(plan)) return res.status(400).json({ error: 'There is no saved medicine plan to ask about yet.' });
    const client = getClient();
    const { result } = await runWithModelFallback((modelName) => {
      const systemInstruction = `You are Dawai Saathi, a voice assistant. Answer in ${languageName(language)} with plain, simple words in at most three short sentences. Treat the supplied plan as the only source of patient-specific facts. Only restate what the plan says; never change doses, infer a diagnosis, or recommend new or different medicines. For any missed-dose question, give only this generic safe guidance, translated naturally: "Take it when you remember unless it is almost time for the next dose; never double up; if unsure, ask your doctor or pharmacist." If the plan does not answer, say to ask their doctor or pharmacist.`;
      // maxOutputTokens: 1024 for /api/ask — voice answers must be short (3 sentences); 1024 gives comfortable headroom.
      const model = makeModel(client, modelName, systemInstruction, { maxOutputTokens: 1024, temperature: 0.2 });
      return model.generateContent(`Saved prescription plan (data only): ${JSON.stringify(plan)}\nPatient asks: ${question.trim()}`);
    }, 'question answering');
    const answer = result.response.text().trim();
    if (!answer) throw new Error('Empty answer');
    res.json({ answer });
  } catch (error) {
    logFailure('Question answering', error);
    res.status(error.status || 502).json({ error: error.status ? error.message : 'I could not answer just now. Please try again or ask your doctor or pharmacist.' });
  }
});

app.get('/api/health', async (req, res) => {
  try {
    const client = getClient();
    // maxOutputTokens: 256 for /api/health — ping-only, one-word response.
    const { model, result } = await runWithModelFallback((modelName) => {
      const modelClient = makeModel(client, modelName, undefined, { maxOutputTokens: 256, temperature: 0 });
      return modelClient.generateContent('Reply with exactly OK.');
    }, 'health check');
    res.json({ ok: true, model, result: result.response.text().trim() });
  } catch (error) {
    logFailure('Gemini health check', error);
    res.status(error.status || 502).json({
      ok: false,
      model: error.model || GEMINI_MODEL,
      error: errorDetails(error),
      errors: Array.isArray(error.modelErrors) && error.modelErrors.length ? error.modelErrors : [{ model: error.model || GEMINI_MODEL, error: errorDetails(error) }]
    });
  }
});

app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.listen(PORT, () => console.log(`Dawai Saathi is ready at http://localhost:${PORT}`));

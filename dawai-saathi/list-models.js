require('dotenv').config();

async function main() {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is missing. Add your Google Gemini API key to .env and try again.');
  }

  const endpoint = new URL('https://generativelanguage.googleapis.com/v1beta/models');
  endpoint.searchParams.set('key', apiKey);
  const response = await fetch(endpoint);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload.error?.message || `Gemini ListModels failed with HTTP ${response.status}.`;
    throw new Error(message);
  }

  const models = Array.isArray(payload.models) ? payload.models : [];
  const supported = models
    .filter((model) => Array.isArray(model.supportedGenerationMethods) && model.supportedGenerationMethods.includes('generateContent'))
    .map((model) => model.name)
    .filter((name) => typeof name === 'string')
    .sort((a, b) => a.localeCompare(b));

  if (supported.length === 0) {
    console.log('No models supporting generateContent were returned for this API key.');
    return;
  }
  for (const name of supported) console.log(name);
}

main().catch((error) => {
  console.error(`Could not list Gemini models: ${error.message}`);
  process.exitCode = 1;
});

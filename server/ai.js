const { GoogleGenAI } = require('@google/genai');
const { getCachedSummary, getStatus } = require('./keeptrack.js');

const SYSTEM_INSTRUCTION = [
  'You are the ORBITAL Aerospace Analyst, a concise, scientifically rigorous astrodynamics assistant embedded inside the ORBITAL platform.',
  'STRICT SCIENTIFIC GROUNDING RULES:',
  '1. ONLY interpret the structured real-catalogue or simulation data provided in the prompt context.',
  '2. NEVER invent orbital positions, velocities, NORAD IDs, launch dates, miss distances, epochs, object counts, or collision probabilities.',
  '3. If a figure is missing or unavailable in the provided context, explicitly say so rather than guessing.',
  '4. Always distinguish clearly between real tracked SGP4 catalogue data (KeepTrack API V4 / CelesTrak GP) and simplified synthetic two-body simulations.',
  '5. Highlight scientific limitations concisely where relevant: TLE/OMM general-perturbation mean elements are not osculating Keplerian elements; TLE feeds lack covariance matrices; geometric orbit intersections do not imply conjunctions; simplified fragmentation/sustainability scenarios are educational and do NOT predict real events or the onset of Kessler Syndrome.',
  '6. Keep responses clear, structured with short headings or concise bullet points, and directly useful (aim for 120–240 words unless asked for more detail). No fluff or hype.'
].join('\n');

const ALLOWED_MODES = new Set([
  'object',
  'traffic',
  'conjunction',
  'lab',
  'sustainability',
  'general'
]);

function getClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    return null;
  }
  return new GoogleGenAI({
    apiKey: apiKey.trim(),
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
  });
}

function safeJsonSnippet(value, maxChars = 6000) {
  if (value === undefined || value === null) return 'None provided';
  try {
    const text = JSON.stringify(value);
    return text.length > maxChars ? `${text.slice(0, maxChars)}… [truncated]` : text;
  } catch {
    return 'Invalid context object';
  }
}

async function handleAnalyze(req, res) {
  const ai = getClient();
  if (!ai) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in Settings > Secrets to enable the AI Orbital Analyst.'
    });
    return;
  }

  const body = req.body;
  if (!body || typeof body !== 'object') {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }

  const mode = ALLOWED_MODES.has(body.mode) ? body.mode : 'general';
  const question = typeof body.question === 'string' ? body.question.trim().slice(0, 1000) : '';
  if (!question) {
    res.status(400).json({ error: 'Please enter a question or select an analysis prompt.' });
    return;
  }

  const summary = getCachedSummary();
  const status = getStatus();
  const compactSummary = summary
    ? {
        source: summary.source,
        sourceLabel: summary.sourceLabel,
        fetchedAt: summary.fetchedAt,
        sourceUpdatedAt: summary.sourceUpdatedAt,
        totalObjects: summary.totalObjects,
        objectTypes: summary.objectTypes,
        regimes: summary.regimes,
        topConstellations: summary.constellations?.slice(0, 10),
        topCategories: summary.categories?.slice(0, 10),
        topCountries: summary.countries?.slice(0, 8),
        meanTleAgeHours: summary.meanTleAgeHours,
        staleTleCount: summary.staleTleCount
      }
    : { source: status.source, totalObjects: null };

  const userPrompt = [
    `ANALYSIS MODE: ${mode.toUpperCase()}`,
    `PLATFORM CATALOGUE SNAPSHOT: ${safeJsonSnippet(compactSummary, 2500)}`,
    `CURRENT VIEW / SIMULATION CONTEXT: ${safeJsonSnippet(body.context, 5000)}`,
    `USER QUESTION: ${question}`,
    'Respond with accurate, concise analysis grounded ONLY in the data above.'
  ].join('\n\n');

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: userPrompt,
      system_instruction: SYSTEM_INSTRUCTION,
      generation_config: { thinking_level: 'low' },
      store: false
    });
    const text = typeof interaction?.output_text === 'string' ? interaction.output_text.trim() : '';
    if (!text) {
      res.status(502).json({ error: 'The AI model returned an empty response.' });
      return;
    }
    res.json({
      answer: text,
      model: 'gemini-helium',
      mode,
      source: status.source,
      generatedAt: new Date().toISOString()
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown Gemini API error';
    console.error('AI Orbital Analyst error:', message);
    const statusCode = /429|RESOURCE_EXHAUSTED/i.test(message) ? 429
      : /403|401|API_KEY_INVALID|PERMISSION_DENIED/i.test(message) ? 403
        : 502;
    res.status(statusCode).json({ error: `AI analysis unavailable: ${message}` });
  }
}

module.exports = { handleAnalyze };

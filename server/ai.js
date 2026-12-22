const { GoogleGenAI } = require('@google/genai');
const { getCachedSummary, getStatus } = require('./keeptrack.js');

const SYSTEM_INSTRUCTION = [
  'You are the ORBITAL Aerospace Analyst, a concise, scientifically rigorous astrodynamics assistant embedded inside the ORBITAL platform.',
  'STRICT SCIENTIFIC GROUNDING RULES:',
  '1. ONLY interpret the structured real-catalogue or simulation data provided in the prompt context.',
  '2. NEVER invent orbital positions, velocities, NORAD/catalogue IDs, launch dates, miss distances, epochs, object counts, covariance matrices, or collision probabilities.',
  '3. If a figure is missing or unavailable in the provided context, explicitly say so rather than guessing.',
  '4. Always distinguish clearly between:',
  '   - Live/cached tracked SGP4 catalogue data (KeepTrack API V4 / CelesTrak GP)',
  '   - Provider-reported conjunction screening (SOCRATES)',
  '   - Locally computed geometric closest-approach estimates',
  '   - Simplified synthetic two-body experiments',
  '5. Never present a geometric closest approach as a verified collision probability (Pc), and never claim to provide flight-dynamics certification or exact physical satellite positions.',
  '6. Highlight scientific limitations concisely where relevant: TLE/OMM general-perturbation mean elements are not osculating Keplerian elements; TLE feeds lack covariance; simplified fragmentation/sustainability models are educational only.',
  '7. Keep responses clear, structured with short headings or concise bullet points (aim for 120–240 words unless asked for more detail). No fluff or hype.'
].join('\n');

// Explicitly accepted modes matching all frontend modules + legacy aliases
const ALLOWED_MODES = new Set([
  'visualiser',
  'traffic',
  'trajectory',
  'object',
  'conjunction',
  'lab',
  'sustainability',
  'general'
]);

const MODE_GUIDANCE = {
  visualiser: 'Focus on the selected/visible orbital population, element freshness, SGP4 estimation limits, and regime distribution.',
  object: 'Focus on the selected catalogued object, its orbital parameters, regime, element epoch age, and metadata limitations.',
  traffic: 'Focus on orbital shell density, constellation share, debris/rocket body counts, and distinguishing SOCRATES reported events from local geometric screening.',
  conjunction: 'Focus on close-approach geometry, relative velocity, element epoch ages, and why geometric separation alone is not covariance-backed collision probability.',
  trajectory: 'Focus on the idealised two-body impulsive maneuver, periapsis/apoapsis/inclination effects, and omitted perturbations (J2, drag, SRP, third-body).',
  lab: 'Focus on the two-body educational sandbox scenario and explicitly disclose model assumptions.',
  sustainability: 'Focus on qualitative mitigation levers and clarify that illustrative indices are not certified multi-decade forecasts.',
  general: 'Provide a concise grounded overview of the current platform context.'
};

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
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }

  // Validate mode explicitly — never silently downgrade specialized modes
  const rawMode = body.mode === undefined || body.mode === null ? 'general' : String(body.mode).trim().toLowerCase();
  if (!ALLOWED_MODES.has(rawMode)) {
    res.status(400).json({
      error: `Unsupported analysis mode "${rawMode}". Accepted modes: ${Array.from(ALLOWED_MODES).join(', ')}.`
    });
    return;
  }
  const mode = rawMode;

  const question = typeof body.question === 'string' ? body.question.trim().slice(0, 1000) : '';
  if (!question) {
    res.status(400).json({ error: 'Please enter a question or select an analysis prompt.' });
    return;
  }

  const ai = getClient();
  if (!ai) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in your host environment variables (AI Studio Settings > Secrets, Vercel Project Settings > Environment Variables, or your Node host) and redeploy to enable the AI Orbital Analyst.',
      mode
    });
    return;
  }

  const summary = getCachedSummary();
  const status = getStatus();
  const compactSummary = summary
    ? {
        source: summary.source,
        sourceLabel: summary.sourceLabel,
        cacheState: status.cacheHit ? 'cached' : 'fresh',
        fetchedAt: summary.fetchedAt,
        sourceUpdatedAt: summary.sourceUpdatedAt,
        totalObjects: summary.totalObjects,
        objectTypes: summary.objectTypes,
        regimes: summary.regimes,
        topConstellations: summary.constellations?.slice(0, 10),
        topCategories: summary.categories?.slice(0, 10),
        topCountries: summary.countries?.slice(0, 8),
        meanTleAgeHours: summary.meanTleAgeHours,
        medianTleAgeHours: summary.medianTleAgeHours,
        staleTleCount: summary.staleTleCount,
        legacyTleCount: summary.legacyTleCount,
        accounting: summary.accounting
          ? {
              rawReturned: summary.accounting.rawReturned,
              usableElements: summary.accounting.usableElements,
              duplicatesRemoved: summary.accounting.duplicatesRemoved,
              missingOrInvalidElements: summary.accounting.missingOrInvalidElements
            }
          : null
      }
    : { source: status.source, totalObjects: null };

  const userPrompt = [
    `ANALYSIS MODE: ${mode.toUpperCase()}`,
    `MODE FOCUS: ${MODE_GUIDANCE[mode] || MODE_GUIDANCE.general}`,
    `PLATFORM CATALOGUE SNAPSHOT: ${safeJsonSnippet(compactSummary, 2800)}`,
    `CURRENT VIEW / SIMULATION CONTEXT: ${safeJsonSnippet(body.context, 5500)}`,
    `USER QUESTION: ${question}`,
    'Respond with accurate, concise analysis grounded ONLY in the data above.'
  ].join('\n\n');

  try {
    let timeoutId;
    const timeoutPromise = new Promise((_, reject) => {
      timeoutId = setTimeout(() => reject(new Error('Upstream AI request timeout')), 30000);
    });
    let interaction;
    try {
      interaction = await Promise.race([
        ai.interactions.create({
          model: 'gemini-helium',
          input: userPrompt,
          system_instruction: SYSTEM_INSTRUCTION,
          generation_config: { thinking_level: 'low' },
          store: false
        }),
        timeoutPromise
      ]);
    } finally {
      clearTimeout(timeoutId);
    }
    const text = typeof interaction?.output_text === 'string' ? interaction.output_text.trim() : '';
    if (!text) {
      res.status(502).json({ error: 'The AI model returned an empty response. Please try again.' });
      return;
    }
    res.json({
      answer: text,
      model: 'gemini-helium',
      mode,
      source: status.source,
      dataState: status.cacheHit ? 'cached' : 'live',
      catalogueFetchedAt: status.fetchedAt,
      generatedAt: new Date().toISOString()
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown upstream AI error';
    console.error('AI Orbital Analyst error:', message);
    const statusCode = /429|RESOURCE_EXHAUSTED/i.test(message) ? 429
      : /403|401|API_KEY_INVALID|PERMISSION_DENIED/i.test(message) ? 403
        : /timeout|abort/i.test(message) ? 504
          : 502;
    const clientMsg = statusCode === 429
      ? 'AI rate limit reached upstream. Please wait briefly and try again.'
      : statusCode === 403
        ? 'AI API key was rejected or lacks permission. Verify GEMINI_API_KEY in server secrets.'
        : statusCode === 504
          ? 'AI request timed out. Please try a shorter question.'
          : 'AI analysis is temporarily unavailable.';
    res.status(statusCode).json({ error: clientMsg, mode });
  }
}

module.exports = { handleAnalyze, ALLOWED_MODES };

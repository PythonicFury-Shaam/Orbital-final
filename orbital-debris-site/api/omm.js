const CELESTRAK_STATIONS_URL = 'https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=json';

module.exports = async function handler(request, response) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=3600, stale-if-error=86400');

  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    response.statusCode = 405;
    response.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }

  try {
    const upstream = await fetch(CELESTRAK_STATIONS_URL, {
      cache: 'no-store',
      signal: AbortSignal.timeout(8000)
    });
    if (!upstream.ok) throw new Error(`CelesTrak returned HTTP ${upstream.status}`);

    const records = await upstream.json();
    if (!Array.isArray(records) || records.length === 0) {
      throw new Error('CelesTrak returned an empty or invalid station OMM JSON feed');
    }

    response.setHeader('X-Orbital-Source-Fetched-At', new Date().toISOString());
    response.setHeader('X-Orbital-Data-Format', 'OMM JSON');
    response.statusCode = 200;
    response.end(JSON.stringify(records));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown upstream error';
    console.error('CelesTrak station OMM request failed:', message);
    response.setHeader('Cache-Control', 'no-store');
    response.statusCode = 502;
    response.end(JSON.stringify({ error: `CelesTrak station OMM feed unavailable: ${message}` }));
  }
};

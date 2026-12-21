const CELESTRAK_STATIONS_URL = 'https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=tle';

module.exports = async function handler(request, response) {
  response.setHeader('Content-Type', 'text/plain; charset=utf-8');
  response.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=3600, stale-if-error=86400');

  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    response.statusCode = 405;
    response.end('Method not allowed');
    return;
  }

  try {
    const upstream = await fetch(CELESTRAK_STATIONS_URL, {
      cache: 'no-store',
      signal: AbortSignal.timeout(10000)
    });
    if (!upstream.ok) throw new Error(`CelesTrak returned HTTP ${upstream.status}`);

    const tleText = await upstream.text();
    if (!tleText.trim()) throw new Error('CelesTrak returned an empty station TLE feed');

    response.setHeader('X-Orbital-Source-Fetched-At', new Date().toISOString());
    response.statusCode = 200;
    response.end(tleText);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown upstream error';
    console.error('CelesTrak station feed request failed:', message);
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.statusCode = 502;
    response.end(JSON.stringify({ error: `CelesTrak station feed unavailable: ${message}` }));
  }
};

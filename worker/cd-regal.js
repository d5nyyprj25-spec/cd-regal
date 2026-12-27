// CD-Regal: Online-Abgleich pro Spotify-Konto und geteilte Regale.
// Braucht eine KV-Bindung mit dem Variablennamen REGAL.
//   GET  /               eigene Angaben lesen
//   PUT  /               eigene Angaben speichern
//   PUT  /share?neu=1    Teilen einschalten, liefert den Schlüssel für den Link
//   PUT  /share          geteilte Albumliste erneuern (404, wenn Teilen aus ist)
//   DELETE /share        Teilen abschalten, der Link ist danach ungültig
//   GET  /shared/<T>     geteiltes Regal ansehen, ohne Anmeldung
const ORIGIN = 'https://d5nyyprj25-spec.github.io';
const MAX_OWN = 200_000;
const MAX_SHELF = 2_000_000;
const cors = {
  'Access-Control-Allow-Origin': ORIGIN,
  'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};
const reply = (body, status = 200) =>
  new Response(body, { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const fail = (status, error) => reply(JSON.stringify({ error }), status);

async function jsonBody(request, max) {
  const text = await request.text();
  if (text.length > max) return { error: fail(413, 'zu gross') };
  try { return { text, data: JSON.parse(text) }; } catch { return { error: fail(400, 'kein JSON') }; }
}

// Fragt Spotify, wem die Anmeldung gehört, und merkt sich die Antwort höchstens eine Stunde.
// So lange gilt eine Anmeldung. Gespeichert wird nur ihr Hash, nie die Anmeldung selbst.
const known = new Map();
async function whoIs(auth, env) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(auth));
  const key = 't:' + [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
  const hit = known.get(key);
  if (hit && hit.until > Date.now()) return { id: hit.id };
  const stored = await env.REGAL.get(key);
  if (stored) return { id: stored };
  const me = await fetch('https://api.spotify.com/v1/me', { headers: { Authorization: auth } });
  if (me.status === 429 || me.status >= 500) return { error: fail(503, 'Spotify antwortet gerade nicht') };
  if (!me.ok) return { error: fail(401, 'Spotify-Anmeldung ungueltig') };
  const { id } = await me.json();
  if (known.size > 100) known.clear();
  known.set(key, { id, until: Date.now() + 3600_000 });
  // Ist das Schreibkontingent erschöpft, geht es ohne Merken weiter
  try { await env.REGAL.put(key, id, { expirationTtl: 3600 }); } catch (e) { console.error(e); }
  return { id };
}

async function share(request, env, id, url) {
  const key = 'share:' + id;
  let token = await env.REGAL.get(key);
  if (request.method === 'DELETE') {
    if (token) await env.REGAL.delete('s:' + token);
    await env.REGAL.delete(key);
    return reply('{"ok":true}');
  }
  if (request.method !== 'PUT') return fail(405, 'nicht erlaubt');
  const { error, text, data } = await jsonBody(request, MAX_SHELF);
  if (error) return error;
  if (!data || !Array.isArray(data.albums)) return fail(400, 'ungueltig');
  if (!token) {
    if (!url.searchParams.has('neu')) return fail(404, 'Teilen ist aus');
    token = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
    await env.REGAL.put(key, token);
  }
  await env.REGAL.put('s:' + token, text);
  return reply(JSON.stringify({ token }));
}

async function handle(request, env) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  const url = new URL(request.url);

  const token = url.pathname.match(/^\/shared\/([0-9a-f]{32})$/)?.[1];
  if (token) {
    if (request.method !== 'GET') return fail(405, 'nicht erlaubt');
    const shelf = await env.REGAL.get('s:' + token);
    return shelf ? reply(shelf) : fail(404, 'Link nicht aktiv');
  }

  const auth = request.headers.get('Authorization');
  if (!auth) return fail(401, 'nicht angemeldet');
  const { id, error } = await whoIs(auth, env);
  if (error) return error;

  // Optional: Variable ALLOWED = Spotify-Benutzernamen, mit Komma getrennt
  if (env.ALLOWED && !env.ALLOWED.split(',').map(x => x.trim()).includes(id)) return fail(403, 'nicht freigeschaltet');

  if (url.pathname === '/share') return share(request, env, id, url);

  const key = 'u:' + id;
  if (request.method === 'GET') return reply((await env.REGAL.get(key)) || '{}');
  if (request.method === 'PUT') {
    const { error, text } = await jsonBody(request, MAX_OWN);
    if (error) return error;
    await env.REGAL.put(key, text);
    return reply('{"ok":true}');
  }
  return fail(405, 'nicht erlaubt');
}

export default {
  async fetch(request, env) {
    try { return await handle(request, env); } catch (e) { console.error(e); return fail(500, 'Interner Fehler'); }
  },
};

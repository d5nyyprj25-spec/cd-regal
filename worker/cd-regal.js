// CD-Regal: Online-Abgleich pro Spotify-Konto und geteilte Regale.
// Anmeldung: Spotify-Zugang oder ein Code, der zu einem Spotify-Konto gehört.
// Braucht eine KV-Bindung mit dem Variablennamen REGAL.
//   GET  /               eigene Angaben lesen
//   PUT  /               eigene Angaben speichern
//   GET  /library?sum=…  Albumliste lesen, damit Geräte ohne Spotify-Anmeldung das Regal zeigen ({"same":true}, wenn unverändert)
//   PUT  /library?sum=…  Albumliste speichern
//   POST /code           Code erstellen. Antwortet Spotify nicht, gehört der Code vorerst zu keinem Konto ({"open":true})
//   POST /code/link      so einen Code später mit dem Spotify-Zugang {token} verknüpfen, {data} sind die zusammengeführten Angaben
//   POST /code/check     gehört der Spotify-Zugang {token} zum selben Konto wie der Code?
//   DELETE /code         diesen Code ungültig machen
//   GET  /barcode/<Zahl>  Künstler, Titel, Cover und Songs von Discogs. Braucht das Secret DISCOGS (persönlicher Zugangsschlüssel)
//   PUT  /share?neu=1    Teilen einschalten, liefert den Schlüssel für den Link
//   PUT  /share          geteilte Albumliste erneuern (404, wenn Teilen aus ist)
//   DELETE /share        Teilen abschalten, der Link ist danach ungültig
//   GET  /shared/<T>     geteiltes Regal ansehen, ohne Anmeldung
const ORIGIN = 'https://d5nyyprj25-spec.github.io';
const MAX_OWN = 200_000;
const MAX_SHELF = 2_000_000;
const MAX_LIBRARY = 10_000_000;
const MAX_OPEN = 20; // Codes ohne Spotify-Konto pro Tag, damit Fremde den Speicher nicht füllen
const isOpen = id => id.startsWith('c:'); // Konto, das es nur über einen Code gibt
const cors = {
  'Access-Control-Allow-Origin': ORIGIN,
  'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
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

const hash = async text =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('');

// Codes sind zufällig (120 Bit). Gespeichert wird nur ihr Hash und zu welchem Konto er gehört.
const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const codeIn = auth => auth.match(/^Bearer ([0-9A-HJKMNP-TV-Z]{24})$/)?.[1];

async function codes(request, env, id, code, pathname) {
  if (request.method === 'DELETE' && code) {
    await env.REGAL.delete('k:' + await hash(code));
    return reply('{"ok":true}');
  }
  if (request.method !== 'POST') return fail(405, 'nicht erlaubt');
  if (pathname === '/code/check') {
    const { error, data } = await jsonBody(request, 10_000);
    if (error) return error;
    const other = await whoIs('Bearer ' + String(data?.token || ''), env);
    return other.error || reply(JSON.stringify({ same: other.id === id, open: isOpen(id) }));
  }
  if (pathname === '/code/link') {
    if (!code) return fail(403, 'nur mit Code');
    const { error, data } = await jsonBody(request, MAX_OWN * 2);
    if (error) return error;
    if (typeof data?.data !== 'string' || data.data.length > MAX_OWN) return fail(400, 'ungueltig');
    const other = await whoIs('Bearer ' + String(data.token || ''), env);
    if (other.error) return other.error;
    if (!isOpen(id)) return reply(JSON.stringify({ same: other.id === id }));
    await env.REGAL.put('u:' + other.id, data.data);
    await env.REGAL.put('k:' + await hash(code), other.id);
    return reply('{"same":true}');
  }
  // Ein Code soll keine weiteren Codes erzeugen können, sonst ließe er sich nicht wirksam sperren
  if (code) return fail(403, 'nur mit Spotify');
  const fresh = [...crypto.getRandomValues(new Uint8Array(24))].map(n => ABC[n % 32]).join('');
  await env.REGAL.put('k:' + await hash(fresh), id);
  return reply(JSON.stringify({ code: fresh, open: isOpen(id) }));
}

// Neues Konto ohne Spotify. Nur für den Fall, dass Spotify wegen des Limits nicht sagt, wer fragt.
async function openAccount(env) {
  const key = 'n:' + new Date().toISOString().slice(0, 10), n = +(await env.REGAL.get(key)) || 0;
  if (n >= MAX_OPEN) return { error: fail(429, 'heute schon zu viele neue Codes') };
  await env.REGAL.put(key, String(n + 1), { expirationTtl: 172800 });
  return { id: 'c:' + crypto.randomUUID() };
}

async function library(request, env, id, sum) {
  const key = 'l:' + id;
  if (request.method === 'GET') {
    const { value, metadata } = await env.REGAL.getWithMetadata(key);
    return reply(!value ? '{}' : sum && metadata?.sum === sum ? '{"same":true}' : value);
  }
  if (request.method !== 'PUT') return fail(405, 'nicht erlaubt');
  // Nur das eigene Gerät liest das wieder. Prüfen würde bei großen Listen zu viel Rechenzeit kosten.
  const text = await request.text();
  if (text.length > MAX_LIBRARY) return fail(413, 'zu gross');
  await env.REGAL.put(key, text, { metadata: { sum: String(sum).slice(0, 40) } });
  return reply('{"ok":true}');
}

// Fragt Spotify, wem die Anmeldung gehört, und merkt sich die Antwort höchstens eine Stunde.
// So lange gilt eine Anmeldung. Gespeichert wird nur ihr Hash, nie die Anmeldung selbst.
const known = new Map();
async function whoIs(auth, env) {
  const key = 't:' + await hash(auth);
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
  if (isOpen(id)) return fail(409, 'noch nicht mit Spotify verknuepft');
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

// Discogs verlangt einen Zugangsschlüssel. Er bleibt hier, die App bekommt ihn nie zu sehen.
async function barcode(number, env) {
  if (!env.DISCOGS) return fail(501, 'Discogs ist nicht eingerichtet');
  const ask = path => fetch('https://api.discogs.com/' + path, {
    headers: { Authorization: 'Discogs token=' + env.DISCOGS, 'User-Agent': 'CDRegal/1.0' },
    signal: AbortSignal.timeout(8000),
  });
  const forms = [...new Set([number.replace(/^0+/, '').padStart(12, '0'), number])];
  for (const form of forms) {
    const found = await ask('database/search?type=release&per_page=5&barcode=' + form);
    if (!found.ok) { console.error('Discogs', found.status); return fail(502, 'Discogs antwortet nicht'); }
    const list = (await found.json()).results || [], hit = list.find(x => x.format?.includes('CD')) || list[0];
    if (!hit) continue;
    const full = await ask('releases/' + hit.id), more = full.ok ? await full.json() : {};
    const [artist, ...rest] = String(hit.title).split(' - ');
    return reply(JSON.stringify({
      name: more.title || rest.join(' - ') || artist,
      // Discogs hängt bei gleichen Namen eine Nummer an: „Nirvana (2)“
      artist: (more.artists?.[0]?.name || (rest.length ? artist : '')).replace(/ \(\d+\)$/, '').replace(/^Various$/, 'Verschiedene'),
      img: more.images?.[0]?.uri || hit.cover_image,
      tracks: (more.tracklist || []).filter(t => t.type_ === 'track').slice(0, 60).map(t => t.title),
    }));
  }
  return reply('null');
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
  const code = codeIn(auth);
  let id;
  if (code) {
    id = await env.REGAL.get('k:' + await hash(code));
    if (!id) return fail(403, 'Code unbekannt');
  } else {
    let who = await whoIs(auth, env);
    if (who.error?.status === 503 && url.pathname === '/code' && request.method === 'POST') who = await openAccount(env);
    if (who.error) return who.error;
    id = who.id;
  }

  // Optional: Variable ALLOWED = Spotify-Benutzernamen, mit Komma getrennt
  if (env.ALLOWED && !env.ALLOWED.split(',').map(x => x.trim()).includes(id)) return fail(403, 'nicht freigeschaltet');

  if (url.pathname === '/code' || url.pathname.startsWith('/code/')) return codes(request, env, id, code, url.pathname);
  const number = url.pathname.match(/^\/barcode\/(\d{8,14})$/)?.[1];
  if (number && request.method === 'GET') return barcode(number, env);
  if (url.pathname === '/library') return library(request, env, id, url.searchParams.get('sum'));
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

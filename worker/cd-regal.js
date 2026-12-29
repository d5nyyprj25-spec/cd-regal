// CD-Regal: Online-Abgleich pro Spotify-Konto und geteilte Regale.
// Anmeldung: Spotify-Zugang oder ein Code, der zu einem Spotify-Konto gehört.
// Braucht eine KV-Bindung mit dem Variablennamen REGAL und eine D1-Bindung DB mit der Tabelle
//   CREATE TABLE gifts (list TEXT, id TEXT, PRIMARY KEY (list, id))
// Reservierungen liegen in D1, weil KV Änderungen bis zu einer Minute verspätet zeigt. So kann nichts doppelt vergeben werden.
//   GET  /               eigene Angaben lesen
//   PUT  /               eigene Angaben speichern
//   GET  /library?sum=…  Albumliste lesen, damit Geräte ohne Spotify-Anmeldung das Regal zeigen ({"same":true}, wenn unverändert)
//   PUT  /library?sum=…  Albumliste speichern
//   POST /code           Code erstellen. Antwortet Spotify nicht, gehört der Code vorerst zu keinem Konto ({"open":true})
//   POST /code/link      so einen Code später mit dem Spotify-Zugang {token} verknüpfen, {data} sind die zusammengeführten Angaben
//   POST /code/check     gehört der Spotify-Zugang {token} zum selben Konto wie der Code?
//   DELETE /code         diesen Code ungültig machen
//   PUT  /cover          fotografiertes Cover (JPEG) ablegen, liefert den Schlüssel
//   GET  /cover/<Schlüssel>  dieses Bild, ohne Anmeldung
//   GET  /discogs        Zugangsschlüssel für Discogs aus dem Secret DISCOGS. Die App fragt dort selbst, denn Anfragen von Cloudflare weist Discogs ab (429)
//   PUT  /share?neu=1    Teilen einschalten, liefert den Schlüssel für den Link
//   PUT  /share          geteilte Albumliste erneuern (404, wenn Teilen aus ist)
//   DELETE /share        Teilen abschalten, der Link ist danach ungültig
//   GET  /shared/<T>     geteiltes Regal ansehen, ohne Anmeldung
//   PUT, DELETE /wish    dasselbe wie /share für die Wunschliste
//   GET  /wished/<T>     geteilte Wunschliste ansehen, ohne Anmeldung. Reservierte Geschenke stehen nur hier, nie in den eigenen Angaben
//   POST /gift/<T>       Geschenk reservieren oder freigeben ({"id":…,"on":true|false}), 409 wenn schon vergeben
const ORIGIN = 'https://d5nyyprj25-spec.github.io';
const MAX_OWN = 1_000_000;
const MAX_COVER = 200_000;
const MAX_COVERS = 1000; // Fotos pro Konto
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
  new Response(body, { status, headers: { ...cors, 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' } });
const fail = (status, error) => reply(JSON.stringify({ error }), status);

async function jsonBody(request, max) {
  const text = await request.text();
  if (text.length > max) return { error: fail(413, 'zu gross') };
  try { return { text, data: JSON.parse(text) }; } catch { return { error: fail(400, 'kein JSON') }; }
}

const randomKey = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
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

// Regal und Wunschliste werden gleich geteilt, haben aber jeweils einen eigenen Link
async function share(request, env, id, url, wish) {
  if (isOpen(id)) return fail(409, 'noch nicht mit Spotify verknuepft');
  const key = (wish ? 'wish:' : 'share:') + id, place = wish ? 'w:' : 's:';
  let token = await env.REGAL.get(key);
  if (request.method === 'DELETE') {
    if (token) await env.REGAL.delete(place + token);
    await env.REGAL.delete(key);
    if (wish && token) await env.DB?.prepare('DELETE FROM gifts WHERE list = ?').bind(token).run();
    return reply('{"ok":true}');
  }
  if (request.method !== 'PUT') return fail(405, 'nicht erlaubt');
  const { error, text, data } = await jsonBody(request, wish ? MAX_OWN : MAX_SHELF);
  if (error) return error;
  if (!data || !Array.isArray(data.albums)) return fail(400, 'ungueltig');
  if (!token) {
    if (!url.searchParams.has('neu')) return fail(404, 'Teilen ist aus');
    token = randomKey();
    await env.REGAL.put(key, token);
  }
  await env.REGAL.put(place + token, text);
  // Erfüllte Wünsche vergessen, damit sie später wieder frei wären
  if (wish) await env.DB?.prepare('DELETE FROM gifts WHERE list = ?1 AND id NOT IN (SELECT value FROM json_each(?2))')
    .bind(token, JSON.stringify(data.albums.map(a => String(a?.id)))).run();
  return reply(JSON.stringify({ token }));
}

async function wished(env, token) {
  const list = await env.REGAL.get('w:' + token);
  if (!list) return fail(404, 'Link nicht aktiv');
  const gifts = env.DB ? (await env.DB.prepare('SELECT id FROM gifts WHERE list = ?').bind(token).all()).results.map(g => g.id) : [];
  return reply(`{"gifts":${JSON.stringify(gifts)},"list":${list}}`);
}

async function gift(request, env, token) {
  if (request.method !== 'POST') return fail(405, 'nicht erlaubt');
  const { error, data } = await jsonBody(request, 1000);
  if (error) return error;
  const { id, on } = data || {};
  if (typeof id !== 'string' || typeof on !== 'boolean') return fail(400, 'ungueltig');
  if (!on) {
    await env.DB.prepare('DELETE FROM gifts WHERE list = ? AND id = ?').bind(token, id).run();
    return reply('{"gift":false}');
  }
  const list = JSON.parse(await env.REGAL.get('w:' + token) || 'null');
  if (!list?.albums.some(a => a?.id === id)) return fail(404, 'kein Wunsch');
  const { meta } = await env.DB.prepare('INSERT OR IGNORE INTO gifts (list, id) VALUES (?, ?)').bind(token, id).run();
  return meta.changes ? reply('{"gift":true}') : fail(409, 'schon vergeben');
}

async function addCover(request, env, id) {
  if (request.method !== 'PUT') return fail(405, 'nicht erlaubt');
  const pic = await request.arrayBuffer(), start = new Uint8Array(pic, 0, Math.min(3, pic.byteLength));
  if (pic.byteLength > MAX_COVER) return fail(413, 'zu gross');
  if (start.join() !== '255,216,255') return fail(400, 'kein JPEG');
  const count = 'pn:' + id, n = +(await env.REGAL.get(count)) || 0;
  if (n >= MAX_COVERS) return fail(429, 'zu viele Fotos');
  const token = randomKey();
  await env.REGAL.put('p:' + token, pic);
  await env.REGAL.put(count, String(n + 1));
  return reply(JSON.stringify({ token }));
}

async function handle(request, env) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  // Riesige Anfragen gar nicht erst einlesen. Die genauen Grenzen prüft jeder Weg selbst.
  if (+request.headers.get('Content-Length') > MAX_LIBRARY * 4) return fail(413, 'zu gross');
  const url = new URL(request.url);

  const token = url.pathname.match(/^\/shared\/([0-9a-f]{32})$/)?.[1];
  if (token) {
    if (request.method !== 'GET') return fail(405, 'nicht erlaubt');
    const shelf = await env.REGAL.get('s:' + token);
    return shelf ? reply(shelf) : fail(404, 'Link nicht aktiv');
  }

  const wishes = url.pathname.match(/^\/(wished|gift)\/([0-9a-f]{32})$/);
  if (wishes?.[1] === 'gift') return gift(request, env, wishes[2]);
  if (wishes) return request.method === 'GET' ? wished(env, wishes[2]) : fail(405, 'nicht erlaubt');

  const photo = url.pathname.match(/^\/cover\/([0-9a-f]{32})$/)?.[1];
  if (photo) {
    if (request.method !== 'GET') return fail(405, 'nicht erlaubt');
    const pic = await env.REGAL.get('p:' + photo, 'arrayBuffer');
    if (!pic) return fail(404, 'kein Bild');
    return new Response(pic, { headers: { ...cors, 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=31536000, immutable' } });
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
    if (who.error?.status === 503 && !env.ALLOWED && url.pathname === '/code' && request.method === 'POST') who = await openAccount(env);
    if (who.error) return who.error;
    id = who.id;
  }

  // Optional: Variable ALLOWED = Spotify-Benutzernamen, mit Komma getrennt. Alle anderen kommen dann nicht herein.
  // Codes ohne Konto gelten weiter, neue entstehen mit ALLOWED nicht mehr.
  if (env.ALLOWED && !isOpen(id) && !env.ALLOWED.split(',').map(x => x.trim()).includes(id)) return fail(403, 'nicht freigeschaltet');

  if (url.pathname === '/code' || url.pathname.startsWith('/code/')) return codes(request, env, id, code, url.pathname);
  if (url.pathname === '/cover') return addCover(request, env, id);
  if (url.pathname === '/discogs' && request.method === 'GET') return reply(JSON.stringify({ token: env.DISCOGS || null }));
  if (url.pathname === '/library') return library(request, env, id, url.searchParams.get('sum'));
  if (url.pathname === '/share') return share(request, env, id, url);
  if (url.pathname === '/wish') return share(request, env, id, url, true);

  // Unbekannte Wege dürfen nie die eigenen Angaben überschreiben
  if (url.pathname !== '/') return fail(404, 'unbekannt');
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

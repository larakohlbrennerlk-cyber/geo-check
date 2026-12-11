// Worker: nimmt Aufträge an, legt jede Abfrage in eine Queue, wertet sie aus und baut den Bericht in D1.
import { DEMO, DEMO_ID, DEMO_VORSCHLAG } from './demo.mjs';
import { fragenset } from '../scripts/fragen.mjs';
import { DIENSTE } from '../scripts/dienste.mjs';
import { auswerten, bericht } from '../scripts/auswertung.mjs';
import { seitencheck } from '../scripts/seitencheck.mjs';
import { drittseitenPruefen } from '../scripts/drittseiten.mjs';
import { konkurrenzVergleich } from '../scripts/konkurrenz.mjs';
import { texteSchreiben } from '../scripts/texte.mjs';
import { vorschlag, themenBereinigen } from '../scripts/vorschlag.mjs';
import { hinweisFuer } from '../scripts/themen.mjs';

const TAGE_SPEICHERUNG = 30;
// Kurzcheck: zwei günstige Dienste, jede Frage einmal, keine Themen. Vollcheck: alle Dienste, mehrere Läufe, nur mit Voll-Code.
const KURZ_DIENSTE = ['gemini', 'perplexity'];
// Grobe Schätzung je Auftrag in USD (Gemini-Preis nicht hinterlegt, Werte aus den Messungen vom 10. und 11.12.2026).
const SCHAETZUNG_USD = { kurz: 0.8, voll: 2.5 };
const GEMINI_ERSATZ_USD = 0.01;
const DROSSEL_VOLL = { openai: 2, google_ki: 1 };

async function ausgabenHeute(env) {
  const { results } = await env.DB.prepare(`SELECT a.betrieb AS betrieb,
      COALESCE(SUM(COALESCE(json_extract(l.antwort, '$.kosten_usd'), 0)), 0) AS ist,
      COALESCE(SUM(CASE WHEN l.antwort IS NOT NULL AND json_extract(l.antwort, '$.kosten_usd') IS NULL THEN 1 ELSE 0 END), 0) AS ohne
    FROM auftraege a LEFT JOIN laeufe l ON l.auftrag_id = a.id WHERE a.erstellt >= date('now') GROUP BY a.id`).all();
  return results.reduce((n, r) => {
    let schaetzung = 0;
    try { schaetzung = JSON.parse(r.betrieb).kosten_schaetzung ?? 0; } catch {}
    return n + Math.max(schaetzung, r.ist + r.ohne * GEMINI_ERSATZ_USD);
  }, 0);
}
const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...extra } });
const cors = (env) => ({ 'access-control-allow-origin': env.ERLAUBTER_URSPRUNG || '*', 'access-control-allow-headers': 'content-type, x-einladung', 'access-control-allow-methods': 'GET, POST, OPTIONS' });
const token = () => [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, '0')).join('');
const text = (s, n) => String(s ?? '').trim().slice(0, n);

function pruefen(e) {
  const b = {
    name: text(e.name, 120), domain: text(e.domain, 200).replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, ''),
    ort: text(e.ort, 80), region: text(e.region, 80) || undefined, kanton: text(e.kanton, 60) || undefined,
    beruf: text(e.beruf, 60), berufe: text(e.berufe, 60) || undefined,
    leistungen: (Array.isArray(e.leistungen) ? e.leistungen : []).map((x) => text(x, 80)).filter(Boolean).slice(0, 3),
    welcher: text(e.welcher, 20) || undefined, einen_guten: text(e.einen_guten, 30) || undefined,
    themen: themenBereinigen(e.themen, text(e.ort, 80)),
    ebenen: Array.isArray(e.ebenen) ? e.ebenen.filter((x) => ['stadt', 'region', 'kanton', 'schweiz'].includes(x)) : undefined,
  };
  const fehlt = ['name', 'ort', 'beruf'].filter((k) => !b[k]);
  if (!b.leistungen.length) fehlt.push('leistungen');
  if (b.domain && !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(b.domain)) fehlt.push('domain');
  b.berufe ??= b.beruf;
  return { b, fehlt };
}

async function neuerAuftrag(request, env) {
  if (istDemo(request, env)) return json({ id: DEMO_ID, erwartet: 0 }, 202, cors(env));
  const codes = String(env.EINLADUNGEN || '').split(',').map((x) => x.trim()).filter(Boolean);
  const code = request.headers.get('x-einladung') || '';
  if (!codes.length || !codes.includes(code)) return json({ fehler: 'Einladungscode fehlt oder ist ungültig.' }, 401, cors(env));
  const e = await request.json().catch(() => null);
  if (!e) return json({ fehler: 'Ungültige Eingabe.' }, 400, cors(env));
  const { b, fehlt } = pruefen(e);
  const vollCodes = String(env.VOLL_CODES || '').split(',').map((x) => x.trim()).filter(Boolean);
  const modus = e.modus === 'voll' ? 'voll' : 'kurz';
  if (modus === 'voll' && !vollCodes.includes(code)) return json({ fehler: 'Der Vollcheck ist nur mit einem besonderen Einladungscode möglich. Bitte starte den Kurzcheck.' }, 403, cors(env));
  if (fehlt.length) return json({ fehler: `Angaben fehlen oder sind ungültig: ${fehlt.join(', ')}` }, 400, cors(env));
  const heute = (await env.DB.prepare("SELECT COUNT(*) AS n FROM auftraege WHERE erstellt >= date('now')").first()).n;
  if (heute >= Number(env.TAGESLIMIT || 5)) return json({ fehler: 'Das Tageslimit für Checks ist erreicht. Bitte morgen wieder versuchen.' }, 429, cors(env));

  const limitUsd = Number(env.TAGESLIMIT_USD || 10);
  const schaetzung = SCHAETZUNG_USD[modus];
  const bisher = await ausgabenHeute(env);
  if (bisher + schaetzung > limitUsd) return json({ fehler: 'Das Kostenlimit für heute ist erreicht. Bitte morgen wieder versuchen.' }, 429, cors(env));
  b.modus = modus; b.kosten_schaetzung = schaetzung;
  const alle = String(env.DIENSTE || 'openai,gemini,perplexity,google_ki').split(',').filter((d) => DIENSTE[d]);
  const dienste = modus === 'kurz' ? alle.filter((d) => KURZ_DIENSTE.includes(d)) : alle;
  const laeufe = modus === 'kurz' ? 1 : Number(env.LAEUFE || 3), themenLaeufe = Number(env.THEMENLAEUFE || 2);
  if (modus === 'kurz') delete b.themen;
  const fragen = fragenset(b);
  // Drosselung im Vollcheck (Entscheid Lara, 11.12.2026): ChatGPT höchstens 2 Läufe, Google-Übersicht nur erste Formulierung und 1 Lauf.
  const anzahl = (dienst, frage) => {
    if (modus === 'voll' && dienst === 'google_ki' && /b$/.test(frage.id)) return 0;
    const basis = frage.art === 'thema' ? themenLaeufe : laeufe;
    const grenze = modus === 'voll' ? DROSSEL_VOLL[dienst] : undefined;
    return grenze ? Math.min(basis, grenze) : basis;
  };
  const arbeit = fragen.flatMap((frage) => dienste.flatMap((dienst) => Array.from({ length: anzahl(dienst, frage) }, (_, l) => ({ frage, dienst, lauf: l + 1 }))));
  const id = token();
  const jetzt = new Date();
  const bis = new Date(jetzt.getTime() + TAGE_SPEICHERUNG * 864e5).toISOString();
  const erwartet = arbeit.length + 1; // plus Seitencheck
  await env.DB.prepare('INSERT INTO auftraege (id, erstellt, loeschen_nach, status, betrieb, email, erwartet) VALUES (?,?,?,?,?,?,?)')
    .bind(id, jetzt.toISOString(), bis, 'laeuft', JSON.stringify(b), text(e.email, 200) || null, erwartet).run();
  const nachrichten = [{ body: { id, art: 'seitencheck' } }, ...arbeit.map((a, i) => ({ body: { id, art: 'abfrage', nr: i + 1, ...a } }))];
  for (let i = 0; i < nachrichten.length; i += 100) await env.QUEUE.sendBatch(nachrichten.slice(i, i + 100));
  return json({ id, erwartet }, 202, cors(env));
}

async function neuerVorschlag(request, env) {
  if (istDemo(request, env)) return json(DEMO_VORSCHLAG, 200, cors(env));
  const codes = String(env.EINLADUNGEN || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!codes.includes(request.headers.get('x-einladung') || '')) return json({ fehler: 'Einladungscode fehlt oder ist ungültig.' }, 401, cors(env));
  const e = await request.json().catch(() => null);
  const name = text(e?.name, 120), ort = text(e?.ort, 80), domain = text(e?.domain, 200).replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
  if (!name || !ort) return json({ fehler: 'Name und Ort fehlen.' }, 400, cors(env));
  if (domain && !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) return json({ fehler: 'Die Website-Adresse ist ungültig.' }, 400, cors(env));
  try { return json(await vorschlag({ name, ort, domain }), 200, cors(env)); } catch (err) { return json({ fehler: 'Der Vorschlag ist fehlgeschlagen. Du kannst die Angaben von Hand eintragen.', detail: String(err.message || err).slice(0, 200) }, 502, cors(env)); }
}

// Demo-Code: zeigt einen Beispiel-Bericht mit erfundenem Betrieb, ohne Abfragen und ohne Kosten.
const istDemo = (request, env) => (request.headers.get('x-einladung') || '') === (env.DEMO_CODE || 'demo');

async function stand(id, env) {
  if (id === DEMO_ID) return json(DEMO, 200, cors(env));
  const a = await env.DB.prepare('SELECT id, erstellt, status, betrieb, erwartet, fertig, seitencheck, bericht, fehler FROM auftraege WHERE id = ?').bind(id).first();
  if (!a) return json({ fehler: 'Auftrag nicht gefunden (vielleicht nach 30 Tagen gelöscht).' }, 404, cors(env));
  const b = JSON.parse(a.betrieb);
  return json({ id: a.id, status: a.status, erstellt: a.erstellt, betrieb: { name: b.name, domain: b.domain, ort: b.ort, region: b.region, kanton: b.kanton, themen: (b.themen ?? []).map((t) => ({ id: t.id, name: t.name })), ebenen: b.ebenen ?? ['stadt', 'region'] },
    fortschritt: { fertig: a.fertig, erwartet: a.erwartet }, seitencheck: a.seitencheck ? JSON.parse(a.seitencheck) : null, bericht: a.bericht ? JSON.parse(a.bericht) : null, fehler: a.fehler }, 200, cors(env));
}

async function mitWiederholung(fn, n = 3) {
  // Bei Ratenlimit (429) länger warten, sonst kurz.
  for (let i = 0; ; i++) { try { return await fn(); } catch (e) { if (i >= n) throw e; const grenze = /^429/.test(String(e.message)); await new Promise((r) => setTimeout(r, (grenze ? 8000 : 1500) * (i + 1))); } }
}

async function fertigPruefen(id, env) {
  const a = await env.DB.prepare('SELECT fertig, erwartet, status, betrieb FROM auftraege WHERE id = ?').bind(id).first();
  if (!a || a.status !== 'laeuft' || a.fertig < a.erwartet) return;
  const b = JSON.parse(a.betrieb);
  const { results } = await env.DB.prepare('SELECT dienst, frage, antwort, ausw, fehler FROM laeufe WHERE auftrag_id = ?').bind(id).all();
  const laeufe = results.map((r) => ({ dienst: r.dienst, frage: JSON.parse(r.frage), antwort: r.antwort ? JSON.parse(r.antwort) : null, ausw: r.ausw ? JSON.parse(r.ausw) : null, fehler: r.fehler }));
  let dritt = [];
  try { dritt = await drittseitenPruefen(b, laeufe); } catch (e) { console.error('Drittseiten', String(e.message || e)); }
  let konk = [];
  try { konk = await konkurrenzVergleich(b, laeufe); } catch (e) { console.error('Konkurrenz', String(e.message || e)); }
  let texte = null, texteFehler = null;
  try {
    const sc = (await env.DB.prepare('SELECT seitencheck FROM auftraege WHERE id = ?').bind(id).first())?.seitencheck;
    const befunde = (sc ? JSON.parse(sc).befunde ?? [] : []).map((x) => x.text).slice(0, 8);
    const kon = [...new Set(laeufe.flatMap((l) => (l.ausw?.firmen ?? []).filter((f) => !f.ist_ziel && f.gleiche_branche !== false).map((f) => f.name)))].slice(0, 6);
    const f = (sc ? JSON.parse(sc).seiten ?? [] : []).map((x, i) => (i === 0 ? x : { fakten: { ...x.fakten, telefon: [] } })).flatMap((x) => Object.entries(x.fakten ?? {}).map(([k, v]) => [k, v])).reduce((a, [k, v]) => ((a[k] = [...new Set([...(a[k] ?? []), ...v])].slice(0, 8)), a), {});
    const fakten = Object.entries(f).filter(([, v]) => v.length).map(([k, v]) => `${k}: ${v.join(' ; ')}`).join(' || ');
    texte = await texteSchreiben(b, befunde, kon, env.ANTHROPIC_API_KEY, fakten);
  } catch (e) { texteFehler = String(e.message || e).slice(0, 200); console.error('Texte', texteFehler); }
  const gefragt = [...new Map(laeufe.map((l) => [l.frage.id, { id: l.frage.id, text: l.frage.text, art: l.frage.art, ebene: l.frage.ebene, stil: l.frage.stil ?? null, thema: l.frage.thema ?? null }])).values()];
  const fertigerBericht = { fragen: gefragt, konkurrenz_seiten: konk, texte, texte_fehler: texteFehler, drittseiten: dritt, kennzahlen: bericht(b, laeufe), fehler_laeufe: laeufe.filter((l) => l.fehler).length, kosten_usd_bekannt: laeufe.reduce((s, l) => s + (l.antwort?.kosten_usd ?? 0), 0) };
  await env.DB.prepare("UPDATE auftraege SET status = 'fertig', bericht = ? WHERE id = ? AND status = 'laeuft'").bind(JSON.stringify(fertigerBericht), id).run();
}

async function verarbeiten(m, env) {
  // Im Dashboard heisst das Secret teils OPEN_AI_KEY; beide Namen gelten.
  if (!process.env.ANTHROPIC_API_KEY && env.ANTHROPIC_API_KEY) process.env.ANTHROPIC_API_KEY = env.ANTHROPIC_API_KEY;
  if (!process.env.OPENAI_API_KEY) process.env.OPENAI_API_KEY = env.OPENAI_API_KEY || env.OPEN_AI_KEY || '';
  const { id, art } = m;
  const a = await env.DB.prepare('SELECT betrieb FROM auftraege WHERE id = ?').bind(id).first();
  if (!a) return; // gelöscht
  const b = JSON.parse(a.betrieb);
  if (art === 'seitencheck') {
    let ergebnis;
    try { ergebnis = b.domain ? await seitencheck(b) : { keine_website: true, seiten: [], befunde: [{ text: 'Keine eigene Website angegeben, der Seitencheck entfällt. Die Abfragen messen trotzdem, ob der Betrieb genannt wird.', marke: 'technisch' }] }; } catch (e) { ergebnis = { fehler: String(e.message || e), seiten: [], befunde: [{ text: 'Seitencheck fehlgeschlagen', marke: 'technisch' }] }; }
    for (const s of ergebnis.seiten ?? []) delete s.text_anfang;
    await env.DB.prepare('UPDATE auftraege SET seitencheck = ? WHERE id = ?').bind(JSON.stringify(ergebnis), id).run();
  } else {
    const { frage, dienst, lauf, nr } = m;
    let antwort = null, ausw = null, fehler = null;
    try {
      antwort = await mitWiederholung(() => DIENSTE[dienst](frage.text));
      ausw = await auswerten(b, antwort, frage.thema ? hinweisFuer(frage.thema) : '');
      antwort = { text: antwort.text, quellen: antwort.quellen, keine_uebersicht: antwort.keine_uebersicht, kosten_usd: antwort.kosten_usd, modell: antwort.modell };
    } catch (e) { fehler = String(e.message || e).slice(0, 300); }
    await env.DB.prepare('INSERT OR REPLACE INTO laeufe (auftrag_id, nr, dienst, frage, antwort, ausw, fehler) VALUES (?,?,?,?,?,?,?)')
      .bind(id, nr, dienst, JSON.stringify({ ...frage, lauf }), antwort && JSON.stringify(antwort), ausw && JSON.stringify(ausw), fehler).run();
  }
  // Fortschritt aus den gespeicherten Zeilen ableiten, damit eine wiederholte Nachricht nicht doppelt zählt.
  await env.DB.prepare('UPDATE auftraege SET fertig = (SELECT COUNT(*) FROM laeufe WHERE auftrag_id = ?1) + (CASE WHEN seitencheck IS NOT NULL THEN 1 ELSE 0 END) WHERE id = ?1').bind(id).run();
  await fertigPruefen(id, env);
}

// Erlaubt die Hauptadresse und die Vorschau-Adressen derselben Pages-Domain (Ursprung pro Anfrage gesetzt).
const ursprungOk = (o, env) => o === env.ERLAUBTER_URSPRUNG || /^https:\/\/[a-z0-9-]+\.geo-check-avk\.pages\.dev$/.test(o);

async function behandeln(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env) });
    if (url.pathname === '/api/auftrag' && request.method === 'POST') return neuerAuftrag(request, env);
    if (url.pathname === '/api/vorschlag' && request.method === 'POST') return neuerVorschlag(request, env);
    const m = url.pathname.match(/^\/api\/auftrag\/([a-f0-9]{32})$/);
    if (m && request.method === 'GET') return stand(m[1], env);
    return json({ fehler: 'Nicht gefunden' }, 404, cors(env));
}

export default {
  async fetch(request, env) {
    const res = await behandeln(request, env);
    const o = request.headers.get('origin') || '';
    if (!ursprungOk(o, env)) return res;
    const h = new Headers(res.headers);
    h.set('access-control-allow-origin', o); h.set('vary', 'Origin');
    return new Response(res.body, { status: res.status, headers: h });
  },
  async queue(batch, env) {
    await Promise.all(batch.messages.map(async (msg) => {
      try { await verarbeiten(msg.body, env); msg.ack(); } catch (e) { console.error('Verarbeitung fehlgeschlagen', String(e.message || e)); msg.retry({ delaySeconds: 10 }); }
    }));
  },
  async scheduled(_e, env) {
    const jetzt = new Date().toISOString();
    await env.DB.prepare('DELETE FROM laeufe WHERE auftrag_id IN (SELECT id FROM auftraege WHERE loeschen_nach < ?)').bind(jetzt).run();
    await env.DB.prepare('DELETE FROM auftraege WHERE loeschen_nach < ?').bind(jetzt).run();
  },
};

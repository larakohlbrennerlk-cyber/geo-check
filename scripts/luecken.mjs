#!/usr/bin/env node
// Quellen-Lücken: Welche Seiten zitiert die KI auf die Kundenfragen, und steht der Betrieb dort?
// Aufruf: node scripts/luecken.mjs messungen/<datei>.json [--top 12]
// Liest nur die Messung und ruft die zitierten Drittseiten ab, keine KI-Dienste, keine Kosten.
import { readFile, writeFile } from 'node:fs/promises';
import { norm, host } from './auswertung.mjs';

const args = process.argv.slice(2);
const datei = args.find((a) => a.endsWith('.json'));
const top = Number(args[args.indexOf('--top') + 1]) || 12;
if (!datei) { console.error('Messdatei fehlt'); process.exit(1); }
const d = JSON.parse(await readFile(datei, 'utf8'));
const b = d.betrieb;
const eigene = b.domain.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
const AUSSCHLUSS = ['google.com', 'google.ch', 'vertexaisearch.cloud.google.com'];

// Quellen je Domain sammeln (ein Lauf zählt einmal).
const dom = new Map();
d.laeufe.forEach((l, i) => {
  for (const q of l.antwort?.quellen ?? []) {
    const h = (q.domain || host(q.url)).replace(/^www\./, '');
    if (!h || AUSSCHLUSS.includes(h)) continue;
    const e = dom.get(h) ?? { domain: h, laeufe: new Set(), dienste: new Set(), urls: new Set(), fragen: new Set() };
    e.laeufe.add(i); e.dienste.add(l.dienst); e.fragen.add(l.frage.id); if (q.url) e.urls.add(q.url);
    dom.set(h, e);
  }
});

// Konkurrenzseiten erkennen: Domain aus der Extraktion oder Domainname steckt im Firmennamen.
const firmen = d.laeufe.flatMap((l) => (l.ausw?.firmen ?? []).filter((f) => !f.ist_ziel && f.gleiche_branche !== false));
const strip = (u) => (u || '').replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
// Je Domain die Firmen sammeln, die dazu passen (Domain aus der Extraktion oder Domainname im Firmennamen).
// Passen mehrere verschiedene Firmen zu einer Domain, ist es ein Verzeichnis (Dritt), bei genau einer die Seite dieser Firma (Konkurrenz).
const firmenJeDomain = (h) => {
  const core = h.split('.')[0].replace(/-/g, '');
  const treffer = new Set();
  for (const f of firmen) { const n = norm(f.name).replace(/ /g, ''); if (strip(f.domain) === h || (core.length >= 4 && n.includes(core))) treffer.add(n); }
  // Schreibweisen derselben Firma zusammenfassen (einer beginnt mit dem anderen).
  const gruppen = [];
  for (const n of [...treffer].sort((a, c) => a.length - c.length)) if (!gruppen.some((g) => g.length >= 5 && n.startsWith(g))) gruppen.push(n);
  return new Set(gruppen);
};
const istKonkurrenz = (h) => firmenJeDomain(h).size === 1;

async function seitentext(url) {
  try {
    const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; GEO-Check/0.1)' }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
    if (!r.ok) return null;
    const t = (await r.text()).replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ');
    return { url: r.url, text: t };
  } catch { return null; }
}

const zeilen = [];
const sortiert = [...dom.values()].sort((a, c) => c.laeufe.size - a.laeufe.size);
for (const e of sortiert) {
  const art = e.domain === eigene || e.domain.endsWith('.' + eigene) ? 'eigene Seite' : istKonkurrenz(e.domain) ? 'Konkurrenz' : 'Dritt';
  zeilen.push({ domain: e.domain, art, laeufe: e.laeufe.size, dienste: [...e.dienste], fragen: e.fragen.size, urls: [...e.urls].slice(0, 2) });
}
// Drittseiten prüfen: steht der Betrieb (Name oder Domain) auf den zitierten Seiten?
const dritt = zeilen.filter((z) => z.art === 'Dritt').slice(0, top);
await Promise.all(dritt.map(async (z) => {
  const treffer = [];
  for (const u of z.urls) {
    const s = await seitentext(u); if (!s || s.text.length < 400) { treffer.push('nicht prüfbar'); continue; }
    const n = norm(s.text);
    treffer.push(n.includes(norm(b.name)) || s.text.toLowerCase().includes(eigene) ? 'genannt' : 'nicht genannt');
    z.geprueft = (z.geprueft ?? []).concat(s.url);
  }
  z.betrieb_dort = treffer.includes('genannt') ? 'genannt' : treffer.every((t) => t === 'nicht prüfbar') ? 'nicht prüfbar' : 'nicht genannt';
}));


// Gezielte Prüfung: hat der Betrieb im Verzeichnis einen eigenen Eintrag? Websuche "site:<domain> "<Name>"" über SerpApi (0.025 USD je Abfrage).
async function eintragSuche(domain) {
  const key = process.env.SERPAPI_API_KEY; if (!key) return { status: 'nicht geprüft (kein SERPAPI_API_KEY)' };
  try {
    const q = `site:${domain} "${b.name}"`;
    const r = await fetch(`https://serpapi.com/search.json?${new URLSearchParams({ engine: 'google', q, google_domain: 'google.ch', gl: 'ch', hl: 'de', api_key: key })}`, { signal: AbortSignal.timeout(60000) });
    if (!r.ok) return { status: `Suche fehlgeschlagen (${r.status})` };
    const j = await r.json();
    // Nur Treffer auf der gesuchten Domain zählen (Google beachtet site: nicht immer).
    const aufDomain = (o) => { const h = host(o.link ?? ''); return h === domain || h.endsWith('.' + domain); };
    const treffer = (j.organic_results ?? []).filter(aufDomain).find((o) => norm(`${o.title} ${o.snippet ?? ''}`).includes(norm(b.name)) || (o.link ?? '').includes(eigene));
    return treffer ? { status: 'Eintrag gefunden', url: treffer.link, titel: treffer.title } : { status: 'kein Treffer' };
  } catch (e) { return { status: `Suche fehlgeschlagen (${e.message})` }; }
}
const ohneSuche = args.includes('--ohne-suche');
let abfragen = 0;
if (!ohneSuche) await Promise.all(dritt.filter((z) => z.betrieb_dort !== 'genannt').map(async (z) => { z.eintrag = await eintragSuche(z.domain); abfragen++; }));

const gesamt = d.laeufe.length;
const eintragText = (z) => (z.eintrag ? (z.eintrag.status === 'Eintrag gefunden' ? `Eintrag gefunden: ${z.eintrag.url}` : z.eintrag.status) : '–');
const md = [`# Quellen-Lücken ${b.name}`, '', `Grundlage: ${gesamt} Läufe, ${dom.size} zitierte Domains (ohne google.com). Eine Zeile je Domain, sortiert nach Läufen, in denen sie zitiert wurde.`, '',
  '| Domain | Art | Läufe | Dienste | Betrieb auf zitierten Seiten | Eigener Eintrag (Suche site:) |', '|---|---|---|---|---|---|',
  ...zeilen.slice(0, top + 6).map((z) => `| ${z.domain} | ${z.art} | ${z.laeufe} | ${z.dienste.join(', ')} | ${z.art === 'Dritt' ? (z.betrieb_dort ?? 'nicht geprüft') : '–'} | ${z.art === 'Dritt' ? eintragText(z) : '–'} |`), '',
  `Suchabfragen: ${abfragen} (rund ${(abfragen * 0.025).toFixed(2)} USD).`, '',
  'Kein Treffer der Suche (kann falsch sein: bei local.ch fand die Suche keinen Eintrag, obwohl Lara ihn am 10.12.2026 bestätigt hat; jeden Fall von Hand prüfen). Beleg für eine Wirkung: Hinweis, nicht kausal belegt (Chen 2025, Kumar 2026):',
  ...dritt.filter((z) => z.betrieb_dort !== 'genannt' && z.eintrag?.status === 'kein Treffer').map((z) => `- ${z.domain}: ${z.laeufe} Läufe, ${z.dienste.join('/')}. Suche fand keinen Eintrag, von Hand prüfen.`),
  '', 'Eintrag vorhanden, auf Vollständigkeit prüfen (Adresse, Öffnungszeiten, Leistungen, Preise):',
  ...dritt.filter((z) => z.betrieb_dort === 'genannt' || z.eintrag?.status === 'Eintrag gefunden').map((z) => `- ${z.domain}: ${z.betrieb_dort === 'genannt' ? 'auf der zitierten Seite genannt' : z.eintrag.url}`),
  '', 'Nicht prüfbar oder Suche ohne Ergebnis: ' + (dritt.filter((z) => z.betrieb_dort !== 'genannt' && z.eintrag && !['kein Treffer', 'Eintrag gefunden'].includes(z.eintrag.status)).map((z) => `${z.domain} (${z.eintrag.status})`).join(', ') || 'keine')].join('\n');
await writeFile(datei.replace(/\.json$/, '-luecken.md'), md);
console.log(md);

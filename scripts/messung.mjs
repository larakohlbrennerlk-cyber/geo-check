#!/usr/bin/env node
// Messskript für einen Betrieb: Fragen -> Dienste -> Extraktion -> Seitencheck -> JSON.
// Aufruf: node scripts/messung.mjs betriebe/<datei>.json [--laeufe 3] [--dienste openai,gemini,perplexity,google] [--max-fragen N] [--google-laeufe 1] [--ohne-seitencheck]
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { baueFragen } from './fragen.mjs';
import { DIENSTE, MODELLE } from './dienste.mjs';
import { extrahiere, textabgleich, genanntLaut, quellenart } from './auswertung.mjs';
import { seitencheck } from './seitencheck.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const datei = args.find((a) => a.endsWith('.json'));
if (!datei) { console.error('Betriebsdatei fehlt'); process.exit(1); }
const betrieb = JSON.parse(await readFile(datei, 'utf8'));
const laeufe = Number(opt('laeufe', 3));
const googleLaeufe = Number(opt('google-laeufe', 1));
const dienste = opt('dienste', 'openai,gemini,perplexity,google').split(',');
let fragen = baueFragen(betrieb);
const maxF = opt('max-fragen'); if (maxF) fragen = fragen.slice(0, Number(maxF));

const aufgaben = [];
for (const dienst of dienste) for (const f of fragen) for (let l = 1; l <= (dienst === 'google' ? googleLaeufe : laeufe); l++) aufgaben.push({ dienst, frage: f, lauf: l });
console.error(`${betrieb.name}: ${fragen.length} Fragen, ${aufgaben.length} Abfragen (${dienste.join(', ')})`);

async function arbeite(a) {
  const t0 = Date.now();
  let antwort;
  try { antwort = await DIENSTE[a.dienst](a.frage.text); } catch (e) { return { ...a, fehler: String(e.message ?? e), ms: Date.now() - t0 }; }
  // Die bezahlte Antwort bleibt erhalten, auch wenn die Extraktion scheitert.
  let ex = { firmen: [], angaben: [] }, exFehler;
  try { ex = await extrahiere(antwort.text); } catch (e) { exFehler = String(e.message ?? e); }
  const abgleich = textabgleich(betrieb, antwort);
  const laut = exFehler ? null : genanntLaut(betrieb, ex.firmen);
  return { ...a, ms: Date.now() - t0, antwort, extraktion: ex, extraktion_fehler: exFehler,
    genannt_extraktion: laut, genannt_text: abgleich.genannt, unsicher: laut !== null && laut !== abgleich.genannt,
    quellenarten: antwort.quellen.map((u) => ({ url: u, art: quellenart(u, betrieb) })) };
}

// Parallel, aber begrenzt (Ratenlimits).
const ergebnisse = []; let i = 0;
await Promise.all(Array.from({ length: Number(opt('parallel', 2)) }, async () => { while (i < aufgaben.length) { const a = aufgaben[i++]; ergebnisse.push(await arbeite(a)); process.stderr.write('.'); } }));
console.error('');

const seite = args.includes('--ohne-seitencheck') ? null : await seitencheck(betrieb);

// Kennzahlen je Dienst
const kennzahlen = {};
for (const d of dienste) {
  const e = ergebnisse.filter((x) => x.dienst === d && !x.fehler);
  const genannt = e.filter((x) => x.genannt_extraktion || x.genannt_text);
  const konk = {};
  for (const x of e) for (const f of x.extraktion.firmen) konk[f.name] = (konk[f.name] ?? 0) + 1;
  const arten = {}; for (const x of e) for (const q of x.quellenarten) arten[q.art] = (arten[q.art] ?? 0) + 1;
  // Spannweite je Frage: Anteil genannter Läufe
  const jeFrage = {}; for (const x of e) { (jeFrage[x.frage.id] ??= []).push(x.genannt_extraktion || x.genannt_text ? 1 : 0); }
  const raten = Object.values(jeFrage).map((v) => v.reduce((a, b) => a + b, 0) / v.length);
  kennzahlen[d] = {
    laeufe: e.length, fehler: ergebnisse.filter((x) => x.dienst === d && x.fehler).length,
    erwaehnungen: genannt.length, rate: e.length ? +(genannt.length / e.length).toFixed(2) : null,
    spannweite_je_frage: raten.length ? [Math.min(...raten), Math.max(...raten)] : null,
    unsichere_faelle: e.filter((x) => x.unsicher).length,
    ohne_extraktion: e.filter((x) => x.extraktion_fehler).length,
    top_konkurrenz: Object.entries(konk).filter(([n]) => !genanntLaut(betrieb, [{ name: n }])).sort((a, b) => b[1] - a[1]).slice(0, 5),
    quellenarten: arten,
    keine_uebersicht: d === 'google' ? e.filter((x) => x.antwort.keine_uebersicht).length : undefined,
  };
}
const dauer_s = Math.round(ergebnisse.reduce((s, x) => s + x.ms, 0) / 1000);
const aus = { betrieb, modelle: MODELLE, zeit: new Date().toISOString(), laeufe, kennzahlen, seitencheck: seite, abfragen: ergebnisse, dauer_summe_s: dauer_s };
await mkdir('ergebnisse', { recursive: true });
const pfad = `ergebnisse/${betrieb.slug}-${aus.zeit.slice(0, 10)}-${aus.zeit.slice(11, 16).replace(':', '')}.json`;
await writeFile(pfad, JSON.stringify(aus, null, 2));
console.log(JSON.stringify({ pfad, kennzahlen, seitencheck: seite }, null, 2));

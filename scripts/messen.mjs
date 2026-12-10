#!/usr/bin/env node
// Messskript für einen Betrieb (Bauplan Schritt 1).
// Aufruf: node scripts/messen.mjs betriebe/illusion-hair.json [--laeufe 3] [--dienste openai,gemini,perplexity,google_ki]
//         [--fragen f1a,f2a] [--trocken] [--ohne-seitencheck]
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fragenset } from './fragen.mjs';
import { DIENSTE, MODELLE } from './dienste.mjs';
import { auswerten, bericht, extraktor } from './auswertung.mjs';
import { seitencheck } from './seitencheck.mjs';
import { KATALOG } from './themen.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const flag = (n) => args.includes(`--${n}`);
const datei = args.find((a) => a.endsWith('.json'));
if (!datei) { console.error('Betriebsdatei fehlt (betriebe/<name>.json)'); process.exit(1); }

const b = JSON.parse(await readFile(datei, 'utf8'));
const laeufe = Number(opt('laeufe', 3));
const dienste = (opt('dienste', 'openai,gemini,perplexity,google_ki')).split(',');
if (opt('themen')) b.themen = opt('themen').split(',');
let fragen = fragenset(b);
if (flag('nur-themen')) fragen = fragen.filter((f) => f.art === 'thema');
if (opt('fragen')) { const w = opt('fragen').split(','); fragen = fragen.filter((f) => w.includes(f.id)); }

const auftraege = fragen.flatMap((frage) => dienste.flatMap((dienst) => Array.from({ length: laeufe }, (_, lauf) => ({ frage, dienst, lauf: lauf + 1 }))));
console.log(`${b.name}: ${fragen.length} Fragen × ${dienste.length} Dienste × ${laeufe} Läufe = ${auftraege.length} Aufrufe. Extraktion: ${extraktor().name}.`);
if (flag('trocken')) { fragen.forEach((f) => console.log(`  ${f.id}  ${f.text}`)); process.exit(0); }

async function mitWiederholung(fn, n = 2) {
  for (let i = 0; ; i++) { try { return await fn(); } catch (e) { if (i >= n) throw e; await new Promise((r) => setTimeout(r, 2000 * (i + 1))); } }
}

const start = Date.now();
const ergebnisse = [];
let next = 0, fertig = 0;
async function arbeiter() {
  while (next < auftraege.length) {
    const a = auftraege[next++];
    const t0 = Date.now();
    try {
      const antwort = await mitWiederholung(() => DIENSTE[a.dienst](a.frage.text));
      const ausw = await auswerten(b, antwort, a.frage.thema ? KATALOG[a.frage.thema].branche_hinweis : '');
      ergebnisse.push({ ...a, antwort, ausw, dauer_ms: Date.now() - t0 });
    } catch (e) { ergebnisse.push({ ...a, fehler: String(e.message || e), dauer_ms: Date.now() - t0 }); }
    if (++fertig % 10 === 0 || fertig === auftraege.length) console.log(`  ${fertig}/${auftraege.length}`);
  }
}
const seitenTask = flag('ohne-seitencheck') ? null : seitencheck(b).catch((e) => ({ fehler: String(e.message || e) }));
await Promise.all(Array.from({ length: 4 }, arbeiter));
const seite = await seitenTask;

const kosten = {};
for (const e of ergebnisse) if (e.antwort?.kosten_usd != null) kosten[e.dienst] = (kosten[e.dienst] || 0) + e.antwort.kosten_usd;
const tokens = {};
for (const e of ergebnisse) { const t = e.antwort?.tokens; if (!t) continue; const x = (tokens[e.dienst] ??= { eingabe: 0, ausgabe: 0 }); x.eingabe += t.input_tokens ?? t.promptTokenCount ?? 0; x.ausgabe += t.output_tokens ?? t.candidatesTokenCount ?? 0; }
const ohneKosten = [...new Set(ergebnisse.filter((e) => e.antwort && e.antwort.kosten_usd == null).map((e) => e.dienst))];
const ausgabe = {
  betrieb: b, erstellt: new Date().toISOString(), dauer_s: Math.round((Date.now() - start) / 1000),
  einstellungen: { laeufe, dienste, modelle: MODELLE, extraktion: extraktor().name },
  kennzahlen: bericht(b, ergebnisse),
  kosten_usd_bekannt: kosten, kosten_unbekannt_fuer: ohneKosten, tokens_je_dienst: tokens,
  seitencheck: seite, laeufe: ergebnisse,
};
await mkdir('messungen', { recursive: true });
const pfad = `messungen/${b.slug}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
await writeFile(pfad, JSON.stringify(ausgabe, null, 2));
console.log(JSON.stringify({ kennzahlen: ausgabe.kennzahlen, kosten_usd_bekannt: kosten, kosten_unbekannt_fuer: ohneKosten, tokens_je_dienst: tokens, dauer_s: ausgabe.dauer_s, fehler: ergebnisse.filter((e) => e.fehler).length }, null, 2));
console.log('Befunde Seitencheck:', JSON.stringify(seite?.befunde ?? seite, null, 2));
console.log('→', pfad);

#!/usr/bin/env node
// Vergleich von Websites: node scripts/vergleich.mjs gerstl.ch cortis.ch barriquebaden.ch
import { seitencheck } from './seitencheck.mjs';
const domains = process.argv.slice(2);
const anteil = (s, k) => `${s.filter((x) => x[k]).length}/${s.length}`;
for (const domain of domains) {
  const r = await seitencheck({ domain });
  if (r.startseite_gesperrt || !r.startseite_erreichbar) { console.log(`\n## ${domain}\nnicht prüfbar (${r.startseite_gesperrt ? 'Abruf blockiert oder Verifizierungsseite' : 'Status ' + r.startseite_status})`); continue; }
  const s = r.seiten;
  console.log(`\n## ${domain}`);
  console.log(`Sitemap: ${r.sitemap} | geprüft: ${s.length} Seiten | Zeichen Text je Seite: ${s.map((x) => x.zeichen_text).join(', ')}`);
  console.log(`Preise ${anteil(s, 'preise')} | Datum ${anteil(s, 'datum_sichtbar')} | FAQ ${anteil(s, 'frage_antwort')} | Bewertungen im Text ${anteil(s, 'bewertungen_im_text')} | Bewertungs-Schema ${anteil(s, 'bewertung_schema')} | gegründet/seit ${anteil(s, 'gegruendet')} | Telefon ${anteil(s, 'telefon')} | Adresse ${anteil(s, 'adresse')} | Zwischentitel Ø ${(s.reduce((n, x) => n + x.zwischentitel, 0) / (s.length || 1)).toFixed(1)}`);
  console.log(`Schema-Typen: ${[...new Set(s.flatMap((x) => x.schema_typen))].join(', ') || 'keine'}`);
  console.log(`Seiten: ${s.map((x) => x.url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60)).join(' | ')}`);
  console.log(`Erste Absätze: ${s.slice(0, 2).map((x) => '«' + x.erster_absatz.slice(0, 110) + '»').join(' ')}`);
}

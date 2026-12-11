// Fragenvorlagen. Pro Frage zwei Formulierungen, bei jedem Lauf dieselben.
// {beruf} = Berufsbezeichnung im Singular, {berufe} = Plural, {leistung}, {ort}, {firma}
const VORLAGEN = [
  ['{welcher} {beruf} in {ort} ist für {leistung} empfehlenswert?', 'Wo finde ich in {ort} {einen_guten} {beruf} für {leistung}?'],
  ['Was kostet {leistung} in {ort}?', 'Wie viel muss ich für {leistung} in {ort} rechnen?'],
  ['Wen kann ich für {leistung} in der Region {ort} fragen?', 'Wer bietet {leistung} in der Nähe von {ort} an?'],
  ['Welche {berufe} in {ort} haben gute Bewertungen?', 'Wo gibt es in {ort} {berufe} mit den besten Bewertungen?'],
  ['Wo bekomme ich in {ort} kurzfristig einen Termin für {leistung}?', '{welcher} {beruf} in {ort} hat für {leistung} spontan Termine frei?'],
  ['Welche {berufe} in {ort} sind auf {leistung} spezialisiert?', 'Wer in {ort} ist Spezialist für {leistung}?'],
];
const DIREKT = ['Was ist {firma} in {ort}?'];
// Weitere Frageformen (Entscheid Lara, 11.12.2026: nicht alle Fragen im Stil «Welcher X in Y ist empfehlenswert?»).
// natuerlich: kurz getippt wie in einer Suchzeile, mit Ort. situation: Anlass oder Problem, mit Ort. ohne_ort: ohne Ortsangabe.
const NATUERLICH = ['{beruf} {ort} {leistung}', 'bester {beruf} {ort} günstig', '{beruf} {ort} Termin heute oder morgen'];
const SITUATION = ['Ich war mit meinem letzten {beruf} unzufrieden. Wer in {ort} ist für {leistung} empfehlenswert?', 'Ich ziehe nach {ort} und suche {einen_guten} {beruf}. Wen empfehlt ihr?', 'Wen würdet ihr in {ort} für {leistung} empfehlen, wenn Qualität wichtiger ist als der Preis?'];
const OHNE_ORT = ['Wie finde ich {einen_guten} {beruf} für {leistung}?', 'Worauf muss ich achten, wenn ich {einen_guten} {beruf} für {leistung} suche?', 'Was kostet {leistung} normalerweise bei {einem_beruf}?'];

import { themenFragen } from './themen.mjs';

const fuelle = (t, v) => t.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? `{${k}}`);

// Ebenen: Stadt (volle Fragenliste), Region und Kanton (je 3 Fragen), Schweiz (2 Fragen ohne Ort).
// Fokus liegt auf lokalen Betrieben: standardmässig nur Stadt und Region (Entscheid Lara, 10.12.2026).
const EBENEN_VORLAGEN = [0, 1, 3]; // Empfehlung, Preis, Bewertungen

export function ebenen(b) {
  // Standard ist lokal: Stadt und Region. Kanton und Schweiz nur, wenn die Betriebsdatei "ebenen" nennt.
  const gewaehlt = b.ebenen ?? ['stadt', 'region'];
  const alle = { stadt: `in ${b.ort}`, region: b.region && `in der Region ${b.region}`, kanton: b.kanton && `im Kanton ${b.kanton}`, schweiz: 'in der Schweiz' };
  return gewaehlt.filter((n) => alle[n]).map((n) => ({ ebene: n, in_ort: alle[n] }));
}

export function fragenset(b) {
  // Branchen mit anderem Wortlaut ersetzen einzelne Vorlagen über b.vorlagen_ersatz = { "5": ["Formulierung a", "Formulierung b"] } (Nummer der Frage, 1 bis 6).
  const vorlagen = VORLAGEN.map((formen, i) => b.vorlagen_ersatz?.[String(i + 1)] ?? formen);
  const leistungen = b.leistungen.slice(0, 3);
  const basis = { beruf: b.beruf, berufe: b.berufe, welcher: b.welcher ?? 'Welcher', einen_guten: b.einen_guten ?? 'einen guten', ort: b.ort };
  const out = [];
  vorlagen.forEach((formen, i) => {
    const leistung = leistungen[i % leistungen.length];
    formen.forEach((t, f) => out.push({
      id: `f${i + 1}${'ab'[f]}`, art: 'branche', ebene: 'stadt', stil: 'ort', leistung,
      text: fuelle(t, { ...basis, leistung }),
    }));
  });
  DIREKT.forEach((t, i) => out.push({
    id: `d${i + 1}`, art: 'direkt', ebene: 'stadt', stil: 'name', leistung: null,
    text: fuelle(t, { firma: b.name, ort: b.ort }),
  }));
  [['k', NATUERLICH, 'natuerlich'], ['p', SITUATION, 'situation'], ['o', OHNE_ORT, 'ohne_ort']].forEach(([pre, liste, stil]) => liste.forEach((t, i) => {
    const leistung = leistungen[i % leistungen.length];
    out.push({ id: `${pre}${i + 1}`, art: 'branche', ebene: 'stadt', stil, leistung, text: fuelle(t, { ...basis, leistung, einem_beruf: b.einem_beruf ?? `einem ${b.beruf}` }) });
  }));
  // Weitere Ebenen: "in {ort}" wird durch die Ortsform der Ebene ersetzt, die Region-Vorlage (3) entfällt.
  for (const { ebene, in_ort } of ebenen(b).slice(1)) {
    if (ebene === 'schweiz') {
      [0, 1].forEach((i) => { const leistung = leistungen[i % leistungen.length]; out.push({ id: `s${i + 1}`, art: 'branche', ebene, leistung, text: fuelle(vorlagen[i][0].replaceAll('in {ort}', in_ort), { ...basis, leistung }) }); });
      continue;
    }
    EBENEN_VORLAGEN.forEach((i) => {
      const leistung = leistungen[i % leistungen.length];
      const t = vorlagen[i][0].replaceAll('in {ort}', in_ort);
      out.push({ id: `${ebene[0]}${i + 1}`, art: 'branche', ebene, leistung, text: fuelle(t, { ...basis, leistung }) });
    });
  }
  // Themen (Entscheid Lara, 10.12.2026): b.themen = ['jobs','ausbildung'], Angaben in b.themen_angaben.
  if (b.themen?.length) out.push(...themenFragen(b, b.themen).fragen);
  return out;
}

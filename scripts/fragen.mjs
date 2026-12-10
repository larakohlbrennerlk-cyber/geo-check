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

const fuelle = (t, v) => t.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? `{${k}}`);

export function fragenset(b) {
  // Branchen mit anderem Wortlaut ersetzen einzelne Vorlagen über b.vorlagen_ersatz = { "5": ["Formulierung a", "Formulierung b"] } (Nummer der Frage, 1 bis 6).
  const vorlagen = VORLAGEN.map((formen, i) => b.vorlagen_ersatz?.[String(i + 1)] ?? formen);
  const leistungen = b.leistungen.slice(0, 3);
  const out = [];
  vorlagen.forEach((formen, i) => {
    const leistung = leistungen[i % leistungen.length];
    formen.forEach((t, f) => out.push({
      id: `f${i + 1}${'ab'[f]}`, art: 'branche', leistung,
      text: fuelle(t, { beruf: b.beruf, berufe: b.berufe, welcher: b.welcher ?? 'Welcher', einen_guten: b.einen_guten ?? 'einen guten', leistung, ort: b.ort }),
    }));
  });
  DIREKT.forEach((t, i) => out.push({
    id: `d${i + 1}`, art: 'direkt', leistung: null,
    text: fuelle(t, { firma: b.name, ort: b.ort }),
  }));
  return out;
}

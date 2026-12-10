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

// Ebenen: Stadt (volle Fragenliste), Region und Kanton (je 3 Fragen), Schweiz (2 Fragen ohne Ort).
// Fokus liegt auf lokalen Betrieben, deshalb bekommt die Stadt die meisten Fragen.
const EBENEN_VORLAGEN = [0, 1, 3]; // Empfehlung, Preis, Bewertungen

export function ebenen(b) {
  const e = [{ ebene: 'stadt', in_ort: `in ${b.ort}` }];
  if (b.region) e.push({ ebene: 'region', in_ort: `in der Region ${b.region}` });
  if (b.kanton) e.push({ ebene: 'kanton', in_ort: `im Kanton ${b.kanton}` });
  e.push({ ebene: 'schweiz', in_ort: 'in der Schweiz' });
  return e;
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
      id: `f${i + 1}${'ab'[f]}`, art: 'branche', ebene: 'stadt', leistung,
      text: fuelle(t, { ...basis, leistung }),
    }));
  });
  DIREKT.forEach((t, i) => out.push({
    id: `d${i + 1}`, art: 'direkt', ebene: 'stadt', leistung: null,
    text: fuelle(t, { firma: b.name, ort: b.ort }),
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
  return out;
}

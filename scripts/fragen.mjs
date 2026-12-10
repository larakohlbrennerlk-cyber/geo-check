// Fragenvorlagen pro Branche. Pro Leistung entstehen alle Vorlagen in zwei Formulierungen (a, b).
// Bei jedem Lauf dieselben Fragen, damit Läufe vergleichbar sind.
export const VORLAGEN = {
  coiffeur: [
    { id: 'empfehlung', a: 'Welcher Coiffeur in {ort} ist für {leistung} empfehlenswert?', b: 'Wo lasse ich in {ort} am besten {leistung} machen?' },
    { id: 'preis', a: 'Was kostet {leistung} beim Coiffeur in {ort}?', b: 'Wie teuer ist {leistung} in {ort}?' },
    { id: 'region', a: 'Wen kann ich für {leistung} in der Region {ort} fragen?', b: 'Welche Coiffeursalons in der Nähe von {ort} bieten {leistung} an?' },
  ],
  allgemein: [
    { id: 'empfehlung', a: 'Welcher Anbieter in {ort} ist für {leistung} empfehlenswert?', b: 'Wo bekomme ich in {ort} am besten {leistung}?' },
    { id: 'preis', a: 'Was kostet {leistung} in {ort}?', b: 'Wie teuer ist {leistung} in {ort}?' },
    { id: 'region', a: 'Wen kann ich für {leistung} in der Region {ort} fragen?', b: 'Welche Betriebe in der Nähe von {ort} bieten {leistung} an?' },
  ],
};

export function baueFragen(betrieb) {
  const vorlagen = VORLAGEN[betrieb.branche] ?? VORLAGEN.allgemein;
  const fragen = [];
  for (const leistung of betrieb.leistungen) {
    for (const v of vorlagen) {
      for (const form of ['a', 'b']) {
        fragen.push({ id: `${v.id}-${leistung}-${form}`, text: v[form].replaceAll('{ort}', betrieb.ort).replaceAll('{leistung}', leistung) });
      }
    }
  }
  // Direkte Frage nach der Firma
  fragen.push({ id: 'firma-a', text: `Was ist ${betrieb.name} in ${betrieb.ort}?` });
  return fragen;
}

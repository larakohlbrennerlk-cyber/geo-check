// Textentwürfe für den Bericht (ein Haiku-Aufruf). Fakten nur aus den Angaben des Betriebs; Unbekanntes bleibt als Platzhalter.
const PROMPT = (b, befunde, konkurrenz, fakten) => `Du schreibst Entwürfe für den Inhaber eines lokalen Betriebs in der Deutschschweiz, damit KI-Suchdienste ihn besser finden. Schweizer Rechtschreibung (ss statt ß), nüchtern, keine Werbesprache, keine Gedankenstriche.
Betrieb: ${b.name}, ${b.ort}${b.kanton ? ` (${b.kanton})` : ''}. Art: ${b.beruf}. Leistungen: ${(b.leistungen ?? []).join(', ')}. Website: ${b.domain || 'keine'}.
Befunde der Website-Prüfung: ${befunde.length ? befunde.join(' | ') : 'keine'}.
Wörtlich auf der Website gefunden (darf übernommen werden, nichts davon abändern oder umrechnen): ${fakten || 'nichts'}.
Häufig genannte Mitbewerber (nur als Kontext, nicht erwähnen): ${konkurrenz.join(', ') || 'keine'}.
Regeln: Erfinde keine Fakten. Adresse, Preise, Öffnungszeiten, Gründungsjahr, Zahlen, Auszeichnungen und Bewertungen nur übernehmen, wenn sie oben wörtlich stehen; sonst als [BITTE ERGÄNZEN: was genau] einsetzen. Pro Antwort höchstens ein Platzhalter, keine Erklärungen in den Platzhaltern. Schreibe nie «steht nicht auf der Website» oder «nicht angegeben»; der Text wird veröffentlicht, fehlende Angaben sind immer ein [BITTE ERGÄNZEN: …]. Telefonnummern nur aus der Angabe «telefon» der Startseite, höchstens zwei, und nicht erfinden.
Gib NUR JSON zurück:
{"eintrag":"Beschreibung für ein Branchenverzeichnis oder Google-Profil, 60 bis 90 Wörter, nennt Art des Betriebs, Ort und Leistungen",
 "ueber_uns":"Abschnitt für die Website, 80 bis 120 Wörter, Satz zu Art, Ort, Leistungen, Satz zu Preisen und Terminen als Platzhalter",
 "faq":[{"frage":"...","antwort":"1 bis 2 Sätze, Unbekanntes als Platzhalter"}]}
Die faq hat genau 5 Einträge zu den Fragen, die Kundinnen und Kunden für diese Art Betrieb wirklich stellen (Preis, Dauer, Termin, Lage, Besonderheit einer Leistung).`;

export async function texteSchreiben(b, befunde, konkurrenz, key, fakten = '') {
  if (!key) return null;
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST', signal: AbortSignal.timeout(60000),
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: 'claude-haiku-5-5', max_tokens: 8000, messages: [{ role: 'user', content: PROMPT(b, befunde, konkurrenz, fakten) }] }),
  });
  const t = await r.text(); if (!r.ok) throw new Error(`texte ${r.status} ${t.slice(0, 150)}`);
  const ant = JSON.parse(t);
  const s = (ant.content ?? []).map((c) => c.text ?? '').join('');
  const m = s.match(/\{[\s\S]*\}/); if (!m) throw new Error(`texte: kein JSON (stop ${ant.stop_reason}, Blöcke ${(ant.content ?? []).map((c) => c.type).join('/')}, Text: ${s.slice(0, 80)})`);
  const j = JSON.parse(m[0]);
  if (typeof j.eintrag !== 'string' || typeof j.ueber_uns !== 'string' || !Array.isArray(j.faq)) throw new Error('texte: Form falsch');
  return { eintrag: j.eintrag.slice(0, 900), ueber_uns: j.ueber_uns.slice(0, 1200), faq: j.faq.slice(0, 6).map((f) => ({ frage: String(f.frage).slice(0, 200), antwort: String(f.antwort).slice(0, 500) })) };
}

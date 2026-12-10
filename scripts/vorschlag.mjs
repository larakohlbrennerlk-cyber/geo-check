// Vorschlag für das Formular: Branche, Berufsbezeichnung, Leistungen und Themenfelder eines Betriebs.
// Quelle ist die Website (Titel, Navigation, Textanfang). Ohne Website nur Name und Ort, dann ist der Vorschlag als unsicher markiert.
// Das Modell schreibt die Fragen; die Betriebsinhaberin bestätigt oder ändert sie, bevor gemessen wird.
import { hole } from './seitencheck.mjs';
import { themenErkennen, KATALOG } from './themen.mjs';

const text = (html) => html.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

const PROMPT = (b, quelle, erkannt) => `Ein kleiner lokaler Betrieb in der Deutschschweiz soll prüfen, ob KI-Suchen (ChatGPT, Gemini, Perplexity, Google) ihn nennen. Du schlägst vor, mit welchen Fragen seiner Kundschaft das gemessen wird.
Betrieb: "${b.name}", Ort: ${b.ort}${b.domain ? `, Website: ${b.domain}` : ', keine eigene Website'}.
${quelle ? `Auszug von der Website (Titel, Navigation, Textanfang):\n"""\n${quelle.slice(0, 3500)}\n"""` : 'Es liegt kein Website-Auszug vor. Schlage nur vor, was du aus dem Namen sicher ableiten kannst, und setze "sicher": false.'}
${erkannt.length ? `Auf der Website erkannte Bereiche: ${erkannt.join(', ')}.` : ''}
Gib NUR JSON zurück:
{"sicher":true|false,"branche":"kurzes Wort","beruf":"Berufsbezeichnung Singular, wie die Kundschaft den Betrieb nennt (z. B. Weinhandlung, Coiffeursalon, Schreinerei)","berufe":"Plural","welcher":"Welcher|Welche|Welches","einen_guten":"einen guten|eine gute|ein gutes","leistungen":["bis zu 3 Hauptleistungen oder Sortimente, so wie die Kundschaft danach fragt"],
"themen":[{"id":"kurzes-kleinbuchstaben-wort","name":"Name des Themas","grund":"ein Satz, woraus du das ableitest","fragen":[["Frage in Formulierung a","Dieselbe Frage anders formuliert"],["zweite Frage","zweite Formulierung"]]}]}
Regeln für die Themen: 2 bis 5 Themen, in denen ein Kleinbetrieb dieser Art von KI genannt werden könnte (z. B. Hauptleistung mit Preisen, Online-Shop oder Lieferung, Vor-Ort-Besuch oder Laden, Veranstaltungen, Jobs, Lehrstellen, Notdienst). Nur Themen, die die Website oder der Name stützen. Jede Frage so, wie eine Kundin sie tippt, mit "{ort}" statt dem Ortsnamen, ohne den Namen des Betriebs. Jede Frage nennt kein Wort, das den Betrieb verrät. Deutsch, Schweizer Schreibweise (ss).`;

async function gemini(prompt) {
  const m = process.env.GEO_EXTRAKTOR_MODELL || 'gemini-3.5-flash-lite';
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
    method: 'POST', signal: AbortSignal.timeout(60000),
    headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.2 } }),
  });
  const t = await r.text(); if (!r.ok) throw new Error(`gemini ${r.status} ${t.slice(0, 150)}`);
  const s = JSON.parse(t).candidates[0].content.parts.map((p) => p.text ?? '').join('');
  const m2 = s.match(/\{[\s\S]*\}/); if (!m2) throw new Error('kein JSON');
  return JSON.parse(m2[0]);
}

const kurz = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// Prüft und kürzt, was das Modell liefert (es geht später als Frage an die Dienste).
export function themenBereinigen(themen, ort) {
  const ids = new Set();
  return (Array.isArray(themen) ? themen : []).slice(0, 5).map((t) => {
    const id = kurz(t.id, 24).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
    const fragen = (Array.isArray(t.fragen) ? t.fragen : []).slice(0, 2).map((f) => (Array.isArray(f) ? f : [f]).slice(0, 2).map((x) => kurz(x, 200)).filter(Boolean)).filter((f) => f.length);
    return { id, name: kurz(t.name, 60), grund: kurz(t.grund, 200), fragen };
  }).filter((t) => t.id && t.name && t.fragen.length && !ids.has(t.id) && ids.add(t.id));
}

export async function vorschlag(b) {
  let quelle = '', erkannt = [], themenErk = null;
  if (b.domain) {
    const basis = /^https?:/.test(b.domain) ? b.domain : `https://${b.domain}`;
    const start = await hole(basis);
    if (start.ok) {
      const titel = (start.text.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').replace(/\s+/g, ' ').trim();
      const nav = [...start.text.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()).filter((x) => x && x.length < 50);
      quelle = `Titel: ${titel}\nNavigation: ${[...new Set(nav)].slice(0, 60).join(' | ')}\nText: ${text(start.text).slice(0, 1500)}`;
      themenErk = await themenErkennen(b).catch(() => null);
      erkannt = (themenErk?.themen ?? []).filter((t) => t.gefunden).map((t) => KATALOG[t.id].name);
    }
  }
  const v = await gemini(PROMPT(b, quelle, erkannt));
  return {
    quelle: quelle ? 'website' : b.domain ? 'website nicht lesbar, nur Name und Ort' : 'nur Name und Ort',
    sicher: !!quelle && v.sicher !== false,
    branche: kurz(v.branche, 40), beruf: kurz(v.beruf, 60), berufe: kurz(v.berufe, 60), welcher: kurz(v.welcher, 20), einen_guten: kurz(v.einen_guten, 30),
    leistungen: (Array.isArray(v.leistungen) ? v.leistungen : []).map((x) => kurz(x, 80)).filter(Boolean).slice(0, 3),
    themen: themenBereinigen(v.themen, b.ort),
    erkannt_auf_website: erkannt,
  };
}

import { MODELLE, post } from './dienste.mjs';

const norm = (s) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const domain = (u) => { try { return new URL(u.startsWith('http') ? u : `https://${u}`).hostname.replace(/^www\./, ''); } catch { return ''; } };
export { domain };

// Extraktion: ein Modell liest die Antwort und liefert Firmen und Angaben als JSON.
// Das Modell ist austauschbar (geplant: Claude Haiku, sobald ein Anthropic-Schlüssel vorliegt).
export async function extrahiere(text) {
  if (!text.trim()) return { firmen: [], angaben: [] };
  const schema = { type: 'OBJECT', properties: {
    firmen: { type: 'ARRAY', items: { type: 'OBJECT', properties: { name: { type: 'STRING' }, ort: { type: 'STRING' } }, required: ['name'] } },
    angaben: { type: 'ARRAY', items: { type: 'OBJECT', properties: { firma: { type: 'STRING' }, art: { type: 'STRING', enum: ['adresse', 'preis', 'oeffnungszeiten', 'telefon', 'leistung'] }, wert: { type: 'STRING' } }, required: ['firma', 'art', 'wert'] } },
  }, required: ['firmen', 'angaben'] };
  const d = await post(`https://generativelanguage.googleapis.com/v1beta/models/${MODELLE.extraktion}:generateContent?key=${process.env.GEMINI_API_KEY}`, {
    systemInstruction: { parts: [{ text: 'Du liest die Antwort eines KI-Dienstes auf eine Kundenfrage. Nenne alle genannten Betriebe (Firmennamen, keine Verzeichnisse oder Plattformen wie Google, Yelp, Fresha) und die Angaben zu Adresse, Preis, Öffnungszeiten, Telefon und Leistung, genau wie in der Antwort. Erfinde nichts.' }] },
    contents: [{ parts: [{ text }] }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0 },
  }, {});
  return JSON.parse(d.candidates[0].content.parts[0].text);
}

// Gegenprobe per Textabgleich: Name oder Domain des Betriebs in Antwort oder Quellen.
export function textabgleich(betrieb, antwort) {
  const name = norm(betrieb.name), dom = domain(betrieb.website);
  const imText = norm(antwort.text).includes(name);
  const inQuellen = antwort.quellen.some((u) => domain(u) === dom || domain(u).endsWith('.' + dom));
  return { imText, inQuellen, genannt: imText || (!!dom && norm(antwort.text).includes(norm(dom))) };
}

export function genanntLaut(betrieb, firmen) {
  const name = norm(betrieb.name);
  return firmen.some((f) => { const n = norm(f.name); return n && (n.includes(name) || name.includes(n)); });
}

export function quellenart(url, betrieb) {
  const d = domain(url);
  if (d === domain(betrieb.website) || d.endsWith('.' + domain(betrieb.website))) return 'eigene Website';
  if (/(yelp|fresha|local\.ch|search\.ch|tel\.search|treatwell|booksy|moneypark|tripadvisor|gelbeseiten|yellow|google\.com\/maps|maps\.google)/.test(d + url)) return 'Verzeichnis/Bewertungsportal';
  if (/(facebook|instagram|tiktok|linkedin|youtube)/.test(d)) return 'Social Media';
  if (/(nzz|srf|tagesanzeiger|aargauerzeitung|bazonline|blick|20min|nau\.ch|watson|fricktal|baz\.ch|volksstimme)/.test(d)) return 'Presse';
  return 'Sonstige';
}

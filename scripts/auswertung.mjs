// Auswertung einer KI-Antwort: Extraktion per Modell (Haiku, sonst Gemini-Ersatz) und Textabgleich als Gegenprobe.
const PROMPT = (b, text, hinweis = '') => `Du liest die Antwort einer KI-Suche auf eine Kundenfrage. Gesucht ist, welche Betriebe darin genannt werden.
Zielbetrieb: "${b.name}" (Website ${b.domain}, ${b.ort}).
Gib NUR JSON zurück, ohne Text davor oder danach, in dieser Form:
{"firmen":[{"name":"...","domain":"... oder null","ist_ziel":true|false,"gleiche_branche":true|false,"angaben":["wörtlich genannte Angaben wie Adresse, Preis, Öffnungszeiten, Leistung"]}]}
Nur konkrete Betriebe aufnehmen (keine Marken, Verzeichnisse oder allgemeinen Ratschläge). "gleiche_branche" ist true, wenn der Betrieb dieselbe Art von Angebot macht wie der Zielbetrieb und für dieselbe Kundenfrage in Frage käme (z. B. Alterszentrum neben Alterszentrum, nicht Kinderbetreuung neben Alterszentrum). "ist_ziel" nur true, wenn es derselbe Betrieb wie der Zielbetrieb ist.
Antwort der KI:
"""
${text.slice(0, 6000)}
"""${hinweis ? `\nHinweis zur Frage: ${hinweis}` : ''}`;

const json = (s) => { const m = s.match(/\{[\s\S]*\}/); if (!m) throw new Error('kein JSON: ' + s.slice(0, 100)); return JSON.parse(m[0]); };

async function haiku(prompt) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST', signal: AbortSignal.timeout(60000),
    headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: process.env.GEO_HAIKU_MODELL || 'claude-haiku-5-5', max_tokens: 4000, messages: [{ role: 'user', content: prompt }] }),
  });
  const t = await r.text(); if (!r.ok) throw new Error(`haiku ${r.status} ${t.slice(0, 150)}`);
  return json(JSON.parse(t).content.map((c) => c.text ?? '').join(''));
}

async function geminiErsatz(prompt) {
  const m = process.env.GEO_EXTRAKTOR_MODELL || 'gemini-3.5-flash-lite';
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
    method: 'POST', signal: AbortSignal.timeout(60000),
    headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0 } }),
  });
  const t = await r.text(); if (!r.ok) throw new Error(`gemini-extraktion ${r.status} ${t.slice(0, 150)}`);
  return json(JSON.parse(t).candidates[0].content.parts.map((p) => p.text ?? '').join(''));
}

export const extraktor = () => (process.env.ANTHROPIC_API_KEY ? { name: 'haiku', fn: haiku } : { name: 'gemini-ersatz', fn: geminiErsatz });

export const norm = (s) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\b(ag|gmbh|sa|sarl|und|&)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
export const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

export function textabgleich(b, antwort) {
  const dom = (b.domain || '').replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
  const hay = norm(antwort.text);
  const imText = hay.includes(norm(b.name));
  const inQuellen = !!dom && antwort.quellen.some((q) => host(q.url).endsWith(dom) || (q.domain || '').replace(/^www\./, '').endsWith(dom));
  return { imText, inQuellen, domain: dom };
}

export async function auswerten(b, antwort, hinweis = '') {
  const abgleich = textabgleich(b, antwort);
  if (!antwort.text.trim()) return { genannt: false, status: 'keine_antwort', abgleich, firmen: [] };
  let firmen = [], fehler = null;
  try { firmen = (await extraktor().fn(PROMPT(b, antwort.text, hinweis))).firmen ?? []; } catch (e) { fehler = String(e.message || e); }
  if (fehler) return { genannt: abgleich.imText, status: 'nur_textabgleich', abgleich, firmen: [], fehler };
  const ziel = firmen.some((f) => f.ist_ziel);
  const status = ziel === abgleich.imText ? 'sicher' : 'unsicher'; // Widerspruch zwischen Extraktion und Textabgleich
  return { genannt: ziel || abgleich.imText, status, abgleich, firmen };
}

// Namen zusammenführen: gleiche normalisierte Form oder einer beginnt mit dem anderen (Rechtsform, Zusatz wie "– Atelier du vin").
function kanonisch(namen) {
  const n = [...new Set(namen)].map((x) => ({ x, k: norm(x) })).sort((a, b) => a.k.length - b.k.length);
  const karte = new Map(); const wurzeln = [];
  for (const { x, k } of n) {
    const w = wurzeln.find((r) => k === r.k || (r.k.length >= 5 && k.startsWith(r.k + ' ')));
    if (w) karte.set(x, w.x); else { wurzeln.push({ x, k }); karte.set(x, x); }
  }
  return karte;
}

export function bericht(b, laeufe) {
  const karte = kanonisch(laeufe.flatMap((l) => (l.ausw?.firmen ?? []).map((f) => f.name)));
  // laeufe: [{dienst, frage, antwort, ausw}]
  const proDienst = {};
  for (const l of laeufe) {
    const p = (proDienst[l.dienst] ??= { laeufe: 0, genannt: 0, unsicher: 0, fehler: 0, ohne_uebersicht: 0, nach_frage: {}, nach_ebene: {}, nach_stil: {}, nach_thema: {}, konkurrenz: {}, quellen: {} });
    if (l.fehler) { p.fehler++; continue; }
    if (l.antwort.keine_uebersicht) { p.ohne_uebersicht++; continue; }
    if (l.frage.art === 'thema') { // Themenläufe zählen nur im Themenabschnitt, nicht in der Hauptzahl.
      const t = (p.nach_thema[l.frage.thema] ??= { laeufe: 0, genannt: 0, konkurrenz: {}, quellen: {} }); t.laeufe++; if (l.ausw.genannt) t.genannt++;
      for (const x of l.ausw.firmen) if (!x.ist_ziel && x.gleiche_branche !== false) { const nm = karte.get(x.name) ?? x.name; t.konkurrenz[nm] = (t.konkurrenz[nm] || 0) + 1; }
      for (const q of l.antwort.quellen) { const h = q.domain || host(q.url); if (h) t.quellen[h] = (t.quellen[h] || 0) + 1; }
      continue;
    }
    if (l.frage.stil === 'ohne_ort') { // Fragen ohne Ortsangabe zählen nicht in die Hauptzahl, nur in «nach Frageform».
      const f0 = (p.nach_frage[l.frage.id] ??= { laeufe: 0, genannt: 0 }); f0.laeufe++; if (l.ausw.genannt) f0.genannt++;
      const s0 = (p.nach_stil.ohne_ort ??= { laeufe: 0, genannt: 0 }); s0.laeufe++; if (l.ausw.genannt) s0.genannt++;
      for (const q of l.antwort.quellen) { const h = q.domain || host(q.url); if (h) p.quellen[h] = (p.quellen[h] || 0) + 1; }
      continue;
    }
    p.laeufe++;
    if (l.ausw.genannt) p.genannt++;
    if (l.ausw.status === 'unsicher') p.unsicher++;
    const f = (p.nach_frage[l.frage.id] ??= { laeufe: 0, genannt: 0 }); f.laeufe++; if (l.ausw.genannt) f.genannt++;
    const eb = (p.nach_ebene[l.frage.art === 'direkt' ? 'direkt' : l.frage.ebene ?? 'stadt'] ??= { laeufe: 0, genannt: 0 }); eb.laeufe++; if (l.ausw.genannt) eb.genannt++;
    const st = (p.nach_stil[l.frage.stil ?? (l.frage.art === 'direkt' ? 'name' : l.frage.ebene ?? 'stadt')] ??= { laeufe: 0, genannt: 0 }); st.laeufe++; if (l.ausw.genannt) st.genannt++;
    for (const x of l.ausw.firmen) if (!x.ist_ziel && x.gleiche_branche !== false) { const nm = karte.get(x.name) ?? x.name; p.konkurrenz[nm] = (p.konkurrenz[nm] || 0) + 1; }
    for (const q of l.antwort.quellen) { const h = q.domain || host(q.url); if (h) p.quellen[h] = (p.quellen[h] || 0) + 1; }
  }
  for (const p of Object.values(proDienst)) {
    p.erwaehnungsrate = p.laeufe ? `${p.genannt} von ${p.laeufe}` : 'keine Läufe';
    p.konkurrenz_top5 = Object.entries(p.konkurrenz).sort((a, b) => b[1] - a[1]).slice(0, 5);
    p.quellen_top8 = Object.entries(p.quellen).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const raten = Object.values(p.nach_frage).map((f) => f.genannt / f.laeufe);
    p.spannweite_je_frage = raten.length ? [Math.min(...raten), Math.max(...raten)] : null;
    for (const t of Object.values(p.nach_thema)) {
      t.konkurrenz_top5 = Object.entries(t.konkurrenz).sort((a, b) => b[1] - a[1]).slice(0, 5);
      t.quellen_top8 = Object.entries(t.quellen).sort((a, b) => b[1] - a[1]).slice(0, 8);
      delete t.konkurrenz; delete t.quellen;
    }
    delete p.konkurrenz; delete p.quellen;
  }
  return proDienst;
}

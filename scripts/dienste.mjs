// Ein Adapter pro Dienst. Jeder liefert { text, quellen: [url], kosten_usd }.
// Schlüssel: OpenAI und Perplexity setzt in dieser Umgebung der Proxy ein (Platzhalter genügt),
// Gemini und SerpApi kommen aus GEMINI_API_KEY und SERPAPI_API_KEY.
export const warte = (ms) => new Promise((r) => setTimeout(r, ms));
// POST mit Wiederholung bei 429 und 5xx (Ratenlimit, Überlast). Schlüssel stehen nie in Fehlertexten.
export const post = async (url, body, headers) => {
  for (let versuch = 1; ; versuch++) {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    const t = await r.text();
    if (r.ok) return JSON.parse(t);
    if ((r.status === 429 || r.status >= 500) && versuch < 5 && (!/quota/i.test(t) || versuch < 3)) { await warte(/quota/i.test(t) ? 20000 : 1500 * 2 ** versuch); continue; }
    throw new Error(`${url.split('?')[0]} -> ${r.status}: ${t.slice(0, 300)}`);
  }
};

export const MODELLE = { openai: 'gpt-5.4-mini', gemini: 'gemini-3.5-flash', perplexity: 'fast-search', extraktion: 'gemini-3.5-flash-lite' };

export async function openai(frage) {
  const d = await post('https://api.openai.com/v1/responses', {
    model: MODELLE.openai,
    tools: [{ type: 'web_search', user_location: { type: 'approximate', country: 'CH' } }],
    input: frage,
  }, { authorization: `Bearer ${process.env.OPENAI_API_KEY ?? 'proxy'}` });
  let text = '', quellen = [];
  for (const o of d.output ?? []) {
    if (o.type !== 'message') continue;
    for (const c of o.content ?? []) {
      text += c.text ?? '';
      for (const a of c.annotations ?? []) if (a.type === 'url_citation') quellen.push(a.url);
    }
  }
  const u = d.usage ?? {};
  return { text, quellen: [...new Set(quellen)], tokens: { in: u.input_tokens, out: u.output_tokens }, suchen: 1 };
}

export async function gemini(frage) {
  const d = await post(`https://generativelanguage.googleapis.com/v1beta/models/${MODELLE.gemini}:generateContent?key=${process.env.GEMINI_API_KEY}`, {
    contents: [{ parts: [{ text: frage }] }],
    tools: [{ google_search: {} }],
  }, {});
  const c = d.candidates?.[0];
  const text = (c?.content?.parts ?? []).map((p) => p.text ?? '').join('');
  const quellen = (c?.groundingMetadata?.groundingChunks ?? []).map((g) => g.web?.uri).filter(Boolean);
  const u = d.usageMetadata ?? {};
  return { text, quellen: [...new Set(quellen)], tokens: { in: u.promptTokenCount, out: u.candidatesTokenCount }, suchen: c?.groundingMetadata?.webSearchQueries?.length ?? 0 };
}

export async function perplexity(frage) {
  const d = await post('https://api.perplexity.ai/v1/responses', { preset: MODELLE.perplexity, input: frage },
    { authorization: `Bearer ${process.env.PERPLEXITY_API_KEY ?? 'proxy'}` });
  let text = '', quellen = [];
  for (const o of d.output ?? []) {
    if (o.type === 'search_results') quellen.push(...(o.results ?? []).map((r) => r.url));
    if (o.type === 'message') for (const c of o.content ?? []) text += c.text ?? '';
  }
  return { text, quellen: [...new Set(quellen)], kosten_usd: d.usage?.cost?.total_cost, tokens: { in: d.usage?.input_tokens, out: d.usage?.output_tokens } };
}

// Google-KI-Übersicht über SerpApi: erst die Suche, dann (falls nötig) der Abruf über page_token.
export async function google(frage) {
  const key = process.env.SERPAPI_API_KEY;
  const q = new URLSearchParams({ engine: 'google', q: frage, location: 'Switzerland', gl: 'ch', hl: 'de', google_domain: 'google.ch', api_key: key });
  let r = await (await fetch(`https://serpapi.com/search.json?${q}`)).json();
  let abrufe = 1;
  let ao = r.ai_overview;
  if (ao?.page_token) {
    const q2 = new URLSearchParams({ engine: 'google_ai_overview', page_token: ao.page_token, api_key: key });
    const r2 = await (await fetch(`https://serpapi.com/search.json?${q2}`)).json();
    ao = r2.ai_overview ?? ao; abrufe++;
  }
  if (!ao?.text_blocks && !ao?.references) return { text: '', quellen: [], keine_uebersicht: true, abrufe, lokal: (r.local_results?.places ?? []).map((p) => p.title) };
  const text = (ao.text_blocks ?? []).map((b) => b.snippet ?? (b.list ?? []).map((l) => l.snippet ?? l.title ?? '').join('\n')).join('\n');
  const quellen = (ao.references ?? []).map((x) => x.link).filter(Boolean);
  return { text, quellen: [...new Set(quellen)], abrufe, lokal: (r.local_results?.places ?? []).map((p) => p.title) };
}

export const DIENSTE = { openai, gemini, perplexity, google };

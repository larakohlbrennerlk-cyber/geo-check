// Abfragen an die vier Quellen. Jeder Dienst liefert { text, quellen:[{url,titel}], kosten_usd, modell }.
// Schlüssel kommen aus Umgebungsvariablen: OPENAI_API_KEY, GEMINI_API_KEY, PERPLEXITY_API_KEY, SERPAPI_API_KEY.
const MODELLE = {
  openai: process.env.GEO_OPENAI_MODELL || 'gpt-5-mini',
  gemini: process.env.GEO_GEMINI_MODELL || 'gemini-3.5-flash-lite',
  perplexity: process.env.GEO_PERPLEXITY_MODELL || 'perplexity/sonar',
};

async function post(url, headers, body, zeitlimit = 120000) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(zeitlimit) });
  const t = await r.text();
  if (!r.ok) throw new Error(`${r.status} ${t.slice(0, 200)}`);
  return JSON.parse(t);
}

async function openai(frage) {
  const d = await post('https://api.openai.com/v1/responses', { authorization: `Bearer ${process.env.OPENAI_API_KEY || 'x'}` },
    { model: MODELLE.openai, tools: [{ type: 'web_search', search_context_size: 'low', user_location: { type: 'approximate', country: 'CH' } }], max_tool_calls: 1, reasoning: { effort: 'low' }, input: frage });
  const quellen = new Map(); let text = ''; let suchen = 0;
  for (const o of d.output ?? []) {
    if (o.type === 'web_search_call') suchen++;
    for (const c of o.content ?? []) {
      if (c.type !== 'output_text') continue;
      text += c.text;
      for (const a of c.annotations ?? []) if (a.type === 'url_citation') quellen.set(a.url, a.title || '');
    }
  }
  // Suchgebühr 10 USD pro 1000 Suchen (Stand Konzept); Tokenpreise nicht hinterlegt.
  return { text, quellen: [...quellen].map(([url, titel]) => ({ url, titel })), kosten_usd: suchen * 0.01, tokens: d.usage, suchen, modell: d.model };
}

async function gemini(frage) {
  const d = await post(`https://generativelanguage.googleapis.com/v1beta/models/${MODELLE.gemini}:generateContent`,
    { 'x-goog-api-key': process.env.GEMINI_API_KEY },
    { contents: [{ parts: [{ text: frage }] }], tools: [{ google_search: {} }] });
  const c = d.candidates?.[0];
  const text = (c?.content?.parts ?? []).map((p) => p.text ?? '').join('');
  // Gemini liefert Weiterleitungslinks; der Titel ist die Domain der Quelle.
  const quellen = (c?.groundingMetadata?.groundingChunks ?? []).filter((g) => g.web).map((g) => ({ url: g.web.uri, titel: g.web.title || '', domain: g.web.title || '' }));
  return { text, quellen, kosten_usd: null, tokens: d.usageMetadata, modell: MODELLE.gemini };
}

async function perplexity(frage) {
  const d = await post('https://api.perplexity.ai/v1/responses', { authorization: `Bearer ${process.env.PERPLEXITY_API_KEY || 'x'}` },
    { model: MODELLE.perplexity, tools: [{ type: 'web_search' }], input: frage });
  let text = ''; const quellen = new Map();
  for (const o of d.output ?? []) {
    if (o.type === 'search_results') for (const r of o.results ?? []) quellen.set(r.url, r.title || '');
    if (o.type === 'message') for (const c of o.content ?? []) if (c.type === 'output_text') text += c.text;
  }
  return { text, quellen: [...quellen].map(([url, titel]) => ({ url, titel })), kosten_usd: d.usage?.cost?.total_cost ?? null, tokens: d.usage, modell: d.model };
}

// Google-KI-Übersicht über SerpApi. Manchmal kommt sie erst mit einem zweiten Aufruf (page_token).
async function serpapi(frage) {
  const key = process.env.SERPAPI_API_KEY;
  const get = async (p) => {
    const r = await fetch(`https://serpapi.com/search.json?${new URLSearchParams({ ...p, api_key: key })}`, { signal: AbortSignal.timeout(90000) });
    const t = await r.text(); if (!r.ok) throw new Error(`${r.status} ${t.slice(0, 200)}`); return JSON.parse(t);
  };
  let abfragen = 1;
  let d = await get({ engine: 'google', q: frage, google_domain: 'google.ch', gl: 'ch', hl: 'de' });
  let ai = d.ai_overview;
  if (ai?.page_token && !ai.text_blocks) { abfragen++; ai = (await get({ engine: 'google_ai_overview', page_token: ai.page_token })).ai_overview; }
  if (!ai?.text_blocks) return { text: '', quellen: [], keine_uebersicht: true, kosten_usd: abfragen * 0.025, abfragen, modell: 'serpapi/google' };
  const flat = (bl) => bl.flatMap((b) => [b.snippet, ...(b.list ?? []).map((l) => (l.title ? `${l.title}: ` : '') + (l.snippet ?? '')), ...(b.text_blocks ? [flat(b.text_blocks)] : [])]).filter(Boolean).join('\n');
  const text = flat(ai.text_blocks);
  const quellen = (ai.references ?? []).map((r) => ({ url: r.link, titel: r.title || '' }));
  return { text, quellen, kosten_usd: abfragen * 0.025, abfragen, modell: 'serpapi/google' };
}

export const DIENSTE = { openai, gemini, perplexity, google_ki: serpapi };
export { MODELLE };

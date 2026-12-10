import { domain } from './auswertung.mjs';

const KI_CRAWLER = ['GPTBot', 'OAI-SearchBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended'];
const get = async (url) => {
  try {
    const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; geo-check-pilot)' }, redirect: 'follow', signal: AbortSignal.timeout(15000) });
    return { status: r.status, text: r.ok ? await r.text() : '', url: r.url };
  } catch (e) { return { status: 0, text: '', error: String(e.message ?? e) }; }
};
const sichtbarerText = (html) => html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

export function robotsRegeln(robots) {
  // Einfache Auswertung: pro User-Agent-Gruppe, ob "Disallow: /" gilt.
  const gesperrt = new Set(); let agents = [];
  for (const zeile of robots.split(/\r?\n/)) {
    const l = zeile.replace(/#.*/, '').trim(); if (!l) continue;
    const [k, ...v] = l.split(':'); const key = k.toLowerCase().trim(), val = v.join(':').trim();
    if (key === 'user-agent') { if (agents.length && agents.at(-1).done) agents = []; agents.push({ name: val, done: false }); }
    else { agents.forEach((a) => (a.done = true)); if (key === 'disallow' && val === '/') agents.forEach((a) => gesperrt.add(a.name.toLowerCase())); }
  }
  return KI_CRAWLER.filter((c) => gesperrt.has(c.toLowerCase()) || gesperrt.has('*'));
}

export async function seitencheck(betrieb) {
  const basis = betrieb.website.startsWith('http') ? betrieb.website : `https://${betrieb.website}`;
  const start = await get(basis);
  const o = new URL(start.url || basis).origin;
  const robots = await get(`${o}/robots.txt`);
  const sitemap = await get(`${o}/sitemap.xml`);
  const html = start.text;
  const text = sichtbarerText(html);
  const jsonld = [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  const jsonldTypen = jsonld.flatMap((j) => { try { const d = JSON.parse(j); return [].concat(d['@graph'] ?? d).map((x) => x['@type']).flat(); } catch { return []; } }).filter(Boolean);
  const seiten = [...sitemap.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).slice(0, 5);
  return {
    abruf: { status: start.status, url: start.url, fehler: start.error },
    textlaenge_html: text.length,
    inhalt_fehlt_im_html: start.status === 200 && text.length < 400, // Befund: Inhalt wird per JavaScript nachgeladen
    preise_auf_startseite: /(CHF|Fr\.)\s?\d|\d+\s?(CHF|Fr\.)/i.test(text),
    datum_sichtbar: /(aktualisiert|stand:|©\s?20\d\d|20\d\d)/i.test(text),
    h1_h2: (html.match(/<h[12][ >]/gi) ?? []).length,
    jsonld_typen: jsonldTypen,
    localbusiness: jsonldTypen.some((t) => /LocalBusiness|HairSalon|BeautySalon|Store|Restaurant|Dentist|Physician|NursingHome/i.test(String(t))),
    robots_status: robots.status,
    robots_sperrt_ki: robots.status === 200 ? robotsRegeln(robots.text) : [],
    sitemap_status: sitemap.status, sitemap_seiten: seiten,
    domain: domain(basis),
  };
}

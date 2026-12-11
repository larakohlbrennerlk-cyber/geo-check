// Seitencheck: einfacher Abruf (nur HTML, wie die meisten KI-Crawler), bis zu 5 Seiten aus der Sitemap.
const KI_CRAWLER = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'PerplexityBot', 'Google-Extended'];
const UA = 'Mozilla/5.0 (compatible; GEO-Check/0.1)';

export async function hole(url) {
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
    const text = r.ok ? await r.text() : '';
    const gesperrt = r.status === 403 || /<title[^>]*>\s*(Verifying your connection|Attention Required|Just a moment)/i.test(text);
    return { ok: r.ok && !gesperrt, status: r.status, url: r.url, text: gesperrt ? '' : text, gesperrt };
  } catch (e) { return { ok: false, status: 0, url, text: '', fehler: String(e.message || e) }; }
}

function robotsGesperrt(robots) {
  // Gruppenweise lesen: gesperrt = Disallow: / in einer Gruppe, die den Bot oder * nennt.
  const gruppen = []; let g = null;
  for (const roh of robots.split('\n')) {
    const z = roh.split('#')[0].trim(); const m = z.match(/^([A-Za-z-]+)\s*:\s*(.*)$/); if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === 'user-agent') { if (!g || g.regeln.length) { g = { agents: [], regeln: [] }; gruppen.push(g); } g.agents.push(v.toLowerCase()); }
    else if (g && (k === 'disallow' || k === 'allow')) g.regeln.push([k, v]);
  }
  const res = {};
  for (const bot of KI_CRAWLER) {
    const eigene = gruppen.find((x) => x.agents.includes(bot.toLowerCase()));
    const gr = eigene ?? gruppen.find((x) => x.agents.includes('*'));
    res[bot] = gr ? (gr.regeln.some(([k, v]) => k === 'disallow' && v === '/') && !gr.regeln.some(([k, v]) => k === 'allow' && v === '/') ? 'gesperrt' : 'erlaubt') : 'erlaubt';
    if (!eigene && gr) res[bot] += ' (über *)';
  }
  return res;
}

const text = (html) => html.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

function seite(html, url) {
  const t = text(html);
  const jsonld = [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => { try { return JSON.parse(m[1]); } catch { return null; } }).filter(Boolean);
  const typen = JSON.stringify(jsonld).match(/"@type":\s*"?\[?"?([A-Za-z]+)/g)?.map((s) => s.replace(/.*"/, '').replace(/[^A-Za-z]/g, '')) ?? [];
  const erster = (html.match(/<p[^>]*>([\s\S]*?)<\/p>/i)?.[1] ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return {
    url, zeichen_text: t.length,
    html_fast_leer: t.length < 400,
    h1: (html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? '').replace(/<[^>]+>/g, '').trim().slice(0, 120),
    zwischentitel: (html.match(/<h[23][ >]/gi) || []).length,
    preise: /\b(CHF|Fr\.|SFr\.?)\s?\d|\d+\s?(CHF|Franken)|ab\s+\d+\.-/i.test(t),
    datum_sichtbar: /(aktualisiert|stand|zuletzt geändert|updated)[^.]{0,40}\d{4}|\b\d{1,2}\.\s?\d{1,2}\.\s?20\d{2}\b/i.test(t),
    frage_antwort: /<(details|summary)\b|FAQPage|häufige fragen|faq/i.test(html),
    schema_typen: [...new Set(typen)],
    bewertung_schema: /aggregateRating/i.test(html),
    bewertungen_im_text: /\b(bewertung|rezension|sterne|kundenstimmen|erfahrungen)\w*/i.test(t),
    gegruendet: /(seit|gegründet|gründung)\s*(19|20)\d{2}/i.test(t),
    telefon: /(\+41|0041|\b0\d{2})[\s.]?\d{2,3}[\s.]?\d{2,3}[\s.]?\d{2}/.test(t),
    adresse: /\b\d{4}\s+[A-ZÄÖÜ][a-zäöüé-]+/.test(t),
    titel: (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').replace(/\s+/g, ' ').trim().slice(0, 160),
    fakten: fakten(t),
    text_anfang: t.slice(0, 600),
    erster_absatz: erster.slice(0, 200),
    enthaelt_ort_und_name: null,
  };
}

// Nur die Startseite einer fremden Domain (für den Konkurrenzvergleich).
export async function startseite(domain) {
  const r = await hole(/^https?:/.test(domain) ? domain : `https://${domain}`);
  return r.ok ? seite(r.text, r.url) : null;
}

// Wörtliche Angaben von der Seite, damit Textentwürfe sie nutzen können (nichts wird ergänzt oder umgerechnet).
function fakten(t) {
  const flach = t.replace(/\s+/g, ' ');
  const st = (re, n = 120) => [...new Set([...flach.matchAll(re)].map((m) => m[0].trim().slice(0, n)))];
  return {
    preise: st(/[^.|•]{0,60}(CHF|Fr\.|SFr\.?)\s?\d[\d.,'\-–]*[^.|•]{0,30}|[^.|•]{0,60}\d+\s?(CHF|Franken)[^.|•]{0,30}/gi).slice(0, 8),
    telefon: st(/(\+4[19]|00[49][19]|\b0\d{2,4})[\s.]?\d{3,4}[\s.]?\d{2,4}[\s.]?\d{0,4}/g, 30).filter((x) => x.replace(/\D/g, '').length >= 9).slice(0, 3),
    adresse: st(/[A-ZÄÖÜ][\wäöüéß.-]+(?:\s[A-ZÄÖÜ]?[\wäöüéß.-]+)?\s\d{1,3}[a-z]?,?\s+\d{4,5}\s+[A-ZÄÖÜ][a-zäöüé-]+/g, 80).slice(0, 2),
    oeffnungszeiten: st(/\b(Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Mo|Di|Mi|Do|Fr|Sa)\.?\s*(bis|[-–])\s*(Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag|Mo|Di|Mi|Do|Fr|Sa|So)\.?[^|•]{0,60}\d{1,2}[:.]\d{2}[^|•]{0,40}/g, 140).slice(0, 3),
  };
}

export async function seitencheck(b) {
  const basis = /^https?:/.test(b.domain) ? b.domain : `https://${b.domain}`;
  const ursprung = new URL(basis).origin;
  const [startseite, robots, sitemap] = await Promise.all([hole(basis), hole(`${ursprung}/robots.txt`), hole(`${ursprung}/sitemap.xml`)]);
  const urls = new Set([startseite.url]);
  const locs = (xml) => [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1]);
  let eintraege = locs(sitemap.text);
  let sitemapInfo = sitemap.ok ? `${eintraege.length} Einträge` : 'keine sitemap.xml';
  if (sitemap.ok && /<sitemapindex/i.test(sitemap.text)) {
    // Sitemap-Index: Unter-Sitemaps laden, "pages" vor "categories" vor dem Rest, reihum je eine Adresse.
    const rang = (u) => (/page/i.test(u) ? 0 : /categor/i.test(u) ? 1 : 2);
    const kinder = (await Promise.all(eintraege.sort((a, b) => rang(a) - rang(b)).slice(0, 5).map(hole))).filter((k) => k.ok).map((k) => locs(k.text));
    sitemapInfo = `Index mit ${kinder.length} Unter-Sitemaps, ${kinder.reduce((n, k) => n + k.length, 0)} Einträge`;
    eintraege = [];
    for (let i = 0; eintraege.length < 10 && kinder.some((k) => k.length > i); i++) for (const k of kinder) if (k[i]) eintraege.push(k[i]);
  }
  for (const u of eintraege) { if (urls.size >= 5) break; if (!/\.(xml|jpg|png|pdf)$/i.test(u)) urls.add(u); }
  const seiten = [];
  for (const u of urls) { const r = u === startseite.url ? startseite : await hole(u); if (r.ok) seiten.push(seite(r.text, u)); }
  for (const s of seiten) s.enthaelt_ort_und_name = null;
  return {
    startseite_erreichbar: startseite.ok, startseite_gesperrt: !!startseite.gesperrt, startseite_status: startseite.status, fehler: startseite.fehler,
    robots_txt: robots.ok ? robotsGesperrt(robots.text) : 'keine robots.txt (alles erlaubt)',
    sitemap: sitemapInfo,
    seiten,
    ortsbezug: ortsbezug(seiten, b),
    befunde: befunde(seiten, robots, b),
  };
}

// Ortsbezug auf allen Ebenen: Stadt, Region, Kanton, Schweiz in Titel, Überschrift oder Seitenanfang der Startseite.
export function ortsbezug(seiten, betrieb = {}) {
  const s0 = seiten[0];
  if (!s0) return [];
  const stadt = String(betrieb.ort || '').replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+(AG|AI|AR|BE|BL|BS|FR|GE|GL|GR|JU|LU|NE|NW|OW|SG|SH|SO|SZ|TG|TI|UR|VD|VS|ZG|ZH)$/, '').trim();
  const gewaehlt = betrieb.ebenen ?? ['stadt', 'region'];
  const ebenen = [['Stadt', stadt, stadt && new RegExp(`\\b${stadt}`, 'i')], ['Region', betrieb.region, betrieb.region && new RegExp(betrieb.region, 'i')], ['Kanton', betrieb.kanton, betrieb.kanton && new RegExp(betrieb.kanton, 'i')], ['Schweiz', 'Schweiz', /schweiz|schweizweit/i]].filter((e) => e[1] && gewaehlt.includes(e[0].toLowerCase()));
  const stelle = [s0.titel, s0.h1, s0.text_anfang].join(' ');
  const gesamt = seiten.map((x) => `${x.titel} ${x.h1} ${x.text_anfang}`).join(' ');
  return ebenen.map(([name, wert, re]) => ({ name, wert, startseite: re.test(stelle), irgendwo: re.test(gesamt) }));
}

// Befunde nach der Tabelle im Konzept, jeweils mit Belegmarke.
function befunde(seiten, robots, betrieb = {}) {
  const b = [];
  const s0 = seiten[0];
  if (!s0) return [{ text: 'Startseite nicht abrufbar', marke: 'technisch' }];
  if (seiten.every((s) => s.html_fast_leer)) b.push({ text: 'Inhalt fehlt im HTML (Seite wird vermutlich erst im Browser aufgebaut, KI-Crawler sehen kaum Text)', marke: 'technische Voraussetzung' });
  const hat = ortsbezug(seiten, betrieb);
  for (const h of hat) {
    if (h.startseite) continue;
    const zusatz = h.irgendwo ? ' (auf einer der anderen geprüften Seiten schon)' : '';
    if (h.name === 'Schweiz') continue; // nur Hinweis, wenn Stadt, Region und Kanton fehlen
    b.push({ text: `${h.name} «${h.wert}» steht weder im Seitentitel noch in der Überschrift noch am Anfang der Startseite${zusatz}`, marke: 'bedingt (Chen und Koudas 2026: Titel und Absätze, die zu den Fragen passen, werden häufiger zitiert)' });
  }
  if (!betrieb.region) b.push({ text: `Angabe zur Region fehlt, die Ebene wird nicht geprüft und nicht gemessen`, marke: 'technisch' });
  if (!seiten.some((s) => s.preise)) b.push({ text: 'Keine Preise oder Preisrahmen auf den geprüften Seiten', marke: 'belegt im Laborversuch (Vishwakarma 2026)' });
  if (!seiten.some((s) => s.datum_sichtbar)) b.push({ text: 'Kein Datum der letzten Aktualisierung sichtbar', marke: 'belegt im Laborversuch (Vishwakarma 2026)' });
  if (!seiten.some((s) => s.schema_typen.some((t) => /LocalBusiness|HairSalon|Store|Restaurant|Organization|Physician|Dentist|BeautySalon/i.test(t)))) b.push({ text: 'Keine strukturierten Daten (LocalBusiness oder passender Untertyp)', marke: 'Konvention, nicht belegt' });
  if (!seiten.some((s) => s.frage_antwort)) b.push({ text: 'Keine Frage-Antwort-Blöcke gefunden', marke: 'Hinweis, Studien widersprechen sich' });
  if (robots.ok) for (const [bot, st] of Object.entries(robotsGesperrt(robots.text))) if (st.startsWith('gesperrt')) b.push({ text: `robots.txt sperrt ${bot}`, marke: 'technische Voraussetzung' });
  return b;
}

// Themenfelder: Katalog, Erkennung auf der Website des Betriebs und Fragenvorlagen je Thema.
// Platzhalter: {ort}, {stelle} (gesuchte Stelle), {lehre} (Lehrberuf), {berufe}, {firma}
import { hole } from './seitencheck.mjs';

export const KATALOG = {
  jobs: {
    name: 'Jobsuche und Arbeitgeber',
    felder: ['stelle'],
    erkennung: /\b(jobs?|stellenangebot\w*|stellenportal|offene[ -]?stellen|karriere|arbeiten[ -]?bei|mitarbeit\w*|bewerbung|work-?with-?us)\b/i,
    fragen: [
      ['Wo finde ich in {ort} eine Stelle als {stelle}?', 'Welche Arbeitgeber in {ort} haben offene Stellen für {stelle}?'],
      ['Welcher Arbeitgeber in {ort} ist für Stellen als {stelle} empfehlenswert?', 'Wo arbeitet man in {ort} als {stelle} gut?'],
    ],
    branche_hinweis: 'Ein Betrieb gilt als gleiche Branche, wenn er in der Gegend als Arbeitgeber für dieselbe Stelle in Frage käme.',
  },
  ausbildung: {
    name: 'Ausbildung und Lernende',
    felder: ['lehre'],
    erkennung: /\b(lehr(e|stelle|stellen|linge)?|lernende|ausbildung|praktik(um|a)|schnupper\w*|berufsbildung)\b/i,
    fragen: [
      ['Wo kann ich in {ort} eine Lehre als {lehre} machen?', 'Welche Lehrstellen als {lehre} gibt es in {ort}?'],
      ['Welcher Betrieb in {ort} bildet Lernende als {lehre} gut aus?', 'Wo kann ich in {ort} als {lehre} schnuppern?'],
    ],
    branche_hinweis: 'Ein Betrieb gilt als gleiche Branche, wenn er in der Gegend für denselben Lehrberuf ausbildet.',
  },
  freiwillige: {
    name: 'Freiwillige und Veranstaltungen',
    felder: [],
    erkennung: /\b(freiwillig\w*|veranstaltung\w*|agenda|anl(ä|ae)sse|events?)\b/i,
    fragen: [
      ['Wo kann ich mich in {ort} freiwillig engagieren?', 'Welche Organisationen in {ort} suchen Freiwillige?'],
      ['Welche öffentlichen Veranstaltungen gibt es in {ort} für ältere Menschen?', 'Wo finde ich in {ort} Anlässe und Treffpunkte für Seniorinnen und Senioren?'],
    ],
    branche_hinweis: 'Ein Betrieb gilt als gleiche Branche, wenn er in der Gegend dasselbe Angebot macht.',
  },
};

const fuelle = (t, v) => t.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? `{${k}}`);

// Erkennung: Navigation der Startseite und Sitemap-Adressen gegen die Muster des Katalogs.
export async function themenErkennen(b) {
  const basis = /^https?:/.test(b.domain) ? b.domain : `https://${b.domain}`;
  const ursprung = new URL(basis).origin;
  const [start, sitemap] = await Promise.all([hole(basis), hole(`${ursprung}/sitemap.xml`)]);
  if (!start.ok) return { ok: false, grund: start.gesperrt ? 'gesperrt' : 'nicht erreichbar', themen: [] };
  const locs = (xml) => [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1]);
  let adressen = locs(sitemap.text);
  if (sitemap.ok && /<sitemapindex/i.test(sitemap.text)) {
    const kinder = (await Promise.all(adressen.slice(0, 5).map(hole))).filter((k) => k.ok).map((k) => locs(k.text));
    adressen = kinder.flat();
  }
  const links = [...start.text.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({ url: new URL(m[1], start.url).href, text: m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() }));
  const quellen = [...links.map((l) => ({ ...l, wo: 'Navigation' })), ...adressen.map((u) => ({ url: u, text: '', wo: 'Sitemap' }))];
  const themen = Object.entries(KATALOG).map(([id, t]) => {
    const treffer = quellen.filter((q) => t.erkennung.test(`${decodeURIComponent(q.url).replace(/^https?:\/\/[^/]+/, '')} ${q.text}`)).slice(0, 3);
    return { id, name: t.name, gefunden: treffer.length > 0, belege: treffer.map((q) => `${q.wo}: ${q.text || q.url}`) };
  });
  return { ok: true, sitemap_adressen: adressen.length, themen };
}

export const HINWEIS_ALLGEMEIN = 'Ein Betrieb gilt als gleiche Branche, wenn er zur selben Kundenfrage in der Gegend in Frage käme.';
export const hinweisFuer = (thema) => KATALOG[thema]?.branche_hinweis ?? HINWEIS_ALLGEMEIN;

// Fragen für gewählte Themen. Ein Eintrag ist entweder eine Kennung aus dem Katalog (Text) oder ein Thema mit eigenen Fragen
// ({ id, name, fragen: [[a, b], [a, b]] }, z. B. aus dem Vorschlag). Fehlende Pflichtfelder ergeben keine Fragen, sondern eine Meldung.
export function themenFragen(b, eintraege) {
  const fragen = [], fehlt = [];
  for (const e of eintraege) {
    const v = { ort: b.ort, firma: b.name, berufe: b.berufe, ...(b.themen_angaben ?? {}) };
    let id, formen;
    if (typeof e === 'string') {
      const t = KATALOG[e]; if (!t) { fehlt.push(`${e}: unbekanntes Thema`); continue; }
      const offen = t.felder.filter((f) => !v[f]);
      if (offen.length) { fehlt.push(`${e}: Angabe fehlt (${offen.join(', ')})`); continue; }
      id = e; formen = t.fragen;
    } else { id = e.id; formen = e.fragen; }
    formen.forEach((paar, i) => paar.forEach((x, f) => fragen.push({ id: `t-${id}${i + 1}${'ab'[f]}`, art: 'thema', thema: id, ebene: 'stadt', leistung: null, text: fuelle(x, v) })));
  }
  return { fragen, fehlt };
}

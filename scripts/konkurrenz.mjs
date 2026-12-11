// Konkurrenzvergleich: Was zeigen die am häufigsten genannten Betriebe auf ihrer Startseite? Nur Seitenabrufe, keine Kosten.
import { norm } from './auswertung.mjs';
import { startseite } from './seitencheck.mjs';

const strip = (u) => (u || '').replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/?#].*$/, '').toLowerCase();

export async function konkurrenzVergleich(b, laeufe, max = 3) {
  const eigen = strip(b.domain);
  const z = new Map();
  for (const l of laeufe) for (const f of l.ausw?.firmen ?? []) {
    if (f.ist_ziel || f.gleiche_branche === false) continue;
    const k = norm(f.name); if (!k) continue;
    const e = z.get(k) ?? { name: f.name, n: 0, domains: new Map() };
    e.n++;
    const d = strip(f.domain);
    if (d && d !== eigen && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) e.domains.set(d, (e.domains.get(d) ?? 0) + 1);
    z.set(k, e);
  }
  const top = [...z.values()].filter((e) => e.domains.size).sort((a, c) => c.n - a.n).slice(0, max);
  const res = await Promise.all(top.map(async (e) => {
    const domain = [...e.domains.entries()].sort((a, c) => c[1] - a[1])[0][0];
    const s = await startseite(domain).catch(() => null);
    if (!s) return null;
    return { name: e.name, domain, laeufe: e.n, preise: s.preise, datum: s.datum_sichtbar, faq: s.frage_antwort, schema: s.schema_typen.length > 0, bewertungen: s.bewertungen_im_text || s.bewertung_schema, gegruendet: s.gegruendet };
  }));
  return res.filter(Boolean);
}

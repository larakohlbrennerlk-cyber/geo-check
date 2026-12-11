// Prüft die Seiten, die die KI zitiert hat: Steht der Betrieb dort? Nur Seitenabrufe, keine KI-Dienste, keine Kosten.
import { norm, host } from './auswertung.mjs';

const KEINE = /^(google|bing|facebook|instagram|youtube|tiktok|linkedin|pinterest|x|twitter|vertexaisearch|wikipedia)$/;
const flach = (s) => String(s || '').toLowerCase().replace(/ö|oe/g, 'o').replace(/ä|ae/g, 'a').replace(/ü|ue/g, 'u').replace(/é|è|ê/g, 'e').replace(/[^a-z0-9]/g, '');
const strip = (u) => (u || '').replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');

async function seitentext(url) {
  try {
    const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; GEO-Check/0.1)' }, redirect: 'follow', signal: AbortSignal.timeout(10000) });
    if (!r.ok) return null;
    const t = (await r.text()).replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ');
    return t.length < 400 ? null : t;
  } catch { return null; }
}

// laeufe: gespeicherte Läufe mit antwort.quellen und ausw.firmen. Gibt höchstens `max` Domains zurück, nach Läufen sortiert.
export async function drittseitenPruefen(b, laeufe, max = 6) {
  const eigen = strip(b.domain || '');
  const eigenKern = norm(eigen.split('.')[0]).replace(/ /g, '');
  const konkurrenz = new Set(laeufe.flatMap((l) => (l.ausw?.firmen ?? []).filter((f) => !f.ist_ziel && f.gleiche_branche !== false).map((f) => norm(f.name).replace(/ /g, ''))));
  // Websites von Mitbewerbern sind keine Verzeichnisse, auf denen man sich eintragen kann: nach Domain und nach Namensanfang (Mövenpick, moevenpick-wein.com) aussortieren.
  const konkDomains = new Set(laeufe.flatMap((l) => (l.ausw?.firmen ?? []).filter((f) => !f.ist_ziel && f.gleiche_branche !== false && f.domain).map((f) => strip(f.domain).toLowerCase())));
  const konkFlach = [...new Set(laeufe.flatMap((l) => (l.ausw?.firmen ?? []).filter((f) => !f.ist_ziel && f.gleiche_branche !== false).map((f) => flach(f.name))))];
  const istMitbewerber = (h) => { const w = flach(h.split('.')[0].split(/[-_]/)[0]); return konkDomains.has(h.toLowerCase()) || (w.length >= 5 && konkFlach.some((k) => k.startsWith(w))); };
  const dom = new Map();
  laeufe.forEach((l, i) => {
    for (const q of l.antwort?.quellen ?? []) {
      const h = (q.domain || host(q.url) || '').replace(/^www\./, '');
      if (!h) continue;
      const kern = norm(h.split('.')[0]).replace(/ /g, '');
      if (!kern || kern === eigenKern || istMitbewerber(h) || KEINE.test(kern) || (kern.length >= 4 && [...konkurrenz].some((k) => k.includes(kern)))) continue;
      const e = dom.get(h) ?? { domain: h, laeufe: new Set(), dienste: new Set(), urls: new Set() };
      e.laeufe.add(i); e.dienste.add(l.dienst); if (q.url && q.url.startsWith('http')) e.urls.add(q.url);
      dom.set(h, e);
    }
  });
  const top = [...dom.values()].sort((a, c) => c.laeufe.size - a.laeufe.size).slice(0, max);
  // Namensvarianten: voller Name, erster Teil vor «-» oder «/», Domainname.
  const namen = [...new Set([b.name, b.name.split(/\s[-–\/|]\s|,/)[0], eigen.split('.')[0]].map((x) => norm(x || '')).filter((x) => x.length >= 4))];
  const konkNamen = [...new Set(laeufe.flatMap((l) => (l.ausw?.firmen ?? []).filter((f) => !f.ist_ziel && f.gleiche_branche !== false).map((f) => norm(f.name))).filter((n) => n.length >= 5 && !namen.some((x) => n.includes(x))))].slice(0, 40);
  return Promise.all(top.map(async (e) => {
    const urls = [...e.urls].slice(0, 2);
    const treffer = []; let konkurrenz_dort = 0;
    for (const u of urls) {
      const t = await seitentext(u);
      if (t === null) { treffer.push('nicht prüfbar'); continue; }
      const n = norm(t);
      if (namen.some((x) => n.includes(x)) || (eigen && t.toLowerCase().includes(eigen))) { treffer.push('genannt'); continue; }
      // Nur als Lücke zählen, wenn die Seite andere Betriebe der Branche nennt (sonst ist sie ein Verzeichnis für etwas anderes).
      const k = konkNamen.filter((x) => n.includes(x)).length;
      konkurrenz_dort = Math.max(konkurrenz_dort, k);
      treffer.push(k >= 2 ? 'nicht genannt' : 'ohne Branchenbezug');
    }
    const betrieb_dort = treffer.includes('genannt') ? 'genannt' : !treffer.length || treffer.every((t) => t === 'nicht prüfbar') ? 'nicht prüfbar' : treffer.includes('nicht genannt') ? 'nicht genannt' : 'ohne Branchenbezug';
    return { domain: e.domain, laeufe: e.laeufe.size, dienste: [...e.dienste], url: urls[0] ?? null, betrieb_dort, konkurrenz_dort };
  }));
}

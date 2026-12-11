// Einschätzung und Massnahmen aus den Messdaten und dem Seitencheck. Reine Regeln, kein Sprachmodell.
// Alle Zahlen stammen aus der Messung; Fakten über den Betrieb stammen nur aus seinen Angaben im Formular.

export const DIENST_NAMEN = { openai: 'ChatGPT', gemini: 'Gemini', perplexity: 'Perplexity', google_ki: 'Google-KI-Übersicht' };

// Eigene Einteilung nach Anteil der Läufe mit Nennung bei Fragen ohne Firmennamen. Kein validierter Wert.
export const STUFEN = [
  { ab: 0.7, wort: 'Gut sichtbar', kurz: 'Die Dienste nennen Ihren Betrieb bei den meisten Fragen.' },
  { ab: 0.35, wort: 'Teilweise sichtbar', kurz: 'Die Dienste nennen Ihren Betrieb bei einem Teil der Fragen.' },
  { ab: 0, wort: 'Selten sichtbar', kurz: 'Die Dienste nennen Ihren Betrieb bei den meisten Fragen nicht.' },
];
const MIN_LAEUFE = 20;

const prozent = (a, b) => (b ? `${Math.round((a / b) * 100)} %` : '');
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

function ebenen(p) {
  if (p.nach_ebene) return p.nach_ebene;
  const e = { stadt: { laeufe: 0, genannt: 0 }, direkt: { laeufe: 0, genannt: 0 } };
  for (const [fid, v] of Object.entries(p.nach_frage ?? {})) { const k = fid.startsWith('d') ? 'direkt' : 'stadt'; e[k].laeufe += v.laeufe; e[k].genannt += v.genannt; }
  return e;
}

function summe(liste, feld) {
  const m = {};
  for (const p of liste) for (const [k, n] of p[feld] ?? []) m[k] = (m[k] || 0) + n;
  return Object.entries(m).sort((a, b) => b[1] - a[1]);
}

const wortliste = (a) => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} und ${a[a.length - 1]}`);

export function einschaetzen(kennzahlen) {
  const dienste = Object.entries(kennzahlen).map(([id, p]) => {
    const offen = Object.entries(ebenen(p)).filter(([k]) => k !== 'direkt').reduce((s, [, v]) => ({ laeufe: s.laeufe + v.laeufe, genannt: s.genannt + v.genannt }), { laeufe: 0, genannt: 0 });
    const direkt = ebenen(p).direkt ?? { laeufe: 0, genannt: 0 };
    return { id, name: DIENST_NAMEN[id] ?? id, ...offen, direkt, fehler: p.fehler ?? 0, ohneUebersicht: p.ohne_uebersicht ?? 0 };
  });
  const mitDaten = dienste.filter((d) => d.laeufe > 0);
  const laeufe = mitDaten.reduce((n, d) => n + d.laeufe, 0), genannt = mitDaten.reduce((n, d) => n + d.genannt, 0);
  const rate = laeufe ? genannt / laeufe : 0;
  const direkt = mitDaten.reduce((s, d) => ({ laeufe: s.laeufe + d.direkt.laeufe, genannt: s.genannt + d.direkt.genannt }), { laeufe: 0, genannt: 0 });
  const genugDaten = laeufe >= MIN_LAEUFE;
  const stufe = genugDaten ? STUFEN.find((s) => rate >= s.ab) : null;

  const saetze = [];
  if (genugDaten) {
    saetze.push(`Bei Fragen, die Ihren Namen nicht nennen, kommt Ihr Betrieb in ${genannt} von ${laeufe} Antworten vor (${prozent(genannt, laeufe)}).`);
    if (mitDaten.length > 1) {
      const sortiert = [...mitDaten].sort((a, b) => b.genannt / b.laeufe - a.genannt / a.laeufe);
      const e = sortiert[0], z = sortiert[sortiert.length - 1];
      saetze.push(`Am häufigsten nennt Sie ${e.name} (${e.genannt} von ${e.laeufe}), am seltensten ${z.name} (${z.genannt} von ${z.laeufe}).`);
    }
  } else saetze.push('Es liegen zu wenige auswertbare Antworten vor, um den Betrieb einzuschätzen.');
  if (direkt.laeufe) saetze.push(direkt.genannt === direkt.laeufe ? `Wer direkt nach Ihrem Namen fragt, bekommt Ihren Betrieb immer genannt (${direkt.genannt} von ${direkt.laeufe} Antworten).` : `Wer direkt nach Ihrem Namen fragt, bekommt Ihren Betrieb in ${direkt.genannt} von ${direkt.laeufe} Antworten genannt.`);
  const kon = summe(mitDaten.map((d) => kennzahlen[d.id]), 'konkurrenz_top5').slice(0, 3);
  if (genugDaten && rate < 0.95 && kon.length) saetze.push(`Stattdessen werden vor allem ${wortliste(kon.map(([n]) => n))} genannt (${kon[0][0]}: ${kon[0][1]} Antworten).`);

  const hinweise = [];
  for (const d of dienste) {
    if (!d.laeufe && d.fehler) hinweise.push(`${d.name} konnte nicht ausgewertet werden, ${d.fehler} ${d.fehler === 1 ? 'Abfrage ist' : 'Abfragen sind'} fehlgeschlagen. Die Einschätzung stützt sich auf die übrigen Dienste.`);
    else if (d.fehler) hinweise.push(`Bei ${d.name} ${d.fehler === 1 ? 'ist 1 Abfrage' : `sind ${d.fehler} Abfragen`} fehlgeschlagen.`);
    if (d.ohneUebersicht) hinweise.push(`Bei ${d.ohneUebersicht} Abfragen zeigte Google keine KI-Übersicht. Sie sind nicht eingerechnet.`);
  }
  return { stufe, rate, genannt, laeufe, saetze, hinweise, dienste, konkurrenz: kon };
}

// Quellen, bei denen ein Eintrag oder eine Nennung sinnvoll sein kann: nicht die eigene Seite, keine Konkurrenz, keine Suchmaschine oder Netzwerke.
const KEINE_DRITTSEITE = /^(google|bing|facebook|instagram|youtube|tiktok|linkedin|pinterest|x|twitter|vertexaisearch|wikipedia)$/;
function drittseiten(kennzahlen, betrieb, konkurrenzNamen, mindestLaeufe) {
  const eigen = norm(String(betrieb.domain || '').replace(/^https?:\/\//, '').replace(/^www\./, '').split('.')[0]);
  const kon = konkurrenzNamen.map(norm).filter((k) => k.length > 3);
  return summe(Object.values(kennzahlen), 'quellen_top8').filter(([d]) => {
    const wurzel = norm(d.replace(/^www\./, '').split('.')[0]);
    if (!wurzel || wurzel === eigen || KEINE_DRITTSEITE.test(wurzel)) return false;
    return !kon.some((k) => wurzel.includes(k) || k.includes(wurzel));
  }).filter(([, n]) => n >= Math.max(3, Math.round(0.1 * (mindestLaeufe || 0)))).slice(0, 3);
}

const STUFE_BELEG = {
  labor: 'Im Laborversuch belegt',
  bedingt: 'Bedingt belegt',
  hinweis: 'Hinweis, nicht gesichert',
  technik: 'Technische Voraussetzung, Wirkung nicht untersucht',
};

const LOKAL_TYPEN = /LocalBusiness|HairSalon|BeautySalon|Store|Restaurant|Physician|Dentist|Bakery|CafeOrCoffeeShop|HealthAndBeautyBusiness|HomeAndConstructionBusiness|Plumber|Electrician|Florist|ArtGallery|EntertainmentBusiness|NursingHome|LodgingBusiness/i;

export function massnahmen({ kennzahlen, betrieb, seitencheck, einschaetzung, geprueft, texte }) {
  const m = [];
  const s = seitencheck && !seitencheck.keine_website ? seitencheck : null;
  const seiten = s?.seiten ?? [];
  const ort = String(betrieb.ort || '').replace(/\s+[A-Z]{2}$/, '');

  if (s && seiten.length) {
    const gesperrt = Object.entries(s.robots_txt && typeof s.robots_txt === 'object' ? s.robots_txt : {}).filter(([, v]) => String(v).startsWith('gesperrt')).map(([b]) => b);
    if (gesperrt.length) m.push({
      id: 'robots', titel: 'KI-Crawler in der robots.txt zulassen',
      warum: `Ihre robots.txt sperrt ${wortliste(gesperrt)}. Was gesperrt ist, kann der Dienst nicht lesen.`,
      tun: 'Bitten Sie die Person, die Ihre Website betreut, die Sperre für diese Crawler zu entfernen, wenn Sie in KI-Antworten vorkommen wollen.',
      aufwand: 'etwa 10 Minuten, Webdienstleister', beleg: { stufe: 'technik', text: STUFE_BELEG.technik },
      baustein: { titel: 'Zeilen für die robots.txt', sprache: 'robots.txt', code: gesperrt.map((b) => `User-agent: ${b}\nAllow: /`).join('\n\n'), hinweis: 'Ersetzt die bisherige Sperre für diese Crawler. Entwurf, bitte prüfen.' },
    });
    if (seiten.every((x) => x.html_fast_leer)) m.push({
      id: 'html', titel: 'Texte im Quelltext der Seite lesbar machen',
      warum: 'Die abgerufenen Seiten enthalten fast keinen Text, die Inhalte entstehen vermutlich erst im Browser. Die meisten KI-Crawler führen kein JavaScript aus.',
      tun: 'Fragen Sie Ihre Webdienstleisterin, ob die Texte ohne JavaScript im HTML stehen. Wenn nicht, braucht die Seite serverseitiges Rendern.',
      aufwand: 'abhängig von der Website, Webdienstleister', beleg: { stufe: 'technik', text: STUFE_BELEG.technik },
    });
    const ohneOrt = (s.ortsbezug ?? []).filter((o) => !o.startseite && o.name !== 'Schweiz');
    if (ohneOrt.length) m.push({
      id: 'ort', titel: `${wortliste(ohneOrt.map((o) => `«${o.wert}»`))} in Seitentitel und erste Zeilen schreiben`,
      warum: `Auf Ihrer Startseite ${ohneOrt.length > 1 ? 'stehen' : 'steht'} ${wortliste(ohneOrt.map((o) => `«${o.wert}»`))} weder im Seitentitel noch in der Hauptüberschrift noch am Textanfang. In einer Studie wurden Seiten häufiger zitiert, deren Titel und Absätze zur gestellten Frage passen.`,
      tun: `Nennen Sie im Titel und im ersten Satz, was Sie anbieten und wo, in den Worten Ihrer Kundschaft. Zum Beispiel: «${(betrieb.leistungen ?? [])[0] ?? 'Ihre Leistung'} in ${ort}».`,
      aufwand: 'etwa 15 Minuten', beleg: { stufe: 'bedingt', text: `${STUFE_BELEG.bedingt} (Chen und Koudas 2026, Aggarwal 2024)` },
    });
    if (!seiten.some((x) => x.preise)) m.push({
      id: 'preise', titel: 'Preise oder einen Preisrahmen auf die Seite schreiben',
      warum: 'Auf den geprüften Seiten steht kein Preis. Fragen nach den Kosten gehören zu den Fragen, die Ihre Kundschaft der KI stellt. Steht der Preis nicht auf Ihrer Seite, kann die KI ihn von dort nicht nennen.',
      tun: 'Schreiben Sie Preise oder «ab»-Preise zu Ihren Hauptleistungen, mit Franken und in einem normalen Textabsatz, nicht nur in einem Bild.',
      aufwand: 'etwa 30 Minuten', beleg: { stufe: 'labor', text: `${STUFE_BELEG.labor} (Vishwakarma 2026)` },
    });
  }

  const dritt = drittseiten(kennzahlen, betrieb, (einschaetzung?.konkurrenz ?? []).map(([n]) => n), einschaetzung?.laeufe);
  const mind = Math.max(3, Math.round(0.1 * (einschaetzung?.laeufe || 0)));
  const fehlt = (geprueft ?? []).filter((g) => g.betrieb_dort === 'nicht genannt' && g.laeufe >= mind).slice(0, 3);
  const steht = (geprueft ?? []).filter((g) => g.betrieb_dort === 'genannt').slice(0, 3);
  if (fehlt.length) m.push({
    id: 'dritt', titel: `Auf ${wortliste(fehlt.map((g) => g.domain))} fehlt Ihr Betrieb`,
    warum: `Diese Seiten wurden in den Antworten zitiert (${wortliste(fehlt.map((g) => `${g.domain}: ${g.laeufe} Antworten`))}) und nennen andere Betriebe Ihrer Branche, Ihren aber nicht.${steht.length ? ` Auf ${wortliste(steht.map((g) => g.domain))} stehen Sie.` : ''}`,
    tun: `Legen Sie dort einen Eintrag an oder bitten Sie um Aufnahme, mit Name, Ort, Leistungen und Preisen gleich wie auf Ihrer Website.${fehlt[0].url && !/vertexaisearch/.test(fehlt[0].url) ? ` Zitiert wurde zum Beispiel ${fehlt[0].url}.` : ''} Prüfen Sie kurz von Hand, ob der Eintrag nicht unter anderem Namen läuft. Ein Eintrag allein garantiert keine Nennung.`,
    aufwand: 'ein bis zwei Stunden', beleg: { stufe: 'hinweis', text: `${STUFE_BELEG.hinweis} (Chen 2025, Kumar 2026)` },
  });
  else if (!geprueft?.length && dritt.length) m.push({
    id: 'dritt', titel: `Eintrag bei ${wortliste(dritt.map(([d]) => d))} prüfen`,
    warum: `Die Dienste zitieren ${wortliste(dritt.map(([d, n]) => `${d} (${n} Antworten)`))}. Wir haben nicht geprüft, ob Ihr Betrieb dort steht.`,
    tun: 'Suchen Sie Ihren Betrieb auf diesen Seiten. Fehlt er oder sind die Angaben veraltet, ergänzen Sie Name, Ort, Leistungen und Preise gleich wie auf Ihrer Website. Ein Eintrag allein garantiert keine Nennung.',
    aufwand: 'ein bis zwei Stunden', beleg: { stufe: 'hinweis', text: `${STUFE_BELEG.hinweis} (Chen 2025, Kumar 2026)` },
  });

  if (s && seiten.length) {
    if (!seiten.some((x) => x.datum_sichtbar)) m.push({
      id: 'datum', titel: 'Ein Datum der letzten Aktualisierung sichtbar machen',
      warum: 'Auf den geprüften Seiten steht kein Datum zur letzten Änderung. In einem Laborversuch wurden Seiten mit sichtbarem Aktualisierungsdatum häufiger zitiert.',
      tun: 'Schreiben Sie bei Preisen, Öffnungszeiten und Angeboten «Stand: Monat Jahr» dazu und halten Sie es aktuell.',
      aufwand: 'etwa 10 Minuten', beleg: { stufe: 'labor', text: `${STUFE_BELEG.labor} (Vishwakarma 2026)` },
    });
    if (!seiten.some((x) => x.schema_typen.some((t) => LOKAL_TYPEN.test(t)))) m.push({
      id: 'schema', titel: 'Strukturierte Daten für Ihren Betrieb ergänzen',
      warum: `In den geprüften Seiten steht kein Eintrag, der Ihren Betrieb mit Adresse und Öffnungszeiten beschreibt${seiten.some((x) => x.schema_typen.length) ? ` (gefunden: ${[...new Set(seiten.flatMap((x) => x.schema_typen))].slice(0, 4).join(', ')})` : ''}. Die Wirkung auf KI-Antworten ist in den Studien widersprüchlich.`,
      tun: 'Lassen Sie den Baustein unten im Kopfbereich Ihrer Startseite einsetzen. Die mit BITTE ERGÄNZEN markierten Angaben müssen Sie selbst eintragen, wir erfinden keine.',
      aufwand: 'etwa 30 Minuten, Webdienstleister', beleg: { stufe: 'technik', text: 'Technische Voraussetzung, Studien widersprüchlich (Yu 2026, Martinez 2026)' },
      baustein: {
        titel: 'Strukturierte Daten (JSON-LD)', sprache: 'html',
        code: `<script type="application/ld+json">\n${JSON.stringify({ '@context': 'https://schema.org', '@type': 'LocalBusiness', name: betrieb.name, url: betrieb.domain ? `https://${betrieb.domain}` : 'BITTE ERGÄNZEN', address: { '@type': 'PostalAddress', streetAddress: 'BITTE ERGÄNZEN', postalCode: 'BITTE ERGÄNZEN', addressLocality: ort }, telephone: 'BITTE ERGÄNZEN', openingHours: 'BITTE ERGÄNZEN, zum Beispiel Mo-Fr 09:00-18:00' }, null, 2)}\n</script>`,
        hinweis: 'Entwurf, bitte prüfen. Name, Ort und Adresse müssen genau so lauten wie auf Ihrer Website und in Ihren Einträgen.',
      },
    });
    if (!seiten.some((x) => x.frage_antwort)) {
      const l = (betrieb.leistungen ?? []).slice(0, 2);
      m.push({
        id: 'faq', titel: 'Häufige Fragen mit kurzen Antworten auf die Seite stellen',
        warum: 'Auf den geprüften Seiten fehlen Frage-Antwort-Blöcke. Die Studien dazu widersprechen sich, deshalb ist das die schwächste Empfehlung.',
        tun: 'Beantworten Sie die Fragen, die Kundinnen wirklich stellen, in ein bis zwei Sätzen. Die Antworten müssen Sie selbst ausfüllen.',
        aufwand: 'etwa eine Stunde', beleg: { stufe: 'hinweis', text: `${STUFE_BELEG.hinweis} (Yu 2026, Vishwakarma 2026)` },
        baustein: { titel: 'Entwurf für den Fragenteil', sprache: 'text', code: [...l.flatMap((x) => [`Was kostet ${x} in ${ort}?\nBITTE ERGÄNZEN: Preis oder Preisrahmen, Stand`, `Wie lange dauert ${x}?\nBITTE ERGÄNZEN`]), `Wo finde ich ${betrieb.name}?\nBITTE ERGÄNZEN: Adresse, Anreise, Öffnungszeiten`].join('\n\n'), hinweis: 'Nur Fragen. Alle Antworten stammen von Ihnen.' },
      });
    }
    if (!seiten.some((x) => x.bewertungen_im_text || x.bewertung_schema)) m.push({
      id: 'bewertungen', titel: 'Bewertungen sammeln und auf der Seite zeigen',
      warum: 'Auf den geprüften Seiten stehen keine Kundenstimmen. Eine Studie zu Restaurants fand einen Zusammenhang zwischen der Zahl der Bewertungen und der Aufnahme in KI-Empfehlungen.',
      tun: 'Bitten Sie zufriedene Kundschaft um eine Bewertung bei Google und zeigen Sie einige Stimmen auf Ihrer Website.',
      aufwand: 'laufend, wenige Minuten pro Woche', beleg: { stufe: 'bedingt', text: `${STUFE_BELEG.bedingt}, Studie zu Restaurants (Pitenin 2026)` },
    });
  }
  // Textentwürfe aus dem Bericht (Sprachmodell, Fakten nur aus den Angaben, Lücken als Platzhalter).
  if (texte) {
    const hinweis = 'Entwurf. Nur Angaben aus Ihrem Formular, alles in [BITTE ERGÄNZEN] fehlt und stammt von Ihnen. Vor dem Veröffentlichen lesen und anpassen.';
    const d = m.find((x) => x.id === 'dritt');
    if (d) d.baustein = { titel: 'Beschreibung für das Verzeichnis', sprache: 'text', code: texte.eintrag, hinweis };
    const f = m.find((x) => x.id === 'faq');
    if (f && texte.faq?.length) { f.baustein = { titel: 'Entwurf für den Fragenteil', sprache: 'text', code: texte.faq.map((x) => `${x.frage}\n${x.antwort}`).join('\n\n'), hinweis }; f.tun = 'Prüfen Sie die Antworten und ergänzen Sie die markierten Stellen. Kürzen oder streichen Sie, was nicht stimmt.'; }
    m.push({ id: 'ueber', titel: 'Abschnitt «Über uns» mit Art, Ort und Leistungen schreiben', warum: 'Die Dienste ordnen einen Betrieb anhand dessen ein, was auf der Seite über ihn steht. Ein kurzer Abschnitt mit Art, Ort und Leistungen macht die Zuordnung eindeutig.', tun: 'Setzen Sie den Abschnitt auf die Startseite oder auf eine Seite «Über uns» und ergänzen Sie die markierten Stellen.', aufwand: 'etwa 30 Minuten', beleg: { stufe: 'hinweis', text: `${STUFE_BELEG.hinweis} (Kumar 2026)` }, baustein: { titel: 'Entwurf «Über uns»', sprache: 'text', code: texte.ueber_uns, hinweis } });
  }
  return m;
}

export function auswerten({ bericht, betrieb, seitencheck }) {
  const einschaetzung = einschaetzen(bericht.kennzahlen);
  if (betrieb.modus === 'kurz') einschaetzung.hinweise.unshift('Das ist ein Kurzcheck: Gemini und Perplexity, jede Frage einmal. ChatGPT und die Google-Übersicht fehlen, die Schwankung zwischen Antworten ist nicht sichtbar. Der Vollcheck misst gründlicher.');
  if (!betrieb.region) einschaetzung.hinweise.push('Sie haben keine Region angegeben, gemessen wurde deshalb nur mit Ihrem Ort.');
  const ks = bericht.konkurrenz_seiten ?? [];
  const eigeneSeiten = seitencheck && !seitencheck.keine_website ? seitencheck.seiten ?? [] : [];
  if (ks.length >= 2 && eigeneSeiten.length) {
    const start = eigeneSeiten[0];
    const wort = (n) => `${n} von ${ks.length}`;
    const namen = ks.map((k) => k.name).join(', ');
    const merkmale = [
      ['Preise', (k) => k.preise, !start.preise],
      ['ein Datum der letzten Aktualisierung', (k) => k.datum, !start.datum_sichtbar],
      ['strukturierte Daten', (k) => k.schema, !start.schema_typen.length],
      ['Frage-Antwort-Blöcke', (k) => k.faq, !start.frage_antwort],
      ['Bewertungen', (k) => k.bewertungen, !start.bewertungen_im_text && !start.bewertung_schema],
    ].map(([n, f, fehlt]) => [n, ks.filter(f).length, fehlt]).filter(([, c, fehlt]) => fehlt && c >= Math.ceil(ks.length / 2));
    if (merkmale.length) einschaetzung.hinweise.push(`Wir haben die Startseiten der am häufigsten genannten Mitbewerber geöffnet (${namen}). ${merkmale.map(([n, c]) => `${wort(c)} zeigen ${n}`).join('; ')}. Ihre Startseite zeigt das nicht. Das ist ein Vergleich von drei Seiten und kein Beleg für eine Ursache.`);
  }
  return { einschaetzung, massnahmen: massnahmen({ kennzahlen: bericht.kennzahlen, betrieb, seitencheck, einschaetzung, geprueft: bericht.drittseiten, texte: bericht.texte }) };
}

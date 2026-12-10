# geo-check

Website für KMU: Test der Sichtbarkeit in KI-Antworten (GEO) und Optimierung der eigenen Inhalte.

## Stack

- Astro (statisch), Hosting auf Cloudflare Pages (Projekt `geo-check`, `geo-check-avk.pages.dev`)
- Geplant: Cloudflare Worker und D1 für Tests und Ergebnisse (Token braucht dafür D1- und Workers-Rechte)

## Befehle

```bash
npm install
npm run dev      # lokal
npm run build    # nach dist/
npm run deploy   # Build und Upload nach Cloudflare Pages (CLOUDFLARE_API_TOKEN und CLOUDFLARE_ACCOUNT_ID als Umgebungsvariablen)
```

## Messskript (Bauplan Schritt 1)

```bash
NODE_USE_ENV_PROXY=1 node scripts/messung.mjs betriebe/<betrieb>.json --laeufe 3
# Optionen: --dienste openai,gemini,perplexity,google  --max-fragen N  --google-laeufe 1  --parallel 2  --ohne-seitencheck
```

Das Skript stellt die Kundenfragen (`scripts/fragen.mjs`), liest die Antworten (`scripts/dienste.mjs`), zieht Firmen und Quellen als JSON (`scripts/auswertung.mjs`), prüft die Website (`scripts/seitencheck.mjs`) und schreibt alles nach `ergebnisse/` (nicht im Repo). Schlüssel kommen aus Umgebungsvariablen: `GEMINI_API_KEY`, `SERPAPI_API_KEY`, optional `OPENAI_API_KEY`, `PERPLEXITY_API_KEY`, `ANTHROPIC_API_KEY`. `NODE_USE_ENV_PROXY=1` nur nötig, wo ein Proxy die Schlüssel einsetzt (Claude-Code-Cloud).

Keine Tokens im Repo.

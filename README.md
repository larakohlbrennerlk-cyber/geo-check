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

Keine Tokens im Repo.

# Cookies

Cookies is a private intelligence search interface for researching authoritative public information and browser-local documents without ads, profiles, or tracking.

**Live website:** [cookies-private-intelligence.vercel.app](https://cookies-private-intelligence.vercel.app)

## Features

- Federated public search across SEC EDGAR, Federal Register, USAspending, FEC, ProPublica nonprofit records, Wikimedia, and market data services
- Browser-local private search for TXT, Markdown, CSV, JSON, and HTML files
- Combined public and private research with clear provenance labels
- Cited cross-source summaries and result explanations
- Advanced source, authority, date, phrase, and query-operator filters
- Session-only saved queries, monitored topics, and collected records
- Responsive, dependency-free static interface

## Privacy

Private-file searches run entirely in the browser. Selected files are held only in memory, are never uploaded, and are cleared when the page is refreshed or closed.

Public and combined searches send the search query to the public data providers identified in the interface. The project does not include analytics, advertising, cookies, user profiles, or persistent browser storage.

## Run Locally

No build step or package installation is required. Open `index.html` in a browser.

## Deployment

The site is deployed as a static Vercel project. Pushes can be redeployed from the Vercel dashboard or with:

```powershell
vercel --prod
```

## Project Structure

- `index.html` - application structure and accessible controls
- `app.js` - search providers, ranking, filtering, private-file indexing, and workspace behavior
- `styles.css` - core responsive styles
- `premium.css` - Cookies visual system and layout refinements
- `cookies-logo.svg` - brand mark and favicon
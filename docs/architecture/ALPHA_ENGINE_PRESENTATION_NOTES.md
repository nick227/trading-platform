# Alpha Engine presentation: recommendations for the maintainer

Status: recommendations from the Visual Hierarchy release (VH1–VH9, December 2026). Alpha Engine
presentation (`app/src/features/alphaEnginePublic/*`) is owned by its maintainer (Antigravity); TradeLoom's
shared design system and the rest of the application are owned elsewhere. Nothing here has been changed in
Alpha Engine code. Each item names what we saw on production (`/alpha-engine/stocks/NVDA`, 375px and
1280px, 2026-12-06) and the rule it would follow. See `PRODUCT_UNIFICATION.md` → Visual system for the rules.

## What already works

- The full research file reads as one document with sections rather than a dashboard.
- Contradictory findings sit beside the conclusion they qualify.
- The 50%/80% band is drawn once, with a plain caption and the close marked.
- Verdict labels are in sentence case.

## Recommendations, most visible first

1. **One conclusion in the lede.** The calibrated range sentence appears twice: once in the lede ("Calibrated
   1-month uncertainty spans 106.83 to 179.31…") and again as the first line of *Expected price range*.
   Keep it in the section with its chart; the lede states the company finding only.
2. **Prose dates and money.** The lede uses ISO dates ("last filed … on 2026-08-26") and bare prices
   ("106.83 to 179.31"). In prose: "Aug 26, 2026" and "$106.83 to $179.31", as the rest of TradeLoom does
   (`sessionDate`, `money` in `ui/format`). ISO dates stay right for tables and data exports.
3. **Neutral percentile bars.** *How NVDA compares* fills every bar in the action violet, so five bars read
   as five calls to action. The accent is reserved for actions and the analyst's own series (approved
   rule: "preserve the existing violet accent, with restrained semantic colors where meaningful"). Use
   ink or a neutral gray fill; mark the company's position, not the whole bar.
4. **"SEC XBRL filings" → "SEC filings".** `StockDossierPage.jsx:221` ("Show all N SEC XBRL filings").
   XBRL is the transport format, not something a reader needs.
5. **Methodology and experiment history behind disclosures.** On a phone the file is 4.5 screens before
   the reader reaches the history table. The page already folds two sections; extending that, keep the
   conclusion, range, comparison and contradictions open and fold method notes and experiment history,
   ideally in the same ruled disclosure the analyst profile uses
   (`.rk-disclosure` in `styles/research.css`, a line that opens).
6. **Type scale.** Alpha Engine pages use 9 text sizes on the stock file; the rest of the product uses the
   8 `--tl-fs-*` tokens in `styles/product.css` (meta 13, ui 15, input 16, read 18, section 22, lead,
   title, figure). Converting literal sizes to those tokens would align the two without a redesign; the
   `visual-density` e2e contract shows how we check it.
7. **Source line on charts.** TradeLoom research charts now name their source under the plot
   (`Figure`'s `source` in `ui/research/charts.jsx`). The Alpha Engine range and comparison charts would
   benefit from the same line.

## How to verify

`CI=1 npx playwright test -c playwright.config.js e2e/visual-density.spec.js` runs the type-scale and
line-length contract; adding the Alpha Engine stock file to its page list would hold these pages to the
same standard.

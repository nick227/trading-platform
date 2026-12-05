# Alpha Engine Evidence Gateway & Research Ledger Provenance Contract

> **Contracts:** `tradeloom-alpha-evidence-gateway/v1`, `engine-ledger-provenance/v1`, `alpha-engine-research-knowledge/v1`, `alpha-engine-market-research/v1.2`  
> **Scope:** Coordinated Phase 1 integration boundary between Alpha Engine quantitative infrastructure and Claude's TradeLoom `researchLedger` / agent lifecycle.

## 1. Purpose & Separation of Concerns

- **Alpha Engine** owns statistical calculations, historical base rates, calibrated price ranges, market regime classification, portfolio risk estimation, and the Canonical Research Knowledge Registry (`GET /api/research/knowledge`).
- **TradeLoom Evidence Gateway** (`server/src/services/ai/evidence/alphaEngineEvidenceGateway.js`) provides bounded, cutoff-safe, deterministic readers and formats provenance for persistence.
- **Claude's `researchLedger`** (`server/src/services/researchLedger/`) owns persistent agent state (`objective`, `thesis`, `question`, `watch_item`, `plan`, `evaluation`, `outlook`) and personality methodologies.

---

## 2. Gateway Functions & Bounded Agent Tools

| Tool ID | Source ID (`agentInformationCatalog.js`) | Gateway Reader | Cutoff & Bounds |
|---|---|---|---|
| `get_research_knowledge` | `engine_knowledge` | `readResearchKnowledge` | `asOfSession` filters forward & lab items; max 25 findings, <= 14 KB |
| `get_historical_base_rates` | `engine_base_rates` | `readHistoricalBaseRates` | Exact `symbol` + `asOfSession`; validates `v1` / `v1.1` / `v1.2` |
| `get_market_regime` | `engine_regime` | `readMarketRegime` | `lookbackDays` in `1..90`; rejects regime history dates `> asOfSession` |
| `get_portfolio_risk` | `engine_portfolio_risk` | `readPortfolioRisk` | Reads `ctx.portfolio.positions` only (1..40 positive long positions) |

All four tools respect `researchToolGateway.js` limits (`MAX_TOOL_BYTES = 16,384`, `MAX_TOTAL_BYTES = 64,000`) and never modify Alpha Engine or database state.

---

## 3. Research Ledger Provenance Handoff (`engine-ledger-provenance/v1`)

After MR1 (`feat/research-ledger`) lands on `main`, any caller (agent runtime or research partner session) can convert any Evidence Gateway output via `formatEngineEvidenceForLedger(record, { session })` and pass it directly to `researchLedger.recordEvidence(...)`:

```js
import { formatEngineEvidenceForLedger } from '../ai/evidence/alphaEngineEvidenceGateway.js'
import { recordEvidence } from '../researchLedger/ledger.js'

const provenance = formatEngineEvidenceForLedger(gatewayRecord, { session })
await recordEvidence({
  ownerKind,
  ownerId,
  sourceKind: provenance.sourceKind, // always 'engine'
  sourceRef: provenance.sourceRef,   // stable canonical key <= 300 chars
  session: provenance.session,       // YYYY-MM-DD
  title: provenance.title,           // <= 300 chars
  summary: provenance.summary,       // <= 1200 chars
  url: provenance.url,               // null
  observedAt: provenance.observedAt  // ISO timestamp or null
})
```

### Canonical `sourceRef` Patterns (Deduplicated per Owner)
- Knowledge snapshot: `alpha-engine:knowledge:<asOfSession|latest>:<category|all>:<status|all>`
- Base rates + range: `alpha-engine:base-rates:<TICKER>:<YYYY-MM-DD>`
- Market regime: `alpha-engine:regime:<TICKER>:<YYYY-MM-DD>`
- Portfolio risk: `alpha-engine:portfolio-risk:<YYYY-MM-DD>:<SORTED_TICKERS>`
- Specific finding/lab run: `alpha-engine:pit-findings:<H_ID>` | `alpha-engine:lab-run:<RUN_ID>` | `alpha-engine:lab-closed:<ID>`

---

## 4. Contract Compatibility & Staggered Deployment

- `agentAnalyticalContext.js` accepts `alpha-engine-market-research/v1`, `v1.1`, and `v1.2`, preserving `priceRange`, `rangeReliability`, `marketState`, `directionalSignal`, `baseRates`, `regime`, and `summary`.
- `readResearchKnowledge` and `GET /api/alpha-engine/public/evidence` fall back cleanly to `/api/console/summary` (`fallback: 'console_summary'`) if `/api/research/knowledge` returns `404`/`501` during staggered deployment.

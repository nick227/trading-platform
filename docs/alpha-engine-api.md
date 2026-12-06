# Alpha Engine API Integration (Superseded)

> **Status: Superseded.** This early draft described a hypothetical `https://api.alpha-engine.com/v1` service with JWT bearer auth and `/strategies` / `/predictions` endpoints that is **not** used in production.

For current, verified integration contracts, see:

1. **TradeLoom Server Evidence Gateway, Public Proxy Routes & Frontend Architecture:**  
   [`docs/architecture/alpha-engine-evidence-gateway-contract.md`](architecture/alpha-engine-evidence-gateway-contract.md)
   - Server Gateway: `server/src/services/ai/evidence/alphaEngineEvidenceGateway.js` (`server/src/clients/engine.js` with `X-Internal-Key` internal authentication)
   - Public TradeLoom Proxy: `server/src/routes/alphaEnginePublic.js` (`/api/alpha-engine/public/*`)
   - Public Frontend Portal: `app/src/features/alphaEnginePublic/` (`/alpha-engine`)
2. **Alpha Engine Quantitative Repository & Internal HTTP API (`/api/research/*`):**  
   `alpha-engine/docs/research/ALPHA_ENGINE_HANDBOOK.md` and `alpha-engine/docs/contracts/`

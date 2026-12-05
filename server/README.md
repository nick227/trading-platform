# Trading Platform Backend

A production-ready trading platform API built with Fastify, Prisma, and MySQL.

## Tech Stack

- **Framework**: Fastify (Node.js)
- **ORM**: Prisma
- **API Spec**: OpenAPI 3.0 (auto-generated)
- **Architecture**: Loaders pattern (declarative, generic)
- **Database**: MySQL

## Quick Start

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Setup environment variables**
   ```bash
   cp .env.example .env
   # Edit .env with your database and engine URLs
   ```

3. **Setup database**
   ```bash
   npm run db:generate  # Generate Prisma client
   npm run db:push      # Push schema to database
   ```

4. **Start development server**
   ```bash
   npm run dev
   ```

The server will be available at `http://localhost:3000` with API docs at `http://localhost:3000/docs`.

## Available Scripts

- `npm run dev` - Start development server with hot reload
- `npm run build` - Build for production
- `npm run start` - Start production server
- `npm run db:generate` - Generate Prisma client
- `npm run db:push` - Push schema changes to database
- `npm run db:studio` - Open Prisma Studio

## API Endpoints

### Core Resources
- `GET /api/strategies` - List strategies
- `GET /api/predictions` - List predictions (may be derived from rankings when engine predictions are unavailable)
- `GET /api/portfolios` - List portfolios
- `GET /api/bots` - List trading bots
- `GET /api/executions` - List trade executions

### Documentation
- `GET /docs` - Interactive Swagger UI
- `GET /docs/json` - OpenAPI JSON spec

## Environment Variables

```bash
DATABASE_URL="mysql://root:password@localhost:3306/trading_platform"
ENGINE_URL="http://localhost:8090"
OLD_ENGINE_URL="http://localhost:8000"
PORT=3000
```

## Architecture

The backend follows a clean architecture pattern:

- **Loaders**: Declarative setup for Fastify, Prisma, and routes
- **Services**: Business logic layer
- **Routes**: API endpoint definitions with validation
- **Utils**: Shared utilities (ID generation, pagination, validation)
- **Clients**: External service integrations (alpha-engine)

## Database Schema

The platform supports:
- Users and portfolios
- Trading strategies and predictions
- Automated trading bots with rules
- Trade executions and events
- Comprehensive audit trails

See `prisma/schema.prisma` for the complete schema.

## Development Notes

- Uses ES modules (`"type": "module"`)
- TypeScript support with strict configuration
- Auto-generated OpenAPI documentation
- Cursor-based pagination for performance
- Soft deletes for data integrity

## Per-user historical simulation

The `SimulationAccount` migration (`20261122150000_simulation_accounts`) must be applied
before running this version of the API or worker. Regenerate Prisma with
`npm run db:generate`. The migration adds one account per `User`, with a foreign key,
starting cash, replay session, saved replay clock, and optional account risk limits.
It does not rewrite any existing portfolios or executions.

Set `BROKER_MODE=simulated` on the API and worker, and
`WORKER_ORDER_PROCESSING=simulated` on the worker. A global replay session is no
longer required for users with persisted accounts. Missing account/session configuration
refuses execution; a configured simulation owner never falls through to Alpaca if the
process mode is changed.

Create an account **before creating bots or orders**, authenticated as its owner:

```http
POST /api/account/simulation
Content-Type: application/json

{"session":"2026-11-19","startingCash":10000,"riskLimits":{"maxOrderNotional":500,"maxSessionNotional":5000}}
```

`GET /api/account/simulation` returns the authenticated owner's configuration.
No client-supplied owner ID is used. Identical create requests are idempotent;
changing the session, balance, or limits after creation returns 409. Users with existing
bots or executions need an explicit migration, rather than a balance reset. Existing
users without an account retain `SIM_REPLAY_SESSION` / `SIM_STARTING_CASH` compatibility
behavior; remove these defaults for a deployment that requires explicit account setup.

The current replay is a fixed daily-close experiment, not an advancing intraday clock.
Account-specific quotes and research are isolated by owner/session. Portfolio and bot
valuations use that session's close; value history excludes later sessions. Time-window
rules use the saved clock. The live-only trend-regime rule refuses historical replay
without as-of evidence. Legacy environment-only accounts retain their previous valuation
behavior. Resetting accounts, advancing sessions and multiple accounts per user are not
implemented.

The fill rows are the durable cash ledger: starting cash minus buy notional plus sell
proceeds minus fees and commission. Persisted-account submissions lock the owner row,
recheck stop/state/ownership, buying power, holdings and account limits, and save the
accepted fill before returning. A new broker instance reconciles by owner and client order
ID. `maxSessionNotional` limits gross filled notional (buys plus sells) for that replay
session; `maxOrderNotional` limits each fill. Existing user risk settings, bot limits and
user-wide emergency stops remain in force. Clearing a stop does not resume bots.

Verification:

```bash
npm test
# Against a disposable *_test database populated with the current schema:
SIMULATION_TEST_DATABASE_URL='mysql://USER:PASSWORD@127.0.0.1:3306/tradeloom_test' node scripts/verifySimulationAccounts.mjs
```

The integration suite covers simultaneous SPY replays, account authorization, separate
balances and risk limits, emergency-stop isolation, missing data, configuration immutability,
mode-switch refusal and restart reconstruction. The database harness uses four processes,
10 accounts, 50 bots, two sessions and 200 submission attempts, then checks 50 durable fills,
owner-specific balances, reconciliation after process exit and competing cash debits.
This is a submission/reconciliation workload, not proof of durable scheduling, backup restore,
or complete production capacity. It uses a deterministic price provider instead of live Alpha Engine.

# Shared paper order component contract

Version: 1. Status: implementation contract for the manual paper restoration MRs.

## Ownership and delivery

- Codex owns `app/src/features/orders/components/PaperOrderTicket.jsx`, its supporting hooks, the existing OrderTicket/OrderConfirm refactor, execution services, validation, simulation lifecycle, tests, and Portfolio workspace integration.
- Cursor owns Stocks, individual stock pages, component placement, and surrounding visual integration. Cursor imports the component; it does not create another submit path or copy its account/preview logic.
- Work in separate branches and worktrees. Do not modify or reset the existing shared checkout. Coordinate interface changes by updating this document in a PR before changing consumers.
- Delivery order: this contract PR, MR 1 execution boundary, MR 2 reusable interface, MR 3 Portfolio integration. Cursor can prepare imports against this contract while the implementation MRs land.

## React interface

Default export: `app/src/features/orders/components/PaperOrderTicket.jsx`.

```tsx
type PaperOrderMode = 'immediate' | 'target_price' | 'conditional';
type PaperOrderSide = 'buy' | 'sell';
type PaperOrderReceipt = {
  id: string;
  portfolioId: string;
  ticker: string;
  direction: PaperOrderSide;
  status: string; // persisted execution status, never inferred from HTTP success
  quantity: number;
  price: number; // reference price, not a fill
  filledQuantity?: number | null;
  filledPrice?: number | null;
  cancelReason?: string | null;
};
type PaperOrderTicketProps = {
  symbol: string;                 // normalized internally; changes reset preview
  name?: string;                  // display label only
  portfolioId?: string | null;    // omitted = user's default INTERNAL simulation account
  initialSide?: PaperOrderSide;   // default buy
  initialMode?: PaperOrderMode;   // default immediate
  onRecorded?: (receipt: PaperOrderReceipt) => void;
  onStatusChange?: (receipt: PaperOrderReceipt) => void;
  onClose?: () => void;
  className?: string;
};
```

`symbol` and `portfolioId` are reactive. A change invalidates the previous preview and outstanding account load; stale responses must never update the new account. `initialSide` and `initialMode` initialize a new ticket; hosts may use a React `key` to start a fresh draft. Callbacks are optional, do not submit orders, and are not awaited for execution success. Rendering requires the existing authenticated app context; no new provider is required.

```jsx
<PaperOrderTicket
  key={`${portfolioId ?? 'default-paper'}:${symbol}`}
  symbol={symbol}
  name={companyName}
  portfolioId={portfolioId}
  onRecorded={() => refreshRecentActivity()}
  onStatusChange={() => refreshPortfolio()}
/>
```

The component includes entry, preview/confirmation and recorded status. Hosts must not navigate to a second confirmation or independently POST the same draft. The existing Orders and OrderConfirm routes remain compatible consumers of the same paper workflow. Layout is an embeddable panel without page-level navigation or fixed positioning; hosts choose drawer, column or inline placement.

## Account and preview context

The component loads an authenticated, uncached account snapshot scoped to user and portfolio, including account ID/name, `environment: internal_sim`, active status, simulated cash, available cash after reservations, total holdings, manually sellable holdings after reservations, pending orders and supported modes. The default resolves to the internal paper portfolio even if an external broker is connected. Explicit foreign, live, external brokerage, inactive or missing accounts fail closed; no fallback to a different account.

Prices and observations come from existing server market data. Hosts must not pass cash, holdings, broker-connected flags, authorization, fill prices or account identity inferred from a stock payload. Preview shows account, symbol, side, mode, quantity, reference price and its timestamp/session, estimated value, available cash and sellable shares. Reference price is not a promised fill. The server revalidates eligibility and authoritative price before recording an intent.

## Paper transaction modes

All modes are simulated only and use the existing execution gateway, internal simulator and execution records.

| Mode | Draft fields and semantics | Admission and presentation |
| --- | --- | --- |
| `immediate` | Positive quantity; execute using an explicit server-provided simulation price model/observation. | Initial restoration mode. Show the actual model (e.g. latest session close), session and simulated label. Never imply a live-market fill. |
| `target_price` | Positive quantity and `targetPrice`; buy at or below target, sell at or above target. | Requires durable server trigger evaluation and cancellation capability. Display as waiting until triggered, not filled or immediately executable. |
| `conditional` | Positive quantity plus `{ field: 'price', operator: 'gte' \| 'lte', value: number }`. Trigger a simulated market transaction when the condition is met. | Requires durable server condition evaluation. Trigger price is not a guaranteed execution price. No client timers or arbitrary executable predicates. |

Capability gating is mandatory. The initial MRs restore `immediate`; `target_price` and `conditional` are stable interface values but remain visibly unavailable until the existing server lifecycle supports them end to end. An unsupported initial mode shows an explanation and blocks submission; it must never silently submit as immediate. Adding a server capability requires updating this contract and its acceptance coverage. Legacy LIMIT/STOP/scheduling controls must not advertise unsupported behavior.

## Validation and lifecycle

UI states: `loading`, `ready`, `invalid`, `preview`, `submitting`, `recorded`, `error`, and `unsupported_mode`. Loading or unavailable account/price data blocks preview and submission. Reject nonfinite/nonpositive quantity, insufficient unreserved cash, insufficient manually attributable shares, inactive account, unavailable price and unsupported mode. Server safety checks remain authoritative, including emergency stop, risk caps, authorization, portfolio ownership, stale-data policy, reservations and live containment.

Each confirmed draft gets a stable request identity retained across transport retries. A double click or retried response produces one execution and one reservation. Editing after recording starts a new draft/identity. Unknown outcomes retain identity and show a retry/recovery path; never report a failed request as a cancelled execution.

`onRecorded` fires once when the server returns a persisted receipt; queued means recorded, not filled. `onStatusChange` fires when subsequent persisted status changes, including filled, refused, cancelled, failed or needs_reconciliation. The component polls through the existing authenticated execution API and cleans up on unmount/account change. Fill quantity and price are shown only from recorded fills. Cancellation uses the existing cancel intent endpoint; cancel requested is distinct from cancelled.

## Integration responsibilities and acceptance

Cursor places the ticket on Stocks/stock detail, passes symbol and explicit portfolio selection when available, and refreshes surrounding data via callbacks. Cursor must preserve the simulated label, validation explanations, preview and persisted status UI. Codex supplies styling hooks through `className` and owns internal accessibility and lifecycle behavior.

Codex integrates Portfolio holdings, balances and recent activity with the same selected account and authoritative accounting. Preserve Manual, Agents, Rules, Sync and Lists attribution; manual orders cannot impersonate another source or sell another owner's lots. A host may refresh on every status callback; callbacks never imply a cash mutation in browser state.

Acceptance uses paper fixtures only: no credentials required for internal simulation; isolation across users and portfolios; refresh after account/symbol changes; buy/sell/partial-fill accounting; reservation and oversell rejection; emergency stop and risk refusal; duplicate submission and retry recovery; queued versus filled presentation; unavailable modes; callback cleanup; independent stock-page and Portfolio placements. No new execution system or live-account acceptance tests.

## Implemented HTTP surface (MR 2)

- `GET /api/orders/context?ticker=SYMBOL&portfolioId=ID`: authenticated, private/no-store snapshot. Returns `{ data: { portfolio: { id, name, environment, status }, simulated, supportedModes, cash, availableCash, holdings, manualHoldings, sellableShares, pendingOrders, observation, priceError } }`. Omit portfolioId to resolve default internal paper. Observation is `{ symbol, price, session, source, model: 'daily_close' }`; null blocks preview.
- `POST /api/executions`: `{ ticker, direction: 'buy' | 'sell', quantity, price, portfolioId, requestId }`. The price must match the current server simulation close. Request identity is scoped to user and portfolio and retained across unknown outcomes; changing quantity/side/symbol under that identity is rejected.
- `GET /api/executions/:id` and `POST /api/executions/:id/cancel`: existing authenticated status/cancellation APIs. Queued receipts trigger `onRecorded`; later status/filled-quantity/cancellation updates trigger `onStatusChange`.
- The shared ticket requires no broker credentials or new React provider. The existing AuthProvider supplies the user identity for browser recovery storage. Hosts must keep the simulated transaction panel distinct from live/delayed market research prices.

## Portfolio-scoped refresh (MR 3)

`GET /api/portfolios/paper-default` resolves the internal paper account independently of broker connections. `GET /api/account/valuation?portfolioId=ID` returns an owned internal account's holdings, cash, available cash after reservations, FIFO performance and identity. `GET /api/executions?portfolioId=ID` scopes recorded activity to that same account. Omitted portfolio ID on the legacy valuation endpoint retains its previous account-selection behavior and must not be used to infer the ticket's selected account.

Cursor's `useStockDetail`/`StockHolding` integration should resolve the default internal account on initial load and pass `receipt.portfolioId` when refreshing holdings from either callback. The shared ticket already uses the internal account; an unscoped stock holdings refresh can otherwise display an external account alongside it. Codex verified Cursor's PaperOrderSlot mounting through Chromium without changing Cursor-owned stock files and posted this follow-up on PR #208.

Portfolio workspace account selection, the ticket, balance/holdings requests and recent transactions share one explicit portfolio ID. Existing Agents, Rules, Sync and Lists sections remain intact. Execution records retain `origin`, `sourceType`, `sourceId` and `botId`; manual admission writes `origin: manual`, `sourceType: MANUAL` and cannot accept caller-supplied attribution. Source labels are presentation only and never change lot ownership.

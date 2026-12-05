# Research ledger (shared research domain)

The research ledger is the persistent research state for TradeLoom agents. Platform
personalities and Research Partners both use it. Code: `server/src/services/researchLedger/`.

## Owners

| ownerKind | ownerId | Read API |
| --- | --- | --- |
| `platform_agent` | personality handle (`victor`) | `GET /api/public/profiles/:handle/research` (public) |
| `research_partner` | `ResearchPartner.id` | `GET /api/research-partners/:id/research-ledger` (owner only) |

There is no foreign key to either owner. Re-provisioning a bot or archiving a partner never
touches research history, and neither lifecycle constrains the other.

## Records

| Kind | Statuses (initial → terminal) | Must contain |
| --- | --- | --- |
| `objective` | active, paused → achieved, abandoned | question, success criteria, review cadence |
| `thesis` | forming, investigating → active, under_review → confirmed, invalidated, expired, abandoned | statement; invalidation conditions once active |
| `question` | open, investigating → answered, abandoned | question; answer when answered |
| `watch_item` | scheduled, prep → occurred → reviewed, cancelled | event type; expectation before it occurs; outcome when reviewed |
| `plan` | armed → triggered → executed, expired, cancelled | condition, action, size (≤ 20% of capital), expiry |
| `evaluation` | recorded | period, summary |
| `outlook` | published | stance |

Rules enforced in `lifecycle.js` and `ledger.js`:

- **Append-only.** Every change writes a `ResearchLedgerRevision`. Writers pass the revision
  they read (`expectedRevision`); a stale write fails with `LEDGER_CONFLICT`.
- **Closed entries stay closed.** A terminal status refuses further revisions.
- **Frozen expectations.** A watch item's expectation cannot change once the event has
  occurred. A plan's condition, action and size cannot change after it triggers.
- **Labeled dates.** `eventDate` requires `eventDateBasis` (`confirmed` or `estimated`).
- **Paper only.** Plans always carry `venue: 'paper_simulation'`. The ledger grants no trade
  authority; execution stays with the existing simulation and its safeguards.
- **Uncalibrated conviction.** Thesis conviction is stored with `convictionBasis: 'uncalibrated'`.

## Evidence and links

`ResearchLedgerEvidence` stores each source once per owner (keyed by source kind and reference).
`ResearchLedgerLink` relates records:

- evidence → entry: `supports`, `contradicts`, `informs`
- entry → entry, same owner: `serves`, `tests`, `answers`, `refines`, `supersedes`, `evaluates`
- entry → entry across owners of the same kind: `challenges`, `cites` (for example Marcus
  challenging another personality's thesis)

## Methodologies

`methodologies.js` defines each personality's research methodology: mentality, horizon, review
cadence, turnover budget, method, wake conditions, thesis requirements, self-evaluation and two
standing objectives. Inputs are marked `available` (wired today) or `planned` (not connected
yet), and the profile UI shows that status. Standing objectives are seeded idempotently by
`ensurePlatformAiPersonalities` with `actor: 'mandate'`.

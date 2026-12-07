# 04. Session Desk Schema and State Contract

**Owners:** Engineering and Product  
**Status:** Locked baseline, 2026-12-07. Bound by doc 01.  
**Purpose:** Tables, lifecycle, and the UI snapshot. Week 1 implements this outline as a Prisma migration in `trading-platform`.

Money and prices use `Decimal`, matching platform cash columns. The only platform foreign key is `SessionBudgetProfile.userId` → `User.id`. There is no foreign key to `Portfolio`, `Bot`, `Execution`, or `BotRule`.

---

## 1. Lifecycle

```text
[PRE_MARKET_LOCK]
       │  user confirms the engine plan and session budget
       ▼
[WAITING_FOR_ZONE] ◄─────────────────────────┐
       │  price enters the locked zone       │  price leaves the zone with no confirm
       ▼                                     │
[IN_ZONE] ───────────────────────────────────┘
       │  all 4 gates true, and state is not STAND_DOWN
       ▼
[ACTIVE_TRADE]
       │  target, stop, or logged exit
       ▼
[EVALUATE]
       ├── under loss cap, inside the window, no rule violation ──► [WAITING_FOR_ZONE]
       └── loss cap, cutoff, or rule violation ──► [STAND_DOWN] ──► [AUDITED]
```

`STAND_DOWN` closes new risk. The user can open the post-session audit. They cannot log a new risk entry until the next session.

## 2. Tables

```prisma
model SessionBudgetProfile {
  id                     String   @id @default(cuid())
  userId                 String
  user                   User     @relation(fields: [userId], references: [id])
  name                   String
  profileKind            String   // PROP_EVAL | PROP_FUNDED | PERSONAL
  startingBalance        Decimal  @db.Decimal(12, 2)
  maxDrawdownLimit       Decimal  @db.Decimal(12, 2)
  dailyLossLimit         Decimal  @db.Decimal(12, 2)
  maxConsecutiveLosses   Int      @default(2)
  sessionDurationMinutes Int      @default(90)
  minFiveMinVolume       Int      @default(20000)
  isMicroHabitMode       Boolean  @default(false)
  sessions               SessionDeskSession[]
}

model ReplayPack {
  id                String   @id
  slug              String   @unique
  title             String
  symbol            String
  structureState    String   // value_up | value_down | balanced
  volatilityState   String   // positive_gamma | negative_gamma | neutral
  calculationType   String   // naive
  isProxy           Boolean
  isReplay          Boolean  @default(true)
  levelsJson        Json
  barsJson          Json
  footprintsJson    Json
  sessions          SessionDeskSession[]
}

model SessionDeskSession {
  id                 String   @id @default(cuid())
  budgetProfileId    String
  budgetProfile      SessionBudgetProfile @relation(fields: [budgetProfileId], references: [id])
  replayPackId       String
  replayPack         ReplayPack @relation(fields: [replayPackId], references: [id])
  sessionDate        DateTime
  lifecycleState     String   // PRE_MARKET_LOCK | WAITING_FOR_ZONE | IN_ZONE | ACTIVE_TRADE | EVALUATE | STAND_DOWN | AUDITED
  standDownReason    String?  // MAX_CONSECUTIVE_LOSSES | SESSION_CUTOFF | RULE_VIOLATION | MANUAL
  structureState     String
  volatilityState    String
  activePlaybookId   String
  suppressedJson     Json
  zoneLow            Decimal  @db.Decimal(12, 4)
  zoneHigh           Decimal  @db.Decimal(12, 4)
  hardInvalidation   Decimal  @db.Decimal(12, 4)
  vah                Decimal  @db.Decimal(12, 4)
  poc                Decimal  @db.Decimal(12, 4)
  val                Decimal  @db.Decimal(12, 4)
  gammaFlip          Decimal? @db.Decimal(12, 4)
  callWall           Decimal? @db.Decimal(12, 4)
  putWall            Decimal? @db.Decimal(12, 4)
  gexCalculationType String   // naive
  consecutiveLosses  Int      @default(0)
  planLockedAt       DateTime?
  gateEvaluations    GateEvaluation[]
  journalTrades      JournalTrade[]
  skippedSetups      SkippedSetup[]
}

model GateEvaluation {
  id                  String   @id @default(cuid())
  sessionId           String
  session             SessionDeskSession @relation(fields: [sessionId], references: [id])
  barTimestamp        DateTime
  cadence             String   // MORNING | HOURLY | FIVE_MIN
  regimeAligned       Boolean
  inTargetLocation    Boolean
  participationPassed Boolean
  flowConfirmed       Boolean
  overallStatus       String   // PASS | BLOCKED
  blockReason         String?
}

model JournalTrade {
  id               String   @id @default(cuid())
  sessionId        String
  session          SessionDeskSession @relation(fields: [sessionId], references: [id])
  playbookId       String
  direction        String   // LONG | SHORT
  entryPrice       Decimal  @db.Decimal(12, 4)
  stopPrice        Decimal  @db.Decimal(12, 4)
  targetPrice      Decimal  @db.Decimal(12, 4)
  exitPrice        Decimal? @db.Decimal(12, 4)
  realizedR        Decimal? @db.Decimal(8, 4)
  outcomeCategory  String   // PROCESS_WIN | PROCESS_LOSS | RULE_VIOLATION
  violationTag     String?  // EARLY_ANTICIPATION | LOW_VOLUME | POST_CUTOFF | MOVED_STOP | OVERSIZED
  enteredAt        DateTime
  exitedAt         DateTime?
}

model SkippedSetup {
  id                 String   @id @default(cuid())
  sessionId          String
  session            SessionDeskSession @relation(fields: [sessionId], references: [id])
  timestamp          DateTime
  candidatePlaybook  String
  blockedByGate      String   // REGIME | LOCATION | PARTICIPATION | FLOW | STAND_DOWN
  referencePrice     Decimal  @db.Decimal(12, 4)
  hypotheticalR      Decimal? @db.Decimal(8, 4)
}
```

`hypotheticalR` is a diagnostic stored with the skip. The audit UI labels it hypothetical. It is not P&L and it is not a research result.

Locked plan fields (`structureState` through `gexCalculationType`, `activePlaybookId`, and `planLockedAt`) are written once at lock. Hourly drift is a `GateEvaluation` with `cadence = HOURLY`. It does not update those columns. Stand-down reason is written once when the session enters `STAND_DOWN`.

`ReplayPack.barsJson` and `footprintsJson` hold the canonical series for that fixture. Splitting them into child tables can happen later inside the desk. It is not required for the four packs.

## 3. UI snapshot

The client renders `SessionSnapshotDTO`. It does not recompute gates.

```typescript
export interface SessionSnapshotDTO {
  sessionId: string;
  timestamp: string;
  lifecycleState:
    | "PRE_MARKET_LOCK"
    | "WAITING_FOR_ZONE"
    | "IN_ZONE"
    | "ACTIVE_TRADE"
    | "EVALUATE"
    | "STAND_DOWN"
    | "AUDITED";
  standDownReason?: string;
  briefing: {
    structure: "value_up" | "value_down" | "balanced";
    volatilityState: "positive_gamma" | "negative_gamma" | "neutral";
    gexCalculationType: "naive";
    activePlaybook: string;
    hourlyCheckInSummary: string;
    levels: {
      vah: number;
      poc: number;
      val: number;
      zoneLow: number;
      zoneHigh: number;
      hardInvalidation: number;
      gammaFlip?: number;
      callWall?: number;
      putWall?: number;
    };
  };
  latest5mGate: {
    barTimestamp: string;
    regimeAligned: boolean;
    inTargetLocation: boolean;
    participationPassed: boolean;
    flowConfirmed: boolean;
    currentVolume: number;
    minVolumeThreshold: number;
  };
  budget: {
    consecutiveLosses: number;
    maxConsecutiveLosses: number;
    minutesRemaining: number;
    drawdownRemainingUsd: number;
    isMicroHabitMode: boolean;
    feedStatus: "replay";
    isProxy: boolean;
  };
}
```

PoC `feedStatus` is `replay`. `isProxy` comes from the pack.

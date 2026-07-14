# Fifth Pillar of Democracy — Application Architecture

> **Audience:** anyone who needs to understand this system — a new developer, a reviewer, or
> future-you. Read top to bottom: it starts with *what the app is*, descends through the
> high-level design (HLD), and ends at low-level design (LLD) details and data flows.
> All diagrams are [Mermaid](https://mermaid.js.org/) — they render on GitHub and in the
> VS Code Markdown preview.
>
> Companion docs: [`fifth-pillar-phase1-instructions.md`](fifth-pillar-phase1-instructions.md)
> (the product spec), [`PROGRESS.md`](PROGRESS.md) (build record), [`CLAUDE.md`](CLAUDE.md)
> (working notes & commands).

---

## 1. What is this application?

Fifth Pillar turns scattered citizen opinion into **verified, quantified public consensus
with a permanent public record**. Citizens register with a phone number (pseudonymously),
raise issues at any scale — a broken footpath in one ward or a national fuel policy —
validate each other's reports, discuss with stance tags, and vote in structured polls with
strict quorums. Every step lands on an append-only public timeline that nobody can edit,
including the *absence* of an official response ("Day 90: no response recorded").

When an issue clears every quorum bar with high enough severity, it becomes **MANDATED**:
not a legal instrument, but a precise, permanent measurement of public will.

### The product loop

```mermaid
flowchart LR
    R["📣 Report an issue<br/>(location optional)"] --> V["👥 Community verification<br/>10 confirmations"]
    V --> P["🗳️ Structured poll<br/>votes secret, distribution hidden"]
    P --> Q{"📊 Scope-aware<br/>quorum met?"}
    Q -- "yes + severity floor" --> M["📜 MANDATED<br/>documented public consensus"]
    Q -- no --> S["Stays on record<br/>escalation reminders keep it alive"]
    R -.every step.-> T[("Append-only<br/>public timeline")]
    V -.-> T
    P -.-> T
    M -.-> T
    S -.-> T
```

### The one idea everything hangs on: scope

**National is the base case; location is an optional lens.** An issue with no location tag
is `national` and every verified in-country citizen can vote on it. Tagging a location
narrows both *who is accountable* and *who may vote*. Location is **never** mandatory —
not at signup, not when reporting, not when voting nationally.

```mermaid
flowchart TB
    subgraph Electorate["Who may vote"]
        N["🇮🇳 NATIONAL issue<br/>no location tag"] -->|"open to"| ALL["ALL L1+ citizens in India<br/>(declared location NOT required)"]
        W["📍 LOCATION issue<br/>ward / zone / city / state"] -->|"restricted to"| SUB["Citizens whose declared location<br/>falls INSIDE the tagged unit"]
    end
    subgraph Quorum["How consensus is measured"]
        ALL --> BQ["Breadth quorum:<br/>total + verified + distinct STATES<br/>(default 25000 / 2500 / 10)"]
        SUB --> AQ["Area-share quorum:<br/>total + verified + % of active locals<br/>(default 1000 / 100 / 30%)"]
    end
```

### Identity in one line

Fully pseudonymous in public (`SilentLake_4821`), phone-verified in private (one number =
one account = one vote), with three tiers: **L0** email-only (read), **L1** phone-verified
(report/comment/vote), **L2** residency-verified (counted separately in quorums, never
weighted more).

---

## 2. High-Level Design (HLD)

### 2.1 System context — containers and infrastructure

A **modular monolith**: one Express API process (which also runs the background workers),
one Next.js web app, and four infrastructure services. No microservices, no GraphQL, no
Kubernetes — by explicit product decision.

```mermaid
flowchart TB
    U(("👤 Citizen<br/>(mobile-first browser)"))

    subgraph WEB["apps/web — Next.js 15 (port 3000)"]
        SSR["SSR/ISR public pages<br/>landing · explorer · issue · poll · region · profile"]
        CSR["Client apps<br/>report wizard · onboarding · /me · /mod · /admin"]
        OG["OG image generator<br/>(share cards)"]
    end

    subgraph API["apps/api — Express 5 modular monolith (port 4000)"]
        MW["Middleware chain<br/>helmet · CORS · JWT auth · rate limits"]
        MODULES["14 domain modules<br/>(§2.2)"]
        BUS["in-process typed event bus"]
        WORKERS["BullMQ workers<br/>(same process)"]
    end

    MONGO[("MongoDB 7<br/>replica set rs0<br/>(transactions)")]
    REDIS[("Redis 7<br/>cache · queues ·<br/>trending · rate limits")]
    MINIO[("MinIO / S3<br/>sanitized media")]
    MAIL["Mailhog / SMTP<br/>(email abstraction)"]
    OSM["OpenStreetMap tiles<br/>(map view only)"]

    U -->|HTTPS| WEB
    U -->|"media PUT via presigned URL"| MINIO
    U -.->|map tiles| OSM
    WEB -->|"REST /api/v1 (JSON)"| API
    MW --> MODULES
    MODULES <--> BUS
    BUS --> WORKERS
    MODULES --> MONGO
    MODULES --> REDIS
    WORKERS --> MONGO
    WORKERS --> REDIS
    WORKERS --> MAIL
    MODULES --> MINIO
```

**Horizontal-scaling rules baked in from day one:** the API is fully stateless (JWT, no
sessions), all counters are denormalized (never computed by collection scans on request),
all async work goes through BullMQ on Redis, and all media lives in S3-compatible storage.
Any API node can serve any request.

### 2.2 Module map and the communication rule

Each module owns its **models, routes, and business logic**. The iron rule: **no module
ever imports another module's Mongoose models.** Cross-module communication happens in
exactly three sanctioned ways:

1. **Service-function imports** (synchronous needs, e.g. `issues` calls `geo.resolvePoint`)
2. **The typed event bus** (side effects, e.g. `issue.reported` → timeline write)
3. **BullMQ jobs** (async/heavy work, e.g. notification fan-out)

This discipline is what makes future service extraction possible.

```mermaid
flowchart LR
    subgraph Core["Identity & geography"]
        AUTH[auth]
        USERS[users]
        GEO[geo]
    end
    subgraph Consensus["The consensus engine"]
        ISSUES[issues]
        TL[timeline]
        POLLS[polls]
        MEDIA[media]
    end
    subgraph Engagement
        COMMENTS[comments]
        FOLLOWS[follows]
        NOTIF[notifications]
        SEARCH[search]
    end
    subgraph Governance
        MOD[moderation]
        ADMIN[admin]
        ANALYTICS[analytics]
    end

    AUTH -->|"service calls"| USERS
    USERS --> GEO
    ISSUES --> GEO
    ISSUES --> USERS
    POLLS --> ISSUES
    MEDIA --> GEO
    COMMENTS --> ISSUES
    MOD --> ISSUES & POLLS & MEDIA & USERS & COMMENTS & FOLLOWS
    ADMIN --> USERS & ISSUES & POLLS & GEO

    ISSUES -. "domain events" .-> TL
    POLLS -. "domain events" .-> TL
    MOD -. "domain events" .-> TL
    ISSUES -. events .-> NOTIF
    POLLS -. events .-> NOTIF
    FOLLOWS -. events .-> ISSUES
    COMMENTS -. events .-> ISSUES
```

**The timeline module is special:** it is the *single writer* of `timeline_events`. Every
other module announces what happened on the bus; only timeline listeners append. That
guarantees per-issue sequence monotonicity and makes the public record tamper-evident by
construction.

### 2.3 Domain events (the bus vocabulary)

| Event | Emitted by | Consumed by |
|---|---|---|
| `issue.reported` | issues | timeline (ISSUE_REPORTED) |
| `issue.status_changed` | issues state machine | timeline, notifications, users (credibility) |
| `issue.confirmation_milestone` | issues | timeline, polls (auto-poll at 50) |
| `issue.merged` | moderation | timeline (both issues) |
| `issue.official_response` | moderation | timeline, issues (officialResponseAt), notifications |
| `issue.moderator_note` | moderation | timeline |
| `issue.escalation_due` | reminder job | timeline (ESCALATION_REMINDER), notifications |
| `poll.opened / closed / result` | polls | timeline, notifications |
| `media.processed` | media job | timeline (EVIDENCE_ADDED), issues (evidence counter) |
| `comment.created` | comments | issues (comment counter) |
| `follow.changed` | follows | issues (follower counter) |
| `user.registered / location_changed` | users | (future consumers) |

### 2.4 Background jobs (BullMQ, all registered at boot)

| Job | Schedule | What it does |
|---|---|---|
| `polls.sweep` | every 1 min | opens due scheduled polls; closes due open polls (quorum, snapshot, mandate) |
| `media.process` | on demand | EXIF extraction, GPS truncation, sanitizing re-encode, thumbnail, geoMatch |
| `notifications.fanout` | on demand | chunked follower notifications (500/page, per-follow prefs) |
| `reminders.poll_deadlines` | hourly | T-48h / T-6h reminders to eligible non-voters |
| `reminders.escalations` | daily | Day 30/60/90/180 "no official response" milestones |
| `digest.daily` / `digest.weekly` | daily / weekly | email digests to verified-email users |
| `trending.recompute` | every 15 min | engagement scores → Redis sorted-set buckets |
| `geo.stats` | daily | per-unit registered/L2/active-30d counts (quorum denominators) |
| `integrity.scan` | every 15 min | velocity/astroturf heuristics → moderator alerts |
| `privacy.purge` | daily | clears encrypted phones of accounts deleted > 180 days ago |

Idempotency where it matters: reminders claim unique marker keys (`reminder_marks`), poll
closing is guarded by a status-conditional transaction, seeds are re-runnable.

---

## 3. Data model

### 3.1 Entity-relationship overview

```mermaid
erDiagram
    USERS ||--o{ ISSUES : "reports"
    USERS ||--o{ ISSUE_CONFIRMATIONS : "confirms"
    USERS ||--o{ VOTES : "casts (never exposed together)"
    USERS ||--o{ COMMENTS : "writes"
    USERS ||--o{ FOLLOWS : "follows"
    USERS ||--o{ NOTIFICATIONS : "receives"
    USERS ||--o{ MEDIA : "uploads"
    USERS ||--o{ FLAGS : "reports content"
    USERS }o--o| GEO_UNITS : "declared location (OPTIONAL)"

    GEO_UNITS ||--o{ GEO_UNITS : "parent (country→state→city→zone→ward)"

    ISSUES }o--o| GEO_UNITS : "tagged location (OPTIONAL ⇒ national)"
    ISSUES ||--o{ ISSUE_CONFIRMATIONS : "has"
    ISSUES ||--o{ TIMELINE_EVENTS : "append-only record"
    ISSUES ||--o{ POLLS : "measured by"
    ISSUES ||--o{ COMMENTS : "discussed in"
    ISSUES ||--o{ MEDIA : "evidenced by"
    ISSUES ||--o{ FOLLOWS : "followed via"
    ISSUES }o--|| CATEGORIES : "categorized"
    ISSUES ||--o{ DUPLICATE_CANDIDATES : "possible duplicate of"

    POLLS ||--o{ VOTES : "collects (unique per user)"
    COMMENTS ||--o{ COMMENT_VOTES : "scored by"
    MODERATION_ACTIONS }o--|| USERS : "actor (append-only audit)"

    USERS {
        string handle UK "pseudonym, e.g. SilentLake_4821"
        string phoneHash UK "SHA-256 + pepper; one account per phone"
        string phoneEncrypted "AES-256-GCM; never in any API"
        enum verificationTier "L0 | L1 | L2"
        object location "OPTIONAL {geoUnitId, level, changedAt}"
        number credibilityScore "internal only"
        enum credibilityLevel "new | trusted | veteran (public)"
        array roles "citizen | moderator | admin"
    }
    GEO_UNITS {
        enum level "country|state|city|zone|ward"
        string code "IN, IN-KA, BBMP, BBMP-W186..."
        geojson boundary "2dsphere; drives point-in-polygon"
        object stats "registeredUsers, l2Users, activeUsers30d"
    }
    ISSUES {
        string slug UK "SEO URL"
        enum scope "DERIVED: national if untagged, else unit level"
        enum status "REPORTED..MANDATED (state machine)"
        object counters "denormalized engagement"
        number severityScore "0-100 from latest severity poll"
        date officialResponseAt "silence clock anchor"
    }
    TIMELINE_EVENTS {
        number seq "monotonic per issue; UK(issueId,seq)"
        enum eventType "11 typed events, zod-validated payloads"
        number correctsEventSeq "corrections reference, never mutate"
    }
    POLLS {
        enum type "severity_scale | binary | multi_option"
        object eligibility "geoUnitIds[] empty ⇒ national"
        object quorum "area-share OR breadth variant"
        object liveCounters "totals only — NO distribution while open"
        object resultsSnapshot "written once at close, immutable"
    }
    VOTES {
        string choice "NEVER paired with userId in any output"
        enum voterTierAtCast "L1 | L2"
        object locationAtCast "null for unlocated voters"
        object integrity "ipHash, fingerprint, phoneCountry"
    }
```

Ten smaller collections complete the picture: `otp_challenges`, `refresh_tokens` (rotation
families), `categories`, `flags`, `moderation_actions`, `duplicate_candidates`,
`analytics_events` (90-day TTL, also carries velocity alerts), `reminder_marks`
(idempotency), `timeline_counters` (sequence source), `platform_settings` (runtime config).

### 3.2 The issue lifecycle state machine

Encoded as a data table (`issues/state-machine.ts`), not if-chains. Every transition
appends to `statusHistory`, emits `STATUS_CHANGED` onto the timeline, and notifies
followers. Invalid transitions throw.

```mermaid
stateDiagram-v2
    [*] --> REPORTED : issue created
    REPORTED --> COMMUNITY_VERIFIED : 10 distinct confirmations (auto)<br/>or moderator override
    COMMUNITY_VERIFIED --> CONSENSUS_BUILDING : poll opens (moderator,<br/>or auto at 50 confirmations)
    CONSENSUS_BUILDING --> MANDATED : poll closes with FULL quorum<br/>AND severity ≥ per-scope floor
    REPORTED --> REJECTED : moderator
    REPORTED --> MERGED : duplicate merge
    COMMUNITY_VERIFIED --> MERGED : duplicate merge
    CONSENSUS_BUILDING --> MERGED : duplicate merge
    REPORTED --> ARCHIVED : any non-terminal → archive
    COMMUNITY_VERIFIED --> ARCHIVED
    CONSENSUS_BUILDING --> ARCHIVED
    MANDATED --> [*] : terminal — the Phase 2 hook
    REJECTED --> [*]
    MERGED --> [*]
    ARCHIVED --> [*]
```

---

## 4. Data flows (sequence diagrams)

### 4.1 Signup & authentication (mock OTP locally)

```mermaid
sequenceDiagram
    autonumber
    actor C as Citizen
    participant W as Web (onboarding)
    participant A as API auth module
    participant R as Redis
    participant M as MongoDB

    C->>W: enters +91 phone
    W->>A: POST /auth/otp/request {phone}
    A->>A: reject non-+91 prefix (in-country gate)
    A->>R: rate limits: 3/phone/hr, 10/IP/hr
    A->>M: store otp_challenge (hash, TTL 10min)
    A-->>C: OTP via SMS provider (mock prints to console)
    C->>W: enters 6-digit code
    W->>A: POST /auth/otp/verify {phone, otp}
    A->>M: verify hash, max 5 attempts, consume
    alt first login
        A->>M: create user: L1, generated handle,<br/>phoneHash + AES-GCM ciphertext (never returned)
    end
    A-->>W: accessToken (JWT 15min) + refresh cookie<br/>(httpOnly, SameSite=strict, rotation family)
    Note over C,A: User is already a valid NATIONAL voter —<br/>the location step that follows is optional & skippable
    W->>A: POST /auth/refresh (on 401)
    A->>M: rotate token; REUSE of an old token<br/>revokes the whole family (theft signal)
```

### 4.2 Reporting an issue (scope derivation + duplicate detection)

```mermaid
sequenceDiagram
    autonumber
    actor C as Citizen (L1+)
    participant I as issues module
    participant G as geo module
    participant D as duplicate detector
    participant B as event bus
    participant T as timeline module

    C->>I: POST /issues {title, description, category, location?}
    alt location tagged
        I->>G: resolve pin → ward, or validate unit
        G-->>I: scope = unit level (ward/zone/city/state)
    else no location
        I->>I: scope = national
    end
    I->>I: Decision-10 gate: ward/zone/city = anyone,<br/>state = trusted+, national = veteran+ (mods bypass)
    I->>D: trigram title similarity (always) +<br/>500m same-category geo query (only if located)
    alt candidates found & not ?force=true
        I-->>C: 409 {duplicates} → "join instead" or force-create
    else clean or forced
        I->>I: create issue (REPORTED) + slug<br/>(forced: duplicate_candidates row for mods)
        I->>B: emit issue.reported
        B->>T: append ISSUE_REPORTED (seq 1)
        I-->>C: 201 {issue}
    end
```

### 4.3 Voting — the transactional core

```mermaid
sequenceDiagram
    autonumber
    actor V as Voter
    participant P as polls module
    participant U as users module
    participant G as geo module
    participant M as MongoDB (txn)
    participant R as Redis

    V->>P: POST /polls/:id/votes {choice}
    P->>P: poll open? choice valid for type?
    P->>U: load voter
    P->>P: phoneCountry ∈ allow-list (re-checked at vote time)
    alt location-scoped poll
        P->>G: voter's declared-location ancestry
        P->>P: ancestry ∩ poll electorate? <br/>location set BEFORE poll opened?
        Note over P: failures: LOCATION_REQUIRED /<br/>NOT_ELIGIBLE / CHANGED_AFTER_OPEN
    else national poll
        Note over P: NO location checks — unlocated voters welcome
    end
    P->>M: TRANSACTION: insert vote (unique pollId+userId)<br/>+ $inc liveCounters (retried on transient errors)
    Note over M: duplicate key ⇒ 409 ALREADY_VOTED<br/>(the anti-double-vote guarantee)
    opt national + located voter
        P->>R: SADD poll breadth set (state of voter)<br/>→ live distinctRegions display
    end
    P-->>V: 201 (echoes NOTHING about the choice)
    Note over V,P: There are NO per-option counters while open —<br/>the distribution literally does not exist yet
```

### 4.4 Poll close → quorum → mandate

```mermaid
sequenceDiagram
    autonumber
    participant J as polls.sweep job (1/min)
    participant P as closePoll
    participant M as MongoDB (txn)
    participant Q as quorum engine
    participant B as event bus
    participant I as issues module

    J->>P: poll past endsAt
    P->>M: TXN: aggregate votes → distribution (first time it exists!)
    P->>M: exact breadth recount (distinct states of located voters)
    P->>Q: evaluate
    alt location poll
        Q-->>P: total ≥ min AND verified ≥ min AND<br/>votes/activeUsers30d ≥ share (fails CLOSED on 0 denominator)
    else national poll
        Q-->>P: total ≥ min AND verified ≥ min AND<br/>distinctRegions ≥ min (no percentage nationally)
    end
    P->>M: write immutable resultsSnapshot + status=closed (same txn)
    P->>B: emit poll.closed + poll.result
    B->>B: timeline: POLL_CLOSED + POLL_RESULT (full snapshot public)
    P->>I: applyPollOutcome: counters, severityScore = mean×20
    alt quorum met AND severity poll AND mean ≥ per-scope floor
        I->>I: CONSENSUS_BUILDING → MANDATED
        B->>B: timeline STATUS_CHANGED + follower notifications
    end
```

### 4.5 Evidence pipeline (privacy-preserving media)

```mermaid
sequenceDiagram
    autonumber
    actor C as Citizen
    participant Md as media module
    participant S3 as MinIO/S3
    participant W as media.process job
    participant G as geo module
    participant B as event bus

    C->>Md: POST /media/presign {mime, bytes}
    Md-->>C: presigned PUT URL (owner-scoped key)
    C->>S3: PUT file (browser → storage directly)
    C->>Md: POST /media/complete {s3Key}
    Md->>S3: HEAD + magic-number sniff (content, not claimed mime)
    Md->>W: enqueue media.process
    W->>S3: fetch original
    W->>W: extract EXIF (takenAt, GPS, device)
    W->>W: truncate GPS to 3 decimals (~110m) — §8.6
    W->>G: geoMatch: inside_scope / nearby / mismatch / no_gps<br/>(vs the issue's tagged unit boundary)
    W->>S3: OVERWRITE with sanitized re-encode (EXIF stripped)<br/>+ 512px thumbnail
    W->>B: emit media.processed
    B->>B: issues: evidenceCount++ · timeline: EVIDENCE_ADDED<br/>(geoMatch badge shown in gallery)
```

### 4.6 Notifications, reminders & the retention engine

```mermaid
sequenceDiagram
    autonumber
    participant B as event bus
    participant N as notifications module
    participant Q as BullMQ
    participant F as follows module
    participant M as MongoDB

    Note over B,N: FAN-OUT (never inline — national issues can have huge follower sets)
    B->>N: issue.status_changed / poll.opened / poll.result / official_response
    N->>Q: enqueue notifications.fanout
    Q->>F: page followers 500 at a time (honoring per-follow prefs)
    F->>M: insertMany notifications (chunked)

    Note over Q,M: REMINDERS (idempotent via reminder_marks unique keys)
    Q->>Q: hourly: polls closing in 48h/6h
    Q->>M: notify eligible NON-voters (national = all L1+,<br/>location = declared inside electorate)
    Q->>Q: daily: silence age crosses 30/60/90/180 days
    Q->>B: emit issue.escalation_due
    B->>B: timeline ESCALATION_REMINDER ("Day 90 — no official response")<br/>+ follower notifications — silence is content
```

### 4.7 Moderation: duplicate merge

```mermaid
sequenceDiagram
    autonumber
    actor Mo as Moderator
    participant MD as moderation module
    participant I as issues module
    participant F as follows / media
    participant B as event bus

    Mo->>MD: POST /mod/duplicates/:id/merge
    MD->>I: losing issue → MERGED + mergedIntoIssueId
    MD->>I: re-point confirmations (dedup-safe: already-confirmed rows dropped)
    MD->>F: re-point follows + media, recount winner's counters
    MD->>B: emit issue.merged
    B->>B: ISSUE_MERGED appended to BOTH timelines
    MD->>MD: audit row (moderation_actions, append-only)
    Note over Mo,B: Web: the losing slug now 301-redirects to the winner
```

---

## 5. Low-Level Design (LLD)

### 5.1 Anatomy of a module

Every domain module under `apps/api/src/modules/<name>/` follows the same layout:

```
<module>/
  routes.ts       ← Express router: paths + middleware chain, thin
  controller.ts   ← parse/validate (zod) → call service → shape response
  service.ts      ← ALL business logic; the only file peers may import
  model.ts        ← Mongoose schemas + indexes; PRIVATE to the module
  validation.ts   ← zod schemas for this module's inputs
  listeners.ts    ← event-bus subscriptions (side effects INTO this module)
  <name>.test.ts  ← vitest integration tests (in-memory Mongo replica set)
```

Shared infrastructure lives in `apps/api/src/lib/`: `event-bus` (typed, awaited handlers),
`queue` (BullMQ + inline-in-tests), `storage` (S3 port + memory impl), `settings` (runtime
config with §3 fallbacks), `crypto` (phone hash/encrypt, OTP), `mailer`, `redis`, `db`,
`logger` (pino with §8.7 redaction paths).

### 5.2 Request pipeline

```mermaid
flowchart LR
    REQ[Request] --> H[helmet]
    H --> CORS["CORS<br/>(web origin only)"]
    CORS --> JSON["json body<br/>(1mb cap)"]
    JSON --> CP[cookie-parser]
    CP --> LOG["pino-http<br/>(redacted logs)"]
    LOG --> RL["global rate limit<br/>100/min (Redis, fail-open)"]
    RL --> AUTH["requireAuth / optionalAuth<br/>JWT verify + lastActiveAt touch"]
    AUTH --> ROLE["requireRole /<br/>requireTier"]
    ROLE --> WRL["per-route write limits<br/>(5 issues/day, 30 comments/hr...)"]
    WRL --> ZOD["zod validation<br/>(100% of inputs)"]
    ZOD --> SVC["service logic"]
    SVC --> ERR["central error handler<br/>AppError → {code,message}<br/>NO stack traces ever"]
```

### 5.3 Quorum evaluation (pure functions, matrix-tested)

```mermaid
flowchart TB
    CLOSE["Poll closes"] --> SCOPE{scope?}
    SCOPE -- "ward/zone/city/state" --> L1["totalVotes ≥ minTotalVotes?"]
    L1 --> L2["verifiedVotes ≥ minVerifiedVotes?"]
    L2 --> L3["totalVotes / activeUsers30d ≥ minActiveAreaShare?<br/>⚠ denominator 0 ⇒ FAIL (never mint a mandate on missing stats)"]
    SCOPE -- national --> N1["totalVotes ≥ minTotalVotes?"]
    N1 --> N2["verifiedVotes ≥ minVerifiedVotes?"]
    N2 --> N3["distinct STATES among LOCATED voters ≥ minDistinctRegions?<br/>(unlocated voters count toward totals, not breadth)"]
    L3 --> ALL{"ALL three passed?"}
    N3 --> ALL
    ALL -- yes --> QM["quorumMet = true"]
    ALL -- no --> QF["quorumMet = false<br/>(result still published honestly)"]
    QM --> SEV{"severity poll AND<br/>mean ≥ per-scope floor?<br/>(3.5 local / 4.0 state+national)"}
    SEV -- yes --> MAND["issue → MANDATED"]
    SEV -- no --> STAY["stays CONSENSUS_BUILDING"]
```

All thresholds (quorum defaults, scope-creation gates, confirmation counts, mandate
floors) read from `platform_settings` at runtime with the locked §3 constants as
fallbacks — admins tune them without deployments.

### 5.4 Vote secrecy — how the design makes leaks impossible

The most security-critical LLD decision: **the poll document has no per-option counters.**

| Property | Mechanism |
|---|---|
| No double voting | unique index `{pollId, userId}` + Mongo transaction (insert + counter `$inc` atomically, retried on transient errors) |
| Distribution hidden while open | it *does not exist* — first computed by the closing job's aggregation, inside the same transaction that flips status to `closed` |
| No user↔choice pairing | the only endpoint returning a choice is `GET /polls/:id/my-vote` (caller's own); serializers never include voter ids; the privacy suite asserts it |
| Breadth without exposure | `distinctRegions` is a set *cardinality* (live: Redis SADD; close: exact recount) — never a region↔choice map |
| Vote integrity signals | `ipHash` (salted), device fingerprint hash, `phoneCountryAtCast` — internal only, consumed by the velocity scanner as aggregates |

### 5.5 Credibility engine (§7.5)

```mermaid
flowchart LR
    subgraph Earn["Earn"]
        E1["issue reaches CV<br/>+10 author"] --> SCORE
        E2["confirmation on issue<br/>that reaches CV: +2"] --> SCORE
        E3["approved evidence<br/>inside_scope: +3"] --> SCORE
        E4["comment first hits<br/>net +5: +1 (once)"] --> SCORE
    end
    subgraph Lose["Lose"]
        P1["flag upheld against<br/>your content: −15"] --> SCORE
        P2["voted in a poll later<br/>VOIDED: −30"] --> SCORE
    end
    SCORE["credibilityScore<br/>(internal, floor 0)"] --> LVL["public LEVEL only:<br/>new 0–49 · trusted 50–199 · veteran 200+"]
    LVL --> GATE["gates issue creation:<br/>state needs trusted,<br/>national needs veteran"]
```

### 5.6 Trending (§7.8)

`score = (confirmations×3 + votes×2 + comments + follows×2) × 0.5^(hoursSinceActivity/72)`
recomputed every 15 minutes into Redis sorted sets: `trending:national` plus
`trending:geo:{unitId}` for **every unit in a located issue's ancestry** (so one ward issue
appears in its ward, zone, city, and state buckets). `GET /issues?sort=trending` picks the
bucket implied by the active filter and falls back to `most_supported` when cold. Buckets
self-expire in 2h if the job dies — stale rankings never outlive the system that made them.

### 5.7 Frontend structure

| Route | Rendering | Purpose |
|---|---|---|
| `/` | ISR 60s | landing: live counters, featured issues |
| `/issues` | SSR | explorer: scope switcher (National / My location / All / Map), filters, MapLibre map with ward boundaries + severity pins |
| `/issues/[slug]` | SSR | issue detail: day-counter banner, tabs (Timeline / Polls / Discussion), evidence gallery, follow/flag; merged slugs 301 |
| `/issues/[slug]/polls/[id]` | SSR | poll page: vote panel + countdown, quorum progress (area-share or breadth bars), distribution only when closed |
| `/regions/[id]` | ISR | region stats, child areas, mandates, active issues |
| `/u/[handle]` | SSR | public profile (§8.4 fields only) |
| `/report`, `/onboarding` | client | wizards with first-class optional-location steps |
| `/me`, `/notifications` | client | dashboard: followed feed, closing polls, notification center |
| `/mod`, `/admin` | client | governance dashboards (role-gated) |
| `opengraph-image` | edge fn | share cards per issue (WhatsApp/Reddit previews) |

Data access: server components use `lib/server-api.ts` (plain fetch, null-safe); client
components use `lib/client-api.ts` (bearer token + silent refresh-once-on-401) with
TanStack Query. Types in `lib/types.ts` mirror API serializers; zod schemas and enums are
imported from `@fifth-pillar/shared` — one source of truth for both apps.

---

## 6. Security & privacy model (§8 — hard rules)

```mermaid
flowchart TB
    subgraph Stored["What the database holds"]
        PH["phoneHash (SHA-256+pepper)<br/>— uniqueness only"]
        PE["phoneEncrypted (AES-256-GCM)<br/>— lawful requests only, manual procedure"]
        VOTE["votes with userId<br/>— locked behind serializers"]
        IP["salted ipHash, 90-day context"]
        GPS["EXIF GPS truncated to ~110m"]
    end
    subgraph Never["What NEVER crosses the API boundary"]
        X1["❌ phone in any response (admin included)"]
        X2["❌ userId paired with a vote choice"]
        X3["❌ raw credibility scores"]
        X4["❌ real names (no field exists anywhere)"]
        X5["❌ stack traces / precise coordinates"]
        X6["❌ un-sanitized media (EXIF stripped on store)"]
    end
    subgraph Enforced["How it's enforced"]
        S["single serializer per surface<br/>(toMe / toPublicProfile / toPublicPoll...)"]
        R["pino redaction paths<br/>(phone, otp, email, tokens, choice, coords)"]
        T["privacy test suite (§12.6)<br/>asserts responses AND logs"]
    end
    Stored --> Enforced --> Never
```

Other hard lines: JWT access tokens (15 min) + refresh rotation with family-reuse
detection in `httpOnly SameSite=strict` cookies; presigned uploads re-validated by magic
number server-side; account deletion masks the pseudonym, keeps votes as anonymous counts,
frees the phone number, and purges the encrypted copy after 180 days; every privileged
mutation writes an append-only `moderation_actions` audit row.

Anti-abuse stack: one account per phone → in-country prefix gate (signup **and** vote
time) → per-phone/IP OTP limits → global + per-route write limits → location-change
cooldown (90 days, no eligibility for polls already open) → velocity scanner (vote bursts,
shared-IP concentration, single-region domination of national polls, signup bursts —
tighter thresholds at national scope) → moderator poll voiding with credibility penalties.

---

## 7. Repository & environments

```
/fifth-pillar
  /apps
    /web        Next.js 15 (App Router, TS, Tailwind 4, TanStack Query, MapLibre)
    /api        Express 5 + TS (tsx runtime), 14 modules, BullMQ workers in-process
  /packages
    /shared     enums · constants (§3 locked values) · zod schemas — single source of truth
    /config     tsconfig + eslint flat-config bases
  /infra
    docker-compose.yml   Mongo7(rs0) · Redis7 · MinIO(+bucket init) · Mailhog
    /seeds/geo           real BBMP ward boundaries (DataMeet/KGIS, 5 wards)
  ARCHITECTURE.md        ← you are here
  PROGRESS.md            build record + backlog
  fifth-pillar-phase1-instructions.md   the product spec (§ references in code point here)
```

**Local dev:** `docker compose -f infra/docker-compose.yml up -d` → `pnpm install` →
`pnpm seed` (idempotent: geo hierarchy, 15 demo users, 4 issues across all scopes, 3 polls
including a closed-and-MANDATED one, comments, follows) → `pnpm dev` (web :3000, api
:4000). Mock OTPs print to the API console. Demo governance: `DemoCitizen_1002` = admin,
`DemoCitizen_1003` = moderator (phones `+919876500002/3`).

**Testing:** 100 vitest tests against an in-memory Mongo **replica set** (transactions are
real) and ioredis-mock; queues run inline. The suite covers the §12 priority list: vote
concurrency (N parallel casts ⇒ exactly 1 persists), full quorum matrices for both scope
families, eligibility (including unlocated national voters and out-of-country rejection),
geo ancestry resolution, privacy redaction, timeline seq monotonicity, and reminder
idempotency. CI: typecheck → lint → test → dependency audit.

---

## 8. Glossary

| Term | Meaning |
|---|---|
| **Scope** | Whose issue it is: `national` (default, no location) or the level of the tagged unit (`state`/`city`/`zone`/`ward`) |
| **L0 / L1 / L2** | Verification tiers: email-only (read) / phone-verified (participate) / residency-verified (counted separately) |
| **Confirmation** | "I face this too" — 10 distinct ones auto-verify an issue |
| **Quorum** | The all-required threshold set a poll must clear: totals + verified + (area-share OR geographic breadth) |
| **Breadth** | Distinct states/UTs represented among *located* voters of a national poll |
| **Mandate** | Terminal success state: documented public consensus — explicitly *not* a legal instrument |
| **Timeline** | The append-only, publicly readable event log every issue carries; corrections reference, never rewrite |
| **Credibility** | Internal score → public level (`new`/`trusted`/`veteran`); gates high-scope issue creation |
| **Handle** | The auto-generated pseudonym; the only identity ever shown publicly |
| **geoMatch** | Whether evidence GPS fell inside the issue's tagged area (`inside_scope`/`nearby`/`mismatch`/`no_gps`) |
| **Voiding** | Moderator kill-switch for manipulated polls; participants take a credibility penalty |

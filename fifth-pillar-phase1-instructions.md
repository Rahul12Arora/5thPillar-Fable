# Fifth Pillar of Democracy — Phase 1 Build Instructions

> **Audience:** Claude Code (and human maintainer Rahul).
> **How to use:** Place this file at the repo root. Reference it from `CLAUDE.md` ("Read `fifth-pillar-phase1-instructions.md` before any task"). Work milestone-by-milestone (Section 14). Do not build anything listed in Section 15 (Non-Goals), even if it seems helpful. Where behavior is ambiguous, prefer the defaults given here; if a product decision is genuinely not covered, STOP and ask the maintainer — do not invent product behavior.

---

## 1. Mission & Product Context

Fifth Pillar of Democracy is a civic-tech platform that turns scattered citizen opinion into **verified, quantified public consensus with a permanent public record**. Phase 1 is the "Consensus Layer": citizens register, raise issues, validate each other's reports, discuss, and vote in structured polls. Every issue has an append-only chronological timeline that any newcomer can read to catch up in 60 seconds.

**Any issue can be discussed, at any scale.** An issue may be hyperlocal (a broken footpath in one ward), regional (a state transport policy), or national (E20 ethanol blending, changes to the education system). The platform is **national in reach by default**: the base electorate is "verified citizens within the country." Geography is an **optional lens**, not a prerequisite — a citizen can raise and vote on national issues without ever tagging a location.

**Location tagging is available but never mandatory.** When an issue *is* tagged with a location, that location narrows both its jurisdiction (who is accountable) and its electorate (who may vote). When it is not tagged, the issue is national and any verified-in-country citizen may participate. This "national is the base case, location is a restriction layered on top" model is the spine of the whole system — read Section 3 and Section 7.3 before touching eligibility or quorum.

Future phases (NOT in this build) escalate mandated issues into Public Interest Litigations with crowdfunded legal costs. Phase 1 data structures should not block that future (e.g., issue lifecycle has a terminal `MANDATED` state that Phase 2 will extend), but no legal or payment features are built now.

**Differentiation:** Existing platforms forward complaints (ICMyC) or geotag garbage (NammaKasa). Nobody produces verified public consensus — local or national. That is the product.

**Launch posture:** National-scope issues work country-wide from day one (the only geography they need is the country unit). Location-scoped issues are fully supported wherever the geo hierarchy is seeded; Bengaluru (BBMP wards) is the seeded beachhead for local issues in Phase 1, with the hierarchy extensible to other regions without code changes.

---

## 2. Phase 1 Scope

### In scope
- Pseudonymous user accounts with phone-OTP verification (L1) and optional location/residency verification (L2).
- Issue reporting with **optional** geolocation + location tagging, automatic scope derivation, evidence upload, duplicate detection.
- A **scope hierarchy** (`national → state → city → zone → ward`) where national is the default and location narrows scope.
- Append-only issue timelines with typed events.
- Polls with **scope-aware quorum** (absolute totals + verified totals, plus an area-share metric for location-scoped polls or a geographic-breadth metric for national polls), live participation count, hidden distribution until close.
- Threaded discussions with stance tags.
- Follows, notifications (in-app + email), and a reminder engine (poll deadlines, "N days without official response").
- Moderator tooling (flags, merges, timeline authoring, status transitions, scope gatekeeping) and an admin dashboard.
- SEO-indexable public issue pages with shareable OG images.

### Out of scope (Phase 1)
- Payments, donations, wallets, ledgers, escrow — nothing that moves money.
- Any litigation/legal-case features, lawyer profiles, or lawyer matching.
- Native mobile apps (responsive web only).
- Aadhaar-based verification of any kind.
- Real-name identity display anywhere.

---

## 3. Locked Product Decisions (do not revisit without explicit instruction)

| # | Decision | Value |
|---|----------|-------|
| 1 | Verification tiers | **L0** = email only (read-only). **L1** = phone OTP on an in-country (+91) number — the "within the country" gate; can report, comment, and **vote on all national/untagged issues**, and vote on location-scoped issues matching the user's declared location. **L2** = location/residency verified (counts toward the "verified votes" metric + badge; scoped to the verified location). Voting opens at L1. |
| 2 | Quorum / mandate | **Scope-aware, all thresholds required.** Every poll requires a minimum absolute total votes AND a minimum absolute L2-verified votes. **Location-scoped polls** additionally require a minimum % of active registered users in that location. **National polls** instead require a minimum **geographic breadth** (distinct top-level regions represented among located voters) — no national percentage is used. All thresholds configurable per poll via admin. Defaults: location polls `1000 / 100 / 30%`; national polls `25000 / 2500 / 10 distinct states-or-UTs`. Frontend always displays the participation metrics: e.g., "1,342 votes · 317 verified" (location) or "48,910 votes · 6,204 verified · 22 regions" (national). |
| 3 | Identity | Fully pseudonymous in public. Auto-generated handles (customizable pseudonym allowed, uniqueness enforced, no real-name field exists anywhere). Generated avatars only. Backend holds phone (encrypted) for integrity + lawful traceability. |
| 4 | Poll results visibility | Hybrid: participation counts (total + verified [+ breadth for national]) live; choice **distribution hidden until poll closes**; full snapshot published to the issue timeline on close. |
| 5 | Frontend | Next.js (App Router, TypeScript). |
| 6 | Backend | Node.js + Express + TypeScript, modular monolith (structured so modules can be split into services later). |
| 7 | Database | MongoDB (Mongoose), replica set required (transactions). Redis for cache/queues (BullMQ). |
| 8 | Voting scope | **National by default.** A poll with no location scope is open to all L1+ users (in-country base electorate). A **location-scoped** poll is restricted to users whose declared location falls within the poll's scope. A user's declared location is **optional**; without it a user can vote on national issues but not location-scoped ones. Location changes allowed max once per 90 days. A location change after a poll opened does not grant eligibility for that poll. |
| 9 | Vote weighting | No mathematical weighting. L2 votes are counted and displayed as a separate metric, not multiplied. Breadth (distinct regions) is a displayed/quorum metric, never a multiplier. |
| 10 | Who may raise which scope | **ward / zone / city** issues: any L1+ user. **state** issues: `credibilityLevel ≥ trusted` OR moderator. **national** issues: `credibilityLevel = veteran` OR moderator. This throttles fragmentation of high-visibility scopes (you do not want 400 near-duplicate "Ban E20" issues). Thresholds configurable via admin. |

---

## 4. Architecture

### Repo layout (monorepo, pnpm workspaces)
```
/fifth-pillar
  /apps
    /web        → Next.js frontend
    /api        → Express + TS backend (modular monolith)
  /packages
    /shared     → shared TS types (DTOs, enums, event types), zod schemas
    /config     → eslint, tsconfig bases
  /infra
    docker-compose.yml   → mongo (replica set), redis, minio (S3-compatible), mailhog
    /seeds               → geo hierarchy seed (country→state→city→ward GeoJSON), demo data seed
  CLAUDE.md
  fifth-pillar-phase1-instructions.md (this file)
```

### Horizontal-scaling rules (enforce from day one)
- API is fully **stateless**: JWT auth (no server sessions), no in-memory caches of user state, no local file storage (all media → S3-compatible), all scheduled/async work via BullMQ on Redis.
- Any node of the API can serve any request; sticky sessions must never be required.
- All counters shown in UI (followers, votes, comments) are denormalized fields updated transactionally or via queue jobs — never computed by full collection scans on request.

### Backend module layout (`/apps/api/src/modules/`)
`auth`, `users`, `geo`, `issues`, `timeline`, `polls`, `comments`, `follows`, `media`, `notifications`, `moderation`, `search`, `analytics`, `admin`.

> `geo` replaces the old `wards` module and owns the whole geographic hierarchy (country → state → city → zone → ward), point-in-polygon resolution, and per-unit stats. "Ward" is simply the lowest level of this hierarchy.

Each module contains: `routes.ts`, `controller.ts`, `service.ts`, `model.ts` (Mongoose), `validation.ts` (zod), `events.ts` (domain events it emits). Cross-module communication goes through an in-process typed event bus + BullMQ for async work — never direct model imports across modules. This discipline is what makes future service extraction possible.

---

## 5. Data Models (Mongoose)

> Conventions: all collections have `createdAt`/`updatedAt`; soft-delete via `deletedAt` where noted; every index listed must be created in the schema.

### 5.1 `users`
- `handle` (string, unique, auto-generated adjective-noun-number e.g. `SilentLake_4821`; user may customize once per 30 days)
- `avatarSeed` (string; deterministic generated avatar — no photo uploads for avatars)
- `email` (string, unique sparse, lowercased) · `emailVerifiedAt`
- `phoneHash` (SHA-256 of E.164 phone + server pepper, unique) — enforces one-account-per-phone
- `phoneEncrypted` (AES-256-GCM, key from env/KMS; ONLY decrypted for OTP resend and lawful requests; never in API responses)
- `phoneCountry` (ISO country from the E.164 prefix; used to enforce the in-country voting gate — Phase 1 default allow-list: `IN`)
- `verificationTier` (enum: `L0 | L1 | L2`)
- `location` (**optional** sub-doc: `{ geoUnitId → geo_units, level: state|city|zone|ward, changedAt }`) — null for users who have not set a location; such users may still vote on national issues
- `l2Verification` ({ method: `geo_checkins | utility_bill | rwa_attestation`, status: `pending | approved | rejected`, geoUnitId, reviewedBy, reviewedAt, evidenceMediaIds })
- `roles` (array: `citizen | moderator | admin`)
- `credibilityScore` (number, internal) · `credibilityLevel` (enum `new | trusted | veteran`, public) — gates issue-scope creation per §3 Decision 10
- `prefs` ({ emailDigest: `off | daily | weekly`, pushEnabled, notifyOnFollowedIssue, notifyPollDeadlines })
- `status` (`active | suspended | banned`) · `deletedAt`
- Indexes: `handle` unique; `phoneHash` unique; `email` unique sparse; `{ 'location.geoUnitId', verificationTier }`.

### 5.2 `otp_challenges`
- `phoneHash`, `otpHash`, `purpose` (`signup | login | location_change`), `attempts`, `expiresAt` (TTL index), `consumedAt`
- Rate limiting handled in Redis, not here.

### 5.3 `refresh_tokens`
- `userId`, `tokenHash`, `familyId` (rotation-reuse detection), `expiresAt` (TTL), `revokedAt`, `ip`, `userAgentHash`

### 5.4 `geo_units`
- `level` (enum: `country | state | city | zone | ward`), `name`, `code` (level-appropriate: BBMP ward number, ISO state code, etc.), `parentId` (self-ref → geo_units, null only for `country`)
- `boundary` (GeoJSON Polygon/MultiPolygon, **2dsphere index**, optional — `country`/`state` may carry boundaries; ward-level boundaries drive point-in-polygon resolution), `centroid`
- `stats` ({ registeredUsers, l2Users, activeUsers30d } — recomputed nightly by job; used as the denominator for location-scoped area-share quorum)
- **Seed:** India (`country`) → states/UTs (Karnataka fully; others as stubs, extensible) → Bengaluru (`city`) → BBMP zones → BBMP wards. Ward GeoJSON from the DataMeet/OpenCity dataset placed in `/infra/seeds/geo/`. The `country` unit (India) is the resolution target for all national issues.
- Indexes: `{ level }`; `{ parentId }`; `code`; `boundary` 2dsphere.

### 5.5 `issues`
- `title`, `slug` (unique, SEO URLs), `description`
- `categoryId` (→ categories)
- `scope` (enum: `national | state | city | zone | ward`) — **derived at creation**: `national` when no location is tagged, otherwise the level of the tagged unit
- `location` (**optional** sub-doc: `{ geoUnitId → geo_units, point: GeoJSON Point | null }`) — null for national issues; `point` present only when the reporter dropped a precise pin
- `affectedGeoUnitIds` (array; an issue may span sibling units, e.g. several wards or several states)
- `status` (enum, see state machine §7.1), `statusHistory` (embedded: [{ from, to, actorId, reason, at }])
- `severityScore` (0–100, from latest severity-poll snapshot; null until first poll)
- `counters` ({ followers, comments, totalVotes, verifiedVotes, evidenceCount, confirmations, distinctRegions })
- `createdBy`, `mergedIntoIssueId` (null unless status MERGED)
- `officialResponseAt` (last logged official response — drives reminder engine), `firstReportedAt`
- `accountableAuthority` (free-text/label of the responsible body, optional — e.g. "BBMP" for a ward footpath, "Ministry of Petroleum & Natural Gas" for E20; sets the framing for escalation reminders)
- Indexes: `slug` unique; `{ scope, status }`; `{ 'location.geoUnitId', status }`; `{ categoryId, status }`; `location.point` 2dsphere (sparse); text index on `title, description` (behind a search-service abstraction so Atlas Search can replace it later).

### 5.6 `issue_confirmations`
- `issueId`, `userId` (unique compound `{issueId, userId}`), `note`, `mediaIds`
- "I face this too" / "I agree this matters" — independent confirmations drive REPORTED → COMMUNITY_VERIFIED.

### 5.7 `timeline_events` (APPEND-ONLY — no update/delete endpoints exist)
- `issueId`, `seq` (monotonic per issue), `eventType` (enum: `ISSUE_REPORTED | CONFIRMATION_MILESTONE | EVIDENCE_ADDED | STATUS_CHANGED | POLL_OPENED | POLL_CLOSED | POLL_RESULT | OFFICIAL_RESPONSE_LOGGED | ESCALATION_REMINDER | MODERATOR_NOTE | ISSUE_MERGED`)
- `actorType` (`user | moderator | system`), `actorId` (nullable), `payload` (typed per eventType, zod-validated), `at`
- Corrections are new events referencing `correctsEventSeq` — originals never mutate. This collection is the transparency primitive of the whole platform.
- Indexes: `{issueId, seq}` unique; `{issueId, at}`.

### 5.8 `polls`
- `issueId`, `type` (`severity_scale | binary | multi_option`), `question`, `options` (binary/multi), `scaleConfig` (severity: 1–5 with labels)
- `scope` (enum `national | state | city | zone | ward`, inherited from the issue at poll creation)
- `eligibility` ({ minTier: `L1`, geoUnitIds: [] }) — empty `geoUnitIds` ⇒ national (L1 in-country check only); non-empty ⇒ location-scoped (user's declared location must resolve within one of these units)
- `quorum` (scope-aware):
  - location scopes: `{ minTotalVotes, minVerifiedVotes, minActiveAreaShare }`
  - national scope: `{ minTotalVotes, minVerifiedVotes, minDistinctRegions, breadthLevel: 'state' }`
- `startsAt`, `endsAt`, `status` (`scheduled | open | closed | voided`)
- `liveCounters` ({ totalVotes, verifiedVotes, distinctRegions }) — public while open. **Distribution fields are NEVER returned by the API while status=open.**
- `resultsSnapshot` ({ distribution, totalVotes, verifiedVotes, distinctRegions, quorumMet, closedAt }) — written once at close inside a transaction, then immutable.
- `createdBy` (moderator) or `trigger` (`auto_confirmation_threshold`)
- Indexes: `{issueId, status}`; `{status, endsAt}` (for the closing job).

### 5.9 `votes`
- `pollId`, `userId`, `choice`, `voterTierAtCast` (`L1 | L2`), `locationAtCast` (`{ geoUnitId, level } | null` — null when the voter has no declared location; national polls accept these), `castAt`
- `integrity` ({ ipHash, deviceFingerprintHash, phoneCountryAtCast, velocityFlag }) — internal only
- **Unique compound index `{pollId, userId}`** — the anti-double-vote guarantee. Vote insert + counter increment happen inside a Mongo transaction.
- `locationAtCast` powers the national breadth metric (`distinctRegions`) with no extra schema — roll it up to `breadthLevel` at count time.
- The API must never expose `userId` paired with `choice` to any consumer, including admins via normal endpoints (see §8).

### 5.10 `comments`
- `issueId`, `parentId` (null = top-level), `body` (markdown-lite, sanitized), `stance` (`support | oppose | neutral | null`), `authorId`
- `counters` ({ up, down, replies }), `status` (`visible | flagged_hidden | removed`), `deletedAt`, `editedAt`
- Indexes: `{issueId, parentId, createdAt}`; `{authorId, createdAt}`.

### 5.11 `comment_votes`
- `commentId`, `userId`, `value` (+1/−1), unique `{commentId, userId}`.

### 5.12 `follows`
- `userId`, `issueId`, `notif` ({ timeline, polls, digest }), unique `{userId, issueId}`.

### 5.13 `notifications`
- `userId`, `type`, `title`, `body`, `link`, `payload`, `readAt`, `channelState` ({ inApp, emailQueuedAt, emailSentAt })
- Index `{userId, readAt, createdAt}`. Optional TTL at 180 days for read items.

### 5.14 `media`
- `ownerId`, `issueId` (nullable until attached), `kind` (`image | video`), `s3Key`, `thumbKey`, `mime`, `bytes`
- `exif` ({ takenAt, gps: GeoJSON Point | null, device }), `geoMatch` (`inside_scope | nearby | mismatch | no_gps`) — computed on upload against the issue's tagged location when present; `no_gps`/not-applicable for national issues with no location. Feeds evidence-quality signal.
- `moderationStatus` (`pending | approved | rejected`), `rejectionReason`
- Index `{issueId, moderationStatus}`.

### 5.15 `flags`
- `targetType` (`issue | comment | media | user`), `targetId`, `reporterId`, `reason` (enum + free text), `status` (`open | upheld | dismissed`), `resolvedBy`, `resolvedAt`
- Index `{status, createdAt}`.

### 5.16 `moderation_actions` (append-only audit)
- `actorId`, `action`, `targetType`, `targetId`, `reason`, `metadata`, `at`
- Every privileged mutation writes here. No exceptions.

### 5.17 `categories`
- `key`, `label`, `icon`, `active`. Categories are **scope-agnostic** (the same category can host a ward issue or a national one).
- Seeded set (extensible via admin): `civic_infrastructure`, `water`, `sanitation`, `roads_transport`, `environment`, `public_health`, `education`, `energy_policy`, `governance`, `public_safety`, `digital_rights`, `other`.

### 5.18 `duplicate_candidates`
- `issueId`, `candidateIssueId`, `score`, `signals` ({ distanceMeters | null, textSim }), `status` (`pending | merged | dismissed`), `resolvedBy`.
- `distanceMeters` is null when either issue is national/untagged (no geo signal — text similarity only).

### 5.19 `analytics_events`
- `type`, `userId` (nullable), `scope`, `geoUnitId` (nullable), `payload`, `at`. Capped collection or 90-day TTL.

---

## 6. API Surface (REST, `/api/v1`, JSON)

> All list endpoints: cursor pagination (`?cursor=&limit=`), max limit 50. Auth via `Authorization: Bearer <accessJWT>`. Roles enforced by middleware. Zod validation on every body and query.

### auth
- `POST /auth/otp/request` — { phone } → sends OTP (Redis rate limits: 3/phone/hour, 10/IP/hour). Rejects phone-country prefixes outside the allow-list (Phase 1: `+91`).
- `POST /auth/otp/verify` — { phone, otp } → creates user (L1) or logs in; returns access + refresh; stores `phoneCountry`
- `POST /auth/refresh` · `POST /auth/logout`
- `POST /auth/email/attach` + `POST /auth/email/verify` (optional email, for digests)

### users
- `GET /users/me` · `PATCH /users/me` (prefs, pseudonym — enforce 30-day rename cooldown)
- `GET /users/:handle` — public profile: handle, avatarSeed, credibilityLevel, coarse location name (if set), contribution counts. **Nothing else.**
- `POST /users/me/location` — set/change declared location (**optional**; 90-day cooldown; via geolocation resolve or manual pick) · `DELETE /users/me/location` (unset)
- `POST /users/me/l2` — submit L2 evidence (method + media, scoped to a geo unit) · `GET /users/me/l2` — status

### geo
- `GET /geo/units?level=&parentId=` (browse the hierarchy + stats) · `GET /geo/units/:id`
- `GET /geo/resolve?lat=&lng=` — point-in-polygon at ward level; returns the full ancestry chain (ward → zone → city → state → country)

### issues
- `POST /issues` — create (tier + scope gate per §3 Decision 10). **Location is optional**; omit it ⇒ `scope: national`. Runs duplicate detection first: response may be `{ duplicates: [...] }` requiring `?force=true` or a "join instead" action
- `GET /issues` — filters: `scope, geoUnitId, category, status, sort=trending|new|most_supported`, `bbox` (map view; returns only located issues)
- `GET /issues/:slug` (public, SSR-consumed) · `PATCH /issues/:id` (author within 24h, else moderator)
- `POST /issues/:id/confirm` — "I face this too / I agree" (L1+, one per user)
- `GET /issues/:id/timeline` (public, paginated ascending)
- `POST /issues/:id/follow` · `DELETE /issues/:id/follow`

### polls & votes
- `POST /issues/:id/polls` (moderator) · `GET /polls/:id`
  - While open: question, option labels, liveCounters (incl. `distinctRegions` for national), quorum config + progress, endsAt. **No distribution.**
  - After close: full resultsSnapshot.
- `POST /polls/:id/votes` — { choice } — checks: poll open, tier ≥ L1, **phoneCountry ∈ allow-list**, and if the poll is location-scoped, the user's declared location ∈ poll.eligibility.geoUnitIds; declared location must not have changed after the poll opened; no existing vote (unique index is the final guard). **National polls skip the location check entirely.** Transactional.
- `GET /polls/:id/my-vote` — returns only the caller's own choice.

### comments
- `POST /issues/:id/comments` · `GET /issues/:id/comments?sort=top|new`
- `PATCH /comments/:id` (author, 15-minute edit window, sets `editedAt` flag) · `DELETE /comments/:id` (soft)
- `POST /comments/:id/vote` — { value: 1 | -1 | 0 }

### media
- `POST /media/presign` — returns presigned S3 PUT (validates mime/size: images ≤ 10 MB, video ≤ 100 MB)
- `POST /media/complete` — { s3Key, issueId? } → queues EXIF/geoMatch job → creates media doc (moderationStatus=pending)

### notifications
- `GET /notifications` · `POST /notifications/read` — { ids | all }

### moderation (role: moderator)
- `GET /mod/flags?status=open` · `POST /mod/flags/:id/resolve`
- `GET /mod/duplicates` · `POST /mod/duplicates/:id/merge` · `POST /mod/duplicates/:id/dismiss`
- `POST /mod/issues/:id/status` — lifecycle transition (validated against state machine)
- `POST /mod/issues/:id/timeline` — author `OFFICIAL_RESPONSE_LOGGED` / `MODERATOR_NOTE` events (sets `officialResponseAt` when applicable)
- `POST /mod/issues` — create a state/national issue on behalf of the community (also available to eligible-credibility users via the normal endpoint)
- `GET /mod/media?status=pending` · `POST /mod/media/:id/review`
- `GET /mod/l2-queue` · `POST /mod/l2/:userId/review`

### admin (role: admin)
- `GET /admin/users` (search by handle; NO phone/email exposure — see §8) · `POST /admin/users/:id/role` · `POST /admin/users/:id/suspend`
- `GET /admin/analytics/overview` — DAU/WAU/MAU, retention cohorts, issues per scope, issues per region, poll participation
- `POST /admin/categories` · `PATCH /admin/quorum-defaults` (separate default sets for location scopes and national) · `PATCH /admin/scope-creation-rules` (credibility gates from Decision 10)

### search
- `GET /search?q=` — issues by title/description. Mongo text index now, behind a service abstraction so Atlas Search can replace it without API changes.

---

## 7. Core Logic Specifications

### 7.1 Issue lifecycle state machine
```
REPORTED → COMMUNITY_VERIFIED → CONSENSUS_BUILDING → MANDATED
   ↓              ↓                     ↓
REJECTED       MERGED               ARCHIVED   (any non-terminal state can be archived)
```
- `REPORTED` → `COMMUNITY_VERIFIED`: automatic when confirmations ≥ N (config, default 10) from distinct L1+ users, OR moderator override.
- `COMMUNITY_VERIFIED` → `CONSENSUS_BUILDING`: automatic when a poll opens (moderator-created, or auto-triggered at confirmations ≥ M, default 50).
- `CONSENSUS_BUILDING` → `MANDATED`: automatic at poll close if ALL scope-appropriate quorum thresholds met AND the majority severity meets a configurable floor. `MANDATED` is Phase 1's terminal success state — the Phase 2 hook.
- **Scope note:** a `MANDATED` national issue carries far more weight and far more manipulation incentive than a mandated ward issue. Mandate floors are configurable **per scope** (national floors default higher than local). Nothing here confers legal force — the UI must frame a mandate as a documented consensus signal, not a legal instrument (see §9 copy rules).
- Every transition: appends to `statusHistory`, emits a `STATUS_CHANGED` timeline event, notifies followers. Invalid transitions throw. Encode the transition table as data, not if-chains.

### 7.2 Duplicate detection & merge
- On `POST /issues`: text similarity on titles (trigram/keyword overlap — keep it simple, no ML) is **always** run. A geo query (same category within 500 m) is run **only when the new issue is location-tagged**; national/untagged issues use text similarity alone and should be deduped more conservatively (higher text threshold) because there is no location to disambiguate. Score ≥ threshold → return candidates; the user either joins (becomes a confirmation on the existing issue) or forces creation (which also creates a `duplicate_candidates` row for moderator review).
- Merge (moderator): losing issue → status `MERGED`, `mergedIntoIssueId` set; confirmations/follows/media re-pointed via background job; `ISSUE_MERGED` event on both timelines; losing slug 301-redirects on the web app.

### 7.3 Poll & quorum engine (scope-aware)
- Vote cast = Mongo transaction: insert vote (unique index `{pollId, userId}`) + `$inc` liveCounters (`totalVotes` always, `verifiedVotes` when `voterTierAtCast=L2`). `distinctRegions` is **not** incremented per-vote (it is a set cardinality) — recompute it in the closing job and, for the live counter, maintain it via a Redis `PFADD`/HyperLogLog or a per-poll set keyed by `breadthLevel` geo unit.
- BullMQ repeatable job closes polls past `endsAt`: compute distribution from votes, evaluate the scope-appropriate quorum, write immutable `resultsSnapshot`, emit `POLL_CLOSED` + `POLL_RESULT` timeline events, update issue `severityScore`, trigger the state machine, notify followers + voters.
- **Quorum evaluation:**
  - **Location-scoped polls:** `totalVotes ≥ minTotalVotes` AND `verifiedVotes ≥ minVerifiedVotes` AND `(totalVotes / geoUnit.stats.activeUsers30d) ≥ minActiveAreaShare`.
  - **National polls:** `totalVotes ≥ minTotalVotes` AND `verifiedVotes ≥ minVerifiedVotes` AND `distinctRegions ≥ minDistinctRegions`, where `distinctRegions` = count of distinct `breadthLevel` (default `state`) geo units among voters **who have a declared location**. National polls do **not** use an active-user percentage (the national denominator makes it meaningless). Breadth is a floor over located voters only; absolute totals carry the primary weight.
- Location-unit `activeUsers30d` recomputed nightly (a user counts as active with any authenticated request in the last 30 days).

### 7.4 Anti-abuse
- One account per phone (`phoneHash` unique). OTP rate limits in Redis. In-country phone-prefix gate at signup and re-checked at vote time (`phoneCountryAtCast`).
- Location-scoped voting is restricted to matching declared location; location-change cooldown 90 days; a location change after a poll opened does not grant eligibility for that poll.
- **National polls are the highest-value astroturf target** (no natural size ceiling like a ward). Velocity heuristics (async job — never blocks a vote) run with tighter sensitivity at national scope: flag abnormal vote velocity, high shared-ipHash concentration, single-region domination of a supposedly national poll, or burst signups → surface on the moderator dashboard. Moderators may `void` a poll (with mandatory reason → timeline event).
- Global rate limits: 100 req/min/user; stricter write limits for `credibilityLevel=new` (5 issues/day, 30 comments/hour).

### 7.5 Credibility
- Internal score: +10 issue reaching COMMUNITY_VERIFIED, +2 confirmation on an issue that reaches it, +3 approved media with `geoMatch=inside_scope`, +1 comment net-upvoted ≥ 5; −15 flag upheld against own content, −30 participation flagged in a voided poll.
- Public display: level only (`new` 0–49, `trusted` 50–199, `veteran` 200+). Never show raw numbers. These levels also gate issue-scope creation per §3 Decision 10.

### 7.6 Timeline event system
- Single writer path: only the timeline module writes `timeline_events`; other modules emit domain events it consumes. This guarantees `seq` monotonicity (per-issue counter via `findOneAndUpdate`, or Redis INCR with reconciliation).
- Public timeline API is ascending, cursor-paginated; the frontend renders newest-first with a "jump to start" affordance.

### 7.7 Notification & reminder engine (BullMQ)
- **Fan-out:** timeline events → notifications for followers per their per-issue prefs (batched, chunked jobs; never synchronous fan-out on the request path). National issues can have very large follower sets — fan-out MUST be chunked and queued, never inline.
- **Poll deadline reminders:** T-48h and T-6h to eligible users who haven't voted (national: all L1+; location: matching-location users).
- **Escalation reminders (the retention engine):** daily job scans issues where `status ∈ {COMMUNITY_VERIFIED, CONSENSUS_BUILDING, MANDATED}` and `officialResponseAt` (or `firstReportedAt` if none) is 30/60/90/180 days old → emits an `ESCALATION_REMINDER` timeline event ("Day 90: no official response recorded from {accountableAuthority}") + notifies followers. Idempotent per (issue, milestone).
- **Digests:** daily/weekly email per prefs: followed-issue activity + top issues in the user's location (if set) + top national issues. Email behind a provider abstraction (Mailhog locally; SES/Resend adapter interface for production).

### 7.8 Trending
- Score = time-decayed engagement: `(confirmations*3 + votes*2 + comments + follows*2)` with exponential decay (half-life 72h), recomputed by a job every 15 minutes into Redis sorted sets. Maintain **three trending buckets**: per-location (the user's declared location), citywide/regional, and **national**. `sort=trending` reads the bucket implied by the active `scope`/`geoUnitId` filter, defaulting to national.

---

## 8. Anonymity & Privacy Requirements (hard rules)

1. No real-name field exists in any schema, form, or API.
2. Phone: stored only as `phoneHash` + `phoneEncrypted` (+ derived `phoneCountry`). No endpoint returns the number — including admin endpoints. Lawful-request access is a documented manual DB procedure, not an API.
3. Vote secrecy: no API response, log line, or export may pair `userId` (or handle) with a vote `choice`, except `GET /polls/:id/my-vote` for the caller themself. Admin analytics operate on aggregates only. The national breadth metric is a count of distinct regions, never a region↔choice map.
4. Public profiles expose: handle, generated avatar, credibility level, coarse location name (only if the user set one), contribution counts. Nothing else, ever.
5. IP addresses stored only as salted hashes in `integrity` metadata, TTL 90 days.
6. EXIF GPS from evidence is used to compute `geoMatch`, then coordinates are truncated to 3 decimals (~110 m) before storage; EXIF is stripped from all publicly served copies.
7. Logs (pino) must redact: phone, otp, email, tokens, choice, precise coordinates. Add a redaction test.
8. Account deletion: soft-delete the user, replace handle with `deleted_user_xxxx` on public surfaces, retain votes as anonymous counts, purge `phoneEncrypted` after a configurable retention window (default 180 days).

---

## 9. Frontend Spec (Next.js, App Router, TypeScript)

### Stack
- Tailwind CSS; TanStack Query for client data; React Hook Form + zod (schemas shared from `/packages/shared`); MapLibre GL (free) with geo-unit GeoJSON overlay; Recharts for admin analytics only.
- SSR/ISR for all public pages (SEO is a growth channel). Authenticated dashboards are client-rendered.
- Dynamic OG image generation (`@vercel/og`/satori) for issue share cards: title, scope/location, status badge, participation metrics — optimized for WhatsApp/Reddit link previews.

### Routes
| Route | Rendering | Notes |
|---|---|---|
| `/` | ISR | Landing: value prop, live counters (issues, verified citizens, active polls, regions covered), 3 featured issues (mix of national + local), how-it-works |
| `/issues` | SSR | Explorer with a **scope switcher** (National / My Location / Map). Map view (boundaries, pins, severity heat) shows only located issues; National and list views need no map. Filters: scope, category, region, status, sort |
| `/issues/[slug]` | SSR | Issue detail: header (title, category, scope/location or "National", status badge, severity, participation metrics, follow/share) + tabs: Timeline / Polls / Discussion + evidence gallery |
| `/issues/[slug]/polls/[pollId]` | SSR | Poll page: scope-aware quorum progress (area-share bar for local, breadth bar for national), countdown, vote UI (if eligible), live participation, distribution only when closed |
| `/regions/[geoUnitId]` | ISR | Region page (works at ward/city/state level): stats, active issues, recent mandates |
| `/report` | client | Report wizard: category → description → **optional** location step ("Tag a location — leave blank to raise this as a national issue") → evidence → duplicate-check step → submit |
| `/onboarding` | client | OTP signup → **optional** location pick (map assist, skippable) → interests → follow 3 suggested issues. Target < 2 minutes |
| `/me` | client | My dashboard: followed-issue feed, "polls closing this week" (national + my-location), reminders |
| `/me/profile`, `/me/settings`, `/me/location`, `/me/verify` | client | Pseudonym/avatar reroll, prefs, optional location set/change, L2 submission flow |
| `/u/[handle]` | SSR | Public profile (per §8.4 only) |
| `/notifications` | client | |
| `/mod/*` | client | Flag queue, duplicate merge, media review, L2 review, timeline authoring, status transitions, national/state issue authoring |
| `/admin/*` | client | Users/roles, analytics, categories, quorum defaults (per scope), scope-creation rules |
| `/about`, `/privacy`, `/how-it-works` | static | Privacy page must plainly explain the pseudonymity model |

### Key components
`IssueCard`, `IssueMap`, `ScopeSwitcher`, `TimelineFeed` (typed renderers per eventType), `PollCard` (open vs closed variants), `QuorumProgress` (area-share vs breadth variants), `ParticipationBadge` ("1,342 votes · 317 verified" or "48,910 votes · 6,204 verified · 22 regions"), `StanceCommentThread`, `EvidenceGallery` (geoMatch badge per item), `LocationPicker` (map + search, with a clear "skip / national" path), `DuplicateSuggestions`, `VerificationBadge` (L2), `CredibilityBadge`, `ShareCard`.

### UX rules
- Anonymity-forward copy: onboarding explicitly says "You appear publicly as {handle}. Your phone number is never shown to anyone."
- Optional-location clarity: the report and onboarding flows must make it obvious that skipping location is a first-class choice, not an incomplete form — "No location? This becomes a national issue everyone can vote on."
- Mandate framing: anywhere a `MANDATED` state is shown, copy must describe it as documented public consensus, never as a binding legal outcome.
- Long-timeline UX: group events by month with milestone markers; sticky issue-summary header; a "story so far" block at the top generated from milestone events (template-based, not LLM).
- Empty-state honesty: issues with no official response show the day counter prominently ("Day 47 — no official response recorded"). Silence is content.
- Mobile-first: primary traffic will arrive on phones via WhatsApp/Reddit links (national issues especially).

---

## 10. Moderation & Admin Requirements

- Every moderator/admin mutation writes to `moderation_actions` (append-only) and, where public-facing, a timeline event. No silent state changes anywhere in the system.
- Moderator dashboard queues: flags, duplicate candidates, pending media, L2 verifications, and national/state issue proposals — each with count badges and a keyboard-friendly review flow.
- Admin analytics: DAU/WAU/MAU, D1/D7/D30 retention cohorts, signups per region, issues per scope and per region per status, poll participation rate, national poll breadth distribution, notification CTR.

---

## 11. Security Requirements

- Helmet, strict CORS (web origin only), refresh token in httpOnly SameSite=strict secure cookie with rotation + family-reuse detection.
- Zod validation on 100% of inputs; centralized error handler; no stack traces in responses.
- Sanitize all user markdown (rehype-sanitize allowlist).
- Presigned uploads re-validated server-side on `complete` (mime sniff, size).
- Secrets via env only; maintain `.env.example`; no secrets in repo.
- Dependency audit in CI (`pnpm audit --prod`, gate on high severity).

---

## 12. Testing & Quality

- Vitest. Priority order:
  1. Vote-casting concurrency (fire N parallel votes for one user, assert exactly 1 persists).
  2. State-machine transitions, including invalid ones.
  3. **Quorum evaluation matrix, both scope families:** location polls (all pass/fail combinations of total / verified / area-share) AND national polls (total / verified / distinct-region breadth), including national voters with no declared location.
  4. Eligibility: national poll accepts any L1 in-country user (with and without a location); location poll rejects non-matching or unset locations; out-of-country phone prefix rejected at vote time.
  5. Geo resolution: point-in-polygon returns the correct ward→…→country ancestry.
  6. Privacy redaction (API responses and logs contain no phone, no precise coordinates, and no userId↔choice pairing; breadth is a count, never a region↔choice map).
  7. Timeline `seq` monotonicity under concurrent writers.
  8. Reminder idempotency per (issue, milestone).
- Seed script: geo hierarchy (India → Karnataka → Bengaluru → 5 real BBMP wards + a few state/UT stubs), 30 demo users across tiers and locations (including some with no location), 12 issues spanning scopes (national, state, city, ward) and all lifecycle states, 5 polls (open + closed, national + location), timelines exercising every event type. Fully demoable locally with one command.
- ESLint + Prettier + strict TS everywhere. CI: typecheck, lint, test.

---

## 13. Local Dev

- `docker compose up` → Mongo (single-node **replica set** — required for transactions), Redis, MinIO, Mailhog.
- `pnpm dev` runs web (3000) + api (4000) concurrently. `pnpm seed` loads the geo hierarchy + demo data.
- Maintain `CLAUDE.md` at repo root summarizing stack, commands, module map, plus pointers to this file's §3 (locked decisions) and §15 (non-goals).

---

## 14. Build Milestones (work strictly in order; each milestone ends green: typecheck + lint + tests + seeded demo)

- **M0 — Scaffolding:** monorepo, workspaces, docker-compose, shared package (enums/types/zod, incl. the `scope` enum), CI, health endpoints, CLAUDE.md.
- **M1 — Identity & Geography (optional location):** auth module (mock OTP provider locally, in-country prefix gate), JWT + refresh rotation, users, `geo` module (hierarchy seed + resolve endpoint), **optional** declared-location set/change with 90-day cooldown, rate limiting. *Acceptance:* signup → L1 with no location can already be a valid national voter; setting a location is optional; all §8 privacy rules enforced in responses.
- **M2 — Issues & Evidence:** issues CRUD with **optional location + derived scope + Decision-10 creation gates**, categories, duplicate detection (text always, geo only when located), confirmations, media (presign → EXIF job → geoMatch), timeline module + first event types, REPORTED→COMMUNITY_VERIFIED automation. *Acceptance:* both a national issue (no location) and a ward issue can be created end-to-end via API; seed demo shows both.
- **M3 — Polls & Votes:** poll engine, transactional voting, scope-conditional eligibility, hidden-distribution enforcement, closing job, **scope-aware quorum (area-share for local, breadth for national)**, MANDATED transition with per-scope floors, severity score. *Acceptance:* concurrency test green; national and location quorum matrices green; open-poll API demonstrably leaks no distribution.
- **M4 — Web (public):** landing, explorer with scope switcher + map, issue detail (timeline/polls/discussion tabs), poll page (both quorum variants), region pages, SSR + OG share cards, report wizard (optional-location step), onboarding (optional-location step).
- **M5 — Engagement:** comments + stances, follows, notifications, digests (national + local), reminder engine (poll deadlines + escalation milestones), trending (national + regional + local buckets), `/me` dashboard, notification center.
- **M6 — Governance:** moderation queues (flags, duplicates, media, L2, national/state proposals), timeline authoring for official responses, admin dashboard + analytics, credibility jobs, velocity-anomaly flagging (tighter at national scope), privacy redaction tests, account deletion flow.

---

## 15. Non-Goals / Guardrails (refuse scope creep toward these)

- **No payments/donations/ledgers** — no Stripe/Razorpay, no wallet models, no "contribute money" UI. "Contribute" in all product copy means evidence, votes, verifications, and discussion.
- **No legal features** — no lawyer roles, case management, or PIL language in the UI beyond the About page's mission description. A `MANDATED` issue is documented consensus, never presented as binding.
- **No Aadhaar integration. No real-name fields. No public vote attribution.**
- **No microservices, no Kubernetes, no GraphQL, no blockchain** in Phase 1. Modular monolith + REST, per §4.
- **No LLM features** (timeline summaries are template-based).
- **No location requirement** — never make declared location or issue location mandatory to participate; national participation must always work at L1.
- If a task appears to require violating §3 or §8, stop and ask the maintainer instead of improvising.

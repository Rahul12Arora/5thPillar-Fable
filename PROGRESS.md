# Build Progress — Fifth Pillar Phase 1

> **Purpose:** resume file. If the session/chat is lost, read this + `CLAUDE.md` +
> `fifth-pillar-phase1-instructions.md` (the spec — §14 milestones, §3 locked decisions,
> §8 privacy rules, §15 non-goals) and continue from "Next up".
> For a full architectural walkthrough with diagrams, see `ARCHITECTURE.md`.
>
> **Keep this file updated at every milestone end** (and mid-milestone if stopping).

**Last updated:** 2026-07-15 · **Current state: ALL MILESTONES COMPLETE — M0–M6 ✅ · Phase 1 done**

Post-Phase-1 backlog (known deferrals, see milestone notes): markdown-lite rendering with
rehype-sanitize for comments, per-event trending decay, real SMS gateway + SES/Resend email
adapters, Atlas Search swap, evidence gallery approved-only tightening (currently
approved+pending), interests step in onboarding, mobile OG font tuning. Phase 2 hooks:
`MANDATED` is the terminal state Phase 2 extends; no payment/legal code exists anywhere.

## How to verify the current state

```bash
docker compose -f infra/docker-compose.yml up -d   # mongo rs0, redis, minio, mailhog
pnpm install
pnpm typecheck && pnpm lint && pnpm test           # all green (22 API tests + 5 shared)
pnpm seed                                          # idempotent geo hierarchy seed
pnpm dev                                           # web :3000, api :4000
```

Smoke flow (mock OTP is printed to the API console as `[MOCK SMS] OTP for +91...`):
`POST /api/v1/auth/otp/request` → `POST /api/v1/auth/otp/verify` → Bearer token →
`GET /api/v1/users/me`, `GET /api/v1/geo/resolve?lat=12.9352&lng=77.6245` (Koramangala),
`POST /api/v1/users/me/location`.

## Done

### M0 — Scaffolding ✅
- pnpm monorepo: `apps/api` (Express 5 + TS, stateless), `apps/web` (Next 15 App Router +
  Tailwind 4), `packages/shared` (enums/constants/zod — single source of truth),
  `packages/config` (tsconfig + eslint flat base).
- `infra/docker-compose.yml`: Mongo 7 single-node replica set `rs0` (self-initiating
  healthcheck, host-reachable), Redis 7, MinIO (+ auto-created `media` bucket), Mailhog.
- API: helmet, strict CORS to `WEB_ORIGIN`, zod-validated env (`src/config/env.ts`), pino
  with §8.7 redaction paths, centralized error handler (no stack traces),
  `/api/v1/health` + `/api/v1/health/ready`.
- CI (`.github/workflows/ci.yml`): typecheck → lint → test → `pnpm audit --prod` (high gate).
- Git repo initialized; **no commits made yet**.

### M1 — Identity & Geography ✅
- **geo module**: `geo_units` (5.4) with 2dsphere boundary index; `GET /geo/units`,
  `GET /geo/units/:id`, `GET /geo/resolve?lat=&lng=` (point-in-polygon → full ancestry).
- **Geo seed** (`pnpm seed`, idempotent): India → all 36 states/UTs (ISO codes, stubs) →
  Bengaluru → 8 BBMP zones → **5 real wards with real boundaries** (Yelahanka Satellite
  Town, Hebbala, Vijayanagar, Domlur, Koramangala) from DataMeet KGIS data at
  `infra/seeds/geo/bbmp-wards.geojson` (243-ward file trimmed; re-extend from
  github.com/datameet/Municipal_Spatial_Data `Bangalore/BBMP.geojson`).
- **auth module**: mock OTP provider (console + test hook; provider interface for real
  gateway), +91 allow-list gate at request AND verify, OTP hash/attempts/TTL (5.2), Redis
  rate limits (3/phone/h, 10/IP/h in service + IP-window middleware), JWT access (15m) +
  refresh rotation with **family-reuse detection** (5.3) in httpOnly SameSite=strict cookie
  scoped to `/api/v1/auth`, logout, optional email attach/verify (nodemailer → Mailhog,
  test-captured).
- **users module** (5.1): phone stored ONLY as SHA-256+pepper hash + AES-256-GCM ciphertext;
  auto-generated `Adjective Noun_1234` handles (30-day rename cooldown), `GET/PATCH /users/me`,
  §8.4-shaped `GET /users/:handle`, optional declared location set/unset
  (geoUnitId or lat/lng resolve, 90-day cooldown incl. across unset, country-level rejected).
- **Infrastructure**: typed in-process event bus (`lib/event-bus.ts` — cross-module rule §4),
  Redis fixed-window rate limiter (fail-open), `requireAuth`/`requireRole`/`requireTier`
  middleware, global 100 req/min limit.
- **Tests (22)**: OTP signup→L1-with-no-location (the national-voter acceptance), login,
  wrong OTP, out-of-country 403, per-phone rate limit, refresh rotation + reuse-revokes-family,
  logout, email verify, public-profile exact shape (no phone/email/score), rename + location
  cooldowns, country-unit rejection, unset location, resolve ancestry, resolve 404/validation.
  Tests use mongodb-memory-server + ioredis-mock (hermetic; `NODE_ENV=test` auto-set by vitest).

### M2 — Issues & Evidence ✅
- **timeline module** (5.7/7.6): append-only `timeline_events`, per-issue monotonic `seq` via
  `timeline_counters` findOneAndUpdate, payloads zod-validated against
  `packages/shared/src/schemas/timeline.ts` (all 11 event types defined, incl. M3 poll ones).
  SINGLE WRITER: only `timeline/listeners.ts` writes, consuming bus events. Public
  `GET /issues/:id/timeline` ascending cursor.
- **issues module** (5.5/5.6/5.17/5.18): scope DERIVED from optional location (national when
  untagged; unit level otherwise; lat/lng resolves to ward); Decision-10 credibility gates
  (ward/zone/city=new, state=trusted, national=veteran, mods bypass); slug gen; duplicate
  detection §7.2 (trigram Dice on titles always + 500m same-category $near only when located;
  thresholds 0.45 located / 0.60 national; 409 `{duplicates}` → `?force=true` creates +
  `duplicate_candidates` row); confirmations (unique per user, no self-confirm, milestones
  10/25/50/100/250/1000) with REPORTED→COMMUNITY_VERIFIED at 10; state machine §7.1 as data
  (`state-machine.ts`); PATCH author-24h/moderator; list filters scope/geoUnitId/category/
  status/bbox + cursor (sort=trending falls back to most_supported until M5 Redis buckets);
  categories seeded (12) + `GET /categories`.
- **media module** (5.14): presign (mime/size validated) → complete (magic-number sniff §11,
  owner-scoped keys) → BullMQ `media.process` job (inline in tests): EXIF via exifr, GPS
  truncated to 3 decimals §8.6, sharp re-encode strips metadata from stored copy + 512px
  thumb, geoMatch classify (inside_scope/nearby≤5km-of-centroid/mismatch/no_gps) →
  `media.processed` event → issues listener bumps evidenceCount, timeline appends
  EVIDENCE_ADDED. `lib/storage.ts` port: S3/MinIO real, in-memory in tests.
- **search module**: `GET /search?q=` behind service abstraction (Mongo text index).
- **Gotcha fixed**: Mongoose materializes nested paths — check `location.point.coordinates`,
  never the `point` subdoc truthiness. Express 5: `req.body` is undefined when no body sent.
- Demo seed extended: 15 users (veteran/trusted/moderator, mixed L1/L2, some no-location),
  4 issues via REAL service paths: national E20 (REPORTED), Koramangala ward footpath
  (COMMUNITY_VERIFIED via 11 confirmations, real timeline), Bengaluru city, Karnataka state.

### M3 — Polls & Votes ✅
- **polls module** (5.8/5.9): Poll doc carries NO per-option counters — the distribution is
  first computed at close inside a transaction, so an open poll cannot leak it (§3 D4).
  Types: severity_scale (1–5, default labels), binary (default yes/no), multi_option (2–8).
  Scope + electorate inherited from the issue at creation; quorum defaults per §3 D2
  (location 1000/100/30%; national 25000/2500/10-states breadthLevel=state), moderator can
  override per poll. Votes: unique `{pollId,userId}` + insert/counter-inc in a retried Mongo
  transaction; integrity {ipHash, deviceFingerprintHash, phoneCountryAtCast}; locationAtCast
  snapshot (null for unlocated voters).
- **Eligibility** (§3 D8): open-window check; phoneCountry re-check at vote; location polls
  require declared location whose ANCESTRY intersects eligibility.geoUnitIds and
  `changedAt <= startsAt` (codes: LOCATION_REQUIRED / LOCATION_NOT_ELIGIBLE /
  LOCATION_CHANGED_AFTER_OPEN); national polls skip all location checks.
- **Quorum engine** (`polls/quorum.ts`, pure fns): location total+verified+area-share (share
  fails CLOSED on zero denominator); national total+verified+breadth over located voters
  only. Live breadth via Redis SADD/SCARD (display only); exact recount at close.
- **Closing** (`polls/closing.ts`): `sweepPolls()` opens due scheduled + closes due open
  polls (BullMQ repeatable `polls.sweep` every 60s; called directly in tests/seed).
  closePoll: aggregate votes → snapshot {distribution, totals, distinctRegions, areaShare,
  quorumMet, severityMean} in txn → POLL_CLOSED/POLL_RESULT timeline events →
  `issues/service.applyPollOutcome` (counters, severityScore=mean*20, and
  CONSENSUS_BUILDING→MANDATED when quorumMet AND severity poll mean ≥ per-scope floor —
  MANDATE_SEVERITY_FLOORS in shared: ward/zone/city 3.5, state/national 4).
- **Auto-poll** (§7.1): polls listener on `issue.confirmation_milestone` ≥ 50 opens a
  severity poll (trigger `auto_confirmation_threshold`), idempotent.
- **activeUsers30d**: `lastActiveAt` touched by requireAuth (15-min throttle);
  `geo.stats` daily job → users.locationStats() aggregated up ancestry into geo_units.stats.
- Poll open transitions issue COMMUNITY_VERIFIED→CONSENSUS_BUILDING; POLL_OPENED authored.
- Tests (66 api total): §12.1 concurrency (10 parallel votes ⇒ exactly 1 persists, counter=1),
  §12.3 full pass/fail matrices both families + fail-closed denominator, §12.4 eligibility
  incl. unlocated national voters + out-of-country + late location change, hidden-distribution
  string assertions, close→MANDATED end-to-end, quorum-miss stays CONSENSUS_BUILDING,
  auto-trigger idempotency. Test DB is now MongoMemoryReplSet (transactions).
- Seed: demo users active + geo stats computed; 3 polls — OPEN national binary (E20), OPEN
  ward severity (footpath), CLOSED city severity with real votes ⇒ city issue MANDATED
  (severity 86), timeline showing all 8 event types in sequence.

### M4 — Web (public) ✅
- **API additions for the web**: `GET /issues/:id/media` (public URLs via `S3_PUBLIC_URL`,
  approved+pending until M6 tightens), `GET /geo/units/:id/boundary` (GeoJSON Feature),
  `GET /stats/overview` (analytics module; count fns exposed per-module to respect §4;
  Redis-cached 60s). MinIO bucket set to anonymous download (sanitized copies only).
- **Web foundations** (`apps/web/lib/`): `types.ts` (API DTO mirror), `server-api.ts`
  (SSR fetch, null on failure → empty states), `client-api.ts` (bearer token in
  localStorage + silent refresh-once-on-401; refresh cookie works cross-port on localhost
  because SameSite ignores ports), `auth.tsx` (AuthProvider), TanStack Query provider.
- **Routes** (§9 table): `/` ISR landing (live counters, 3 featured, how-it-works);
  `/issues` SSR explorer with ScopeSwitcher (National / My location / All / Map), category+
  sort filter chips, cursor "load more"; map view = MapLibre + OSM raster tiles, 5 ward
  boundary overlays, severity-colored pins from `?bbox=`; `/issues/[slug]` SSR detail
  (header, day-counter banner, mandate framing copy, tabs Timeline/Polls/Discussion-stub,
  evidence gallery w/ geoMatch badges); `opengraph-image.tsx` share card (next/og);
  `/issues/[slug]/polls/[pollId]` SSR poll page (VotePanel: countdown, choice buttons,
  my-vote, eligibility errors; closed = distribution bars from snapshot; QuorumProgress
  with area-share bar vs breadth bar); `/regions/[geoUnitId]` ISR (stats, children chips,
  recent mandates, active issues); `/u/[handle]` (§8.4 fields only); `/report` 5-step
  wizard (category → details → OPTIONAL location w/ "No location? This becomes a national
  issue" → evidence presign→PUT→complete → review; 409 duplicates → join-instead/confirm
  or force-create); `/onboarding` (OTP → pseudonym welcome copy → optional location, skip
  first-class); `/about`, `/privacy` (plain pseudonymity explainer), `/how-it-works`.
- Discussion tab is an M5 placeholder; follow buttons deferred to M5 (follows module).
- **Gotcha**: webpack in `next build` does NOT resolve `.js`-suffixed relative imports to
  `.ts` — web app uses extensionless relative imports (API keeps `.js` for tsx/NodeNext).
- Verified: `next build` clean (14 routes); prod server smoke against seeded API — landing
  counters, explorer, issue detail w/ Koramangala timeline, open ward poll (quorum bars),
  CLOSED city poll with final results + quorum met, region page, profile, privacy, OG
  image (PNG 91KB) all 200 with expected content.

### M5 — Engagement ✅
- **comments module** (5.10/5.11): threaded one level deep, optional stance tags
  (support/oppose/neutral), 15-min author edit window (`editedAt` flag), soft delete masks
  body+author, ±1 votes with delta-adjusted counters + denormalized `score` (sort=top),
  30/hour rate limit. Bodies stored plain-text (control chars stripped; HTML neutralized by
  React escaping — rehype-sanitize markdown-lite can layer on later). Author display via
  `users.publicMiniByIds` (§8.4-safe fields).
- **follows module** (5.12): unique per (user,issue), per-follow notif prefs
  (timeline/polls/digest), idempotent follow, `follow.changed` event → issue follower
  counter. `GET /users/me/follows` + `GET /users/me/feed` (recent timeline events across
  followed issues via `timeline.listRecentForIssues`).
- **notifications module** (5.13): model w/ 180-day TTL on read items; `GET /notifications`
  (+unread count) / `POST /notifications/read {ids|'all'}`; **chunked fan-out** — bus events
  (status_changed, poll.opened, poll.result, escalation_due) → `notifications.fanout` BullMQ
  job → paged follower reads honoring per-follow prefs (never inline, §7.7).
- **reminder engine** (§7.7), idempotent via `reminder_marks` unique keys:
  `reminders.poll_deadlines` (hourly): T-48h/T-6h to eligible non-voters (national = all
  L1+; location = users declared inside electorate via `geo.descendantUnitIds`);
  `reminders.escalations` (daily): 30/60/90/180-day silence milestones →
  `issue.escalation_due` → timeline ESCALATION_REMINDER (single-writer preserved) +
  follower fan-out.
- **digests** (§7.7): `digest.daily`/`digest.weekly` jobs → verified-email users by pref;
  unread count + top-3 local (user's trending bucket) + top-3 national; via mailer
  abstraction (Mailhog local, captured in tests).
- **trending** (§7.8): `trending.recompute` (15 min) → Redis zsets `trending:national` +
  `trending:geo:{unitId}` for every ancestry unit; score = (conf*3 + votes*2 + comments +
  follows*2) decayed half-life 72h (anchor = issue updatedAt — Phase 1 approximation of
  per-event decay); `sort=trending` reads bucket by filter, falls back to most_supported
  when cold; buckets expire after 2h if the job dies.
- `GET /polls/closing-soon?days=` (optionalAuth): national polls + the viewer's
  location-eligible polls, each with issue slug/title.
- **Web**: Discussion tab = live `CommentThread` (stance chips + composer, replies, ▲▼
  votes, top/new sort, paging); `FollowButton` on issue header; `/me` dashboard (followed
  feed, followed issues, polls closing this week, notification preview, no-location nudge);
  `/notifications` center (unread highlight, mark-all-read); header handle links to /me.
- **Gotcha**: any script that touches Redis (seed → trending) must `disconnectRedis()` or
  the process never exits.
- Verified: 83 tests green (comments matrix, follow counters, fan-out + mark-read, feed,
  poll-deadline + escalation idempotency incl. timeline events, digest email content,
  trending bucket ordering); live smoke — ward issue shows 8 followers/4 comments, stance
  comments render, trending returns E20 first, closing-soon lists the national poll;
  web /me + /notifications + Follow button all 200.

### M6 — Governance ✅ (Phase 1 complete)
- **flags** (5.15): `POST /flags` (L1+, unique per reporter+target, 20/h limit) → mod queue
  → resolve upheld/dismissed. Uphold auto-actions: comment → flagged_hidden, media →
  rejected; content owner takes −15 credibility (§7.5).
- **moderation_actions** (5.16): append-only audit via single `audit()` entrypoint — every
  privileged mutation (flag resolve, merge, status, timeline authoring, media/L2 review,
  void, role, suspend, settings) writes a row. No exceptions.
- **duplicate merge** (§7.2): queue lists pending rows with both issues; merge → losing
  MERGED + `mergedIntoIssueId`, confirmations/follows/media re-pointed (dedup-safe) +
  winner counters recounted, ISSUE_MERGED on BOTH timelines, `mergedIntoSlug` in the public
  payload → web `permanentRedirect` (301).
- **mod endpoints** (§6): status transitions (state-machine-validated), timeline authoring
  (OFFICIAL_RESPONSE_LOGGED sets officialResponseAt + notifies followers; MODERATOR_NOTE),
  media review (+3 credibility for approved inside_scope evidence), L2 queue/review
  (approve ⇒ tier L2), poll void (mandatory reason → timeline note; voters −30).
- **velocity heuristics** (§7.4): `integrity.scan` job (15 min), tighter national
  thresholds — vote velocity, shared-ipHash concentration (>30% national / >50% local),
  single-region domination of national polls, burst signups; alerts deduped 24h into
  analytics_events (5.19, 90-day TTL) → `GET /mod/alerts`. Aggregates only cross module
  boundaries (shares/counts, never vote rows).
- **admin** (§6): user search (handle only — §8.2 asserted in tests), role grant/revoke,
  suspend (revokes all refresh tokens), analytics overview (DAU/WAU/MAU, retention
  APPROXIMATION from lastActiveAt — true cohorts need event history, documented), issues
  by scope/status, signups per state, poll participation + national breadth distribution,
  category upsert, **runtime settings**: quorum defaults per scope family + scope-creation
  rules + confirmation thresholds + mandate floors via `lib/settings.ts`
  (platform_settings collection, 30s cache, §3 constants as fallback).
- **credibility engine** (§7.5): users/listeners — +10 author & +2 confirmers at CV; +3
  approved inside_scope media; +1 first time a comment hits net +5 (claim-once via
  `credibilityAwardedAt`); −15 flag upheld; −30 voided-poll participation. Level recomputed
  from CREDIBILITY_BANDS on every adjustment; floor 0.
- **account deletion** (§8.8): `DELETE /users/me {confirm:true}` — soft delete, handle
  masked everywhere (`deleted_user_xxxx`), votes retained as anonymous counts, all refresh
  tokens revoked, phoneHash re-keyed (`deleted:` prefix) so the number can re-register,
  `privacy.purge` daily job clears phoneEncrypted after the retention window (180d,
  settings-tunable).
- **privacy suite** (§12.6, `src/test/privacy.test.ts`): pino redaction paths verified with
  a capture stream (phone/otp/email/tokens/choice/coordinates/auth headers); user payloads
  carry no phone material or raw credibility scores; admin listing has no phone/email; poll
  + timeline payloads never contain voter ids/ipHash/integrity; breadth is a count; public
  issues don't expose createdBy. L2 endpoints (deferred from M1) shipped here.
- **Web**: `/mod` dashboard (§10 queues with count badges: alerts, flags, duplicates,
  media, L2 — all actionable), `/admin` (analytics, user search + role/suspend, quorum
  defaults form), FlagButton on issue pages, merged-issue 301.
- Verified: 100 tests green; live smoke — demo admin (DemoCitizen_1002) logged in, analytics
  aggregates correct, user search leaks nothing, queues reachable, both dashboards render.
  Demo roles: DemoCitizen_1002=admin, DemoCitizen_1003=moderator.

## Not yet built

Nothing — all §14 milestones are complete. See the backlog note at the top of this file
for known deferrals and Phase 2 hooks.

## Notes / gotchas for the next session

- Windows PowerShell 5.1: `pnpm` writes banner noise to stderr (harmless NativeCommandError).
- `pnpm-workspace.yaml` has `allowBuilds` for esbuild/sharp/msgpackr-extract/mongodb-memory-server.
- Shared package is consumed as TS source (`main: src/index.ts`); web uses
  `transpilePackages`; API runs via tsx. No build step for shared.
- Type augmentation for `req.user` is `declare global namespace Express` (auth middleware) —
  the `express-serve-static-core` module form doesn't resolve under pnpm.
- Mock OTP prints via `console.log` on purpose (pino would redact it per §8.7).
- Zone mapping for the 5 seeded wards is hardcoded in `seed-geo.ts` (`WARD_ZONE`).
- The `country` geo unit (India, code `IN`) is the resolution target for national issues (M2).

# Fifth Pillar of Democracy — Phase 1 (Consensus Layer)

> New to the codebase? **`ARCHITECTURE.md`** is the self-contained explainer — HLD/LLD
> diagrams, data flows, ER model, and the security design (Mermaid; renders on GitHub
> and in the VS Code Markdown preview).

**Read `fifth-pillar-phase1-instructions.md` before any task.** In particular:

- **§3 Locked Product Decisions** — verification tiers, scope-aware quorum, pseudonymity,
  hidden distribution until close, national-by-default voting scope, scope-creation gates.
  Do not revisit without explicit instruction.
- **§8 Anonymity & Privacy** — hard rules. No real names, no phone/email in any response,
  no userId↔choice pairing anywhere.
- **§15 Non-Goals** — no payments, no legal features, no Aadhaar, no microservices/GraphQL,
  no LLM features, and location is NEVER mandatory (national participation must always work at L1).
- If a task appears to require violating §3 or §8, stop and ask the maintainer.

## Core model (the spine)

National is the base case; location is an optional restriction layered on top. An issue with
no tagged location is `national` and open to all L1+ (in-country) users. A tagged location
narrows scope and electorate. Location-scoped polls use area-share quorum; national polls use
geographic-breadth quorum. See §3 Decision 2 and §7.3.

## Stack

- **Web:** Next.js (App Router, TS), Tailwind 4, TanStack Query (M4+), MapLibre GL (M4+). Port 3000.
- **API:** Express 5 + TS, modular monolith, stateless (JWT, no sessions). Port 4000, prefix `/api/v1`.
- **Data:** MongoDB via Mongoose (replica set `rs0` — transactions required), Redis (cache + BullMQ).
- **Storage/Email (local):** MinIO (S3-compatible), Mailhog.
- **Shared:** `packages/shared` — single source of truth for enums, constants (quorum defaults,
  cooldowns, scope gates), and zod schemas. Both apps import from it; never redefine these locally.

## Commands

```bash
docker compose -f infra/docker-compose.yml up -d   # mongo(rs0) + redis + minio + mailhog
pnpm install
pnpm dev          # web :3000 + api :4000
pnpm seed         # geo hierarchy + demo data (grows per milestone)
pnpm typecheck && pnpm lint && pnpm test           # must be green at every milestone end
```

## Module map (`apps/api/src/modules/`)

`auth`, `users`, `geo`, `issues`, `timeline`, `polls`, `comments`, `follows`, `media`,
`notifications`, `moderation`, `search`, `analytics`, `admin`. Each module:
`routes.ts / controller.ts / service.ts / model.ts / validation.ts / events.ts`.
Cross-module communication only via the typed event bus + BullMQ — never direct model
imports across modules. Only the `timeline` module writes `timeline_events` (append-only).

## Build state

Milestones (§14) are built strictly in order. **See `PROGRESS.md` for the authoritative
done/remaining list — keep it updated at every milestone end.** Current status:
**PHASE 1 COMPLETE — all milestones M0–M6 shipped.** 100 tests green. Full stack: identity
+ geo, issues + append-only timelines + media pipeline, transactional polls with scope-aware
quorum and hidden-until-close distributions, public web with map explorer + OG cards +
report/onboarding wizards, engagement (comments/stances, follows, notifications, reminders,
digests, trending), and governance (moderation queues, audit trail, velocity flags, admin
analytics + runtime settings, credibility engine, account deletion, privacy test suite).
See `PROGRESS.md` for the full record, deferrals backlog, and Phase 2 hooks.

import { Router } from 'express';
import { z } from 'zod';
import { ISSUE_STATUSES, objectIdSchema, FLAG_TARGET_TYPES } from '@fifth-pillar/shared';
import { requireAuth, requireRole, requireTier } from '../../middleware/auth.js';
import { rateLimit } from '../../middleware/rate-limit.js';
import { listL2Queue, publicMiniByIds, reviewL2 } from '../users/service.js';
import { getUnit } from '../geo/service.js';
import { FLAG_REASONS, audit } from './model.js';
import {
  authorTimelineEntry,
  createFlag,
  dismissDuplicate,
  listDuplicates,
  listFlags,
  listMediaQueue,
  mergeDuplicate,
  moderatorReviewMedia,
  moderatorTransition,
  moderatorVoidPoll,
  resolveFlag,
} from './service.js';
import { listAlerts } from './velocity.js';

export const moderationRoutes: Router = Router();
const mod = requireRole('moderator');

// ── Citizen-facing: report content (§5.15) ───────────────────────────────────
const createFlagSchema = z.object({
  targetType: z.enum(FLAG_TARGET_TYPES),
  targetId: objectIdSchema,
  reason: z.enum(FLAG_REASONS),
  note: z.string().max(500).optional(),
});

moderationRoutes.post(
  '/flags',
  requireAuth,
  requireTier('L1'),
  rateLimit({ name: 'flag_create', limit: 20, windowSec: 3600, keyFn: (req) => req.user?.id ?? 'anon' }),
  async (req, res) => {
    const input = createFlagSchema.parse(req.body);
    await createFlag(req.user!.id, input);
    res.status(201).json({ ok: true, message: 'Thanks — a moderator will review this' });
  },
);

// ── Flag queue ───────────────────────────────────────────────────────────────
moderationRoutes.get('/mod/flags', requireAuth, mod, async (req, res) => {
  const status = z.enum(['open', 'upheld', 'dismissed']).default('open').parse(req.query.status ?? 'open');
  res.json({ flags: await listFlags(status, 100) });
});

moderationRoutes.post('/mod/flags/:id/resolve', requireAuth, mod, async (req, res) => {
  const { outcome, note } = z
    .object({ outcome: z.enum(['upheld', 'dismissed']), note: z.string().max(500).optional() })
    .parse(req.body);
  await resolveFlag(req.params.id as string, req.user!.id, outcome, note ?? null);
  res.json({ ok: true });
});

// ── Duplicates (§7.2) ────────────────────────────────────────────────────────
moderationRoutes.get('/mod/duplicates', requireAuth, mod, async (_req, res) => {
  res.json({ duplicates: await listDuplicates(50) });
});
moderationRoutes.post('/mod/duplicates/:id/merge', requireAuth, mod, async (req, res) => {
  await mergeDuplicate(req.params.id as string, req.user!.id);
  res.json({ ok: true });
});
moderationRoutes.post('/mod/duplicates/:id/dismiss', requireAuth, mod, async (req, res) => {
  await dismissDuplicate(req.params.id as string, req.user!.id);
  res.json({ ok: true });
});

// ── Issue lifecycle + timeline authoring (§6) ───────────────────────────────
moderationRoutes.post('/mod/issues/:id/status', requireAuth, mod, async (req, res) => {
  const { to, reason } = z
    .object({ to: z.enum(ISSUE_STATUSES), reason: z.string().max(500).optional() })
    .parse(req.body);
  await moderatorTransition(objectIdSchema.parse(req.params.id), req.user!.id, to, reason ?? null);
  res.json({ ok: true });
});

const timelineEntrySchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('OFFICIAL_RESPONSE_LOGGED'),
    summary: z.string().min(5).max(2000),
    authority: z.string().max(200).optional(),
    sourceUrl: z.string().url().max(500).optional(),
  }),
  z.object({ type: z.literal('MODERATOR_NOTE'), note: z.string().min(2).max(2000) }),
]);

moderationRoutes.post('/mod/issues/:id/timeline', requireAuth, mod, async (req, res) => {
  const input = timelineEntrySchema.parse(req.body);
  await authorTimelineEntry(objectIdSchema.parse(req.params.id), req.user!.id, input);
  res.status(201).json({ ok: true });
});

// ── Media review (§6) ────────────────────────────────────────────────────────
moderationRoutes.get('/mod/media', requireAuth, mod, async (_req, res) => {
  res.json({ media: await listMediaQueue(100) });
});
moderationRoutes.post('/mod/media/:id/review', requireAuth, mod, async (req, res) => {
  const { approve, rejectionReason } = z
    .object({ approve: z.boolean(), rejectionReason: z.string().max(300).optional() })
    .parse(req.body);
  await moderatorReviewMedia(objectIdSchema.parse(req.params.id), req.user!.id, approve, rejectionReason ?? null);
  res.json({ ok: true });
});

// ── L2 review (§6) ───────────────────────────────────────────────────────────
moderationRoutes.get('/mod/l2-queue', requireAuth, mod, async (_req, res) => {
  const users = await listL2Queue();
  const minis = await publicMiniByIds(users.map((u) => u.id as string));
  const queue = [];
  for (const user of users) {
    const l2 = user.l2Verification!;
    const unit = await getUnit(l2.geoUnitId.toString()).catch(() => null);
    queue.push({
      userId: user.id as string,
      user: minis.get(user.id as string) ?? null,
      method: l2.method,
      geoUnit: unit ? { name: unit.name, level: unit.level } : null,
      evidenceMediaIds: l2.evidenceMediaIds.map((id) => id.toString()),
      submittedAt: user.updatedAt,
    });
  }
  res.json({ queue });
});

moderationRoutes.post('/mod/l2/:userId/review', requireAuth, mod, async (req, res) => {
  const { approve } = z.object({ approve: z.boolean() }).parse(req.body);
  await reviewL2(objectIdSchema.parse(req.params.userId), req.user!.id, approve);
  await audit({
    actorId: req.user!.id,
    action: approve ? 'l2_approved' : 'l2_rejected',
    targetType: 'user',
    targetId: req.params.userId as string,
  });
  res.json({ ok: true });
});

// ── Poll voiding + integrity alerts (§7.4) ───────────────────────────────────
moderationRoutes.post('/mod/polls/:id/void', requireAuth, mod, async (req, res) => {
  const { reason } = z.object({ reason: z.string().min(10).max(500) }).parse(req.body); // mandatory
  await moderatorVoidPoll(objectIdSchema.parse(req.params.id), req.user!.id, reason);
  res.json({ ok: true });
});

moderationRoutes.get('/mod/alerts', requireAuth, mod, async (_req, res) => {
  res.json({ alerts: await listAlerts(100) });
});

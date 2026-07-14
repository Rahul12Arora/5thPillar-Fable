import { Router } from 'express';
import { z } from 'zod';
import {
  DEFAULT_LOCATION_QUORUM,
  DEFAULT_NATIONAL_QUORUM,
  DEFAULT_SCOPE_CREATION_RULES,
  CREDIBILITY_LEVELS,
  objectIdSchema,
} from '@fifth-pillar/shared';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { getSetting, setSetting, SETTING_KEYS } from '../../lib/settings.js';
import { adminSearchUsers, findById as findUserById } from '../users/service.js';
import { revokeAllRefreshTokensForUser } from '../auth/service.js';
import { Category } from '../issues/model.js';
import { audit } from '../moderation/model.js';
import { analyticsOverview } from './analytics.js';

export const adminRoutes: Router = Router();
const admin = requireRole('admin');

// ── Users (§6: search by handle — NO phone/email exposure, §8.2) ────────────
adminRoutes.get('/admin/users', requireAuth, admin, async (req, res) => {
  const q = z.string().max(50).optional().parse(req.query.q);
  res.json({ users: await adminSearchUsers(q, 50) });
});

adminRoutes.post('/admin/users/:id/role', requireAuth, admin, async (req, res) => {
  const { role, grant } = z
    .object({ role: z.enum(['moderator', 'admin']), grant: z.boolean() })
    .parse(req.body);
  const user = await findUserById(objectIdSchema.parse(req.params.id));
  const roles = new Set(user.roles);
  if (grant) roles.add(role);
  else roles.delete(role);
  roles.add('citizen');
  user.roles = [...roles] as typeof user.roles;
  await user.save();
  await audit({
    actorId: req.user!.id,
    action: grant ? 'role_granted' : 'role_revoked',
    targetType: 'user',
    targetId: user.id as string,
    metadata: { role },
  });
  res.json({ ok: true, roles: user.roles });
});

adminRoutes.post('/admin/users/:id/suspend', requireAuth, admin, async (req, res) => {
  const { suspend, reason } = z
    .object({ suspend: z.boolean(), reason: z.string().max(500).optional() })
    .parse(req.body);
  const user = await findUserById(objectIdSchema.parse(req.params.id));
  user.status = suspend ? 'suspended' : 'active';
  await user.save();
  if (suspend) await revokeAllRefreshTokensForUser(user.id as string);
  await audit({
    actorId: req.user!.id,
    action: suspend ? 'user_suspended' : 'user_reinstated',
    targetType: 'user',
    targetId: user.id as string,
    reason: reason ?? null,
  });
  res.json({ ok: true, status: user.status });
});

// ── Analytics (§6/§10) ───────────────────────────────────────────────────────
adminRoutes.get('/admin/analytics/overview', requireAuth, admin, async (_req, res) => {
  res.json(await analyticsOverview());
});

// ── Categories (§5.17) ───────────────────────────────────────────────────────
adminRoutes.post('/admin/categories', requireAuth, admin, async (req, res) => {
  const input = z
    .object({
      key: z.string().regex(/^[a-z0-9_]{2,40}$/),
      label: z.string().min(2).max(60),
      icon: z.string().max(40).default('circle-dot'),
      active: z.boolean().default(true),
    })
    .parse(req.body);
  const category = await Category.findOneAndUpdate({ key: input.key }, { $set: input }, { upsert: true, new: true });
  await audit({ actorId: req.user!.id, action: 'category_upserted', targetType: 'category', targetId: input.key });
  res.status(201).json({ category: { id: category.id, key: category.key, label: category.label, active: category.active } });
});

// ── Quorum defaults + scope-creation rules (§3 D2/D10, runtime-tunable) ─────
const quorumPatchSchema = z.object({
  location: z
    .object({
      minTotalVotes: z.number().int().min(1),
      minVerifiedVotes: z.number().int().min(0),
      minActiveAreaShare: z.number().min(0).max(1),
    })
    .optional(),
  national: z
    .object({
      minTotalVotes: z.number().int().min(1),
      minVerifiedVotes: z.number().int().min(0),
      minDistinctRegions: z.number().int().min(1),
      breadthLevel: z.enum(['state']).default('state'),
    })
    .optional(),
});

adminRoutes.patch('/admin/quorum-defaults', requireAuth, admin, async (req, res) => {
  const patch = quorumPatchSchema.parse(req.body);
  if (patch.location) await setSetting(SETTING_KEYS.quorumLocation, patch.location);
  if (patch.national) await setSetting(SETTING_KEYS.quorumNational, patch.national);
  await audit({ actorId: req.user!.id, action: 'quorum_defaults_updated', targetType: 'settings', targetId: 'quorum', metadata: patch });
  res.json({
    location: await getSetting(SETTING_KEYS.quorumLocation, DEFAULT_LOCATION_QUORUM),
    national: await getSetting(SETTING_KEYS.quorumNational, DEFAULT_NATIONAL_QUORUM),
  });
});

const scopeRulesSchema = z.object({
  ward: z.enum(CREDIBILITY_LEVELS).optional(),
  zone: z.enum(CREDIBILITY_LEVELS).optional(),
  city: z.enum(CREDIBILITY_LEVELS).optional(),
  state: z.enum(CREDIBILITY_LEVELS).optional(),
  national: z.enum(CREDIBILITY_LEVELS).optional(),
});

adminRoutes.patch('/admin/scope-creation-rules', requireAuth, admin, async (req, res) => {
  const rules = scopeRulesSchema.parse(req.body);
  const merged = { ...(await getSetting(SETTING_KEYS.scopeCreationRules, DEFAULT_SCOPE_CREATION_RULES)), ...rules };
  await setSetting(SETTING_KEYS.scopeCreationRules, merged);
  await audit({ actorId: req.user!.id, action: 'scope_rules_updated', targetType: 'settings', targetId: 'scope-rules', metadata: merged });
  res.json({ rules: merged });
});

import { Router } from 'express';
import { z } from 'zod';
import { L2_METHODS, objectIdSchema } from '@fifth-pillar/shared';
import { requireAuth, requireTier } from '../../middleware/auth.js';
import { revokeAllRefreshTokensForUser } from '../auth/service.js';
import {
  getMeHandler,
  getPublicProfileHandler,
  patchMeHandler,
  setLocationHandler,
  unsetLocationHandler,
} from './controller.js';
import { deleteAccount, findById, submitL2 } from './service.js';

export const usersRoutes: Router = Router();

usersRoutes.get('/users/me', requireAuth, getMeHandler);
usersRoutes.patch('/users/me', requireAuth, patchMeHandler);
usersRoutes.post('/users/me/location', requireAuth, setLocationHandler);
usersRoutes.delete('/users/me/location', requireAuth, unsetLocationHandler);

// ── L2 residency verification (§6) ───────────────────────────────────────────
const l2Schema = z.object({
  method: z.enum(L2_METHODS),
  geoUnitId: objectIdSchema,
  evidenceMediaIds: z.array(objectIdSchema).min(1).max(5),
});

usersRoutes.post('/users/me/l2', requireAuth, requireTier('L1'), async (req, res) => {
  const input = l2Schema.parse(req.body);
  const user = await submitL2(req.user!.id, input);
  res.status(201).json({ status: user.l2Verification!.status });
});

usersRoutes.get('/users/me/l2', requireAuth, async (req, res) => {
  const user = await findById(req.user!.id);
  res.json({
    l2: user.l2Verification
      ? { method: user.l2Verification.method, status: user.l2Verification.status, reviewedAt: user.l2Verification.reviewedAt }
      : null,
    verificationTier: user.verificationTier,
  });
});

// ── Account deletion (§8.8) ──────────────────────────────────────────────────
usersRoutes.delete('/users/me', requireAuth, async (req, res) => {
  const { confirm } = z.object({ confirm: z.literal(true) }).parse(req.body ?? {});
  void confirm;
  await deleteAccount(req.user!.id);
  await revokeAllRefreshTokensForUser(req.user!.id);
  res.json({
    ok: true,
    message:
      'Account deleted. Your votes remain as anonymous counts; your pseudonym is retired; your phone number is released and its encrypted copy will be purged after the retention window.',
  });
});

usersRoutes.get('/users/:handle', getPublicProfileHandler);

import type { Request, Response } from 'express';
import { objectIdSchema } from '@fifth-pillar/shared';
import { sha256 } from '../../lib/crypto.js';
import { castVote, createPoll, getMyVote, getPollById, listPollsForIssue, toPublicPoll } from './service.js';
import { castVoteSchema, createPollSchema } from './validation.js';

export async function createPollHandler(req: Request, res: Response): Promise<void> {
  const issueId = objectIdSchema.parse(req.params.id);
  const input = createPollSchema.parse(req.body);
  const poll = await createPoll(issueId, req.user!.id, input);
  res.status(201).json({ poll: await toPublicPoll(poll) });
}

export async function listIssuePollsHandler(req: Request, res: Response): Promise<void> {
  const issueId = objectIdSchema.parse(req.params.id);
  res.json({ polls: await listPollsForIssue(issueId) });
}

export async function getPollHandler(req: Request, res: Response): Promise<void> {
  const poll = await getPollById(objectIdSchema.parse(req.params.id));
  res.json({ poll: await toPublicPoll(poll) });
}

export async function castVoteHandler(req: Request, res: Response): Promise<void> {
  const pollId = objectIdSchema.parse(req.params.id);
  const { choice } = castVoteSchema.parse(req.body);
  const fingerprint = req.headers['x-device-fingerprint'];
  await castVote(pollId, req.user!.id, choice, {
    ipHash: sha256(req.ip ?? 'unknown'),
    deviceFingerprintHash: typeof fingerprint === 'string' ? sha256(fingerprint) : null,
  });
  // Deliberately echo nothing about the choice (§8.3).
  res.status(201).json({ ok: true });
}

export async function myVoteHandler(req: Request, res: Response): Promise<void> {
  const pollId = objectIdSchema.parse(req.params.id);
  res.json({ vote: await getMyVote(pollId, req.user!.id) });
}

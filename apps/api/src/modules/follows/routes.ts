import { Router } from 'express';
import { objectIdSchema } from '@fifth-pillar/shared';
import { requireAuth } from '../../middleware/auth.js';
import { getIssueById, toPublicIssue } from '../issues/service.js';
import { listRecentForIssues } from '../timeline/service.js';
import { followIssue, followedIssueIds, unfollowIssue } from './service.js';

export const followsRoutes: Router = Router();

followsRoutes.post('/issues/:id/follow', requireAuth, async (req, res) => {
  const issueId = objectIdSchema.parse(req.params.id);
  await getIssueById(issueId); // 404 before creating a dangling follow
  res.status(201).json(await followIssue(req.user!.id, issueId));
});

followsRoutes.delete('/issues/:id/follow', requireAuth, async (req, res) => {
  const issueId = objectIdSchema.parse(req.params.id);
  res.json(await unfollowIssue(req.user!.id, issueId));
});

/** Followed issues (drives /me + client follow-state). */
followsRoutes.get('/users/me/follows', requireAuth, async (req, res) => {
  const ids = await followedIssueIds(req.user!.id);
  const issues = [];
  for (const id of ids.slice(0, 50)) {
    const issue = await getIssueById(id).catch(() => null);
    if (issue) issues.push(await toPublicIssue(issue));
  }
  res.json({ issueIds: ids, issues });
});

/** §9 /me: recent timeline activity across followed issues. */
followsRoutes.get('/users/me/feed', requireAuth, async (req, res) => {
  const ids = await followedIssueIds(req.user!.id);
  const events = await listRecentForIssues(ids.slice(0, 100), 30);
  const items = [];
  for (const event of events) {
    const issue = await getIssueById(event.issueId.toString()).catch(() => null);
    if (!issue) continue;
    items.push({
      issue: { id: issue.id as string, title: issue.title, slug: issue.slug, scope: issue.scope, status: issue.status },
      event: {
        seq: event.seq,
        eventType: event.eventType,
        actorType: event.actorType,
        payload: event.payload,
        correctsEventSeq: event.correctsEventSeq,
        at: event.at,
      },
    });
  }
  res.json({ items });
});

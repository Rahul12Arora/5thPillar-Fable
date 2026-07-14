import type { Request, Response } from 'express';
import { countCommentsByAuthor } from '../comments/service.js';
import { countConfirmationsByUser, countIssuesByAuthor } from '../issues/service.js';
import { User } from './model.js';
import {
  findById,
  getPublicByHandle,
  locationNameOf,
  setLocation,
  toMe,
  unsetLocation,
  updateMe,
  withContributions,
} from './service.js';
import { handleParamSchema, setLocationSchema, updateMeSchema } from './validation.js';

export async function getMeHandler(req: Request, res: Response): Promise<void> {
  const user = await findById(req.user!.id);
  res.json({ user: toMe(user, await locationNameOf(user)) });
}

export async function patchMeHandler(req: Request, res: Response): Promise<void> {
  const patch = updateMeSchema.parse(req.body);
  const user = await updateMe(req.user!.id, patch);
  res.json({ user: toMe(user, await locationNameOf(user)) });
}

export async function getPublicProfileHandler(req: Request, res: Response): Promise<void> {
  const { handle } = handleParamSchema.parse(req.params);
  const profile = await getPublicByHandle(handle);
  const doc = await User.findOne({ handle, deletedAt: null });
  const userId = doc!.id as string;
  const [issues, confirmations, comments] = await Promise.all([
    countIssuesByAuthor(userId),
    countConfirmationsByUser(userId),
    countCommentsByAuthor(userId),
  ]);
  res.json({ user: withContributions(profile, { issues, confirmations, comments }) });
}

export async function setLocationHandler(req: Request, res: Response): Promise<void> {
  const input = setLocationSchema.parse(req.body);
  const user = await setLocation(req.user!.id, input);
  res.json({ user: toMe(user, await locationNameOf(user)) });
}

export async function unsetLocationHandler(req: Request, res: Response): Promise<void> {
  const user = await unsetLocation(req.user!.id);
  res.json({ user: toMe(user, null) });
}

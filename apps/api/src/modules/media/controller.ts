import type { Request, Response } from 'express';
import { completeUpload, presignUpload, toPublicMedia } from './service.js';
import { completeSchema, presignSchema } from './validation.js';

export async function presignHandler(req: Request, res: Response): Promise<void> {
  const input = presignSchema.parse(req.body);
  res.json(await presignUpload(req.user!.id, input));
}

export async function completeHandler(req: Request, res: Response): Promise<void> {
  const input = completeSchema.parse(req.body);
  const media = await completeUpload(req.user!.id, input);
  res.status(201).json({ media: toPublicMedia(media) });
}

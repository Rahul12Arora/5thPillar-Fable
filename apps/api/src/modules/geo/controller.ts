import type { Request, Response } from 'express';
import { listUnitsQuerySchema, resolveQuerySchema } from './validation.js';
import { getUnit, listUnits, resolvePoint, toPublicUnit } from './service.js';

export async function listUnitsHandler(req: Request, res: Response): Promise<void> {
  const query = listUnitsQuerySchema.parse(req.query);
  res.json({ units: await listUnits(query) });
}

export async function getUnitHandler(req: Request, res: Response): Promise<void> {
  const unit = await getUnit(req.params.id as string);
  res.json({ unit: toPublicUnit(unit) });
}

export async function resolveHandler(req: Request, res: Response): Promise<void> {
  const { lat, lng } = resolveQuerySchema.parse(req.query);
  const chain = await resolvePoint(lat, lng);
  res.json({ ancestry: chain.map(toPublicUnit) });
}

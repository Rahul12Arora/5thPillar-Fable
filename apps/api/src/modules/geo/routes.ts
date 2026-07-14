import { Router } from 'express';
import { getUnit } from './service.js';
import { getUnitHandler, listUnitsHandler, resolveHandler } from './controller.js';

export const geoRoutes: Router = Router();

geoRoutes.get('/geo/units', listUnitsHandler);
geoRoutes.get('/geo/units/:id', getUnitHandler);
geoRoutes.get('/geo/resolve', resolveHandler);

/** Boundary GeoJSON for map overlays (only units that carry geometry). */
geoRoutes.get('/geo/units/:id/boundary', async (req, res) => {
  const unit = await getUnit(req.params.id as string);
  if (!unit.boundary?.coordinates) {
    res.status(404).json({ error: { code: 'NO_BOUNDARY', message: 'This unit has no boundary geometry' } });
    return;
  }
  res.json({
    type: 'Feature',
    geometry: unit.boundary,
    properties: { id: unit.id, name: unit.name, level: unit.level, code: unit.code },
  });
});

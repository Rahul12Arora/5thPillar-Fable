'use client';

import { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { GeoUnitDto, IssueDto } from '../lib/types';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

const OSM_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
};

function severityColor(issue: IssueDto): string {
  if (issue.status === 'MANDATED') return '#047857';
  const s = issue.severityScore;
  if (s === null) return '#0ea5e9';
  if (s >= 80) return '#dc2626';
  if (s >= 60) return '#f59e0b';
  return '#0ea5e9';
}

/** Map view: ward boundaries + located-issue pins colored by severity (§9). */
export function IssueMap() {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const map = new maplibregl.Map({
      container: containerRef.current!,
      style: OSM_STYLE,
      center: [77.5946, 12.9716], // Bengaluru — the seeded ward beachhead
      zoom: 11,
    });
    map.addControl(new maplibregl.NavigationControl(), 'top-right');
    const markers: maplibregl.Marker[] = [];

    async function loadBoundaries() {
      try {
        const res = await fetch(`${API_URL}/geo/units?level=ward`);
        const { units } = (await res.json()) as { units: GeoUnitDto[] };
        const features = await Promise.all(
          units.map(async (u) => {
            const b = await fetch(`${API_URL}/geo/units/${u.id}/boundary`);
            return b.ok ? await b.json() : null;
          }),
        );
        map.addSource('wards', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: features.filter(Boolean) },
        });
        map.addLayer({
          id: 'ward-fill',
          type: 'fill',
          source: 'wards',
          paint: { 'fill-color': '#047857', 'fill-opacity': 0.06 },
        });
        map.addLayer({
          id: 'ward-line',
          type: 'line',
          source: 'wards',
          paint: { 'line-color': '#047857', 'line-width': 1.5, 'line-opacity': 0.5 },
        });
      } catch {
        /* boundaries are decorative — pins still work */
      }
    }

    async function loadPins() {
      markers.forEach((m) => m.remove());
      markers.length = 0;
      const b = map.getBounds();
      const bbox = `${b.getWest()},${b.getSouth()},${b.getEast()},${b.getNorth()}`;
      try {
        const res = await fetch(`${API_URL}/issues?bbox=${bbox}&limit=50`);
        const { issues } = (await res.json()) as { issues: IssueDto[] };
        for (const issue of issues) {
          if (!issue.location?.point) continue;
          const el = document.createElement('div');
          el.style.cssText = `width:14px;height:14px;border-radius:50%;background:${severityColor(issue)};border:2px solid white;box-shadow:0 1px 4px rgba(0,0,0,.4);cursor:pointer`;
          const marker = new maplibregl.Marker({ element: el })
            .setLngLat(issue.location.point)
            .setPopup(
              new maplibregl.Popup({ offset: 12 }).setHTML(
                `<a href="/issues/${issue.slug}" style="font-weight:600;text-decoration:underline">${issue.title}</a><br/><small>${issue.status} · ${issue.counters.confirmations} confirmations</small>`,
              ),
            )
            .addTo(map);
          markers.push(marker);
        }
      } catch {
        /* ignore */
      }
    }

    map.on('load', () => {
      void loadBoundaries();
      void loadPins();
    });
    map.on('moveend', () => void loadPins());
    return () => map.remove();
  }, []);

  return <div ref={containerRef} className="h-[70vh] w-full rounded-lg border border-neutral-200" />;
}

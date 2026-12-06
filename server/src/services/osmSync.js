import { Location } from '../models/index.js';

const OSM_BBOX_URL =
  'https://api.openstreetmap.org/api/0.6/map.json?bbox=77.5300,13.1650,77.5400,13.1750';

/**
 * Controlled external synchronization from OpenStreetMap.
 * Validates incoming records, tracks source & timestamp, and NEVER overwrites
 * verified campus records without administrator review.
 */
export async function syncFromOpenStreetMap() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  let osmData;
  try {
    const response = await fetch(OSM_BBOX_URL, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'PresidencyMapsSync/1.0'
      },
      signal: controller.signal
    });
    if (!response.ok) {
      throw new Error(`OSM API returned status ${response.status}`);
    }
    osmData = await response.json();
  } finally {
    clearTimeout(timer);
  }

  const elements = Array.isArray(osmData?.elements) ? osmData.elements : [];
  const existingLocations = await Location.find({}).lean();

  const discoveredPOIs = [];
  for (const el of elements) {
    if (el.type === 'node' && el.tags && (el.tags.name || el.tags.amenity || el.tags.barrier)) {
      const lat = Number(el.lat);
      const lon = Number(el.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      if (lat < 13.166 || lat > 13.174 || lon < 77.532 || lon > 77.539) continue;

      const label = el.tags.name || el.tags.amenity || el.tags.barrier;
      const alreadyTracked = existingLocations.some((loc) =>
        (loc.provenance?.source || '').includes(String(el.id))
      );

      discoveredPOIs.push({
        osmType: 'node',
        osmId: el.id,
        label,
        latitude: Number(lat.toFixed(6)),
        longitude: Number(lon.toFixed(6)),
        tags: el.tags,
        alreadyTracked,
        action: alreadyTracked ? 'PROTECTED_VERIFIED_RECORD' : 'STAGE_FOR_ADMIN_APPROVAL'
      });
    }
  }

  return {
    source: 'OpenStreetMap API v0.6 (Static Volunteered Geographic Snapshot)',
    syncedAt: new Date().toISOString(),
    totalOsmElements: elements.length,
    protectedVerifiedCount: existingLocations.filter(
      (l) => l.provenance?.verificationStatus === 'Verified'
    ).length,
    stagedSuggestions: discoveredPOIs.filter((p) => p.action === 'STAGE_FOR_ADMIN_APPROVAL'),
    matchedExistingCount: discoveredPOIs.filter((p) => p.alreadyTracked).length
  };
}

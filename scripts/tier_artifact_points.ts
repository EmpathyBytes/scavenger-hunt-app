import fs from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

/**
 * Assigns each artifact in scripts/artifacts.json a base `points` value by
 * how far it is from the center of Georgia Tech's campus: the farther out,
 * the more points (more walking to reach it).
 *
 * Running this file:
 *    npx tsx scripts/tier_artifact_points.ts            (updates the JSON)
 *    npx tsx scripts/tier_artifact_points.ts --dry-run  (only prints the tiers)
 *
 * Only changes the local JSON. Upload the catalog afterwards
 * (scripts/upload_artifact_catalog.ts) for new games to use the values.
 * Safe to re-run: existing `points` values are recalculated.
 */

// __dirname workaround for ESM
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const ARTIFACTS_PATH = join(__dirname, 'artifacts.json');

// Center of Georgia Tech's campus (its commonly listed coordinates,
// 33°46′32″N 84°23′46″W).
const CAMPUS_CENTER = { latitude: 33.7756, longitude: -84.3963 };

// Checked in order: an artifact gets the first tier whose maxMeters it is
// within. The boundaries sit in the biggest gaps between the current
// artifacts' distances, so nearby artifacts land in the same tier.
const TIERS = [
  { name: 'Central', maxMeters: 250, points: 10 },
  { name: 'Mid', maxMeters: 600, points: 20 },
  { name: 'Outer', maxMeters: Infinity, points: 30 },
];

/** Distance in meters between two coordinates (haversine formula). */
function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371e3; // earth radius in meters
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function main() {
  const dryRun = process.argv.includes('--dry-run');
  const original = fs.readFileSync(ARTIFACTS_PATH, 'utf8');
  const artifacts = JSON.parse(original);

  const rows: { id: string; name: string; meters: number; tier: string; points: number }[] = [];
  for (const [id, artifact] of Object.entries<any>(artifacts)) {
    const { latitude, longitude } = artifact;
    if (typeof latitude !== 'number' || typeof longitude !== 'number') {
      console.warn(`Skipping ${id}: missing coordinates`);
      continue;
    }
    const meters = distanceMeters(
      CAMPUS_CENTER.latitude,
      CAMPUS_CENTER.longitude,
      latitude,
      longitude
    );
    const tier = TIERS.find((t) => meters <= t.maxMeters)!;
    artifact.points = tier.points;
    rows.push({ id, name: artifact.name ?? id, meters, tier: tier.name, points: tier.points });
  }

  rows.sort((a, b) => a.meters - b.meters);
  console.table(
    rows.map((r) => ({
      id: r.id,
      name: r.name,
      'distance (m)': Math.round(r.meters),
      tier: r.tier,
      points: r.points,
    }))
  );

  if (dryRun) {
    console.log('Dry run: artifacts.json not changed.');
    return;
  }

  // Keep the file's existing formatting (4-space indent, line endings,
  // trailing newline or not) so the diff only shows the points.
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  let output = JSON.stringify(artifacts, null, 4).replace(/\n/g, eol);
  if (/\r?\n$/.test(original)) output += eol;
  fs.writeFileSync(ARTIFACTS_PATH, output);
  console.log(`Updated ${rows.length} artifacts in ${ARTIFACTS_PATH}`);
}

main();

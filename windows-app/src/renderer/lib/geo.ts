/**
 * Offline geography for Places: a world map and a list of towns, both shipped
 * with the app. Nothing is fetched from a map service, so where you've written
 * never leaves the PC to draw a map or name a place.
 *
 *   world-*.json — land and country borders from Natural Earth (public domain,
 *                  via the world-atlas package), delta-encoded at 0.01°.
 *   cities.json  — ~34,000 towns of 15,000+ people from GeoNames (CC BY 4.0),
 *                  largest first.
 *
 * Both are loaded on first use (they're separate chunks), then kept.
 */

// ─── Web Mercator ─────────────────────────────────────────────
// World coordinates run 0…1 on both axes; x grows east, y grows south.

const MAX_LAT = 85.05112878;

export function project(lon: number, lat: number): { x: number; y: number } {
  const clamped = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
  const s = Math.sin((clamped * Math.PI) / 180);
  return {
    x: (lon + 180) / 360,
    y: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI),
  };
}

export function unproject(x: number, y: number): { lon: number; lat: number } {
  const lon = x * 360 - 180;
  const n = Math.PI - 2 * Math.PI * y;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lon, lat };
}

// ─── World outlines ───────────────────────────────────────────

export interface Shape {
  /** Projected points, x0 y0 x1 y1 … in world units. */
  pts: Float64Array;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface World {
  land: Shape[];
  borders: Shape[];
}

interface RawWorld {
  scale: number;
  land: number[][];
  borders: number[][];
}

function decodeShapes(lists: number[][], scale: number): Shape[] {
  return lists.map((enc) => {
    const coords: number[] = [];
    let x = 0;
    let y = 0;
    // A few outlines cross the 180° line (Fiji, Chukotka, Wrangel Island) and
    // jump from one edge of the world to the other. Unwrapping keeps each one
    // in a single piece, running past the edge into the next copy of the world
    // — which is drawn alongside anyway — instead of a line across the map.
    let shift = 0;
    let prevX: number | null = null;
    for (let i = 0; i < enc.length; i += 2) {
      x += enc[i];
      y += enc[i + 1];
      const p = project(x / scale, y / scale);
      if (prevX !== null) {
        const d = p.x + shift - prevX;
        if (d > 0.5) shift -= 1;
        else if (d < -0.5) shift += 1;
      }
      prevX = p.x + shift;
      coords.push(prevX, p.y);
    }
    // Antarctica goes all the way round, so it ends a world away from where it
    // began: close it along the bottom of the map rather than straight back.
    if (shift !== 0 && coords.length >= 4) {
      const firstX = coords[0];
      const lastX = coords[coords.length - 2];
      coords.push(lastX, 1, firstX, 1);
    }
    // Unwrapping follows wherever the outline happens to start, which can push
    // a whole continent into the next world over; bring it back.
    let sumMin = Infinity;
    let sumMax = -Infinity;
    for (let i = 0; i < coords.length; i += 2) {
      if (coords[i] < sumMin) sumMin = coords[i];
      if (coords[i] > sumMax) sumMax = coords[i];
    }
    const recentre = -Math.floor((sumMin + sumMax) / 2);
    if (recentre !== 0) for (let i = 0; i < coords.length; i += 2) coords[i] += recentre;
    const pts = Float64Array.from(coords);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < pts.length; i += 2) {
      if (pts[i] < minX) minX = pts[i];
      if (pts[i] > maxX) maxX = pts[i];
      if (pts[i + 1] < minY) minY = pts[i + 1];
      if (pts[i + 1] > maxY) maxY = pts[i + 1];
    }
    return { pts, minX, minY, maxX, maxY };
  });
}

const worlds = new Map<string, Promise<World>>();

export function loadWorld(detail: 'low' | 'high'): Promise<World> {
  let p = worlds.get(detail);
  if (!p) {
    const load = detail === 'high' ? import('../assets/geo/world-50m.json') : import('../assets/geo/world-110m.json');
    p = load.then((mod) => {
      const raw = (mod as unknown as { default: RawWorld }).default;
      return { land: decodeShapes(raw.land, raw.scale), borders: decodeShapes(raw.borders, raw.scale) };
    });
    worlds.set(detail, p);
  }
  return p;
}

// ─── Towns ────────────────────────────────────────────────────

export interface Place {
  name: string;
  region: string;
  country: string;
  lat: number;
  lon: number;
  population: number;
}

export interface Gazetteer {
  places: Place[];
  /** Folded names, for search, parallel to `places`. */
  folded: string[];
}

interface RawCities {
  countries: string[];
  /** [name, region, countryIndex, lat×1e4, lon×1e4, population], largest first. */
  cities: [string, string, number, number, number, number][];
}

let gazetteer: Promise<Gazetteer> | null = null;

export function loadGazetteer(): Promise<Gazetteer> {
  if (!gazetteer) {
    gazetteer = import('../assets/geo/cities.json').then((mod) => {
      const raw = (mod as unknown as { default: RawCities }).default;
      const places = raw.cities.map(([name, region, ci, lat, lon, population]) => ({
        name,
        region,
        country: raw.countries[ci] ?? '',
        lat: lat / 1e4,
        lon: lon / 1e4,
        population,
      }));
      return { places, folded: places.map((p) => fold(p.name)) };
    });
  }
  return gazetteer;
}

/** Lower case, accents stripped: "São Paulo" finds "sao paulo". */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

/** "Region, Country" — what a place shows under its name. */
export function placeDetail(p: Pick<Place, 'region' | 'country'>): string {
  return [p.region, p.country].filter(Boolean).join(', ');
}

/**
 * Towns matching what's typed. "paris" ranks Paris, France first because the
 * list is ordered by population; "paris, texas" narrows by region or country.
 */
export function searchPlaces(g: Gazetteer, query: string, limit = 8): Place[] {
  const [head, ...rest] = query.split(',');
  const q = fold(head);
  const qualifier = fold(rest.join(','));
  if (!q) return [];
  const exact: Place[] = [];
  const prefix: Place[] = [];
  const inside: Place[] = [];
  for (let i = 0; i < g.places.length; i++) {
    const name = g.folded[i];
    let bucket: Place[] | null = null;
    if (name === q) bucket = exact;
    else if (name.startsWith(q)) bucket = prefix;
    else if (q.length >= 3 && (name.includes(` ${q}`) || name.includes(`-${q}`))) bucket = inside;
    if (!bucket) continue;
    const place = g.places[i];
    if (qualifier) {
      const where = fold(`${place.region} ${place.country}`);
      if (!where.includes(qualifier)) continue;
    }
    bucket.push(place);
    if (exact.length >= limit) break;
  }
  return [...exact, ...prefix, ...inside].slice(0, limit);
}

/** Great-circle distance in km. */
export function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const r = Math.PI / 180;
  const dLat = (bLat - aLat) * r;
  const dLon = (bLon - aLon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The town a point is in or nearest to — names a photo's GPS position. */
export function nearestPlace(g: Gazetteer, lat: number, lon: number): Place | null {
  let best: Place | null = null;
  let bestD = Infinity;
  for (const p of g.places) {
    // Cheap reject before the trigonometry.
    if (Math.abs(p.lat - lat) > 3) continue;
    const d = distanceKm(lat, lon, p.lat, p.lon);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  if (!best) {
    for (const p of g.places) {
      const d = distanceKm(lat, lon, p.lat, p.lon);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
  }
  return best;
}

/** What to store for an entry placed at a GPS position. */
export async function locationFromPoint(lat: number, lon: number): Promise<{ name: string; detail: string; lat: number; lon: number }> {
  const g = await loadGazetteer();
  const near = nearestPlace(g, lat, lon);
  if (!near) return { name: 'Pinned Location', detail: '', lat, lon };
  // Far from any town (at sea, in a national park): say so rather than
  // claiming a town 80 km away.
  const far = distanceKm(lat, lon, near.lat, near.lon) > 40;
  return {
    name: far ? `Near ${near.name}` : near.name,
    detail: placeDetail(near),
    lat,
    lon,
  };
}

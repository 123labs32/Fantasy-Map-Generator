const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
export const EARTH_RADIUS_KM = 6371;
export const DEFAULT_AXIAL_TILT_DEG = 23.44;
export const YEAR_DAYS_PLANET = 365;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface LatLon {
  lat: number; // -90..90 degrees
  lon: number; // -180..180 degrees
}

/** Convert geographic lat/lon (degrees) to right-handed unit sphere coordinates matching Three.js SphereGeometry UV */
export function latLonToCartesian(latDeg: number, lonDeg: number, radius = 1): Vec3 {
  const phi = (90 - latDeg) * DEG2RAD;
  const theta = (lonDeg + 180) * DEG2RAD;
  const sinPhi = Math.sin(phi);
  return {
    x: -radius * sinPhi * Math.cos(theta),
    y: radius * Math.cos(phi),
    z: radius * sinPhi * Math.sin(theta)
  };
}

/** Inverse of latLonToCartesian */
export function cartesianToLatLon(v: Vec3): LatLon {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  const ny = Math.max(-1, Math.min(1, v.y / len));
  const lat = 90 - Math.acos(ny) * RAD2DEG;
  const theta = Math.atan2(v.z, -v.x);
  let lon = theta * RAD2DEG - 180;
  if (lon < -180) lon += 360;
  if (lon > 180) lon -= 360;
  return { lat, lon };
}

/** Map pixel (x, y) to equirectangular lat/lon */
export function mapXYToLatLon(x: number, y: number, width: number, height: number): LatLon {
  const lon = (x / Math.max(1, width)) * 360 - 180;
  const lat = 90 - (y / Math.max(1, height)) * 180;
  return { lat, lon };
}

/** Great-circle Haversine distance in km */
export function greatCircleDistanceKm(a: LatLon, b: LatLon, radiusKm = EARTH_RADIUS_KM): number {
  const dLat = (b.lat - a.lat) * DEG2RAD;
  const dLon = (b.lon - a.lon) * DEG2RAD;
  const lat1 = a.lat * DEG2RAD;
  const lat2 = b.lat * DEG2RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * radiusKm * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Solar declination in degrees for a given day of year (0 = Jan 1, ~172 = June solstice) */
export function solarDeclinationDeg(dayOfYear: number, axialTiltDeg = DEFAULT_AXIAL_TILT_DEG): number {
  const phase = (2 * Math.PI * (dayOfYear - 80)) / YEAR_DAYS_PLANET;
  return axialTiltDeg * Math.sin(phase);
}

/** Normalized unit direction vector toward the sun for realistic terminator and seasons */
export function sunDirectionVector(dayOfYear: number, hourOfDay: number, axialTiltDeg = DEFAULT_AXIAL_TILT_DEG): Vec3 {
  const dec = solarDeclinationDeg(dayOfYear, axialTiltDeg);
  const subSolarLon = 180 - (hourOfDay % 24) * 15;
  return latLonToCartesian(dec, subSolarLon, 1);
}

/** Relative daily mean insolation (0..1) accounting for axial tilt and polar night */
export function solarIrradiance(latDeg: number, dayOfYear: number, axialTiltDeg = DEFAULT_AXIAL_TILT_DEG): number {
  const lat = latDeg * DEG2RAD;
  const dec = solarDeclinationDeg(dayOfYear, axialTiltDeg) * DEG2RAD;
  const cosH = -Math.tan(lat) * Math.tan(dec);
  if (cosH >= 1) return 0; // polar night
  if (cosH <= -1) return Math.max(0, Math.sin(lat) * Math.sin(dec)); // midnight sun
  const h0 = Math.acos(cosH);
  const raw = (h0 * Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.sin(h0)) / Math.PI;
  return Math.max(0, Math.min(1, raw * 1.15));
}

/** Dimensionless Coriolis factor (-1..1, proportional to sin(lat)) */
export function coriolisFactor(latDeg: number): number {
  return Math.sin(latDeg * DEG2RAD);
}

/** Human-readable astronomical season for the northern hemisphere */
export function seasonName(dayOfYear: number): "Winter" | "Spring" | "Summer" | "Autumn" {
  const d = ((dayOfYear % YEAR_DAYS_PLANET) + YEAR_DAYS_PLANET) % YEAR_DAYS_PLANET;
  if (d >= 79 && d < 171) return "Spring";
  if (d >= 171 && d < 265) return "Summer";
  if (d >= 265 && d < 355) return "Autumn";
  return "Winter";
}

/** Bake an equirectangular RGBA height/climate data texture directly from pack cells (no DOM) */
export function bakeGlobeDataTexture(
  width: number,
  height: number,
  mapWidth: number,
  mapHeight: number,
  heights: ArrayLike<number>,
  points: readonly [number, number][],
  temps: ArrayLike<number>,
  precs: ArrayLike<number>
): Uint8Array {
  const out = new Uint8Array(width * height * 4);
  if (points.length === 0) return out;

  // Coarse grid acceleration structure so baking 512x256 takes a few milliseconds
  const gxCount = 64;
  const gyCount = 32;
  const buckets: number[][] = Array.from({ length: gxCount * gyCount }, () => []);
  for (let i = 0; i < points.length; i++) {
    const gx = Math.max(0, Math.min(gxCount - 1, Math.floor((points[i][0] / Math.max(1, mapWidth)) * gxCount)));
    const gy = Math.max(0, Math.min(gyCount - 1, Math.floor((points[i][1] / Math.max(1, mapHeight)) * gyCount)));
    buckets[gy * gxCount + gx].push(i);
  }

  const findNearest = (mx: number, my: number): number => {
    const gx0 = Math.max(0, Math.min(gxCount - 1, Math.floor((mx / Math.max(1, mapWidth)) * gxCount)));
    const gy0 = Math.max(0, Math.min(gyCount - 1, Math.floor((my / Math.max(1, mapHeight)) * gyCount)));
    let bestId = 0;
    let bestD2 = Infinity;
    for (let radius = 0; radius <= 3; radius++) {
      for (let dy = -radius; dy <= radius; dy++) {
        const gy = gy0 + dy;
        if (gy < 0 || gy >= gyCount) continue;
        for (let dx = -radius; dx <= radius; dx++) {
          const gx = (gx0 + dx + gxCount) % gxCount; // wrap longitude cleanly
          const list = buckets[gy * gxCount + gx];
          for (let k = 0; k < list.length; k++) {
            const id = list[k];
            const ddx = points[id][0] - mx;
            const ddy = points[id][1] - my;
            const d2 = ddx * ddx + ddy * ddy;
            if (d2 < bestD2) {
              bestD2 = d2;
              bestId = id;
            }
          }
        }
      }
      if (bestD2 < Infinity && radius >= 1) break;
    }
    return bestId;
  };

  for (let y = 0; y < height; y++) {
    const my = ((y + 0.5) / height) * mapHeight;
    for (let x = 0; x < width; x++) {
      const mx = ((x + 0.5) / width) * mapWidth;
      const cell = findNearest(mx, my);
      const h = Math.max(0, Math.min(100, heights[cell] ?? 0));
      const tNorm = Math.max(0, Math.min(255, Math.round(((temps[cell] ?? 10) + 40) * 2.55)));
      const pNorm = Math.max(0, Math.min(255, Math.round(Math.min(1, (precs[cell] ?? 10) / 30) * 255)));
      const idx = (y * width + x) * 4;
      out[idx] = Math.round((h / 100) * 255); // R: normalized elevation
      out[idx + 1] = tNorm; // G: temperature (-40..60C)
      out[idx + 2] = pNorm; // B: precipitation
      out[idx + 3] = h >= 20 ? 255 : 0; // A: land mask
    }
  }
  return out;
}

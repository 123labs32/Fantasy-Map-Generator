import { describe, expect, it } from "vitest";
import {
  bakeGlobeDataTexture,
  cartesianToLatLon,
  coriolisFactor,
  greatCircleDistanceKm,
  latLonToCartesian,
  seasonName,
  solarDeclinationDeg,
  solarIrradiance,
  sunDirectionVector
} from "./globe-physics";

describe("GlobePhysics", () => {
  it("round-trips lat/lon <-> unit sphere Cartesian coordinates accurately", () => {
    const samples: [number, number][] = [
      [0, 0],
      [45, -120],
      [-33.8, 151.2],
      [70, 25],
      [-75, -45]
    ];
    for (const [lat, lon] of samples) {
      const v = latLonToCartesian(lat, lon);
      expect(Math.hypot(v.x, v.y, v.z)).toBeCloseTo(1, 6);
      const back = cartesianToLatLon(v);
      expect(back.lat).toBeCloseTo(lat, 3);
      expect(back.lon).toBeCloseTo(lon, 3);
    }
  });

  it("computes realistic Haversine distances, seasons, axial tilt, and polar night", () => {
    const km = greatCircleDistanceKm({ lat: 0, lon: 0 }, { lat: 0, lon: 90 });
    expect(km).toBeCloseTo(10007.5, 0);

    expect(solarDeclinationDeg(80)).toBeCloseTo(0, 1); // vernal equinox
    expect(solarDeclinationDeg(171)).toBeGreaterThan(22); // June solstice
    expect(solarIrradiance(80, 355)).toBe(0); // Arctic polar night in winter
    expect(solarIrradiance(0, 80)).toBeGreaterThan(0.3); // 24h mean at equinox is ~1/pi * 1.15
    expect(seasonName(100)).toBe("Spring");
    expect(seasonName(200)).toBe("Summer");
    expect(seasonName(300)).toBe("Autumn");
    expect(seasonName(10)).toBe("Winter");

    const sun = sunDirectionVector(171, 12);
    expect(Math.hypot(sun.x, sun.y, sun.z)).toBeCloseTo(1, 5);
    expect(coriolisFactor(0)).toBeCloseTo(0, 6);
    expect(coriolisFactor(90)).toBeCloseTo(1, 6);
  });

  it("bakes equirectangular RGBA terrain data texture cleanly", () => {
    const tex = bakeGlobeDataTexture(
      16,
      8,
      100,
      50,
      Uint8Array.from([10, 65]),
      [
        [20, 25],
        [80, 25]
      ],
      Int8Array.from([18, 2]),
      Uint8Array.from([8, 16])
    );
    expect(tex.length).toBe(16 * 8 * 4);
    expect(tex[(4 * 16 + 3) * 4 + 3]).toBe(0); // left middle water
    expect(tex[(4 * 16 + 12) * 4 + 3]).toBe(255); // right middle land
  });
});

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  cartesianToLatLon,
  DEFAULT_AXIAL_TILT_DEG,
  solarDeclinationDeg,
  sunDirectionVector
} from "@/model/sim/globe-physics";

export type GlobeOverlayMode = "none" | "race" | "resources" | "war" | "plague" | "population";

export interface GlobeClickHit {
  lat: number;
  lon: number;
  u: number;
  v: number;
}

export interface GlobeBeacon {
  lat: number;
  lon: number;
  color: number;
  scale?: number;
}

export interface GlobeArc {
  fromLat: number;
  fromLon: number;
  toLat: number;
  toLon: number;
  color: number;
  war?: boolean;
}

export interface GlobePlanetConfig {
  dataWidth: number;
  dataHeight: number;
  terrainRGBA: Uint8Array; // R=height(0..255), G=temp, B=prec, A=land(0|255)
  onClick?: (hit: GlobeClickHit) => void;
}

const PLANET_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying float vLatRad;
  uniform sampler2D uTerrain;
  uniform float uReliefScale;

  void main() {
    vUv = uv;
    vec4 t = texture2D(uTerrain, uv);
    float land = t.a;
    float h = max(0.0, t.r - 0.2) * land;
    vec3 displaced = position + normal * (h * uReliefScale);
    vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
    vWorldPos = worldPos.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vLatRad = asin(clamp(normal.y, -1.0, 1.0));
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const PLANET_FRAGMENT = /* glsl */ `
  precision mediump float;
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying float vLatRad;

  uniform sampler2D uTerrain;
  uniform sampler2D uOverlay;
  uniform vec2 uTexelSize;
  uniform vec3 uSunDir;
  uniform float uSolarDeclinationRad;
  uniform float uOverlayStrength;
  uniform float uOverlayGlow;
  uniform float uTime;
  uniform float uNightLights;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  vec3 computeBiomeColor(float h, float tempC, float prec, float land, float latRad) {
    if (land < 0.5) {
      float depth = clamp((0.2 - h) / 0.2, 0.0, 1.0);
      vec3 shelf = vec3(0.09, 0.37, 0.52);
      vec3 deep = vec3(0.015, 0.075, 0.21);
      return mix(shelf, deep, pow(depth, 0.72));
    }

    float seasonalShift = sin(uSolarDeclinationRad) * sign(latRad) * 0.14;
    float iceLat = abs(latRad) - seasonalShift;
    float snowMask = smoothstep(1.12, 1.32, iceLat) + smoothstep(0.68, 0.85, h) * smoothstep(6.0, -4.0, tempC);
    if (tempC < -8.0) snowMask = 1.0;
    snowMask = clamp(snowMask, 0.0, 1.0);

    vec3 sand = vec3(0.76, 0.67, 0.47);
    vec3 desert = vec3(0.73, 0.58, 0.37);
    vec3 steppe = vec3(0.55, 0.56, 0.32);
    vec3 forest = vec3(0.14, 0.36, 0.16);
    vec3 rainforest = vec3(0.07, 0.26, 0.11);
    vec3 tundra = vec3(0.45, 0.47, 0.39);
    vec3 rock = vec3(0.42, 0.40, 0.38);

    vec3 col = mix(desert, steppe, smoothstep(0.10, 0.32, prec));
    col = mix(col, forest, smoothstep(0.28, 0.55, prec));
    col = mix(col, rainforest, smoothstep(0.58, 0.85, prec) * smoothstep(12.0, 24.0, tempC));
    col = mix(tundra, col, smoothstep(-3.0, 6.0, tempC));

    float coast = 1.0 - smoothstep(0.20, 0.23, h);
    col = mix(col, sand, coast * 0.65);
    col = mix(col, rock, smoothstep(0.56, 0.78, h));
    col = mix(col, vec3(0.92, 0.95, 0.99), snowMask);
    return col;
  }

  void main() {
    vec4 t = texture2D(uTerrain, vUv);
    float h = t.r;
    float tempC = (t.g / 255.0) * 100.0 - 40.0;
    float prec = t.b;
    float land = t.a;

    // Cheap 2-tap forward difference relief bump (fast on mobile GPUs)
    float hR = texture2D(uTerrain, vUv + vec2(uTexelSize.x, 0.0)).r;
    float hU = texture2D(uTerrain, vUv + vec2(0.0, uTexelSize.y)).r;
    vec3 up = abs(vWorldNormal.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 tangent = normalize(cross(up, vWorldNormal));
    vec3 bitangent = normalize(cross(vWorldNormal, tangent));
    float bump = land * 9.0;
    vec3 N = normalize(vWorldNormal + tangent * ((h - hR) * bump) + bitangent * ((h - hU) * bump));

    vec3 L = normalize(uSunDir);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndl = dot(N, L);
    float dayFactor = smoothstep(-0.14, 0.22, ndl);
    float diffuse = max(0.0, ndl);

    vec3 albedo = computeBiomeColor(h, tempC, prec, land, vLatRad);

    vec4 ov = texture2D(uOverlay, vUv);
    float pulse = 0.86 + 0.14 * sin(uTime * 3.0 + vUv.x * 36.0);
    albedo = mix(albedo, ov.rgb, ov.a * uOverlayStrength);

    // Rayleigh twilight scattering along terminator
    float twilight = exp(-pow((ndl + 0.02) / 0.16, 2.0));
    vec3 twilightTint = vec3(1.0, 0.44, 0.17) * twilight * 0.25;

    // Ocean specular sun-glint
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(vWorldNormal, H), 0.0), 42.0) * (1.0 - land) * dayFactor;
    float fresnel = pow(1.0 - max(dot(vWorldNormal, V), 0.0), 3.6);
    vec3 rimAtmo = vec3(0.28, 0.58, 1.0) * fresnel * (0.28 + 0.72 * dayFactor) * 0.72;

    // Night-side city lights & polar aurora ribbons
    float nightMask = 1.0 - smoothstep(-0.16, 0.12, ndl);
    float lightNoise = smoothstep(0.58, 0.94, hash21(floor(vUv * vec2(520.0, 260.0))));
    float popLight = ov.a * uNightLights * land * nightMask * (0.45 + 0.55 * lightNoise);
    vec3 cityGlow = vec3(1.0, 0.76, 0.36) * popLight;

    float auroraBand = exp(-pow((abs(vLatRad) - 1.18) / 0.11, 2.0));
    float auroraWave = 0.55 + 0.45 * sin(vUv.x * 48.0 + uTime * 0.9 + sin(vUv.x * 16.0 - uTime * 0.5) * 2.0);
    vec3 aurora = mix(vec3(0.12, 0.95, 0.55), vec3(0.45, 0.42, 1.0), auroraWave * 0.45) * auroraBand * nightMask * 0.32;

    vec3 simEmissive = ov.rgb * ov.a * uOverlayGlow * pulse * (0.35 + 0.65 * nightMask);

    vec3 ambient = albedo * 0.065;
    vec3 lit = albedo * (diffuse * 1.12 + 0.055) + twilightTint + vec3(1.0, 0.95, 0.85) * spec * 0.8;
    vec3 finalCol = mix(ambient, lit, dayFactor) + rimAtmo + cityGlow + aurora + simEmissive;

    gl_FragColor = vec4(finalCol, 1.0);
  }
`;

// Ultra-fast texture-based cloud shader (2 texture lookups instead of 32+ 3D FBM hashes per pixel!)
const CLOUDS_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  void main() {
    vUv = uv;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CLOUDS_FRAGMENT = /* glsl */ `
  precision mediump float;
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  uniform sampler2D uClouds;
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform float uOpacity;

  void main() {
    vec2 uvA = vec2(fract(vUv.x + uTime * 0.008), vUv.y);
    vec2 uvB = vec2(fract(vUv.x * 1.7 - uTime * 0.005 + 0.31), clamp(vUv.y * 1.02 - 0.01, 0.0, 1.0));
    float c = texture2D(uClouds, uvA).r * 0.65 + texture2D(uClouds, uvB).r * 0.35;
    float clouds = smoothstep(0.42, 0.78, c);
    float ndl = smoothstep(-0.18, 0.25, dot(vWorldNormal, normalize(uSunDir)));
    vec3 col = mix(vec3(0.06, 0.09, 0.16), vec3(0.96, 0.98, 1.0), ndl);
    gl_FragColor = vec4(col, clouds * uOpacity);
  }
`;

const ATMO_VERTEX = /* glsl */ `
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const ATMO_FRAGMENT = /* glsl */ `
  precision mediump float;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  uniform vec3 uSunDir;
  uniform float uIntensity;
  void main() {
    vec3 V = normalize(cameraPosition - vWorldPos);
    float viewDot = clamp(dot(vWorldNormal, -V), 0.0, 1.0);
    float glow = pow(1.0 - viewDot, 3.2);
    float sunSide = smoothstep(-0.3, 0.6, dot(vWorldNormal, normalize(uSunDir)));
    vec3 dayBlue = vec3(0.28, 0.62, 1.0);
    vec3 duskAmber = vec3(0.95, 0.45, 0.20);
    vec3 col = mix(duskAmber, dayBlue, sunSide);
    gl_FragColor = vec4(col * glow * uIntensity * (0.28 + 0.72 * sunSide), glow * 0.78);
  }
`;

/** Bake a seamless tileable cloud heightmap ONCE on CPU (~4 ms) so the GPU shader stays 60 FPS on mobile */
function createCloudTexture(w = 256, h = 128): THREE.DataTexture {
  const data = new Uint8Array(w * h * 4);
  const hash = (ix: number, iy: number): number => {
    const x = ((ix % w) + w) % w;
    const y = Math.max(0, Math.min(h - 1, iy));
    let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + 1442695041;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const vnoise = (x: number, y: number, scale: number): number => {
    const fx = x * scale;
    const fy = y * scale;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const n00 = hash(x0, y0);
    const n10 = hash(x0 + 1, y0);
    const n01 = hash(x0, y0 + 1);
    const n11 = hash(x0 + 1, y0 + 1);
    return (n00 + (n10 - n00) * sx) * (1 - sy) + (n01 + (n11 - n01) * sx) * sy;
  };

  for (let y = 0; y < h; y++) {
    const lat = (y / (h - 1) - 0.5) * Math.PI;
    // Slight trade-wind & mid-latitude storm band boost
    const band = 0.85 + 0.25 * Math.cos(lat * 4.0);
    for (let x = 0; x < w; x++) {
      let val = 0;
      val += vnoise(x, y, 0.045) * 0.52;
      val += vnoise(x, y, 0.095) * 0.3;
      val += vnoise(x, y, 0.19) * 0.18;
      const byte = Math.max(0, Math.min(255, Math.round(val * band * 255)));
      const p = (y * w + x) * 4;
      data[p] = byte;
      data[p + 1] = byte;
      data[p + 2] = byte;
      data[p + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function latLonToVec3(latDeg: number, lonDeg: number, radius: number, out = new THREE.Vector3()): THREE.Vector3 {
  const lat = (latDeg * Math.PI) / 180;
  const lon = (lonDeg * Math.PI) / 180;
  const cosLat = Math.cos(lat);
  return out.set(cosLat * Math.cos(lon) * radius, Math.sin(lat) * radius, -cosLat * Math.sin(lon) * radius);
}

function createStarfield(count: number): THREE.Points {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  let seed = 133742;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const u = rand();
    const v = rand();
    const theta = 2 * Math.PI * u;
    const phi = Math.acos(2 * v - 1);
    const r = 42 + rand() * 38;
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.cos(phi);
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    const temp = rand();
    const bright = 0.45 + rand() * 0.55;
    if (temp < 0.2) {
      colors[i * 3] = 0.72 * bright;
      colors[i * 3 + 1] = 0.85 * bright;
      colors[i * 3 + 2] = 1.0 * bright;
    } else if (temp > 0.82) {
      colors[i * 3] = 1.0 * bright;
      colors[i * 3 + 1] = 0.82 * bright;
      colors[i * 3 + 2] = 0.62 * bright;
    } else {
      colors[i * 3] = bright;
      colors[i * 3 + 1] = bright;
      colors[i * 3 + 2] = bright * 0.98;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({
    size: 0.18,
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
    depthWrite: false
  });
  return new THREE.Points(geo, mat);
}

/** Realistic, mobile-optimized 3D Living Planet Globe powered by Three.js WebGL shaders */
export class LivingGlobeRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly planetMesh: THREE.Mesh;
  private readonly planetMat: THREE.ShaderMaterial;
  private readonly cloudMesh: THREE.Mesh;
  private readonly cloudMat: THREE.ShaderMaterial;
  private readonly cloudTex: THREE.DataTexture;
  private readonly atmoMesh: THREE.Mesh;
  private readonly atmoMat: THREE.ShaderMaterial;
  private readonly stars: THREE.Points;
  private readonly markersGroup = new THREE.Group();
  private readonly arcsGroup = new THREE.Group();
  private readonly terrainTex: THREE.DataTexture;
  private readonly overlayTex: THREE.DataTexture;
  private readonly overlayBuf: Uint8Array;
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndcVec = new THREE.Vector2();
  private readonly sunVec = new THREE.Vector3();
  private readonly pointerDown = { x: 0, y: 0 };
  private readonly isMobile: boolean;
  private rafId = 0;
  private disposed = false;
  private paused = false;
  private startTime = performance.now();
  private dayOfYear = 195;
  private hourOfDay = 12;
  private axialTiltDeg = DEFAULT_AXIAL_TILT_DEG;
  private autoRotateSolar = true;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly config: GlobePlanetConfig
  ) {
    this.isMobile = window.matchMedia?.("(pointer: coarse)").matches || window.innerWidth < 820;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !this.isMobile,
      powerPreference: "high-performance"
    });
    const dprCap = this.isMobile ? 1.25 : 1.5;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
    this.renderer.setSize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight, false);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x02040a);

    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(42, w / Math.max(1, h), 0.1, 200);
    this.camera.position.set(0, 0.85, this.isMobile ? 3.55 : 3.05);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minDistance = 1.32;
    this.controls.maxDistance = 7.5;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.45;
    canvas.style.touchAction = "none";

    // Terrain DataTexture
    this.terrainTex = new THREE.DataTexture(config.terrainRGBA, config.dataWidth, config.dataHeight, THREE.RGBAFormat);
    this.terrainTex.wrapS = THREE.RepeatWrapping;
    this.terrainTex.wrapT = THREE.ClampToEdgeWrapping;
    this.terrainTex.magFilter = THREE.LinearFilter;
    this.terrainTex.minFilter = THREE.LinearFilter;
    this.terrainTex.flipY = true;
    this.terrainTex.needsUpdate = true;

    // Live simulation overlay DataTexture
    this.overlayBuf = new Uint8Array(config.dataWidth * config.dataHeight * 4);
    this.overlayTex = new THREE.DataTexture(this.overlayBuf, config.dataWidth, config.dataHeight, THREE.RGBAFormat);
    this.overlayTex.wrapS = THREE.RepeatWrapping;
    this.overlayTex.wrapT = THREE.ClampToEdgeWrapping;
    this.overlayTex.magFilter = THREE.LinearFilter;
    this.overlayTex.minFilter = THREE.LinearFilter;
    this.overlayTex.flipY = true;
    this.overlayTex.needsUpdate = true;

    // Pre-baked cloud texture (fast 2-tap shader on mobile)
    this.cloudTex = createCloudTexture(this.isMobile ? 192 : 256, this.isMobile ? 96 : 128);

    const sun = sunDirectionVector(this.dayOfYear, this.hourOfDay, this.axialTiltDeg);
    this.sunVec.set(sun.x, sun.y, sun.z);

    // Adaptive sphere density (4× fewer vertices on mobile!)
    const segW = this.isMobile ? 64 : 112;
    const segH = this.isMobile ? 48 : 80;
    const planetGeo = new THREE.SphereGeometry(1, segW, segH);
    this.planetMat = new THREE.ShaderMaterial({
      vertexShader: PLANET_VERTEX,
      fragmentShader: PLANET_FRAGMENT,
      uniforms: {
        uTerrain: { value: this.terrainTex },
        uOverlay: { value: this.overlayTex },
        uTexelSize: { value: new THREE.Vector2(1 / config.dataWidth, 1 / config.dataHeight) },
        uSunDir: { value: this.sunVec.clone() },
        uSolarDeclinationRad: { value: (solarDeclinationDeg(this.dayOfYear, this.axialTiltDeg) * Math.PI) / 180 },
        uReliefScale: { value: 0.052 },
        uOverlayStrength: { value: 0 },
        uOverlayGlow: { value: 0 },
        uTime: { value: 0 },
        uNightLights: { value: 0.9 }
      }
    });
    this.planetMesh = new THREE.Mesh(planetGeo, this.planetMat);
    this.scene.add(this.planetMesh);

    // Fast scrolling cloud deck
    const cloudGeo = new THREE.SphereGeometry(1.022, this.isMobile ? 36 : 56, this.isMobile ? 24 : 40);
    this.cloudMat = new THREE.ShaderMaterial({
      vertexShader: CLOUDS_VERTEX,
      fragmentShader: CLOUDS_FRAGMENT,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uClouds: { value: this.cloudTex },
        uTime: { value: 0 },
        uSunDir: { value: this.sunVec.clone() },
        uOpacity: { value: 0.56 }
      }
    });
    this.cloudMesh = new THREE.Mesh(cloudGeo, this.cloudMat);
    this.scene.add(this.cloudMesh);

    // Atmosphere halo
    const atmoGeo = new THREE.SphereGeometry(1.13, this.isMobile ? 32 : 48, this.isMobile ? 24 : 36);
    this.atmoMat = new THREE.ShaderMaterial({
      vertexShader: ATMO_VERTEX,
      fragmentShader: ATMO_FRAGMENT,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uSunDir: { value: this.sunVec.clone() },
        uIntensity: { value: 1.15 }
      }
    });
    this.atmoMesh = new THREE.Mesh(atmoGeo, this.atmoMat);
    this.scene.add(this.atmoMesh);

    this.scene.add(this.markersGroup);
    this.scene.add(this.arcsGroup);

    // Offline spectral starfield (scaled for mobile)
    this.stars = createStarfield(this.isMobile ? 1600 : 3200);
    this.scene.add(this.stars);

    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointerup", this.onPointerUp);
    window.addEventListener("resize", this.onResize);
    document.addEventListener("visibilitychange", this.onVisibility);
    this.animate();
  }

  /** Render glowing capital / settlement / threat beacons on the planet surface */
  setBeacons(beacons: readonly GlobeBeacon[]): void {
    this.clearGroup(this.markersGroup);
    if (!beacons.length) return;
    const dotGeo = new THREE.SphereGeometry(0.013, 8, 8);
    const ringGeo = new THREE.RingGeometry(0.017, 0.026, 16);
    const up = new THREE.Vector3(0, 0, 1);
    const pos = new THREE.Vector3();
    for (const b of beacons.slice(0, 60)) {
      latLonToVec3(b.lat, b.lon, 1.018, pos);
      const scale = b.scale ?? 1;
      const mat = new THREE.MeshBasicMaterial({ color: b.color });
      const dot = new THREE.Mesh(dotGeo, mat);
      dot.position.copy(pos);
      dot.scale.setScalar(scale);
      this.markersGroup.add(dot);

      const ringMat = new THREE.MeshBasicMaterial({
        color: b.color,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.copy(pos);
      ring.quaternion.setFromUnitVectors(up, pos.clone().normalize());
      ring.scale.setScalar(scale);
      this.markersGroup.add(ring);
    }
  }

  /** Render true spherical great-circle trade routes & war arcs between realms (antimeridian-safe) */
  setArcs(arcs: readonly GlobeArc[]): void {
    this.clearGroup(this.arcsGroup);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const u = new THREE.Vector3();
    const v = new THREE.Vector3();
    const segments = this.isMobile ? 16 : 24;
    for (const arc of arcs.slice(0, 32)) {
      latLonToVec3(arc.fromLat, arc.fromLon, 1, a);
      latLonToVec3(arc.toLat, arc.toLon, 1, b);
      const dot = Math.max(-1, Math.min(1, a.dot(b)));
      const omega = Math.acos(dot);
      if (omega < 0.03) continue;
      const sinOmega = Math.sin(omega);
      const peakLift = Math.min(0.24, omega * 0.14);
      const pts: THREE.Vector3[] = [];
      for (let s = 0; s <= segments; s++) {
        const t = s / segments;
        const kA = Math.sin((1 - t) * omega) / sinOmega;
        const kB = Math.sin(t * omega) / sinOmega;
        u.copy(a).multiplyScalar(kA);
        v.copy(b).multiplyScalar(kB);
        const p = u.add(v).normalize();
        const r = 1.018 + Math.sin(t * Math.PI) * peakLift;
        pts.push(p.multiplyScalar(r));
      }
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({
        color: arc.color,
        transparent: true,
        opacity: arc.war ? 0.88 : 0.48
      });
      this.arcsGroup.add(new THREE.Line(geo, mat));
    }
  }

  private clearGroup(group: THREE.Group): void {
    const sharedGeos = new Set<THREE.BufferGeometry>();
    while (group.children.length) {
      const child = group.children.pop()!;
      if (child instanceof THREE.Mesh || child instanceof THREE.Line) {
        if (group === this.arcsGroup) child.geometry.dispose();
        else sharedGeos.add(child.geometry);
        (child.material as THREE.Material).dispose();
      }
    }
    for (const g of sharedGeos) g.dispose();
  }

  /** Update only seasonal axial tilt / day-of-year without fighting smooth solar rotation */
  setSolarDay(dayOfYear: number, axialTiltDeg = this.axialTiltDeg): void {
    this.dayOfYear = dayOfYear;
    this.axialTiltDeg = axialTiltDeg;
    this.planetMat.uniforms.uSolarDeclinationRad.value = (solarDeclinationDeg(dayOfYear, axialTiltDeg) * Math.PI) / 180;
  }

  setSolarTime(dayOfYear: number, hourOfDay: number, axialTiltDeg = this.axialTiltDeg): void {
    this.dayOfYear = dayOfYear;
    this.hourOfDay = hourOfDay;
    this.axialTiltDeg = axialTiltDeg;
    const sun = sunDirectionVector(dayOfYear, hourOfDay, axialTiltDeg);
    this.sunVec.set(sun.x, sun.y, sun.z);
    this.planetMat.uniforms.uSunDir.value.copy(this.sunVec);
    this.cloudMat.uniforms.uSunDir.value.copy(this.sunVec);
    this.atmoMat.uniforms.uSunDir.value.copy(this.sunVec);
    this.planetMat.uniforms.uSolarDeclinationRad.value = (solarDeclinationDeg(dayOfYear, axialTiltDeg) * Math.PI) / 180;
  }

  resetCamera(): void {
    this.camera.position.set(0, 0.85, this.isMobile ? 3.55 : 3.05);
    this.controls.target.set(0, 0, 0);
    this.controls.update();
  }

  setOverlayMode(mode: GlobeOverlayMode): void {
    const strength = mode === "none" ? 0 : mode === "population" ? 0.16 : 0.7;
    const glow = mode === "war" || mode === "plague" ? 1.0 : mode === "population" ? 0.55 : 0;
    this.planetMat.uniforms.uOverlayStrength.value = strength;
    this.planetMat.uniforms.uOverlayGlow.value = glow;
    this.planetMat.uniforms.uNightLights.value = mode === "population" ? 1.5 : mode === "none" ? 0.85 : 0.45;
  }

  updateOverlayRGBA(rgba: Uint8Array): void {
    if (rgba.length !== this.overlayBuf.length) return;
    this.overlayBuf.set(rgba);
    this.overlayTex.needsUpdate = true;
  }

  setCloudsOpacity(opacity: number): void {
    this.cloudMat.uniforms.uOpacity.value = Math.max(0, Math.min(1, opacity));
    this.cloudMesh.visible = opacity > 0.01;
  }

  setAtmosphereIntensity(intensity: number): void {
    this.atmoMat.uniforms.uIntensity.value = Math.max(0, Math.min(2, intensity));
    this.atmoMesh.visible = intensity > 0.01;
  }

  setAutoRotate(enabled: boolean): void {
    this.controls.autoRotate = enabled;
    this.autoRotateSolar = enabled;
  }

  setReliefScale(scale: number): void {
    this.planetMat.uniforms.uReliefScale.value = Math.max(0, Math.min(0.12, scale));
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.pointerDown.x = e.clientX;
    this.pointerDown.y = e.clientY;
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.config.onClick) return;
    if (Math.hypot(e.clientX - this.pointerDown.x, e.clientY - this.pointerDown.y) > 8) return;
    const rect = this.canvas.getBoundingClientRect();
    this.ndcVec.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndcVec, this.camera);
    const hits = this.raycaster.intersectObject(this.planetMesh);
    if (!hits.length) return;
    const hit = hits[0];
    const ll = cartesianToLatLon(hit.point);
    const uv = hit.uv ?? new THREE.Vector2(0.5, 0.5);
    this.config.onClick({ lat: ll.lat, lon: ll.lon, u: uv.x, v: uv.y });
  };

  private onResize = (): void => {
    if (this.disposed) return;
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  };

  private onVisibility = (): void => {
    this.paused = document.hidden;
  };

  private animate = (): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);
    if (this.paused) return;
    const t = (performance.now() - this.startTime) / 1000;
    this.planetMat.uniforms.uTime.value = t;
    this.cloudMat.uniforms.uTime.value = t;
    if (this.autoRotateSolar) {
      this.setSolarTime(this.dayOfYear, (this.hourOfDay + 0.012) % 24, this.axialTiltDeg);
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.canvas.removeEventListener("pointerup", this.onPointerUp);
    window.removeEventListener("resize", this.onResize);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.clearGroup(this.markersGroup);
    this.clearGroup(this.arcsGroup);
    this.controls.dispose();
    this.planetMesh.geometry.dispose();
    this.planetMat.dispose();
    this.cloudMesh.geometry.dispose();
    this.cloudMat.dispose();
    this.cloudTex.dispose();
    this.atmoMesh.geometry.dispose();
    this.atmoMat.dispose();
    this.stars.geometry.dispose();
    (this.stars.material as THREE.Material).dispose();
    this.terrainTex.dispose();
    this.overlayTex.dispose();
    this.renderer.dispose();
  }
}

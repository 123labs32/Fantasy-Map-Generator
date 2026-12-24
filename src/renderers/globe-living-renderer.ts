import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  DEFAULT_AXIAL_TILT_DEG,
  cartesianToLatLon,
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
      vec3 shelf = vec3(0.09, 0.34, 0.48);
      vec3 deep = vec3(0.02, 0.08, 0.22);
      return mix(shelf, deep, pow(depth, 0.75));
    }

    // Seasonal polar ice & snowline driven by axial tilt declination
    float seasonalShift = sin(uSolarDeclinationRad) * sign(latRad) * 0.14;
    float iceLat = abs(latRad) - seasonalShift;
    float snowMask = smoothstep(1.12, 1.32, iceLat) + smoothstep(0.68, 0.85, h) * smoothstep(6.0, -4.0, tempC);
    if (tempC < -8.0) snowMask = 1.0;
    snowMask = clamp(snowMask, 0.0, 1.0);

    vec3 sand = vec3(0.76, 0.67, 0.47);
    vec3 desert = vec3(0.73, 0.58, 0.37);
    vec3 steppe = vec3(0.55, 0.56, 0.32);
    vec3 forest = vec3(0.14, 0.34, 0.16);
    vec3 rainforest = vec3(0.08, 0.25, 0.11);
    vec3 tundra = vec3(0.45, 0.47, 0.39);
    vec3 rock = vec3(0.42, 0.40, 0.38);

    vec3 col = mix(desert, steppe, smoothstep(0.10, 0.32, prec));
    col = mix(col, forest, smoothstep(0.28, 0.55, prec));
    col = mix(col, rainforest, smoothstep(0.58, 0.85, prec) * smoothstep(12.0, 24.0, tempC));
    col = mix(tundra, col, smoothstep(-3.0, 6.0, tempC));

    float coast = 1.0 - smoothstep(0.20, 0.23, h);
    col = mix(col, sand, coast * 0.65);
    col = mix(col, rock, smoothstep(0.56, 0.78, h));
    col = mix(col, vec3(0.92, 0.95, 0.98), snowMask);
    return col;
  }

  void main() {
    vec4 t = texture2D(uTerrain, vUv);
    float h = t.r;
    float tempC = (t.g / 255.0) * 100.0 - 40.0;
    float prec = t.b;
    float land = t.a;

    // Finite-difference relief normal perturbation for crisp mountain ridges
    float hL = texture2D(uTerrain, vUv - vec2(uTexelSize.x, 0.0)).r;
    float hR = texture2D(uTerrain, vUv + vec2(uTexelSize.x, 0.0)).r;
    float hD = texture2D(uTerrain, vUv - vec2(0.0, uTexelSize.y)).r;
    float hU = texture2D(uTerrain, vUv + vec2(0.0, uTexelSize.y)).r;
    vec3 up = abs(vWorldNormal.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 tangent = normalize(cross(up, vWorldNormal));
    vec3 bitangent = normalize(cross(vWorldNormal, tangent));
    float bump = land * 6.5;
    vec3 N = normalize(vWorldNormal + tangent * ((hL - hR) * bump) + bitangent * ((hD - hU) * bump));

    vec3 L = normalize(uSunDir);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndl = dot(N, L);
    float dayFactor = smoothstep(-0.14, 0.22, ndl);
    float diffuse = max(0.0, ndl);

    vec3 albedo = computeBiomeColor(h, tempC, prec, land, vLatRad);

    // Optional live simulation overlay blended over the surface
    vec4 ov = texture2D(uOverlay, vUv);
    float pulse = 0.85 + 0.15 * sin(uTime * 3.0 + vUv.x * 40.0);
    albedo = mix(albedo, ov.rgb, ov.a * uOverlayStrength);

    // Warm sunset / sunrise Rayleigh twilight scattering along the terminator
    float twilight = exp(-pow((ndl + 0.02) / 0.16, 2.0));
    vec3 twilightTint = vec3(1.0, 0.42, 0.16) * twilight * 0.22;

    // Ocean specular sun-glint (Fresnel + Blinn-Phong)
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(vWorldNormal, H), 0.0), 48.0) * (1.0 - land) * dayFactor;
    float fresnel = pow(1.0 - max(dot(vWorldNormal, V), 0.0), 4.0);
    vec3 rimAtmo = vec3(0.28, 0.56, 1.0) * fresnel * (0.25 + 0.75 * dayFactor) * 0.65;

    // City / civilization night-lights on populated land on the dark side
    float nightMask = 1.0 - smoothstep(-0.16, 0.12, ndl);
    float lightNoise = smoothstep(0.62, 0.95, hash21(floor(vUv * vec2(720.0, 360.0))));
    float popLight = ov.a * uNightLights * land * nightMask * (0.45 + 0.55 * lightNoise);
    vec3 cityGlow = vec3(1.0, 0.76, 0.36) * popLight;

    // Emissive sim glow (war embers / Shadow-Spore blight visible even on night side)
    vec3 simEmissive = ov.rgb * ov.a * uOverlayGlow * pulse * (0.35 + 0.65 * nightMask);

    vec3 ambient = albedo * 0.06;
    vec3 lit = albedo * (diffuse * 1.08 + 0.05) + twilightTint + vec3(1.0, 0.95, 0.85) * spec * 0.75;
    vec3 finalCol = mix(ambient, lit, dayFactor) + rimAtmo + cityGlow + simEmissive;

    gl_FragColor = vec4(finalCol, 1.0);
  }
`;

const CLOUDS_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vWorldNormal;
  void main() {
    vNormal = normalize(position);
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CLOUDS_FRAGMENT = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vWorldNormal;
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform float uOpacity;

  float hash31(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash31(i + vec3(0,0,0)), hash31(i + vec3(1,0,0)), f.x),
          mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
          mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y), f.z
    );
  }

  float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise3(p);
      p = p * 2.07 + vec3(1.7, 9.2, 4.1);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float lat = vNormal.y;
    float drift = uTime * (0.015 + 0.02 * cos(lat * 3.14159));
    float c = cos(drift);
    float s = sin(drift);
    vec3 p = vec3(vNormal.x * c - vNormal.z * s, vNormal.y, vNormal.x * s + vNormal.z * c);
    float clouds = smoothstep(0.49, 0.78, fbm(p * 4.2));
    float ndl = smoothstep(-0.18, 0.25, dot(vWorldNormal, normalize(uSunDir)));
    vec3 col = mix(vec3(0.06, 0.08, 0.14), vec3(0.96, 0.98, 1.0), ndl);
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
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  uniform vec3 uSunDir;
  uniform float uIntensity;
  void main() {
    vec3 V = normalize(cameraPosition - vWorldPos);
    float viewDot = clamp(dot(vWorldNormal, -V), 0.0, 1.0);
    float glow = pow(1.0 - viewDot, 3.2);
    float sunSide = smoothstep(-0.3, 0.6, dot(vWorldNormal, normalize(uSunDir)));
    vec3 dayBlue = vec3(0.30, 0.62, 1.0);
    vec3 duskAmber = vec3(0.92, 0.45, 0.22);
    vec3 col = mix(duskAmber, dayBlue, sunSide);
    gl_FragColor = vec4(col * glow * uIntensity * (0.28 + 0.72 * sunSide), glow * 0.75);
  }
`;

function createStarfield(count = 3500): THREE.Points {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  // Deterministic LCG starfield (100% offline, zero Math.random drift)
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
      colors[i * 3] = 0.75 * bright;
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
  const mat = new THREE.PointsMaterial({ size: 0.16, vertexColors: true, transparent: true, opacity: 0.92, depthWrite: false });
  return new THREE.Points(geo, mat);
}

/** Realistic interactive 3D Living Planet Globe powered by Three.js WebGL2 shaders */
export class LivingGlobeRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly planetMesh: THREE.Mesh;
  private readonly planetMat: THREE.ShaderMaterial;
  private readonly cloudMesh: THREE.Mesh;
  private readonly cloudMat: THREE.ShaderMaterial;
  private readonly atmoMesh: THREE.Mesh;
  private readonly atmoMat: THREE.ShaderMaterial;
  private readonly stars: THREE.Points;
  private readonly terrainTex: THREE.DataTexture;
  private readonly overlayTex: THREE.DataTexture;
  private readonly overlayBuf: Uint8Array;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerDown = { x: 0, y: 0 };
  private rafId = 0;
  private disposed = false;
  private startTime = performance.now();
  private dayOfYear = 195;
  private hourOfDay = 12;
  private axialTiltDeg = DEFAULT_AXIAL_TILT_DEG;
  private autoRotateSolar = true;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly config: GlobePlanetConfig
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight, false);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x02040a);

    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(42, w / Math.max(1, h), 0.1, 200);
    this.camera.position.set(0, 0.85, 3.05);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 1.28;
    this.controls.maxDistance = 8;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.45;

    // Terrain DataTexture
    this.terrainTex = new THREE.DataTexture(
      config.terrainRGBA,
      config.dataWidth,
      config.dataHeight,
      THREE.RGBAFormat
    );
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

    const sun = sunDirectionVector(this.dayOfYear, this.hourOfDay, this.axialTiltDeg);

    // Planet sphere (high-resolution displaced mesh)
    const planetGeo = new THREE.SphereGeometry(1, 128, 128);
    this.planetMat = new THREE.ShaderMaterial({
      vertexShader: PLANET_VERTEX,
      fragmentShader: PLANET_FRAGMENT,
      uniforms: {
        uTerrain: { value: this.terrainTex },
        uOverlay: { value: this.overlayTex },
        uTexelSize: { value: new THREE.Vector2(1 / config.dataWidth, 1 / config.dataHeight) },
        uSunDir: { value: new THREE.Vector3(sun.x, sun.y, sun.z) },
        uSolarDeclinationRad: { value: (solarDeclinationDeg(this.dayOfYear, this.axialTiltDeg) * Math.PI) / 180 },
        uReliefScale: { value: 0.048 },
        uOverlayStrength: { value: 0 },
        uOverlayGlow: { value: 0 },
        uTime: { value: 0 },
        uNightLights: { value: 0.85 }
      }
    });
    this.planetMesh = new THREE.Mesh(planetGeo, this.planetMat);
    this.scene.add(this.planetMesh);

    // Animated cloud deck sphere
    const cloudGeo = new THREE.SphereGeometry(1.022, 64, 64);
    this.cloudMat = new THREE.ShaderMaterial({
      vertexShader: CLOUDS_VERTEX,
      fragmentShader: CLOUDS_FRAGMENT,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(sun.x, sun.y, sun.z) },
        uOpacity: { value: 0.62 }
      }
    });
    this.cloudMesh = new THREE.Mesh(cloudGeo, this.cloudMat);
    this.scene.add(this.cloudMesh);

    // Volumetric Rayleigh atmosphere limb halo
    const atmoGeo = new THREE.SphereGeometry(1.13, 64, 64);
    this.atmoMat = new THREE.ShaderMaterial({
      vertexShader: ATMO_VERTEX,
      fragmentShader: ATMO_FRAGMENT,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uSunDir: { value: new THREE.Vector3(sun.x, sun.y, sun.z) },
        uIntensity: { value: 1.15 }
      }
    });
    this.atmoMesh = new THREE.Mesh(atmoGeo, this.atmoMat);
    this.scene.add(this.atmoMesh);

    // Offline spectral starfield
    this.stars = createStarfield(3500);
    this.scene.add(this.stars);

    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointerup", this.onPointerUp);
    window.addEventListener("resize", this.onResize);
    this.animate();
  }

  setSolarTime(dayOfYear: number, hourOfDay: number, axialTiltDeg = this.axialTiltDeg): void {
    this.dayOfYear = dayOfYear;
    this.hourOfDay = hourOfDay;
    this.axialTiltDeg = axialTiltDeg;
    const sun = sunDirectionVector(dayOfYear, hourOfDay, axialTiltDeg);
    const v = new THREE.Vector3(sun.x, sun.y, sun.z);
    this.planetMat.uniforms.uSunDir.value.copy(v);
    this.cloudMat.uniforms.uSunDir.value.copy(v);
    this.atmoMat.uniforms.uSunDir.value.copy(v);
    this.planetMat.uniforms.uSolarDeclinationRad.value = (solarDeclinationDeg(dayOfYear, axialTiltDeg) * Math.PI) / 180;
  }

  setOverlayMode(mode: GlobeOverlayMode): void {
    const strength = mode === "none" ? 0 : mode === "population" ? 0.15 : 0.68;
    const glow = mode === "war" || mode === "plague" ? 1.0 : mode === "population" ? 0.55 : 0;
    this.planetMat.uniforms.uOverlayStrength.value = strength;
    this.planetMat.uniforms.uOverlayGlow.value = glow;
    this.planetMat.uniforms.uNightLights.value = mode === "population" ? 1.4 : mode === "none" ? 0.75 : 0.4;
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
    if (Math.hypot(e.clientX - this.pointerDown.x, e.clientY - this.pointerDown.y) > 5) return;
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);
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

  private animate = (): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);
    const t = (performance.now() - this.startTime) / 1000;
    this.planetMat.uniforms.uTime.value = t;
    this.cloudMat.uniforms.uTime.value = t;
    if (this.autoRotateSolar) {
      this.setSolarTime(this.dayOfYear, (this.hourOfDay + 0.015) % 24, this.axialTiltDeg);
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
    this.controls.dispose();
    this.planetMesh.geometry.dispose();
    this.planetMat.dispose();
    this.cloudMesh.geometry.dispose();
    this.cloudMat.dispose();
    this.atmoMesh.geometry.dispose();
    this.atmoMat.dispose();
    this.stars.geometry.dispose();
    (this.stars.material as THREE.Material).dispose();
    this.terrainTex.dispose();
    this.overlayTex.dispose();
    this.renderer.dispose();
  }
}

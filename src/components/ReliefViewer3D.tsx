import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { AlertTriangle, Box, Loader2, RotateCcw, Sun } from 'lucide-react';
import type { MaterialFinish, ReliefResult } from '../types/relief';
import { sampleTerrainRgb } from './HeightMapViewport';

export interface ReliefViewer3DProps {
  result: ReliefResult | null;
  isProcessing?: boolean;
}

type ZScaleOption = 1 | 2 | 4;

const Z_SCALE_OPTIONS: readonly ZScaleOption[] = [1, 2, 4];

const MATERIAL_OPTIONS: ReadonlyArray<{ id: MaterialFinish; label: string }> = [
  { id: 'clay', label: 'Clay' },
  { id: 'aluminum', label: 'Aluminum' },
  { id: 'wood', label: 'Wood' },
  { id: 'elevation', label: 'Elevation' },
];

const BACKING_THICKNESS_MM = 2.0;
const MAX_GRID_SEGMENTS = 240;

/**
 * Generates a tileable warm walnut wood-grain CanvasTexture for the Wood material finish.
 */
function createWoodGrainTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#9c6b43';
    ctx.fillRect(0, 0, size, size);

    for (let y = 0; y < size; y++) {
      const wave =
        Math.sin(y * 0.14) * 0.5 +
        Math.sin(y * 0.37 + 1.3) * 0.3 +
        Math.sin(y * 0.91 + 0.4) * 0.2;
      const shade = Math.round(wave * 18);
      const r = Math.max(40, Math.min(220, 152 + shade));
      const g = Math.max(25, Math.min(180, 102 + Math.round(shade * 0.72)));
      const b = Math.max(15, Math.min(140, 62 + Math.round(shade * 0.45)));
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(0, y, size, 1);
    }

    // Subtle fine longitudinal grain streaks
    ctx.globalAlpha = 0.14;
    for (let i = 0; i < 140; i++) {
      const y = (i * 19) % size;
      const x = (i * 53) % size;
      const len = 36 + (i % 7) * 14;
      ctx.fillStyle = i % 2 === 0 ? '#4a2b16' : '#c99364';
      ctx.fillRect(x, y, len, 1);
      if (x + len > size) {
        ctx.fillRect(0, y, x + len - size, 1);
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 2);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Samples a Float32Array image grid using bilinear interpolation.
 */
function sampleBilinear(
  data: Float32Array,
  srcW: number,
  srcH: number,
  u: number,
  v: number
): number {
  const fx = Math.max(0, Math.min(1, u)) * (srcW - 1);
  const fy = Math.max(0, Math.min(1, v)) * (srcH - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(srcW - 1, x0 + 1);
  const y1 = Math.min(srcH - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;

  const v00 = data[y0 * srcW + x0];
  const v10 = data[y0 * srcW + x1];
  const v01 = data[y1 * srcW + x0];
  const v11 = data[y1 * srcW + x1];

  const top = v00 + (v10 - v00) * tx;
  const bot = v01 + (v11 - v01) * tx;
  return top + (bot - top) * ty;
}

/**
 * Builds a closed solid 3D plaque BufferGeometry:
 * displaced top surface + 4 sharp vertical side skirts + flat 2.0 mm backing bottom.
 */
function buildReliefPlaqueGeometry(
  result: ReliefResult,
  zExaggeration: number
): THREE.BufferGeometry {
  const srcW = result.width;
  const srcH = result.height;
  const W = result.stats.physicalWidthMm;
  const H = result.stats.physicalHeightMm;
  const aspect = srcW / Math.max(1, srcH);

  let segX: number;
  let segY: number;
  if (aspect >= 1) {
    segX = Math.min(MAX_GRID_SEGMENTS, Math.max(16, srcW - 1));
    segY = Math.max(16, Math.round(segX / aspect));
  } else {
    segY = Math.min(MAX_GRID_SEGMENTS, Math.max(16, srcH - 1));
    segX = Math.max(16, Math.round(segY * aspect));
  }

  const cols = segX + 1;
  const rows = segY + 1;
  const topVertCount = rows * cols;
  const skirtBackCount = cols * 2;
  const skirtFrontCount = cols * 2;
  const skirtLeftCount = rows * 2;
  const skirtRightCount = rows * 2;
  const bottomCount = 4;

  const totalVerts =
    topVertCount +
    skirtBackCount +
    skirtFrontCount +
    skirtLeftCount +
    skirtRightCount +
    bottomCount;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  const topHeights = new Float32Array(topVertCount);
  const scratchColor = new THREE.Color();

  const stepX = W / segX;
  const stepZ = H / segY;
  const halfW = W / 2;
  const halfH = H / 2;

  // 1. Top surface positions, UVs, and hypsometric vertex colors
  for (let iy = 0; iy < rows; iy++) {
    const v = iy / segY;
    const pz = -halfH + v * H;
    for (let ix = 0; ix < cols; ix++) {
      const u = ix / segX;
      const px = -halfW + u * W;
      const idx = iy * cols + ix;

      const hMm = sampleBilinear(result.heightMm, srcW, srcH, u, v);
      const hNorm = sampleBilinear(result.heightNormalized, srcW, srcH, u, v);
      const py = hMm * zExaggeration;
      topHeights[idx] = py;

      const p3 = idx * 3;
      positions[p3] = px;
      positions[p3 + 1] = py;
      positions[p3 + 2] = pz;

      const u2 = idx * 2;
      uvs[u2] = u;
      uvs[u2 + 1] = 1 - v;

      const [r, g, b] = sampleTerrainRgb(hNorm);
      scratchColor.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
      colors[p3] = scratchColor.r;
      colors[p3 + 1] = scratchColor.g;
      colors[p3 + 2] = scratchColor.b;
    }
  }

  // Compute smooth analytical central-difference normals on top surface
  for (let iy = 0; iy < rows; iy++) {
    const iyPrev = Math.max(0, iy - 1);
    const iyNext = Math.min(segY, iy + 1);
    const dz = (iyNext - iyPrev) * stepZ || 1;
    for (let ix = 0; ix < cols; ix++) {
      const ixPrev = Math.max(0, ix - 1);
      const ixNext = Math.min(segX, ix + 1);
      const dx = (ixNext - ixPrev) * stepX || 1;

      const dhX = topHeights[iy * cols + ixNext] - topHeights[iy * cols + ixPrev];
      const dhZ = topHeights[iyNext * cols + ix] - topHeights[iyPrev * cols + ix];

      let nx = -dhX / dx;
      let ny = 1;
      let nz = -dhZ / dz;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      const idx3 = (iy * cols + ix) * 3;
      normals[idx3] = nx;
      normals[idx3 + 1] = ny;
      normals[idx3 + 2] = nz;
    }
  }

  // Dark slate color for the machined sides & bottom in Elevation finish
  scratchColor.setRGB(38 / 255, 47 / 255, 60 / 255, THREE.SRGBColorSpace);
  const sideR = scratchColor.r;
  const sideG = scratchColor.g;
  const sideB = scratchColor.b;

  const setVertex = (
    vIdx: number,
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    u: number,
    v: number
  ) => {
    const p3 = vIdx * 3;
    positions[p3] = x;
    positions[p3 + 1] = y;
    positions[p3 + 2] = z;
    normals[p3] = nx;
    normals[p3 + 1] = ny;
    normals[p3 + 2] = nz;
    colors[p3] = sideR;
    colors[p3 + 1] = sideG;
    colors[p3 + 2] = sideB;
    const p2 = vIdx * 2;
    uvs[p2] = u;
    uvs[p2 + 1] = v;
  };

  const indices: number[] = [];

  // Top surface triangles (+Y outward)
  for (let iy = 0; iy < segY; iy++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iy * cols + ix;
      const b = (iy + 1) * cols + ix;
      const c = iy * cols + (ix + 1);
      const d = (iy + 1) * cols + (ix + 1);
      indices.push(a, b, c, b, d, c);
    }
  }

  const botY = -BACKING_THICKNESS_MM;
  let cursor = topVertCount;

  // 2. Back skirt (iy = 0, z = -halfH, normal = (0, 0, -1))
  const backStart = cursor;
  for (let ix = 0; ix < cols; ix++) {
    const u = ix / segX;
    const x = -halfW + u * W;
    const topY = topHeights[ix];
    setVertex(cursor++, x, topY, -halfH, 0, 0, -1, u, 1);
    setVertex(cursor++, x, botY, -halfH, 0, 0, -1, u, 0);
  }
  for (let ix = 0; ix < segX; ix++) {
    const t0 = backStart + ix * 2;
    const b0 = t0 + 1;
    const t1 = t0 + 2;
    const b1 = t0 + 3;
    indices.push(t0, t1, b0, t1, b1, b0);
  }

  // 3. Front skirt (iy = segY, z = +halfH, normal = (0, 0, +1))
  const frontStart = cursor;
  for (let ix = 0; ix < cols; ix++) {
    const u = ix / segX;
    const x = -halfW + u * W;
    const topY = topHeights[segY * cols + ix];
    setVertex(cursor++, x, topY, halfH, 0, 0, 1, u, 1);
    setVertex(cursor++, x, botY, halfH, 0, 0, 1, u, 0);
  }
  for (let ix = 0; ix < segX; ix++) {
    const t0 = frontStart + ix * 2;
    const b0 = t0 + 1;
    const t1 = t0 + 2;
    const b1 = t0 + 3;
    indices.push(t0, b0, t1, t1, b0, b1);
  }

  // 4. Left skirt (ix = 0, x = -halfW, normal = (-1, 0, 0))
  const leftStart = cursor;
  for (let iy = 0; iy < rows; iy++) {
    const v = iy / segY;
    const z = -halfH + v * H;
    const topY = topHeights[iy * cols];
    setVertex(cursor++, -halfW, topY, z, -1, 0, 0, v, 1);
    setVertex(cursor++, -halfW, botY, z, -1, 0, 0, v, 0);
  }
  for (let iy = 0; iy < segY; iy++) {
    const t0 = leftStart + iy * 2;
    const b0 = t0 + 1;
    const t1 = t0 + 2;
    const b1 = t0 + 3;
    indices.push(t0, b0, t1, t1, b0, b1);
  }

  // 5. Right skirt (ix = segX, x = +halfW, normal = (+1, 0, 0))
  const rightStart = cursor;
  for (let iy = 0; iy < rows; iy++) {
    const v = iy / segY;
    const z = -halfH + v * H;
    const topY = topHeights[iy * cols + segX];
    setVertex(cursor++, halfW, topY, z, 1, 0, 0, v, 1);
    setVertex(cursor++, halfW, botY, z, 1, 0, 0, v, 0);
  }
  for (let iy = 0; iy < segY; iy++) {
    const t0 = rightStart + iy * 2;
    const b0 = t0 + 1;
    const t1 = t0 + 2;
    const b1 = t0 + 3;
    indices.push(t0, t1, b0, t1, b1, b0);
  }

  // 6. Flat bottom base (normal = (0, -1, 0))
  const botStart = cursor;
  setVertex(cursor++, -halfW, botY, halfH, 0, -1, 0, 0, 0); // bl
  setVertex(cursor++, halfW, botY, halfH, 0, -1, 0, 1, 0); // br
  setVertex(cursor++, -halfW, botY, -halfH, 0, -1, 0, 0, 1); // tl
  setVertex(cursor++, halfW, botY, -halfH, 0, -1, 0, 1, 1); // tr
  indices.push(
    botStart,
    botStart + 2,
    botStart + 1,
    botStart + 2,
    botStart + 3,
    botStart + 1
  );

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  return geometry;
}

function configureMaterial(
  material: THREE.MeshStandardMaterial,
  finish: MaterialFinish,
  woodTexture: THREE.CanvasTexture | null
) {
  material.map = null;
  material.vertexColors = false;

  switch (finish) {
    case 'clay':
      material.color.setHex(0xcfc2b4);
      material.roughness = 0.82;
      material.metalness = 0.04;
      break;
    case 'aluminum':
      material.color.setHex(0xcad5e0);
      material.roughness = 0.28;
      material.metalness = 0.86;
      break;
    case 'wood':
      material.color.setHex(0xffffff);
      material.map = woodTexture;
      material.roughness = 0.65;
      material.metalness = 0.03;
      break;
    case 'elevation':
      material.color.setHex(0xffffff);
      material.vertexColors = true;
      material.roughness = 0.56;
      material.metalness = 0.06;
      break;
  }

  material.needsUpdate = true;
}

export function ReliefViewer3D({ result, isProcessing = false }: ReliefViewer3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [zScale, setZScale] = useState<ZScaleOption>(1);
  const [finish, setFinish] = useState<MaterialFinish>('clay');
  const [lightAngleDeg, setLightAngleDeg] = useState<number>(35);
  const [webglError, setWebglError] = useState<string | null>(null);

  // Refs to Three.js scene objects
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const meshRef = useRef<THREE.Mesh | null>(null);
  const shadowPlaneRef = useRef<THREE.Mesh | null>(null);
  const materialRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const woodTextureRef = useRef<THREE.CanvasTexture | null>(null);
  const keyLightRef = useRef<THREE.DirectionalLight | null>(null);
  const lastFittedDimsRef = useRef<string | null>(null);

  const resetCamera = useCallback(() => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;

    const W = result?.stats.physicalWidthMm ?? 100;
    const H = result?.stats.physicalHeightMm ?? 75;
    const maxDim = Math.max(W, H, 20);
    const maxZ = (result?.stats.effectiveMaxHeightMm ?? 2) * zScale;

    camera.near = Math.max(0.05, maxDim * 0.005);
    camera.far = Math.max(500, maxDim * 40);
    camera.updateProjectionMatrix();

    camera.position.set(0, maxDim * 0.88 + maxZ * 0.5, maxDim * 0.92);
    controls.target.set(0, Math.min(maxZ * 0.3, maxDim * 0.12), 0);
    controls.minDistance = maxDim * 0.25;
    controls.maxDistance = maxDim * 5.5;
    controls.update();
  }, [result, zScale]);

  // Initialize Three.js WebGL context once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      setWebglError(
        err instanceof Error ? err.message : 'Unable to initialize WebGL context.'
      );
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 640, container.clientHeight || 480);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0d1117);
    sceneRef.current = scene;

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 480;
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.5, 4000);
    camera.position.set(0, 90, 95);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.target.set(0, 0, 0);
    controls.update();
    controlsRef.current = controls;

    // Studio lighting rig: soft ambient + cool sky/ground hemi + raking key directional + subtle cool rim
    const ambient = new THREE.AmbientLight(0xdbeafe, 0.28);
    scene.add(ambient);

    const hemi = new THREE.HemisphereLight(0xe2e8f0, 0x1e293b, 0.48);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff5e8, 2.15);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);
    keyLightRef.current = keyLight;

    const rimLight = new THREE.DirectionalLight(0x67e8f9, 0.45);
    rimLight.position.set(-90, 65, -90);
    scene.add(rimLight);

    const woodTex = createWoodGrainTexture();
    woodTextureRef.current = woodTex;

    const material = new THREE.MeshStandardMaterial();
    configureMaterial(material, 'clay', woodTex);
    materialRef.current = material;

    const plaqueMesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    plaqueMesh.castShadow = true;
    plaqueMesh.receiveShadow = true;
    plaqueMesh.visible = false;
    scene.add(plaqueMesh);
    meshRef.current = plaqueMesh;

    const shadowPlaneGeo = new THREE.PlaneGeometry(1, 1);
    shadowPlaneGeo.rotateX(-Math.PI / 2);
    const shadowPlaneMat = new THREE.ShadowMaterial({ opacity: 0.36 });
    const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
    shadowPlane.position.y = -BACKING_THICKNESS_MM - 0.05;
    shadowPlane.receiveShadow = true;
    shadowPlane.visible = false;
    scene.add(shadowPlane);
    shadowPlaneRef.current = shadowPlane;

    // Resize observer
    const resizeObserver = new ResizeObserver(() => {
      if (!containerRef.current || !rendererRef.current || !cameraRef.current) return;
      const w = Math.max(1, containerRef.current.clientWidth);
      const h = Math.max(1, containerRef.current.clientHeight);
      cameraRef.current.aspect = w / h;
      cameraRef.current.updateProjectionMatrix();
      rendererRef.current.setSize(w, h);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.dispose();
      plaqueMesh.geometry.dispose();
      material.dispose();
      woodTex.dispose();
      shadowPlaneGeo.dispose();
      shadowPlaneMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      meshRef.current = null;
      materialRef.current = null;
      woodTextureRef.current = null;
      keyLightRef.current = null;
      shadowPlaneRef.current = null;
    };
  }, []);

  // Update plaque geometry when result or zScale changes
  useEffect(() => {
    const mesh = meshRef.current;
    const shadowPlane = shadowPlaneRef.current;
    const keyLight = keyLightRef.current;
    if (!mesh || !shadowPlane) return;

    if (!result) {
      mesh.visible = false;
      shadowPlane.visible = false;
      return;
    }

    const nextGeo = buildReliefPlaqueGeometry(result, zScale);
    const prevGeo = mesh.geometry;
    mesh.geometry = nextGeo;
    mesh.visible = true;
    prevGeo.dispose();

    const maxDim = Math.max(
      result.stats.physicalWidthMm,
      result.stats.physicalHeightMm,
      20
    );
    shadowPlane.scale.set(maxDim * 3.5, 1, maxDim * 3.5);
    shadowPlane.visible = true;

    if (keyLight) {
      const cam = keyLight.shadow.camera;
      const extent = maxDim * 0.78;
      cam.left = -extent;
      cam.right = extent;
      cam.top = extent;
      cam.bottom = -extent;
      cam.near = 1;
      cam.far = maxDim * 5;
      cam.updateProjectionMatrix();
    }

    const dimSignature = `${result.stats.physicalWidthMm.toFixed(2)}x${result.stats.physicalHeightMm.toFixed(2)}`;
    if (lastFittedDimsRef.current !== dimSignature) {
      lastFittedDimsRef.current = dimSignature;
      resetCamera();
    }
  }, [result, zScale, resetCamera]);

  // Update material finish
  useEffect(() => {
    const material = materialRef.current;
    if (!material) return;
    configureMaterial(material, finish, woodTextureRef.current);
  }, [finish]);

  // Update raking directional light position from azimuth angle
  useEffect(() => {
    const keyLight = keyLightRef.current;
    if (!keyLight) return;

    const maxDim = Math.max(
      result?.stats.physicalWidthMm ?? 100,
      result?.stats.physicalHeightMm ?? 75,
      20
    );
    const radius = maxDim * 1.45;
    const elevRad = THREE.MathUtils.degToRad(30); // low 30° raking elevation
    const azimRad = THREE.MathUtils.degToRad(lightAngleDeg);

    const horiz = Math.cos(elevRad) * radius;
    keyLight.position.set(
      Math.cos(azimRad) * horiz,
      Math.sin(elevRad) * radius,
      Math.sin(azimRad) * horiz
    );
  }, [lightAngleDeg, result]);

  const effectiveMaxZ = result ? result.stats.effectiveMaxHeightMm : 2.0;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0d1117]">
      {/* WebGL Canvas mount target */}
      <div ref={containerRef} className="h-full w-full touch-none" />

      {/* Graceful WebGL Fallback */}
      {webglError && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#0d1117] p-6">
          <div className="max-w-md rounded-xl border border-amber-500/40 bg-slate-900/90 p-5 text-center shadow-2xl">
            <AlertTriangle className="mx-auto h-8 w-8 text-amber-400" />
            <h3 className="mt-3 text-sm font-semibold text-slate-100">
              3D WebGL Preview Unavailable
            </h3>
            <p className="mt-1.5 text-xs text-slate-400">
              WebGL failed to initialize in this browser context ({webglError}). You can
              still inspect and export your full height map in the 2D Height Map or Split
              Compare tabs.
            </p>
          </div>
        </div>
      )}

      {/* Empty state when no image is loaded */}
      {!webglError && !result && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
          <div className="rounded-xl border border-slate-800 bg-slate-900/75 px-6 py-5 text-center backdrop-blur-md">
            <Box className="mx-auto h-7 w-7 text-cyan-400/80" />
            <p className="mt-2 text-sm font-medium text-slate-200">
              3D Relief Preview Ready
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Drop a photo or choose a sample image to generate the 3D plaque.
            </p>
          </div>
        </div>
      )}

      {/* Processing indicator */}
      {isProcessing && (
        <div className="pointer-events-none absolute top-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border border-cyan-500/40 bg-slate-950/90 px-3 py-1 text-xs text-cyan-300 shadow-lg backdrop-blur-md">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>Updating 3D relief…</span>
        </div>
      )}

      {/* Top-Left HUD: Z-Scale Selector */}
      <div className="absolute top-2 left-2 sm:top-3 sm:left-3 z-10 flex flex-col gap-1 rounded-xl border border-slate-800/90 bg-slate-950/80 p-1.5 sm:p-2 backdrop-blur-md shadow-lg">
        <div className="flex items-center justify-between gap-2 px-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Z-Scale
          </span>
          <span className="text-[10px] text-cyan-300 font-mono-num">
            {(effectiveMaxZ * zScale).toFixed(2)} mm
          </span>
        </div>
        <div className="inline-flex rounded-lg border border-slate-800 bg-slate-900/90 p-0.5">
          {Z_SCALE_OPTIONS.map((scaleOpt) => {
            const active = zScale === scaleOpt;
            return (
              <button
                key={scaleOpt}
                type="button"
                onClick={() => setZScale(scaleOpt)}
                className={`rounded-md px-1.5 sm:px-2.5 py-1 text-[11px] sm:text-xs font-medium transition-colors font-mono-num ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
              >
                {scaleOpt}x
                {scaleOpt === 1 ? (
                  <span className="hidden sm:inline"> (True)</span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {/* Top-Right HUD: Material Finish Selector */}
      <div className="absolute top-2 right-2 sm:top-3 sm:right-3 z-10 flex flex-col gap-1 rounded-xl border border-slate-800/90 bg-slate-950/80 p-1.5 sm:p-2 backdrop-blur-md shadow-lg max-w-[calc(100%-10.5rem)] sm:max-w-none">
        <span className="hidden sm:block px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          Material Finish
        </span>
        <div className="inline-flex flex-wrap rounded-lg border border-slate-800 bg-slate-900/90 p-0.5">
          {MATERIAL_OPTIONS.map((opt) => {
            const active = finish === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFinish(opt.id)}
                className={`rounded-md px-1.5 sm:px-2.5 py-1 text-[11px] sm:text-xs font-medium transition-colors ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom-Left HUD: Physical Dimensions Badge & Controls Hint */}
      <div className="pointer-events-none absolute bottom-2 left-2 sm:bottom-3 sm:left-3 z-10 flex flex-col gap-1 rounded-xl border border-slate-800/90 bg-slate-950/80 px-2 sm:px-3 py-1.5 sm:py-2 backdrop-blur-md shadow-lg">
        {result ? (
          <div className="text-[11px] sm:text-xs font-medium text-slate-200 font-mono-num">
            {result.stats.physicalWidthMm.toFixed(1)} ×{' '}
            {result.stats.physicalHeightMm.toFixed(1)} mm
            <span className="mx-1 sm:mx-1.5 text-slate-600">·</span>
            <span className="text-cyan-300">
              Max Z {result.stats.effectiveMaxHeightMm.toFixed(2)} mm ({zScale}×)
            </span>
          </div>
        ) : (
          <div className="text-[11px] sm:text-xs font-medium text-slate-400 font-mono-num">
            2.0 mm backing base
          </div>
        )}
        <div className="hidden md:block text-[11px] text-slate-400">
          Drag: Orbit · Right-drag: Pan · Scroll: Zoom
        </div>
      </div>

      {/* Bottom-Right HUD: Raking Light Angle & Reset Camera */}
      <div className="absolute bottom-2 right-2 sm:bottom-3 sm:right-3 z-10 flex items-center gap-2 sm:gap-3 rounded-xl border border-slate-800/90 bg-slate-950/80 px-2 sm:px-3 py-1.5 sm:py-2 backdrop-blur-md shadow-lg">
        <label className="flex items-center gap-1.5 sm:gap-2 text-xs text-slate-300">
          <Sun className="h-3.5 w-3.5 text-amber-300 shrink-0" />
          <span className="hidden sm:inline text-[11px] text-slate-400">
            Raking Light
          </span>
          <input
            type="range"
            min={0}
            max={360}
            step={1}
            value={lightAngleDeg}
            onChange={(e) => setLightAngleDeg(Number(e.target.value))}
            aria-label="Raking Light Angle"
            className="w-16 sm:w-24"
          />
          <span className="w-8 sm:w-9 text-right text-[11px] text-cyan-300 font-mono-num">
            {lightAngleDeg}°
          </span>
        </label>

        <div className="h-4 w-px bg-slate-800" />

        <button
          type="button"
          onClick={resetCamera}
          aria-label="Reset Camera"
          title="Reset Camera"
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900 px-2 sm:px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-500/50 hover:text-cyan-300"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Reset Camera</span>
        </button>
      </div>
    </div>
  );
}

export type SampleImageId =
  | 'mountain-ridge'
  | 'botanical-medallion'
  | 'classical-arch';

export interface SampleImageBuffer {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

export interface SampleImage {
  id: SampleImageId;
  label: string;
  description: string;
  generateRgba: (width?: number, height?: number) => SampleImageBuffer;
}

function createBufferFallback(
  id: SampleImageId,
  width: number,
  height: number
): SampleImageBuffer {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const cx = width * 0.5;
  const cy = height * 0.5;
  const minDim = Math.min(width, height);

  for (let y = 0; y < height; y++) {
    const ny = y / height;
    for (let x = 0; x < width; x++) {
      const nx = x / width;
      const idx = (y * width + x) * 4;
      let r = 20;
      let g = 26;
      let b = 34;

      if (id === 'mountain-ridge') {
        const ridge1 = 0.42 - 0.22 * Math.exp(-Math.pow((nx - 0.38) * 4.2, 2)) - 0.16 * Math.exp(-Math.pow((nx - 0.72) * 5, 2));
        const ridge2 = 0.62 - 0.18 * Math.exp(-Math.pow((nx - 0.55) * 3.5, 2));
        if (ny < ridge1) {
          r = Math.round(45 + 90 * ny);
          g = Math.round(70 + 85 * ny);
          b = Math.round(120 + 60 * (1 - ny));
        } else if (ny < ridge2) {
          const sun = Math.max(0, 1 - (ny - ridge1) * 5) * (0.65 + 0.35 * (1 - nx));
          r = Math.round(90 + 150 * sun);
          g = Math.round(100 + 145 * sun);
          b = Math.round(118 + 130 * sun);
        } else {
          const slope = Math.max(0, 1 - (ny - ridge2) * 2.5);
          r = Math.round(28 + 65 * slope);
          g = Math.round(38 + 70 * slope);
          b = Math.round(44 + 60 * slope);
        }
      } else if (id === 'botanical-medallion') {
        const dx = (x - cx) / (minDim * 0.42);
        const dy = (y - cy) / (minDim * 0.42);
        const dist = Math.sqrt(dx * dx + dy * dy);
        const angle = Math.atan2(dy, dx);
        const petals = Math.abs(Math.cos(angle * 6));
        const inFlower = dist < 0.85 * (0.55 + 0.45 * petals);
        if (inFlower) {
          const shade = Math.max(0.15, 1 - dist * 0.75) * (0.65 + 0.35 * petals);
          r = Math.round(80 + 165 * shade);
          g = Math.round(75 + 155 * shade);
          b = Math.round(68 + 140 * shade);
        } else if (dist > 0.9 && dist < 1.0) {
          r = 125;
          g = 135;
          b = 148;
        } else {
          r = 18;
          g = 22;
          b = 29;
        }
      } else {
        const inLeftCol = nx > 0.22 && nx < 0.32 && ny > 0.32 && ny < 0.86;
        const inRightCol = nx > 0.68 && nx < 0.78 && ny > 0.32 && ny < 0.86;
        const archDx = (nx - 0.5) / 0.23;
        const archDy = (ny - 0.34) / 0.22;
        const archDist = Math.sqrt(archDx * archDx + archDy * archDy);
        if (inLeftCol || inRightCol) {
          const localX = inLeftCol ? (nx - 0.22) / 0.1 : (nx - 0.68) / 0.1;
          const cyl = Math.sin(localX * Math.PI);
          r = Math.round(90 + 145 * cyl);
          g = Math.round(86 + 140 * cyl);
          b = Math.round(80 + 132 * cyl);
        } else if (ny <= 0.34 && archDist >= 0.72 && archDist <= 1.05) {
          r = 215;
          g = 205;
          b = 190;
        } else if (ny >= 0.86 && ny < 0.94 && nx > 0.15 && nx < 0.85) {
          r = 165;
          g = 160;
          b = 152;
        } else {
          r = 22;
          g = 26;
          b = 34;
        }
      }

      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = 255;
    }
  }

  return { width, height, rgba };
}

function drawMountainRidge(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): void {
  // Subtle alpine dusk gradient
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.65);
  sky.addColorStop(0, '#162030');
  sky.addColorStop(0.55, '#2b3e57');
  sky.addColorStop(1, '#5d6b7c');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Soft atmospheric sun glow behind main peak
  const sun = ctx.createRadialGradient(w * 0.36, h * 0.28, w * 0.02, w * 0.36, h * 0.28, w * 0.38);
  sun.addColorStop(0, 'rgba(255, 224, 178, 0.55)');
  sun.addColorStop(0.5, 'rgba(232, 180, 138, 0.18)');
  sun.addColorStop(1, 'rgba(40, 56, 78, 0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, w, h);

  // Distant mountain range
  ctx.beginPath();
  ctx.moveTo(0, h * 0.62);
  const farPts: [number, number][] = [
    [0.08, 0.48],
    [0.2, 0.36],
    [0.32, 0.44],
    [0.48, 0.3],
    [0.62, 0.41],
    [0.77, 0.27],
    [0.9, 0.39],
    [1.0, 0.47],
  ];
  for (const [px, py] of farPts) {
    ctx.lineTo(w * px, h * py);
  }
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  const farGrad = ctx.createLinearGradient(0, h * 0.26, 0, h * 0.72);
  farGrad.addColorStop(0, '#9eb2c7');
  farGrad.addColorStop(1, '#3b4a5e');
  ctx.fillStyle = farGrad;
  ctx.fill();

  // Main sunlit alpine massif (left-lit facets vs shadowed right facets)
  const peaks: { peakX: number; peakY: number; leftX: number; rightX: number; baseY: number }[] = [
    { peakX: 0.37, peakY: 0.18, leftX: 0.02, rightX: 0.72, baseY: 0.78 },
    { peakX: 0.68, peakY: 0.25, leftX: 0.42, rightX: 0.98, baseY: 0.8 },
    { peakX: 0.16, peakY: 0.34, leftX: -0.05, rightX: 0.42, baseY: 0.82 },
  ];

  for (const p of peaks) {
    // Sunlit left face
    ctx.beginPath();
    ctx.moveTo(w * p.leftX, h * p.baseY);
    ctx.lineTo(w * p.peakX, h * p.peakY);
    ctx.lineTo(w * (p.peakX + 0.03), h * p.baseY);
    ctx.closePath();
    const litGrad = ctx.createLinearGradient(w * p.peakX, h * p.peakY, w * p.leftX, h * p.baseY);
    litGrad.addColorStop(0, '#f8fafc');
    litGrad.addColorStop(0.35, '#dbe6f0');
    litGrad.addColorStop(1, '#64768a');
    ctx.fillStyle = litGrad;
    ctx.fill();

    // Shadowed right face
    ctx.beginPath();
    ctx.moveTo(w * p.peakX, h * p.peakY);
    ctx.lineTo(w * p.rightX, h * p.baseY);
    ctx.lineTo(w * (p.peakX + 0.03), h * p.baseY);
    ctx.closePath();
    const shadGrad = ctx.createLinearGradient(w * p.peakX, h * p.peakY, w * p.rightX, h * p.baseY);
    shadGrad.addColorStop(0, '#9fb1c4');
    shadGrad.addColorStop(0.35, '#47576b');
    shadGrad.addColorStop(1, '#202938');
    ctx.fillStyle = shadGrad;
    ctx.fill();
  }

  // Midground foothills
  ctx.beginPath();
  ctx.moveTo(0, h * 0.74);
  ctx.quadraticCurveTo(w * 0.24, h * 0.58, w * 0.5, h * 0.72);
  ctx.quadraticCurveTo(w * 0.76, h * 0.62, w, h * 0.74);
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  const hillGrad = ctx.createLinearGradient(0, h * 0.62, 0, h);
  hillGrad.addColorStop(0, '#5a6b78');
  hillGrad.addColorStop(1, '#1a232e');
  ctx.fillStyle = hillGrad;
  ctx.fill();

  // Foreground valley & ridge lip
  ctx.beginPath();
  ctx.moveTo(0, h * 0.85);
  ctx.quadraticCurveTo(w * 0.35, h * 0.77, w * 0.68, h * 0.86);
  ctx.quadraticCurveTo(w * 0.88, h * 0.9, w, h * 0.83);
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fillStyle = '#151c24';
  ctx.fill();
}

function drawBotanicalMedallion(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): void {
  const cx = w * 0.5;
  const cy = h * 0.5;
  const r = Math.min(w, h) * 0.42;

  // Dark slate backdrop
  const bg = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, Math.max(w, h) * 0.7);
  bg.addColorStop(0, '#1f2733');
  bg.addColorStop(1, '#0b0e14');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Outer carved medallion ring
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.96, 0, Math.PI * 2);
  ctx.strokeStyle = '#6f7f93';
  ctx.lineWidth = r * 0.08;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.98, 0, Math.PI * 2);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = r * 0.025;
  ctx.stroke();

  // Inner dark recess
  const recess = ctx.createRadialGradient(cx, cy, r * 0.08, cx, cy, r * 0.9);
  recess.addColorStop(0, '#333f4f');
  recess.addColorStop(1, '#131820');
  ctx.fillStyle = recess;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.88, 0, Math.PI * 2);
  ctx.fill();

  // Outer botanical leaves (12 leaves)
  const drawPetalRing = (
    count: number,
    length: number,
    widthFactor: number,
    angleOffset: number,
    tipColor: string,
    baseColor: string
  ) => {
    for (let i = 0; i < count; i++) {
      const theta = angleOffset + (i / count) * Math.PI * 2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(theta);

      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(
        length * 0.35,
        -length * widthFactor,
        length * 0.78,
        -length * widthFactor * 0.65,
        length,
        0
      );
      ctx.bezierCurveTo(
        length * 0.78,
        length * widthFactor * 0.65,
        length * 0.35,
        length * widthFactor,
        0,
        0
      );
      ctx.closePath();

      const grad = ctx.createLinearGradient(0, -length * widthFactor * 0.5, length, length * widthFactor * 0.4);
      grad.addColorStop(0, baseColor);
      grad.addColorStop(0.55, tipColor);
      grad.addColorStop(1, baseColor);
      ctx.fillStyle = grad;
      ctx.fill();

      // Central leaf vein highlight
      ctx.beginPath();
      ctx.moveTo(length * 0.12, 0);
      ctx.lineTo(length * 0.88, 0);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
      ctx.lineWidth = Math.max(1.2, r * 0.012);
      ctx.stroke();

      ctx.restore();
    }
  };

  drawPetalRing(12, r * 0.82, 0.24, 0, '#9fb3c8', '#3c4959');
  drawPetalRing(10, r * 0.64, 0.27, Math.PI / 10, '#dce5ef', '#5d6e82');
  drawPetalRing(8, r * 0.44, 0.3, Math.PI / 8, '#f8fafc', '#8293a6');

  // Sculpted center dome
  const centerGrad = ctx.createRadialGradient(
    cx - r * 0.04,
    cy - r * 0.04,
    r * 0.02,
    cx,
    cy,
    r * 0.18
  );
  centerGrad.addColorStop(0, '#ffffff');
  centerGrad.addColorStop(0.6, '#d9d3c3');
  centerGrad.addColorStop(1, '#5b5850');
  ctx.fillStyle = centerGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.17, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawClassicalArch(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): void {
  // Deep shadow background
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#0f1319');
  bg.addColorStop(1, '#1a2029');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const cx = w * 0.5;
  const archRadius = Math.min(w, h) * 0.26;
  const archCenterY = h * 0.39;
  const colWidth = archRadius * 0.34;
  const colTop = archCenterY;
  const colBottom = h * 0.83;

  // Recessed coffered arch interior
  const innerGrad = ctx.createRadialGradient(cx, archCenterY, archRadius * 0.1, cx, archCenterY, archRadius * 1.1);
  innerGrad.addColorStop(0, '#414c5c');
  innerGrad.addColorStop(1, '#141920');
  ctx.fillStyle = innerGrad;
  ctx.beginPath();
  ctx.arc(cx, archCenterY, archRadius * 0.92, Math.PI, 0, false);
  ctx.lineTo(cx + archRadius * 0.92, colBottom);
  ctx.lineTo(cx - archRadius * 0.92, colBottom);
  ctx.closePath();
  ctx.fill();

  // Semicircular arch ring (voussoirs)
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, archCenterY, archRadius * 1.05, Math.PI, 0, false);
  ctx.strokeStyle = '#cbd2da';
  ctx.lineWidth = archRadius * 0.24;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, archCenterY, archRadius * 1.09, Math.PI, 0, false);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = archRadius * 0.06;
  ctx.stroke();

  // Radial stone joints + keystone
  for (let i = 1; i < 9; i++) {
    const a = Math.PI + (i / 9) * Math.PI;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * archRadius * 0.92, archCenterY + Math.sin(a) * archRadius * 0.92);
    ctx.lineTo(cx + Math.cos(a) * archRadius * 1.18, archCenterY + Math.sin(a) * archRadius * 1.18);
    ctx.strokeStyle = 'rgba(20, 25, 34, 0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Pediment / entablature cornice
  const entTop = archCenterY - archRadius * 1.38;
  const entWidth = archRadius * 2.85;
  const entGrad = ctx.createLinearGradient(0, entTop, 0, entTop + archRadius * 0.28);
  entGrad.addColorStop(0, '#f1f5f9');
  entGrad.addColorStop(0.5, '#cbd5e1');
  entGrad.addColorStop(1, '#64748b');
  ctx.fillStyle = entGrad;
  ctx.fillRect(cx - entWidth * 0.5, entTop, entWidth, archRadius * 0.22);

  // Triangular pediment
  ctx.beginPath();
  ctx.moveTo(cx - entWidth * 0.52, entTop);
  ctx.lineTo(cx, entTop - archRadius * 0.45);
  ctx.lineTo(cx + entWidth * 0.52, entTop);
  ctx.closePath();
  const pedGrad = ctx.createLinearGradient(cx - entWidth * 0.3, entTop - archRadius * 0.4, cx + entWidth * 0.3, entTop);
  pedGrad.addColorStop(0, '#f8fafc');
  pedGrad.addColorStop(1, '#7a8899');
  ctx.fillStyle = pedGrad;
  ctx.fill();

  // Fluted cylindrical columns (left & right)
  const drawColumn = (centerX: number) => {
    const left = centerX - colWidth * 0.5;
    const cylGrad = ctx.createLinearGradient(left, 0, left + colWidth, 0);
    cylGrad.addColorStop(0, '#475569');
    cylGrad.addColorStop(0.28, '#f1f5f9');
    cylGrad.addColorStop(0.52, '#ffffff');
    cylGrad.addColorStop(0.82, '#94a3b8');
    cylGrad.addColorStop(1, '#334155');
    ctx.fillStyle = cylGrad;
    ctx.fillRect(left, colTop, colWidth, colBottom - colTop);

    // Subtle vertical fluting
    const flutes = 5;
    for (let f = 1; f < flutes; f++) {
      const fx = left + (colWidth * f) / flutes;
      ctx.beginPath();
      ctx.moveTo(fx, colTop + 6);
      ctx.lineTo(fx, colBottom - 6);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.28)';
      ctx.lineWidth = Math.max(1.5, colWidth * 0.05);
      ctx.stroke();
    }

    // Capital & base plinth
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(left - colWidth * 0.16, colTop - colWidth * 0.22, colWidth * 1.32, colWidth * 0.24);
    ctx.fillRect(left - colWidth * 0.18, colBottom - colWidth * 0.12, colWidth * 1.36, colWidth * 0.24);
  };

  drawColumn(cx - archRadius * 1.05);
  drawColumn(cx + archRadius * 1.05);

  // Stepped stone stylobate base
  const stepGrad = ctx.createLinearGradient(0, colBottom, 0, h * 0.94);
  stepGrad.addColorStop(0, '#e2e8f0');
  stepGrad.addColorStop(0.5, '#94a3b8');
  stepGrad.addColorStop(1, '#475569');
  ctx.fillStyle = stepGrad;
  ctx.fillRect(cx - entWidth * 0.48, colBottom + colWidth * 0.12, entWidth * 0.96, h * 0.045);
  ctx.fillRect(cx - entWidth * 0.54, colBottom + colWidth * 0.12 + h * 0.045, entWidth * 1.08, h * 0.055);
  ctx.restore();
}

function renderSampleToCanvas(
  id: SampleImageId,
  width = 640,
  height = 440
): SampleImageBuffer {
  const w = Math.max(16, Math.floor(width));
  const h = Math.max(16, Math.floor(height));

  if (typeof document === 'undefined') {
    return createBufferFallback(id, w, h);
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return createBufferFallback(id, w, h);
  }

  if (id === 'mountain-ridge') {
    drawMountainRidge(ctx, w, h);
  } else if (id === 'botanical-medallion') {
    drawBotanicalMedallion(ctx, w, h);
  } else {
    drawClassicalArch(ctx, w, h);
  }

  const imageData = ctx.getImageData(0, 0, w, h);
  return {
    width: w,
    height: h,
    rgba: new Uint8ClampedArray(imageData.data),
  };
}

export const SAMPLE_IMAGES: SampleImage[] = [
  {
    id: 'mountain-ridge',
    label: 'Mountain Ridge',
    description: 'Sunlit alpine peaks & carved valley',
    generateRgba: (width = 640, height = 440) =>
      renderSampleToCanvas('mountain-ridge', width, height),
  },
  {
    id: 'botanical-medallion',
    label: 'Botanical',
    description: 'Layered lotus & leaf medallion on slate',
    generateRgba: (width = 640, height = 440) =>
      renderSampleToCanvas('botanical-medallion', width, height),
  },
  {
    id: 'classical-arch',
    label: 'Classical Arch',
    description: 'Sculpted columns, dome & pediment relief',
    generateRgba: (width = 640, height = 440) =>
      renderSampleToCanvas('classical-arch', width, height),
  },
];

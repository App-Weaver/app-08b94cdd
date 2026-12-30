import { mulberry32, type SurfaceTheme } from "./game-data";

export const SURFACE_WIDTH = 360;
export const SURFACE_HEIGHT = 480;

export function renderCleanSurface(
  ctx: CanvasRenderingContext2D,
  theme: SurfaceTheme,
  seed: number,
): void {
  const w = SURFACE_WIDTH;
  const h = SURFACE_HEIGHT;
  const rng = mulberry32(seed + 17);

  ctx.save();
  ctx.clearRect(0, 0, w, h);

  switch (theme) {
    case "patio":
      drawPatio(ctx, w, h, rng);
      break;
    case "diner":
      drawDiner(ctx, w, h);
      break;
    case "bench":
      drawBench(ctx, w, h, rng);
      break;
    case "skate":
      drawSkate(ctx, w, h);
      break;
    case "bakery":
      drawBakery(ctx, w, h, rng);
      break;
    case "clock":
      drawClock(ctx, w, h);
      break;
    case "greenhouse":
      drawGreenhouse(ctx, w, h, rng);
      break;
    case "carousel":
      drawCarousel(ctx, w, h);
      break;
  }

  // Subtle top-left sunlight sheen across clean surface
  const sheen = ctx.createLinearGradient(0, 0, w, h);
  sheen.addColorStop(0, "rgba(255,255,255,0.16)");
  sheen.addColorStop(0.5, "rgba(255,255,255,0.02)");
  sheen.addColorStop(1, "rgba(15,23,42,0.08)");
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

function drawPatio(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  rng: () => number,
) {
  // Mortar bed
  ctx.fillStyle = "#D6CBB8";
  ctx.fillRect(0, 0, w, h);

  const stoneColors = ["#F3E5CE", "#ECD8B9", "#E8D1B0", "#F5E9D6", "#E2C9A6"];
  const rows = 8;
  const rowH = h / rows;

  for (let r = 0; r < rows; r++) {
    let x = r % 2 === 0 ? 4 : -28;
    while (x < w) {
      const tileW = 64 + Math.floor(rng() * 34);
      const color = stoneColors[Math.floor(rng() * stoneColors.length)]!;
      ctx.fillStyle = color;
      roundRect(ctx, x + 3, r * rowH + 3, tileW - 6, rowH - 6, 8);
      ctx.fill();

      ctx.strokeStyle = "rgba(255,255,255,0.55)";
      ctx.lineWidth = 1.5;
      roundRect(ctx, x + 4.5, r * rowH + 4.5, tileW - 9, rowH - 9, 7);
      ctx.stroke();
      x += tileW;
    }
  }

  // Sunburst terracotta center medallion
  const cx = w / 2;
  const cy = h / 2;
  ctx.fillStyle = "#F8FAFC";
  ctx.beginPath();
  ctx.arc(cx, cy, 74, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#C26D44";
  ctx.lineWidth = 8;
  ctx.stroke();

  for (let i = 0; i < 12; i++) {
    const angle = (i * Math.PI) / 6;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.fillStyle = i % 2 === 0 ? "#EA580C" : "#F59E0B";
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(11, -56);
    ctx.lineTo(-11, -56);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  ctx.fillStyle = "#16A34A";
  ctx.beginPath();
  ctx.arc(cx, cy, 24, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#FEF3C7";
  ctx.beginPath();
  ctx.arc(cx, cy, 12, 0, Math.PI * 2);
  ctx.fill();

  // Corner terracotta planters with lush leaves
  const corners = [
    [28, 28],
    [w - 28, 28],
    [28, h - 28],
    [w - 28, h - 28],
  ];
  for (const [px, py] of corners) {
    ctx.fillStyle = "#C25934";
    ctx.beginPath();
    ctx.arc(px!, py!, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#15803D";
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5;
      ctx.beginPath();
      ctx.ellipse(
        px! + Math.cos(a) * 10,
        py! + Math.sin(a) * 10,
        10,
        5,
        a,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  }
}

function drawDiner(ctx: CanvasRenderingContext2D, w: number, h: number) {
  // Retro turquoise enamel background
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#06B6D4");
  bg.addColorStop(1, "#0891B2");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Checkered top & bottom borders
  const sq = 20;
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < Math.ceil(w / sq); col++) {
      const isWhite = (row + col) % 2 === 0;
      ctx.fillStyle = isWhite ? "#FFFFFF" : "#0F172A";
      ctx.fillRect(col * sq, row * sq, sq, sq);
      ctx.fillRect(col * sq, h - (row + 1) * sq, sq, sq);
    }
  }

  // Chrome double frame
  ctx.strokeStyle = "#E2E8F0";
  ctx.lineWidth = 10;
  roundRect(ctx, 20, 56, w - 40, h - 112, 24);
  ctx.stroke();

  ctx.strokeStyle = "#F43F5E";
  ctx.lineWidth = 4;
  roundRect(ctx, 32, 68, w - 64, h - 136, 18);
  ctx.stroke();

  // Cream center sign oval
  ctx.fillStyle = "#FFFBEB";
  ctx.beginPath();
  ctx.ellipse(w / 2, h / 2, 132, 128, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#F59E0B";
  ctx.lineWidth = 6;
  ctx.stroke();

  // Retro badge typography
  ctx.fillStyle = "#E11D48";
  ctx.font = "900 44px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("SAL'S", w / 2, h / 2 - 26);

  ctx.fillStyle = "#0F172A";
  ctx.font = "800 32px system-ui, sans-serif";
  ctx.fillText("DINER", w / 2, h / 2 + 18);

  ctx.fillStyle = "#0284C7";
  ctx.font = "700 14px system-ui, sans-serif";
  ctx.fillText("OPEN 24 HRS · EST 1958", w / 2, h / 2 + 56);

  // Decorative chrome stars
  drawStar(ctx, w / 2, h / 2 - 82, 5, 16, 7, "#F59E0B");
  drawStar(ctx, 64, 110, 5, 12, 5, "#FEF08A");
  drawStar(ctx, w - 64, 110, 5, 12, 5, "#FEF08A");
  drawStar(ctx, 64, h - 110, 5, 12, 5, "#FEF08A");
  drawStar(ctx, w - 64, h - 110, 5, 12, 5, "#FEF08A");
}

function drawBench(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  rng: () => number,
) {
  // Cedar deck planks
  const plankCount = 9;
  const plankH = h / plankCount;
  const woods = ["#D99B66", "#CE8E58", "#E0A672", "#C7864E", "#D6955E"];

  for (let i = 0; i < plankCount; i++) {
    ctx.fillStyle = woods[i % woods.length]!;
    ctx.fillRect(0, i * plankH, w, plankH - 3);
    ctx.fillStyle = "#6B4226";
    ctx.fillRect(0, (i + 1) * plankH - 3, w, 3);

    // Subtle wood grain
    ctx.strokeStyle = "rgba(107, 66, 38, 0.16)";
    ctx.lineWidth = 1.5;
    for (let g = 0; g < 4; g++) {
      const gy = i * plankH + 8 + g * 11;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(
        w * 0.3,
        gy + (rng() - 0.5) * 8,
        w * 0.7,
        gy + (rng() - 0.5) * 8,
        w,
        gy,
      );
      ctx.stroke();
    }

    // Brass bolts
    for (const bx of [26, w - 26]) {
      ctx.fillStyle = "#F59E0B";
      ctx.beginPath();
      ctx.arc(bx, i * plankH + plankH / 2 - 1.5, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#FEF3C7";
      ctx.beginPath();
      ctx.arc(bx - 1.5, i * plankH + plankH / 2 - 3, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Painted nautical anchor emblem
  const cx = w / 2;
  const cy = h / 2;
  ctx.fillStyle = "#0369A1";
  ctx.beginPath();
  ctx.arc(cx, cy, 88, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#F8FAFC";
  ctx.lineWidth = 7;
  ctx.stroke();

  // Simple bold anchor
  ctx.strokeStyle = "#FEF3C7";
  ctx.lineWidth = 10;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(cx, cy - 42);
  ctx.lineTo(cx, cy + 44);
  ctx.moveTo(cx - 32, cy - 18);
  ctx.lineTo(cx + 32, cy - 18);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy + 8, 42, 0.25 * Math.PI, 0.75 * Math.PI);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy - 50, 11, 0, Math.PI * 2);
  ctx.stroke();
}

function drawSkate(ctx: CanvasRenderingContext2D, w: number, h: number) {
  // Birch ramp base
  ctx.fillStyle = "#FDE68A";
  ctx.fillRect(0, 0, w, h);

  // Diagonal bold skate stripes
  const stripes = [
    { offset: -120, color: "#0284C7", width: 58 },
    { offset: -62, color: "#06B6D4", width: 38 },
    { offset: -24, color: "#F97316", width: 64 },
    { offset: 40, color: "#EC4899", width: 46 },
    { offset: 86, color: "#6366F1", width: 56 },
    { offset: 142, color: "#10B981", width: 42 },
  ];

  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(-Math.PI / 5);
  for (const s of stripes) {
    ctx.fillStyle = s.color;
    ctx.fillRect(-350, s.offset, 700, s.width);
  }
  ctx.restore();

  // Crisp skatepark coping bars top and bottom
  ctx.fillStyle = "#CBD5E1";
  ctx.fillRect(0, 0, w, 18);
  ctx.fillRect(0, h - 18, w, 18);
  ctx.fillStyle = "#F8FAFC";
  ctx.fillRect(0, 4, w, 5);
  ctx.fillRect(0, h - 14, w, 5);

  // Center sunburst & stars
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, 62, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#0F172A";
  ctx.lineWidth = 6;
  ctx.stroke();

  drawStar(ctx, w / 2, h / 2, 5, 42, 18, "#F97316");
  drawStar(ctx, 76, 98, 5, 22, 10, "#FFFFFF");
  drawStar(ctx, w - 76, h - 98, 5, 22, 10, "#FFFFFF");
}

function drawBakery(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  rng: () => number,
) {
  // Mortar background
  ctx.fillStyle = "#E7DFD3";
  ctx.fillRect(0, 0, w, h);

  const brickColors = ["#C8553D", "#B94A35", "#D16046", "#AF4330", "#C35038"];
  const brickH = 26;
  const brickW = 64;

  for (let row = 0; row < Math.ceil(h / brickH); row++) {
    const offset = row % 2 === 0 ? 0 : -brickW / 2;
    for (let col = 0; col < Math.ceil(w / brickW) + 1; col++) {
      ctx.fillStyle = brickColors[Math.floor(rng() * brickColors.length)]!;
      roundRect(
        ctx,
        offset + col * brickW + 2,
        row * brickH + 2,
        brickW - 4,
        brickH - 4,
        3,
      );
      ctx.fill();
    }
  }

  // Striped bakery awning along top
  const awningH = 74;
  const stripeW = 36;
  for (let i = 0; i < Math.ceil(w / stripeW); i++) {
    ctx.fillStyle = i % 2 === 0 ? "#DC2626" : "#FFFBEB";
    ctx.fillRect(i * stripeW, 0, stripeW, awningH);
    ctx.beginPath();
    ctx.arc(i * stripeW + stripeW / 2, awningH, stripeW / 2, 0, Math.PI);
    ctx.fill();
  }

  // Golden bakery plaque
  const cx = w / 2;
  const cy = h / 2 + 24;
  ctx.fillStyle = "#FFFBEB";
  roundRect(ctx, cx - 118, cy - 82, 236, 164, 20);
  ctx.fill();
  ctx.strokeStyle = "#B45309";
  ctx.lineWidth = 7;
  ctx.stroke();

  ctx.fillStyle = "#92400E";
  ctx.font = "900 28px Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("CRUMB &", cx, cy - 22);
  ctx.fillText("CRUST", cx, cy + 14);

  ctx.fillStyle = "#D97706";
  ctx.font = "700 13px system-ui, sans-serif";
  ctx.fillText("FRESH ARTISAN BAKERY", cx, cy + 50);
}

function drawClock(ctx: CanvasRenderingContext2D, w: number, h: number) {
  // Marble tile courtyard
  ctx.fillStyle = "#F1F5F9";
  ctx.fillRect(0, 0, w, h);

  const tile = 45;
  for (let y = 0; y < h; y += tile) {
    for (let x = 0; x < w; x += tile) {
      if ((Math.floor(x / tile) + Math.floor(y / tile)) % 2 === 0) {
        ctx.fillStyle = "#E2E8F0";
        ctx.fillRect(x, y, tile, tile);
      }
    }
  }

  const cx = w / 2;
  const cy = h / 2;

  // Outer navy & gold compass ring
  ctx.fillStyle = "#1E3A8A";
  ctx.beginPath();
  ctx.arc(cx, cy, 146, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#F59E0B";
  ctx.lineWidth = 10;
  ctx.stroke();

  ctx.fillStyle = "#FFFBEB";
  ctx.beginPath();
  ctx.arc(cx, cy, 114, 0, Math.PI * 2);
  ctx.fill();

  // 12 hour markers
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6 - Math.PI / 2;
    const x1 = cx + Math.cos(a) * 90;
    const y1 = cy + Math.sin(a) * 90;
    const x2 = cx + Math.cos(a) * 106;
    const y2 = cy + Math.sin(a) * 106;
    ctx.strokeStyle = i % 3 === 0 ? "#B45309" : "#334155";
    ctx.lineWidth = i % 3 === 0 ? 6 : 3;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  // Compass star
  drawStar(ctx, cx, cy, 8, 76, 26, "#D97706");
  drawStar(ctx, cx, cy, 8, 56, 20, "#FEF3C7");

  // Clock hands
  ctx.strokeStyle = "#0F172A";
  ctx.lineWidth = 7;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx, cy - 62);
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + 46, cy + 20);
  ctx.stroke();

  ctx.fillStyle = "#F59E0B";
  ctx.beginPath();
  ctx.arc(cx, cy, 11, 0, Math.PI * 2);
  ctx.fill();
}

function drawGreenhouse(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  rng: () => number,
) {
  // Sunlit sky-blue glass gradient
  const sky = ctx.createLinearGradient(0, 0, w, h);
  sky.addColorStop(0, "#BAE6FD");
  sky.addColorStop(0.5, "#E0F2FE");
  sky.addColorStop(1, "#A7F3D0");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Botanical fern & monstera silhouettes visible through clear glass
  const leaves = [
    { x: 75, y: 120, r: 58, color: "#10B981" },
    { x: 290, y: 140, r: 64, color: "#059669" },
    { x: 185, y: 260, r: 78, color: "#34D399" },
    { x: 80, y: 390, r: 72, color: "#047857" },
    { x: 285, y: 380, r: 66, color: "#10B981" },
  ];

  for (const leaf of leaves) {
    ctx.fillStyle = leaf.color;
    for (let i = 0; i < 7; i++) {
      const a = (i * Math.PI * 2) / 7 + rng() * 0.3;
      ctx.beginPath();
      ctx.ellipse(
        leaf.x + Math.cos(a) * (leaf.r * 0.45),
        leaf.y + Math.sin(a) * (leaf.r * 0.45),
        leaf.r * 0.48,
        leaf.r * 0.16,
        a,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  }

  // Sunbeams
  ctx.fillStyle = "rgba(255,255,255,0.34)";
  ctx.beginPath();
  ctx.moveTo(40, 0);
  ctx.lineTo(130, 0);
  ctx.lineTo(280, h);
  ctx.lineTo(180, h);
  ctx.closePath();
  ctx.fill();

  // Art-deco dark emerald mullions
  ctx.strokeStyle = "#064E3B";
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  for (const x of [w / 3, (w * 2) / 3]) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (const y of [h / 4, h / 2, (h * 3) / 4]) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Center conservatory arch ring
  ctx.strokeStyle = "#065F46";
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, 86, 0, Math.PI * 2);
  ctx.stroke();
}

function drawCarousel(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const cx = w / 2;
  const cy = h / 2;
  const wedges = 16;
  const colors = ["#1D4ED8", "#FFFBEB", "#DC2626", "#FDE68A"];

  for (let i = 0; i < wedges; i++) {
    const a0 = (i * Math.PI * 2) / wedges;
    const a1 = ((i + 1) * Math.PI * 2) / wedges;
    ctx.fillStyle = colors[i % colors.length]!;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, 340, a0, a1);
    ctx.closePath();
    ctx.fill();
  }

  // Concentric gold-leaf carnival rings
  ctx.strokeStyle = "#F59E0B";
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.arc(cx, cy, 142, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = "#FFFFFF";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, 126, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = "#4C1D95";
  ctx.beginPath();
  ctx.arc(cx, cy, 78, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#FBBF24";
  ctx.lineWidth = 8;
  ctx.stroke();

  drawStar(ctx, cx, cy, 8, 56, 26, "#FBBF24");
  drawStar(ctx, cx, cy, 8, 32, 14, "#FFFBEB");
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  spikes: number,
  outerR: number,
  innerR: number,
  fill: string,
) {
  let rot = (Math.PI / 2) * 3;
  const step = Math.PI / spikes;
  ctx.beginPath();
  ctx.moveTo(cx, cy - outerR);
  for (let i = 0; i < spikes; i++) {
    ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
    rot += step;
    ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
    rot += step;
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

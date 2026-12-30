import { mulberry32, type JobDefinition, type NozzleType } from "./game-data";
import { SURFACE_HEIGHT, SURFACE_WIDTH } from "./surface-renderer";

export const GRIME_W = 180;
export const GRIME_H = 240;
export const GRIME_CELLS = GRIME_W * GRIME_H;

export interface SprayResult {
  grimeRemoved: number;
  heavyBreakthrough: boolean;
  percentClean: number;
}

export class GrimeSimulation {
  public readonly grime = new Uint8Array(GRIME_CELLS);
  public readonly initialHeavy = new Uint8Array(GRIME_CELLS);
  public readonly noisePattern = new Uint8Array(GRIME_CELLS);
  public readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly imageData: ImageData;

  private job: JobDefinition;
  private totalInitialGrime = 0;
  private remainingGrime = 0;

  constructor(job: JobDefinition) {
    this.job = job;
    this.canvas = document.createElement("canvas");
    this.canvas.width = GRIME_W;
    this.canvas.height = GRIME_H;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Could not initialize grime canvas context");
    }
    this.ctx = ctx;
    this.imageData = ctx.createImageData(GRIME_W, GRIME_H);
    this.resetForJob(job);
  }

  public resetForJob(job: JobDefinition): void {
    this.job = job;
    const rng = mulberry32(job.seed);

    // Generate organic blobs of thick caked grime + uniform dust layer
    const blobs: Array<{ x: number; y: number; rx: number; ry: number; strength: number }> = [];
    const blobCount = Math.round(12 + job.heavyRatio * 26);
    for (let i = 0; i < blobCount; i++) {
      blobs.push({
        x: rng() * GRIME_W,
        y: rng() * GRIME_H,
        rx: 14 + rng() * 34,
        ry: 14 + rng() * 34,
        strength: 120 + rng() * 135,
      });
    }

    // Also add a few diagonal splash streaks
    const streakCount = 4 + Math.floor(rng() * 4);
    const streaks: Array<{ x: number; y: number; angle: number; len: number; width: number }> = [];
    for (let i = 0; i < streakCount; i++) {
      streaks.push({
        x: rng() * GRIME_W,
        y: rng() * GRIME_H,
        angle: rng() * Math.PI,
        len: 30 + rng() * 75,
        width: 5 + rng() * 10,
      });
    }

    let total = 0;
    for (let y = 0; y < GRIME_H; y++) {
      for (let x = 0; x < GRIME_W; x++) {
        const idx = y * GRIME_W + x;
        const grain = Math.floor(rng() * 32);
        this.noisePattern[idx] = grain;

        // Base dusty coat so the entire surface needs love
        let val = 88 + (grain - 16) * 0.9;

        for (let b = 0; b < blobs.length; b++) {
          const blob = blobs[b]!;
          const dx = (x - blob.x) / blob.rx;
          const dy = (y - blob.y) / blob.ry;
          const d2 = dx * dx + dy * dy;
          if (d2 < 1.0) {
            const falloff = (1 - d2) * (1 - d2);
            val += falloff * blob.strength;
          }
        }

        for (let s = 0; s < streaks.length; s++) {
          const st = streaks[s]!;
          const dx = x - st.x;
          const dy = y - st.y;
          const along = dx * Math.cos(st.angle) + dy * Math.sin(st.angle);
          const perp = -dx * Math.sin(st.angle) + dy * Math.cos(st.angle);
          if (Math.abs(along) < st.len && Math.abs(perp) < st.width) {
            const f = (1 - Math.abs(perp) / st.width) * (1 - Math.abs(along) / st.len);
            val += f * 110;
          }
        }

        const clamped = Math.max(45, Math.min(255, Math.round(val)));
        this.grime[idx] = clamped;
        this.initialHeavy[idx] = clamped >= 155 ? 1 : 0;
        total += clamped;
      }
    }

    this.totalInitialGrime = total;
    this.remainingGrime = total;
    this.rebuildRect(0, 0, GRIME_W - 1, GRIME_H - 1);
  }

  public getPercentClean(): number {
    if (this.totalInitialGrime <= 0) return 100;
    const raw = (1 - this.remainingGrime / this.totalInitialGrime) * 100;
    if (raw >= 99.5 && !this.isComplete()) return 99.4;
    return Math.max(0, Math.min(100, raw));
  }

  public isComplete(): boolean {
    if (this.totalInitialGrime <= 0) return true;
    const raw = (1 - this.remainingGrime / this.totalInitialGrime) * 100;
    if (raw < 99.5) return false;
    // Ensure every region in a 3x4 grid across the wall is at least 96% clean
    const cols = 3;
    const rows = 4;
    const cellW = GRIME_W / cols;
    const cellH = GRIME_H / rows;
    for (let r = 0; r < rows; r++) {
      const y0 = Math.floor(r * cellH);
      const y1 = Math.floor((r + 1) * cellH);
      for (let c = 0; c < cols; c++) {
        const x0 = Math.floor(c * cellW);
        const x1 = Math.floor((c + 1) * cellW);
        let rem = 0;
        let maxPossible = 0;
        for (let y = y0; y < y1; y++) {
          const rowOff = y * GRIME_W;
          for (let x = x0; x < x1; x++) {
            rem += this.grime[rowOff + x]!;
            maxPossible += 110;
          }
        }
        if (maxPossible > 0 && (1 - rem / maxPossible) * 100 < 96) {
          return false;
        }
      }
    }
    return true;
  }

  public applySpraySegment(
    surfX0: number,
    surfY0: number,
    surfX1: number,
    surfY1: number,
    nozzle: NozzleType,
  ): SprayResult {
    const scaleX = GRIME_W / SURFACE_WIDTH;
    const scaleY = GRIME_H / SURFACE_HEIGHT;

    const gx0 = surfX0 * scaleX;
    const gy0 = surfY0 * scaleY;
    const gx1 = surfX1 * scaleX;
    const gy1 = surfY1 * scaleY;

    const radiusX = nozzle === "fan" ? 16 : 6;
    const radiusY = nozzle === "fan" ? 8 : 6;
    const maxR = Math.max(radiusX, radiusY);

    const dist = Math.hypot(gx1 - gx0, gy1 - gy0);
    const stepSize = nozzle === "fan" ? 3 : 1.8;
    const steps = Math.max(1, Math.ceil(dist / stepSize));

    let minX = GRIME_W;
    let minY = GRIME_H;
    let maxX = -1;
    let maxY = -1;
    let grimeRemoved = 0;
    let heavyClearedCount = 0;

    for (let s = 0; s <= steps; s++) {
      const t = steps === 0 ? 1 : s / steps;
      const cx = gx0 + (gx1 - gx0) * t;
      const cy = gy0 + (gy1 - gy0) * t;

      const xStart = Math.max(0, Math.floor(cx - radiusX));
      const xEnd = Math.min(GRIME_W - 1, Math.ceil(cx + radiusX));
      const yStart = Math.max(0, Math.floor(cy - radiusY));
      const yEnd = Math.min(GRIME_H - 1, Math.ceil(cy + radiusY));

      if (xStart < minX) minX = xStart;
      if (yStart < minY) minY = yStart;
      if (xEnd > maxX) maxX = xEnd;
      if (yEnd > maxY) maxY = yEnd;

      for (let y = yStart; y <= yEnd; y++) {
        const dy = (y - cy) / radiusY;
        const dy2 = dy * dy;
        const rowOffset = y * GRIME_W;

        for (let x = xStart; x <= xEnd; x++) {
          const dx = (x - cx) / radiusX;
          const d2 = dx * dx + dy2;
          if (d2 >= 1) continue;

          const idx = rowOffset + x;
          const current = this.grime[idx]!;
          if (current === 0) continue;

          const falloff = 1 - d2 * 0.72;
          let power: number;
          if (nozzle === "narrow") {
            // High-pressure narrow jet slices cleanly through stubborn grime
            power = 128 * falloff;
          } else {
            // Wide fan sweeps light dust fast, but needs multiple passes on thick caked grime
            power = current > 145 ? 13 * falloff : 46 * falloff;
          }

          const next = current <= power + 4 ? 0 : Math.round(current - power);
          const diff = current - next;
          if (diff > 0) {
            if (current >= 155 && next < 155) {
              heavyClearedCount++;
            }
            this.grime[idx] = next;
            this.remainingGrime -= diff;
            grimeRemoved += diff;
          }
        }
      }
    }

    if (grimeRemoved > 0 && maxX >= minX && maxY >= minY) {
      this.rebuildRect(
        Math.max(0, minX - 1),
        Math.max(0, minY - 1),
        Math.min(GRIME_W - 1, maxX + 1),
        Math.min(GRIME_H - 1, maxY + 1),
      );
    }

    // Clamp floating precision if nearly zero
    if (this.remainingGrime < 0) this.remainingGrime = 0;

    return {
      grimeRemoved,
      heavyBreakthrough: heavyClearedCount >= Math.max(4, maxR * 0.4),
      percentClean: this.getPercentClean(),
    };
  }

  public clearAllRemaining(): void {
    this.grime.fill(0);
    this.remainingGrime = 0;
    this.rebuildRect(0, 0, GRIME_W - 1, GRIME_H - 1);
  }

  /**
   * Finds up to 8 remaining grime hotspot centroids in surface coordinates
   * so the "Spot Grime" helper can draw color-independent high-contrast rings.
   */
  public findDirtyHotspots(): Array<{ x: number; y: number; heavy: boolean }> {
    const blockW = 20;
    const blockH = 20;
    const candidates: Array<{ x: number; y: number; mass: number; heavy: boolean }> = [];

    for (let by = 0; by < GRIME_H; by += blockH) {
      for (let bx = 0; bx < GRIME_W; bx += blockW) {
        let mass = 0;
        let sumX = 0;
        let sumY = 0;
        let maxVal = 0;
        for (let y = by; y < Math.min(GRIME_H, by + blockH); y++) {
          for (let x = bx; x < Math.min(GRIME_W, bx + blockW); x++) {
            const v = this.grime[y * GRIME_W + x]!;
            if (v > 0) {
              mass += v;
              sumX += x * v;
              sumY += y * v;
              if (v > maxVal) maxVal = v;
            }
          }
        }
        if (mass > 450) {
          candidates.push({
            x: (sumX / mass) * (SURFACE_WIDTH / GRIME_W),
            y: (sumY / mass) * (SURFACE_HEIGHT / GRIME_H),
            mass,
            heavy: maxVal >= 150,
          });
        }
      }
    }

    candidates.sort((a, b) => b.mass - a.mass);
    return candidates.slice(0, 8).map((c) => ({ x: c.x, y: c.y, heavy: c.heavy }));
  }

  private rebuildRect(x0: number, y0: number, x1: number, y1: number): void {
    const data = this.imageData.data;
    const [lr, lg, lb] = this.job.grimeColor;
    const [hr, hg, hb] = this.job.heavyGrimeColor;

    for (let y = y0; y <= y1; y++) {
      const rowOffset = y * GRIME_W;
      for (let x = x0; x <= x1; x++) {
        const idx = rowOffset + x;
        const val = this.grime[idx]!;
        const p = idx * 4;

        if (val === 0) {
          data[p + 3] = 0;
          continue;
        }

        const heavyFactor = Math.max(0, Math.min(1, (val - 105) / 110));
        const grain = (this.noisePattern[idx]! - 16) * 0.9;

        // Color-independent subtle diagonal stipple texture on grime so dirt vs clean
        // is visually distinct by luminance & texture, not just hue
        const hatch = (x + y) % 5 === 0 ? -12 : (x - y) % 7 === 0 ? 8 : 0;
        const heavyDot =
          val >= 155 && x % 4 === 0 && y % 4 === 0 ? -24 : 0;

        const r = lr + (hr - lr) * heavyFactor + grain + hatch + heavyDot;
        const g = lg + (hg - lg) * heavyFactor + grain + hatch + heavyDot;
        const b = lb + (hb - lb) * heavyFactor + grain + hatch + heavyDot;

        // Alpha visibly thins as grime value drops from 255 -> 1
        const alpha = Math.min(246, Math.max(38, Math.round(48 + (val / 255) * 202)));

        data[p] = Math.max(0, Math.min(255, Math.round(r)));
        data[p + 1] = Math.max(0, Math.min(255, Math.round(g)));
        data[p + 2] = Math.max(0, Math.min(255, Math.round(b)));
        data[p + 3] = alpha;
      }
    }

    this.ctx.putImageData(this.imageData, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  }
}

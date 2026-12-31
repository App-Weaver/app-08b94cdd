import { mulberry32, type JobDefinition, type NozzleType } from "./game-data";
import type { EdgeCornerStats } from "./precision";
import { SURFACE_HEIGHT, SURFACE_WIDTH } from "./surface-renderer";

export const GRIME_W = 180;
export const GRIME_H = 240;
export const GRIME_CELLS = GRIME_W * GRIME_H;

export interface SprayResult {
  grimeRemoved: number;
  heavyBreakthrough: boolean;
  needsSoapHit?: boolean;
  soapApplied?: number;
  percentClean: number;
}

export class GrimeSimulation {
  public readonly grime = new Uint8Array(GRIME_CELLS);
  private readonly initialGrime = new Uint8Array(GRIME_CELLS);
  public readonly stubborn = new Uint8Array(GRIME_CELLS);
  public readonly soap = new Uint8Array(GRIME_CELLS);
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

    const needsSoap = Boolean(job.requiresSoap);
    const soapThreshold = Math.round(170 - (job.soapRatio ?? 0.4) * 55);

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
        this.initialGrime[idx] = clamped;
        this.stubborn[idx] = needsSoap && clamped >= soapThreshold ? 220 : 0;
        this.soap[idx] = 0;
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

  /**
   * Measures thoroughness of the 4 corners and 4 outer edges right before
   * completion wipes the final sliver of remaining grime.
   */
  public getEdgeCornerStats(): EdgeCornerStats {
    const surfacePercent =
      this.totalInitialGrime > 0
        ? Math.max(0, Math.min(100, (1 - this.remainingGrime / this.totalInitialGrime) * 100))
        : 100;

    const cw = 28; // ~15.5% corner width
    const ch = 34; // ~14.2% corner height
    const ed = 16; // outer edge strip depth

    const measureRect = (x0: number, y0: number, x1: number, y1: number): number => {
      let init = 0;
      let rem = 0;
      for (let y = y0; y < y1; y++) {
        const off = y * GRIME_W;
        for (let x = x0; x < x1; x++) {
          init += this.initialGrime[off + x]!;
          rem += this.grime[off + x]!;
        }
      }
      if (init <= 0) return 100;
      return Math.max(0, Math.min(100, (1 - rem / init) * 100));
    };

    const corners = [
      { label: "Top-left corner", pct: measureRect(0, 0, cw, ch) },
      { label: "Top-right corner", pct: measureRect(GRIME_W - cw, 0, GRIME_W, ch) },
      { label: "Bottom-left corner", pct: measureRect(0, GRIME_H - ch, cw, GRIME_H) },
      { label: "Bottom-right corner", pct: measureRect(GRIME_W - cw, GRIME_H - ch, GRIME_W, GRIME_H) },
    ];

    const edges = [
      { label: "Top edge", pct: measureRect(cw, 0, GRIME_W - cw, ed) },
      { label: "Bottom edge", pct: measureRect(cw, GRIME_H - ed, GRIME_W - cw, GRIME_H) },
      { label: "Left edge", pct: measureRect(0, ch, ed, GRIME_H - ch) },
      { label: "Right edge", pct: measureRect(GRIME_W - ed, ch, GRIME_W, GRIME_H - ch) },
    ];

    const avgCorners = corners.reduce((s, c) => s + c.pct, 0) / corners.length;
    const worstCorner = Math.min(...corners.map((c) => c.pct));
    const avgEdges = edges.reduce((s, e) => s + e.pct, 0) / edges.length;

    const edgeCornerPercent = Math.max(
      0,
      Math.min(100, avgCorners * 0.55 + worstCorner * 0.25 + avgEdges * 0.2),
    );

    const gaps = [...corners, ...edges]
      .filter((r) => r.pct < 96)
      .sort((a, b) => a.pct - b.pct)
      .slice(0, 3)
      .map((r) => r.label);

    return {
      edgeCornerPercent,
      surfacePercent,
      gaps,
    };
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

    const radiusX = nozzle === "fan" ? 16 : nozzle === "soap" ? 18 : 6;
    const radiusY = nozzle === "fan" ? 8 : nozzle === "soap" ? 11 : 6;
    const maxR = Math.max(radiusX, radiusY);

    const dist = Math.hypot(gx1 - gx0, gy1 - gy0);
    const stepSize = nozzle === "narrow" ? 1.8 : 3;
    const steps = Math.max(1, Math.ceil(dist / stepSize));

    let minX = GRIME_W;
    let minY = GRIME_H;
    let maxX = -1;
    let maxY = -1;
    let grimeRemoved = 0;
    let soapApplied = 0;
    let needsSoapHits = 0;
    let heavyClearedCount = 0;
    let dirtyVisual = false;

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
          const curSoap = this.soap[idx]!;
          if (current === 0 && curSoap === 0) continue;

          const falloff = 1 - d2 * 0.72;

          if (nozzle === "soap") {
            if (current === 0) continue;
            // Soap Foam dissolves stubborn tar/grease armor and leaves bubbly lather ready to rinse
            const prevStubborn = this.stubborn[idx]!;
            if (prevStubborn > 0) {
              const nextStubborn = Math.max(0, prevStubborn - Math.round(190 * falloff));
              if (nextStubborn < prevStubborn) {
                this.stubborn[idx] = nextStubborn;
                if (prevStubborn > 20 && nextStubborn <= 20) heavyClearedCount++;
                dirtyVisual = true;
              }
            }
            const nextSoap = Math.min(255, curSoap + Math.round(150 * falloff));
            if (nextSoap > curSoap) {
              this.soap[idx] = nextSoap;
              soapApplied += nextSoap - curSoap;
              dirtyVisual = true;
            }
            continue;
          }

          // Water nozzles (fan / narrow): stubborn grime resists plain water until dissolved by Soap!
          if (this.stubborn[idx]! > 20) {
            needsSoapHits++;
            continue;
          }

          // Rinse away any soap foam coating
          if (curSoap > 0) {
            const nextSoap = Math.max(0, curSoap - Math.round(180 * falloff));
            if (nextSoap !== curSoap) {
              this.soap[idx] = nextSoap;
              dirtyVisual = true;
            }
          }

          if (current === 0) continue;

          const soapBoost = curSoap > 25 ? 2.1 : 1.0;
          let power: number;
          if (nozzle === "narrow") {
            power = 128 * falloff * soapBoost;
          } else {
            power = (current > 145 ? 13 : 46) * falloff * soapBoost;
          }

          const next = current <= power + 4 ? 0 : Math.round(current - power);
          const diff = current - next;
          if (diff > 0) {
            if (current >= 155 && next < 155) {
              heavyClearedCount++;
            }
            this.grime[idx] = next;
            if (next === 0) this.soap[idx] = 0;
            this.remainingGrime -= diff;
            grimeRemoved += diff;
            dirtyVisual = true;
          }
        }
      }
    }

    if (dirtyVisual && maxX >= minX && maxY >= minY) {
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
      soapApplied,
      needsSoapHit: needsSoapHits >= 4,
      heavyBreakthrough: heavyClearedCount >= Math.max(4, maxR * 0.4),
      percentClean: this.getPercentClean(),
    };
  }

  public clearAllRemaining(): void {
    this.grime.fill(0);
    this.stubborn.fill(0);
    this.soap.fill(0);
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
        const soapVal = this.soap[idx]!;
        const stubVal = this.stubborn[idx]!;
        const p = idx * 4;

        if (val === 0 && soapVal === 0) {
          data[p + 3] = 0;
          continue;
        }

        const heavyFactor = Math.max(0, Math.min(1, (val - 105) / 110));
        const grain = (this.noisePattern[idx]! - 16) * 0.9;

        // Color-independent subtle diagonal stipple texture on grime so dirt vs clean
        // is visually distinct by luminance & texture, not just hue
        const hatch = (x + y) % 5 === 0 ? -12 : (x - y) % 7 === 0 ? 8 : 0;
        const heavyDot = val >= 155 && x % 4 === 0 && y % 4 === 0 ? -24 : 0;

        let r = lr + (hr - lr) * heavyFactor + grain + hatch + heavyDot;
        let g = lg + (hg - lg) * heavyFactor + grain + hatch + heavyDot;
        let b = lb + (hb - lb) * heavyFactor + grain + hatch + heavyDot;

        // Hardened stubborn grime renders darker with a glossy tar crosshatch cue
        if (stubVal > 20) {
          const tarCross = (x + y) % 4 === 0 || (x - y + 400) % 4 === 0 ? -18 : 10;
          r = r * 0.58 + tarCross;
          g = g * 0.54 + tarCross;
          b = b * 0.62 + tarCross;
        }

        // Frothy white/lilac soap foam coat with bubble highlights
        let alpha = Math.min(246, Math.max(38, Math.round(48 + (val / 255) * 202)));
        if (soapVal > 0) {
          const foamMix = Math.min(0.78, (soapVal / 255) * 0.72);
          const bubbleHighlight = (x * 3 + y * 5) % 11 === 0 ? 18 : 0;
          r = r * (1 - foamMix) + (242 + bubbleHighlight) * foamMix;
          g = g * (1 - foamMix) + (236 + bubbleHighlight) * foamMix;
          b = b * (1 - foamMix) + (255) * foamMix;
          alpha = Math.max(alpha, Math.round(95 + (soapVal / 255) * 135));
        }

        data[p] = Math.max(0, Math.min(255, Math.round(r)));
        data[p + 1] = Math.max(0, Math.min(255, Math.round(g)));
        data[p + 2] = Math.max(0, Math.min(255, Math.round(b)));
        data[p + 3] = alpha;
      }
    }

    this.ctx.putImageData(this.imageData, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  }
}

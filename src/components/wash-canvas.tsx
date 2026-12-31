"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { WashAudioEngine } from "@/lib/audio-engine";
import type { JobDefinition, NozzleType } from "@/lib/game-data";
import { GrimeSimulation } from "@/lib/grime-engine";
import { computePrecisionBreakdown, type PrecisionBreakdown } from "@/lib/precision";
import {
  renderCleanSurface,
  SURFACE_HEIGHT,
  SURFACE_WIDTH,
} from "@/lib/surface-renderer";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  isSparkle?: boolean;
}

interface WashCanvasProps {
  job: JobDefinition;
  resetKey: number;
  nozzle: NozzleType;
  spotterTrigger: number;
  reducedMotion: boolean;
  audioRef: RefObject<WashAudioEngine | null>;
  isCompleted: boolean;
  onProgress: (percent: number, elapsedSeconds: number) => void;
  onComplete: (stats: {
    elapsedSeconds: number;
    efficiency: number;
    precisionBreakdown: PrecisionBreakdown;
  }) => void;
}

const MILESTONES = [25, 50, 75, 90];

export function WashCanvas({
  job,
  resetKey,
  nozzle,
  spotterTrigger,
  reducedMotion,
  audioRef,
  isCompleted,
  onProgress,
  onComplete,
}: WashCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const nozzleRef = useRef<NozzleType>(nozzle);
  const reducedMotionRef = useRef(reducedMotion);
  const onProgressRef = useRef(onProgress);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    nozzleRef.current = nozzle;
  }, [nozzle]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    onProgressRef.current = onProgress;
  }, [onProgress]);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  const spotterUntilRef = useRef(0);
  const hotspotsRef = useRef<Array<{ x: number; y: number; heavy: boolean }>>([]);
  const simRef = useRef<GrimeSimulation | null>(null);
  const resetZoomRef = useRef<(() => void) | null>(null);
  const [zoomState, setZoomState] = useState<{ key: string; value: number }>({
    key: `${job.id}:${resetKey}`,
    value: 1,
  });
  const currentKey = `${job.id}:${resetKey}`;
  const displayZoom = zoomState.key === currentKey ? zoomState.value : 1;

  useEffect(() => {
    if (spotterTrigger === 0) return;
    const sim = simRef.current;
    if (!sim) return;
    hotspotsRef.current = sim.findDirtyHotspots();
    spotterUntilRef.current = performance.now() + 3600;
  }, [spotterTrigger]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Pre-render the clean surface offscreen
    const cleanCanvas = document.createElement("canvas");
    cleanCanvas.width = SURFACE_WIDTH;
    cleanCanvas.height = SURFACE_HEIGHT;
    const cleanCtx = cleanCanvas.getContext("2d");
    if (cleanCtx) {
      renderCleanSurface(cleanCtx, job.theme, job.seed);
    }

    const sim = new GrimeSimulation(job);
    simRef.current = sim;
    hotspotsRef.current = [];
    spotterUntilRef.current = 0;

    const MIN_ZOOM = 1.0;
    const MAX_ZOOM = 2.8;
    let zoom = 1.0;
    let panX = 0;
    let panY = 0;
    let lastReportedZoom = 1;

    const clampPan = () => {
      const maxPanX = Math.max(0, SURFACE_WIDTH - SURFACE_WIDTH / zoom);
      const maxPanY = Math.max(0, SURFACE_HEIGHT - SURFACE_HEIGHT / zoom);
      panX = Math.max(0, Math.min(maxPanX, panX));
      panY = Math.max(0, Math.min(maxPanY, panY));
    };

    const reportZoom = () => {
      const z = Math.round(zoom * 10) / 10;
      if (Math.abs(z - lastReportedZoom) >= 0.09) {
        lastReportedZoom = z;
        setZoomState({ key: `${job.id}:${resetKey}`, value: z });
      }
    };

    resetZoomRef.current = () => {
      zoom = 1.0;
      panX = 0;
      panY = 0;
      lastReportedZoom = 1;
      setZoomState({ key: `${job.id}:${resetKey}`, value: 1 });
    };

    const activePointers = new Map<number, { clientX: number; clientY: number }>();
    let sprayingPointerId: number | null = null;
    let pinching = false;
    let blockSprayUntilAllReleased = false;
    let lastPinchDist = 0;
    let lastPinchMidX = 0;
    let lastPinchMidY = 0;

    let pointerActive = false;
    let hasInteracted = false;
    let pointerX = SURFACE_WIDTH / 2;
    let pointerY = SURFACE_HEIGHT / 2;
    let prevX = pointerX;
    let prevY = pointerY;

    let startedAt: number | null = null;
    let completed = false;
    let completeAnimStart = 0;
    let shakeMag = 0;
    let soapHintUntil = 0;
    let lastMilestoneIdx = -1;
    let lastProgressReportAt = 0;

    // Track spray efficiency (useful grime removed vs total spray frames)
    let sprayFrames = 0;
    let productiveFrames = 0;

    const particles: Particle[] = [];

    const toSurfaceCoords = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      const viewX = ((clientX - rect.left) / Math.max(1, rect.width)) * SURFACE_WIDTH;
      const viewY = ((clientY - rect.top) / Math.max(1, rect.height)) * SURFACE_HEIGHT;
      const x = panX + viewX / zoom;
      const y = panY + viewY / zoom;
      return {
        x: Math.max(0, Math.min(SURFACE_WIDTH, x)),
        y: Math.max(0, Math.min(SURFACE_HEIGHT, y)),
      };
    };

    const getPinchMetrics = () => {
      const pts = Array.from(activePointers.values());
      const a = pts[0]!;
      const b = pts[1]!;
      return {
        dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
        midX: (a.clientX + b.clientX) / 2,
        midY: (a.clientY + b.clientY) / 2,
      };
    };

    const spawnSprayParticles = (
      x: number,
      y: number,
      activeNozzle: NozzleType,
      grimeRemoved: number,
    ) => {
      if (reducedMotionRef.current) return;
      const count = activeNozzle === "narrow" ? 4 : 3;
      const [gr, gg, gb] = job.grimeColor;

      for (let i = 0; i < count; i++) {
        if (particles.length > 90) break;
        const angle = Math.random() * Math.PI * 2;
        const speed = activeNozzle === "narrow" ? 1.8 + Math.random() * 3.2 : 1.1 + Math.random() * 2.2;
        const isGrimeFleck = grimeRemoved > 40 && i === 0;
        const isSoap = activeNozzle === "soap";
        particles.push({
          x: x + (Math.random() - 0.5) * (activeNozzle === "narrow" ? 8 : 28),
          y: y + (Math.random() - 0.5) * 10,
          vx: Math.cos(angle) * (isSoap ? speed * 0.6 : speed),
          vy: Math.sin(angle) * (isSoap ? speed * 0.6 : speed) - (isSoap ? 1.1 : 0.8),
          life: 0,
          maxLife: isSoap ? 22 + Math.random() * 14 : 14 + Math.random() * 14,
          size: isSoap ? 3.2 + Math.random() * 1.8 : isGrimeFleck ? 2.6 + Math.random() * 2 : 1.8 + Math.random() * 2.2,
          color: isSoap
            ? i % 2 === 0
              ? "rgba(255,255,255,0.92)"
              : "rgba(216,180,254,0.88)"
            : isGrimeFleck
              ? `rgba(${gr},${gg},${gb},0.85)`
              : i % 2 === 0
                ? "rgba(224,242,254,0.9)"
                : "rgba(56,189,248,0.85)",
        });
      }
    };

    const spawnCompletionSparkles = () => {
      if (reducedMotionRef.current) return;
      for (let i = 0; i < 36; i++) {
        particles.push({
          x: Math.random() * SURFACE_WIDTH,
          y: Math.random() * SURFACE_HEIGHT,
          vx: (Math.random() - 0.5) * 1.6,
          vy: -0.6 - Math.random() * 1.8,
          life: 0,
          maxLife: 34 + Math.random() * 26,
          size: 4 + Math.random() * 4,
          color: i % 2 === 0 ? "#FEF08A" : "#FFFFFF",
          isSparkle: true,
        });
      }
    };

    const applyAtSegment = (x0: number, y0: number, x1: number, y1: number) => {
      if (completed) return;
      if (startedAt === null) {
        startedAt = performance.now();
      }
      sprayFrames++;
      const activeNozzle = nozzleRef.current;
      const result = sim.applySpraySegment(x0, y0, x1, y1, activeNozzle);

      if (result.grimeRemoved > 0 || (result.soapApplied ?? 0) > 0) {
        productiveFrames++;
      }
      if (result.needsSoapHit && result.grimeRemoved === 0 && activeNozzle !== "soap") {
        soapHintUntil = performance.now() + 1700;
      }

      const intensity = Math.min(1, result.grimeRemoved / 2500);
      audioRef.current?.setSprayState(true, activeNozzle, intensity);
      spawnSprayParticles(x1, y1, activeNozzle, result.grimeRemoved);

      if (result.heavyBreakthrough) {
        audioRef.current?.playBreakthrough();
        if (!reducedMotionRef.current) {
          shakeMag = Math.min(0.8, shakeMag + 0.32);
        }
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
          try {
            navigator.vibrate(10);
          } catch {
            // ignore
          }
        }
      }

      // Check milestone chimes (25%, 50%, 75%, 90%)
      for (let i = lastMilestoneIdx + 1; i < MILESTONES.length; i++) {
        if (result.percentClean >= MILESTONES[i]!) {
          lastMilestoneIdx = i;
          audioRef.current?.playMilestone(i);
        }
      }

      const now = performance.now();
      const elapsedSeconds = startedAt ? Math.max(1, Math.round((now - startedAt) / 1000)) : 0;

      if (sim.isComplete()) {
        completed = true;
        completeAnimStart = now;
        // Measure edge/corner & surface precision BEFORE wiping final sliver
        const edgeStats = sim.getEdgeCornerStats();
        const precisionBreakdown = computePrecisionBreakdown({
          edgeCornerPercent: edgeStats.edgeCornerPercent,
          surfacePercent: edgeStats.surfacePercent,
          sprayFrames,
          productiveFrames,
          gaps: edgeStats.gaps,
          jobType: "wall",
        });
        sim.clearAllRemaining();
        pointerActive = false;
        audioRef.current?.setSprayState(false, activeNozzle, 0);
        audioRef.current?.playJobComplete();
        spawnCompletionSparkles();

        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
          try {
            navigator.vibrate([20, 40, 35]);
          } catch {
            // ignore
          }
        }

        onProgressRef.current(100, elapsedSeconds);
        onCompleteRef.current({
          elapsedSeconds,
          efficiency: precisionBreakdown.score,
          precisionBreakdown,
        });
        return;
      }

      if (now - lastProgressReportAt > 80) {
        lastProgressReportAt = now;
        onProgressRef.current(result.percentClean, elapsedSeconds);
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (completed) return;
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      activePointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
      hasInteracted = true;

      // 2+ fingers immediately cancels spraying and enters pinch-to-zoom + pan
      if (activePointers.size >= 2) {
        if (pointerActive) {
          pointerActive = false;
          sprayingPointerId = null;
          audioRef.current?.setSprayState(false, nozzleRef.current, 0);
        }
        pinching = true;
        blockSprayUntilAllReleased = true;
        const m = getPinchMetrics();
        lastPinchDist = m.dist;
        lastPinchMidX = m.midX;
        lastPinchMidY = m.midY;
        return;
      }

      if (!blockSprayUntilAllReleased) {
        const pt = toSurfaceCoords(e.clientX, e.clientY);
        sprayingPointerId = e.pointerId;
        pointerActive = true;
        pointerX = pt.x;
        pointerY = pt.y;
        prevX = pt.x;
        prevY = pt.y;
        applyAtSegment(pt.x, pt.y, pt.x, pt.y);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!activePointers.has(e.pointerId)) return;
      e.preventDefault();
      activePointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });

      if (pinching && activePointers.size >= 2) {
        const m = getPinchMetrics();
        const rect = canvas.getBoundingClientRect();
        const w = Math.max(1, rect.width);
        const h = Math.max(1, rect.height);

        // Anchor zoom around the midpoint between fingers
        const anchorSurfX = panX + (((lastPinchMidX - rect.left) / w) * SURFACE_WIDTH) / zoom;
        const anchorSurfY = panY + (((lastPinchMidY - rect.top) / h) * SURFACE_HEIGHT) / zoom;

        if (lastPinchDist > 8 && m.dist > 8) {
          const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom * (m.dist / lastPinchDist)));
          zoom = nextZoom;
        }

        const newViewX = ((m.midX - rect.left) / w) * SURFACE_WIDTH;
        const newViewY = ((m.midY - rect.top) / h) * SURFACE_HEIGHT;
        panX = anchorSurfX - newViewX / zoom;
        panY = anchorSurfY - newViewY / zoom;
        clampPan();
        reportZoom();

        lastPinchDist = m.dist;
        lastPinchMidX = m.midX;
        lastPinchMidY = m.midY;
        return;
      }

      if (!pointerActive || sprayingPointerId !== e.pointerId || blockSprayUntilAllReleased || completed) {
        return;
      }
      const pt = toSurfaceCoords(e.clientX, e.clientY);
      prevX = pointerX;
      prevY = pointerY;
      pointerX = pt.x;
      pointerY = pt.y;
      applyAtSegment(prevX, prevY, pointerX, pointerY);
    };

    const endPointer = (e: PointerEvent) => {
      activePointers.delete(e.pointerId);
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      if (sprayingPointerId === e.pointerId) {
        sprayingPointerId = null;
        if (pointerActive) {
          pointerActive = false;
          audioRef.current?.setSprayState(false, nozzleRef.current, 0);
        }
      }
      if (activePointers.size < 2) {
        pinching = false;
        lastPinchDist = 0;
      }
      if (activePointers.size === 0) {
        blockSprayUntilAllReleased = false;
      }
    };

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      hasInteracted = true;
      const rect = canvas.getBoundingClientRect();
      const viewX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * SURFACE_WIDTH;
      const viewY = ((e.clientY - rect.top) / Math.max(1, rect.height)) * SURFACE_HEIGHT;
      const anchorX = panX + viewX / zoom;
      const anchorY = panY + viewY / zoom;

      const factor = Math.exp(-e.deltaY * 0.0018);
      zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom * factor));
      panX = anchorX - viewX / zoom;
      panY = anchorY - viewY / zoom;
      clampPan();
      reportZoom();
    };

    canvas.addEventListener("pointerdown", handlePointerDown);
    canvas.addEventListener("pointermove", handlePointerMove);
    canvas.addEventListener("pointerup", endPointer);
    canvas.addEventListener("pointercancel", endPointer);
    canvas.addEventListener("wheel", handleWheel, { passive: false });

    let rafId = 0;

    const renderFrame = (now: number) => {
      // Continuous hold spraying even when finger pauses on a thick patch
      if (pointerActive && !completed) {
        applyAtSegment(pointerX, pointerY, pointerX, pointerY);
      }

      ctx.save();
      ctx.clearRect(0, 0, SURFACE_WIDTH, SURFACE_HEIGHT);

      if (shakeMag > 0.05 && !reducedMotionRef.current) {
        const sx = (Math.random() - 0.5) * shakeMag * 1.1;
        const sy = (Math.random() - 0.5) * shakeMag * 1.1;
        ctx.translate(sx, sy);
        shakeMag *= 0.72;
      } else {
        shakeMag = 0;
      }

      if (zoom > 1.001) {
        ctx.scale(zoom, zoom);
        ctx.translate(-panX, -panY);
      }

      // 1. Clean artwork underneath
      ctx.drawImage(cleanCanvas, 0, 0, SURFACE_WIDTH, SURFACE_HEIGHT);

      // 2. Grime layer on top
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(sim.canvas, 0, 0, SURFACE_WIDTH, SURFACE_HEIGHT);

      // 3. Spot Grime color-independent target rings
      if (now < spotterUntilRef.current && hotspotsRef.current.length > 0 && !completed) {
        const remainingFrac = (spotterUntilRef.current - now) / 3600;
        const pulse = reducedMotionRef.current ? 1 : 0.88 + Math.sin(now * 0.012) * 0.14;
        const alpha = Math.min(1, remainingFrac * 2.2);

        ctx.save();
        for (const spot of hotspotsRef.current) {
          const r = (spot.heavy ? 24 : 18) * pulse;
          ctx.strokeStyle = `rgba(15, 23, 42, ${alpha * 0.85})`;
          ctx.lineWidth = 5;
          ctx.setLineDash(spot.heavy ? [] : [6, 4]);
          ctx.beginPath();
          ctx.arc(spot.x, spot.y, r, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = `rgba(250, 204, 21, ${alpha})`;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(spot.x, spot.y, r, 0, Math.PI * 2);
          ctx.stroke();

          // Crosshair center tick (readable without color)
          ctx.setLineDash([]);
          ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(spot.x - 5, spot.y);
          ctx.lineTo(spot.x + 5, spot.y);
          ctx.moveTo(spot.x, spot.y - 5);
          ctx.lineTo(spot.x, spot.y + 5);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 4. Diegetic first-touch ripple cue before first press
      if (!hasInteracted && !completed) {
        const cx = SURFACE_WIDTH * 0.5;
        const cy = SURFACE_HEIGHT * 0.56;
        const t = reducedMotionRef.current ? 0.5 : (now % 1800) / 1800;
        const ringR = 18 + t * 34;

        ctx.save();
        ctx.strokeStyle = `rgba(255, 255, 255, ${(1 - t) * 0.9})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
        ctx.stroke();

        // Compact pill prompt
        ctx.fillStyle = "rgba(15, 23, 42, 0.84)";
        const pillW = 196;
        const pillH = 38;
        ctx.beginPath();
        ctx.roundRect(cx - pillW / 2, cy - pillH / 2, pillW, pillH, 19);
        ctx.fill();
        ctx.strokeStyle = "#38BDF8";
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = "#FFFFFF";
        ctx.font = "700 13px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("Press & drag to spray", cx, cy + 0.5);
        ctx.restore();
      }

      // 5. Active water / soap spray beam & nozzle tip
      if (pointerActive && !completed) {
        const activeNozzle = nozzleRef.current;
        const originX = SURFACE_WIDTH * 0.5 + (pointerX - SURFACE_WIDTH * 0.5) * 0.25;
        const originY = SURFACE_HEIGHT + 34;

        ctx.save();
        const spread = activeNozzle === "fan" ? 32 : activeNozzle === "soap" ? 38 : 9;
        const grad = ctx.createLinearGradient(originX, originY, pointerX, pointerY);
        if (activeNozzle === "soap") {
          grad.addColorStop(0, "rgba(168, 85, 247, 0.58)");
          grad.addColorStop(0.55, "rgba(233, 213, 255, 0.68)");
          grad.addColorStop(1, "rgba(255, 255, 255, 0.92)");
        } else {
          grad.addColorStop(0, "rgba(14, 165, 233, 0.7)");
          grad.addColorStop(0.6, "rgba(186, 230, 253, 0.55)");
          grad.addColorStop(1, "rgba(255, 255, 255, 0.85)");
        }

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(originX - 5, originY);
        ctx.lineTo(originX + 5, originY);
        ctx.lineTo(pointerX + spread * 0.5, pointerY);
        ctx.lineTo(pointerX - spread * 0.5, pointerY);
        ctx.closePath();
        ctx.fill();

        // Impact foam halo at touch point
        ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
        ctx.lineWidth = activeNozzle === "narrow" ? 3 : 2.5;
        ctx.beginPath();
        if (activeNozzle === "fan") {
          ctx.ellipse(pointerX, pointerY, 30, 14, 0, 0, Math.PI * 2);
        } else {
          ctx.arc(pointerX, pointerY, 11, 0, Math.PI * 2);
        }
        ctx.stroke();

        ctx.fillStyle = "rgba(224, 242, 254, 0.4)";
        ctx.fill();
        ctx.restore();
      }

      // 6. Particles (water mist, grime flecks, completion sparkles)
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i]!;
        p.life++;
        if (p.life >= p.maxLife) {
          particles.splice(i, 1);
          continue;
        }
        p.x += p.vx;
        p.y += p.vy;
        if (!p.isSparkle) {
          p.vy += 0.14;
        }
        const alpha = 1 - p.life / p.maxLife;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        if (p.isSparkle) {
          ctx.translate(p.x, p.y);
          ctx.beginPath();
          ctx.moveTo(0, -p.size);
          ctx.lineTo(p.size * 0.3, -p.size * 0.3);
          ctx.lineTo(p.size, 0);
          ctx.lineTo(p.size * 0.3, p.size * 0.3);
          ctx.lineTo(0, p.size);
          ctx.lineTo(-p.size * 0.3, p.size * 0.3);
          ctx.lineTo(-p.size, 0);
          ctx.lineTo(-p.size * 0.3, -p.size * 0.3);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 7. Completion sunlight sheen sweep
      if (completed && !reducedMotionRef.current) {
        const dt = (now - completeAnimStart) / 900;
        if (dt >= 0 && dt <= 1) {
          const sweepX = -120 + dt * (SURFACE_WIDTH + 240);
          const sheenGrad = ctx.createLinearGradient(sweepX - 50, 0, sweepX + 50, SURFACE_HEIGHT);
          sheenGrad.addColorStop(0, "rgba(255,255,255,0)");
          sheenGrad.addColorStop(0.5, "rgba(255,255,255,0.45)");
          sheenGrad.addColorStop(1, "rgba(255,255,255,0)");
          ctx.fillStyle = sheenGrad;
          ctx.fillRect(0, 0, SURFACE_WIDTH, SURFACE_HEIGHT);
        }
      }

      ctx.restore();

      // Un-zoomed overlay hint if plain water hits soap-required grime
      if (now < soapHintUntil && !completed) {
        ctx.save();
        const cx = SURFACE_WIDTH * 0.5;
        const cy = 34;
        const pillW = 248;
        const pillH = 34;
        ctx.fillStyle = "rgba(88, 28, 135, 0.92)";
        ctx.beginPath();
        ctx.roundRect(cx - pillW / 2, cy - pillH / 2, pillW, pillH, 17);
        ctx.fill();
        ctx.strokeStyle = "#E9D5FF";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = "#FFFFFF";
        ctx.font = "700 13px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("Thick grime · Coat with Soap first!", cx, cy + 0.5);
        ctx.restore();
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    const engineForCleanup = audioRef.current;

    return () => {
      cancelAnimationFrame(rafId);
      canvas.removeEventListener("pointerdown", handlePointerDown);
      canvas.removeEventListener("pointermove", handlePointerMove);
      canvas.removeEventListener("pointerup", endPointer);
      canvas.removeEventListener("pointercancel", endPointer);
      canvas.removeEventListener("wheel", handleWheel);
      resetZoomRef.current = null;
      engineForCleanup?.setSprayState(false, nozzleRef.current, 0);
    };
  }, [job, resetKey, audioRef]);

  return (
    <div className="relative flex h-full w-full items-center justify-center">
      <div className="relative flex h-full max-h-full max-w-full items-center justify-center">
        <canvas
          ref={canvasRef}
          width={SURFACE_WIDTH}
          height={SURFACE_HEIGHT}
          aria-label={`Powerwashing surface for ${job.title}. Drag across the surface to spray away grime, or pinch with two fingers to zoom.`}
          className={`max-h-full max-w-full aspect-[3/4] touch-none select-none rounded-2xl border-2 shadow-lg outline-none transition-shadow [-webkit-tap-highlight-color:transparent] focus:outline-none ${
            isCompleted
              ? "border-emerald-400 shadow-emerald-500/20"
              : "border-slate-300 shadow-slate-900/15"
          }`}
          style={{ width: "auto", height: "100%" }}
        />
        {displayZoom > 1.05 && (
          <button
            type="button"
            onClick={() => resetZoomRef.current?.()}
            aria-label="Reset zoom to 1x"
            className="animate-pop-in absolute right-2.5 top-2.5 z-10 rounded-full border border-slate-700/20 bg-slate-900/80 px-2.5 py-1 text-[11px] font-bold text-white shadow-sm backdrop-blur-xs transition active:scale-95 hover:bg-slate-900"
          >
            {displayZoom.toFixed(1)}× · Reset
          </button>
        )}
      </div>
    </div>
  );
}

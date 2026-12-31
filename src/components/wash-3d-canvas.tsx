"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import type { WashAudioEngine } from "@/lib/audio-engine";
import type { JobDefinition, NozzleType } from "@/lib/game-data";
import { Item3DSimulation } from "@/lib/item-grime-engine";
import { computePrecisionBreakdown, type PrecisionBreakdown } from "@/lib/precision";

export type ItemInteractionMode = "spray" | "rotate";

interface Particle2D {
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

interface Wash3DCanvasProps {
  job: JobDefinition;
  resetKey: number;
  nozzle: NozzleType;
  interactionMode: ItemInteractionMode;
  initialSnapshot?: string;
  spotterTrigger: number;
  reducedMotion: boolean;
  audioRef: RefObject<WashAudioEngine | null>;
  isCompleted: boolean;
  onProgress: (percent: number, elapsedSeconds: number, grimeSnapshot?: string) => void;
  onComplete: (stats: {
    elapsedSeconds: number;
    efficiency: number;
    precisionBreakdown: PrecisionBreakdown;
  }) => void;
}

const MILESTONES = [25, 50, 75, 90];

export function Wash3DCanvas({
  job,
  resetKey,
  nozzle,
  interactionMode,
  initialSnapshot,
  spotterTrigger,
  reducedMotion,
  audioRef,
  isCompleted,
  onProgress,
  onComplete,
}: Wash3DCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const webglCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const nozzleRef = useRef<NozzleType>(nozzle);
  const modeRef = useRef<ItemInteractionMode>(interactionMode);
  const reducedMotionRef = useRef(reducedMotion);
  const onProgressRef = useRef(onProgress);
  const onCompleteRef = useRef(onComplete);
  const initialSnapshotRef = useRef(initialSnapshot);

  useEffect(() => {
    nozzleRef.current = nozzle;
  }, [nozzle]);

  useEffect(() => {
    modeRef.current = interactionMode;
  }, [interactionMode]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    onProgressRef.current = onProgress;
  }, [onProgress]);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    initialSnapshotRef.current = initialSnapshot;
  }, [initialSnapshot]);

  const spotterUntilRef = useRef(0);
  const spotTargetRef = useRef<THREE.Vector3 | null>(null);
  const simRef = useRef<Item3DSimulation | null>(null);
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
    const found = sim.findDirtiestPartWorldPosition();
    spotTargetRef.current = found ? found.pos : null;
    spotterUntilRef.current = performance.now() + 3600;
  }, [spotterTrigger]);

  useEffect(() => {
    const container = containerRef.current;
    const webglCanvas = webglCanvasRef.current;
    const overlayCanvas = overlayCanvasRef.current;
    if (!container || !webglCanvas || !overlayCanvas) return;
    const overlayCtx = overlayCanvas.getContext("2d");
    if (!overlayCtx) return;

    const fidelity = job.itemFidelity ?? {
      grimeResolution: 52,
      geometrySegments: 18,
      pixelRatioCap: 1.75,
      cleanTargetPercent: 98.0,
    };

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 3 / 4, 0.1, 40);
    camera.position.set(0, 0.35, 5.15);
    camera.lookAt(0, 0, 0);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: webglCanvas,
        antialias: true,
        alpha: false,
        powerPreference: "high-performance",
      });
    } catch {
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, fidelity.pixelRatioCap);
    renderer.setPixelRatio(dpr);
    renderer.setClearColor(0xeef4fa, 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    // Bright studio outdoor lighting so clean vs dirty contrast pops from every angle
    const hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x94a3b8, 1.35);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.45);
    keyLight.position.set(3.5, 5.0, 4.5);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xe0f2fe, 0.8);
    fillLight.position.set(-4.0, 2.0, -3.5);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xfef3c7, 0.55);
    rimLight.position.set(0, -3.5, 3.0);
    scene.add(rimLight);

    // Subtle ground pedestal shadow disc underneath the 3D item
    const shadowGeo = new THREE.CircleGeometry(1.55, 32);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x0f172a,
      transparent: true,
      opacity: 0.12,
    });
    const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = -1.48;
    scene.add(shadowDisc);

    const sim = new Item3DSimulation(job, resetKey === 0 ? initialSnapshotRef.current : undefined);
    simRef.current = sim;
    scene.add(sim.root);

    // Initial turntable angle & camera zoom distance
    const DEFAULT_CAM_Z = 5.15;
    const MIN_CAM_Z = 2.6;
    const MAX_CAM_Z = 7.6;
    let camZ = DEFAULT_CAM_Z;
    let lastPinchDist = 0;
    let lastReportedZoom = 1;

    const reportZoom = () => {
      const z = Math.round((DEFAULT_CAM_Z / camZ) * 10) / 10;
      if (Math.abs(z - lastReportedZoom) >= 0.09) {
        lastReportedZoom = z;
        setZoomState({ key: `${job.id}:${resetKey}`, value: z });
      }
    };

    resetZoomRef.current = () => {
      camZ = DEFAULT_CAM_Z;
      lastReportedZoom = 1;
      setZoomState({ key: `${job.id}:${resetKey}`, value: 1 });
    };

    let rotY = 0.42;
    let rotX = 0.16;
    sim.root.rotation.set(rotX, rotY, 0);

    // Report restored initial percent if resuming partial clean state
    const initialPercent = sim.getPercentClean();
    if (initialPercent > 0) {
      onProgressRef.current(initialPercent, 0);
    }

    const resize = () => {
      const w = Math.max(120, Math.round(webglCanvas.clientWidth || container.clientWidth));
      const h = Math.max(160, Math.round(webglCanvas.clientHeight || container.clientHeight));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      overlayCanvas.width = Math.round(w * dpr);
      overlayCanvas.height = Math.round(h * dpr);
    };
    resize();

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);

    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();

    // Pointer & multi-touch gesture state machine
    const activePointers = new Map<number, { x: number; y: number }>();
    let sprayingPointerId: number | null = null;
    let rotatingPointerId: number | null = null;
    let twoFingerRotating = false;
    let blockSprayUntilAllReleased = false;
    let lastRotateX = 0;
    let lastRotateY = 0;

    let hasInteracted = false;
    let sprayScreenX = 0;
    let sprayScreenY = 0;
    let prevSprayX = 0;
    let prevSprayY = 0;
    let sprayHittingObject = false;

    let startedAt: number | null = null;
    let completed = false;
    let lastMilestoneIdx = -1;
    let lastProgressAt = 0;
    let lastSnapshotAt = 0;
    let shakeMag = 0;
    let soapHintUntil = 0;
    let sprayFrames = 0;
    let productiveFrames = 0;

    const particles: Particle2D[] = [];

    const getLocalPos = (clientX: number, clientY: number) => {
      const rect = overlayCanvas.getBoundingClientRect();
      return {
        x: clientX - rect.left,
        y: clientY - rect.top,
        w: Math.max(1, rect.width),
        h: Math.max(1, rect.height),
      };
    };

    const spawnParticles = (x: number, y: number, activeNozzle: NozzleType, grimeRemoved: number) => {
      if (reducedMotionRef.current) return;
      const count = activeNozzle === "narrow" ? 4 : 3;
      const [gr, gg, gb] = job.grimeColor;
      for (let i = 0; i < count; i++) {
        if (particles.length > 85) break;
        const a = Math.random() * Math.PI * 2;
        const sp = activeNozzle === "narrow" ? 2.0 + Math.random() * 3.0 : 1.2 + Math.random() * 2.2;
        const isGrime = grimeRemoved > 30 && i === 0;
        const isSoap = activeNozzle === "soap";
        particles.push({
          x: x + (Math.random() - 0.5) * (activeNozzle === "narrow" ? 8 : 26),
          y: y + (Math.random() - 0.5) * 10,
          vx: Math.cos(a) * (isSoap ? sp * 0.65 : sp),
          vy: Math.sin(a) * (isSoap ? sp * 0.65 : sp) - (isSoap ? 1.1 : 0.7),
          life: 0,
          maxLife: isSoap ? 22 + Math.random() * 14 : 14 + Math.random() * 14,
          size: isSoap ? 3.2 + Math.random() * 1.6 : isGrime ? 2.8 : 2.1,
          color: isSoap
            ? i % 2 === 0
              ? "rgba(255,255,255,0.92)"
              : "rgba(216,180,254,0.88)"
            : isGrime
              ? `rgba(${gr},${gg},${gb},0.88)`
              : i % 2 === 0
                ? "rgba(224,242,254,0.92)"
                : "rgba(56,189,248,0.85)",
        });
      }
    };

    const spawnCompletionSparkles = () => {
      if (reducedMotionRef.current) return;
      const rect = overlayCanvas.getBoundingClientRect();
      for (let i = 0; i < 36; i++) {
        particles.push({
          x: Math.random() * rect.width,
          y: Math.random() * rect.height,
          vx: (Math.random() - 0.5) * 1.5,
          vy: -0.6 - Math.random() * 1.7,
          life: 0,
          maxLife: 36 + Math.random() * 24,
          size: 4 + Math.random() * 4,
          color: i % 2 === 0 ? "#FEF08A" : "#FFFFFF",
          isSparkle: true,
        });
      }
    };

    const raycastSprayPoint = (
      sx: number,
      sy: number,
      w: number,
      h: number,
      activeNozzle: NozzleType,
    ): { grimeRemoved: number; soapApplied: number; needsSoapHit: boolean; heavyBreakthrough: boolean; hit: boolean } => {
      // Fan and Soap nozzles cast 3 tightly offset rays for controlled wide coverage
      const offsets =
        activeNozzle === "fan" || activeNozzle === "soap"
          ? [
              [0, 0],
              [-7, 0],
              [7, 0],
            ]
          : [[0, 0]];

      let totalRemoved = 0;
      let totalSoap = 0;
      let anyNeedsSoap = false;
      let anyHeavy = false;
      let anyHit = false;

      for (const [ox, oy] of offsets) {
        const px = sx + ox!;
        const py = sy + oy!;
        ndc.set((px / w) * 2 - 1, -(py / h) * 2 + 1);
        raycaster.setFromCamera(ndc, camera);
        const hits = raycaster.intersectObjects(sim.washableMeshes, false);
        const first = hits[0];
        if (!first || !first.uv) continue;
        anyHit = true;
        const partIdx = first.object.userData.partIndex as number;
        const res = sim.applySprayAtUV(partIdx, first.uv.x, first.uv.y, activeNozzle);
        totalRemoved += res.grimeRemoved;
        totalSoap += res.soapApplied ?? 0;
        if (res.needsSoapHit) anyNeedsSoap = true;
        if (res.heavyBreakthrough) anyHeavy = true;
      }

      return {
        grimeRemoved: totalRemoved,
        soapApplied: totalSoap,
        needsSoapHit: anyNeedsSoap,
        heavyBreakthrough: anyHeavy,
        hit: anyHit,
      };
    };

    const applySpraySegment = (x0: number, y0: number, x1: number, y1: number) => {
      if (completed) return;
      if (startedAt === null) startedAt = performance.now();

      const rect = overlayCanvas.getBoundingClientRect();
      const w = Math.max(1, rect.width);
      const h = Math.max(1, rect.height);
      const activeNozzle = nozzleRef.current;

      const dist = Math.hypot(x1 - x0, y1 - y0);
      const stepPx = activeNozzle === "fan" ? 8 : 5;
      const steps = Math.min(10, Math.max(1, Math.ceil(dist / stepPx)));

      let grimeRemoved = 0;
      let soapApplied = 0;
      let anyNeedsSoap = false;
      let heavyBreakthrough = false;
      let hitAny = false;

      for (let s = 0; s <= steps; s++) {
        const t = steps === 0 ? 1 : s / steps;
        const sx = x0 + (x1 - x0) * t;
        const sy = y0 + (y1 - y0) * t;
        const r = raycastSprayPoint(sx, sy, w, h, activeNozzle);
        grimeRemoved += r.grimeRemoved;
        soapApplied += r.soapApplied;
        if (r.needsSoapHit) anyNeedsSoap = true;
        if (r.heavyBreakthrough) heavyBreakthrough = true;
        if (r.hit) hitAny = true;
      }

      sprayHittingObject = hitAny;
      sprayFrames++;
      if (grimeRemoved > 0 || soapApplied > 0) productiveFrames++;
      if (anyNeedsSoap && grimeRemoved === 0 && activeNozzle !== "soap") {
        soapHintUntil = performance.now() + 1700;
      }

      const intensity = Math.min(1, grimeRemoved / 1800);
      audioRef.current?.setSprayState(true, activeNozzle, hitAny ? Math.max(0.15, intensity) : 0.05);
      if (hitAny) {
        spawnParticles(x1, y1, activeNozzle, grimeRemoved);
      }

      if (heavyBreakthrough) {
        audioRef.current?.playBreakthrough();
        if (!reducedMotionRef.current) {
          shakeMag = Math.min(0.65, shakeMag + 0.25);
        }
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
          try {
            navigator.vibrate(10);
          } catch {
            // ignore
          }
        }
      }

      const percentClean = sim.getPercentClean();
      for (let i = lastMilestoneIdx + 1; i < MILESTONES.length; i++) {
        if (percentClean >= MILESTONES[i]!) {
          lastMilestoneIdx = i;
          audioRef.current?.playMilestone(i);
        }
      }

      const now = performance.now();
      const elapsedSeconds = startedAt ? Math.max(1, Math.round((now - startedAt) / 1000)) : 0;

      if (sim.isComplete()) {
        completed = true;
        // Measure edge/corner/side precision BEFORE wiping final sliver
        const edgeStats = sim.getEdgeCornerStats();
        const precisionBreakdown = computePrecisionBreakdown({
          edgeCornerPercent: edgeStats.edgeCornerPercent,
          surfacePercent: edgeStats.surfacePercent,
          sprayFrames,
          productiveFrames,
          gaps: edgeStats.gaps,
          jobType: "item",
        });
        sim.clearAllRemaining();
        sprayingPointerId = null;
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

      if (now - lastProgressAt > 90) {
        lastProgressAt = now;
        const shouldSnapshot = now - lastSnapshotAt > 2500;
        if (shouldSnapshot) lastSnapshotAt = now;
        onProgressRef.current(
          percentClean,
          elapsedSeconds,
          shouldSnapshot ? sim.serializeSnapshot() : undefined,
        );
      }
    };

    const getTwoFingerMidpoint = () => {
      const pts = Array.from(activePointers.values());
      const a = pts[0]!;
      const b = pts[1]!;
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    };

    const getTwoFingerDistance = () => {
      const pts = Array.from(activePointers.values());
      const a = pts[0]!;
      const b = pts[1]!;
      return Math.hypot(a.x - b.x, a.y - b.y);
    };

    const stopSpraying = () => {
      if (sprayingPointerId !== null) {
        sprayingPointerId = null;
        sprayHittingObject = false;
        audioRef.current?.setSprayState(false, nozzleRef.current, 0);
        if (!completed) {
          const elapsed = startedAt ? Math.max(1, Math.round((performance.now() - startedAt) / 1000)) : 0;
          onProgressRef.current(sim.getPercentClean(), elapsed, sim.serializeSnapshot());
        }
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      e.preventDefault();
      hasInteracted = true;
      overlayCanvas.setPointerCapture(e.pointerId);
      const pos = getLocalPos(e.clientX, e.clientY);
      activePointers.set(e.pointerId, { x: pos.x, y: pos.y });

      // 2+ fingers ALWAYS cancels spraying immediately and switches to two-finger rotation + pinch zoom
      if (activePointers.size >= 2) {
        stopSpraying();
        rotatingPointerId = null;
        twoFingerRotating = true;
        blockSprayUntilAllReleased = true;
        const mid = getTwoFingerMidpoint();
        lastRotateX = mid.x;
        lastRotateY = mid.y;
        lastPinchDist = getTwoFingerDistance();
        return;
      }

      // Single pointer press
      const wantsRotate =
        modeRef.current === "rotate" || e.button === 2 || e.shiftKey || completed;

      if (wantsRotate) {
        stopSpraying();
        rotatingPointerId = e.pointerId;
        lastRotateX = pos.x;
        lastRotateY = pos.y;
        return;
      }

      // Spray mode: only start spraying if not blocked after a two-finger gesture
      if (!blockSprayUntilAllReleased) {
        sprayingPointerId = e.pointerId;
        sprayScreenX = pos.x;
        sprayScreenY = pos.y;
        prevSprayX = pos.x;
        prevSprayY = pos.y;
        applySpraySegment(pos.x, pos.y, pos.x, pos.y);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!activePointers.has(e.pointerId)) return;
      e.preventDefault();
      const pos = getLocalPos(e.clientX, e.clientY);
      activePointers.set(e.pointerId, { x: pos.x, y: pos.y });

      if (twoFingerRotating && activePointers.size >= 2) {
        const mid = getTwoFingerMidpoint();
        const dist = getTwoFingerDistance();
        const dx = mid.x - lastRotateX;
        const dy = mid.y - lastRotateY;
        lastRotateX = mid.x;
        lastRotateY = mid.y;
        rotY += dx * 0.013;
        rotX = Math.max(-1.5, Math.min(1.5, rotX + dy * 0.012));

        // Pinch-to-zoom smoothly adjusts camera distance
        if (lastPinchDist > 8 && dist > 8) {
          const ratio = lastPinchDist / dist;
          camZ = Math.max(MIN_CAM_Z, Math.min(MAX_CAM_Z, camZ * ratio));
          reportZoom();
        }
        lastPinchDist = dist;
        return;
      }

      if (rotatingPointerId === e.pointerId) {
        const dx = pos.x - lastRotateX;
        const dy = pos.y - lastRotateY;
        lastRotateX = pos.x;
        lastRotateY = pos.y;
        rotY += dx * 0.012;
        rotX = Math.max(-1.5, Math.min(1.5, rotX + dy * 0.011));
        return;
      }

      if (sprayingPointerId === e.pointerId && !blockSprayUntilAllReleased && !completed) {
        prevSprayX = sprayScreenX;
        prevSprayY = sprayScreenY;
        sprayScreenX = pos.x;
        sprayScreenY = pos.y;
        applySpraySegment(prevSprayX, prevSprayY, sprayScreenX, sprayScreenY);
      }
    };

    const handlePointerEnd = (e: PointerEvent) => {
      activePointers.delete(e.pointerId);
      try {
        overlayCanvas.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }

      if (sprayingPointerId === e.pointerId) {
        stopSpraying();
      }
      if (rotatingPointerId === e.pointerId) {
        rotatingPointerId = null;
      }

      if (activePointers.size < 2) {
        twoFingerRotating = false;
        lastPinchDist = 0;
      }

      // Spraying resumes ONLY on a fresh press after ALL fingers are lifted
      if (activePointers.size === 0) {
        blockSprayUntilAllReleased = false;
      }
    };

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      hasInteracted = true;
      const factor = Math.exp(e.deltaY * 0.0018);
      camZ = Math.max(MIN_CAM_Z, Math.min(MAX_CAM_Z, camZ * factor));
      reportZoom();
    };

    const handleContextMenu = (e: MouseEvent) => e.preventDefault();

    overlayCanvas.addEventListener("pointerdown", handlePointerDown);
    overlayCanvas.addEventListener("pointermove", handlePointerMove);
    overlayCanvas.addEventListener("pointerup", handlePointerEnd);
    overlayCanvas.addEventListener("pointercancel", handlePointerEnd);
    overlayCanvas.addEventListener("wheel", handleWheel, { passive: false });
    overlayCanvas.addEventListener("contextmenu", handleContextMenu);

    let rafId = 0;

    const renderFrame = (now: number) => {
      // Continuous hold spraying while finger is held on the object
      if (sprayingPointerId !== null && !blockSprayUntilAllReleased && !completed) {
        applySpraySegment(sprayScreenX, sprayScreenY, sprayScreenX, sprayScreenY);
      }

      // Subtle idle rotation on completion (respecting reduced-motion)
      if (completed && !reducedMotionRef.current && rotatingPointerId === null && !twoFingerRotating) {
        rotY += 0.006;
      }

      sim.root.rotation.set(rotX, rotY, 0);

      const baseCamY = 0.35 * (camZ / DEFAULT_CAM_Z);
      camera.position.z = camZ;
      if (shakeMag > 0.05 && !reducedMotionRef.current) {
        camera.position.x = (Math.random() - 0.5) * shakeMag * 0.012;
        camera.position.y = baseCamY + (Math.random() - 0.5) * shakeMag * 0.012;
        shakeMag *= 0.72;
      } else {
        camera.position.x = 0;
        camera.position.y = baseCamY;
        shakeMag = 0;
      }

      renderer.render(scene, camera);

      // Draw 2D HUD overlay (water beam, particles, spotter, first-touch hint)
      const rect = overlayCanvas.getBoundingClientRect();
      const w = Math.max(1, rect.width);
      const h = Math.max(1, rect.height);
      overlayCtx.save();
      overlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      overlayCtx.clearRect(0, 0, w, h);

      // 1. Spot Grime 3D target indicator
      if (now < spotterUntilRef.current && spotTargetRef.current && !completed) {
        const remainingFrac = (spotterUntilRef.current - now) / 3600;
        const alpha = Math.min(1, remainingFrac * 2.2);
        const worldPos = spotTargetRef.current.clone();
        const projected = worldPos.clone().project(camera);
        const px = (projected.x * 0.5 + 0.5) * w;
        const py = (-projected.y * 0.5 + 0.5) * h;

        // Check if dirtiest part is on the back hemisphere relative to camera
        const isBehind = worldPos.z < -0.15;
        const pulse = reducedMotionRef.current ? 1 : 0.9 + Math.sin(now * 0.012) * 0.14;

        overlayCtx.save();
        if (isBehind) {
          overlayCtx.fillStyle = `rgba(15, 23, 42, ${alpha * 0.9})`;
          const pillW = 166;
          const pillH = 32;
          overlayCtx.beginPath();
          overlayCtx.roundRect(w / 2 - pillW / 2, 14, pillW, pillH, 16);
          overlayCtx.fill();
          overlayCtx.strokeStyle = `rgba(250, 204, 21, ${alpha})`;
          overlayCtx.lineWidth = 2;
          overlayCtx.stroke();

          overlayCtx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
          overlayCtx.font = "700 12px system-ui, sans-serif";
          overlayCtx.textAlign = "center";
          overlayCtx.textBaseline = "middle";
          overlayCtx.fillText("↻ Grime on far side", w / 2, 30);
        } else {
          const r = 24 * pulse;
          overlayCtx.strokeStyle = `rgba(15, 23, 42, ${alpha * 0.85})`;
          overlayCtx.lineWidth = 5;
          overlayCtx.beginPath();
          overlayCtx.arc(px, py, r, 0, Math.PI * 2);
          overlayCtx.stroke();

          overlayCtx.strokeStyle = `rgba(250, 204, 21, ${alpha})`;
          overlayCtx.lineWidth = 2.5;
          overlayCtx.beginPath();
          overlayCtx.arc(px, py, r, 0, Math.PI * 2);
          overlayCtx.stroke();

          overlayCtx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
          overlayCtx.lineWidth = 2;
          overlayCtx.beginPath();
          overlayCtx.moveTo(px - 6, py);
          overlayCtx.lineTo(px + 6, py);
          overlayCtx.moveTo(px, py - 6);
          overlayCtx.lineTo(px, py + 6);
          overlayCtx.stroke();
        }
        overlayCtx.restore();
      }

      // 2. Subtle diegetic first-touch cue before first press
      if (!hasInteracted && !completed) {
        const cx = w * 0.5;
        const cy = h * 0.84;
        overlayCtx.save();
        overlayCtx.fillStyle = "rgba(15, 23, 42, 0.84)";
        const pillW = 216;
        const pillH = 34;
        overlayCtx.beginPath();
        overlayCtx.roundRect(cx - pillW / 2, cy - pillH / 2, pillW, pillH, 17);
        overlayCtx.fill();
        overlayCtx.strokeStyle = "#38BDF8";
        overlayCtx.lineWidth = 2;
        overlayCtx.stroke();

        overlayCtx.fillStyle = "#FFFFFF";
        overlayCtx.font = "700 12px system-ui, sans-serif";
        overlayCtx.textAlign = "center";
        overlayCtx.textBaseline = "middle";
        overlayCtx.fillText("Drag to spray · 2 fingers to spin", cx, cy + 0.5);
        overlayCtx.restore();
      }

      // 2b. Compact hint when plain water deflects off stubborn soap-required grime
      if (now < soapHintUntil && !completed) {
        const cx = w * 0.5;
        const cy = 28;
        overlayCtx.save();
        overlayCtx.fillStyle = "rgba(88, 28, 135, 0.92)";
        const pillW = 224;
        const pillH = 30;
        overlayCtx.beginPath();
        overlayCtx.roundRect(cx - pillW / 2, cy - pillH / 2, pillW, pillH, 15);
        overlayCtx.fill();
        overlayCtx.strokeStyle = "#E9D5FF";
        overlayCtx.lineWidth = 1.5;
        overlayCtx.stroke();
        overlayCtx.fillStyle = "#FFFFFF";
        overlayCtx.font = "700 11.5px system-ui, sans-serif";
        overlayCtx.textAlign = "center";
        overlayCtx.textBaseline = "middle";
        overlayCtx.fillText("Thick grime · Coat with Soap first!", cx, cy + 0.5);
        overlayCtx.restore();
      }

      // 3. Active pressurized water / soap spray beam following finger directly
      if (sprayingPointerId !== null && !completed) {
        const activeNozzle = nozzleRef.current;
        const originX = w * 0.5 + (sprayScreenX - w * 0.5) * 0.25;
        const originY = h + 28;
        const spread = activeNozzle === "fan" ? 26 : activeNozzle === "soap" ? 30 : 8;

        overlayCtx.save();
        const grad = overlayCtx.createLinearGradient(originX, originY, sprayScreenX, sprayScreenY);
        if (activeNozzle === "soap") {
          grad.addColorStop(0, "rgba(168, 85, 247, 0.62)");
          grad.addColorStop(0.6, "rgba(233, 213, 255, 0.68)");
          grad.addColorStop(1, "rgba(255, 255, 255, 0.92)");
        } else {
          grad.addColorStop(0, "rgba(14, 165, 233, 0.72)");
          grad.addColorStop(0.65, "rgba(186, 230, 253, 0.55)");
          grad.addColorStop(1, "rgba(255, 255, 255, 0.88)");
        }

        overlayCtx.fillStyle = grad;
        overlayCtx.beginPath();
        overlayCtx.moveTo(originX - 5, originY);
        overlayCtx.lineTo(originX + 5, originY);
        overlayCtx.lineTo(sprayScreenX + spread * 0.5, sprayScreenY);
        overlayCtx.lineTo(sprayScreenX - spread * 0.5, sprayScreenY);
        overlayCtx.closePath();
        overlayCtx.fill();

        overlayCtx.strokeStyle = sprayHittingObject
          ? "rgba(255, 255, 255, 0.94)"
          : "rgba(186, 230, 253, 0.6)";
        overlayCtx.lineWidth = activeNozzle === "narrow" ? 2.8 : 2.2;
        overlayCtx.beginPath();
        if (activeNozzle === "fan") {
          overlayCtx.ellipse(sprayScreenX, sprayScreenY, 20, 10, 0, 0, Math.PI * 2);
        } else {
          overlayCtx.arc(sprayScreenX, sprayScreenY, 8.5, 0, Math.PI * 2);
        }
        overlayCtx.stroke();
        overlayCtx.restore();
      }

      // 4. Water mist, grime flecks & completion sparkles
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i]!;
        p.life++;
        if (p.life >= p.maxLife) {
          particles.splice(i, 1);
          continue;
        }
        p.x += p.vx;
        p.y += p.vy;
        if (!p.isSparkle) p.vy += 0.14;

        overlayCtx.save();
        overlayCtx.globalAlpha = 1 - p.life / p.maxLife;
        overlayCtx.fillStyle = p.color;
        if (p.isSparkle) {
          overlayCtx.translate(p.x, p.y);
          overlayCtx.beginPath();
          overlayCtx.moveTo(0, -p.size);
          overlayCtx.lineTo(p.size * 0.3, -p.size * 0.3);
          overlayCtx.lineTo(p.size, 0);
          overlayCtx.lineTo(p.size * 0.3, p.size * 0.3);
          overlayCtx.lineTo(0, p.size);
          overlayCtx.lineTo(-p.size * 0.3, p.size * 0.3);
          overlayCtx.lineTo(-p.size, 0);
          overlayCtx.lineTo(-p.size * 0.3, -p.size * 0.3);
          overlayCtx.closePath();
          overlayCtx.fill();
        } else {
          overlayCtx.beginPath();
          overlayCtx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          overlayCtx.fill();
        }
        overlayCtx.restore();
      }

      overlayCtx.restore();
      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    const engineForCleanup = audioRef.current;

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      overlayCanvas.removeEventListener("pointerdown", handlePointerDown);
      overlayCanvas.removeEventListener("pointermove", handlePointerMove);
      overlayCanvas.removeEventListener("pointerup", handlePointerEnd);
      overlayCanvas.removeEventListener("pointercancel", handlePointerEnd);
      overlayCanvas.removeEventListener("wheel", handleWheel);
      overlayCanvas.removeEventListener("contextmenu", handleContextMenu);
      resetZoomRef.current = null;
      engineForCleanup?.setSprayState(false, nozzleRef.current, 0);
      sim.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
      renderer.dispose();
    };
  }, [job, resetKey, audioRef]);

  return (
    <div
      ref={containerRef}
      className={`relative isolate aspect-[3/4] h-full max-h-full max-w-full overflow-hidden rounded-2xl border-2 bg-slate-100 shadow-lg outline-none transition-shadow [-webkit-tap-highlight-color:transparent] focus:outline-none ${
        isCompleted
          ? "border-emerald-400 shadow-emerald-500/20"
          : interactionMode === "rotate"
            ? "border-amber-400 shadow-amber-500/15"
            : "border-slate-300 shadow-slate-900/15"
      }`}
    >
      <canvas
        ref={webglCanvasRef}
        className="block h-full w-full outline-none [-webkit-tap-highlight-color:transparent] focus:outline-none"
      />
      <canvas
        ref={overlayCanvasRef}
        aria-label={`3D powerwashing item for ${job.title}. Currently in ${
          interactionMode === "spray" ? "Spray" : "Rotate"
        } mode. Drag to ${interactionMode === "spray" ? "spray grime" : "spin the object"}, or pinch with two fingers to zoom and spin anytime.`}
        className="absolute inset-0 block h-full w-full touch-none select-none outline-none [-webkit-tap-highlight-color:transparent] focus:outline-none"
      />
      {Math.abs(displayZoom - 1) >= 0.09 && (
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
  );
}

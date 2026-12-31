import * as THREE from "three";
import {
  mulberry32,
  type ItemSubject,
  type JobDefinition,
  type NozzleType,
} from "./game-data";
import type { EdgeCornerStats } from "./precision";

export interface WashablePart {
  id: string;
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  imageData: ImageData;
  texture: THREE.CanvasTexture;
  res: number;
  wrapU: boolean;
  cleanRgb: [number, number, number];
  grime: Uint8Array;
  stubborn: Uint8Array;
  soap: Uint8Array;
  reachable: Uint8Array;
  noise: Uint8Array;
  initialGrimeSum: number;
  remainingGrimeSum: number;
  faceInitial: Float64Array;
  faceRemaining: Float64Array;
  areaWeight: number;
  surfaceArea: number;
}

export interface ItemSprayResult {
  grimeRemoved: number;
  heavyBreakthrough: boolean;
  needsSoapHit?: boolean;
  soapApplied?: number;
  percentClean: number;
}

/**
 * Remaps BoxGeometry's 6 faces into a non-overlapping 3x2 UV atlas
 * so spraying the front face never cleans the back or side faces.
 */
function applyAtlasBoxUVs(geo: THREE.BoxGeometry): THREE.BoxGeometry {
  const uv = geo.attributes.uv;
  if (!uv) return geo;
  for (let face = 0; face < 6; face++) {
    const col = face % 3;
    const row = Math.floor(face / 3);
    const uMin = col / 3 + 0.005;
    const uMax = (col + 1) / 3 - 0.005;
    const vMin = row / 2 + 0.005;
    const vMax = (row + 1) / 2 - 0.005;

    for (let i = 0; i < 4; i++) {
      const idx = face * 4 + i;
      const u = uv.getX(idx);
      const v = uv.getY(idx);
      uv.setXY(idx, uMin + u * (uMax - uMin), vMin + v * (vMax - vMin));
    }
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Remaps CylinderGeometry caps into lower V band (0..0.32) and barrel into (0.34..1.0)
 * so top/bottom caps don't overlap the barrel UV.
 */
function applySeparateCylinderUVs(geo: THREE.CylinderGeometry): THREE.CylinderGeometry {
  const uv = geo.attributes.uv;
  const groups = geo.groups;
  const index = geo.index;
  if (!uv || !index || groups.length === 0) return geo;

  const visited = new Uint8Array(uv.count);
  for (const grp of groups) {
    const matIdx = grp.materialIndex ?? 0; // 0 = side, 1 = top cap, 2 = bottom cap
    const end = grp.start + grp.count;
    for (let i = grp.start; i < end; i++) {
      const vIdx = index.getX(i);
      if (visited[vIdx]) continue;
      visited[vIdx] = 1;
      const u = uv.getX(vIdx);
      const v = uv.getY(vIdx);
      if (matIdx === 0) {
        uv.setXY(vIdx, u, 0.34 + v * 0.65);
      } else if (matIdx === 1) {
        uv.setXY(vIdx, u * 0.48 + 0.01, v * 0.31 + 0.01);
      } else {
        uv.setXY(vIdx, 0.51 + u * 0.48, v * 0.31 + 0.01);
      }
    }
  }
  uv.needsUpdate = true;
  return geo;
}

function hexToRgb(hex: number): [number, number, number] {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

/**
 * Classifies a world-space surface normal into 1..6 cardinal face buckets:
 * 1=+X (right), 2=-X (left), 3=+Y (top), 4=-Y (bottom), 5=+Z (front), 6=-Z (back)
 */
function classifyFaceBucket(n: THREE.Vector3): number {
  const ax = Math.abs(n.x);
  const ay = Math.abs(n.y);
  const az = Math.abs(n.z);
  if (ay >= ax && ay >= az) {
    return n.y >= 0 ? 3 : 4;
  }
  if (ax >= ay && ax >= az) {
    return n.x >= 0 ? 1 : 2;
  }
  return n.z >= 0 ? 5 : 6;
}

export class Item3DSimulation {
  public readonly root = new THREE.Group();
  public readonly parts: WashablePart[] = [];
  public readonly washableMeshes: THREE.Mesh[] = [];
  public readonly job: JobDefinition;
  public readonly cleanTargetPercent: number;

  private totalInitialGrime = 0;
  private totalRemainingGrime = 0;
  private totalFaceInitial = new Float64Array(6);
  private totalFaceRemaining = new Float64Array(6);

  constructor(job: JobDefinition, snapshot?: string) {
    this.job = job;
    const fidelity = job.itemFidelity ?? {
      grimeResolution: 52,
      geometrySegments: 18,
      pixelRatioCap: 1.75,
      cleanTargetPercent: 97.2,
    };
    this.cleanTargetPercent = Math.max(97.2, fidelity.cleanTargetPercent);

    const subject: ItemSubject = job.itemSubject ?? "hydrant";
    this.buildSubject(subject, fidelity.grimeResolution, fidelity.geometrySegments);

    // Cull unmapped UV corners/gutters and interior occluded faces buried inside
    // adjacent meshes so 100% of counted grime is truly visible and sprayable.
    this.pruneUnreachableGrime();

    if (snapshot) {
      this.restoreSnapshot(snapshot);
    }
  }

  private addWashablePart(opts: {
    id: string;
    geometry: THREE.BufferGeometry;
    cleanHex: number;
    res: number;
    wrapU: boolean;
    metalness?: number;
    roughness?: number;
    areaWeight?: number;
    position?: [number, number, number];
    rotation?: [number, number, number];
  }): THREE.Mesh {
    const {
      id,
      geometry,
      cleanHex,
      res,
      wrapU,
      metalness = 0.18,
      roughness = 0.42,
      areaWeight = 1.0,
      position,
      rotation,
    } = opts;

    const canvas = document.createElement("canvas");
    canvas.width = res;
    canvas.height = res;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Could not create 3D part grime canvas");
    }
    const imageData = ctx.createImageData(res, res);
    const totalCells = res * res;
    const grime = new Uint8Array(totalCells);
    const stubborn = new Uint8Array(totalCells);
    const soap = new Uint8Array(totalCells);
    const reachable = new Uint8Array(totalCells);
    const noise = new Uint8Array(totalCells);

    let partHash = this.job.seed;
    for (let i = 0; i < id.length; i++) {
      partHash = (Math.imul(partHash, 31) + id.charCodeAt(i)) >>> 0;
    }
    const rng = mulberry32(partHash);

    const blobCount = Math.round(5 + this.job.heavyRatio * 10);
    const blobs: Array<{ x: number; y: number; r: number; strength: number }> = [];
    for (let b = 0; b < blobCount; b++) {
      blobs.push({
        x: rng() * res,
        y: rng() * res,
        r: res * (0.14 + rng() * 0.24),
        strength: 110 + rng() * 140,
      });
    }

    for (let y = 0; y < res; y++) {
      for (let x = 0; x < res; x++) {
        const idx = y * res + x;
        const g = Math.floor(rng() * 30);
        noise[idx] = g;
        let val = 96 + (g - 15) * 0.9;

        for (let b = 0; b < blobs.length; b++) {
          const blob = blobs[b]!;
          let dx = Math.abs(x - blob.x);
          if (wrapU && dx > res / 2) dx = res - dx;
          const dy = y - blob.y;
          const d2 = (dx * dx + dy * dy) / (blob.r * blob.r);
          if (d2 < 1) {
            const f = (1 - d2) * (1 - d2);
            val += f * blob.strength;
          }
        }

        grime[idx] = Math.max(58, Math.min(255, Math.round(val)));
      }
    }

    // Thick baked-on patches on soap-required jobs resist plain water until foamed
    if (this.job.requiresSoap) {
      const soapThreshold = Math.round(168 - (this.job.soapRatio ?? 0.4) * 60);
      for (let i = 0; i < totalCells; i++) {
        if (grime[i]! >= soapThreshold) stubborn[i] = 220;
      }
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = wrapU ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;

    const material = new THREE.MeshStandardMaterial({
      map: texture,
      metalness,
      roughness,
    });

    const mesh = new THREE.Mesh(geometry, material);
    if (position) mesh.position.set(position[0], position[1], position[2]);
    if (rotation) mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
    mesh.userData.partIndex = this.parts.length;

    const part: WashablePart = {
      id,
      mesh,
      material,
      canvas,
      ctx,
      imageData,
      texture,
      res,
      wrapU,
      cleanRgb: hexToRgb(cleanHex),
      grime,
      stubborn,
      soap,
      reachable,
      noise,
      initialGrimeSum: 0,
      remainingGrimeSum: 0,
      faceInitial: new Float64Array(6),
      faceRemaining: new Float64Array(6),
      areaWeight,
      surfaceArea: 1,
    };

    this.parts.push(part);
    this.washableMeshes.push(mesh);
    this.root.add(mesh);

    return mesh;
  }

  /**
   * Computes exact visible UV coverage per part at the texel level so that
   * unmapped UV corners/gutters AND any portion of a triangle buried inside
   * an adjacent part (like nozzle bases inside a hydrant barrel) never hold
   * unreachable grime.
   */
  private pruneUnreachableGrime(): void {
    this.root.updateMatrixWorld(true);
    const raycaster = new THREE.Raycaster();
    const vA = new THREE.Vector3();
    const vB = new THREE.Vector3();
    const vC = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const normal = new THREE.Vector3();
    const texelPos = new THREE.Vector3();
    const testDir = new THREE.Vector3();
    const rayOrigin = new THREE.Vector3();

    const probeDist = 6.0;

    // Precompute world-space bounding boxes for fast occlusion pre-filtering
    const partBoxes = this.parts.map((p) => {
      const box = new THREE.Box3().setFromObject(p.mesh);
      box.expandByScalar(0.03);
      return box;
    });

    const isPointVisible = (
      pt: THREE.Vector3,
      n: THREE.Vector3,
      candidates: THREE.Mesh[],
    ): boolean => {
      if (candidates.length === 0) return true;
      rayOrigin.copy(pt).addScaledVector(n, probeDist);
      testDir.copy(n).negate();
      raycaster.set(rayOrigin, testDir);
      const hits = raycaster.intersectObjects(candidates, false);
      const first = hits[0];
      return !first || first.distance >= probeDist - 0.04;
    };

    const centroid = new THREE.Vector3();

    this.totalInitialGrime = 0;
    this.totalRemainingGrime = 0;
    this.totalFaceInitial.fill(0);
    this.totalFaceRemaining.fill(0);

    for (let pIdx = 0; pIdx < this.parts.length; pIdx++) {
      const part = this.parts[pIdx]!;
      const geo = part.mesh.geometry;
      const posAttr = geo.attributes.position;
      const uvAttr = geo.attributes.uv;
      if (!posAttr || !uvAttr) continue;

      const otherMeshes = this.washableMeshes.filter((_, idx) => idx !== pIdx);
      const otherBoxes = partBoxes.filter((_, idx) => idx !== pIdx);

      const index = geo.index;
      const triCount = index ? index.count / 3 : posAttr.count / 3;
      const matWorld = part.mesh.matrixWorld;
      const res = part.res;
      const triBox = new THREE.Box3();
      let visibleArea = 0;

      for (let t = 0; t < triCount; t++) {
        const i0 = index ? index.getX(t * 3) : t * 3;
        const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

        vA.fromBufferAttribute(posAttr, i0).applyMatrix4(matWorld);
        vB.fromBufferAttribute(posAttr, i1).applyMatrix4(matWorld);
        vC.fromBufferAttribute(posAttr, i2).applyMatrix4(matWorld);

        e1.subVectors(vB, vA);
        e2.subVectors(vC, vA);
        normal.crossVectors(e1, e2);
        const len = normal.length();
        if (len < 1e-7) continue;
        const triArea = len * 0.5;
        normal.divideScalar(len);

        centroid.copy(vA).add(vB).add(vC).multiplyScalar(1 / 3);

        // Check if any other mesh overlaps this triangle's AABB OR shadows its centroid
        triBox.makeEmpty().expandByPoint(vA).expandByPoint(vB).expandByPoint(vC);
        const nearbyOthers: THREE.Mesh[] = [];
        for (let o = 0; o < otherMeshes.length; o++) {
          if (triBox.intersectsBox(otherBoxes[o]!)) {
            nearbyOthers.push(otherMeshes[o]!);
          }
        }
        const centroidVisible = isPointVisible(centroid, normal, otherMeshes);

        const x0 = uvAttr.getX(i0) * res;
        const y0 = (1 - uvAttr.getY(i0)) * res;
        const x1 = uvAttr.getX(i1) * res;
        const y1 = (1 - uvAttr.getY(i1)) * res;
        const x2 = uvAttr.getX(i2) * res;
        const y2 = (1 - uvAttr.getY(i2)) * res;

        const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
        const maxX = Math.min(res - 1, Math.ceil(Math.max(x0, x1, x2)));
        const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
        const maxY = Math.min(res - 1, Math.ceil(Math.max(y0, y1, y2)));

        const area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
        if (Math.abs(area) < 1e-6) continue;
        const invArea = 1 / area;

        // Classify into one of 6 cardinal face directions (1..6) so every side must be cleaned
        const reachFlag = classifyFaceBucket(normal);

        // Fast path: clearly visible and not intersecting any other part's AABB
        if (nearbyOthers.length === 0 && centroidVisible) {
          visibleArea += triArea;
          for (let y = minY; y <= maxY; y++) {
            const py = y + 0.5;
            const row = y * res;
            for (let x = minX; x <= maxX; x++) {
              const cur = part.reachable[row + x]!;
              if (cur === reachFlag || cur === 4) continue;
              const px = x + 0.5;
              const w0 = ((x1 - px) * (y2 - py) - (y1 - py) * (x2 - px)) * invArea;
              const w1 = ((x2 - px) * (y0 - py) - (y2 - py) * (x0 - px)) * invArea;
              const w2 = 1 - w0 - w1;
              if (w0 >= -0.015 && w1 >= -0.015 && w2 >= -0.015) {
                if (cur === 0 || reachFlag === 4) {
                  part.reachable[row + x] = reachFlag;
                }
              }
            }
          }
          continue;
        }

        // Occluded or straddling triangle: test visibility at 2x2 texel blocks
        const testMeshes = centroidVisible ? nearbyOthers : otherMeshes;
        let testedBlocks = 0;
        let visibleBlocks = 0;
        for (let y = minY; y <= maxY; y += 2) {
          const py = y + 0.5;
          for (let x = minX; x <= maxX; x += 2) {
            const px = x + 0.5;
            const w0 = ((x1 - px) * (y2 - py) - (y1 - py) * (x2 - px)) * invArea;
            const w1 = ((x2 - px) * (y0 - py) - (y2 - py) * (x0 - px)) * invArea;
            const w2 = 1 - w0 - w1;
            if (w0 < -0.05 || w1 < -0.05 || w2 < -0.05) continue;

            testedBlocks++;
            texelPos
              .set(0, 0, 0)
              .addScaledVector(vA, w0)
              .addScaledVector(vB, w1)
              .addScaledVector(vC, w2);

            if (isPointVisible(texelPos, normal, testMeshes)) {
              visibleBlocks++;
              for (let dy = 0; dy < 2 && y + dy <= maxY; dy++) {
                const row = (y + dy) * res;
                for (let dx = 0; dx < 2 && x + dx <= maxX; dx++) {
                  const cur = part.reachable[row + x + dx]!;
                  if (cur === 0 || reachFlag === 4) {
                    part.reachable[row + x + dx] = reachFlag;
                  }
                }
              }
            }
          }
        }
        if (testedBlocks > 0) {
          visibleArea += triArea * (visibleBlocks / testedBlocks);
        }
      }

      let sum = 0;
      part.faceInitial.fill(0);
      part.faceRemaining.fill(0);
      const total = res * res;
      for (let i = 0; i < total; i++) {
        const flag = part.reachable[i]!;
        if (flag === 0) {
          part.grime[i] = 0;
          part.stubborn[i] = 0;
        } else {
          const g = part.grime[i]!;
          sum += g;
          const b = flag - 1;
          part.faceInitial[b] = part.faceInitial[b]! + g;
          part.faceRemaining[b] = part.faceRemaining[b]! + g;
        }
      }

      part.surfaceArea = Math.max(0.01, visibleArea);
      part.initialGrimeSum = sum;
      part.remainingGrimeSum = sum;
      this.totalInitialGrime += sum;
      this.totalRemainingGrime += sum;
      for (let b = 0; b < 6; b++) {
        this.totalFaceInitial[b] = this.totalFaceInitial[b]! + part.faceInitial[b]!;
        this.totalFaceRemaining[b] = this.totalFaceRemaining[b]! + part.faceRemaining[b]!;
      }
      this.rebuildPartRect(part, 0, 0, res - 1, res - 1);
    }
  }

  private buildSubject(subject: ItemSubject, res: number, seg: number): void {
    switch (subject) {
      case "hydrant":
        this.buildHydrant(res, seg);
        break;
      case "mailbox":
        this.buildMailbox(res, seg);
        break;
      case "scooter":
        this.buildScooter(res, seg);
        break;
      case "camper":
        this.buildCamper(res, seg);
        break;
      case "arcade":
        this.buildArcade(res, seg);
        break;
      case "tractor":
        this.buildTractor(res, seg);
        break;
      case "rocket":
        this.buildRocket(res, seg);
        break;
      case "statue":
        this.buildStatue(res, seg);
        break;
      case "lighthouse":
        this.buildLighthouse(res, seg);
        break;
      case "phonebooth":
        this.buildPhoneBooth(res, seg);
        break;
      case "gumball":
        this.buildGumball(res, seg);
        break;
      case "foodtruck":
        this.buildFoodTruck(res, seg);
        break;
      case "dino":
        this.buildDino(res, seg);
        break;
      case "fountain":
        this.buildFountain(res, seg);
        break;
      case "tugboat":
        this.buildTugboat(res, seg);
        break;
      case "locomotive":
        this.buildLocomotive(res, seg);
        break;
    }
  }

  private buildTugboat(res: number, seg: number): void {
    const smallRes = Math.max(32, Math.round(res * 0.7));

    // Crimson lower hull
    this.addWashablePart({
      id: "hull",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(1.2, 0.62, 2.5)),
      cleanHex: 0xdc2626,
      res,
      wrapU: false,
      metalness: 0.24,
      roughness: 0.36,
      areaWeight: 1.5,
      position: [0, -0.86, 0],
    });

    // Charcoal keel running along the hull bottom
    this.addWashablePart({
      id: "keel",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.34, 0.2, 2.0)),
      cleanHex: 0x1e293b,
      res: smallRes,
      wrapU: false,
      metalness: 0.3,
      roughness: 0.48,
      position: [0, -1.26, 0],
    });

    // Bright white deck rail band
    this.addWashablePart({
      id: "deck",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(1.28, 0.16, 2.6)),
      cleanHex: 0xf8fafc,
      res: smallRes,
      wrapU: false,
      metalness: 0.14,
      roughness: 0.34,
      position: [0, -0.47, 0],
    });

    // Cream wheelhouse cabin
    this.addWashablePart({
      id: "wheelhouse",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.92, 0.82, 1.08)),
      cleanHex: 0xfef3c7,
      res,
      wrapU: false,
      metalness: 0.16,
      roughness: 0.34,
      areaWeight: 1.15,
      position: [0, 0.03, 0.3],
    });

    // Sky-blue bridge window band
    this.addWashablePart({
      id: "bridge_windows",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.98, 0.24, 1.14)),
      cleanHex: 0x38bdf8,
      res: smallRes,
      wrapU: false,
      metalness: 0.45,
      roughness: 0.18,
      position: [0, 0.28, 0.3],
    });

    // Teal wheelhouse roof
    this.addWashablePart({
      id: "cabin_roof",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(1.06, 0.12, 1.22)),
      cleanHex: 0x0f766e,
      res: smallRes,
      wrapU: false,
      metalness: 0.2,
      roughness: 0.32,
      position: [0, 0.5, 0.3],
    });

    // Black & yellow smokestack
    this.addWashablePart({
      id: "smokestack",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.22, 0.26, 0.82, seg)),
      cleanHex: 0xfacc15,
      res: smallRes,
      wrapU: true,
      metalness: 0.28,
      roughness: 0.34,
      position: [0, 0.42, -0.62],
    });

    // Chunky rubber bow bumper
    this.addWashablePart({
      id: "bow_bumper",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.2, 0.2, 1.1, seg)),
      cleanHex: 0x334155,
      res: smallRes,
      wrapU: true,
      metalness: 0.1,
      roughness: 0.7,
      position: [0, -0.74, 1.32],
      rotation: [0, 0, Math.PI / 2],
    });
  }

  private buildLocomotive(res: number, seg: number): void {
    const smallRes = Math.max(32, Math.round(res * 0.7));

    // Long black boiler barrel lying along Z
    this.addWashablePart({
      id: "boiler",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.5, 0.5, 1.8, seg)),
      cleanHex: 0x1f2937,
      res,
      wrapU: true,
      metalness: 0.42,
      roughness: 0.34,
      areaWeight: 1.4,
      position: [0, -0.05, 0.38],
      rotation: [Math.PI / 2, 0, 0],
    });

    // Crimson driver cab
    this.addWashablePart({
      id: "cab",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(1.08, 1.12, 0.84)),
      cleanHex: 0xb91c1c,
      res,
      wrapU: false,
      metalness: 0.22,
      roughness: 0.34,
      areaWeight: 1.2,
      position: [0, 0.2, -0.92],
    });

    // Black cab roof
    this.addWashablePart({
      id: "cab_roof",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(1.2, 0.12, 0.98)),
      cleanHex: 0x0f172a,
      res: smallRes,
      wrapU: false,
      metalness: 0.3,
      roughness: 0.4,
      position: [0, 0.82, -0.92],
    });

    // Running chassis frame underneath
    this.addWashablePart({
      id: "chassis",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.86, 0.22, 2.7)),
      cleanHex: 0x7f1d1d,
      res,
      wrapU: false,
      metalness: 0.3,
      roughness: 0.44,
      areaWeight: 1.2,
      position: [0, -0.68, -0.1],
    });

    // Brass smokestack chimney
    this.addWashablePart({
      id: "chimney",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.2, 0.14, 0.58, seg)),
      cleanHex: 0xd97706,
      res: smallRes,
      wrapU: true,
      metalness: 0.62,
      roughness: 0.24,
      position: [0, 0.68, 0.98],
    });

    // Golden steam dome
    this.addWashablePart({
      id: "steam_dome",
      geometry: new THREE.SphereGeometry(0.22, seg, Math.max(8, Math.round(seg * 0.6))),
      cleanHex: 0xf59e0b,
      res: smallRes,
      wrapU: true,
      metalness: 0.6,
      roughness: 0.24,
      position: [0, 0.48, 0.24],
    });

    // Angled steel cowcatcher
    this.addWashablePart({
      id: "cowcatcher",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.9, 0.36, 0.3)),
      cleanHex: 0x64748b,
      res: smallRes,
      wrapU: false,
      metalness: 0.5,
      roughness: 0.3,
      position: [0, -0.76, 1.42],
      rotation: [0.5, 0, 0],
    });

    // Six crimson driving wheels
    const wheelZ = [0.9, 0.12, -0.66];
    for (let i = 0; i < wheelZ.length; i++) {
      for (const side of [-1, 1]) {
        this.addWashablePart({
          id: `wheel_${i}_${side > 0 ? "r" : "l"}`,
          geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.32, 0.32, 0.16, seg)),
          cleanHex: 0xdc2626,
          res: smallRes,
          wrapU: true,
          metalness: 0.32,
          roughness: 0.4,
          position: [side * 0.54, -0.86, wheelZ[i]!],
          rotation: [0, 0, Math.PI / 2],
        });
      }
    }
  }

  private buildHydrant(res: number, seg: number): void {
    const smallRes = Math.max(32, Math.round(res * 0.7));

    this.addWashablePart({
      id: "base",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.92, 1.05, 0.34, seg)),
      cleanHex: 0x334155,
      res: smallRes,
      wrapU: true,
      metalness: 0.35,
      roughness: 0.5,
      position: [0, -1.18, 0],
    });

    this.addWashablePart({
      id: "barrel",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.62, 0.68, 1.75, seg)),
      cleanHex: 0xdc2626,
      res,
      wrapU: true,
      metalness: 0.25,
      roughness: 0.32,
      areaWeight: 1.4,
      position: [0, -0.14, 0],
    });

    this.addWashablePart({
      id: "collar",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.76, 0.76, 0.22, seg)),
      cleanHex: 0xb91c1c,
      res: smallRes,
      wrapU: true,
      metalness: 0.3,
      roughness: 0.36,
      position: [0, 0.78, 0],
    });

    this.addWashablePart({
      id: "bonnet",
      geometry: new THREE.SphereGeometry(0.64, seg, Math.max(10, Math.round(seg * 0.65))),
      cleanHex: 0xef4444,
      res: smallRes,
      wrapU: true,
      metalness: 0.25,
      roughness: 0.3,
      position: [0, 0.94, 0],
    });

    this.addWashablePart({
      id: "top_nut",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.2, 0.24, 0.26, 5)),
      cleanHex: 0xf59e0b,
      res: smallRes,
      wrapU: true,
      metalness: 0.55,
      roughness: 0.28,
      position: [0, 1.62, 0],
    });

    this.addWashablePart({
      id: "nozzle_left",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.25, 0.25, 0.56, seg)),
      cleanHex: 0xf59e0b,
      res: smallRes,
      wrapU: true,
      metalness: 0.55,
      roughness: 0.28,
      position: [-0.74, 0.16, 0],
      rotation: [0, 0, Math.PI / 2],
    });

    this.addWashablePart({
      id: "nozzle_right",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.25, 0.25, 0.56, seg)),
      cleanHex: 0xf59e0b,
      res: smallRes,
      wrapU: true,
      metalness: 0.55,
      roughness: 0.28,
      position: [0.74, 0.16, 0],
      rotation: [0, 0, Math.PI / 2],
    });

    this.addWashablePart({
      id: "steamer_front",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.32, 0.34, 0.44, seg)),
      cleanHex: 0xe2e8f0,
      res: smallRes,
      wrapU: true,
      metalness: 0.6,
      roughness: 0.24,
      position: [0, 0.02, 0.68],
      rotation: [Math.PI / 2, 0, 0],
    });
  }

  private buildMailbox(res: number, seg: number): void {
    const smallRes = Math.max(32, Math.round(res * 0.7));

    // Main royal-blue postal box body
    this.addWashablePart({
      id: "box_body",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(1.18, 1.38, 1.04)),
      cleanHex: 0x1d4ed8,
      res,
      wrapU: false,
      metalness: 0.28,
      roughness: 0.32,
      areaWeight: 1.4,
      position: [0, 0.05, 0],
    });

    // Arched cylindrical roof
    this.addWashablePart({
      id: "roof_arch",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.52, 0.52, 1.18, seg)),
      cleanHex: 0x2563eb,
      res,
      wrapU: true,
      metalness: 0.28,
      roughness: 0.3,
      position: [0, 0.74, 0],
      rotation: [0, 0, Math.PI / 2],
    });

    // Front mail chute hood
    this.addWashablePart({
      id: "chute",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.92, 0.42, 0.34)),
      cleanHex: 0x1e40af,
      res: smallRes,
      wrapU: false,
      metalness: 0.32,
      roughness: 0.34,
      position: [0, 0.56, 0.62],
      rotation: [-0.22, 0, 0],
    });

    // Crisp white & gold postal emblem plate
    this.addWashablePart({
      id: "emblem",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.76, 0.32, 0.08)),
      cleanHex: 0xf8fafc,
      res: smallRes,
      wrapU: false,
      metalness: 0.15,
      roughness: 0.3,
      position: [0, -0.05, 0.54],
    });

    // Four sturdy steel corner legs
    const legOffsets: Array<[string, number, number]> = [
      ["leg_fl", -0.46, 0.38],
      ["leg_fr", 0.46, 0.38],
      ["leg_bl", -0.46, -0.38],
      ["leg_br", 0.46, -0.38],
    ];
    for (const [id, lx, lz] of legOffsets) {
      this.addWashablePart({
        id,
        geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.16, 0.64, 0.16)),
        cleanHex: 0x1e3a8a,
        res: smallRes,
        wrapU: false,
        metalness: 0.35,
        roughness: 0.4,
        position: [lx, -0.96, lz],
      });
    }
  }

  private buildScooter(res: number, seg: number): void {
    const smallRes = Math.max(32, Math.round(res * 0.7));

    this.addWashablePart({
      id: "deck",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.74, 0.18, 1.55)),
      cleanHex: 0x14b8a6,
      res,
      wrapU: false,
      metalness: 0.2,
      roughness: 0.35,
      position: [0, -0.58, 0.05],
    });

    this.addWashablePart({
      id: "shield",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.76, 1.15, 0.28)),
      cleanHex: 0x2dd4bf,
      res,
      wrapU: false,
      metalness: 0.25,
      roughness: 0.3,
      position: [0, -0.02, 0.76],
      rotation: [-0.18, 0, 0],
    });

    this.addWashablePart({
      id: "cowl",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.86, 0.72, 1.05)),
      cleanHex: 0x0d9488,
      res,
      wrapU: false,
      metalness: 0.25,
      roughness: 0.3,
      areaWeight: 1.3,
      position: [0, -0.24, -0.55],
    });

    this.addWashablePart({
      id: "seat",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.62, 0.24, 0.92)),
      cleanHex: 0xb45309,
      res: smallRes,
      wrapU: false,
      metalness: 0.08,
      roughness: 0.55,
      position: [0, 0.22, -0.35],
    });

    this.addWashablePart({
      id: "cargo",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.76, 0.68, 0.68)),
      cleanHex: 0xfef3c7,
      res,
      wrapU: false,
      metalness: 0.12,
      roughness: 0.35,
      position: [0, 0.64, -0.96],
    });

    this.addWashablePart({
      id: "headlamp",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.24, 0.24, 0.32, seg)),
      cleanHex: 0xf8fafc,
      res: smallRes,
      wrapU: true,
      metalness: 0.55,
      roughness: 0.22,
      position: [0, 0.72, 0.66],
      rotation: [Math.PI / 2, 0, 0],
    });

    this.addWashablePart({
      id: "handlebars",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.08, 0.08, 1.18, seg)),
      cleanHex: 0xcbd5e1,
      res: smallRes,
      wrapU: true,
      metalness: 0.65,
      roughness: 0.24,
      position: [0, 0.72, 0.54],
      rotation: [0, 0, Math.PI / 2],
    });

    this.addWashablePart({
      id: "wheel_front",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.38, 0.38, 0.24, seg)),
      cleanHex: 0x1e293b,
      res: smallRes,
      wrapU: true,
      metalness: 0.15,
      roughness: 0.65,
      position: [0, -0.82, 0.96],
      rotation: [0, 0, Math.PI / 2],
    });

    this.addWashablePart({
      id: "wheel_rear",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.4, 0.4, 0.28, seg)),
      cleanHex: 0x1e293b,
      res: smallRes,
      wrapU: true,
      metalness: 0.15,
      roughness: 0.65,
      position: [0, -0.8, -0.82],
      rotation: [0, 0, Math.PI / 2],
    });
  }

  private buildCamper(res: number, seg: number): void {
    const smallRes = Math.max(32, Math.round(res * 0.7));

    // Lower coral two-tone van body
    this.addWashablePart({
      id: "lower_body",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(1.18, 0.68, 2.38)),
      cleanHex: 0xf97316,
      res,
      wrapU: false,
      metalness: 0.22,
      roughness: 0.3,
      areaWeight: 1.45,
      position: [0, -0.34, 0],
    });

    // Upper cream cabin
    this.addWashablePart({
      id: "upper_cabin",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(1.12, 0.64, 2.24)),
      cleanHex: 0xfffbeb,
      res,
      wrapU: false,
      metalness: 0.18,
      roughness: 0.32,
      areaWeight: 1.35,
      position: [0, 0.32, -0.02],
    });

    // Sky-blue windshield visor
    this.addWashablePart({
      id: "windshield",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.96, 0.4, 0.1)),
      cleanHex: 0x38bdf8,
      res: smallRes,
      wrapU: false,
      metalness: 0.5,
      roughness: 0.18,
      position: [0, 0.34, 1.1],
    });

    // Rooftop turquoise surfboard
    this.addWashablePart({
      id: "surfboard",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.56, 0.1, 1.92)),
      cleanHex: 0x06b6d4,
      res: smallRes,
      wrapU: false,
      metalness: 0.2,
      roughness: 0.26,
      position: [0, 0.78, -0.05],
    });

    // Chrome front bumper
    this.addWashablePart({
      id: "bumper_front",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(1.26, 0.18, 0.22)),
      cleanHex: 0xe2e8f0,
      res: smallRes,
      wrapU: false,
      metalness: 0.65,
      roughness: 0.22,
      position: [0, -0.64, 1.24],
    });

    // Four chunky camper wheels
    const wheels: Array<[string, number, number]> = [
      ["wheel_fl", -0.62, 0.74],
      ["wheel_fr", 0.62, 0.74],
      ["wheel_rl", -0.62, -0.76],
      ["wheel_rr", 0.62, -0.76],
    ];
    for (const [id, wx, wz] of wheels) {
      this.addWashablePart({
        id,
        geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.34, 0.34, 0.24, seg)),
        cleanHex: 0x1e293b,
        res: smallRes,
        wrapU: true,
        metalness: 0.18,
        roughness: 0.6,
        position: [wx, -0.74, wz],
        rotation: [0, 0, Math.PI / 2],
      });
    }
  }

  private buildArcade(res: number, seg: number): void {
    const smallRes = Math.max(32, Math.round(res * 0.7));

    // Tall retro violet cabinet base
    this.addWashablePart({
      id: "cabinet_lower",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(1.16, 1.18, 1.02)),
      cleanHex: 0x6d28d9,
      res,
      wrapU: false,
      metalness: 0.2,
      roughness: 0.36,
      areaWeight: 1.4,
      position: [0, -0.62, 0],
    });

    // Upper monitor housing
    this.addWashablePart({
      id: "cabinet_upper",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(1.16, 1.08, 0.88)),
      cleanHex: 0x7c3aed,
      res,
      wrapU: false,
      metalness: 0.2,
      roughness: 0.36,
      areaWeight: 1.3,
      position: [0, 0.5, -0.07],
    });

    // Bright cyan CRT screen
    this.addWashablePart({
      id: "screen",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.88, 0.68, 0.12)),
      cleanHex: 0x22d3ee,
      res: smallRes,
      wrapU: false,
      metalness: 0.45,
      roughness: 0.16,
      position: [0, 0.48, 0.38],
      rotation: [-0.15, 0, 0],
    });

    // Protruding control deck
    this.addWashablePart({
      id: "control_deck",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(1.16, 0.22, 0.56)),
      cleanHex: 0xf43f5e,
      res: smallRes,
      wrapU: false,
      metalness: 0.2,
      roughness: 0.32,
      position: [0, 0.02, 0.56],
      rotation: [0.16, 0, 0],
    });

    // Illuminated amber marquee header
    this.addWashablePart({
      id: "marquee",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(1.18, 0.34, 0.48)),
      cleanHex: 0xfbbf24,
      res: smallRes,
      wrapU: false,
      metalness: 0.25,
      roughness: 0.25,
      position: [0, 1.16, 0.16],
    });

    // Joystick knob
    this.addWashablePart({
      id: "joystick",
      geometry: new THREE.SphereGeometry(0.14, seg, Math.max(8, Math.round(seg * 0.6))),
      cleanHex: 0xfef08a,
      res: smallRes,
      wrapU: true,
      metalness: 0.4,
      roughness: 0.22,
      position: [-0.26, 0.24, 0.68],
    });
  }

  private buildTractor(res: number, seg: number): void {
    const smallRes = Math.max(32, Math.round(res * 0.7));

    this.addWashablePart({
      id: "hood",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.86, 0.78, 1.45)),
      cleanHex: 0xeab308,
      res,
      wrapU: false,
      metalness: 0.24,
      roughness: 0.3,
      areaWeight: 1.35,
      position: [0, 0.08, 0.48],
    });

    this.addWashablePart({
      id: "chassis",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.76, 0.42, 1.95)),
      cleanHex: 0x15803d,
      res: smallRes,
      wrapU: false,
      metalness: 0.25,
      roughness: 0.4,
      position: [0, -0.45, 0.1],
    });

    this.addWashablePart({
      id: "cab_body",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(1.06, 0.96, 0.92)),
      cleanHex: 0x16a34a,
      res,
      wrapU: false,
      metalness: 0.2,
      roughness: 0.35,
      position: [0, 0.36, -0.68],
    });

    this.addWashablePart({
      id: "cab_roof",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(1.22, 0.18, 1.08)),
      cleanHex: 0xfef08a,
      res: smallRes,
      wrapU: false,
      metalness: 0.15,
      roughness: 0.35,
      position: [0, 0.94, -0.68],
    });

    this.addWashablePart({
      id: "exhaust",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.09, 0.1, 0.85, seg)),
      cleanHex: 0x94a3b8,
      res: smallRes,
      wrapU: true,
      metalness: 0.65,
      roughness: 0.24,
      position: [0.32, 0.82, 0.72],
    });

    this.addWashablePart({
      id: "rear_wheel_l",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.62, 0.62, 0.36, seg)),
      cleanHex: 0x1e293b,
      res: smallRes,
      wrapU: true,
      metalness: 0.15,
      roughness: 0.65,
      position: [-0.74, -0.42, -0.68],
      rotation: [0, 0, Math.PI / 2],
    });

    this.addWashablePart({
      id: "rear_wheel_r",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.62, 0.62, 0.36, seg)),
      cleanHex: 0x1e293b,
      res: smallRes,
      wrapU: true,
      metalness: 0.15,
      roughness: 0.65,
      position: [0.74, -0.42, -0.68],
      rotation: [0, 0, Math.PI / 2],
    });

    this.addWashablePart({
      id: "front_wheel_l",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.38, 0.38, 0.26, seg)),
      cleanHex: 0x1e293b,
      res: smallRes,
      wrapU: true,
      metalness: 0.15,
      roughness: 0.65,
      position: [-0.62, -0.66, 0.88],
      rotation: [0, 0, Math.PI / 2],
    });

    this.addWashablePart({
      id: "front_wheel_r",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.38, 0.38, 0.26, seg)),
      cleanHex: 0x1e293b,
      res: smallRes,
      wrapU: true,
      metalness: 0.15,
      roughness: 0.65,
      position: [0.62, -0.66, 0.88],
      rotation: [0, 0, Math.PI / 2],
    });
  }

  private buildRocket(res: number, seg: number): void {
    const smallRes = Math.max(32, Math.round(res * 0.7));

    // Concrete launch pad base
    this.addWashablePart({
      id: "launchpad",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(1.12, 1.24, 0.28, seg)),
      cleanHex: 0x64748b,
      res: smallRes,
      wrapU: true,
      metalness: 0.18,
      roughness: 0.55,
      position: [0, -1.26, 0],
    });

    // Silver-white fuselage body
    this.addWashablePart({
      id: "fuselage",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.54, 0.62, 1.72, seg)),
      cleanHex: 0xf1f5f9,
      res,
      wrapU: true,
      metalness: 0.48,
      roughness: 0.25,
      areaWeight: 1.4,
      position: [0, -0.14, 0],
    });

    // Crimson nose cone
    this.addWashablePart({
      id: "nosecone",
      geometry: new THREE.ConeGeometry(0.55, 0.96, seg),
      cleanHex: 0xe11d48,
      res,
      wrapU: true,
      metalness: 0.32,
      roughness: 0.28,
      position: [0, 1.2, 0],
    });

    // Brass-rimmed sky porthole
    this.addWashablePart({
      id: "porthole",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.24, 0.24, 0.18, seg)),
      cleanHex: 0x38bdf8,
      res: smallRes,
      wrapU: true,
      metalness: 0.6,
      roughness: 0.18,
      position: [0, 0.22, 0.54],
      rotation: [Math.PI / 2, 0, 0],
    });

    // 3 swept crimson tail fins
    const finAngles = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3];
    finAngles.forEach((ang, idx) => {
      this.addWashablePart({
        id: `fin_${idx}`,
        geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.14, 0.82, 0.58)),
        cleanHex: 0xe11d48,
        res: smallRes,
        wrapU: false,
        metalness: 0.3,
        roughness: 0.32,
        position: [Math.sin(ang) * 0.72, -0.76, Math.cos(ang) * 0.72],
        rotation: [0, ang, 0],
      });
    });
  }

  private buildStatue(res: number, seg: number): void {
    const smallRes = Math.max(32, Math.round(res * 0.72));

    this.addWashablePart({
      id: "plinth_base",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(1.06, 1.18, 0.42, 8)),
      cleanHex: 0xf1f5f9,
      res,
      wrapU: true,
      metalness: 0.08,
      roughness: 0.38,
      position: [0, -1.2, 0],
    });

    this.addWashablePart({
      id: "pedestal",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(1.18, 0.78, 1.18)),
      cleanHex: 0xe2e8f0,
      res,
      wrapU: false,
      metalness: 0.1,
      roughness: 0.35,
      areaWeight: 1.3,
      position: [0, -0.62, 0],
    });

    this.addWashablePart({
      id: "owl_body",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.52, 0.64, 1.12, seg)),
      cleanHex: 0x0f766e,
      res,
      wrapU: true,
      metalness: 0.48,
      roughness: 0.32,
      areaWeight: 1.3,
      position: [0, 0.32, 0],
    });

    this.addWashablePart({
      id: "wing_left",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.24, 0.92, 0.68)),
      cleanHex: 0xd97706,
      res: smallRes,
      wrapU: false,
      metalness: 0.55,
      roughness: 0.28,
      position: [-0.6, 0.28, -0.04],
      rotation: [0, 0, 0.12],
    });

    this.addWashablePart({
      id: "wing_right",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.24, 0.92, 0.68)),
      cleanHex: 0xd97706,
      res: smallRes,
      wrapU: false,
      metalness: 0.55,
      roughness: 0.28,
      position: [0.6, 0.28, -0.04],
      rotation: [0, 0, -0.12],
    });

    this.addWashablePart({
      id: "owl_head",
      geometry: new THREE.SphereGeometry(0.48, seg, Math.max(10, Math.round(seg * 0.7))),
      cleanHex: 0x14b8a6,
      res,
      wrapU: true,
      metalness: 0.45,
      roughness: 0.3,
      position: [0, 1.14, 0.04],
    });

    this.addWashablePart({
      id: "tuft_left",
      geometry: new THREE.ConeGeometry(0.16, 0.38, 8),
      cleanHex: 0xf59e0b,
      res: smallRes,
      wrapU: true,
      metalness: 0.6,
      roughness: 0.26,
      position: [-0.28, 1.56, 0.04],
      rotation: [0, 0, 0.28],
    });

    this.addWashablePart({
      id: "tuft_right",
      geometry: new THREE.ConeGeometry(0.16, 0.38, 8),
      cleanHex: 0xf59e0b,
      res: smallRes,
      wrapU: true,
      metalness: 0.6,
      roughness: 0.26,
      position: [0.28, 1.56, 0.04],
      rotation: [0, 0, -0.28],
    });
  }

  private buildLighthouse(res: number, seg: number): void {
    const smallRes = Math.max(32, Math.round(res * 0.7));

    // Stone pier rock base
    this.addWashablePart({
      id: "rock_base",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(1.08, 1.24, 0.38, 10)),
      cleanHex: 0x64748b,
      res: smallRes,
      wrapU: true,
      metalness: 0.12,
      roughness: 0.6,
      position: [0, -1.24, 0],
    });

    // Lower crimson stripe band
    this.addWashablePart({
      id: "band_1",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.66, 0.76, 0.62, seg)),
      cleanHex: 0xdc2626,
      res,
      wrapU: true,
      metalness: 0.18,
      roughness: 0.38,
      position: [0, -0.74, 0],
    });

    // Middle white stripe band
    this.addWashablePart({
      id: "band_2",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.56, 0.66, 0.62, seg)),
      cleanHex: 0xf8fafc,
      res,
      wrapU: true,
      metalness: 0.15,
      roughness: 0.36,
      position: [0, -0.12, 0],
    });

    // Upper crimson stripe band
    this.addWashablePart({
      id: "band_3",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.46, 0.56, 0.62, seg)),
      cleanHex: 0xdc2626,
      res,
      wrapU: true,
      metalness: 0.18,
      roughness: 0.38,
      position: [0, 0.5, 0],
    });

    // Observation gallery deck
    this.addWashablePart({
      id: "gallery",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.64, 0.6, 0.16, seg)),
      cleanHex: 0x1e293b,
      res: smallRes,
      wrapU: true,
      metalness: 0.4,
      roughness: 0.38,
      position: [0, 0.88, 0],
    });

    // Glowing lantern glass room
    this.addWashablePart({
      id: "lantern",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.38, 0.38, 0.44, seg)),
      cleanHex: 0xfef08a,
      res: smallRes,
      wrapU: true,
      metalness: 0.35,
      roughness: 0.18,
      position: [0, 1.18, 0],
    });

    // Pointed copper/crimson roof cap
    this.addWashablePart({
      id: "roof_cap",
      geometry: new THREE.ConeGeometry(0.48, 0.44, seg),
      cleanHex: 0xb91c1c,
      res: smallRes,
      wrapU: true,
      metalness: 0.45,
      roughness: 0.3,
      position: [0, 1.62, 0],
    });
  }

  private buildPhoneBooth(res: number, seg: number): void {
    const smallRes = Math.max(32, Math.round(res * 0.7));

    // Stone sidewalk plinth
    this.addWashablePart({
      id: "plinth",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(1.24, 0.24, 1.24)),
      cleanHex: 0x475569,
      res: smallRes,
      wrapU: false,
      metalness: 0.15,
      roughness: 0.55,
      position: [0, -1.26, 0],
    });

    // Tall crimson kiosk frame
    this.addWashablePart({
      id: "kiosk_body",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(1.06, 2.04, 1.06)),
      cleanHex: 0xdc2626,
      res,
      wrapU: false,
      metalness: 0.28,
      roughness: 0.3,
      areaWeight: 1.45,
      position: [0, -0.12, 0],
    });

    // Sky-tinted glass window panes (front, back, left, right)
    this.addWashablePart({
      id: "glass_fb",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.76, 1.32, 1.18)),
      cleanHex: 0xbae6fd,
      res,
      wrapU: false,
      metalness: 0.45,
      roughness: 0.16,
      position: [0, 0.02, 0],
    });

    this.addWashablePart({
      id: "glass_lr",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(1.18, 1.32, 0.76)),
      cleanHex: 0xbae6fd,
      res,
      wrapU: false,
      metalness: 0.45,
      roughness: 0.16,
      position: [0, 0.02, 0],
    });

    // Illuminated cream "TELEPHONE" transom band
    this.addWashablePart({
      id: "transom",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(1.12, 0.22, 1.12)),
      cleanHex: 0xfef3c7,
      res: smallRes,
      wrapU: false,
      metalness: 0.2,
      roughness: 0.26,
      position: [0, 0.94, 0],
    });

    // Classic curved domed crown roof
    this.addWashablePart({
      id: "dome_roof",
      geometry: new THREE.SphereGeometry(0.66, seg, Math.max(10, Math.round(seg * 0.65))),
      cleanHex: 0xb91c1c,
      res,
      wrapU: true,
      metalness: 0.3,
      roughness: 0.28,
      position: [0, 1.06, 0],
    });
  }

  private buildGumball(res: number, seg: number): void {
    const smallRes = Math.max(32, Math.round(res * 0.7));

    // Wide cherry-red weighted base
    this.addWashablePart({
      id: "base_foot",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.66, 0.94, 0.42, seg)),
      cleanHex: 0xdc2626,
      res,
      wrapU: true,
      metalness: 0.35,
      roughness: 0.28,
      position: [0, -1.16, 0],
    });

    // Tapered pedestal column
    this.addWashablePart({
      id: "pedestal_col",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.46, 0.62, 0.74, seg)),
      cleanHex: 0xe11d48,
      res,
      wrapU: true,
      metalness: 0.32,
      roughness: 0.28,
      position: [0, -0.58, 0],
    });

    // Chrome coin mechanism & dispenser chute
    this.addWashablePart({
      id: "coin_chute",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.46, 0.48, 0.34)),
      cleanHex: 0xe2e8f0,
      res: smallRes,
      wrapU: false,
      metalness: 0.7,
      roughness: 0.2,
      position: [0, -0.54, 0.56],
    });

    // Oversized bright candy globe
    this.addWashablePart({
      id: "candy_globe",
      geometry: new THREE.SphereGeometry(0.84, seg, Math.max(12, Math.round(seg * 0.75))),
      cleanHex: 0x38bdf8,
      res,
      wrapU: true,
      metalness: 0.22,
      roughness: 0.16,
      areaWeight: 1.5,
      position: [0, 0.52, 0],
    });

    // Cherry-red top lid cap
    this.addWashablePart({
      id: "top_lid",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.56, 0.68, 0.22, seg)),
      cleanHex: 0xdc2626,
      res: smallRes,
      wrapU: true,
      metalness: 0.38,
      roughness: 0.26,
      position: [0, 1.36, 0],
    });

    // Gold finial knob
    this.addWashablePart({
      id: "finial",
      geometry: new THREE.SphereGeometry(0.2, seg, Math.max(8, Math.round(seg * 0.6))),
      cleanHex: 0xf59e0b,
      res: smallRes,
      wrapU: true,
      metalness: 0.65,
      roughness: 0.22,
      position: [0, 1.56, 0],
    });
  }

  private buildFoodTruck(res: number, seg: number): void {
    const smallRes = Math.max(32, Math.round(res * 0.7));

    // Main mango-yellow truck body
    this.addWashablePart({
      id: "truck_body",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(1.18, 1.24, 2.38)),
      cleanHex: 0xf59e0b,
      res,
      wrapU: false,
      metalness: 0.22,
      roughness: 0.3,
      areaWeight: 1.5,
      position: [0, 0.0, 0],
    });

    // Crisp cream roof cap
    this.addWashablePart({
      id: "roof_cap",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(1.22, 0.16, 2.42)),
      cleanHex: 0xfffbeb,
      res: smallRes,
      wrapU: false,
      metalness: 0.15,
      roughness: 0.34,
      position: [0, 0.7, 0],
    });

    // Coral-red angled serving awning on right side
    this.addWashablePart({
      id: "awning",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.56, 0.14, 1.38)),
      cleanHex: 0xef4444,
      res: smallRes,
      wrapU: false,
      metalness: 0.15,
      roughness: 0.38,
      position: [0.82, 0.42, -0.18],
      rotation: [0, 0, -0.35],
    });

    // Teal serving counter ledge
    this.addWashablePart({
      id: "counter",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.32, 0.12, 1.32)),
      cleanHex: 0x14b8a6,
      res: smallRes,
      wrapU: false,
      metalness: 0.25,
      roughness: 0.3,
      position: [0.72, -0.14, -0.18],
    });

    // Giant rooftop golden taco marquee sign
    this.addWashablePart({
      id: "taco_sign",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.46, 0.46, 0.24, seg)),
      cleanHex: 0xfacc15,
      res: smallRes,
      wrapU: true,
      metalness: 0.2,
      roughness: 0.3,
      position: [0, 1.06, -0.12],
      rotation: [0, 0, Math.PI / 2],
    });

    // Sky-blue front windshield
    this.addWashablePart({
      id: "windshield",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.98, 0.48, 0.12)),
      cleanHex: 0x38bdf8,
      res: smallRes,
      wrapU: false,
      metalness: 0.48,
      roughness: 0.18,
      position: [0, 0.26, 1.22],
    });

    // Four chunky truck wheels
    const wheels: Array<[string, number, number]> = [
      ["wheel_fl", -0.62, 0.78],
      ["wheel_fr", 0.62, 0.78],
      ["wheel_rl", -0.62, -0.78],
      ["wheel_rr", 0.62, -0.78],
    ];
    for (const [id, wx, wz] of wheels) {
      this.addWashablePart({
        id,
        geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.34, 0.34, 0.24, seg)),
        cleanHex: 0x1e293b,
        res: smallRes,
        wrapU: true,
        metalness: 0.18,
        roughness: 0.6,
        position: [wx, -0.72, wz],
        rotation: [0, 0, Math.PI / 2],
      });
    }
  }

  private buildDino(res: number, seg: number): void {
    const smallRes = Math.max(32, Math.round(res * 0.7));

    // Sandstone museum pedestal plinth
    this.addWashablePart({
      id: "plinth",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(1.58, 0.34, 2.1)),
      cleanHex: 0xe7e5e4,
      res,
      wrapU: false,
      metalness: 0.08,
      roughness: 0.48,
      position: [0, -1.18, 0],
    });

    // Chunky emerald T-Rex torso
    this.addWashablePart({
      id: "torso",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.84, 0.86, 1.18)),
      cleanHex: 0x16a34a,
      res,
      wrapU: false,
      metalness: 0.18,
      roughness: 0.36,
      areaWeight: 1.4,
      position: [0, -0.04, 0.05],
      rotation: [-0.22, 0, 0],
    });

    // Big sculpted blocky head & snout
    this.addWashablePart({
      id: "head",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.68, 0.58, 0.94)),
      cleanHex: 0x22c55e,
      res,
      wrapU: false,
      metalness: 0.18,
      roughness: 0.34,
      position: [0, 0.78, 0.68],
    });

    // Sweeping back tail
    this.addWashablePart({
      id: "tail",
      geometry: new THREE.ConeGeometry(0.36, 1.28, seg),
      cleanHex: 0x15803d,
      res,
      wrapU: true,
      metalness: 0.18,
      roughness: 0.38,
      position: [0, -0.18, -1.04],
      rotation: [-Math.PI / 2 - 0.18, 0, 0],
    });

    // Golden dorsal crest ridge
    this.addWashablePart({
      id: "crest",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.22, 0.24, 1.1)),
      cleanHex: 0xeab308,
      res: smallRes,
      wrapU: false,
      metalness: 0.4,
      roughness: 0.3,
      position: [0, 0.48, -0.04],
      rotation: [-0.22, 0, 0],
    });

    // Sturdy left & right hind legs
    this.addWashablePart({
      id: "leg_l",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.32, 0.72, 0.44)),
      cleanHex: 0x15803d,
      res: smallRes,
      wrapU: false,
      metalness: 0.18,
      roughness: 0.38,
      position: [-0.36, -0.68, -0.08],
    });

    this.addWashablePart({
      id: "leg_r",
      geometry: applyAtlasBoxUVs(new THREE.BoxGeometry(0.32, 0.72, 0.44)),
      cleanHex: 0x15803d,
      res: smallRes,
      wrapU: false,
      metalness: 0.18,
      roughness: 0.38,
      position: [0.36, -0.68, -0.08],
    });
  }

  private buildFountain(res: number, seg: number): void {
    const smallRes = Math.max(32, Math.round(res * 0.72));

    // Octagonal lower marble basin wall
    this.addWashablePart({
      id: "lower_basin",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(1.26, 1.32, 0.44, 8)),
      cleanHex: 0xf1f5f9,
      res,
      wrapU: true,
      metalness: 0.12,
      roughness: 0.35,
      areaWeight: 1.45,
      position: [0, -1.06, 0],
    });

    // Lower sparkling turquoise water pool surface
    this.addWashablePart({
      id: "lower_water",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(1.12, 1.12, 0.14, seg)),
      cleanHex: 0x38bdf8,
      res,
      wrapU: true,
      metalness: 0.3,
      roughness: 0.16,
      position: [0, -0.82, 0],
    });

    // Center sculpted marble pedestal column
    this.addWashablePart({
      id: "center_column",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.34, 0.44, 1.08, seg)),
      cleanHex: 0xe2e8f0,
      res,
      wrapU: true,
      metalness: 0.12,
      roughness: 0.36,
      position: [0, -0.22, 0],
    });

    // Middle tier flared bowl
    this.addWashablePart({
      id: "mid_bowl",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.86, 0.42, 0.34, seg)),
      cleanHex: 0xf8fafc,
      res,
      wrapU: true,
      metalness: 0.14,
      roughness: 0.32,
      position: [0, 0.34, 0],
    });

    // Upper marble column
    this.addWashablePart({
      id: "upper_column",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.24, 0.3, 0.54, seg)),
      cleanHex: 0xe2e8f0,
      res: smallRes,
      wrapU: true,
      metalness: 0.12,
      roughness: 0.36,
      position: [0, 0.76, 0],
    });

    // Top tier crown bowl
    this.addWashablePart({
      id: "top_bowl",
      geometry: applySeparateCylinderUVs(new THREE.CylinderGeometry(0.54, 0.26, 0.26, seg)),
      cleanHex: 0xf8fafc,
      res: smallRes,
      wrapU: true,
      metalness: 0.14,
      roughness: 0.32,
      position: [0, 1.12, 0],
    });

    // Gleaming brass water spout spire
    this.addWashablePart({
      id: "brass_spire",
      geometry: new THREE.ConeGeometry(0.2, 0.48, seg),
      cleanHex: 0xf59e0b,
      res: smallRes,
      wrapU: true,
      metalness: 0.65,
      roughness: 0.24,
      position: [0, 1.48, 0],
    });
  }

  public getRawPercentClean(): number {
    let weightedInit = 0;
    let weightedRem = 0;
    for (const part of this.parts) {
      if (part.initialGrimeSum <= 0) continue;
      weightedInit += part.surfaceArea;
      weightedRem += part.surfaceArea * (part.remainingGrimeSum / part.initialGrimeSum);
    }
    if (weightedInit <= 0) return 100;
    const raw = (1 - weightedRem / weightedInit) * 100;
    return Math.max(0, Math.min(100, raw));
  }

  public getFacePercentClean(faceIdx: number): number {
    const init = this.totalFaceInitial[faceIdx] ?? 0;
    if (init <= 0) return 100;
    const rem = this.totalFaceRemaining[faceIdx] ?? 0;
    return Math.max(0, Math.min(100, (1 - rem / init) * 100));
  }

  public getBottomPercentClean(): number {
    return this.getFacePercentClean(3);
  }

  /**
   * Scales cleanliness smoothly against cleanTargetPercent while capping at 99%
   * until all 6 cardinal sides and every washable part meet the strictness bar.
   */
  public getPercentClean(): number {
    if (this.isComplete()) return 100;
    const raw = this.getRawPercentClean();
    return Math.max(0, Math.min(99, (raw / this.cleanTargetPercent) * 100));
  }

  public isComplete(): boolean {
    if (this.getRawPercentClean() < this.cleanTargetPercent) return false;
    // Enforce cleaning EVERY cardinal direction (+X, -X, +Y, -Y, +Z, -Z)
    for (let b = 0; b < 6; b++) {
      if (this.totalFaceInitial[b]! <= 0) continue;
      if (this.getFacePercentClean(b) < 88) return false;
    }
    // Enforce that no washable part is left unwashed
    for (const part of this.parts) {
      if (part.initialGrimeSum <= 0) continue;
      const partClean = (1 - part.remainingGrimeSum / part.initialGrimeSum) * 100;
      if (part.surfaceArea >= 0.7 && partClean < 89) return false;
      if (part.surfaceArea >= 0.45 && partClean < 80) return false;
      if (part.surfaceArea >= 0.25 && partClean < 65) return false;
    }
    return true;
  }

  /**
   * Measures thoroughness across all 6 sides and small trim/corner parts right
   * before completion wipes the final sliver of remaining grime.
   */
  public getEdgeCornerStats(): EdgeCornerStats {
    const surfacePercent = this.getRawPercentClean();
    const faceLabels = [
      "Right side",
      "Left side",
      "Top surface",
      "Underside",
      "Front side",
      "Back side",
    ];

    const activeFaces: Array<{ label: string; pct: number }> = [];
    for (let b = 0; b < 6; b++) {
      if (this.totalFaceInitial[b]! <= 0) continue;
      activeFaces.push({
        label: faceLabels[b]!,
        pct: this.getFacePercentClean(b),
      });
    }

    const avgFace =
      activeFaces.length > 0
        ? activeFaces.reduce((s, f) => s + f.pct, 0) / activeFaces.length
        : 100;
    const worstFace =
      activeFaces.length > 0 ? Math.min(...activeFaces.map((f) => f.pct)) : 100;

    let detailInit = 0;
    let detailRem = 0;
    for (const part of this.parts) {
      if (part.initialGrimeSum <= 0 || part.surfaceArea >= 0.7) continue;
      detailInit += part.surfaceArea;
      detailRem += part.surfaceArea * (part.remainingGrimeSum / part.initialGrimeSum);
    }
    const hasDetail = detailInit > 0;
    const detailPct = hasDetail
      ? Math.max(0, Math.min(100, (1 - detailRem / detailInit) * 100))
      : avgFace;

    const edgeCornerPercent = hasDetail
      ? avgFace * 0.4 + worstFace * 0.3 + detailPct * 0.3
      : avgFace * 0.55 + worstFace * 0.45;

    const gapCandidates: Array<{ label: string; pct: number }> = activeFaces.filter(
      (f) => f.pct < 95,
    );
    if (hasDetail && detailPct < 93) {
      gapCandidates.push({ label: "Trim & corner details", pct: detailPct });
    }
    const gaps = gapCandidates
      .sort((a, b) => a.pct - b.pct)
      .slice(0, 3)
      .map((g) => g.label);

    return {
      edgeCornerPercent: Math.max(0, Math.min(100, edgeCornerPercent)),
      surfacePercent,
      gaps,
    };
  }

  public applySprayAtUV(
    partIndex: number,
    u: number,
    v: number,
    nozzle: NozzleType,
  ): ItemSprayResult {
    const part = this.parts[partIndex];
    if (!part) {
      return { grimeRemoved: 0, heavyBreakthrough: false, percentClean: this.getPercentClean() };
    }

    const res = part.res;
    const cx = Math.max(0, Math.min(res - 1, u * res));
    const cy = Math.max(0, Math.min(res - 1, (1 - v) * res));

    // Focused UV brush radius for deliberate, satisfying multi-pass washing
    const baseRadius =
      nozzle === "fan" ? res * 0.115 : nozzle === "soap" ? res * 0.13 : res * 0.055;
    const radius = Math.max(2.2, baseRadius / Math.sqrt(part.areaWeight));
    const r2 = radius * radius;

    const yStart = Math.max(0, Math.floor(cy - radius));
    const yEnd = Math.min(res - 1, Math.ceil(cy + radius));

    let minX = res;
    let maxX = -1;
    let grimeRemoved = 0;
    let heavyCleared = 0;
    let soapApplied = 0;
    let needsSoapHits = 0;
    let dirtyVisual = false;

    for (let y = yStart; y <= yEnd; y++) {
      const dy = y - cy;
      const dy2 = dy * dy;
      const rowOffset = y * res;

      const xSpan = Math.ceil(Math.sqrt(Math.max(0, r2 - dy2)));
      for (let dxRaw = -xSpan; dxRaw <= xSpan; dxRaw++) {
        let x = Math.round(cx + dxRaw);
        if (part.wrapU) {
          x = ((x % res) + res) % res;
        } else if (x < 0 || x >= res) {
          continue;
        }

        const d2 = (dxRaw * dxRaw + dy2) / r2;
        if (d2 >= 1) continue;

        const idx = rowOffset + x;
        const current = part.grime[idx]!;
        const curSoap = part.soap[idx]!;
        if (current === 0 && curSoap === 0) continue;

        const falloff = 1 - d2 * 0.65;

        if (nozzle === "soap") {
          if (current === 0) continue;
          const prevStub = part.stubborn[idx]!;
          if (prevStub > 0) {
            const nextStub = Math.max(0, prevStub - Math.round(200 * falloff));
            if (nextStub < prevStub) {
              part.stubborn[idx] = nextStub;
              if (prevStub > 20 && nextStub <= 20) heavyCleared++;
            }
          }
          const nextSoap = Math.min(255, curSoap + Math.round(160 * falloff));
          if (nextSoap > curSoap) {
            part.soap[idx] = nextSoap;
            soapApplied += nextSoap - curSoap;
          }
          dirtyVisual = true;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          continue;
        }

        // Water can't cut through un-foamed stubborn grime
        if (part.stubborn[idx]! > 20) {
          needsSoapHits++;
          continue;
        }

        if (curSoap > 0) {
          const nextSoap = Math.max(0, curSoap - Math.round(190 * falloff));
          if (nextSoap !== curSoap) {
            part.soap[idx] = nextSoap;
            dirtyVisual = true;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
          }
        }
        if (current === 0) continue;

        const soapBoost = curSoap > 25 ? 2.1 : 1.0;
        const power =
          (nozzle === "narrow" ? 140 : current > 145 ? 16 : 56) * falloff * soapBoost;

        const next = current <= power + 6 ? 0 : Math.round(current - power);
        const diff = current - next;
        if (diff > 0) {
          if (current >= 155 && next < 155) heavyCleared++;
          part.grime[idx] = next;
          if (next === 0) part.soap[idx] = 0;
          part.remainingGrimeSum -= diff;
          this.totalRemainingGrime -= diff;
          const flag = part.reachable[idx]!;
          if (flag >= 1 && flag <= 6) {
            const b = flag - 1;
            part.faceRemaining[b] = Math.max(0, part.faceRemaining[b]! - diff);
            this.totalFaceRemaining[b] = Math.max(0, this.totalFaceRemaining[b]! - diff);
          }
          grimeRemoved += diff;
          dirtyVisual = true;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }
      }
    }

    if (this.totalRemainingGrime < 0) this.totalRemainingGrime = 0;

    if (dirtyVisual) {
      if (part.wrapU && maxX - minX > res * 0.5) {
        this.rebuildPartRect(part, 0, yStart, res - 1, yEnd);
      } else if (maxX >= minX) {
        this.rebuildPartRect(
          part,
          Math.max(0, minX - 1),
          Math.max(0, yStart - 1),
          Math.min(res - 1, maxX + 1),
          Math.min(res - 1, yEnd + 1),
        );
      }
    }

    return {
      grimeRemoved,
      soapApplied,
      needsSoapHit: needsSoapHits >= 3,
      heavyBreakthrough: heavyCleared >= 3,
      percentClean: this.getPercentClean(),
    };
  }

  public clearAllRemaining(): void {
    for (const part of this.parts) {
      part.grime.fill(0);
      part.stubborn.fill(0);
      part.soap.fill(0);
      part.remainingGrimeSum = 0;
      part.faceRemaining.fill(0);
      this.rebuildPartRect(part, 0, 0, part.res - 1, part.res - 1);
    }
    this.totalRemainingGrime = 0;
    this.totalFaceRemaining.fill(0);
  }

  public findDirtiestPartWorldPosition(): { pos: THREE.Vector3; partId: string } | null {
    // First check if any cardinal face is still below 88% clean and guide directly to it
    let worstFace = -1;
    let worstFaceClean = 88;
    for (let b = 0; b < 6; b++) {
      if (this.totalFaceInitial[b]! <= 0) continue;
      const pct = this.getFacePercentClean(b);
      if (pct < worstFaceClean) {
        worstFaceClean = pct;
        worstFace = b;
      }
    }
    if (worstFace >= 0) {
      let worstPart: WashablePart | null = null;
      let worstRem = 0;
      for (const part of this.parts) {
        const rem = part.faceRemaining[worstFace] ?? 0;
        if (rem > worstRem) {
          worstRem = rem;
          worstPart = part;
        }
      }
      if (worstPart) {
        const pos = new THREE.Vector3();
        worstPart.mesh.getWorldPosition(pos);
        return { pos, partId: worstPart.id };
      }
    }

    let worst: WashablePart | null = null;
    let worstRatio = 0.015;
    for (const part of this.parts) {
      const ratio = part.initialGrimeSum > 0 ? part.remainingGrimeSum / part.initialGrimeSum : 0;
      if (ratio > worstRatio) {
        worstRatio = ratio;
        worst = part;
      }
    }
    if (!worst) return null;
    const pos = new THREE.Vector3();
    worst.mesh.getWorldPosition(pos);
    return { pos, partId: worst.id };
  }

  public serializeSnapshot(): string {
    const sample = 10;
    const bytesPerPart = Math.ceil((sample * sample) / 2);
    const buf = new Uint8Array(this.parts.length * bytesPerPart);
    let offset = 0;

    for (const part of this.parts) {
      const res = part.res;
      for (let i = 0; i < sample * sample; i += 2) {
        const sy0 = Math.floor(i / sample);
        const sx0 = i % sample;
        const v0 = this.sampleBlockAvg(part, sx0, sy0, sample, res);

        const sy1 = Math.floor((i + 1) / sample);
        const sx1 = (i + 1) % sample;
        const v1 = this.sampleBlockAvg(part, sx1, sy1, sample, res);

        const q0 = Math.min(15, Math.round((v0 / 255) * 15));
        const q1 = Math.min(15, Math.round((v1 / 255) * 15));
        buf[offset++] = (q0 << 4) | q1;
      }
    }

    let binary = "";
    for (let i = 0; i < buf.length; i++) {
      binary += String.fromCharCode(buf[i]!);
    }
    return `v1:${this.parts.length}:${btoa(binary)}`;
  }

  private sampleBlockAvg(
    part: WashablePart,
    bx: number,
    by: number,
    sample: number,
    res: number,
  ): number {
    const x0 = Math.floor((bx / sample) * res);
    const x1 = Math.max(x0 + 1, Math.floor(((bx + 1) / sample) * res));
    const y0 = Math.floor((by / sample) * res);
    const y1 = Math.max(y0 + 1, Math.floor(((by + 1) / sample) * res));
    let sum = 0;
    let count = 0;
    for (let y = y0; y < Math.min(res, y1); y++) {
      for (let x = x0; x < Math.min(res, x1); x++) {
        const idx = y * res + x;
        if (part.reachable[idx] === 0) continue;
        sum += part.grime[idx]!;
        count++;
      }
    }
    return count > 0 ? sum / count : 0;
  }

  public restoreSnapshot(snapshot: string): void {
    try {
      const parts = snapshot.split(":");
      if (parts.length !== 3 || parts[0] !== "v1") return;
      const partCount = Number(parts[1]);
      if (partCount !== this.parts.length) return;
      const binary = atob(parts[2]!);
      const sample = 10;
      const bytesPerPart = Math.ceil((sample * sample) / 2);
      if (binary.length !== partCount * bytesPerPart) return;

      let totalRem = 0;
      this.totalFaceRemaining.fill(0);
      let offset = 0;

      for (const part of this.parts) {
        const res = part.res;
        const grid = new Uint8Array(sample * sample);
        for (let i = 0; i < sample * sample; i += 2) {
          const byte = binary.charCodeAt(offset++);
          grid[i] = Math.round(((byte >> 4) & 0x0f) * (255 / 15));
          grid[i + 1] = Math.round((byte & 0x0f) * (255 / 15));
        }

        let partRem = 0;
        part.faceRemaining.fill(0);
        for (let y = 0; y < res; y++) {
          const sy = Math.min(sample - 1, Math.floor((y / res) * sample));
          for (let x = 0; x < res; x++) {
            const idx = y * res + x;
            const flag = part.reachable[idx]!;
            if (flag === 0) {
              part.grime[idx] = 0;
              continue;
            }
            const sx = Math.min(sample - 1, Math.floor((x / res) * sample));
            const restoredVal = grid[sy * sample + sx]!;
            const original = part.grime[idx]!;
            const clamped = restoredVal <= 18 ? 0 : Math.min(original, restoredVal);
            // Cells already washed down were necessarily soaped first
            if (clamped < original - 24) part.stubborn[idx] = 0;
            part.grime[idx] = clamped;
            partRem += clamped;
            if (flag >= 1 && flag <= 6) {
              const b = flag - 1;
              part.faceRemaining[b] = part.faceRemaining[b]! + clamped;
            }
          }
        }

        part.remainingGrimeSum = partRem;
        totalRem += partRem;
        for (let b = 0; b < 6; b++) {
          this.totalFaceRemaining[b] = this.totalFaceRemaining[b]! + part.faceRemaining[b]!;
        }
        this.rebuildPartRect(part, 0, 0, res - 1, res - 1);
      }

      this.totalRemainingGrime = totalRem;
    } catch {
      // Ignore malformed snapshots safely
    }
  }

  private rebuildPartRect(
    part: WashablePart,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ): void {
    const res = part.res;
    const data = part.imageData.data;
    const [cr, cg, cb] = part.cleanRgb;
    const [lr, lg, lb] = this.job.grimeColor;
    const [hr, hg, hb] = this.job.heavyGrimeColor;

    for (let y = y0; y <= y1; y++) {
      const rowOffset = y * res;
      for (let x = x0; x <= x1; x++) {
        const idx = rowOffset + x;
        const val = part.grime[idx]!;
        const soapVal = part.soap[idx]!;
        const stubVal = part.stubborn[idx]!;
        const p = idx * 4;

        if (val === 0 && soapVal === 0) {
          data[p] = cr;
          data[p + 1] = cg;
          data[p + 2] = cb;
          data[p + 3] = 255;
          continue;
        }

        const alpha = val === 0 ? 0 : Math.min(0.95, 0.22 + (val / 255) * 0.74);
        const heavyFactor = Math.max(0, Math.min(1, (val - 110) / 110));
        const grain = (part.noise[idx]! - 15) * 0.85;
        const hatch = (x + y) % 4 === 0 ? -14 : (x - y) % 6 === 0 ? 9 : 0;
        const heavyDot = val >= 155 && x % 3 === 0 && y % 3 === 0 ? -24 : 0;

        let gr = lr + (hr - lr) * heavyFactor + grain + hatch + heavyDot;
        let gg = lg + (hg - lg) * heavyFactor + grain + hatch + heavyDot;
        let gb = lb + (hb - lb) * heavyFactor + grain + hatch + heavyDot;

        // Hardened stubborn grime: darker glossy tar with crosshatch cue
        if (stubVal > 20) {
          const tarCross = (x + y) % 3 === 0 || (x - y + 300) % 3 === 0 ? -16 : 10;
          gr = gr * 0.58 + tarCross;
          gg = gg * 0.54 + tarCross;
          gb = gb * 0.62 + tarCross;
        }

        let outR = cr * (1 - alpha) + gr * alpha;
        let outG = cg * (1 - alpha) + gg * alpha;
        let outB = cb * (1 - alpha) + gb * alpha;

        // Frothy white-lilac soap foam with bubble highlights
        if (soapVal > 0) {
          const foamMix = Math.min(0.75, (soapVal / 255) * 0.7);
          const bubble = (x * 3 + y * 5) % 9 === 0 ? 14 : 0;
          outR = outR * (1 - foamMix) + (240 + bubble) * foamMix;
          outG = outG * (1 - foamMix) + (234 + bubble) * foamMix;
          outB = outB * (1 - foamMix) + 255 * foamMix;
        }

        data[p] = Math.max(0, Math.min(255, Math.round(outR)));
        data[p + 1] = Math.max(0, Math.min(255, Math.round(outG)));
        data[p + 2] = Math.max(0, Math.min(255, Math.round(outB)));
        data[p + 3] = 255;
      }
    }

    part.ctx.putImageData(part.imageData, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
    part.texture.needsUpdate = true;
  }

  public dispose(): void {
    for (const part of this.parts) {
      part.mesh.geometry.dispose();
      part.material.dispose();
      part.texture.dispose();
    }
  }
}

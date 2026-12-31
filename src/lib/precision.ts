export interface PrecisionFactor {
  id: "edges_corners" | "surface_finish" | "overspray";
  label: string;
  /** Signed points contributed: positive for rewards, 0 or negative for overspray deduction */
  points: number;
  /** Maximum points available (reward) or maximum possible deduction (overspray) */
  maxPoints: number;
  /** Short color-independent status tag (e.g. "Strong", "Needs work", "Minor", "None") */
  statusLabel: string;
  /** Percentage or metric readout (e.g. "98% clean", "32% overspray") */
  metricText: string;
  kind: "reward" | "deduction";
  /** Plain-language explanation naming any specific unfinished gap */
  detail: string;
}

export interface PrecisionBreakdown {
  score: number;
  edgeCornerPercent: number;
  surfacePercent: number;
  oversprayPercent: number;
  gaps: string[];
  tip: string;
  factors: PrecisionFactor[];
}

export interface EdgeCornerStats {
  edgeCornerPercent: number;
  surfacePercent: number;
  gaps: string[];
}

export const PRECISION_EXPLANATION =
  "Precision rewards thorough cleaning of edges, corners, and tight spots (up to 65 pts) plus overall finish (35 pts). Leftover corner grime lowers it most; spraying already-clean areas is only a small deduction (up to −12 pts).";

export function computePrecisionBreakdown(params: {
  edgeCornerPercent: number;
  surfacePercent: number;
  sprayFrames: number;
  productiveFrames: number;
  gaps: string[];
  jobType: "wall" | "item";
}): PrecisionBreakdown {
  const edgeCornerPercent = Math.max(0, Math.min(100, params.edgeCornerPercent));
  const surfacePercent = Math.max(0, Math.min(100, params.surfacePercent));

  const rawOversprayRatio =
    params.sprayFrames > 0
      ? Math.max(0, Math.min(1, 1 - params.productiveFrames / params.sprayFrames))
      : 0;
  const oversprayPercent = Math.round(rawOversprayRatio * 100);

  // Dominant contributor (0..65 pts): sensitive to leaving corners/edges grimy
  const edgeCornerPoints = Math.round(65 * Math.pow(edgeCornerPercent / 100, 2.2));

  // Main surface coverage (0..35 pts)
  const surfacePoints = Math.round(35 * Math.pow(surfacePercent / 100, 1.5));

  // Minor deduction (0..12 pts) with a generous 25% free allowance for natural sweeping
  const effectiveOverspray = Math.max(0, rawOversprayRatio - 0.25);
  const oversprayPenalty = Math.min(12, Math.round(effectiveOverspray * 16));

  const score = Math.max(1, Math.min(100, edgeCornerPoints + surfacePoints - oversprayPenalty));
  const gaps = params.gaps.slice(0, 3);

  const edgeCornerRounded = Math.round(edgeCornerPercent);
  const surfaceRounded = Math.round(surfacePercent);

  const edgeStatus =
    edgeCornerPercent >= 96 ? "Strong" : edgeCornerPercent >= 88 ? "Good" : "Gap";

  const edgeDetail =
    gaps.length > 0
      ? `Leftover grime in: ${gaps.join(", ")}.`
      : params.jobType === "item"
        ? "All sides, undersides, and corner trim were scrubbed clean."
        : "All four corners and outer edges were scrubbed clean.";

  const surfaceStatus = surfacePercent >= 98 ? "Spotless" : "Clean";
  const surfaceDetail =
    surfacePercent >= 99
      ? "Main surface was washed evenly from end to end."
      : "Main surface finished clean with minor haze before auto-finish.";

  const oversprayStatus =
    oversprayPenalty === 0 ? "None" : oversprayPenalty <= 4 ? "Minor" : "Moderate";
  const oversprayDetail =
    oversprayPenalty === 0
      ? "Minimal spraying on already-clean areas — no deduction."
      : `Some spray passed over already-clean spots (−${oversprayPenalty} pts max minor penalty).`;

  let tip: string;
  if (gaps.length > 0) {
    tip =
      params.jobType === "item"
        ? `Next job: spin to check ${gaps[0]!.toLowerCase()} and tight trim before finishing.`
        : `Next job: trace ${gaps[0]!.toLowerCase()} with a slow pass before finishing.`;
  } else if (oversprayPenalty >= 5) {
    tip = "Next job: great corners! Ease off the trigger over spotless areas for 95%+.";
  } else {
    tip = "Thorough edge-to-edge work — keep tracing corners like this for top scores!";
  }

  const factors: PrecisionFactor[] = [
    {
      id: "edges_corners",
      label: params.jobType === "item" ? "Edges, Corners & Sides" : "Edges & Corners",
      points: edgeCornerPoints,
      maxPoints: 65,
      statusLabel: edgeStatus,
      metricText: `${edgeCornerRounded}% clean`,
      kind: "reward",
      detail: edgeDetail,
    },
    {
      id: "surface_finish",
      label: "Main Surface Finish",
      points: surfacePoints,
      maxPoints: 35,
      statusLabel: surfaceStatus,
      metricText: `${surfaceRounded}% clean`,
      kind: "reward",
      detail: surfaceDetail,
    },
    {
      id: "overspray",
      label: "Clean-Area Overspray",
      points: -oversprayPenalty,
      maxPoints: 12,
      statusLabel: oversprayStatus,
      metricText: `${oversprayPercent}% overspray`,
      kind: "deduction",
      detail: oversprayDetail,
    },
  ];

  return {
    score,
    edgeCornerPercent: edgeCornerRounded,
    surfacePercent: surfaceRounded,
    oversprayPercent,
    gaps,
    tip,
    factors,
  };
}

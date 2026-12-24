import {
  CityInstance,
  Coord,
  Direction,
  LabConfig,
  OfficialTwistId,
  ReflexFailureReport,
  TeleportPair,
  VectorBenchmarkResult,
} from './types';
import { createRng, groupSeed, stamp } from './prng';

export const DIRS: { dir: Direction; dirIdx: number; dr: number; dc: number }[] = [
  { dir: 'U', dirIdx: 0, dr: -1, dc: 0 },
  { dir: 'R', dirIdx: 1, dr: 0, dc: 1 },
  { dir: 'D', dirIdx: 2, dr: 1, dc: 0 },
  { dir: 'L', dirIdx: 3, dr: 0, dc: -1 },
];

export const OPPOSITE_DIR: Record<Direction, Direction> = {
  U: 'D',
  D: 'U',
  L: 'R',
  R: 'L',
};

export function hasTwist(config: LabConfig, twist: OfficialTwistId): boolean {
  return config.assignedTwists[0] === twist || config.assignedTwists[1] === twist;
}

export function cellIdx(r: number, c: number, cols: number): number {
  return r * cols + c;
}

export function idxToCoord(idx: number, cols: number): Coord {
  return { r: Math.floor(idx / cols), c: idx % cols };
}

export function manhattanDist(a: Coord, b: Coord): number {
  return Math.abs(a.r - b.r) + Math.abs(a.c - b.c);
}

export interface GridMove {
  to: Coord;
  dirIdx: number; // 0..3 cardinal, 4 teleport
  dir: Direction | 'T';
  baseCost: number;
  isTeleport: boolean;
}

/**
 * Returns valid outgoing grid moves from (r, c), respecting walls, one-way streets,
 * wind drift, and teleport tunnels.
 */
export function getGridMoves(
  instance: CityInstance,
  config: LabConfig,
  r: number,
  c: number
): GridMove[] {
  const out: GridMove[] = [];
  const idx = cellIdx(r, c, instance.cols);
  const oneWayActive = hasTwist(config, 'one_way');
  const windActive = hasTwist(config, 'wind_drift');
  const forcedDir = oneWayActive ? instance.oneWayMap[idx] : undefined;
  const upwindDir = OPPOSITE_DIR[config.windDir];

  for (const { dir, dirIdx, dr, dc } of DIRS) {
    if (forcedDir && dir !== forcedDir) continue;
    const nr = r + dr;
    const nc = c + dc;
    if (nr < 0 || nr >= instance.rows || nc < 0 || nc >= instance.cols) continue;
    const nIdx = cellIdx(nr, nc, instance.cols);
    const cellCost = instance.costMap[nIdx];
    if (cellCost <= 0) continue;

    let moveCost = cellCost;
    if (windActive && dir === upwindDir) {
      moveCost += config.windPenalty;
    }

    out.push({
      to: { r: nr, c: nc },
      dirIdx,
      dir,
      baseCost: moveCost,
      isTeleport: false,
    });
  }

  // Teleport tunnels twist: bidirectional portal edges
  if (hasTwist(config, 'teleport_tunnels')) {
    for (const pair of instance.teleports) {
      if (pair.a.r === r && pair.a.c === c) {
        out.push({
          to: pair.b,
          dirIdx: 4,
          dir: 'T',
          baseCost: pair.cost,
          isTeleport: true,
        });
      } else if (pair.b.r === r && pair.b.c === c) {
        out.push({
          to: pair.a,
          dirIdx: 4,
          dir: 'T',
          baseCost: pair.cost,
          isTeleport: true,
        });
      }
    }
  }

  return out;
}

function bfsReachableSteps(
  instance: CityInstance,
  config: LabConfig,
  start: Coord
): Int32Array {
  const n = instance.rows * instance.cols;
  const dist = new Int32Array(n).fill(-1);
  const startIdx = cellIdx(start.r, start.c, instance.cols);
  dist[startIdx] = 0;
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  queue[tail++] = startIdx;

  while (head < tail) {
    const cur = queue[head++];
    const cr = Math.floor(cur / instance.cols);
    const cc = cur % instance.cols;
    for (const mv of getGridMoves(instance, config, cr, cc)) {
      const nIdx = cellIdx(mv.to.r, mv.to.c, instance.cols);
      if (dist[nIdx] === -1) {
        dist[nIdx] = dist[cur] + 1;
        queue[tail++] = nIdx;
      }
    }
  }
  return dist;
}

/**
 * Deterministically generates a solvable CS-370 city instance (20–40 grid, 4–6 stops,
 * terrain weights, all 8 twist fixtures, plus rival & slip settings for semester project).
 */
export function generateCityInstance(config: LabConfig, seedOverride?: number): CityInstance {
  const baseSeed = seedOverride ?? groupSeed(config.members);
  const rows = Math.max(5, Math.min(40, Math.floor(config.rows)));
  const cols = Math.max(5, Math.min(40, Math.floor(config.cols)));
  const n = rows * cols;

  for (let attempt = 0; attempt < 25; attempt++) {
    const rng = createRng(baseSeed + attempt * 7919);
    const costMap = new Float64Array(n);
    const rushZone = new Uint8Array(n);
    const elevation = new Uint8Array(n);

    const centerR = Math.floor(rows / 2);
    const centerC = Math.floor(cols / 2);
    const zoneRadius = Math.max(2.2, Math.min(rows, cols) * 0.28);

    // Depot near top-left or seeded quadrant
    const depot: Coord = {
      r: Math.min(rows - 1, Math.floor(rng() * Math.max(2, Math.floor(rows * 0.15)))),
      c: Math.min(cols - 1, Math.floor(rng() * Math.max(2, Math.floor(cols * 0.15)))),
    };
    const depotIdx = cellIdx(depot.r, depot.c, cols);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = cellIdx(r, c, cols);
        const isDepot = idx === depotIdx;
        const isWall = !isDepot && rng() < config.obstacleRatio;
        if (isWall) {
          costMap[idx] = 0;
          elevation[idx] = 0;
        } else {
          const distCenter = Math.hypot(r - centerR, c - centerC);
          const inZone = distCenter <= zoneRadius;
          rushZone[idx] = inZone ? 1 : 0;
          // Varied terrain cost 1..4 (plus rush zone bias)
          const baseTerrain = 1 + Math.floor(rng() * 3);
          costMap[idx] = baseTerrain + (inZone ? 1 : 0);
          elevation[idx] = Math.min(3, Math.floor((r + c) / Math.max(3, Math.floor((rows + cols) / 4))));
        }
      }
    }
    costMap[depotIdx] = 1;

    const openCells: Coord[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = cellIdx(r, c, cols);
        if (idx === depotIdx) continue;
        if (costMap[idx] > 0) openCells.push({ r, c });
      }
    }
    for (let i = openCells.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [openCells[i], openCells[j]] = [openCells[j], openCells[i]];
    }

    // 4–6 delivery stops well-distributed across city
    const stops: Coord[] = [];
    const targetStops = Math.max(1, Math.min(6, config.numStops));
    const minSpacing = Math.max(2, Math.floor(Math.min(rows, cols) / 3.4));
    for (const cand of openCells) {
      if (stops.length >= targetStops) break;
      const farEnough =
        manhattanDist(cand, depot) >= minSpacing &&
        stops.every((s) => manhattanDist(cand, s) >= minSpacing);
      if (farEnough) stops.push(cand);
    }
    for (const cand of openCells) {
      if (stops.length >= targetStops) break;
      if (!stops.some((s) => s.r === cand.r && s.c === cand.c)) stops.push(cand);
    }

    const usedSet = new Set<number>([
      depotIdx,
      ...stops.map((s) => cellIdx(s.r, s.c, cols)),
    ]);

    // Charging stations spaced across districts
    const chargers: Coord[] = [];
    const targetChargers = Math.max(1, Math.min(5, config.numChargers));
    const chargerCandidates = openCells.filter((c) => !usedSet.has(cellIdx(c.r, c.c, cols)));
    for (const cand of chargerCandidates) {
      if (chargers.length >= targetChargers) break;
      const spacing = Math.max(3, Math.floor(Math.min(rows, cols) / 3.2));
      if (
        manhattanDist(cand, depot) >= 3 &&
        chargers.every((ch) => manhattanDist(cand, ch) >= spacing)
      ) {
        chargers.push(cand);
        usedSet.add(cellIdx(cand.r, cand.c, cols));
      }
    }
    for (const cand of chargerCandidates) {
      if (chargers.length >= targetChargers) break;
      const idx = cellIdx(cand.r, cand.c, cols);
      if (!usedSet.has(idx)) {
        chargers.push(cand);
        usedSet.add(idx);
      }
    }

    // One-way streets (~10% interior open non-terminal cells)
    const oneWayMap: Record<number, Direction> = {};
    for (let r = 1; r < rows - 1; r++) {
      for (let c = 1; c < cols - 1; c++) {
        const idx = cellIdx(r, c, cols);
        if (costMap[idx] <= 0 || usedSet.has(idx)) continue;
        if (rng() < 0.1) {
          const valid = DIRS.filter(({ dr, dc }) => costMap[cellIdx(r + dr, c + dc, cols)] > 0);
          if (valid.length > 0) {
            oneWayMap[idx] = valid[Math.floor(rng() * valid.length)].dir;
          }
        }
      }
    }

    // Toll gates (~9% non-terminal open cells)
    const tollCells: number[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = cellIdx(r, c, cols);
        if (costMap[idx] <= 0 || usedSet.has(idx)) continue;
        if (rng() < 0.09) tollCells.push(idx);
      }
    }

    // Teleport tunnel pairs (2 distant pairs)
    const teleports: TeleportPair[] = [];
    const portalPool = openCells.filter((c) => !usedSet.has(cellIdx(c.r, c.c, cols)));
    for (let p = 0; p < 2 && portalPool.length >= 2; p++) {
      const a = portalPool.shift()!;
      const farIdx = portalPool.findIndex(
        (b) => manhattanDist(a, b) >= Math.floor((rows + cols) * 0.45)
      );
      if (farIdx >= 0) {
        const b = portalPool.splice(farIdx, 1)[0];
        teleports.push({ a, b, cost: 2 });
        usedSet.add(cellIdx(a.r, a.c, cols));
        usedSet.add(cellIdx(b.r, b.c, cols));
      }
    }

    // Rival arrival deadlines per stop (generous enough that urgent ordering beats rival)
    const rivalDeadlines = stops.map((s, idx) =>
      Math.max(8, manhattanDist(depot, s) + 10 + idx * 8)
    );

    // Semester project rival & slip settings (Section 3.1)
    const rivalStart = openCells[openCells.length - 1] ?? { r: rows - 1, c: cols - 1 };
    const semesterProject = {
      rivalStart,
      rivalSpeed: Number((0.75 + rng() * 0.5).toFixed(2)),
      slipProbability: Number((0.05 + rng() * 0.15).toFixed(2)),
    };

    let minStepCost = Infinity;
    for (let i = 0; i < n; i++) {
      if (costMap[i] > 0 && costMap[i] < minStepCost) minStepCost = costMap[i];
    }
    if (!Number.isFinite(minStepCost)) minStepCost = 1;

    const candidate: CityInstance = {
      seed: baseSeed,
      rows,
      cols,
      costMap,
      rushZone,
      elevation,
      depot,
      stops,
      chargers,
      oneWayMap,
      tollCells,
      teleports,
      rivalDeadlines,
      semesterProject,
      minStepCost,
    };

    // Verify full strong connectivity between depot, all stops, and chargers
    const keyPoints = [depot, ...stops, ...chargers];
    let connected = true;
    for (const kp of keyPoints) {
      const dist = bfsReachableSteps(candidate, config, kp);
      for (const target of keyPoints) {
        if (dist[cellIdx(target.r, target.c, cols)] === -1) {
          connected = false;
          break;
        }
      }
      if (!connected) break;
    }

    // Verify fuel feasibility when fuel_charging is active
    if (connected && hasTwist(config, 'fuel_charging')) {
      const hubs = [depot, ...chargers];
      const dDepot = bfsReachableSteps(candidate, config, depot);
      const maxHubReach = Math.max(config.maxFuel, Math.floor((rows + cols) * 0.85));
      for (const st of stops) {
        const dFromStop = bfsReachableSteps(candidate, config, st);
        const minToHub = Math.min(...hubs.map((h) => dFromStop[cellIdx(h.r, h.c, cols)]));
        if (minToHub > Math.floor(maxHubReach * 0.72)) {
          connected = false;
          break;
        }
      }
      if (
        connected &&
        chargers.length > 0 &&
        !chargers.some((ch) => dDepot[cellIdx(ch.r, ch.c, cols)] <= config.maxFuel)
      ) {
        connected = false;
      }
    }

    if (connected) return candidate;
  }

  // Guaranteed open fallback
  const fallbackCost = new Float64Array(n).fill(1);
  const stops: Coord[] = [];
  for (let i = 0; i < Math.min(4, config.numStops); i++) {
    stops.push({
      r: Math.min(rows - 1, 2 + i * Math.max(1, Math.floor((rows - 4) / 4))),
      c: Math.min(cols - 1, cols - 2 - i * 2),
    });
  }
  return {
    seed: baseSeed,
    rows,
    cols,
    costMap: fallbackCost,
    rushZone: new Uint8Array(n),
    elevation: new Uint8Array(n),
    depot: { r: 0, c: 0 },
    stops,
    chargers: [{ r: Math.floor(rows / 2), c: Math.floor(cols / 2) }],
    oneWayMap: {},
    tollCells: [],
    teleports: [],
    rivalDeadlines: stops.map((_, i) => 15 + i * 10),
    semesterProject: {
      rivalStart: { r: rows - 1, c: cols - 1 },
      rivalSpeed: 1.0,
      slipProbability: 0.1,
    },
    minStepCost: 1,
  };
}

/**
 * Part A Benchmark: Contiguous TypedArray vectorised pass vs nested 2D array allocation loop.
 */
export function runVectorizedVsLoopBenchmark(
  config: LabConfig,
  gridSize = 200,
  iterations = 35
): VectorBenchmarkResult {
  const total = gridSize * gridSize;
  const rng = createRng(groupSeed(config.members) ^ 0x55aa);

  const flatBase = new Float64Array(total);
  const flatZone = new Uint8Array(total);
  const matrixBase: number[][] = [];
  const matrixZone: number[][] = [];

  for (let r = 0; r < gridSize; r++) {
    const rowB: number[] = [];
    const rowZ: number[] = [];
    for (let c = 0; c < gridSize; c++) {
      const idx = r * gridSize + c;
      const val = 1 + Math.floor(rng() * 4);
      const z = rng() < 0.25 ? 1 : 0;
      flatBase[idx] = val;
      flatZone[idx] = z;
      rowB.push(val);
      rowZ.push(z);
    }
    matrixBase.push(rowB);
    matrixZone.push(rowZ);
  }

  // Warm-up JIT before timing both paths fairly
  const flatOut = new Float64Array(total);
  for (let i = 0; i < total; i++) {
    flatOut[i] = flatBase[i] * (flatZone[i] ? 1.5 : 1.0);
  }

  const t0 = performance.now();
  let vecSum = 0;
  for (let it = 0; it < iterations; it++) {
    for (let i = 0; i < total; i++) {
      const v = flatBase[i] * (flatZone[i] ? 1.5 : 1.0) + (flatZone[i] ? 0.5 : 0.0);
      flatOut[i] = v;
      vecSum += v;
    }
  }
  const typedArrayMs = Math.max(0.05, performance.now() - t0);

  const t1 = performance.now();
  let loopSum = 0;
  for (let it = 0; it < iterations; it++) {
    const out2D: number[][] = [];
    for (let r = 0; r < gridSize; r++) {
      const rowOut: number[] = [];
      for (let c = 0; c < gridSize; c++) {
        const z = matrixZone[r][c];
        const v = matrixBase[r][c] * (z ? 1.5 : 1.0) + (z ? 0.5 : 0.0);
        rowOut.push(v);
        loopSum += v;
      }
      out2D.push(rowOut);
    }
  }
  const nestedLoopMs = Math.max(0.05, performance.now() - t1);

  return {
    gridSize,
    iterations,
    typedArrayMs: Number(typedArrayMs.toFixed(2)),
    nestedLoopMs: Number(nestedLoopMs.toFixed(2)),
    speedup: Number((nestedLoopMs / typedArrayMs).toFixed(2)),
    checksumMatch: Math.abs(vecSum - loopSum) < 1e-6,
    stamp: stamp(config, 'PART-A-BENCHMARK'),
  };
}

/**
 * Simple Reflex Agent simulation on our exact city (Section 4 Part A.4):
 * Uses strictly current percept (adjacent costs + greedy direction to nearest stop),
 * no internal visited memory or fuel/budget lookahead.
 */
export function simulateReflexAgent(
  instance: CityInstance,
  config: LabConfig
): ReflexFailureReport {
  const maxSteps = Math.min(250, instance.rows * instance.cols);
  let cur: Coord = { ...instance.depot };
  const fuelActive = hasTwist(config, 'fuel_charging');
  const tollActive = hasTwist(config, 'toll_budget');
  let fuel = fuelActive ? config.maxFuel : 99999;
  let budget = tollActive ? config.tollBudget : 99999;

  const visitedStops = new Set<number>();
  const path: Coord[] = [{ ...cur }];
  const chargerSet = new Set(instance.chargers.map((ch) => cellIdx(ch.r, ch.c, instance.cols)));
  const tollSet = new Set(instance.tollCells);
  const seenStates = new Map<string, number>();

  for (let step = 0; step < maxSteps; step++) {
    instance.stops.forEach((s, i) => {
      if (s.r === cur.r && s.c === cur.c) visitedStops.add(i);
    });
    if (fuelActive && chargerSet.has(cellIdx(cur.r, cur.c, instance.cols))) {
      fuel = config.maxFuel;
    }

    const allDone = visitedStops.size === instance.stops.length;
    if (
      allDone &&
      (!config.returnToDepot || (cur.r === instance.depot.r && cur.c === instance.depot.c))
    ) {
      return {
        failed: false,
        reason: 'succeeded',
        stepsTaken: step,
        path,
        loopCell: null,
        stopsVisited: visitedStops.size,
        totalStops: instance.stops.length,
        explanation:
          'On this layout the greedy reflex rule reached all stops; enabling walls, fuel, or toll twists exposes stateless reflex failure.',
        stamp: stamp(config, 'REFLEX-SIM'),
      };
    }

    if (fuelActive && fuel <= 0) {
      return {
        failed: true,
        reason: 'fuel_depleted',
        stepsTaken: step,
        path,
        loopCell: { ...cur },
        stopsVisited: visitedStops.size,
        totalStops: instance.stops.length,
        explanation: `Simple reflex agent ran out of fuel at (${cur.r}, ${cur.c}) after ${step} steps (${visitedStops.size}/${instance.stops.length} stops delivered) because a stateless percept-action rule cannot plan detours to a charging station.`,
        stamp: stamp(config, 'REFLEX-SIM'),
      };
    }

    const target: Coord = allDone
      ? instance.depot
      : instance.stops
          .filter((_, idx) => !visitedStops.has(idx))
          .sort((a, b) => manhattanDist(cur, a) - manhattanDist(cur, b))[0];

    const sig = `${cur.r},${cur.c}|${Array.from(visitedStops).sort().join(',')}|${target.r},${target.c}`;
    if (seenStates.has(sig)) {
      return {
        failed: true,
        reason: 'cycle',
        stepsTaken: step,
        path,
        loopCell: { ...cur },
        stopsVisited: visitedStops.size,
        totalStops: instance.stops.length,
        explanation: `Simple reflex agent entered an infinite oscillation loop at (${cur.r}, ${cur.c}) after ${step} steps (${visitedStops.size}/${instance.stops.length} stops). Without internal state or search lookahead, U-shaped walls and high-cost terrain traps lock its greedy one-step rule.`,
        stamp: stamp(config, 'REFLEX-SIM'),
      };
    }
    seenStates.set(sig, step);

    const moves = getGridMoves(instance, config, cur.r, cur.c).filter((mv) => {
      if (!tollActive) return true;
      const nIdx = cellIdx(mv.to.r, mv.to.c, instance.cols);
      return !tollSet.has(nIdx) || budget >= config.tollFee;
    });

    if (moves.length === 0) {
      return {
        failed: true,
        reason: tollActive ? 'budget_depleted' : 'cycle',
        stepsTaken: step,
        path,
        loopCell: { ...cur },
        stopsVisited: visitedStops.size,
        totalStops: instance.stops.length,
        explanation: `Simple reflex agent became stranded at (${cur.r}, ${cur.c}) with no legal outgoing moves.`,
        stamp: stamp(config, 'REFLEX-SIM'),
      };
    }

    moves.sort(
      (a, b) =>
        manhattanDist(a.to, target) +
        0.55 * a.baseCost -
        (manhattanDist(b.to, target) + 0.55 * b.baseCost)
    );

    const chosen = moves[0];
    cur = chosen.to;
    if (fuelActive) fuel -= 1;
    if (tollActive && tollSet.has(cellIdx(cur.r, cur.c, instance.cols))) {
      budget -= config.tollFee;
    }
    path.push({ ...cur });
  }

  return {
    failed: true,
    reason: 'step_cap',
    stepsTaken: maxSteps,
    path,
    loopCell: { ...cur },
    stopsVisited: visitedStops.size,
    totalStops: instance.stops.length,
    explanation: `Simple reflex agent exceeded ${maxSteps} steps without completing all deliveries (${visitedStops.size}/${instance.stops.length} delivered).`,
    stamp: stamp(config, 'REFLEX-SIM'),
  };
}

/**
 * Parses an imported JSON or Python oel_instance.py parameter block into LabConfig overrides.
 */
export function parseInstanceSnippet(raw: string): {
  configPatch: Partial<LabConfig>;
  summary: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Paste JSON or oel_instance.py parameters before importing.');
  }

  if (trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    const patch: Partial<LabConfig> = {};
    if (typeof parsed.rows === 'number') patch.rows = Math.max(5, Math.min(40, parsed.rows));
    if (typeof parsed.cols === 'number') patch.cols = Math.max(5, Math.min(40, parsed.cols));
    if (typeof parsed.numStops === 'number') patch.numStops = Math.max(1, Math.min(6, parsed.numStops));
    if (typeof parsed.maxFuel === 'number') patch.maxFuel = Math.max(8, Math.min(80, parsed.maxFuel));
    if (typeof parsed.returnToDepot === 'boolean') patch.returnToDepot = parsed.returnToDepot;
    if (Array.isArray(parsed.members)) {
      patch.members = parsed.members
        .filter((m): m is { name: string; cmsId: string } => typeof m === 'object' && m !== null)
        .map((m) => ({ name: String(m.name ?? ''), cmsId: String(m.cmsId ?? '') }));
    }
    return {
      configPatch: patch,
      summary: `Imported JSON configuration (${Object.keys(patch).length} fields updated).`,
    };
  }

  const patch: Partial<LabConfig> = {};
  const numMatch = (pattern: RegExp) => {
    const m = trimmed.match(pattern);
    return m ? Number(m[1]) : undefined;
  };

  const rows = numMatch(/(?:GRID_ROWS|ROWS|rows)\s*=\s*(\d+)/);
  const cols = numMatch(/(?:GRID_COLS|COLS|cols)\s*=\s*(\d+)/);
  const gridSquare = numMatch(/(?:GRID_SIZE|grid_size|N)\s*=\s*(\d+)/);
  const stops = numMatch(/(?:NUM_STOPS|STOPS|num_stops)\s*=\s*(\d+)/);
  const fuel = numMatch(/(?:MAX_FUEL|FUEL_LIMIT|MAX_BATTERY|max_fuel)\s*=\s*(\d+)/);
  const retMatch = trimmed.match(/(?:RETURN_TO_DEPOT|return_to_depot)\s*=\s*(True|False|true|false)/);

  // Extract list of IDs e.g. CMS_IDS = ["000001", "000002"]
  const cmsListMatch = trimmed.match(/(?:CMS_IDS|cms_ids)\s*=\s*\[([^\]]+)\]/);
  if (cmsListMatch) {
    const ids = cmsListMatch[1]
      .split(',')
      .map((s) => s.replace(/["'\s]/g, ''))
      .filter(Boolean);
    if (ids.length > 0) {
      patch.members = ids.map((id, idx) => ({
        name: `Member ${idx + 1}`,
        cmsId: id,
      }));
    }
  }

  if (rows) patch.rows = Math.max(5, Math.min(40, rows));
  if (cols) patch.cols = Math.max(5, Math.min(40, cols));
  if (gridSquare && !rows && !cols) {
    patch.rows = Math.max(5, Math.min(40, gridSquare));
    patch.cols = Math.max(5, Math.min(40, gridSquare));
  }
  if (stops) patch.numStops = Math.max(1, Math.min(6, stops));
  if (fuel) patch.maxFuel = Math.max(8, Math.min(80, fuel));
  if (retMatch) patch.returnToDepot = retMatch[1].toLowerCase() === 'true';

  if (Object.keys(patch).length === 0) {
    throw new Error(
      'No recognizable parameters found. Include keys such as GRID_SIZE = 24, NUM_STOPS = 4, MAX_FUEL = 30, or CMS_IDS = ["000001", "000002"].'
    );
  }

  return {
    configPatch: patch,
    summary: `Parsed Python config (${Object.keys(patch).length} fields applied).`,
  };
}

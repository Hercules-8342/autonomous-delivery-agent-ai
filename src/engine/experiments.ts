import {
  AblationRow,
  AlgorithmBenchmarkSummary,
  AlgorithmId,
  BaselineComparisonRow,
  CityInstance,
  FullExperimentSuite,
  InadmissibleFailureCase,
  LabConfig,
  MemoryComparisonPoint,
  MetricCI,
} from './types';
import { generateCityInstance } from './instance';
import { runSearch } from './search';
import { groupSeed, stamp } from './prng';

function tCritical95(df: number): number {
  const table: Record<number, number> = {
    1: 12.706,
    2: 4.303,
    3: 3.182,
    4: 2.776,
    5: 2.571,
    6: 2.447,
    7: 2.365,
    8: 2.306,
    9: 2.262,
    10: 2.228,
    11: 2.201,
    12: 2.179,
    13: 2.16,
    14: 2.145,
    15: 2.131,
    16: 2.12,
    17: 2.11,
    18: 2.101,
    19: 2.093,
    20: 2.086,
  };
  if (df <= 0) return 0;
  if (table[df]) return table[df];
  if (df < 30) return 2.06;
  return 1.96;
}

export function computeMetricCI(values: number[]): MetricCI {
  const valid = values.filter((v) => Number.isFinite(v));
  const n = valid.length;
  if (n === 0) return { mean: 0, std: 0, ci95: 0, min: 0, max: 0, n: 0 };
  const mean = valid.reduce((a, b) => a + b, 0) / n;
  const variance =
    n > 1 ? valid.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (n - 1) : 0;
  const std = Math.sqrt(variance);
  const ci95 = n > 1 ? tCritical95(n - 1) * (std / Math.sqrt(n)) : 0;
  return {
    mean: Number(mean.toFixed(2)),
    std: Number(std.toFixed(2)),
    ci95: Number(ci95.toFixed(2)),
    min: Number(Math.min(...valid).toFixed(2)),
    max: Number(Math.max(...valid).toFixed(2)),
    n,
  };
}

/**
 * Part B.3: Compares our custom HK-TC heuristic against the two explicit PDF baselines
 * (Manhattan scaled by cheapest terrain, and distance to farthest undelivered stop) + UCS.
 */
export function runHeuristicBaselineComparison(
  instance: CityInstance,
  config: LabConfig
): BaselineComparisonRow[] {
  const opts = { nodeLimit: 25000, timeLimitMs: 350 };
  const specs: Array<{ heuristic: BaselineComparisonRow['heuristic']; label: string }> = [
    { heuristic: 'custom', label: 'Custom Heuristic (HK-TC)' },
    { heuristic: 'farthest_stop', label: 'Baseline 2: Farthest Undelivered Stop' },
    { heuristic: 'manhattan_scaled', label: 'Baseline 1: Cheapest-Scaled Manhattan' },
    { heuristic: 'zero', label: 'Uninformed Baseline: UCS (h = 0)' },
  ];

  return specs.map(({ heuristic, label }) => {
    const res = runSearch(heuristic === 'zero' ? 'ucs' : 'astar', heuristic, instance, config, opts);
    return {
      heuristic,
      label,
      solved: res.found,
      cost: res.found ? res.totalCost : Infinity,
      nodesExpanded: res.nodesExpanded,
      runtimeMs: res.runtimeMs,
      peakMemory: res.peakMemoryNodes,
    };
  });
}

/**
 * Part B.4: Concrete case where a faster inadmissible heuristic (2.5x) returns a worse plan,
 * reporting exact optimality gap.
 */
export function runInadmissibleFailureExperiment(
  config: LabConfig,
  primaryInstance: CityInstance
): InadmissibleFailureCase {
  const baseSeed = groupSeed(config.members);
  const candidates: Array<{ inst: CityInstance; cfg: LabConfig; seed: number }> = [
    { inst: primaryInstance, cfg: config, seed: primaryInstance.seed },
  ];
  for (let i = 1; i <= 10; i++) {
    const seed = baseSeed + i * 1013;
    const cfg: LabConfig = {
      ...config,
      rows: Math.min(20, Math.max(12, config.rows)),
      cols: Math.min(20, Math.max(12, config.cols)),
      numStops: Math.min(4, config.numStops),
    };
    candidates.push({ inst: generateCityInstance(cfg, seed), cfg, seed });
  }

  let bestCase: InadmissibleFailureCase | null = null;
  for (const { inst, cfg, seed } of candidates) {
    const opt = runSearch('astar', 'custom', inst, cfg, { nodeLimit: 40000, timeLimitMs: 800 });
    const inad = runSearch('astar', 'inadmissible', inst, cfg, { nodeLimit: 40000, timeLimitMs: 800 });
    if (opt.found && inad.found) {
      const delta = Number((inad.totalCost - opt.totalCost).toFixed(3));
      const gapPct = opt.totalCost > 0 ? Number(((delta / opt.totalCost) * 100).toFixed(2)) : 0;
      const cand: InadmissibleFailureCase = {
        optimalCost: opt.totalCost,
        inadmissibleCost: inad.totalCost,
        costDelta: delta,
        gapPct,
        optimalNodes: opt.nodesExpanded,
        inadmissibleNodes: inad.nodesExpanded,
        optimalPath: opt.path,
        inadmissiblePath: inad.path,
        suboptimalFound: delta > 0.001,
        scenarioSeed: seed,
        stamp: stamp(config, 'EXP-INADMISSIBLE', seed),
      };
      if (!bestCase || delta > bestCase.costDelta) bestCase = cand;
      if (delta >= 2.0) break;
    }
  }

  return (
    bestCase ?? {
      optimalCost: 0,
      inadmissibleCost: 0,
      costDelta: 0,
      gapPct: 0,
      optimalNodes: 0,
      inadmissibleNodes: 0,
      optimalPath: [],
      inadmissiblePath: [],
      suboptimalFound: false,
      scenarioSeed: primaryInstance.seed,
      stamp: stamp(config, 'EXP-INADMISSIBLE'),
    }
  );
}

/**
 * Part B.5: IDS vs A* under tight stored-node memory limits.
 */
export function runIdsVsAstarMemoryExperiment(config: LabConfig): MemoryComparisonPoint[] {
  const memCfg: LabConfig = {
    ...config,
    rows: 8,
    cols: 8,
    numStops: 2,
    numChargers: 1,
    returnToDepot: false,
    assignedTwists: ['wind_drift', 'fog'],
    obstacleRatio: 0.14,
    idsMaxDepth: 22,
    nodeLimit: 60000,
    timeLimitMs: 450,
  };
  const seed = groupSeed(config.members) ^ 0x4d454d;
  const inst = generateCityInstance(memCfg, seed);

  // Measure unconstrained A* peak memory using Manhattan baseline so A* needs substantial open+closed storage
  const baseAstar = runSearch('astar', 'manhattan_scaled', inst, memCfg, { memoryLimitNodes: null });
  const aPeak = Math.max(90, baseAstar.peakMemoryNodes);
  const budgets = [
    Math.max(40, Math.floor(aPeak * 0.32)),
    Math.max(65, Math.floor(aPeak * 0.65)),
    Math.max(100, Math.floor(aPeak * 1.15)),
  ];

  return budgets.map((limit) => {
    const ids = runSearch('ids', 'zero', inst, memCfg, {
      memoryLimitNodes: limit,
      nodeLimit: 60000,
      timeLimitMs: 450,
    });
    const astar = runSearch('astar', 'manhattan_scaled', inst, memCfg, {
      memoryLimitNodes: limit,
      nodeLimit: 60000,
      timeLimitMs: 450,
    });
    return {
      memoryLimit: limit,
      idsFound: ids.found,
      idsCost: ids.found ? ids.totalCost : Infinity,
      idsPeakMemory: ids.peakMemoryNodes,
      idsNodesExpanded: ids.nodesExpanded,
      idsReason: ids.terminationReason,
      astarFound: astar.found,
      astarCost: astar.found ? astar.totalCost : Infinity,
      astarPeakMemory: astar.peakMemoryNodes,
      astarNodesExpanded: astar.nodesExpanded,
      astarReason: astar.terminationReason,
    };
  });
}

/**
 * Part C.4: Component Ablation Study — Custom HK-TC with and without individual components.
 */
export function runAblationStudy(instance: CityInstance, config: LabConfig): AblationRow[] {
  const opts = { nodeLimit: 25000, timeLimitMs: 350 };
  const base = runSearch('astar', 'manhattan_scaled', instance, config, opts);
  const refNodes = Math.max(1, base.nodesExpanded);

  const runs: Array<{ variant: string; description: string; res: ReturnType<typeof runSearch> }> = [
    {
      variant: 'Custom Full (HK-TC)',
      description: 'Held-Karp multi-stop DP + fuel detour + cold-chain decay lower bounds',
      res: runSearch('astar', 'custom', instance, config, opts),
    },
    {
      variant: 'Ablation A: Without Twist Terms',
      description: 'Held-Karp directed terrain DP only (fuel/decay bounds removed)',
      res: runSearch('astar', 'custom_no_twist', instance, config, opts),
    },
    {
      variant: 'Ablation B: Without Held-Karp',
      description: 'Max-single-stop directed bound + twist bounds (multi-stop DP removed)',
      res: runSearch('astar', 'custom_no_hk', instance, config, opts),
    },
    {
      variant: 'Baseline: Farthest Stop',
      description: 'Cheapest-terrain scaled L1 to farthest undelivered stop',
      res: runSearch('astar', 'farthest_stop', instance, config, opts),
    },
    {
      variant: 'Baseline: Scaled Manhattan',
      description: 'Cheapest-terrain scaled L1 to nearest undelivered stop (reference)',
      res: base,
    },
  ];

  return runs.map(({ variant, description, res }) => ({
    variant,
    description,
    solved: res.found,
    cost: res.found ? res.totalCost : Infinity,
    nodesExpanded: res.nodesExpanded,
    runtimeMs: res.runtimeMs,
    peakMemory: res.peakMemoryNodes,
    nodeReductionPct: Number((((refNodes - res.nodesExpanded) / refNodes) * 100).toFixed(1)),
  }));
}

/**
 * Part C.2: Primary instance + 20 additional random scenarios seeded from group CMS IDs,
 * reporting Path Cost, Nodes Expanded, Runtime (ms), and Peak Memory as Mean ± 95% CI.
 */
export function runFullExperimentSuite(
  config: LabConfig,
  primaryInstance: CityInstance,
  extraScenarios = 20
): FullExperimentSuite {
  const baseSeed = groupSeed(config.members);

  // Use representative 12x12 3-stop scenarios for the 21-run 6-algorithm suite so uninformed BFS/UCS
  // also complete cleanly within interactive browser time while primary baselines run on full instance.
  const benchConfig: LabConfig = {
    ...config,
    rows: Math.min(config.rows, 11),
    cols: Math.min(config.cols, 11),
    numStops: Math.min(config.numStops, 3),
    maxFuel: Math.min(config.maxFuel, 20),
    nodeLimit: 12000,
    timeLimitMs: 120,
    dlsLimit: 24,
    idsMaxDepth: 24,
    memoryLimitNodes: null,
  };

  const seeds: number[] = [primaryInstance.seed];
  const instances: CityInstance[] = [
    config.rows <= 11 && config.cols <= 11 && config.numStops <= 3
      ? primaryInstance
      : generateCityInstance(benchConfig, primaryInstance.seed),
  ];

  for (let i = 1; i <= extraScenarios; i++) {
    const s = baseSeed + i * 997;
    seeds.push(s);
    instances.push(generateCityInstance(benchConfig, s));
  }

  const algos: Array<{ id: AlgorithmId; label: string; heuristic: 'zero' | 'custom' }> = [
    { id: 'bfs', label: 'BFS', heuristic: 'zero' },
    { id: 'ucs', label: 'UCS', heuristic: 'zero' },
    { id: 'dls', label: 'DLS', heuristic: 'zero' },
    { id: 'ids', label: 'IDS', heuristic: 'zero' },
    { id: 'greedy', label: 'Greedy', heuristic: 'custom' },
    { id: 'astar', label: 'A* (HK-TC)', heuristic: 'custom' },
  ];

  const summaries: AlgorithmBenchmarkSummary[] = algos.map(({ id, label, heuristic }) => {
    const costs: number[] = [];
    const nodes: number[] = [];
    const runtimes: number[] = [];
    const mems: number[] = [];
    let solvedCount = 0;

    for (const inst of instances) {
      const res = runSearch(id, heuristic, inst, benchConfig, {
        nodeLimit: id === 'dls' || id === 'ids' ? 4000 : 12000,
        timeLimitMs: id === 'dls' || id === 'ids' ? 35 : 120,
      });
      if (res.found) {
        solvedCount++;
        costs.push(res.totalCost);
      }
      nodes.push(res.nodesExpanded);
      runtimes.push(res.runtimeMs);
      mems.push(res.peakMemoryNodes);
    }

    return {
      algorithm: id,
      label,
      solvedCount,
      totalScenarios: instances.length,
      cost: computeMetricCI(costs),
      nodesExpanded: computeMetricCI(nodes),
      runtimeMs: computeMetricCI(runtimes),
      peakMemory: computeMetricCI(mems),
    };
  });

  const baselineComparison = runHeuristicBaselineComparison(primaryInstance, config);
  const inadmissibleCase = runInadmissibleFailureExperiment(config, primaryInstance);
  const memoryComparison = runIdsVsAstarMemoryExperiment(config);
  const ablation = runAblationStudy(primaryInstance, config);

  return {
    scenarioCount: instances.length,
    seeds,
    summaries,
    baselineComparison,
    inadmissibleCase,
    memoryComparison,
    ablation,
    stamp: stamp(config, `BENCHMARK-${instances.length}-SCENARIOS`),
  };
}

export type AlgorithmId = 'bfs' | 'ucs' | 'dls' | 'ids' | 'greedy' | 'astar';

export type HeuristicId =
  | 'custom'
  | 'custom_no_hk'
  | 'custom_no_twist'
  | 'manhattan_scaled'
  | 'farthest_stop'
  | 'zero'
  | 'inadmissible';

/** The 8 official twists from Section 3.2 of the CS-370 OEL specification. */
export type OfficialTwistId =
  | 'fuel_charging'
  | 'one_way'
  | 'rush_hour'
  | 'fog'
  | 'toll_budget'
  | 'teleport_tunnels'
  | 'wind_drift'
  | 'rival_steals';

/** Three original group-proposed third twist options (Section 3.3). */
export type ThirdTwistId = 'cold_chain' | 'fragile_turn' | 'elevation_tax';

export type Direction = 'U' | 'D' | 'L' | 'R';

export interface GroupMember {
  name: string;
  cmsId: string;
}

export interface Coord {
  r: number;
  c: number;
}

export interface TeleportPair {
  a: Coord;
  b: Coord;
  cost: number;
}

export interface LabConfig {
  members: GroupMember[];
  rows: number; // Official PDF range: 20–40
  cols: number; // Official PDF range: 20–40
  numStops: number; // Official PDF range: 4–6
  numChargers: number;
  obstacleRatio: number;
  returnToDepot: boolean;

  // Two assigned twists selected from the 8 official twists (Section 3.2)
  assignedTwists: [OfficialTwistId, OfficialTwistId];
  maxFuel: number;
  rushPeriod: number;
  rushWindow: number;
  rushMultiplier: number;
  fogRadius: number;
  tollBudget: number;
  tollFee: number;
  windDir: Direction;
  windPenalty: number;

  // Third twist proposed by the group (Section 3.3)
  enableThirdTwist: boolean;
  thirdTwist: ThirdTwistId;
  coldChainAlpha: number;
  fragileTurnPenalty: number;
  elevationSlopePenalty: number;

  // Resource limits for DLS / IDS / Memory experiments
  dlsLimit: number;
  idsMaxDepth: number;
  nodeLimit: number;
  timeLimitMs: number;
  memoryLimitNodes: number | null;
}

export interface CityInstance {
  seed: number;
  rows: number;
  cols: number;
  /** Flattened Float64Array of length rows * cols; 0 = wall, >= 1 = base terrain cost */
  costMap: Float64Array;
  /** Rush-hour zone mask (1 = rush-hour arterial cell) */
  rushZone: Uint8Array;
  /** Elevation height (0..3) for elevation_tax third twist */
  elevation: Uint8Array;
  depot: Coord;
  stops: Coord[];
  chargers: Coord[];
  /** Cell index -> forced outgoing direction for one_way twist */
  oneWayMap: Record<number, Direction>;
  /** Cell indices of toll gates for toll_budget twist */
  tollCells: number[];
  /** Paired teleport tunnels for teleport_tunnels twist */
  teleports: TeleportPair[];
  /** Per-stop rival arrival step deadline for rival_steals twist */
  rivalDeadlines: number[];
  /** Semester project settings produced by oel_instance.py (Section 3.1) */
  semesterProject: {
    rivalStart: Coord;
    rivalSpeed: number;
    slipProbability: number;
  };
  minStepCost: number;
}

export interface SearchState {
  r: number;
  c: number;
  visitedMask: number;
  fuel: number;
  budget: number;
  timeMod: number;
  lastDir: number; // 0..3 or 4 = none (for fragile_turn twist)
  stepCount: number; // tracked for rival_steals deadline check
}

export interface TraceStep {
  step: number;
  expandedCell: number;
  frontierSize: number;
  g: number;
  h: number;
  f: number;
  visitedMask: number;
  fuel: number;
}

export interface SearchResult {
  algorithm: AlgorithmId;
  heuristic: HeuristicId;
  found: boolean;
  terminationReason:
    | 'goal'
    | 'exhausted'
    | 'depth_limit'
    | 'node_limit'
    | 'time_limit'
    | 'memory_limit';
  path: Coord[];
  statePath: SearchState[];
  totalCost: number;
  steps: number;
  nodesExpanded: number;
  nodesGenerated: number;
  peakFrontier: number;
  peakMemoryNodes: number;
  runtimeMs: number;
  exploredOrder: number[];
  trace: TraceStep[];
  stamp: string;
}

export interface ConsistencyReport {
  heuristic: HeuristicId;
  statesVisited: number;
  edgesChecked: number;
  violations: number;
  isConsistent: boolean;
  maxViolationDelta: number;
  sampleViolation: {
    from: Coord;
    to: Coord;
    hFrom: number;
    stepCost: number;
    hTo: number;
    delta: number;
  } | null;
  stamp: string;
}

export interface BaselineComparisonRow {
  heuristic: HeuristicId;
  label: string;
  solved: boolean;
  cost: number;
  nodesExpanded: number;
  runtimeMs: number;
  peakMemory: number;
}

export interface VectorBenchmarkResult {
  gridSize: number;
  iterations: number;
  typedArrayMs: number;
  nestedLoopMs: number;
  speedup: number;
  checksumMatch: boolean;
  stamp: string;
}

export interface ReflexFailureReport {
  failed: boolean;
  reason: 'cycle' | 'fuel_depleted' | 'budget_depleted' | 'step_cap' | 'succeeded';
  stepsTaken: number;
  path: Coord[];
  loopCell: Coord | null;
  stopsVisited: number;
  totalStops: number;
  explanation: string;
  stamp: string;
}

export interface MetricCI {
  mean: number;
  std: number;
  ci95: number;
  min: number;
  max: number;
  n: number;
}

export interface AlgorithmBenchmarkSummary {
  algorithm: AlgorithmId;
  label: string;
  solvedCount: number;
  totalScenarios: number;
  cost: MetricCI;
  nodesExpanded: MetricCI;
  runtimeMs: MetricCI;
  peakMemory: MetricCI;
}

export interface InadmissibleFailureCase {
  optimalCost: number;
  inadmissibleCost: number;
  costDelta: number;
  gapPct: number;
  optimalNodes: number;
  inadmissibleNodes: number;
  optimalPath: Coord[];
  inadmissiblePath: Coord[];
  suboptimalFound: boolean;
  scenarioSeed: number;
  stamp: string;
}

export interface MemoryComparisonPoint {
  memoryLimit: number;
  idsFound: boolean;
  idsCost: number;
  idsPeakMemory: number;
  idsNodesExpanded: number;
  idsReason: string;
  astarFound: boolean;
  astarCost: number;
  astarPeakMemory: number;
  astarNodesExpanded: number;
  astarReason: string;
}

export interface AblationRow {
  variant: string;
  description: string;
  solved: boolean;
  cost: number;
  nodesExpanded: number;
  runtimeMs: number;
  peakMemory: number;
  nodeReductionPct: number;
}

export interface FullExperimentSuite {
  scenarioCount: number;
  seeds: number[];
  summaries: AlgorithmBenchmarkSummary[];
  baselineComparison: BaselineComparisonRow[];
  inadmissibleCase: InadmissibleFailureCase;
  memoryComparison: MemoryComparisonPoint[];
  ablation: AblationRow[];
  stamp: string;
}

export const OFFICIAL_TWIST_META: Record<
  OfficialTwistId,
  {
    name: string;
    shortName: string;
    alters: string;
    summary: string;
    formula: string;
  }
> = {
  fuel_charging: {
    name: 'Fuel Limit with Charging Stations',
    shortName: 'Fuel & Chargers',
    alters: 'State (fuel f)',
    summary:
      'Agent begins with finite fuel F_max, consumes 1 unit per step, and must detour to charging stations C to refill before f reaches 0.',
    formula: "f' = F_max if p' ∈ C else f − 1 (requires f > 0)",
  },
  one_way: {
    name: 'One-Way Streets',
    shortName: 'One-Way Streets',
    alters: 'Actions A(s)',
    summary:
      'Designated arterial cells enforce a single permitted outgoing cardinal direction, creating asymmetric transition graphs.',
    formula: 'A(s) = { d : d = dir(p) } when p ∈ OneWay',
  },
  rush_hour: {
    name: 'Rush-Hour Time-Varying Costs',
    shortName: 'Rush-Hour Costs',
    alters: 'State (t mod P) & Cost',
    summary:
      'Central arterial cells multiply terrain traversal cost during cyclic peak windows (t mod P < W).',
    formula: "c = c_base(p') · (M_rush if p' ∈ Rush ∧ t mod P < W else 1)",
  },
  fog: {
    name: 'Fog (Limited View)',
    shortName: 'Fog (Limited View)',
    alters: 'Observability & Cost',
    summary:
      'Visibility is limited to radius R around the agent; entering unmapped outer fog sectors adds a cautious sensor-sweep step surcharge.',
    formula: "Obs(s) = { q : L1(p, q) ≤ R }, c_fog = +0.5 outside depot radar",
  },
  toll_budget: {
    name: 'Toll Gates with a Budget',
    shortName: 'Toll Gates & Budget',
    alters: 'State (budget B) & Cost',
    summary:
      'Toll gate cells deduct a fixed fee from remaining monetary budget B and become impassable once B < fee.',
    formula: "B' = B − fee(p') (valid iff B ≥ fee(p'))",
  },
  teleport_tunnels: {
    name: 'Teleport Tunnels',
    shortName: 'Teleport Tunnels',
    alters: 'Actions A(s) & Transitions',
    summary:
      'Paired underground tunnel portals add instant non-adjacent jump actions connecting distant districts at fixed traversal cost.',
    formula: "A(s) ∪ { Teleport(a → b) } with c = c_tunnel",
  },
  wind_drift: {
    name: 'Wind Drift',
    shortName: 'Wind Drift',
    alters: 'Directional Cost',
    summary:
      'A prevailing city wind adds upwind resistance when moving against the wind vector and reduces drag downwind.',
    formula: "c = c_base(p') + w_up · 𝟙[dir = opposite(wind)]",
  },
  rival_steals: {
    name: 'Rival That Steals Parcels',
    shortName: 'Rival Agent',
    alters: 'State (step t) & Cost',
    summary:
      'A competing courier intercepts parcels at stop u after deadline T_rival(u), adding a steep recovery penalty if delivered late.',
    formula: "c_rival = +6.0 · 𝟙[p' = u ∈ U ∧ t > T_rival(u)]",
  },
};

export const THIRD_TWIST_META: Record<
  ThirdTwistId,
  {
    name: string;
    shortName: string;
    modifies: string;
    summary: string;
    proposalParagraph: string;
    formula: string;
  }
> = {
  cold_chain: {
    name: 'Perishable Cold-Chain Decay',
    shortName: 'Cold-Chain Decay',
    modifies: 'State-dependent Cost',
    summary:
      'Each move adds a cooling-energy decay surcharge proportional to the number of undelivered parcels still carried.',
    proposalParagraph:
      'Our group proposes Perishable Cold-Chain Decay: the delivery drone carries temperature-sensitive medical parcels, so every step taken while k stops remain undelivered incurs an additional refrigeration decay cost of α·k. Because delivering parcels early permanently lowers future step costs, the optimal tour balances route geometry against early cargo shedding, changing the cost function based on the delivered-parcel bitmask.',
    formula: "c(s, a, s') = c_base(p') + α · |U(s)|",
  },
  fragile_turn: {
    name: 'Fragile Cargo Turning Penalty',
    shortName: 'Fragile Turns',
    modifies: 'State (heading) & Cost',
    summary:
      'Changing cardinal heading while carrying undelivered parcels incurs a deceleration/stabilization penalty, adding heading to the state.',
    proposalParagraph:
      'Our group proposes a Fragile Cargo Turning Penalty: whenever the autonomous courier changes its cardinal heading (90° or 180° turn) while still carrying undelivered parcels, it must decelerate and stabilize the payload, adding a fixed turn surcharge β. This extends the state space with the agent’s last heading direction and favors straighter corridors over zig-zag shortcuts.',
    formula: "c_turn = β · 𝟙[dir ≠ lastDir ∧ |U(s)| > 0]",
  },
  elevation_tax: {
    name: 'Payload-Weighted Elevation Tax',
    shortName: 'Elevation Tax',
    modifies: 'State-dependent Cost',
    summary:
      'Climbing upward between cells of higher terrain elevation incurs extra energy cost scaled by remaining carried parcels.',
    proposalParagraph:
      'Our group proposes a Payload-Weighted Elevation Tax: every cell has a discrete altitude tier e(r, c) ∈ {0, 1, 2, 3}, and climbing uphill (Δe > 0) adds an energy surcharge of γ·Δe·|U(s)| proportional to remaining undelivered parcels. This couples physical topography with delivery ordering, incentivizing downhill sweeps and delivering heavy stops before ascending steep ridges.',
    formula: "c_climb = γ · max(0, e(p') − e(p)) · |U(s)|",
  },
};

export const DEFAULT_CONFIG: LabConfig = {
  members: [
    { name: 'Author 1', cmsId: '000001' },
    { name: 'Author 2', cmsId: '000002' },
  ],
  rows: 20,
  cols: 20,
  numStops: 4,
  numChargers: 3,
  obstacleRatio: 0.16,
  returnToDepot: true,
  assignedTwists: ['fuel_charging', 'rush_hour'],
  maxFuel: 28,
  rushPeriod: 6,
  rushWindow: 2,
  rushMultiplier: 1.5,
  fogRadius: 4,
  tollBudget: 12,
  tollFee: 3,
  windDir: 'R',
  windPenalty: 1.5,
  enableThirdTwist: true,
  thirdTwist: 'cold_chain',
  coldChainAlpha: 0.25,
  fragileTurnPenalty: 0.5,
  elevationSlopePenalty: 0.5,
  dlsLimit: 45,
  idsMaxDepth: 55,
  nodeLimit: 50000,
  timeLimitMs: 1200,
  memoryLimitNodes: null,
};

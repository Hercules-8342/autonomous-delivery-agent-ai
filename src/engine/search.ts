import {
  AlgorithmId,
  CityInstance,
  Coord,
  HeuristicId,
  LabConfig,
  SearchResult,
  SearchState,
  TraceStep,
} from './types';
import { cellIdx } from './instance';
import {
  buildPrecomputedTables,
  encodeState,
  evaluateHeuristic,
  getSuccessors,
  initialSearchState,
  isGoalState,
  PrecomputedTables,
} from './heuristics';
import { stamp } from './prng';

interface SearchNode {
  state: SearchState;
  parent: SearchNode | null;
  g: number;
  h: number;
  f: number;
  depth: number;
}

/**
 * From-scratch binary min-heap priority queue (no external search library).
 */
class MinHeap<T> {
  private data: Array<{ priority: number; tie: number; value: T }> = [];

  get size(): number {
    return this.data.length;
  }

  push(value: T, priority: number, tie: number): void {
    this.data.push({ priority, tie, value });
    this.bubbleUp(this.data.length - 1);
  }

  pop(): T | undefined {
    if (this.data.length === 0) return undefined;
    const top = this.data[0].value;
    const last = this.data.pop()!;
    if (this.data.length > 0) {
      this.data[0] = last;
      this.sinkDown(0);
    }
    return top;
  }

  private isLess(a: number, b: number): boolean {
    const da = this.data[a];
    const db = this.data[b];
    if (Math.abs(da.priority - db.priority) > 1e-9) return da.priority < db.priority;
    return da.tie < db.tie;
  }

  private bubbleUp(i: number): void {
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.isLess(i, p)) break;
      [this.data[i], this.data[p]] = [this.data[p], this.data[i]];
      i = p;
    }
  }

  private sinkDown(i: number): void {
    const n = this.data.length;
    while (true) {
      const l = 2 * i + 1;
      const r = 2 * i + 2;
      let smallest = i;
      if (l < n && this.isLess(l, smallest)) smallest = l;
      if (r < n && this.isLess(r, smallest)) smallest = r;
      if (smallest === i) break;
      [this.data[i], this.data[smallest]] = [this.data[smallest], this.data[i]];
      i = smallest;
    }
  }
}

function reconstructPath(node: SearchNode): { path: Coord[]; statePath: SearchState[] } {
  const path: Coord[] = [];
  const statePath: SearchState[] = [];
  let cur: SearchNode | null = node;
  while (cur) {
    path.push({ r: cur.state.r, c: cur.state.c });
    statePath.push(cur.state);
    cur = cur.parent;
  }
  path.reverse();
  statePath.reverse();
  return { path, statePath };
}

export interface RunSearchOptions {
  captureTrace?: boolean;
  maxTraceSteps?: number;
  memoryLimitNodes?: number | null;
  nodeLimit?: number;
  timeLimitMs?: number;
  dlsLimit?: number;
  idsMaxDepth?: number;
}

/**
 * Executes one of the 6 from-scratch CS-370 search algorithms:
 * BFS, UCS, DLS, IDS, Greedy Best-First, or A*.
 */
export function runSearch(
  algorithm: AlgorithmId,
  heuristic: HeuristicId,
  instance: CityInstance,
  config: LabConfig,
  options: RunSearchOptions = {}
): SearchResult {
  const tables = buildPrecomputedTables(instance, config);
  const startState = initialSearchState(instance, config, tables);
  const captureTrace = options.captureTrace ?? false;
  const maxTraceSteps = options.maxTraceSteps ?? 500;
  const nodeLimit = options.nodeLimit ?? config.nodeLimit;
  const timeLimitMs = options.timeLimitMs ?? config.timeLimitMs;
  const memoryLimit =
    options.memoryLimitNodes !== undefined ? options.memoryLimitNodes : config.memoryLimitNodes;
  const dlsLimit = options.dlsLimit ?? config.dlsLimit;
  const idsMaxDepth = options.idsMaxDepth ?? config.idsMaxDepth;

  const t0 = performance.now();

  if (algorithm === 'bfs') {
    return runBfs(instance, config, tables, startState, {
      captureTrace,
      maxTraceSteps,
      nodeLimit,
      timeLimitMs,
      memoryLimit,
      t0,
    });
  }

  if (algorithm === 'dls') {
    return runDls(instance, config, tables, startState, dlsLimit, {
      captureTrace,
      maxTraceSteps,
      nodeLimit,
      timeLimitMs,
      memoryLimit,
      t0,
      algorithmTag: 'dls',
    });
  }

  if (algorithm === 'ids') {
    return runIds(instance, config, tables, startState, idsMaxDepth, {
      captureTrace,
      maxTraceSteps,
      nodeLimit,
      timeLimitMs,
      memoryLimit,
      t0,
    });
  }

  // Priority-queue family: UCS (h=0), Greedy (f=h), A* (f=g+h)
  const effectiveHeuristic: HeuristicId = algorithm === 'ucs' ? 'zero' : heuristic;
  return runBestFirst(algorithm, effectiveHeuristic, instance, config, tables, startState, {
    captureTrace,
    maxTraceSteps,
    nodeLimit,
    timeLimitMs,
    memoryLimit,
    t0,
  });
}

interface InternalOpts {
  captureTrace: boolean;
  maxTraceSteps: number;
  nodeLimit: number;
  timeLimitMs: number;
  memoryLimit: number | null;
  t0: number;
  algorithmTag?: AlgorithmId;
}

function runBfs(
  instance: CityInstance,
  config: LabConfig,
  tables: PrecomputedTables,
  startState: SearchState,
  opts: InternalOpts
): SearchResult {
  const startNode: SearchNode = { state: startState, parent: null, g: 0, h: 0, f: 0, depth: 0 };
  const visited = new Set<string>([encodeState(startState, instance.cols)]);
  const queue: SearchNode[] = [startNode];
  let head = 0;

  let nodesExpanded = 0;
  let nodesGenerated = 1;
  let peakFrontier = 1;
  let peakMemoryNodes = 1;
  const exploredOrder: number[] = [];
  const exploredSeen = new Set<number>();
  const trace: TraceStep[] = [];

  while (head < queue.length) {
    if (nodesExpanded >= opts.nodeLimit) {
      return buildFailResult('bfs', 'zero', 'node_limit', nodesExpanded, nodesGenerated, peakFrontier, peakMemoryNodes, opts.t0, exploredOrder, trace, config);
    }
    if ((nodesExpanded & 255) === 0 && performance.now() - opts.t0 > opts.timeLimitMs) {
      return buildFailResult('bfs', 'zero', 'time_limit', nodesExpanded, nodesGenerated, peakFrontier, peakMemoryNodes, opts.t0, exploredOrder, trace, config);
    }

    const node = queue[head++];
    nodesExpanded++;

    const cIdx = cellIdx(node.state.r, node.state.c, instance.cols);
    if (!exploredSeen.has(cIdx)) {
      exploredSeen.add(cIdx);
      exploredOrder.push(cIdx);
    }
    if (opts.captureTrace && trace.length < opts.maxTraceSteps) {
      trace.push({
        step: nodesExpanded,
        expandedCell: cIdx,
        frontierSize: queue.length - head,
        g: Number(node.g.toFixed(2)),
        h: 0,
        f: node.depth,
        visitedMask: node.state.visitedMask,
        fuel: node.state.fuel,
      });
    }

    if (isGoalState(node.state, instance, config, tables)) {
      const { path, statePath } = reconstructPath(node);
      return {
        algorithm: 'bfs',
        heuristic: 'zero',
        found: true,
        terminationReason: 'goal',
        path,
        statePath,
        totalCost: Number(node.g.toFixed(3)),
        steps: node.depth,
        nodesExpanded,
        nodesGenerated,
        peakFrontier,
        peakMemoryNodes,
        runtimeMs: Number((performance.now() - opts.t0).toFixed(3)),
        exploredOrder,
        trace,
        stamp: stamp(config, 'SEARCH-BFS'),
      };
    }

    const succs = getSuccessors(node.state, instance, config, tables);
    for (const { next, cost } of succs) {
      const key = encodeState(next, instance.cols);
      if (visited.has(key)) continue;
      visited.add(key);
      nodesGenerated++;
      queue.push({
        state: next,
        parent: node,
        g: node.g + cost,
        h: 0,
        f: node.depth + 1,
        depth: node.depth + 1,
      });
    }

    const curFrontier = queue.length - head;
    if (curFrontier > peakFrontier) peakFrontier = curFrontier;
    const curMem = visited.size + curFrontier;
    if (curMem > peakMemoryNodes) peakMemoryNodes = curMem;
    if (opts.memoryLimit !== null && curMem > opts.memoryLimit) {
      return buildFailResult('bfs', 'zero', 'memory_limit', nodesExpanded, nodesGenerated, peakFrontier, peakMemoryNodes, opts.t0, exploredOrder, trace, config);
    }
  }

  return buildFailResult('bfs', 'zero', 'exhausted', nodesExpanded, nodesGenerated, peakFrontier, peakMemoryNodes, opts.t0, exploredOrder, trace, config);
}

function runBestFirst(
  algorithm: 'ucs' | 'greedy' | 'astar',
  heuristic: HeuristicId,
  instance: CityInstance,
  config: LabConfig,
  tables: PrecomputedTables,
  startState: SearchState,
  opts: InternalOpts
): SearchResult {
  const h0 = evaluateHeuristic(heuristic, startState, instance, config, tables);
  const f0 = algorithm === 'greedy' ? h0 : h0;
  const startNode: SearchNode = {
    state: startState,
    parent: null,
    g: 0,
    h: h0,
    f: f0,
    depth: 0,
  };

  const open = new MinHeap<SearchNode>();
  let tieCounter = 0;
  open.push(startNode, f0, tieCounter++);

  const bestG = new Map<string, number>([[encodeState(startState, instance.cols), 0]]);
  const closed = new Set<string>();

  let nodesExpanded = 0;
  let nodesGenerated = 1;
  let peakFrontier = 1;
  let peakMemoryNodes = 1;
  const exploredOrder: number[] = [];
  const exploredSeen = new Set<number>();
  const trace: TraceStep[] = [];

  while (open.size > 0) {
    if (nodesExpanded >= opts.nodeLimit) {
      return buildFailResult(algorithm, heuristic, 'node_limit', nodesExpanded, nodesGenerated, peakFrontier, peakMemoryNodes, opts.t0, exploredOrder, trace, config);
    }
    if ((nodesExpanded & 255) === 0 && performance.now() - opts.t0 > opts.timeLimitMs) {
      return buildFailResult(algorithm, heuristic, 'time_limit', nodesExpanded, nodesGenerated, peakFrontier, peakMemoryNodes, opts.t0, exploredOrder, trace, config);
    }

    const node = open.pop()!;
    const key = encodeState(node.state, instance.cols);

    // Skip stale heap entries
    if (algorithm !== 'greedy') {
      const recordedG = bestG.get(key);
      if (recordedG !== undefined && node.g > recordedG + 1e-9) continue;
    } else if (closed.has(key)) {
      continue;
    }

    closed.add(key);
    nodesExpanded++;

    const cIdx = cellIdx(node.state.r, node.state.c, instance.cols);
    if (!exploredSeen.has(cIdx)) {
      exploredSeen.add(cIdx);
      exploredOrder.push(cIdx);
    }
    if (opts.captureTrace && trace.length < opts.maxTraceSteps) {
      trace.push({
        step: nodesExpanded,
        expandedCell: cIdx,
        frontierSize: open.size,
        g: Number(node.g.toFixed(2)),
        h: Number(node.h.toFixed(2)),
        f: Number(node.f.toFixed(2)),
        visitedMask: node.state.visitedMask,
        fuel: node.state.fuel,
      });
    }

    if (isGoalState(node.state, instance, config, tables)) {
      const { path, statePath } = reconstructPath(node);
      return {
        algorithm,
        heuristic,
        found: true,
        terminationReason: 'goal',
        path,
        statePath,
        totalCost: Number(node.g.toFixed(3)),
        steps: node.depth,
        nodesExpanded,
        nodesGenerated,
        peakFrontier,
        peakMemoryNodes,
        runtimeMs: Number((performance.now() - opts.t0).toFixed(3)),
        exploredOrder,
        trace,
        stamp: stamp(config, `SEARCH-${algorithm.toUpperCase()}`),
      };
    }

    const succs = getSuccessors(node.state, instance, config, tables);
    for (const { next, cost } of succs) {
      const nKey = encodeState(next, instance.cols);
      const ng = node.g + cost;

      if (algorithm === 'greedy') {
        if (closed.has(nKey) || bestG.has(nKey)) continue;
        bestG.set(nKey, ng);
      } else {
        const prevG = bestG.get(nKey);
        if (prevG !== undefined && ng >= prevG - 1e-9) continue;
        bestG.set(nKey, ng);
      }

      const nh = evaluateHeuristic(heuristic, next, instance, config, tables);
      if (!Number.isFinite(nh)) continue;
      const nf = algorithm === 'greedy' ? nh : ng + nh;
      nodesGenerated++;
      open.push(
        {
          state: next,
          parent: node,
          g: ng,
          h: nh,
          f: nf,
          depth: node.depth + 1,
        },
        nf,
        tieCounter++
      );
    }

    if (open.size > peakFrontier) peakFrontier = open.size;
    const curMem = bestG.size + open.size;
    if (curMem > peakMemoryNodes) peakMemoryNodes = curMem;
    if (opts.memoryLimit !== null && curMem > opts.memoryLimit) {
      return buildFailResult(algorithm, heuristic, 'memory_limit', nodesExpanded, nodesGenerated, peakFrontier, peakMemoryNodes, opts.t0, exploredOrder, trace, config);
    }
  }

  return buildFailResult(algorithm, heuristic, 'exhausted', nodesExpanded, nodesGenerated, peakFrontier, peakMemoryNodes, opts.t0, exploredOrder, trace, config);
}

/**
 * Iterative Depth-Limited Search (DLS) with true O(b*d) linear stack memory (path-cycle checking only).
 */
function runDls(
  instance: CityInstance,
  config: LabConfig,
  tables: PrecomputedTables,
  startState: SearchState,
  depthLimit: number,
  opts: InternalOpts
): SearchResult {
  const algoTag: AlgorithmId = opts.algorithmTag ?? 'dls';

  interface StackFrame {
    node: SearchNode;
    key: string;
    succs: Array<{ next: SearchState; cost: number }> | null;
    nextIdx: number;
  }

  const startKey = encodeState(startState, instance.cols);
  const stack: StackFrame[] = [
    {
      node: { state: startState, parent: null, g: 0, h: 0, f: 0, depth: 0 },
      key: startKey,
      succs: null,
      nextIdx: 0,
    },
  ];
  const pathSet = new Set<string>([startKey]);

  let nodesExpanded = 0;
  let nodesGenerated = 1;
  let peakFrontier = 1;
  let peakMemoryNodes = 1;
  let cutoffOccurred = false;
  const exploredOrder: number[] = [];
  const exploredSeen = new Set<number>();
  const trace: TraceStep[] = [];

  while (stack.length > 0) {
    if (nodesExpanded >= opts.nodeLimit) {
      return buildFailResult(algoTag, 'zero', 'node_limit', nodesExpanded, nodesGenerated, peakFrontier, peakMemoryNodes, opts.t0, exploredOrder, trace, config);
    }
    if ((nodesExpanded & 255) === 0 && performance.now() - opts.t0 > opts.timeLimitMs) {
      return buildFailResult(algoTag, 'zero', 'time_limit', nodesExpanded, nodesGenerated, peakFrontier, peakMemoryNodes, opts.t0, exploredOrder, trace, config);
    }

    const frame = stack[stack.length - 1];

    if (frame.succs === null) {
      nodesExpanded++;
      const cIdx = cellIdx(frame.node.state.r, frame.node.state.c, instance.cols);
      if (!exploredSeen.has(cIdx)) {
        exploredSeen.add(cIdx);
        exploredOrder.push(cIdx);
      }
      if (opts.captureTrace && trace.length < opts.maxTraceSteps) {
        trace.push({
          step: nodesExpanded,
          expandedCell: cIdx,
          frontierSize: stack.length,
          g: Number(frame.node.g.toFixed(2)),
          h: 0,
          f: frame.node.depth,
          visitedMask: frame.node.state.visitedMask,
          fuel: frame.node.state.fuel,
        });
      }

      if (isGoalState(frame.node.state, instance, config, tables)) {
        const { path, statePath } = reconstructPath(frame.node);
        return {
          algorithm: algoTag,
          heuristic: 'zero',
          found: true,
          terminationReason: 'goal',
          path,
          statePath,
          totalCost: Number(frame.node.g.toFixed(3)),
          steps: frame.node.depth,
          nodesExpanded,
          nodesGenerated,
          peakFrontier,
          peakMemoryNodes,
          runtimeMs: Number((performance.now() - opts.t0).toFixed(3)),
          exploredOrder,
          trace,
          stamp: stamp(config, `SEARCH-${algoTag.toUpperCase()}`),
        };
      }

      if (frame.node.depth >= depthLimit) {
        cutoffOccurred = true;
        pathSet.delete(frame.key);
        stack.pop();
        continue;
      }

      // Order successors deterministically towards nearest unvisited stop to make DLS/IDS informative
      frame.succs = getSuccessors(frame.node.state, instance, config, tables);
      frame.nextIdx = 0;
    }

    if (frame.nextIdx < frame.succs.length) {
      const { next, cost } = frame.succs[frame.nextIdx++];
      const nKey = encodeState(next, instance.cols);
      if (pathSet.has(nKey)) continue;

      nodesGenerated++;
      pathSet.add(nKey);
      stack.push({
        node: {
          state: next,
          parent: frame.node,
          g: frame.node.g + cost,
          h: 0,
          f: frame.node.depth + 1,
          depth: frame.node.depth + 1,
        },
        key: nKey,
        succs: null,
        nextIdx: 0,
      });

      const curMem = stack.length + pathSet.size;
      if (stack.length > peakFrontier) peakFrontier = stack.length;
      if (curMem > peakMemoryNodes) peakMemoryNodes = curMem;
      if (opts.memoryLimit !== null && curMem > opts.memoryLimit) {
        return buildFailResult(algoTag, 'zero', 'memory_limit', nodesExpanded, nodesGenerated, peakFrontier, peakMemoryNodes, opts.t0, exploredOrder, trace, config);
      }
    } else {
      pathSet.delete(frame.key);
      stack.pop();
    }
  }

  return buildFailResult(
    algoTag,
    'zero',
    cutoffOccurred ? 'depth_limit' : 'exhausted',
    nodesExpanded,
    nodesGenerated,
    peakFrontier,
    peakMemoryNodes,
    opts.t0,
    exploredOrder,
    trace,
    config
  );
}

/**
 * Iterative Deepening Search (IDS): repeatedly calls DLS from depth 0..maxDepth
 * respecting overall nodeLimit, timeLimitMs, and linear memory footprint.
 */
function runIds(
  instance: CityInstance,
  config: LabConfig,
  tables: PrecomputedTables,
  startState: SearchState,
  maxDepth: number,
  opts: InternalOpts
): SearchResult {
  let totalExpanded = 0;
  let totalGenerated = 0;
  let peakFrontier = 1;
  let peakMemoryNodes = 1;
  let lastExplored: number[] = [];
  let lastTrace: TraceStep[] = [];
  let lastReason: SearchResult['terminationReason'] = 'depth_limit';

  for (let depth = 0; depth <= maxDepth; depth++) {
    const remainingNodes = Math.max(1, opts.nodeLimit - totalExpanded);
    const elapsed = performance.now() - opts.t0;
    const remainingTime = Math.max(1, opts.timeLimitMs - elapsed);

    const res = runDls(instance, config, tables, startState, depth, {
      ...opts,
      nodeLimit: remainingNodes,
      timeLimitMs: remainingTime,
      t0: performance.now(),
      algorithmTag: 'ids',
    });

    totalExpanded += res.nodesExpanded;
    totalGenerated += res.nodesGenerated;
    if (res.peakFrontier > peakFrontier) peakFrontier = res.peakFrontier;
    if (res.peakMemoryNodes > peakMemoryNodes) peakMemoryNodes = res.peakMemoryNodes;
    lastExplored = res.exploredOrder;
    lastTrace = res.trace;
    lastReason = res.terminationReason;

    if (res.found) {
      return {
        ...res,
        algorithm: 'ids',
        nodesExpanded: totalExpanded,
        nodesGenerated: totalGenerated,
        peakFrontier,
        peakMemoryNodes,
        runtimeMs: Number((performance.now() - opts.t0).toFixed(3)),
        stamp: stamp(config, 'SEARCH-IDS'),
      };
    }

    if (
      res.terminationReason === 'exhausted' ||
      res.terminationReason === 'node_limit' ||
      res.terminationReason === 'time_limit' ||
      res.terminationReason === 'memory_limit'
    ) {
      break;
    }
    if (totalExpanded >= opts.nodeLimit) {
      lastReason = 'node_limit';
      break;
    }
    if (performance.now() - opts.t0 > opts.timeLimitMs) {
      lastReason = 'time_limit';
      break;
    }
  }

  return buildFailResult(
    'ids',
    'zero',
    lastReason,
    totalExpanded,
    totalGenerated,
    peakFrontier,
    peakMemoryNodes,
    opts.t0,
    lastExplored,
    lastTrace,
    config
  );
}

function buildFailResult(
  algorithm: AlgorithmId,
  heuristic: HeuristicId,
  reason: SearchResult['terminationReason'],
  nodesExpanded: number,
  nodesGenerated: number,
  peakFrontier: number,
  peakMemoryNodes: number,
  t0: number,
  exploredOrder: number[],
  trace: TraceStep[],
  config: LabConfig
): SearchResult {
  return {
    algorithm,
    heuristic,
    found: false,
    terminationReason: reason,
    path: [],
    statePath: [],
    totalCost: Infinity,
    steps: 0,
    nodesExpanded,
    nodesGenerated,
    peakFrontier,
    peakMemoryNodes,
    runtimeMs: Number((performance.now() - t0).toFixed(3)),
    exploredOrder,
    trace,
    stamp: stamp(config, `SEARCH-${algorithm.toUpperCase()}`),
  };
}

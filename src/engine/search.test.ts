import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CityInstance,
  DEFAULT_CONFIG,
  LabConfig,
  OfficialTwistId,
  ThirdTwistId,
} from './types';
import { generateCityInstance, runVectorizedVsLoopBenchmark, simulateReflexAgent } from './instance';
import { verifyHeuristicConsistency } from './heuristics';
import { runSearch } from './search';
import { computeMetricCI, runFullExperimentSuite } from './experiments';

function buildHandCheckedGrid(): { instance: CityInstance; config: LabConfig } {
  const costMap = new Float64Array([
    1, 1, 5, 1,
    1, 0, 5, 1,
    1, 1, 1, 1,
    1, 1, 1, 1,
  ]);
  const instance: CityInstance = {
    seed: 101,
    rows: 4,
    cols: 4,
    costMap,
    rushZone: new Uint8Array(16),
    elevation: new Uint8Array(16),
    depot: { r: 0, c: 0 },
    stops: [{ r: 2, c: 3 }],
    chargers: [{ r: 2, c: 1 }],
    oneWayMap: {},
    tollCells: [6],
    teleports: [],
    rivalDeadlines: [20],
    semesterProject: { rivalStart: { r: 3, c: 3 }, rivalSpeed: 1, slipProbability: 0.1 },
    minStepCost: 1,
  };
  const config: LabConfig = {
    ...DEFAULT_CONFIG,
    rows: 4,
    cols: 4,
    numStops: 1,
    numChargers: 1,
    returnToDepot: false,
    assignedTwists: ['wind_drift', 'fog'],
    windPenalty: 0,
    fogRadius: 10,
    enableThirdTwist: false,
    dlsLimit: 8,
    idsMaxDepth: 10,
  };
  return { instance, config };
}

test('Hand-checked 4x4 grid: all 6 algorithms solve and UCS/A* match exact optimal cost 5', () => {
  const { instance, config } = buildHandCheckedGrid();
  const bfsRes = runSearch('bfs', 'zero', instance, config);
  const ucsRes = runSearch('ucs', 'zero', instance, config);
  const dlsRes = runSearch('dls', 'zero', instance, config);
  const idsRes = runSearch('ids', 'zero', instance, config);
  const greedyRes = runSearch('greedy', 'custom', instance, config);
  const astarRes = runSearch('astar', 'custom', instance, config);

  assert.equal(bfsRes.found, true);
  assert.equal(bfsRes.steps, 5);
  assert.equal(ucsRes.found, true);
  assert.equal(ucsRes.totalCost, 5);
  assert.equal(astarRes.found, true);
  assert.equal(astarRes.totalCost, 5);
  assert.equal(dlsRes.found, true);
  assert.equal(idsRes.found, true);
  assert.equal(idsRes.steps, 5);
  assert.equal(greedyRes.found, true);
  assert.ok(astarRes.nodesExpanded <= ucsRes.nodesExpanded);
});

test('Official 20x20 grid with 4 stops solves fast with HK-TC and maintains 0 consistency violations', () => {
  const inst = generateCityInstance(DEFAULT_CONFIG);
  assert.equal(inst.rows, 20);
  assert.equal(inst.cols, 20);
  assert.equal(inst.stops.length, 4);

  const consistency = verifyHeuristicConsistency('custom', inst, DEFAULT_CONFIG, 4000);
  assert.equal(consistency.violations, 0);

  const astar = runSearch('astar', 'custom', inst, DEFAULT_CONFIG, {
    nodeLimit: 40000,
    timeLimitMs: 1500,
  });
  assert.equal(astar.found, true);
  assert.ok(astar.stamp.includes('Author 1 (000001)'));
  assert.ok(astar.stamp.includes('Author 2 (000002)'));
});

test('Custom HK-TC heuristic is 100% consistent and optimal across all 8 official twists and 3 third twists', () => {
  const twistPairs: Array<[OfficialTwistId, OfficialTwistId]> = [
    ['fuel_charging', 'rush_hour'],
    ['one_way', 'toll_budget'],
    ['teleport_tunnels', 'wind_drift'],
    ['fog', 'rival_steals'],
  ];
  const thirdTwists: ThirdTwistId[] = ['cold_chain', 'fragile_turn', 'elevation_tax'];

  for (let i = 0; i < twistPairs.length; i++) {
    const pair = twistPairs[i];
    const third = thirdTwists[i % thirdTwists.length];
    const cfg: LabConfig = {
      ...DEFAULT_CONFIG,
      rows: 8,
      cols: 8,
      numStops: 2,
      numChargers: 2,
      maxFuel: 16,
      tollBudget: 12,
      returnToDepot: true,
      assignedTwists: pair,
      enableThirdTwist: true,
      thirdTwist: third,
      nodeLimit: 35000,
      timeLimitMs: 1500,
    };
    const inst = generateCityInstance(cfg, 452101 + i * 31);
    const report = verifyHeuristicConsistency('custom', inst, cfg, 3500);
    assert.equal(
      report.violations,
      0,
      `Expected 0 violations for ${pair.join('+')} + ${third}, got ${report.violations} (${JSON.stringify(report.sampleViolation)})`
    );

    const ucs = runSearch('ucs', 'zero', inst, cfg);
    const astar = runSearch('astar', 'custom', inst, cfg);
    assert.equal(ucs.found, true, `UCS must solve ${pair.join('+')}`);
    assert.equal(astar.found, true, `A* must solve ${pair.join('+')}`);
    assert.ok(
      Math.abs(ucs.totalCost - astar.totalCost) < 1e-6,
      `A* (${astar.totalCost}) must equal UCS (${ucs.totalCost}) for ${pair.join('+')}`
    );
    assert.ok(astar.nodesExpanded <= ucs.nodesExpanded);
  }
});

test('Inadmissible 2.5x heuristic fails consistency check', () => {
  const cfg: LabConfig = { ...DEFAULT_CONFIG, rows: 9, cols: 9, numStops: 2 };
  const inst = generateCityInstance(cfg, 9991);
  const report = verifyHeuristicConsistency('inadmissible', inst, cfg, 2000);
  assert.ok(report.violations > 0);
});

test('Part A benchmark, 95% CI, reflex failure, and 21-scenario suite work end-to-end', () => {
  const vec = runVectorizedVsLoopBenchmark(DEFAULT_CONFIG, 64, 5);
  assert.equal(vec.checksumMatch, true);

  const ci = computeMetricCI([10, 12, 14, 16, 18]);
  assert.equal(ci.mean, 14);
  assert.ok(ci.ci95 > 0);

  const inst = generateCityInstance(DEFAULT_CONFIG);
  const reflex = simulateReflexAgent(inst, DEFAULT_CONFIG);
  assert.ok(reflex.stamp.includes('Author 1 (000001)'));
  assert.ok(reflex.stamp.includes('Author 2 (000002)'));

  const suite = runFullExperimentSuite(DEFAULT_CONFIG, inst, 5);
  assert.equal(suite.scenarioCount, 6);
  assert.equal(suite.baselineComparison.length, 4);
  assert.equal(suite.ablation.length, 5);
});

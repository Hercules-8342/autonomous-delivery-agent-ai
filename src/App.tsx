import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlgorithmId,
  BaselineComparisonRow,
  CityInstance,
  ConsistencyReport,
  Coord,
  DEFAULT_CONFIG,
  FullExperimentSuite,
  HeuristicId,
  LabConfig,
  SearchResult,
  VectorBenchmarkResult,
} from './engine/types';
import {
  cellIdx,
  generateCityInstance,
  runVectorizedVsLoopBenchmark,
  simulateReflexAgent,
} from './engine/instance';
import { verifyHeuristicConsistency } from './engine/heuristics';
import { runSearch } from './engine/search';
import {
  runFullExperimentSuite,
  runHeuristicBaselineComparison,
} from './engine/experiments';
import { assignTwistsFromCms, formatMembersStamp, groupSeed } from './engine/prng';
import { NavTab, TopBar } from './components/TopBar';
import { CompareOption, WorkbenchView } from './components/WorkbenchView';
import { FormulationView } from './components/FormulationView';
import { ExperimentsView } from './components/ExperimentsView';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('workbench');
  const [config, setConfig] = useState<LabConfig>(DEFAULT_CONFIG);
  const [seedOffset, setSeedOffset] = useState(0);
  const [customGridOverride, setCustomGridOverride] = useState<CityInstance | null>(null);

  const [algorithm, setAlgorithm] = useState<AlgorithmId>('astar');
  const [heuristic, setHeuristic] = useState<HeuristicId>('custom');
  const [compareMode, setCompareMode] = useState<CompareOption>('greedy');

  const [searchResult, setSearchResult] = useState<SearchResult | null>(null);
  const [compareResult, setCompareResult] = useState<SearchResult | null>(null);
  const [vectorBench, setVectorBench] = useState<VectorBenchmarkResult | null>(null);
  const [consistency, setConsistency] = useState<ConsistencyReport | null>(null);
  const [baselines, setBaselines] = useState<BaselineComparisonRow[] | null>(null);
  const [experiments, setExperiments] = useState<FullExperimentSuite | null>(null);
  const [isRunningSuite, setIsRunningSuite] = useState(false);

  const generatedInstance = useMemo(() => {
    const baseSeed = groupSeed(config.members) + seedOffset * 1009;
    return generateCityInstance(config, baseSeed);
  }, [config, seedOffset]);

  const instance = customGridOverride ?? generatedInstance;

  const reflexReport = useMemo(() => simulateReflexAgent(instance, config), [instance, config]);

  const executeSearch = useCallback(
    (
      algo: AlgorithmId = algorithm,
      h: HeuristicId = heuristic,
      cmp: CompareOption = compareMode,
      inst: CityInstance = instance,
      cfg: LabConfig = config
    ) => {
      const res = runSearch(algo, h, inst, cfg, {
        captureTrace: true,
        maxTraceSteps: 450,
      });
      setSearchResult(res);

      if (cmp === 'none') {
        setCompareResult(null);
      } else if (cmp === 'greedy') {
        setCompareResult(runSearch('greedy', 'custom', inst, cfg, { nodeLimit: 25000, timeLimitMs: 400 }));
      } else if (cmp === 'bfs') {
        setCompareResult(runSearch('bfs', 'zero', inst, cfg, { nodeLimit: 25000, timeLimitMs: 400 }));
      } else if (cmp === 'astar_manhattan') {
        setCompareResult(
          runSearch('astar', 'manhattan_scaled', inst, cfg, { nodeLimit: 25000, timeLimitMs: 400 })
        );
      } else if (cmp === 'astar_inadmissible') {
        setCompareResult(
          runSearch('astar', 'inadmissible', inst, cfg, { nodeLimit: 25000, timeLimitMs: 400 })
        );
      }
    },
    [algorithm, heuristic, compareMode, instance, config]
  );

  useEffect(() => {
    executeSearch(algorithm, heuristic, compareMode, instance, config);
  }, [algorithm, heuristic, compareMode, instance, config, executeSearch]);

  useEffect(() => {
    setVectorBench(runVectorizedVsLoopBenchmark(config, 200, 35));
    setConsistency(verifyHeuristicConsistency('custom', instance, config, 4000));
    setBaselines(runHeuristicBaselineComparison(instance, config));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleConfigPatch = (patch: Partial<LabConfig>) => {
    setCustomGridOverride(null);
    setExperiments(null);
    setBaselines(null);
    setConfig((prev) => ({ ...prev, ...patch }));
  };

  const handleAutoAssignTwists = () => {
    const pair = assignTwistsFromCms(config.members);
    handleConfigPatch({ assignedTwists: pair });
  };

  const handleRegenerateSeed = () => {
    setCustomGridOverride(null);
    setExperiments(null);
    setBaselines(null);
    setSeedOffset((n) => n + 1);
  };

  const handleToggleCellWall = (coord: Coord) => {
    const idx = cellIdx(coord.r, coord.c, instance.cols);
    const isProtected =
      (coord.r === instance.depot.r && coord.c === instance.depot.c) ||
      instance.stops.some((s) => s.r === coord.r && s.c === coord.c) ||
      instance.chargers.some((ch) => ch.r === coord.r && ch.c === coord.c);
    if (isProtected) return;

    const nextCostMap = new Float64Array(instance.costMap);
    nextCostMap[idx] = nextCostMap[idx] > 0 ? 0 : 1;
    let minStepCost = Infinity;
    for (let i = 0; i < nextCostMap.length; i++) {
      if (nextCostMap[i] > 0 && nextCostMap[i] < minStepCost) minStepCost = nextCostMap[i];
    }
    setCustomGridOverride({
      ...instance,
      costMap: nextCostMap,
      minStepCost: Number.isFinite(minStepCost) ? minStepCost : 1,
    });
  };

  const handleCycleCellCost = (coord: Coord) => {
    const idx = cellIdx(coord.r, coord.c, instance.cols);
    const nextCostMap = new Float64Array(instance.costMap);
    if (nextCostMap[idx] <= 0) return;
    nextCostMap[idx] = nextCostMap[idx] >= 5 ? 1 : nextCostMap[idx] + 1;
    let minStepCost = Infinity;
    for (let i = 0; i < nextCostMap.length; i++) {
      if (nextCostMap[i] > 0 && nextCostMap[i] < minStepCost) minStepCost = nextCostMap[i];
    }
    setCustomGridOverride({
      ...instance,
      costMap: nextCostMap,
      minStepCost: Number.isFinite(minStepCost) ? minStepCost : 1,
    });
  };

  const handleRunVectorBench = () => {
    setVectorBench(runVectorizedVsLoopBenchmark(config, 200, 35));
  };

  const handleRunConsistency = (h: HeuristicId) => {
    setConsistency(verifyHeuristicConsistency(h, instance, config, 5000));
  };

  const handleRunBaselines = () => {
    setBaselines(runHeuristicBaselineComparison(instance, config));
  };

  const handleRunExperiments = () => {
    setIsRunningSuite(true);
    window.setTimeout(() => {
      const suite = runFullExperimentSuite(config, instance, 20);
      setExperiments(suite);
      setBaselines(suite.baselineComparison);
      setIsRunningSuite(false);
    }, 20);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAFA] text-[#09090B]">
      <TopBar activeTab={activeTab} onSelectTab={setActiveTab} />

      <main className="flex-1 w-full max-w-[1360px] mx-auto px-4 sm:px-6 py-5">
        {activeTab === 'workbench' && (
          <WorkbenchView
            config={config}
            instance={instance}
            algorithm={algorithm}
            heuristic={heuristic}
            compareMode={compareMode}
            result={searchResult}
            compareResult={compareResult}
            reflexReport={reflexReport}
            onAlgorithmChange={setAlgorithm}
            onHeuristicChange={setHeuristic}
            onCompareModeChange={setCompareMode}
            onConfigPatch={handleConfigPatch}
            onAutoAssignTwists={handleAutoAssignTwists}
            onRegenerateSeed={handleRegenerateSeed}
            onToggleCellWall={handleToggleCellWall}
            onCycleCellCost={handleCycleCellCost}
          />
        )}

        {activeTab === 'formulation' && (
          <FormulationView
            config={config}
            instance={instance}
            vectorBench={vectorBench}
            consistency={consistency}
            reflexReport={reflexReport}
            onRunVectorBench={handleRunVectorBench}
            onRunConsistency={handleRunConsistency}
          />
        )}

        {activeTab === 'experiments' && (
          <ExperimentsView
            config={config}
            baselines={baselines}
            experiments={experiments}
            isRunning={isRunningSuite}
            onRunBaselines={handleRunBaselines}
            onRunExperiments={handleRunExperiments}
          />
        )}
      </main>

      <footer className="border-t border-zinc-200 bg-white">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
          <span>CS-370 Artificial Intelligence · Open Ended Lab (OEL)</span>
          <span className="font-mono text-[11px] text-zinc-400">
            {formatMembersStamp(config.members)}
          </span>
        </div>
      </footer>
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  RefreshCw,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import {
  AlgorithmId,
  CityInstance,
  Coord,
  HeuristicId,
  LabConfig,
  OFFICIAL_TWIST_META,
  OfficialTwistId,
  ReflexFailureReport,
  SearchResult,
  THIRD_TWIST_META,
  ThirdTwistId,
} from '../engine/types';
import { hasTwist } from '../engine/instance';
import { ALL_OFFICIAL_TWISTS } from '../engine/prng';
import { GridCanvas } from './GridCanvas';

export type CompareOption = 'none' | 'greedy' | 'bfs' | 'astar_manhattan' | 'astar_inadmissible';

interface WorkbenchViewProps {
  config: LabConfig;
  instance: CityInstance;
  algorithm: AlgorithmId;
  heuristic: HeuristicId;
  compareMode: CompareOption;
  result: SearchResult | null;
  compareResult: SearchResult | null;
  reflexReport: ReflexFailureReport;
  onAlgorithmChange: (algo: AlgorithmId) => void;
  onHeuristicChange: (h: HeuristicId) => void;
  onCompareModeChange: (mode: CompareOption) => void;
  onConfigPatch: (patch: Partial<LabConfig>) => void;
  onAutoAssignTwists: () => void;
  onRegenerateSeed: () => void;
  onToggleCellWall: (coord: Coord) => void;
  onCycleCellCost: (coord: Coord) => void;
}

const ALGORITHMS: Array<{ id: AlgorithmId; label: string; tip: string }> = [
  { id: 'bfs', label: 'BFS', tip: 'Checks nearest cells first (fewest moves, ignores road cost).' },
  { id: 'ucs', label: 'UCS', tip: 'Always finds the cheapest route, but checks many cells.' },
  { id: 'dls', label: 'DLS', tip: 'Searches deeply up to a fixed move limit.' },
  { id: 'ids', label: 'IDS', tip: 'Tries small limits first — uses very little memory.' },
  { id: 'greedy', label: 'Greedy', tip: 'Rushes straight toward stops — fast, not always cheapest.' },
  { id: 'astar', label: 'A*', tip: 'Finds the cheapest route fast using our smart guide.' },
];

const HEURISTICS: Array<{ id: HeuristicId; label: string }> = [
  { id: 'custom', label: 'Our Smart Guide (HK-TC)' },
  { id: 'farthest_stop', label: 'Farthest Stop (Baseline)' },
  { id: 'manhattan_scaled', label: 'Grid Distance (Baseline)' },
  { id: 'inadmissible', label: 'Fast Over-Estimate (2.5×)' },
];

export const WorkbenchView: React.FC<WorkbenchViewProps> = ({
  config,
  instance,
  algorithm,
  heuristic,
  compareMode,
  result,
  compareResult,
  reflexReport,
  onAlgorithmChange,
  onHeuristicChange,
  onCompareModeChange,
  onConfigPatch,
  onAutoAssignTwists,
  onRegenerateSeed,
  onToggleCellWall,
  onCycleCellCost,
}) => {
  const [playbackIndex, setPlaybackIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [showReflexOverlay, setShowReflexOverlay] = useState(false);
  const [showVivaDrawer, setShowVivaDrawer] = useState(false);
  const [selectedCell, setSelectedCell] = useState<Coord | null>(null);
  const [editMode, setEditMode] = useState<'inspect' | 'wall' | 'cost'>('inspect');

  const maxTraceIdx = Math.max(0, (result?.trace.length ?? 1) - 1);

  useEffect(() => {
    setIsPlaying(false);
    setPlaybackIndex(Math.max(0, (result?.trace.length ?? 1) - 1));
  }, [result]);

  useEffect(() => {
    if (!isPlaying || !result || result.trace.length === 0) return;
    const timer = window.setInterval(() => {
      setPlaybackIndex((prev) => {
        if (prev >= result.trace.length - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 28);
    return () => window.clearInterval(timer);
  }, [isPlaying, result]);

  const handleCellClick = (coord: Coord) => {
    setSelectedCell(coord);
    if (editMode === 'wall') onToggleCellWall(coord);
    if (editMode === 'cost') onCycleCellCost(coord);
  };

  const toggleEditMode = (target: 'wall' | 'cost') => {
    setEditMode((cur) => (cur === target ? 'inspect' : target));
  };

  const handleTwistSlotChange = (slot: 0 | 1, next: OfficialTwistId) => {
    const other = config.assignedTwists[slot === 0 ? 1 : 0];
    if (next === other) {
      onConfigPatch({
        assignedTwists: [config.assignedTwists[1], config.assignedTwists[0]],
      });
      return;
    }
    const updated: [OfficialTwistId, OfficialTwistId] =
      slot === 0 ? [next, other] : [other, next];
    onConfigPatch({ assignedTwists: updated });
  };

  const usesHeuristic = algorithm === 'astar' || algorithm === 'greedy';
  const activeAlgoInfo = ALGORITHMS.find((a) => a.id === algorithm) ?? ALGORITHMS[5];
  const activeStep = result && result.trace[playbackIndex] ? result.trace[playbackIndex] : null;
  const t1 = OFFICIAL_TWIST_META[config.assignedTwists[0]];
  const t2 = OFFICIAL_TWIST_META[config.assignedTwists[1]];
  const t3 = THIRD_TWIST_META[config.thirdTwist];

  return (
    <div className="space-y-4">
      {/* Clean header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-3 border-b border-zinc-200">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">
            Delivery City Map
          </h1>
          <p className="mt-0.5 text-xs text-zinc-500">
            {instance.rows}×{instance.cols} grid · {instance.stops.length} delivery stops ·{' '}
            {config.returnToDepot ? 'Returns to depot' : 'Ends at last stop'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div
            className="inline-flex items-center p-0.5 bg-zinc-100 rounded-md border border-zinc-200"
            role="group"
            aria-label="Map edit mode"
          >
            {(['wall', 'cost'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={editMode === mode}
                onClick={() => toggleEditMode(mode)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  editMode === mode
                    ? 'bg-white text-zinc-950 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-950'
                }`}
              >
                {mode === 'wall' ? 'Walls' : 'Road Cost'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onRegenerateSeed}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200 hover:bg-zinc-50 rounded-md transition-colors whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>New Map</span>
          </button>
        </div>
      </div>

      {/* Main Two-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Interactive City Map + Simplified Bar + Route Metrics */}
        <div className="lg:col-span-8 space-y-3">
          <GridCanvas
            instance={instance}
            config={config}
            result={result}
            compareResult={compareResult}
            playbackIndex={playbackIndex}
            showReflexOverlay={showReflexOverlay}
            reflexReport={reflexReport}
            selectedCell={selectedCell}
            editMode={editMode}
            onCellClick={handleCellClick}
          />

          {/* Clean Replay & Compare Bar */}
          <div className="bg-white border border-zinc-200 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              aria-label={isPlaying ? 'Pause replay' : 'Watch agent search'}
              onClick={() => {
                if (!result || result.trace.length === 0) return;
                if (playbackIndex >= maxTraceIdx) setPlaybackIndex(0);
                setIsPlaying((p) => !p);
              }}
              disabled={!result || result.trace.length === 0}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-900 bg-zinc-100 hover:bg-zinc-200 disabled:opacity-40 rounded-md transition-colors whitespace-nowrap"
            >
              {isPlaying ? (
                <>
                  <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Replay</span>
                </>
              )}
            </button>

            <div className="flex-1 min-w-[120px] flex items-center gap-2">
              <label htmlFor="trace-slider" className="sr-only">
                Search step slider
              </label>
              <input
                id="trace-slider"
                type="range"
                min={0}
                max={maxTraceIdx}
                value={Math.min(playbackIndex, maxTraceIdx)}
                onChange={(e) => {
                  setIsPlaying(false);
                  setPlaybackIndex(Number(e.target.value));
                }}
                className="w-full accent-[#1D4ED8] cursor-pointer"
              />
              <span className="text-xs font-mono tabular-nums text-zinc-500 whitespace-nowrap">
                {activeStep ? `Step ${activeStep.step}` : 'Done'}
              </span>
            </div>

            <select
              id="compare-route-select"
              aria-label="Compare with a second route"
              value={compareMode}
              onChange={(e) => onCompareModeChange(e.target.value as CompareOption)}
              className="px-2.5 py-1.5 text-xs font-medium bg-white border border-zinc-200 rounded-md text-zinc-700 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            >
              <option value="none">Compare: Off</option>
              <option value="greedy">Compare: Greedy</option>
              <option value="bfs">Compare: BFS</option>
              <option value="astar_manhattan">Compare: Grid Distance</option>
              <option value="astar_inadmissible">Compare: Fast 2.5×</option>
            </select>

            <button
              type="button"
              onClick={() => setShowReflexOverlay((v) => !v)}
              aria-pressed={showReflexOverlay}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                showReflexOverlay
                  ? 'border-red-300 bg-red-50 text-red-800'
                  : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
              }`}
            >
              {showReflexOverlay ? 'Hide Simple Agent' : 'Test Simple Agent'}
            </button>
          </div>

          {/* Route Summary Card (Single authoritative stamp) */}
          {result && (
            <div className="bg-white border border-zinc-200 rounded-lg p-4 space-y-2.5">
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                <div>
                  <div className="text-xs text-zinc-500">Result</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold">
                    {result.found ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                        <span className="text-emerald-700">Found</span>
                      </>
                    ) : (
                      <>
                        <XCircle className="w-4 h-4 text-red-600 shrink-0" aria-hidden="true" />
                        <span className="text-red-700 capitalize">
                          {result.terminationReason.replace('_', ' ')}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-zinc-500">Total Cost</div>
                  <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums text-zinc-950">
                    {result.found ? result.totalCost.toFixed(2) : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-zinc-500">Moves</div>
                  <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums text-zinc-950">
                    {result.found ? result.steps : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-zinc-500">Checked</div>
                  <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums text-zinc-950">
                    {result.nodesExpanded.toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-zinc-500">Memory</div>
                  <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums text-zinc-950">
                    {result.peakMemoryNodes.toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-zinc-500">Time</div>
                  <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums text-zinc-950">
                    {result.runtimeMs.toFixed(1)} ms
                  </div>
                </div>
              </div>

              {compareResult && (
                <div className="pt-2 border-t border-zinc-100 flex flex-wrap items-center justify-between gap-2 text-xs text-violet-800">
                  <span>
                    Dashed purple route ({compareResult.algorithm.toUpperCase()}):{' '}
                    {compareResult.found
                      ? `Cost ${compareResult.totalCost.toFixed(2)} in ${compareResult.steps} moves`
                      : `Stopped (${compareResult.terminationReason.replace('_', ' ')})`}
                  </span>
                  {result.found && compareResult.found && (
                    <span className="font-mono font-semibold tabular-nums">
                      {compareResult.totalCost > result.totalCost
                        ? `+${(compareResult.totalCost - result.totalCost).toFixed(2)} extra cost`
                        : compareResult.totalCost < result.totalCost
                        ? `${(compareResult.totalCost - result.totalCost).toFixed(2)} cheaper`
                        : 'Same cost'}
                    </span>
                  )}
                </div>
              )}

              <div className="pt-2 border-t border-zinc-100 text-[11px] font-mono text-zinc-400 break-words leading-relaxed" data-testid="search-stamp">
                {result.stamp}
              </div>
            </div>
          )}

          {showReflexOverlay && (
            <div className="bg-white border border-zinc-200 rounded-lg p-3.5 flex items-start gap-3">
              <AlertTriangle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" aria-hidden="true" />
              <div className="space-y-1 text-xs">
                <div className="font-semibold text-zinc-950">
                  Why a Simple Reflex Agent Fails Here (Part A.4)
                </div>
                <p className="text-zinc-600 leading-relaxed">{reflexReport.explanation}</p>
              </div>
            </div>
          )}
        </div>

        {/* Right: Focused Control Panel */}
        <aside className="lg:col-span-4 bg-white border border-zinc-200 rounded-lg p-4 space-y-4">
          {/* 1. Search Method */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-zinc-800">
              Search Method
            </label>
            <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Search algorithms">
              {ALGORITHMS.map((algo) => {
                const active = algorithm === algo.id;
                return (
                  <button
                    key={algo.id}
                    type="button"
                    onClick={() => onAlgorithmChange(algo.id)}
                    aria-pressed={active}
                    className={`py-1.5 px-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                        : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50'
                    }`}
                  >
                    {algo.label}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-zinc-500 leading-relaxed">{activeAlgoInfo.tip}</p>
          </div>

          {/* 2. Route Guide (only for A* / Greedy) */}
          {usesHeuristic && (
            <div className="space-y-1.5 pt-3 border-t border-zinc-100">
              <label htmlFor="heuristic-select" className="block text-xs font-semibold text-zinc-800">
                Route Guide (Heuristic)
              </label>
              <select
                id="heuristic-select"
                value={heuristic}
                onChange={(e) => onHeuristicChange(e.target.value as HeuristicId)}
                className="w-full px-3 py-1.5 text-xs font-medium bg-white border border-zinc-200 rounded-md text-zinc-900 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              >
                {HEURISTICS.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Depth Limit (only for DLS / IDS) */}
          {(algorithm === 'dls' || algorithm === 'ids') && (
            <div className="space-y-1.5 pt-3 border-t border-zinc-100">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="depth-limit-slider" className="font-semibold text-zinc-800">
                  Max Moves Allowed
                </label>
                <span className="font-mono tabular-nums text-zinc-600">
                  {algorithm === 'dls' ? config.dlsLimit : config.idsMaxDepth}
                </span>
              </div>
              <input
                id="depth-limit-slider"
                type="range"
                min={10}
                max={80}
                value={algorithm === 'dls' ? config.dlsLimit : config.idsMaxDepth}
                onChange={(e) =>
                  onConfigPatch(
                    algorithm === 'dls'
                      ? { dlsLimit: Number(e.target.value) }
                      : { idsMaxDepth: Number(e.target.value) }
                  )
                }
                className="w-full accent-[#1D4ED8]"
              />
            </div>
          )}

          {/* 3. Active Rules (Clean badges + fuel slider) */}
          <div className="space-y-2.5 pt-3 border-t border-zinc-100">
            <span className="block text-xs font-semibold text-zinc-800">Active Rules</span>
            <div className="flex flex-wrap gap-1.5">
              <span className="px-2 py-1 text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200 rounded-md">
                {t1.shortName}
              </span>
              <span className="px-2 py-1 text-[11px] font-medium bg-blue-50 text-blue-800 border border-blue-200 rounded-md">
                {t2.shortName}
              </span>
              {config.enableThirdTwist && (
                <span className="px-2 py-1 text-[11px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-md">
                  {t3.shortName}
                </span>
              )}
            </div>

            {hasTwist(config, 'fuel_charging') && (
              <div className="pt-1">
                <div className="flex items-center justify-between text-xs text-zinc-600 mb-1">
                  <label htmlFor="fuel-cap-slider">Fuel Limit</label>
                  <span className="font-mono tabular-nums">{config.maxFuel} moves</span>
                </div>
                <input
                  id="fuel-cap-slider"
                  type="range"
                  min={14}
                  max={60}
                  value={config.maxFuel}
                  onChange={(e) => onConfigPatch({ maxFuel: Number(e.target.value) })}
                  className="w-full accent-[#1D4ED8]"
                />
              </div>
            )}
          </div>

          {/* 4. Collapsible Viva Settings Drawer */}
          <div className="pt-3 border-t border-zinc-100">
            <button
              type="button"
              onClick={() => setShowVivaDrawer((v) => !v)}
              aria-expanded={showVivaDrawer}
              className="w-full flex items-center justify-between text-xs font-medium text-zinc-600 hover:text-zinc-950 transition-colors"
            >
              <span className="inline-flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Viva Settings (Grid & Twists)</span>
              </span>
              {showVivaDrawer ? (
                <ChevronUp className="w-4 h-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            {showVivaDrawer && (
              <div className="mt-3 pt-3 border-t border-zinc-100 space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="viva-rows" className="block text-[11px] text-zinc-500 mb-1">
                      Rows (20–40)
                    </label>
                    <input
                      id="viva-rows"
                      type="number"
                      min={5}
                      max={40}
                      value={config.rows}
                      onChange={(e) =>
                        onConfigPatch({
                          rows: Math.max(5, Math.min(40, Number(e.target.value) || 20)),
                        })
                      }
                      className="w-full px-2.5 py-1 text-xs font-mono bg-white border border-zinc-200 rounded-md"
                    />
                  </div>
                  <div>
                    <label htmlFor="viva-cols" className="block text-[11px] text-zinc-500 mb-1">
                      Cols (20–40)
                    </label>
                    <input
                      id="viva-cols"
                      type="number"
                      min={5}
                      max={40}
                      value={config.cols}
                      onChange={(e) =>
                        onConfigPatch({
                          cols: Math.max(5, Math.min(40, Number(e.target.value) || 20)),
                        })
                      }
                      className="w-full px-2.5 py-1 text-xs font-mono bg-white border border-zinc-200 rounded-md"
                    />
                  </div>
                  <div>
                    <label htmlFor="viva-stops" className="block text-[11px] text-zinc-500 mb-1">
                      Stops (1–6)
                    </label>
                    <input
                      id="viva-stops"
                      type="number"
                      min={1}
                      max={6}
                      value={config.numStops}
                      onChange={(e) =>
                        onConfigPatch({
                          numStops: Math.max(1, Math.min(6, Number(e.target.value) || 4)),
                        })
                      }
                      className="w-full px-2.5 py-1 text-xs font-mono bg-white border border-zinc-200 rounded-md"
                    />
                  </div>
                  <div>
                    <label htmlFor="viva-chargers" className="block text-[11px] text-zinc-500 mb-1">
                      Chargers (1–5)
                    </label>
                    <input
                      id="viva-chargers"
                      type="number"
                      min={1}
                      max={5}
                      value={config.numChargers}
                      onChange={(e) =>
                        onConfigPatch({
                          numChargers: Math.max(1, Math.min(5, Number(e.target.value) || 3)),
                        })
                      }
                      className="w-full px-2.5 py-1 text-xs font-mono bg-white border border-zinc-200 rounded-md"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-zinc-500">
                    <span>Assigned Twists</span>
                    <button
                      type="button"
                      onClick={onAutoAssignTwists}
                      className="text-[#1D4ED8] hover:underline font-medium"
                    >
                      Auto-pick
                    </button>
                  </div>
                  <select
                    aria-label="First city rule"
                    value={config.assignedTwists[0]}
                    onChange={(e) => handleTwistSlotChange(0, e.target.value as OfficialTwistId)}
                    className="w-full px-2 py-1 text-xs bg-white border border-zinc-200 rounded-md"
                  >
                    {ALL_OFFICIAL_TWISTS.map((id) => (
                      <option key={id} value={id}>
                        {OFFICIAL_TWIST_META[id].name}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Second city rule"
                    value={config.assignedTwists[1]}
                    onChange={(e) => handleTwistSlotChange(1, e.target.value as OfficialTwistId)}
                    className="w-full px-2 py-1 text-xs bg-white border border-zinc-200 rounded-md"
                  >
                    {ALL_OFFICIAL_TWISTS.map((id) => (
                      <option key={id} value={id}>
                        {OFFICIAL_TWIST_META[id].name}
                      </option>
                    ))}
                  </select>
                </div>

                {hasTwist(config, 'toll_budget') && (
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-zinc-500 mb-1">
                      <label htmlFor="budget-cap-slider">Toll Budget</label>
                      <span className="font-mono tabular-nums">${config.tollBudget}</span>
                    </div>
                    <input
                      id="budget-cap-slider"
                      type="range"
                      min={3}
                      max={30}
                      step={3}
                      value={config.tollBudget}
                      onChange={(e) => onConfigPatch({ tollBudget: Number(e.target.value) })}
                      className="w-full accent-[#1D4ED8]"
                    />
                  </div>
                )}

                <label className="flex items-center justify-between text-xs text-zinc-700 cursor-pointer">
                  <span>3rd Twist ({t3.shortName})</span>
                  <input
                    type="checkbox"
                    checked={config.enableThirdTwist}
                    onChange={(e) => onConfigPatch({ enableThirdTwist: e.target.checked })}
                    className="w-4 h-4 accent-[#1D4ED8] rounded"
                  />
                </label>

                {config.enableThirdTwist && (
                  <select
                    aria-label="Choose extra group rule"
                    value={config.thirdTwist}
                    onChange={(e) => onConfigPatch({ thirdTwist: e.target.value as ThirdTwistId })}
                    className="w-full px-2 py-1 text-xs bg-white border border-zinc-200 rounded-md"
                  >
                    {(Object.keys(THIRD_TWIST_META) as ThirdTwistId[]).map((key) => (
                      <option key={key} value={key}>
                        {THIRD_TWIST_META[key].name}
                      </option>
                    ))}
                  </select>
                )}

                <label className="flex items-center justify-between text-xs text-zinc-700 cursor-pointer">
                  <span>Return to Depot</span>
                  <input
                    type="checkbox"
                    checked={config.returnToDepot}
                    onChange={(e) => onConfigPatch({ returnToDepot: e.target.checked })}
                    className="w-4 h-4 accent-[#1D4ED8] rounded"
                  />
                </label>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};

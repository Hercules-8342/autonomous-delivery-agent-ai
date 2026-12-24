import React from 'react';
import { AlertCircle, CheckCircle2, Play, XCircle } from 'lucide-react';
import { BaselineComparisonRow, FullExperimentSuite, LabConfig } from '../engine/types';
import { formatMembersStamp } from '../engine/prng';

interface ExperimentsViewProps {
  config: LabConfig;
  baselines: BaselineComparisonRow[] | null;
  experiments: FullExperimentSuite | null;
  isRunning: boolean;
  onRunBaselines: () => void;
  onRunExperiments: () => void;
}

export const ExperimentsView: React.FC<ExperimentsViewProps> = ({
  config,
  baselines,
  experiments,
  isRunning,
  onRunBaselines,
  onRunExperiments,
}) => {
  const maxMeanNodes = experiments
    ? Math.max(1, ...experiments.summaries.map((s) => s.nodesExpanded.mean + s.nodesExpanded.ci95))
    : 1;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-zinc-200">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">
            Test Results & Comparisons
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Runs all 6 algorithms on your city plus 20 extra maps, checks memory limits, and tests
            what makes our guide fast.
          </p>
        </div>

        <button
          type="button"
          onClick={onRunExperiments}
          disabled={isRunning}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
            experiments
              ? 'text-zinc-800 bg-white border border-zinc-200 hover:bg-zinc-50'
              : 'text-white bg-[#1D4ED8] hover:bg-[#1E40AF]'
          }`}
        >
          <Play className="w-3.5 h-3.5" aria-hidden="true" />
          <span>
            {isRunning
              ? 'Testing 21 Cities…'
              : experiments
              ? 'Re-run All 21 Cities'
              : 'Run 21-City Tests'}
          </span>
        </button>
      </div>

      {/* Part B.3 Baseline Comparison Table (moved here so all tables live together) */}
      <section className="bg-white border border-zinc-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-100 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-zinc-950">
              Custom Heuristic vs Baselines (Part B.3)
            </h2>
            <p className="text-xs text-zinc-500">
              Compares HK-TC against Farthest Stop, Scaled Manhattan, and UCS on your current city.
            </p>
          </div>
          <button
            type="button"
            onClick={onRunBaselines}
            className="px-3 py-1.5 text-xs font-medium text-zinc-800 bg-zinc-100 hover:bg-zinc-200 rounded-md transition-colors whitespace-nowrap"
          >
            Re-run Table
          </button>
        </div>

        {baselines ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50/70 font-semibold text-zinc-600">
                  <th className="py-2.5 px-5">Route Guide</th>
                  <th className="py-2.5 px-4 text-right">Total Cost</th>
                  <th className="py-2.5 px-4 text-right">Cells Checked</th>
                  <th className="py-2.5 px-4 text-right">Time (ms)</th>
                  <th className="py-2.5 px-5 text-right">Peak Memory</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 font-mono tabular-nums">
                {baselines.map((b) => (
                  <tr
                    key={b.heuristic}
                    className={b.heuristic === 'custom' ? 'bg-[#1D4ED8]/[0.04]' : ''}
                  >
                    <td className="py-2.5 px-5 font-sans font-medium text-zinc-900">
                      {b.label}
                    </td>
                    <td className="py-2.5 px-4 text-right text-zinc-900">
                      {b.solved ? b.cost.toFixed(2) : 'Hit Limit'}
                    </td>
                    <td className="py-2.5 px-4 text-right text-zinc-900">
                      {b.nodesExpanded.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-right text-zinc-700">
                      {b.runtimeMs.toFixed(1)}
                    </td>
                    <td className="py-2.5 px-5 text-right text-zinc-700">
                      {b.peakMemory.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-6 text-center text-xs text-zinc-400">
            Click Re-run Table to compare heuristics on your current map.
          </div>
        )}
      </section>

      {!experiments ? (
        <div className="bg-white border border-zinc-200 rounded-lg p-10 text-center space-y-3">
          <p className="text-sm font-medium text-zinc-800">
            Click &ldquo;Run 21-City Tests&rdquo; to generate all Part C tables and charts live.
          </p>
          <p className="text-xs text-zinc-500">
            Every result is stamped for {formatMembersStamp(config.members)}.
          </p>
        </div>
      ) : (
        <>
          {/* Table 1: 21 Cities Mean ± 95% CI */}
          <section className="bg-white border border-zinc-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-100 space-y-1">
              <h2 className="text-base font-semibold text-zinc-950">
                1. All Algorithms Across {experiments.scenarioCount} Cities (Average ± 95% CI)
              </h2>
              <div className="text-[11px] font-mono text-zinc-400 break-words">
                {experiments.stamp}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-zinc-200 bg-zinc-50/70 text-xs font-semibold text-zinc-600">
                    <th className="py-3 px-5">Method</th>
                    <th className="py-3 px-4 text-right">Solved</th>
                    <th className="py-3 px-4 text-right">Route Cost</th>
                    <th className="py-3 px-4 text-right">Cells Checked</th>
                    <th className="py-3 px-4 text-right">Time (ms)</th>
                    <th className="py-3 px-5 text-right">Peak Memory</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 font-mono text-xs tabular-nums">
                  {experiments.summaries.map((row) => (
                    <tr
                      key={row.algorithm}
                      className={row.algorithm === 'astar' ? 'bg-[#1D4ED8]/[0.04]' : ''}
                    >
                      <td className="py-3 px-5 font-sans font-medium text-zinc-900">
                        {row.label}
                      </td>
                      <td className="py-3 px-4 text-right text-zinc-700">
                        {row.solvedCount}/{row.totalScenarios}
                      </td>
                      <td className="py-3 px-4 text-right text-zinc-900">
                        {row.cost.n > 0
                          ? `${row.cost.mean.toFixed(2)} ± ${row.cost.ci95.toFixed(2)}`
                          : '—'}
                      </td>
                      <td className="py-3 px-4 text-right text-zinc-900">
                        {row.nodesExpanded.mean.toFixed(1)} ± {row.nodesExpanded.ci95.toFixed(1)}
                      </td>
                      <td className="py-3 px-4 text-right text-zinc-700">
                        {row.runtimeMs.mean.toFixed(2)} ± {row.runtimeMs.ci95.toFixed(2)}
                      </td>
                      <td className="py-3 px-5 text-right text-zinc-700">
                        {row.peakMemory.mean.toFixed(1)} ± {row.peakMemory.ci95.toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Chart: Cells Checked with 95% CI */}
          <section className="bg-white border border-zinc-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-zinc-950">
                2. Average Cells Checked (with 95% Confidence Range)
              </h2>
              <span className="text-xs text-zinc-500">Shorter bar = faster search</span>
            </div>

            <div className="w-full overflow-x-auto">
              <svg
                viewBox="0 0 720 225"
                className="w-full max-w-[780px] h-auto"
                role="img"
                aria-label="Horizontal bar chart of mean expanded nodes with 95 percent confidence intervals"
              >
                {experiments.summaries.map((s, idx) => {
                  const y = 16 + idx * 32;
                  const barStart = 128;
                  const maxBarW = 470;
                  const meanW = Math.max(2, (s.nodesExpanded.mean / maxMeanNodes) * maxBarW);
                  const lowX =
                    barStart +
                    (Math.max(0, s.nodesExpanded.mean - s.nodesExpanded.ci95) / maxMeanNodes) *
                      maxBarW;
                  const highX =
                    barStart +
                    (Math.min(maxMeanNodes, s.nodesExpanded.mean + s.nodesExpanded.ci95) /
                      maxMeanNodes) *
                      maxBarW;
                  const isAstar = s.algorithm === 'astar';

                  return (
                    <g key={s.algorithm}>
                      <text
                        x={barStart - 12}
                        y={y + 14}
                        textAnchor="end"
                        fontSize={12}
                        fontFamily="Plus Jakarta Sans, sans-serif"
                        fill="#18181B"
                        fontWeight={isAstar ? 600 : 400}
                      >
                        {s.label}
                      </text>
                      <rect
                        x={barStart}
                        y={y + 3}
                        width={meanW}
                        height={15}
                        rx={2}
                        fill={isAstar ? '#1D4ED8' : '#A1A1AA'}
                      />
                      <line
                        x1={lowX}
                        y1={y + 10.5}
                        x2={highX}
                        y2={y + 10.5}
                        stroke="#09090B"
                        strokeWidth={1.5}
                      />
                      <line
                        x1={lowX}
                        y1={y + 6.5}
                        x2={lowX}
                        y2={y + 14.5}
                        stroke="#09090B"
                        strokeWidth={1.5}
                      />
                      <line
                        x1={highX}
                        y1={y + 6.5}
                        x2={highX}
                        y2={y + 14.5}
                        stroke="#09090B"
                        strokeWidth={1.5}
                      />
                      <text
                        x={Math.max(barStart + meanW, highX) + 8}
                        y={y + 14}
                        fontSize={11}
                        fontFamily="IBM Plex Mono, monospace"
                        fill="#52525B"
                      >
                        {s.nodesExpanded.mean.toFixed(0)} ± {s.nodesExpanded.ci95.toFixed(0)}
                      </text>
                    </g>
                  );
                })}
                <line x1={128} y1={8} x2={128} y2={206} stroke="#E4E4E7" strokeWidth={1} />
              </svg>
            </div>
            <div className="text-[11px] font-mono text-zinc-400 pt-2 border-t border-zinc-100 break-words">
              {experiments.stamp} · FIGURE-NODES-CI95
            </div>
          </section>

          {/* Part B.4 + Part B.5 Side-by-Side */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-5 bg-white border border-zinc-200 rounded-lg p-5 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-zinc-950">
                  3. Why Over-Estimating Gives Worse Routes
                </h2>
                <p className="mt-1 text-xs text-zinc-500">
                  Compares our safe guide (1×) against a rushed 2.5× over-estimate (Part B.4).
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4 pt-2 border-t border-zinc-100">
                <div className="space-y-1">
                  <div className="text-xs text-zinc-500">Safe A* (Best Route)</div>
                  <div className="text-xl font-semibold font-mono tabular-nums text-emerald-700">
                    {experiments.inadmissibleCase.optimalCost.toFixed(2)}
                  </div>
                  <div className="text-xs font-mono text-zinc-500">
                    {experiments.inadmissibleCase.optimalNodes} checked
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="text-xs text-zinc-500">Rushed A* (2.5×)</div>
                  <div className="text-xl font-semibold font-mono tabular-nums text-red-700">
                    {experiments.inadmissibleCase.inadmissibleCost.toFixed(2)}
                  </div>
                  <div className="text-xs font-mono text-zinc-500">
                    {experiments.inadmissibleCase.inadmissibleNodes} checked
                  </div>
                </div>
              </div>

              <div className="text-xs text-zinc-700 bg-zinc-50 border border-zinc-200 rounded p-3 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  {experiments.inadmissibleCase.suboptimalFound
                    ? `Cost gap: +${experiments.inadmissibleCase.costDelta.toFixed(2)} (+${experiments.inadmissibleCase.gapPct}% more expensive) even though it finished faster.`
                    : 'Both found the same cost on this map; click New Map to test another seed.'}
                </span>
              </div>

              <div className="text-[11px] font-mono text-zinc-400 break-words leading-relaxed">
                {experiments.inadmissibleCase.stamp}
              </div>
            </section>

            <section className="lg:col-span-7 bg-white border border-zinc-200 rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-zinc-100">
                <h2 className="text-base font-semibold text-zinc-950">
                  4. Low-Memory Test: IDS vs A* (Part B.5)
                </h2>
                <p className="mt-0.5 text-xs text-zinc-500">
                  IDS uses tiny memory, so it still finishes when A* runs out of memory.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 bg-zinc-50/70 font-semibold text-zinc-600">
                      <th className="py-2.5 px-4">Memory Limit</th>
                      <th className="py-2.5 px-4">IDS Result</th>
                      <th className="py-2.5 px-4 text-right">IDS Peak</th>
                      <th className="py-2.5 px-4">A* Result</th>
                      <th className="py-2.5 px-4 text-right">A* Peak</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 font-mono tabular-nums">
                    {experiments.memoryComparison.map((m) => (
                      <tr key={m.memoryLimit}>
                        <td className="py-2.5 px-4 font-semibold text-zinc-900">
                          {m.memoryLimit} states
                        </td>
                        <td className="py-2.5 px-4 font-sans">
                          {m.idsFound ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              Solved ({m.idsCost.toFixed(1)})
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-red-700">
                              <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                              {m.idsReason.replace('_', ' ')}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right text-zinc-700">{m.idsPeakMemory}</td>
                        <td className="py-2.5 px-4 font-sans">
                          {m.astarFound ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              Solved ({m.astarCost.toFixed(1)})
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-red-700">
                              <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                              Out of memory
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right text-zinc-700">
                          {m.astarPeakMemory}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {/* Part C.4 Ablation Study */}
          <section className="bg-white border border-zinc-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-100">
              <h2 className="text-base font-semibold text-zinc-950">
                5. What Makes Our Guide Fast? (Part C.4 Ablation)
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                Turns off one feature of our custom guide at a time to show how much work each part
                saves.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 bg-zinc-50/70 font-semibold text-zinc-600">
                    <th className="py-2.5 px-5">Version</th>
                    <th className="py-2.5 px-4">What Is Included</th>
                    <th className="py-2.5 px-4 text-right">Route Cost</th>
                    <th className="py-2.5 px-4 text-right">Cells Checked</th>
                    <th className="py-2.5 px-4 text-right">Peak Memory</th>
                    <th className="py-2.5 px-5 text-right">Work Saved</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {experiments.ablation.map((row) => (
                    <tr
                      key={row.variant}
                      className={row.variant.startsWith('Custom Full') ? 'bg-[#1D4ED8]/[0.04]' : ''}
                    >
                      <td className="py-2.5 px-5 font-semibold text-zinc-900 whitespace-nowrap">
                        {row.variant}
                      </td>
                      <td className="py-2.5 px-4 text-zinc-600">{row.description}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-zinc-900">
                        {row.solved ? row.cost.toFixed(2) : 'Hit Limit'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-zinc-900">
                        {row.nodesExpanded.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-zinc-700">
                        {row.peakMemory.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-5 text-right font-mono tabular-nums font-semibold text-[#1D4ED8]">
                        {row.nodeReductionPct >= 0
                          ? `${row.nodeReductionPct}% less`
                          : `+${Math.abs(row.nodeReductionPct)}%`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
};

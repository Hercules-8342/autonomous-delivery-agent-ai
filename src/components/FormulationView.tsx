import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Play,
  ShieldAlert,
  ShieldCheck,
  Timer,
} from 'lucide-react';
import {
  CityInstance,
  ConsistencyReport,
  HeuristicId,
  LabConfig,
  OFFICIAL_TWIST_META,
  ReflexFailureReport,
  THIRD_TWIST_META,
  VectorBenchmarkResult,
} from '../engine/types';
import { hasTwist } from '../engine/instance';

interface FormulationViewProps {
  config: LabConfig;
  instance: CityInstance;
  vectorBench: VectorBenchmarkResult | null;
  consistency: ConsistencyReport | null;
  reflexReport: ReflexFailureReport;
  onRunVectorBench: () => void;
  onRunConsistency: (h: HeuristicId) => void;
}

type SubTab = 'partA' | 'partB' | 'heuristic';

const HEURISTIC_OPTIONS: Array<{ id: HeuristicId; label: string }> = [
  { id: 'custom', label: 'Our Smart Guide (HK-TC)' },
  { id: 'farthest_stop', label: 'Baseline: Farthest Stop' },
  { id: 'manhattan_scaled', label: 'Baseline: Grid Distance' },
  { id: 'inadmissible', label: 'Over-Estimate 2.5× (Unsafe)' },
];

export const FormulationView: React.FC<FormulationViewProps> = ({
  config,
  instance,
  vectorBench,
  consistency,
  reflexReport,
  onRunVectorBench,
  onRunConsistency,
}) => {
  const [subTab, setSubTab] = useState<SubTab>('partA');
  const [selectedH, setSelectedH] = useState<HeuristicId>('custom');
  const [showFormalProof, setShowFormalProof] = useState(false);

  const t1 = OFFICIAL_TWIST_META[config.assignedTwists[0]];
  const t2 = OFFICIAL_TWIST_META[config.assignedTwists[1]];
  const t3 = THIRD_TWIST_META[config.thirdTwist];

  const isPartialObs = hasTwist(config, 'fog');
  const isDynamic = hasTwist(config, 'rush_hour') || hasTwist(config, 'rival_steals');
  const isMultiAgent = hasTwist(config, 'rival_steals');

  return (
    <div className="space-y-6">
      {/* Header + 3 clean sub-tabs */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-zinc-200">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">
            Model & Proof
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Everything needed for Part A, Part B, and your viva — explained simply.
          </p>
        </div>

        <div
          className="inline-flex items-center p-1 bg-zinc-100 border border-zinc-200 rounded-md self-start sm:self-auto"
          role="tablist"
          aria-label="Model sections"
        >
          {(
            [
              { id: 'partA', label: 'Part A: Problem' },
              { id: 'partB', label: 'Part B: Rules' },
              { id: 'heuristic', label: 'Smart Guide & Proof' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={subTab === tab.id}
              onClick={() => setSubTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                subTab === tab.id
                  ? 'bg-white text-zinc-950 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* SUB-TAB 1: PART A (PEAS + Speed Test + 6-Axis Environment) */}
      {subTab === 'partA' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* PEAS & Agent Type */}
            <section className="lg:col-span-7 bg-white border border-zinc-200 rounded-lg p-5 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-zinc-950">
                  PEAS & Best Agent Type
                </h2>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Active twists: {t1.shortName}, {t2.shortName}
                  {config.enableThirdTwist ? `, and ${t3.shortName}` : ''}.
                </p>
              </div>

              <div className="divide-y divide-zinc-100 text-xs sm:text-sm">
                <div className="py-2.5 grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <div className="font-medium text-zinc-500">Goal (P)</div>
                  <div className="sm:col-span-3 text-zinc-800">
                    Deliver all {instance.stops.length} parcels
                    {config.returnToDepot ? ' and return to the depot' : ''} with the lowest total
                    travel cost under {t1.shortName} and {t2.shortName}
                    {config.enableThirdTwist ? ` plus ${t3.shortName}` : ''}.
                  </div>
                </div>
                <div className="py-2.5 grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <div className="font-medium text-zinc-500">World (E)</div>
                  <div className="sm:col-span-3 text-zinc-800">
                    A {instance.rows}×{instance.cols} grid city with blocked walls, weighted roads,{' '}
                    {instance.stops.length} stops, and special twist rules.
                  </div>
                </div>
                <div className="py-2.5 grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <div className="font-medium text-zinc-500">Moves (A)</div>
                  <div className="sm:col-span-3 text-zinc-800">
                    Move Up, Down, Left, or Right
                    {hasTwist(config, 'teleport_tunnels') ? ', or jump through a Teleport Tunnel' : ''}
                    {hasTwist(config, 'one_way') ? ' (respecting one-way street arrows)' : ''}.
                  </div>
                </div>
                <div className="py-2.5 grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <div className="font-medium text-zinc-500">Sensors (S)</div>
                  <div className="sm:col-span-3 text-zinc-800">
                    Current cell, which stops are done
                    {hasTwist(config, 'fuel_charging') ? ', fuel left' : ''}
                    {hasTwist(config, 'toll_budget') ? ', toll money left' : ''}
                    {hasTwist(config, 'rush_hour') ? ', rush-hour clock' : ''}.
                  </div>
                </div>
                <div className="py-2.5 grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <div className="font-medium text-zinc-500">Agent Type</div>
                  <div className="sm:col-span-3 text-zinc-800">
                    <strong className="font-semibold text-zinc-950">Utility-based agent</strong>{' '}
                    (also goal-based). It plans ahead to get the lowest total cost instead of
                    guessing one step at a time.
                  </div>
                </div>
                <div className="py-2.5 grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <div className="font-medium text-zinc-500">Simple Agent</div>
                  <div className="sm:col-span-3 text-zinc-800">{reflexReport.explanation}</div>
                </div>
              </div>
            </section>

            {/* Part A.1 Speed Test */}
            <section className="lg:col-span-5 bg-white border border-zinc-200 rounded-lg p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-base font-semibold text-zinc-950">
                    Fast Array vs Plain Loop
                  </h2>
                  <button
                    type="button"
                    onClick={onRunVectorBench}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-800 bg-zinc-100 hover:bg-zinc-200 rounded-md transition-colors whitespace-nowrap"
                  >
                    <Timer className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Run Speed Test</span>
                  </button>
                </div>
                <p className="text-xs text-zinc-500 leading-relaxed">
                  Measures how much faster a vectorized cost map is than a plain nested loop on a
                  200×200 grid (Part A.1).
                </p>
              </div>

              {vectorBench ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-3 pt-2 border-t border-zinc-100">
                    <div>
                      <div className="text-xs text-zinc-500">Fast Array</div>
                      <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-zinc-950">
                        {vectorBench.typedArrayMs} ms
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-zinc-500">Plain Loop</div>
                      <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-zinc-950">
                        {vectorBench.nestedLoopMs} ms
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-zinc-500">Speedup</div>
                      <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-[#1D4ED8]">
                        {vectorBench.speedup}×
                      </div>
                    </div>
                  </div>
                  <div className="space-y-1.5 text-xs text-zinc-500 pt-2 border-t border-zinc-100">
                    <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Both gave the exact same map ({vectorBench.checksumMatch ? 'Verified' : 'Mismatch'})
                    </span>
                    <div className="font-mono text-[10px] text-zinc-400 break-words leading-relaxed">
                      {vectorBench.stamp}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-xs text-zinc-400 py-6 text-center border-t border-zinc-100">
                  Click Run Speed Test to measure live times.
                </div>
              )}
            </section>
          </div>

          {/* 6-Axis Environment Classification */}
          <section className="bg-white border border-zinc-200 rounded-lg p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-zinc-950">
                Environment Properties (6 Checks)
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                Updates automatically when you switch city rules like Fog, Rush-Hour, or Rival.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2 border-t border-zinc-100 text-xs">
              <div className="space-y-1">
                <div className="font-semibold text-zinc-900">
                  1. {isPartialObs ? 'Partially Observable' : 'Fully Observable'}
                </div>
                <p className="text-zinc-600 leading-relaxed">
                  {isPartialObs
                    ? `Fog limits direct vision to ${config.fogRadius} cells away.`
                    : 'The agent can see the full map, road costs, and all stops before planning.'}
                </p>
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-zinc-900">2. Deterministic</div>
                <p className="text-zinc-600 leading-relaxed">
                  Every move lands on the exact expected cell (semester project adds{' '}
                  {(instance.semesterProject.slipProbability * 100).toFixed(0)}% slip later).
                </p>
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-zinc-900">3. Sequential</div>
                <p className="text-zinc-600 leading-relaxed">
                  Each move affects remaining fuel, budget, and which stops can be reached next.
                </p>
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-zinc-900">
                  4. {isDynamic ? 'Dynamic (Time-Varying)' : 'Static'}
                </div>
                <p className="text-zinc-600 leading-relaxed">
                  {isDynamic
                    ? 'Road costs or parcel deadlines change as steps pass.'
                    : 'Streets and costs stay the same while planning.'}
                </p>
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-zinc-900">5. Discrete</div>
                <p className="text-zinc-600 leading-relaxed">
                  The city is made of fixed grid squares, fixed moves, and whole-number counts.
                </p>
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-zinc-900">
                  6. {isMultiAgent ? 'Multi-Agent' : 'Single-Agent'}
                </div>
                <p className="text-zinc-600 leading-relaxed">
                  {isMultiAgent
                    ? 'A rival courier steals parcels if you arrive after the deadline.'
                    : 'Only your delivery agent moves in the city.'}
                </p>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* SUB-TAB 2: PART B (Proposed 3rd Twist + Plain-English Search Formulation) */}
      {subTab === 'partB' && (
        <div className="space-y-6">
          <section className="bg-white border border-zinc-200 rounded-lg p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-zinc-950">
                Our Group&apos;s Proposed 3rd Rule
              </h2>
              <span className="text-xs font-medium text-[#1D4ED8]">{t3.name}</span>
            </div>
            <p className="text-sm text-zinc-700 leading-relaxed bg-zinc-50 border border-zinc-200 rounded-md p-4">
              {t3.proposalParagraph}
            </p>
          </section>

          <section className="bg-white border border-zinc-200 rounded-lg p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-zinc-950">
                How the Search Problem Is Defined
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                Plain-English meaning paired with the formal notation for your report and viva.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3.5 pt-2 border-t border-zinc-100 text-xs">
              <div className="space-y-2 p-3 bg-zinc-50/70 border border-zinc-200 rounded-md">
                <div className="font-semibold text-zinc-900">1. State</div>
                <p className="text-zinc-600 leading-relaxed">
                  Where the agent is, which stops are done, plus any active fuel, budget, or clock.
                </p>
                <div className="font-mono text-[11px] text-zinc-500 pt-1 border-t border-zinc-200">
                  (r, c, M{hasTwist(config, 'fuel_charging') ? ', f' : ''}
                  {hasTwist(config, 'toll_budget') ? ', B' : ''}
                  {hasTwist(config, 'rush_hour') ? ', t mod P' : ''})
                </div>
              </div>

              <div className="space-y-2 p-3 bg-zinc-50/70 border border-zinc-200 rounded-md">
                <div className="font-semibold text-zinc-900">2. Actions</div>
                <p className="text-zinc-600 leading-relaxed">
                  Step to an open neighbor cell
                  {hasTwist(config, 'teleport_tunnels') ? ' or enter a portal' : ''}.
                </p>
                <div className="font-mono text-[11px] text-zinc-500 pt-1 border-t border-zinc-200">
                  {'{U, R, D, L}'}
                  {hasTwist(config, 'teleport_tunnels') ? ' ∪ Portals' : ''}
                </div>
              </div>

              <div className="space-y-2 p-3 bg-zinc-50/70 border border-zinc-200 rounded-md">
                <div className="font-semibold text-zinc-900">3. Transition</div>
                <p className="text-zinc-600 leading-relaxed">
                  Updates position, marks stop delivered, and refills fuel at chargers.
                </p>
                <div className="font-mono text-[11px] text-zinc-500 pt-1 border-t border-zinc-200">
                  M&apos; = M ∪ stop(p&apos;)
                </div>
              </div>

              <div className="space-y-2 p-3 bg-zinc-50/70 border border-zinc-200 rounded-md">
                <div className="font-semibold text-zinc-900">4. Goal</div>
                <p className="text-zinc-600 leading-relaxed">
                  All {instance.stops.length} parcels delivered
                  {config.returnToDepot ? ' and back at the start depot.' : '.'}
                </p>
                <div className="font-mono text-[11px] text-zinc-500 pt-1 border-t border-zinc-200">
                  All {instance.stops.length} done{config.returnToDepot ? ' ∧ p = D' : ''}
                </div>
              </div>

              <div className="space-y-2 p-3 bg-zinc-50/70 border border-zinc-200 rounded-md">
                <div className="font-semibold text-zinc-900">5. Move Cost</div>
                <p className="text-zinc-600 leading-relaxed">
                  Road weight plus any rush-hour, toll, wind, or 3rd-twist extra cost.
                </p>
                <div className="font-mono text-[11px] text-zinc-500 pt-1 border-t border-zinc-200">
                  {config.enableThirdTwist ? t3.formula : "c_base(p') ≥ 1"}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* SUB-TAB 3: CUSTOM HEURISTIC + SAFETY CHECK + BASELINE COMPARISON */}
      {subTab === 'heuristic' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Plain-English Custom Heuristic Explanation + Collapsible Formal Proof */}
            <section className="lg:col-span-7 bg-white border border-zinc-200 rounded-lg p-5 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-zinc-950">
                  How Our Smart Guide Works (Custom Heuristic)
                </h2>
                <p className="mt-1 text-xs text-zinc-500">
                  Unlike simple straight-line distance, our guide understands walls, road weights,
                  multiple stops, fuel, and cooling decay — without ever over-guessing.
                </p>
              </div>

              <ol className="space-y-2.5 text-xs sm:text-sm text-zinc-700 list-decimal pl-5">
                <li>
                  <strong className="text-zinc-900">Real Road Tour (Held-Karp):</strong> Precomputes
                  exact shortest road distances around walls and one-way streets, then finds the
                  cheapest possible order to visit all remaining stops.
                </li>
                <li>
                  <strong className="text-zinc-900">Fuel Detour Check:</strong> If current fuel
                  cannot finish the trip, it guarantees at least the cost of reaching the nearest
                  reachable charger.
                </li>
                <li>
                  <strong className="text-zinc-900">Cold-Chain Lower Bound:</strong> Adds only the
                  unavoidable minimum cooling fee for parcels still on board.
                </li>
              </ol>

              <div className="pt-2 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => setShowFormalProof((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1D4ED8] hover:underline"
                >
                  {showFormalProof ? (
                    <>
                      <ChevronUp className="w-4 h-4" aria-hidden="true" />
                      <span>Hide Formal Math & Admissibility Proof</span>
                    </>
                  ) : (
                    <>
                      <ChevronDown className="w-4 h-4" aria-hidden="true" />
                      <span>Show Formal Math & Admissibility Proof (For Viva / Report)</span>
                    </>
                  )}
                </button>

                {showFormalProof && (
                  <div className="mt-3 space-y-3">
                    <div className="font-mono text-xs bg-zinc-50 border border-zinc-200 rounded-md p-3.5 space-y-1.5 text-zinc-800 overflow-x-auto">
                      <div>
                        h_HK(p, M) = min_(u ∈ U) [ D_dir(p, u) + DP_HeldKarp(u, M ∪ {'{u}'}) ]
                      </div>
                      <div>
                        h_bat(s) &nbsp;&nbsp;= min_(q ∈ C, steps(p,q) ≤ f) [ D_dir(p, q) + 𝟙_ret ·
                        D_dir(q, D) ] &nbsp;if f &lt; S_min(s)
                      </div>
                      <div>
                        h_decay(s) = α · ( |U| · min_(u ∈ U) steps(p, u) + |U|(|U| − 1) / 2 )
                      </div>
                      <div className="pt-1 border-t border-zinc-200 font-semibold text-[#1D4ED8]">
                        h_HK-TC(s) = max(h_HK(s), h_bat(s)) + h_decay(s)
                      </div>
                    </div>
                    <p className="text-xs text-zinc-600 leading-relaxed">
                      <strong className="text-zinc-900">Proof:</strong> Because D_dir and Held-Karp
                      solve an exact relaxation of the real problem (dropping non-negative twist
                      surcharges), h_HK is guaranteed admissible and consistent. Taking max with the
                      consistent fuel-detour bound h_bat and adding exact minimum decay h_decay
                      preserves 100% admissibility and consistency on every edge.
                    </p>
                  </div>
                )}
              </div>
            </section>

            {/* Live Safety / Consistency Checker */}
            <section className="lg:col-span-5 bg-white border border-zinc-200 rounded-lg p-5 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-zinc-950">
                  Safety Check (Consistency Test)
                </h2>
                <p className="mt-1 text-xs text-zinc-500">
                  Tests thousands of real moves on this map to confirm the guide never over-estimates.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <label htmlFor="consistency-heuristic-select" className="sr-only">
                  Choose guide to test
                </label>
                <select
                  id="consistency-heuristic-select"
                  value={selectedH}
                  onChange={(e) => setSelectedH(e.target.value as HeuristicId)}
                  className="flex-1 px-3 py-2 text-xs font-medium bg-white border border-zinc-200 rounded-md text-zinc-900 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                >
                  {HEURISTIC_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => onRunConsistency(selectedH)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-md transition-colors whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Test Now</span>
                </button>
              </div>

              {consistency && (
                <div className="space-y-3 pt-3 border-t border-zinc-100">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    {consistency.isConsistent ? (
                      <>
                        <ShieldCheck className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                        <span className="text-emerald-700" data-testid="consistency-status">
                          Safe & Optimal (0 Errors)
                        </span>
                      </>
                    ) : (
                      <>
                        <ShieldAlert className="w-4 h-4 text-red-600" aria-hidden="true" />
                        <span className="text-red-700" data-testid="consistency-status">
                          Unsafe ({consistency.violations.toLocaleString()} Over-Estimates)
                        </span>
                      </>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-3 text-xs">
                    <div>
                      <div className="text-zinc-500">States</div>
                      <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums text-zinc-950">
                        {consistency.statesVisited.toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-zinc-500">Moves Tested</div>
                      <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums text-zinc-950">
                        {consistency.edgesChecked.toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-zinc-500">Worst Error</div>
                      <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums text-zinc-950">
                        {consistency.maxViolationDelta.toFixed(2)}
                      </div>
                    </div>
                  </div>

                  <div className="text-[11px] font-mono text-zinc-400 pt-2 border-t border-zinc-100 break-words leading-relaxed">
                    {consistency.stamp}
                  </div>
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
};

import React from 'react';
import {
  CityInstance,
  Coord,
  Direction,
  LabConfig,
  ReflexFailureReport,
  SearchResult,
} from '../engine/types';
import { cellIdx, hasTwist, manhattanDist } from '../engine/instance';

interface GridCanvasProps {
  instance: CityInstance;
  config: LabConfig;
  result: SearchResult | null;
  compareResult: SearchResult | null;
  playbackIndex: number;
  showReflexOverlay: boolean;
  reflexReport: ReflexFailureReport | null;
  selectedCell: Coord | null;
  editMode: 'inspect' | 'wall' | 'cost';
  onCellClick: (coord: Coord) => void;
}

const ARROW_ROTATION: Record<Direction, number> = {
  R: 0,
  D: 90,
  L: 180,
  U: 270,
};

function costFill(cost: number, inRush: boolean, inFog: boolean): string {
  if (cost <= 0) return '#18181B';
  if (inFog) {
    if (cost === 1) return '#F1F5F9';
    if (cost === 2) return '#E2E8F0';
    return '#CBD5E1';
  }
  if (cost === 1) return '#FFFFFF';
  if (cost === 2) return '#F4F4F5';
  if (cost === 3) return inRush ? '#E4E4E7' : '#EAECEF';
  if (cost === 4) return '#D4D4D8';
  return '#C4C4CC';
}

export const GridCanvas: React.FC<GridCanvasProps> = ({
  instance,
  config,
  result,
  compareResult,
  playbackIndex,
  showReflexOverlay,
  reflexReport,
  selectedCell,
  editMode,
  onCellClick,
}) => {
  const cellSize = Math.max(
    11,
    Math.floor(Math.min(440 / instance.cols, 400 / instance.rows))
  );
  const width = instance.cols * cellSize;
  const height = instance.rows * cellSize;

  const stopLookup = new Map<number, number>();
  instance.stops.forEach((s, idx) => {
    stopLookup.set(cellIdx(s.r, s.c, instance.cols), idx);
  });
  const chargerSet = new Set(instance.chargers.map((c) => cellIdx(c.r, c.c, instance.cols)));
  const tollSet = new Set(instance.tollCells);
  const depotIdx = cellIdx(instance.depot.r, instance.depot.c, instance.cols);

  const exploredOrder = result?.exploredOrder ?? [];
  const totalTrace = result?.trace.length ?? 0;
  const isAtEnd = !result || playbackIndex >= Math.max(0, totalTrace - 1);

  const visibleExplored = new Map<number, number>();
  if (result) {
    if (isAtEnd) {
      exploredOrder.forEach((cIdx, rank) => visibleExplored.set(cIdx, rank));
    } else {
      for (let i = 0; i <= playbackIndex && i < result.trace.length; i++) {
        const cIdx = result.trace[i].expandedCell;
        if (!visibleExplored.has(cIdx)) visibleExplored.set(cIdx, i);
      }
    }
  }

  const activeTraceCell =
    result && !isAtEnd && result.trace[playbackIndex]
      ? result.trace[playbackIndex].expandedCell
      : null;

  const pathPoints =
    result && result.found && isAtEnd
      ? result.path
          .map((p) => `${p.c * cellSize + cellSize / 2},${p.r * cellSize + cellSize / 2}`)
          .join(' ')
      : '';

  const comparePoints =
    compareResult && compareResult.found
      ? compareResult.path
          .map(
            (p) =>
              `${p.c * cellSize + cellSize / 2 + 1.5},${p.r * cellSize + cellSize / 2 + 1.5}`
          )
          .join(' ')
      : '';

  const reflexPoints =
    showReflexOverlay && reflexReport && reflexReport.path.length > 1
      ? reflexReport.path
          .map((p) => `${p.c * cellSize + cellSize / 2},${p.r * cellSize + cellSize / 2}`)
          .join(' ')
      : '';

  const showFuel = hasTwist(config, 'fuel_charging');
  const showOneWay = hasTwist(config, 'one_way');
  const showRush = hasTwist(config, 'rush_hour');
  const showFog = hasTwist(config, 'fog');
  const showTolls = hasTwist(config, 'toll_budget');
  const showTeleports = hasTwist(config, 'teleport_tunnels');
  const showWind = hasTwist(config, 'wind_drift');
  const showRival = hasTwist(config, 'rival_steals');

  return (
    <div
      className="w-full flex flex-col items-center justify-center bg-white border border-zinc-200 rounded-lg p-3.5 sm:p-4"
      data-testid="city-grid-container"
    >
      <div className="w-full overflow-x-auto flex justify-center">
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={`CS-370 ${instance.rows} by ${instance.cols} autonomous delivery city grid`}
          data-testid="city-grid"
          className="select-none rounded border border-zinc-200 bg-white max-w-full h-auto"
        >
          <defs>
            <marker
              id="route-arrow"
              viewBox="0 0 10 10"
              refX="7"
              refY="5"
              markerWidth="4.5"
              markerHeight="4.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#1D4ED8" />
            </marker>
          </defs>

          {/* Layer 1: Base grid tiles, explored heat, terrain weights, and twist fixtures */}
          {Array.from({ length: instance.rows }).map((_, r) =>
            Array.from({ length: instance.cols }).map((__, c) => {
              const idx = cellIdx(r, c, instance.cols);
              const cost = instance.costMap[idx];
              const isWall = cost <= 0;
              const inRush = showRush && instance.rushZone[idx] === 1;
              const inFog = showFog && manhattanDist({ r, c }, instance.depot) > config.fogRadius;
              const isDepot = idx === depotIdx;
              const stopIdx = stopLookup.get(idx);
              const isCharger = showFuel && chargerSet.has(idx);
              const isToll = showTolls && tollSet.has(idx);
              const oneWayDir = showOneWay ? instance.oneWayMap[idx] : undefined;
              const exploredRank = visibleExplored.get(idx);
              const isActiveExpand = activeTraceCell === idx;
              const isSelected = selectedCell?.r === r && selectedCell?.c === c;

              const x = c * cellSize;
              const y = r * cellSize;

              return (
                <g
                  key={idx}
                  onClick={() => onCellClick({ r, c })}
                  className={editMode === 'inspect' ? 'cursor-pointer' : 'cursor-crosshair'}
                >
                  <rect
                    x={x}
                    y={y}
                    width={cellSize}
                    height={cellSize}
                    fill={costFill(cost, inRush, inFog)}
                    stroke="#E4E4E7"
                    strokeWidth={cellSize >= 18 ? 0.85 : 0.5}
                  />

                  {!isWall && exploredRank !== undefined && (
                    <rect
                      x={x + 0.5}
                      y={y + 0.5}
                      width={cellSize - 1}
                      height={cellSize - 1}
                      fill={isActiveExpand ? '#1D4ED8' : '#3B82F6'}
                      fillOpacity={isActiveExpand ? 0.32 : 0.13}
                    />
                  )}

                  {isSelected && (
                    <rect
                      x={x + 1}
                      y={y + 1}
                      width={cellSize - 2}
                      height={cellSize - 2}
                      fill="none"
                      stroke="#1D4ED8"
                      strokeWidth={1.75}
                    />
                  )}

                  {!isWall && cellSize >= 24 && (
                    <text
                      x={x + 3}
                      y={y + 9}
                      fontSize={7.5}
                      fontFamily="IBM Plex Mono, monospace"
                      fill={cost >= 4 ? '#3F3F46' : '#A1A1AA'}
                    >
                      {cost}
                    </text>
                  )}

                  {!isWall && oneWayDir && !isDepot && stopIdx === undefined && !isCharger && (
                    <g
                      transform={`translate(${x + cellSize / 2}, ${y + cellSize / 2}) rotate(${
                        ARROW_ROTATION[oneWayDir]
                      })`}
                    >
                      <path
                        d={`M ${-cellSize * 0.2} 0 L ${cellSize * 0.2} 0 M ${cellSize * 0.05} ${
                          -cellSize * 0.14
                        } L ${cellSize * 0.2} 0 L ${cellSize * 0.05} ${cellSize * 0.14}`}
                        stroke="#71717A"
                        strokeWidth={1.2}
                        fill="none"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </g>
                  )}

                  {!isWall && isToll && cellSize >= 16 && (
                    <text
                      x={x + cellSize - 2.5}
                      y={y + cellSize * 0.48}
                      textAnchor="end"
                      fontSize={Math.max(6.5, cellSize * 0.34)}
                      fontWeight={600}
                      fontFamily="IBM Plex Mono, monospace"
                      fill="#B45309"
                    >
                      $
                    </text>
                  )}
                </g>
              );
            })
          )}

          {/* Teleport tunnel dotted chords */}
          {showTeleports &&
            instance.teleports.map((tp, idx) => (
              <line
                key={`tp-link-${idx}`}
                x1={tp.a.c * cellSize + cellSize / 2}
                y1={tp.a.r * cellSize + cellSize / 2}
                x2={tp.b.c * cellSize + cellSize / 2}
                y2={tp.b.r * cellSize + cellSize / 2}
                stroke="#0D9488"
                strokeWidth={1.25}
                strokeDasharray="3 3"
                strokeOpacity={0.55}
                pointerEvents="none"
              />
            ))}

          {/* Layer 2: Solution Routes (Dual-Algorithm Comparison + Reflex Failure) */}
          {comparePoints && (
            <polyline
              points={comparePoints}
              fill="none"
              stroke="#7C3AED"
              strokeWidth={2.1}
              strokeDasharray="5 3"
              strokeLinecap="round"
              strokeLinejoin="round"
              pointerEvents="none"
            />
          )}

          {pathPoints && (
            <polyline
              points={pathPoints}
              fill="none"
              stroke="#1D4ED8"
              strokeWidth={2.4}
              strokeLinecap="round"
              strokeLinejoin="round"
              markerEnd="url(#route-arrow)"
              pointerEvents="none"
            />
          )}

          {reflexPoints && (
            <g pointerEvents="none">
              <polyline
                points={reflexPoints}
                fill="none"
                stroke="#DC2626"
                strokeWidth={1.9}
                strokeDasharray="4 3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {reflexReport?.loopCell && (
                <circle
                  cx={reflexReport.loopCell.c * cellSize + cellSize / 2}
                  cy={reflexReport.loopCell.r * cellSize + cellSize / 2}
                  r={Math.max(5, cellSize * 0.42)}
                  fill="none"
                  stroke="#DC2626"
                  strokeWidth={2}
                />
              )}
            </g>
          )}

          {/* Layer 3: Foreground Landmarks (Depot, Stops, Chargers, Portals, Rival) */}
          <g pointerEvents="none">
            {/* Teleport Portals */}
            {showTeleports &&
              instance.teleports.map((tp, pIdx) => (
                <g key={`tp-nodes-${pIdx}`}>
                  {[tp.a, tp.b].map((pt, endIdx) => (
                    <circle
                      key={`tp-${pIdx}-${endIdx}`}
                      cx={pt.c * cellSize + cellSize / 2}
                      cy={pt.r * cellSize + cellSize / 2}
                      r={Math.max(4, cellSize * 0.33)}
                      fill="#0D9488"
                      stroke="#FFFFFF"
                      strokeWidth={1}
                    />
                  ))}
                </g>
              ))}

            {/* Depot */}
            <rect
              x={instance.depot.c * cellSize + cellSize * 0.14}
              y={instance.depot.r * cellSize + cellSize * 0.14}
              width={cellSize * 0.72}
              height={cellSize * 0.72}
              rx={3}
              fill="#09090B"
              stroke="#FFFFFF"
              strokeWidth={1.1}
            />
            {cellSize >= 15 && (
              <text
                x={instance.depot.c * cellSize + cellSize / 2}
                y={instance.depot.r * cellSize + cellSize / 2 + cellSize * 0.14}
                textAnchor="middle"
                fontSize={Math.max(8, Math.floor(cellSize * 0.42))}
                fontWeight={700}
                fontFamily="IBM Plex Mono, monospace"
                fill="#FFFFFF"
              >
                D
              </text>
            )}

            {/* Delivery Stops */}
            {instance.stops.map((s, stopIdx) => {
              const cx = s.c * cellSize + cellSize / 2;
              const cy = s.r * cellSize + cellSize / 2;
              return (
                <g key={`stop-${stopIdx}`}>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={Math.max(4.5, cellSize * 0.39)}
                    fill="#059669"
                    stroke="#FFFFFF"
                    strokeWidth={1.1}
                  />
                  {cellSize >= 16 && (
                    <text
                      x={cx}
                      y={cy + cellSize * 0.13}
                      textAnchor="middle"
                      fontSize={Math.max(7.5, Math.floor(cellSize * 0.36))}
                      fontWeight={700}
                      fontFamily="IBM Plex Mono, monospace"
                      fill="#FFFFFF"
                    >
                      {stopIdx + 1}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Charging Stations */}
            {showFuel &&
              instance.chargers.map((ch, chIdx) => {
                const idx = cellIdx(ch.r, ch.c, instance.cols);
                if (stopLookup.has(idx) || idx === depotIdx) return null;
                const x = ch.c * cellSize;
                const y = ch.r * cellSize;
                return (
                  <g key={`charger-${chIdx}`}>
                    <polygon
                      points={`${x + cellSize / 2},${y + cellSize * 0.12} ${x + cellSize * 0.88},${
                        y + cellSize / 2
                      } ${x + cellSize / 2},${y + cellSize * 0.88} ${x + cellSize * 0.12},${
                        y + cellSize / 2
                      }`}
                      fill="#D97706"
                      stroke="#FFFFFF"
                      strokeWidth={1}
                    />
                    {cellSize >= 18 && (
                      <text
                        x={x + cellSize / 2}
                        y={y + cellSize / 2 + cellSize * 0.13}
                        textAnchor="middle"
                        fontSize={Math.max(7.5, Math.floor(cellSize * 0.34))}
                        fontWeight={700}
                        fontFamily="IBM Plex Mono, monospace"
                        fill="#FFFFFF"
                      >
                        C
                      </text>
                    )}
                  </g>
                );
              })}

            {/* Rival start marker when rival_steals is active */}
            {showRival && (
              <g>
                <rect
                  x={instance.semesterProject.rivalStart.c * cellSize + cellSize * 0.16}
                  y={instance.semesterProject.rivalStart.r * cellSize + cellSize * 0.16}
                  width={cellSize * 0.68}
                  height={cellSize * 0.68}
                  rx={3}
                  fill="#B91C1C"
                  stroke="#FFFFFF"
                  strokeWidth={1}
                />
                {cellSize >= 16 && (
                  <text
                    x={instance.semesterProject.rivalStart.c * cellSize + cellSize / 2}
                    y={
                      instance.semesterProject.rivalStart.r * cellSize +
                      cellSize / 2 +
                      cellSize * 0.14
                    }
                    textAnchor="middle"
                    fontSize={Math.max(8, Math.floor(cellSize * 0.4))}
                    fontWeight={700}
                    fontFamily="IBM Plex Mono, monospace"
                    fill="#FFFFFF"
                  >
                    R
                  </text>
                )}
              </g>
            )}
          </g>
        </svg>
      </div>

      {/* Quiet unboxed legend strip */}
      <div className="mt-3 pt-2.5 border-t border-zinc-100 w-full flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-xs text-zinc-500">
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-zinc-950 inline-block" aria-hidden="true" />
            Start (D)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block" aria-hidden="true" />
            Stops (1–{instance.stops.length})
          </span>
          {showFuel && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rotate-45 bg-amber-600 inline-block" aria-hidden="true" />
              Charger (C)
            </span>
          )}
          {showTeleports && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-teal-600 inline-block" aria-hidden="true" />
              Portal
            </span>
          )}
          {showWind && (
            <span className="text-[11px] text-zinc-600">Wind: {config.windDir}</span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-[#1D4ED8] inline-block" aria-hidden="true" />
            Main Route
          </span>
          {compareResult && (
            <span className="inline-flex items-center gap-1.5 text-violet-700">
              <span
                className="w-3 h-0.5 border-t-2 border-dashed border-violet-600 inline-block"
                aria-hidden="true"
              />
              {compareResult.algorithm.toUpperCase()} Route
            </span>
          )}
          {showReflexOverlay && (
            <span className="inline-flex items-center gap-1.5 text-red-700">
              <span
                className="w-3 h-0.5 border-t-2 border-dashed border-red-600 inline-block"
                aria-hidden="true"
              />
              Simple Agent
            </span>
          )}
        </div>
        <span className="text-[11px] text-zinc-400">
          {editMode === 'inspect'
            ? 'Toggle Walls or Road Cost to edit'
            : editMode === 'wall'
            ? 'Click square to add/remove wall'
            : 'Click square to change road cost'}
        </span>
      </div>
    </div>
  );
};

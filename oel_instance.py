"""
Deterministic city instance generator, Part A.1 NumPy vectorised benchmark,
and Part A.4 simple reflex agent failure simulator for CS-370 OEL.
"""
from __future__ import annotations

from collections import deque
from dataclasses import dataclass
import math
import time
from typing import Dict, List, Optional, Tuple

import numpy as np

from config import CONFIG, OELConfig, has_twist, stamp

Coord = Tuple[int, int]  # (row, col)
DIRS: Tuple[Tuple[str, int, int, int], ...] = (
    ("U", 0, -1, 0),
    ("R", 1, 0, 1),
    ("D", 2, 1, 0),
    ("L", 3, 0, -1),
)
OPPOSITE_DIR = {"U": "D", "D": "U", "L": "R", "R": "L"}


@dataclass
class TeleportPair:
    a: Coord
    b: Coord
    cost: float = 2.0


@dataclass
class CityInstance:
    seed: int
    rows: int
    cols: int
    cost_map: np.ndarray  # float64 (rows, cols); 0 = wall, >= 1 = terrain cost
    rush_zone: np.ndarray  # uint8 (rows, cols); 1 = arterial rush-hour cell
    elevation: np.ndarray  # uint8 (rows, cols); 0..3
    depot: Coord
    stops: List[Coord]
    chargers: List[Coord]
    one_way_map: Dict[Coord, str]
    toll_cells: set[Coord]
    teleports: List[TeleportPair]
    rival_deadlines: List[int]
    rival_start: Coord
    rival_speed: float
    slip_probability: float
    min_step_cost: float


def manhattan(a: Coord, b: Coord) -> int:
    return abs(a[0] - b[0]) + abs(a[1] - b[1])


def get_grid_moves(
    instance: CityInstance, config: OELConfig, r: int, c: int
) -> List[Tuple[Coord, int, float]]:
    """Returns list of (next_coord, dir_idx, base_move_cost)."""
    moves: List[Tuple[Coord, int, float]] = []
    forced_dir = instance.one_way_map.get((r, c)) if has_twist(config, "one_way") else None
    wind_active = has_twist(config, "wind_drift")
    upwind = OPPOSITE_DIR[config.wind_dir]

    for d_name, d_idx, dr, dc in DIRS:
        if forced_dir and d_name != forced_dir:
            continue
        nr, nc = r + dr, c + dc
        if not (0 <= nr < instance.rows and 0 <= nc < instance.cols):
            continue
        cell_cost = float(instance.cost_map[nr, nc])
        if cell_cost <= 0:
            continue
        move_cost = cell_cost + (config.wind_penalty if wind_active and d_name == upwind else 0.0)
        moves.append(((nr, nc), d_idx, move_cost))

    if has_twist(config, "teleport_tunnels"):
        for tp in instance.teleports:
            if (r, c) == tp.a:
                moves.append((tp.b, 4, tp.cost))
            elif (r, c) == tp.b:
                moves.append((tp.a, 4, tp.cost))

    return moves


def _bfs_steps(instance: CityInstance, config: OELConfig, start: Coord) -> np.ndarray:
    dist = np.full((instance.rows, instance.cols), -1, dtype=np.int32)
    dist[start[0], start[1]] = 0
    q = deque([start])
    while q:
        r, c = q.popleft()
        for (nr, nc), _, _ in get_grid_moves(instance, config, r, c):
            if dist[nr, nc] == -1:
                dist[nr, nc] = dist[r, c] + 1
                q.append((nr, nc))
    return dist


def generate_city_instance(
    config: OELConfig = CONFIG, seed_override: Optional[int] = None
) -> CityInstance:
    """Deterministically builds a solvable CS-370 city instance using NumPy."""
    base_seed = config.seed if seed_override is None else seed_override
    rows = max(5, min(40, int(config.rows)))
    cols = max(5, min(40, int(config.cols)))

    for attempt in range(25):
        rng = np.random.default_rng(base_seed + attempt * 7919)

        depot: Coord = (
            int(rng.integers(0, max(2, rows // 6))),
            int(rng.integers(0, max(2, cols // 6))),
        )

        # Vectorised cost map, rush-hour zone, and elevation construction
        rr, cc = np.indices((rows, cols))
        center_r, center_c = rows // 2, cols // 2
        zone_radius = max(2.2, min(rows, cols) * 0.28)
        rush_zone = (np.hypot(rr - center_r, cc - center_c) <= zone_radius).astype(np.uint8)

        wall_mask = rng.random((rows, cols)) < config.obstacle_ratio
        wall_mask[depot[0], depot[1]] = False

        base_terrain = rng.integers(1, 4, size=(rows, cols)).astype(np.float64)
        cost_map = np.where(wall_mask, 0.0, base_terrain + rush_zone.astype(np.float64))
        cost_map[depot[0], depot[1]] = 1.0

        elevation = np.where(
            wall_mask,
            0,
            np.minimum(3, (rr + cc) // max(3, (rows + cols) // 4)),
        ).astype(np.uint8)

        open_cells: List[Coord] = [
            (int(r), int(c))
            for r, c in np.argwhere(cost_map > 0)
            if (int(r), int(c)) != depot
        ]
        rng.shuffle(open_cells)

        target_stops = max(1, min(6, config.num_stops))
        min_spacing = max(2, int(min(rows, cols) / 3.4))
        stops: List[Coord] = []
        for cand in open_cells:
            if len(stops) >= target_stops:
                break
            if manhattan(cand, depot) >= min_spacing and all(
                manhattan(cand, s) >= min_spacing for s in stops
            ):
                stops.append(cand)
        for cand in open_cells:
            if len(stops) >= target_stops:
                break
            if cand not in stops:
                stops.append(cand)

        used = {depot, *stops}
        charger_pool = [p for p in open_cells if p not in used]
        chargers: List[Coord] = []
        target_chargers = max(1, min(5, config.num_chargers))
        ch_spacing = max(3, int(min(rows, cols) / 3.2))
        for cand in charger_pool:
            if len(chargers) >= target_chargers:
                break
            if manhattan(cand, depot) >= 3 and all(
                manhattan(cand, ch) >= ch_spacing for ch in chargers
            ):
                chargers.append(cand)
                used.add(cand)
        for cand in charger_pool:
            if len(chargers) >= target_chargers:
                break
            if cand not in used:
                chargers.append(cand)
                used.add(cand)

        one_way_map: Dict[Coord, str] = {}
        for r in range(1, rows - 1):
            for c in range(1, cols - 1):
                if cost_map[r, c] <= 0 or (r, c) in used:
                    continue
                if rng.random() < 0.10:
                    valid_dirs = [
                        d_name
                        for d_name, _, dr, dc in DIRS
                        if cost_map[r + dr, c + dc] > 0
                    ]
                    if valid_dirs:
                        one_way_map[(r, c)] = valid_dirs[int(rng.integers(0, len(valid_dirs)))]

        toll_cells: set[Coord] = set()
        for r in range(rows):
            for c in range(cols):
                if cost_map[r, c] > 0 and (r, c) not in used and rng.random() < 0.09:
                    toll_cells.add((r, c))

        portal_pool = [p for p in open_cells if p not in used]
        teleports: List[TeleportPair] = []
        for _ in range(2):
            if len(portal_pool) < 2:
                break
            a = portal_pool.pop(0)
            far_idx = next(
                (i for i, b in enumerate(portal_pool) if manhattan(a, b) >= int((rows + cols) * 0.45)),
                None,
            )
            if far_idx is not None:
                b = portal_pool.pop(far_idx)
                teleports.append(TeleportPair(a=a, b=b, cost=2.0))
                used.add(a)
                used.add(b)

        rival_deadlines = [max(8, manhattan(depot, s) + 10 + i * 8) for i, s in enumerate(stops)]
        rival_start = open_cells[-1] if open_cells else (rows - 1, cols - 1)
        rival_speed = round(float(0.75 + rng.random() * 0.5), 2)
        slip_prob = round(float(0.05 + rng.random() * 0.15), 2)

        positive_costs = cost_map[cost_map > 0]
        min_step_cost = float(positive_costs.min()) if positive_costs.size else 1.0

        inst = CityInstance(
            seed=base_seed,
            rows=rows,
            cols=cols,
            cost_map=cost_map,
            rush_zone=rush_zone,
            elevation=elevation,
            depot=depot,
            stops=stops,
            chargers=chargers,
            one_way_map=one_way_map,
            toll_cells=toll_cells,
            teleports=teleports,
            rival_deadlines=rival_deadlines,
            rival_start=rival_start,
            rival_speed=rival_speed,
            slip_probability=slip_prob,
            min_step_cost=min_step_cost,
        )

        # Verify strong connectivity between depot, all stops, and chargers
        key_points = [depot, *stops, *chargers]
        connected = True
        for kp in key_points:
            d = _bfs_steps(inst, config, kp)
            if any(d[t[0], t[1]] == -1 for t in key_points):
                connected = False
                break

        if connected and has_twist(config, "fuel_charging"):
            hubs = [depot, *chargers]
            d_depot = _bfs_steps(inst, config, depot)
            max_hub_reach = max(config.max_fuel, int((rows + cols) * 0.85))
            for st in stops:
                d_from_stop = _bfs_steps(inst, config, st)
                min_to_hub = min(int(d_from_stop[h[0], h[1]]) for h in hubs)
                if min_to_hub > int(max_hub_reach * 0.72):
                    connected = False
                    break
            if connected and chargers and not any(
                int(d_depot[ch[0], ch[1]]) <= config.max_fuel for ch in chargers
            ):
                connected = False

        if connected:
            return inst

    # Guaranteed open fallback city
    cost_map = np.ones((rows, cols), dtype=np.float64)
    stops = [
        (min(rows - 1, 2 + i * max(1, (rows - 4) // 4)), min(cols - 1, cols - 2 - i * 2))
        for i in range(min(4, config.num_stops))
    ]
    return CityInstance(
        seed=base_seed,
        rows=rows,
        cols=cols,
        cost_map=cost_map,
        rush_zone=np.zeros((rows, cols), dtype=np.uint8),
        elevation=np.zeros((rows, cols), dtype=np.uint8),
        depot=(0, 0),
        stops=stops,
        chargers=[(rows // 2, cols // 2)],
        one_way_map={},
        toll_cells=set(),
        teleports=[],
        rival_deadlines=[15 + i * 10 for i in range(len(stops))],
        rival_start=(rows - 1, cols - 1),
        rival_speed=1.0,
        slip_probability=0.10,
        min_step_cost=1.0,
    )


def benchmark_vectorized_vs_loop(
    config: OELConfig = CONFIG, grid_size: int = 200, iterations: int = 35
) -> dict:
    """Part A.1: Compare NumPy vectorised cost-map construction vs plain Python loops."""
    rng = np.random.default_rng(config.seed ^ 0x55AA)
    base = rng.integers(1, 5, size=(grid_size, grid_size)).astype(np.float64)
    zone = rng.random((grid_size, grid_size)) < 0.25
    base_list = base.tolist()
    zone_list = zone.tolist()

    # Warm-up
    _ = np.where(zone, base * config.rush_multiplier + 0.5, base)

    t0 = time.perf_counter()
    vec_sum = 0.0
    vec_map = None
    for _ in range(iterations):
        vec_map = np.where(zone, base * config.rush_multiplier + 0.5, base)
        vec_sum += float(vec_map.sum())
    vec_ms = max(0.01, (time.perf_counter() - t0) * 1000.0)

    t1 = time.perf_counter()
    loop_sum = 0.0
    loop_map = None
    mult = config.rush_multiplier
    for _ in range(iterations):
        loop_map = [
            [
                base_list[r][c] * mult + 0.5 if zone_list[r][c] else base_list[r][c]
                for c in range(grid_size)
            ]
            for r in range(grid_size)
        ]
        for row in loop_map:
            loop_sum += sum(row)
    loop_ms = max(0.01, (time.perf_counter() - t1) * 1000.0)

    checksum_match = bool(math.isclose(vec_sum, loop_sum, rel_tol=1e-9, abs_tol=1e-6))
    return {
        "grid_size": grid_size,
        "iterations": iterations,
        "numpy_ms": round(vec_ms, 2),
        "python_loop_ms": round(loop_ms, 2),
        "speedup": round(loop_ms / vec_ms, 2),
        "checksum_match": checksum_match,
        "stamp": stamp("PART-A-NUMPY-TIMING", config=config),
    }


def simulate_reflex_agent(instance: CityInstance, config: OELConfig = CONFIG) -> dict:
    """
    Part A.4: Stateless simple reflex agent simulation showing why a percept-only
    agent fails on our city (cycle, fuel depletion, budget depletion, or step cap).
    """
    max_steps = min(250, instance.rows * instance.cols)
    cur = instance.depot
    fuel_active = has_twist(config, "fuel_charging")
    toll_active = has_twist(config, "toll_budget")
    fuel = config.max_fuel if fuel_active else 99999
    budget = config.toll_budget if toll_active else 99999
    visited_stops: set[int] = set()
    charger_set = set(instance.chargers)
    seen: set[Tuple[Coord, Tuple[int, ...], Coord]] = set()
    path: List[Coord] = [cur]

    for step in range(max_steps):
        for i, s in enumerate(instance.stops):
            if cur == s:
                visited_stops.add(i)
        if fuel_active and cur in charger_set:
            fuel = config.max_fuel

        all_done = len(visited_stops) == len(instance.stops)
        if all_done and (not config.return_to_depot or cur == instance.depot):
            return {
                "failed": False,
                "reason": "succeeded",
                "steps_taken": step,
                "stops_visited": len(visited_stops),
                "total_stops": len(instance.stops),
                "explanation": "Greedy reflex rule reached all stops on this layout.",
                "path": path,
                "stamp": stamp("REFLEX-SIM", config=config),
            }

        if fuel_active and fuel <= 0:
            return {
                "failed": True,
                "reason": "fuel_depleted",
                "steps_taken": step,
                "stops_visited": len(visited_stops),
                "total_stops": len(instance.stops),
                "explanation": (
                    f"Simple reflex agent ran out of fuel at {cur} after {step} steps "
                    f"({len(visited_stops)}/{len(instance.stops)} stops delivered) because a "
                    f"stateless percept-action rule cannot plan detours to a charging station."
                ),
                "path": path,
                "stamp": stamp("REFLEX-SIM", config=config),
            }

        target = (
            instance.depot
            if all_done
            else min(
                (s for i, s in enumerate(instance.stops) if i not in visited_stops),
                key=lambda s: manhattan(cur, s),
            )
        )
        sig = (cur, tuple(sorted(visited_stops)), target)
        if sig in seen:
            return {
                "failed": True,
                "reason": "cycle",
                "steps_taken": step,
                "stops_visited": len(visited_stops),
                "total_stops": len(instance.stops),
                "explanation": (
                    f"Simple reflex agent entered an oscillation loop at {cur} after {step} steps "
                    f"({len(visited_stops)}/{len(instance.stops)} stops delivered) due to walls "
                    f"and weighted terrain without internal memory."
                ),
                "path": path,
                "stamp": stamp("REFLEX-SIM", config=config),
            }
        seen.add(sig)

        moves = [
            mv
            for mv in get_grid_moves(instance, config, cur[0], cur[1])
            if not toll_active or mv[0] not in instance.toll_cells or budget >= config.toll_fee
        ]
        if not moves:
            return {
                "failed": True,
                "reason": "budget_depleted" if toll_active else "stranded",
                "steps_taken": step,
                "stops_visited": len(visited_stops),
                "total_stops": len(instance.stops),
                "explanation": f"Simple reflex agent became stranded at {cur} with no legal moves.",
                "path": path,
                "stamp": stamp("REFLEX-SIM", config=config),
            }

        moves.sort(key=lambda mv: manhattan(mv[0], target) + 0.55 * mv[2])
        cur = moves[0][0]
        if fuel_active:
            fuel -= 1
        if toll_active and cur in instance.toll_cells:
            budget -= config.toll_fee
        path.append(cur)

    return {
        "failed": True,
        "reason": "step_cap",
        "steps_taken": max_steps,
        "stops_visited": len(visited_stops),
        "total_stops": len(instance.stops),
        "explanation": (
            f"Simple reflex agent hit {max_steps}-step cap with "
            f"{len(visited_stops)}/{len(instance.stops)} stops delivered."
        ),
        "path": path,
        "stamp": stamp("REFLEX-SIM", config=config),
    }

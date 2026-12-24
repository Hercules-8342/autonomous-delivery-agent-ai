"""
From-scratch search algorithms & custom admissible/consistent HK-TC heuristic
for CS-370 AI OEL (Section 4 Part B & Section 5).

Strictly NO search libraries used (only Python stdlib collections.deque & heapq + NumPy).
"""
from __future__ import annotations

from collections import deque
from dataclasses import dataclass
import heapq
import math
import time
from typing import Dict, List, Optional, Tuple

import numpy as np

from config import CONFIG, OELConfig, has_twist, stamp
from oel_instance import CityInstance, Coord, get_grid_moves, manhattan

# Search state tuple:
# (row, col, visited_mask, fuel, budget, time_mod, last_dir, step_count)
State = Tuple[int, int, int, int, int, int, int, int]


@dataclass
class SearchResult:
    algorithm: str
    heuristic: str
    found: bool
    reason: str
    path: List[Coord]
    total_cost: float
    steps: int
    nodes_expanded: int
    nodes_generated: int
    peak_frontier: int
    peak_memory_nodes: int
    runtime_ms: float
    stamp_text: str


class PrecomputedTables:
    """Backward Dijkstra + BFS + Held-Karp DP tables on the relaxed base graph."""

    def __init__(self, instance: CityInstance, config: OELConfig) -> None:
        self.instance = instance
        self.config = config
        self.rows = instance.rows
        self.cols = instance.cols
        self.n = self.rows * self.cols
        self.num_stops = len(instance.stops)
        self.all_visited_mask = (1 << self.num_stops) - 1
        self.depot_idx = instance.depot[0] * self.cols + instance.depot[1]
        self.stop_index_map: Dict[int, int] = {
            r * self.cols + c: i for i, (r, c) in enumerate(instance.stops)
        }
        self.charger_indices: List[int] = [r * self.cols + c for r, c in instance.chargers]
        self.charger_set = set(self.charger_indices)
        self.toll_set = {r * self.cols + c for r, c in instance.toll_cells}

        # Build reverse adjacency list
        rev: List[List[Tuple[int, float]]] = [[] for _ in range(self.n)]
        for r in range(self.rows):
            for c in range(self.cols):
                u = r * self.cols + c
                if instance.cost_map[r, c] <= 0:
                    continue
                for (nr, nc), _, base_cost in get_grid_moves(instance, config, r, c):
                    v = nr * self.cols + nc
                    rev[v].append((u, base_cost))

        targets = [r * self.cols + c for r, c in instance.stops] + [self.depot_idx]
        self.cost_to_target = [self._backward_dijkstra(rev, t).tolist() for t in targets]
        self.steps_to_target = [self._backward_bfs(rev, t).tolist() for t in targets]
        self.cost_to_charger = [self._backward_dijkstra(rev, ch).tolist() for ch in self.charger_indices]
        self.steps_to_charger = [self._backward_bfs(rev, ch).tolist() for ch in self.charger_indices]
        self.hk_dp = self._build_held_karp().tolist()
        self.h_cache: Dict[Tuple[str, int, int, int], float] = {}
        self.stop_cells = [r * self.cols + c for r, c in instance.stops]
        self.cost_map_list = instance.cost_map.tolist()
        self.rush_zone_list = instance.rush_zone.tolist()
        self.elevation_list = instance.elevation.tolist()
        # Precompute grid adjacency list once to eliminate repeated checks in inner loop
        self.adj: List[List[Tuple[int, int, int, int, float]]] = [[] for _ in range(self.n)]
        for r in range(self.rows):
            for c in range(self.cols):
                if instance.cost_map[r, c] <= 0:
                    continue
                u = r * self.cols + c
                for (nr, nc), d_idx, bc in get_grid_moves(instance, config, r, c):
                    self.adj[u].append((nr, nc, nr * self.cols + nc, d_idx, bc))

    def _backward_dijkstra(
        self, rev: List[List[Tuple[int, float]]], target: int
    ) -> np.ndarray:
        dist = np.full(self.n, np.inf, dtype=np.float64)
        dist[target] = 0.0
        pq: List[Tuple[float, int]] = [(0.0, target)]
        while pq:
            d, u = heapq.heappop(pq)
            if d > dist[u]:
                continue
            for prev_u, edge_cost in rev[u]:
                nd = d + edge_cost
                if nd < dist[prev_u]:
                    dist[prev_u] = nd
                    heapq.heappush(pq, (nd, prev_u))
        return dist

    def _backward_bfs(self, rev: List[List[Tuple[int, float]]], target: int) -> np.ndarray:
        steps = np.full(self.n, 1_000_000, dtype=np.int32)
        steps[target] = 0
        q = deque([target])
        while q:
            u = q.popleft()
            su = int(steps[u])
            for prev_u, _ in rev[u]:
                if steps[prev_u] > su + 1:
                    steps[prev_u] = su + 1
                    q.append(prev_u)
        return steps

    def _build_held_karp(self) -> np.ndarray:
        k = self.num_stops
        full = (1 << k) - 1
        dp = np.full((1 << k, max(1, k)), np.inf, dtype=np.float64)
        if k == 0:
            return dp
        stop_cells = [r * self.cols + c for r, c in self.instance.stops]
        depot_t = k
        for i in range(k):
            dp[full, i] = (
                float(self.cost_to_target[depot_t][stop_cells[i]])
                if self.config.return_to_depot
                else 0.0
            )
        for mask in range(full - 1, 0, -1):
            for u in range(k):
                if not (mask & (1 << u)):
                    continue
                u_cell = stop_cells[u]
                best = math.inf
                for v in range(k):
                    if mask & (1 << v):
                        continue
                    cand = float(self.cost_to_target[v][u_cell]) + float(dp[mask | (1 << v), v])
                    if cand < best:
                        best = cand
                dp[mask, u] = best
        return dp


def count_remaining(mask: int, num_stops: int) -> int:
    return num_stops - mask.bit_count()


def initial_state(tables: PrecomputedTables) -> State:
    inst, cfg = tables.instance, tables.config
    start_idx = inst.depot[0] * inst.cols + inst.depot[1]
    mask = 0
    if start_idx in tables.stop_index_map:
        mask |= 1 << tables.stop_index_map[start_idx]
    return (
        inst.depot[0],
        inst.depot[1],
        mask,
        cfg.max_fuel if has_twist(cfg, "fuel_charging") else 0,
        cfg.toll_budget if has_twist(cfg, "toll_budget") else 0,
        0,
        4,
        0,
    )


def is_goal(state: State, tables: PrecomputedTables) -> bool:
    r, c, mask = state[0], state[1], state[2]
    if mask != tables.all_visited_mask:
        return False
    if not tables.config.return_to_depot:
        return True
    return (r, c) == tables.instance.depot


def get_successors(state: State, tables: PrecomputedTables) -> List[Tuple[State, float]]:
    r, c, mask, fuel, budget, time_mod, last_dir, step_count = state
    inst, cfg = tables.instance, tables.config
    fuel_active = has_twist(cfg, "fuel_charging")
    if fuel_active and fuel <= 0:
        return []

    toll_active = has_twist(cfg, "toll_budget")
    rush_active = has_twist(cfg, "rush_hour")
    fog_active = has_twist(cfg, "fog")
    rival_active = has_twist(cfg, "rival_steals")
    third_active = cfg.enable_third_twist
    third_type = cfg.third_twist

    out: List[Tuple[State, float]] = []
    remaining = count_remaining(mask, tables.num_stops)

    for nr, nc, n_idx, dir_idx, move_base_cost in tables.adj[r * inst.cols + c]:

        next_budget = budget
        if toll_active and n_idx in tables.toll_set:
            if budget < cfg.toll_fee:
                continue
            next_budget = budget - cfg.toll_fee

        step_cost = move_base_cost

        # Rush-hour time-varying surcharge (non-negative)
        if rush_active and tables.rush_zone_list[nr][nc] == 1 and time_mod < cfg.rush_window:
            step_cost += move_base_cost * max(0.0, cfg.rush_multiplier - 1.0)

        # Fog cautious sensor-sweep overhead
        if fog_active and manhattan((nr, nc), inst.depot) > cfg.fog_radius:
            step_cost += 0.5

        # Rival deadline interception recovery penalty
        if rival_active:
            s_idx = tables.stop_index_map.get(n_idx)
            if s_idx is not None and not (mask & (1 << s_idx)):
                if step_count + 1 > inst.rival_deadlines[s_idx]:
                    step_cost += 6.0

        # Proposed third twist (Section 3.3)
        if third_active:
            if third_type == "cold_chain":
                step_cost += cfg.cold_chain_alpha * remaining
            elif third_type == "fragile_turn":
                if remaining > 0 and last_dir < 4 and dir_idx < 4 and last_dir != dir_idx:
                    step_cost += cfg.fragile_turn_penalty
            elif third_type == "elevation_tax":
                climb = max(0, tables.elevation_list[nr][nc] - tables.elevation_list[r][c])
                if climb > 0 and remaining > 0:
                    step_cost += cfg.elevation_slope_penalty * climb * remaining

        next_mask = mask
        s_idx = tables.stop_index_map.get(n_idx)
        if s_idx is not None:
            next_mask |= 1 << s_idx

        if fuel_active:
            next_fuel = cfg.max_fuel if n_idx in tables.charger_set else fuel - 1
        else:
            next_fuel = 0

        next_time = (time_mod + 1) % cfg.rush_period if rush_active else 0
        next_dir = dir_idx if (third_active and third_type == "fragile_turn") else 4
        next_step = step_count + 1 if rival_active else 0

        out.append(
            ((nr, nc, next_mask, next_fuel, next_budget, next_time, next_dir, next_step), step_cost)
        )
    return out


def _held_karp_lb(pos_idx: int, mask: int, tables: PrecomputedTables) -> float:
    k = tables.num_stops
    if mask == tables.all_visited_mask:
        return tables.cost_to_target[k][pos_idx] if tables.config.return_to_depot else 0.0
    best = math.inf
    c2t = tables.cost_to_target
    hk = tables.hk_dp
    for u in range(k):
        bit = 1 << u
        if mask & bit:
            continue
        cand = c2t[u][pos_idx] + hk[mask | bit][u]
        if cand < best:
            best = cand
    return best


def _max_stop_lb(pos_idx: int, mask: int, tables: PrecomputedTables) -> Tuple[float, int]:
    k = tables.num_stops
    cfg = tables.config
    c2t = tables.cost_to_target
    s2t = tables.steps_to_target
    if mask == tables.all_visited_mask:
        if not cfg.return_to_depot:
            return 0.0, 0
        return c2t[k][pos_idx], s2t[k][pos_idx]
    max_cost = 0.0
    max_steps = 0
    stop_cells = tables.stop_cells
    ret = cfg.return_to_depot
    for i in range(k):
        if mask & (1 << i):
            continue
        sc = stop_cells[i]
        c_val = c2t[i][pos_idx] + (c2t[k][sc] if ret else 0.0)
        s_val = s2t[i][pos_idx] + (s2t[k][sc] if ret else 0)
        if c_val > max_cost:
            max_cost = c_val
        if s_val > max_steps:
            max_steps = s_val
    return max_cost, max_steps


def evaluate_heuristic(heuristic: str, state: State, tables: PrecomputedTables) -> float:
    if heuristic == "zero":
        return 0.0

    r, c, mask, fuel = state[0], state[1], state[2], state[3]
    inst, cfg = tables.instance, tables.config
    pos_idx = r * inst.cols + c
    cache_key = (heuristic, pos_idx, mask, fuel if heuristic in ("custom", "custom_no_hk", "inadmissible") else -1)
    cached = tables.h_cache.get(cache_key)
    if cached is not None:
        return cached

    k = tables.num_stops

    if heuristic == "manhattan_scaled":
        if has_twist(cfg, "teleport_tunnels"):
            if mask == tables.all_visited_mask:
                val = tables.cost_to_target[k][pos_idx] * 0.5 if cfg.return_to_depot else 0.0
            else:
                min_d = min(
                    tables.steps_to_target[i][pos_idx] for i in range(k) if not (mask & (1 << i))
                )
                val = inst.min_step_cost * min_d
        elif mask == tables.all_visited_mask:
            val = inst.min_step_cost * manhattan((r, c), inst.depot) if cfg.return_to_depot else 0.0
        else:
            min_d = min(manhattan((r, c), inst.stops[i]) for i in range(k) if not (mask & (1 << i)))
            val = inst.min_step_cost * min_d
        tables.h_cache[cache_key] = val
        return val

    if heuristic == "farthest_stop":
        if has_twist(cfg, "teleport_tunnels"):
            val = _max_stop_lb(pos_idx, mask, tables)[1] * inst.min_step_cost
        elif mask == tables.all_visited_mask:
            val = inst.min_step_cost * manhattan((r, c), inst.depot) if cfg.return_to_depot else 0.0
        else:
            max_d = max(
                manhattan((r, c), inst.stops[i])
                + (manhattan(inst.stops[i], inst.depot) if cfg.return_to_depot else 0)
                for i in range(k)
                if not (mask & (1 << i))
            )
            val = inst.min_step_cost * max_d
        tables.h_cache[cache_key] = val
        return val

    max_stop_cost, steps_lb = _max_stop_lb(pos_idx, mask, tables)
    h_base = max_stop_cost if heuristic == "custom_no_hk" else _held_karp_lb(pos_idx, mask, tables)
    include_twist = heuristic != "custom_no_twist"

    # Fuel-detour consistent lower bound
    if include_twist and has_twist(cfg, "fuel_charging") and fuel < steps_lb:
        min_via_ch = math.inf
        s2c = tables.steps_to_charger
        c2c = tables.cost_to_charger
        c2t = tables.cost_to_target[k]
        ret = cfg.return_to_depot
        for j, ch_idx in enumerate(tables.charger_indices):
            if s2c[j][pos_idx] <= fuel:
                from_ch = c2t[ch_idx] if ret else 0.0
                via = c2c[j][pos_idx] + from_ch
                if via < min_via_ch:
                    min_via_ch = via
        if math.isinf(min_via_ch):
            tables.h_cache[cache_key] = math.inf
            return math.inf
        h_base = max(h_base, min_via_ch)

    # Cold-chain exact minimum decay surcharge lower bound
    h_decay = 0.0
    if include_twist and cfg.enable_third_twist and cfg.third_twist == "cold_chain":
        rem = count_remaining(mask, k)
        if rem > 0:
            s2t = tables.steps_to_target
            min_steps = min(
                s2t[i][pos_idx] for i in range(k) if not (mask & (1 << i))
            )
            if min_steps < 1_000_000:
                h_decay = cfg.cold_chain_alpha * (rem * min_steps + (rem * (rem - 1)) / 2.0)

    total = h_base + h_decay
    if heuristic == "inadmissible":
        total *= 2.5
    tables.h_cache[cache_key] = total
    return total


def _reconstruct_coords(parent: Dict[State, Optional[State]], goal: State) -> List[Coord]:
    path: List[Coord] = []
    cur: Optional[State] = goal
    while cur is not None:
        path.append((cur[0], cur[1]))
        cur = parent[cur]
    path.reverse()
    return path


def run_search(
    algorithm: str,
    heuristic: str,
    instance: CityInstance,
    config: OELConfig = CONFIG,
    node_limit: Optional[int] = None,
    time_limit_sec: Optional[float] = None,
    memory_limit_nodes: Optional[int] = None,
    dls_limit: Optional[int] = None,
    ids_max_depth: Optional[int] = None,
    tables: Optional[PrecomputedTables] = None,
) -> SearchResult:
    tbl = tables if tables is not None else PrecomputedTables(instance, config)
    start = initial_state(tbl)
    n_lim = config.node_limit if node_limit is None else node_limit
    t_lim = config.time_limit_sec if time_limit_sec is None else time_limit_sec
    d_lim = config.dls_limit if dls_limit is None else dls_limit
    i_max = config.ids_max_depth if ids_max_depth is None else ids_max_depth
    eff_h = "zero" if algorithm in ("bfs", "ucs", "dls", "ids") else heuristic
    t0 = time.perf_counter()

    if algorithm == "bfs":
        return _run_bfs(tbl, start, n_lim, t_lim, memory_limit_nodes, t0, config)
    if algorithm == "dls":
        return _run_dls(tbl, start, d_lim, n_lim, t_lim, memory_limit_nodes, t0, config, "dls")
    if algorithm == "ids":
        return _run_ids(tbl, start, i_max, n_lim, t_lim, memory_limit_nodes, t0, config)
    return _run_best_first(
        algorithm, eff_h, tbl, start, n_lim, t_lim, memory_limit_nodes, t0, config
    )


def _fail(
    algo: str,
    h: str,
    reason: str,
    exp: int,
    gen: int,
    pf: int,
    pm: int,
    t0: float,
    cfg: OELConfig,
) -> SearchResult:
    return SearchResult(
        algorithm=algo,
        heuristic=h,
        found=False,
        reason=reason,
        path=[],
        total_cost=math.inf,
        steps=0,
        nodes_expanded=exp,
        nodes_generated=gen,
        peak_frontier=pf,
        peak_memory_nodes=pm,
        runtime_ms=round((time.perf_counter() - t0) * 1000.0, 3),
        stamp_text=stamp(f"SEARCH-{algo.upper()}", config=cfg),
    )


def _run_bfs(
    tbl: PrecomputedTables,
    start: State,
    n_lim: int,
    t_lim: float,
    mem_lim: Optional[int],
    t0: float,
    cfg: OELConfig,
) -> SearchResult:
    q = deque([(start, 0.0, 0)])
    visited = {start}
    parent: Dict[State, Optional[State]] = {start: None}
    expanded, generated, peak_f, peak_m = 0, 1, 1, 1
    while q:
        if expanded >= n_lim:
            return _fail("bfs", "zero", "node_limit", expanded, generated, peak_f, peak_m, t0, cfg)
        if (expanded & 255) == 0 and (time.perf_counter() - t0) > t_lim:
            return _fail("bfs", "zero", "time_limit", expanded, generated, peak_f, peak_m, t0, cfg)
        s, g, depth = q.popleft()
        expanded += 1
        if is_goal(s, tbl):
            return SearchResult(
                "bfs", "zero", True, "goal", _reconstruct_coords(parent, s),
                round(g, 3), depth, expanded, generated, peak_f, peak_m,
                round((time.perf_counter() - t0) * 1000.0, 3), stamp("SEARCH-BFS", config=cfg),
            )
        for nxt, sc in get_successors(s, tbl):
            if nxt in visited:
                continue
            visited.add(nxt)
            parent[nxt] = s
            generated += 1
            q.append((nxt, g + sc, depth + 1))
        peak_f = max(peak_f, len(q))
        cur_m = len(visited) + len(q)
        peak_m = max(peak_m, cur_m)
        if mem_lim is not None and cur_m > mem_lim:
            return _fail("bfs", "zero", "memory_limit", expanded, generated, peak_f, peak_m, t0, cfg)
    return _fail("bfs", "zero", "exhausted", expanded, generated, peak_f, peak_m, t0, cfg)


def _run_best_first(
    algo: str,
    heuristic: str,
    tbl: PrecomputedTables,
    start: State,
    n_lim: int,
    t_lim: float,
    mem_lim: Optional[int],
    t0: float,
    cfg: OELConfig,
) -> SearchResult:
    h0 = evaluate_heuristic(heuristic, start, tbl)
    tie = 0
    heap: List[Tuple[float, int, float, int, State]] = [(h0, tie, 0.0, 0, start)]
    best_g: Dict[State, float] = {start: 0.0}
    parent: Dict[State, Optional[State]] = {start: None}
    closed: set[State] = set()
    expanded, generated, peak_f, peak_m = 0, 1, 1, 1

    while heap:
        if expanded >= n_lim:
            return _fail(algo, heuristic, "node_limit", expanded, generated, peak_f, peak_m, t0, cfg)
        if (expanded & 255) == 0 and (time.perf_counter() - t0) > t_lim:
            return _fail(algo, heuristic, "time_limit", expanded, generated, peak_f, peak_m, t0, cfg)
        _, _, g, depth, s = heapq.heappop(heap)
        if algo != "greedy" and g > best_g.get(s, math.inf) + 1e-9:
            continue
        if algo == "greedy" and s in closed:
            continue
        closed.add(s)
        expanded += 1
        if is_goal(s, tbl):
            return SearchResult(
                algo, heuristic, True, "goal", _reconstruct_coords(parent, s),
                round(g, 3), depth, expanded, generated, peak_f, peak_m,
                round((time.perf_counter() - t0) * 1000.0, 3),
                stamp(f"SEARCH-{algo.upper()}", config=cfg),
            )
        for nxt, sc in get_successors(s, tbl):
            ng = g + sc
            if algo == "greedy":
                if nxt in closed or nxt in best_g:
                    continue
                best_g[nxt] = ng
            else:
                if ng >= best_g.get(nxt, math.inf) - 1e-9:
                    continue
                best_g[nxt] = ng
            nh = evaluate_heuristic(heuristic, nxt, tbl)
            if math.isinf(nh):
                continue
            parent[nxt] = s
            nf = nh if algo == "greedy" else ng + nh
            tie += 1
            generated += 1
            heapq.heappush(heap, (nf, tie, ng, depth + 1, nxt))
        peak_f = max(peak_f, len(heap))
        cur_m = len(best_g) + len(heap)
        peak_m = max(peak_m, cur_m)
        if mem_lim is not None and cur_m > mem_lim:
            return _fail(algo, heuristic, "memory_limit", expanded, generated, peak_f, peak_m, t0, cfg)
    return _fail(algo, heuristic, "exhausted", expanded, generated, peak_f, peak_m, t0, cfg)


def _run_dls(
    tbl: PrecomputedTables,
    start: State,
    depth_limit: int,
    n_lim: int,
    t_lim: float,
    mem_lim: Optional[int],
    t0: float,
    cfg: OELConfig,
    algo_tag: str,
) -> SearchResult:
    stack: List[List[object]] = [[start, 0.0, 0, None, 0]]
    path_set = {start}
    expanded, generated, peak_f, peak_m = 0, 1, 1, 1
    cutoff = False

    while stack:
        if expanded >= n_lim:
            return _fail(algo_tag, "zero", "node_limit", expanded, generated, peak_f, peak_m, t0, cfg)
        if (expanded & 255) == 0 and (time.perf_counter() - t0) > t_lim:
            return _fail(algo_tag, "zero", "time_limit", expanded, generated, peak_f, peak_m, t0, cfg)
        frame = stack[-1]
        s: State = frame[0]  # type: ignore[assignment]
        g: float = frame[1]  # type: ignore[assignment]
        depth: int = frame[2]  # type: ignore[assignment]
        succs = frame[3]
        idx: int = frame[4]  # type: ignore[assignment]

        if succs is None:
            expanded += 1
            if is_goal(s, tbl):
                coords = [(f[0][0], f[0][1]) for f in stack]  # type: ignore[index]
                return SearchResult(
                    algo_tag, "zero", True, "goal", coords,
                    round(g, 3), depth, expanded, generated, peak_f, peak_m,
                    round((time.perf_counter() - t0) * 1000.0, 3),
                    stamp(f"SEARCH-{algo_tag.upper()}", config=cfg),
                )
            if depth >= depth_limit:
                cutoff = True
                path_set.remove(s)
                stack.pop()
                continue
            succs = get_successors(s, tbl)
            frame[3] = succs

        if idx < len(succs):  # type: ignore[arg-type]
            nxt, sc = succs[idx]  # type: ignore[index]
            frame[4] = idx + 1
            if nxt in path_set:
                continue
            generated += 1
            path_set.add(nxt)
            stack.append([nxt, g + sc, depth + 1, None, 0])
            peak_f = max(peak_f, len(stack))
            cur_m = len(stack) + len(path_set)
            peak_m = max(peak_m, cur_m)
            if mem_lim is not None and cur_m > mem_lim:
                return _fail(algo_tag, "zero", "memory_limit", expanded, generated, peak_f, peak_m, t0, cfg)
        else:
            path_set.remove(s)
            stack.pop()

    return _fail(
        algo_tag, "zero", "depth_limit" if cutoff else "exhausted",
        expanded, generated, peak_f, peak_m, t0, cfg,
    )


def _run_ids(
    tbl: PrecomputedTables,
    start: State,
    max_depth: int,
    n_lim: int,
    t_lim: float,
    mem_lim: Optional[int],
    t0: float,
    cfg: OELConfig,
) -> SearchResult:
    total_exp, total_gen, peak_f, peak_m = 0, 0, 1, 1
    last_reason = "depth_limit"
    for depth in range(max_depth + 1):
        rem_n = max(1, n_lim - total_exp)
        rem_t = max(0.005, t_lim - (time.perf_counter() - t0))
        res = _run_dls(tbl, start, depth, rem_n, rem_t, mem_lim, time.perf_counter(), cfg, "ids")
        total_exp += res.nodes_expanded
        total_gen += res.nodes_generated
        peak_f = max(peak_f, res.peak_frontier)
        peak_m = max(peak_m, res.peak_memory_nodes)
        last_reason = res.reason
        if res.found:
            return SearchResult(
                "ids", "zero", True, "goal", res.path, res.total_cost, res.steps,
                total_exp, total_gen, peak_f, peak_m,
                round((time.perf_counter() - t0) * 1000.0, 3),
                stamp("SEARCH-IDS", config=cfg),
            )
        if res.reason in ("exhausted", "node_limit", "time_limit", "memory_limit"):
            break
        if total_exp >= n_lim:
            last_reason = "node_limit"
            break
        if (time.perf_counter() - t0) >= t_lim:
            last_reason = "time_limit"
            break
    return _fail("ids", "zero", last_reason, total_exp, total_gen, peak_f, peak_m, t0, cfg)


def verify_heuristic_consistency(
    heuristic: str,
    instance: CityInstance,
    config: OELConfig = CONFIG,
    max_states: int = 5000,
) -> dict:
    """Empirically checks h(s) <= c(s, a, s') + h(s') on reachable transitions."""
    tbl = PrecomputedTables(instance, config)
    start = initial_state(tbl)
    visited = {start}
    q = deque([start])
    edges_checked = 0
    violations = 0
    max_delta = 0.0
    eps = 1e-7

    while q and len(visited) <= max_states:
        s = q.popleft()
        h_from = evaluate_heuristic(heuristic, s, tbl)
        if math.isinf(h_from):
            continue
        for nxt, sc in get_successors(s, tbl):
            edges_checked += 1
            h_to = evaluate_heuristic(heuristic, nxt, tbl)
            if not math.isinf(h_to):
                delta = h_from - (sc + h_to)
                if delta > eps:
                    violations += 1
                    if delta > max_delta:
                        max_delta = delta
            if nxt not in visited and len(visited) < max_states:
                visited.add(nxt)
                q.append(nxt)

    return {
        "heuristic": heuristic,
        "states_visited": len(visited),
        "edges_checked": edges_checked,
        "violations": violations,
        "is_consistent": violations == 0,
        "max_violation_delta": round(max_delta, 4),
        "stamp": stamp(f"CONSISTENCY-{heuristic.upper()}", config=config),
    }

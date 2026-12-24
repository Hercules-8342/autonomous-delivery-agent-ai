"""
One-command reproducibility script for CS-370 AI OEL (Section 4 Part C.1 & Section 6).

Usage:
    pip install -r requirements.txt
    python run_all.py

Reproduces every table and figure in outputs/:
  - outputs/results_summary.json
  - outputs/baseline_comparison.csv
  - outputs/benchmark_ci95.csv
  - outputs/memory_comparison.csv
  - outputs/ablation.csv
  - outputs/route_comparison.png
  - outputs/benchmark_nodes_ci95.png
"""
from __future__ import annotations

from dataclasses import replace
import json
import math
from pathlib import Path
from typing import Dict, List

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from scipy import stats

from config import CONFIG, OELConfig, format_members, stamp
from oel_instance import (
    CityInstance,
    benchmark_vectorized_vs_loop,
    generate_city_instance,
    simulate_reflex_agent,
)
from search_algos import PrecomputedTables, run_search, verify_heuristic_consistency

OUTPUT_DIR = Path(__file__).resolve().parent / "outputs"


def ci95_summary(values: List[float]) -> dict:
    clean = [v for v in values if math.isfinite(v)]
    n = len(clean)
    if n == 0:
        return {"mean": 0.0, "std": 0.0, "ci95": 0.0, "n": 0}
    arr = np.array(clean, dtype=np.float64)
    mean = float(arr.mean())
    std = float(arr.std(ddof=1)) if n > 1 else 0.0
    ci = float(stats.t.ppf(0.975, df=n - 1) * std / math.sqrt(n)) if n > 1 else 0.0
    return {"mean": round(mean, 2), "std": round(std, 2), "ci95": round(ci, 2), "n": n}


def save_route_plot(
    instance: CityInstance,
    astar_res,
    compare_res,
    compare_label: str,
    out_path: Path,
    cfg: OELConfig,
) -> None:
    fig, ax = plt.subplots(figsize=(8.2, 7.6), dpi=160)
    grid = instance.cost_map.copy()
    cmap = plt.cm.Greys.copy()
    cmap.set_bad(color="#18181B")
    masked = np.ma.masked_where(grid <= 0, grid)
    ax.imshow(masked, cmap=cmap, vmin=0.5, vmax=6.0, origin="upper")

    # Rush-hour arterial highlight border
    rush = np.argwhere(instance.rush_zone == 1)
    if rush.size:
        open_rush = [tuple(p) for p in rush if grid[p[0], p[1]] > 0]
        if open_rush:
            ry, rx = zip(*open_rush)
            ax.scatter(rx, ry, marker="s", s=165, facecolors="none", edgecolors="#F59E0B", alpha=0.35, linewidths=0.85, zorder=3)

    # Compare route (dashed violet)
    if compare_res.found and len(compare_res.path) > 1:
        cy = [p[0] + 0.1 for p in compare_res.path]
        cx = [p[1] + 0.1 for p in compare_res.path]
        ax.plot(
            cx, cy, linestyle="--", linewidth=2.0, color="#7C3AED", alpha=0.88,
            label=f"{compare_label} (cost {compare_res.total_cost:.2f}, {compare_res.nodes_expanded} nodes)",
            zorder=4,
        )

    # A* route (solid blue)
    if astar_res.found and len(astar_res.path) > 1:
        ay = [p[0] for p in astar_res.path]
        ax.plot(
            [p[1] for p in astar_res.path], ay, linewidth=2.6, color="#1D4ED8",
            label=f"A* HK-TC (cost {astar_res.total_cost:.2f}, {astar_res.nodes_expanded} nodes)",
            zorder=5,
        )

    # Landmarks: Depot, Stops, Chargers
    ax.scatter([instance.depot[1]], [instance.depot[0]], marker="s", s=150, color="#09090B", edgecolors="white", linewidths=1.2, zorder=6, label="Depot (D)")
    ax.text(instance.depot[1], instance.depot[0], "D", color="white", fontsize=8, fontweight="bold", ha="center", va="center", zorder=7)

    for i, (sr, sc) in enumerate(instance.stops, start=1):
        ax.scatter([sc], [sr], marker="o", s=140, color="#059669", edgecolors="white", linewidths=1.1, zorder=6, label="Delivery Stops" if i == 1 else None)
        ax.text(sc, sr, str(i), color="white", fontsize=7.5, fontweight="bold", ha="center", va="center", zorder=7)

    for i, (cr, cc) in enumerate(instance.chargers):
        ax.scatter([cc], [cr], marker="D", s=110, color="#D97706", edgecolors="white", linewidths=1.0, zorder=6, label="Charging Stations" if i == 0 else None)

    ax.set_title(
        f"Route Comparison on {instance.rows}x{instance.cols} City ({len(instance.stops)} Stops) — "
        f"{cfg.assigned_twists[0]} + {cfg.assigned_twists[1]} + {cfg.third_twist}",
        fontsize=10.5,
        fontweight="bold",
        pad=10,
    )
    ax.set_xticks(range(0, instance.cols, 2))
    ax.set_yticks(range(0, instance.rows, 2))
    ax.set_xlabel("Column")
    ax.set_ylabel("Row")
    ax.legend(loc="upper center", bbox_to_anchor=(0.5, -0.09), ncol=2, frameon=True, fontsize=8.5)
    fig.text(0.5, 0.01, stamp("FIG-ROUTE-COMPARISON", config=cfg), ha="center", fontsize=7.2, color="#52525B", family="monospace")
    fig.tight_layout(rect=[0, 0.04, 1, 1])
    fig.savefig(out_path, dpi=160)
    plt.close(fig)


def save_benchmark_chart(df: pd.DataFrame, out_path: Path, cfg: OELConfig) -> None:
    fig, ax = plt.subplots(figsize=(8.6, 4.4), dpi=160)
    labels = df["algorithm"].tolist()
    means = df["nodes_mean"].tolist()
    cis = df["nodes_ci95"].tolist()
    colors = ["#1D4ED8" if "A*" in lbl else "#94A3B8" for lbl in labels]

    y = np.arange(len(labels))
    low_err = [min(m, c) for m, c in zip(means, cis)]
    ax.barh(y, means, xerr=[low_err, cis], color=colors, capsize=4, ecolor="#09090B", height=0.58)
    ax.set_xlim(left=0)
    ax.set_yticks(y)
    ax.set_yticklabels(labels, fontsize=9.5)
    ax.invert_yaxis()
    ax.set_xlabel("Mean Nodes Expanded (with 95% CI error bars)")
    ax.set_title(f"Algorithm Comparison Across {int(df['total_scenarios'].iloc[0])} CMS-Seeded Scenarios", fontsize=11, fontweight="bold")
    ax.grid(axis="x", linestyle="--", alpha=0.4)
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    fig.text(0.5, 0.012, stamp("FIG-BENCHMARK-NODES-CI95", config=cfg), ha="center", fontsize=7.2, color="#52525B", family="monospace")
    fig.tight_layout(rect=[0, 0.04, 1, 1])
    fig.savefig(out_path, dpi=160)
    plt.close(fig)


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    cfg = CONFIG
    print("=" * 88)
    print(stamp("RUN-ALL-START", config=cfg))
    print(f"Members: {format_members(cfg)}")
    print(
        f"City: {cfg.rows}x{cfg.cols} | Stops: {cfg.num_stops} | Return: {cfg.return_to_depot} | "
        f"Twists: {cfg.assigned_twists[0]}, {cfg.assigned_twists[1]} | 3rd Twist: {cfg.third_twist}"
    )
    print("=" * 88)

    # 1. Part A.1 Vectorised NumPy vs Python Loop
    part_a_bench = benchmark_vectorized_vs_loop(cfg, grid_size=200, iterations=35)
    print(
        f"\n[Part A.1] NumPy: {part_a_bench['numpy_ms']} ms | Loop: {part_a_bench['python_loop_ms']} ms | "
        f"Speedup: {part_a_bench['speedup']}x | Match: {part_a_bench['checksum_match']}"
    )
    print(part_a_bench["stamp"])

    # 2. Primary Instance + Part A.4 Simple Reflex Agent Failure
    primary = generate_city_instance(cfg)
    print(
        f"\n[Instance] Seed {primary.seed} | Depot {primary.depot} | Stops {primary.stops} | "
        f"Chargers {primary.chargers} | Semester Params: rival_start={primary.rival_start}, "
        f"rival_speed={primary.rival_speed}, slip_prob={primary.slip_probability}"
    )
    reflex = simulate_reflex_agent(primary, cfg)
    print(f"[Part A.4] Reflex failed={reflex['failed']} ({reflex['reason']}): {reflex['explanation']}")
    print(reflex["stamp"])

    # 3. Part B.3 Consistency Check & Baseline Comparison
    consistency = verify_heuristic_consistency("custom", primary, cfg, max_states=5000)
    print(
        f"\n[Part B.3] HK-TC Consistency: {consistency['edges_checked']} edges across "
        f"{consistency['states_visited']} states -> {consistency['violations']} violations "
        f"({'CONSISTENT' if consistency['is_consistent'] else 'INCONSISTENT'})"
    )
    print(consistency["stamp"])

    primary_tables = PrecomputedTables(primary, cfg)
    baseline_specs = [
        ("astar", "custom", "Custom Heuristic (HK-TC)"),
        ("astar", "farthest_stop", "Baseline 2: Farthest Undelivered Stop"),
        ("astar", "manhattan_scaled", "Baseline 1: Cheapest-Scaled Manhattan"),
        ("ucs", "zero", "Uninformed Baseline: UCS (h = 0)"),
    ]
    baseline_rows = []
    for algo, h_name, label in baseline_specs:
        res = run_search(algo, h_name, primary, cfg, node_limit=80000, time_limit_sec=5.0, tables=primary_tables)
        baseline_rows.append(
            {
                "heuristic": label,
                "solved": res.found,
                "cost": res.total_cost if res.found else None,
                "steps": res.steps,
                "nodes_expanded": res.nodes_expanded,
                "runtime_ms": res.runtime_ms,
                "peak_memory": res.peak_memory_nodes,
                "stamp": stamp("TABLE-BASELINES", config=cfg),
            }
        )
    df_base = pd.DataFrame(baseline_rows)
    df_base.to_csv(OUTPUT_DIR / "baseline_comparison.csv", index=False)
    print("\n[Part B.3] Baseline Comparison Table:")
    print(df_base.drop(columns=["stamp"]).to_string(index=False))

    # Route comparison plot (A* HK-TC vs Greedy HK-TC)
    astar_primary = run_search("astar", "custom", primary, cfg, node_limit=80000, time_limit_sec=5.0, tables=primary_tables)
    greedy_primary = run_search("greedy", "custom", primary, cfg, node_limit=40000, time_limit_sec=2.0, tables=primary_tables)
    save_route_plot(
        primary, astar_primary, greedy_primary, "Greedy (HK-TC)",
        OUTPUT_DIR / "route_comparison.png", cfg,
    )

    # 4. Part B.4 Inadmissible Heuristic Failure Case
    inad_case = None
    candidates = [(primary, cfg, primary.seed)]
    for i in range(1, 11):
        s = cfg.seed + i * 1013
        sub_cfg = replace(cfg, rows=min(20, max(12, cfg.rows)), cols=min(20, max(12, cfg.cols)), num_stops=min(4, cfg.num_stops))
        candidates.append((generate_city_instance(sub_cfg, s), sub_cfg, s))
    for inst, c_cfg, s in candidates:
        opt = run_search("astar", "custom", inst, c_cfg, node_limit=40000, time_limit_sec=0.8)
        bad = run_search("astar", "inadmissible", inst, c_cfg, node_limit=40000, time_limit_sec=0.8)
        if opt.found and bad.found:
            delta = round(bad.total_cost - opt.total_cost, 3)
            gap_pct = round((delta / opt.total_cost) * 100.0, 2) if opt.total_cost > 0 else 0.0
            cand = {
                "seed": s,
                "optimal_cost": opt.total_cost,
                "inadmissible_cost": bad.total_cost,
                "cost_delta": delta,
                "gap_pct": gap_pct,
                "optimal_nodes": opt.nodes_expanded,
                "inadmissible_nodes": bad.nodes_expanded,
                "stamp": stamp("EXP-INADMISSIBLE", seed_override=s, config=cfg),
            }
            if inad_case is None or delta > inad_case["cost_delta"]:
                inad_case = cand
            if delta >= 2.0:
                break
    print(
        f"\n[Part B.4] Inadmissible 2.5x vs Optimal (seed {inad_case['seed']}): "
        f"opt={inad_case['optimal_cost']} ({inad_case['optimal_nodes']} nodes) vs "
        f"inad={inad_case['inadmissible_cost']} ({inad_case['inadmissible_nodes']} nodes) | "
        f"gap=+{inad_case['cost_delta']} (+{inad_case['gap_pct']}%)"
    )

    # 5. Part B.5 IDS vs A* Memory Limit Comparison
    mem_cfg = replace(
        cfg, rows=8, cols=8, num_stops=2, num_chargers=1, return_to_depot=False,
        assigned_twists=("wind_drift", "fog"), obstacle_ratio=0.14,
        ids_max_depth=22, node_limit=60000, time_limit_sec=0.6,
    )
    mem_inst = generate_city_instance(mem_cfg, cfg.seed ^ 0x4D454D)
    mem_tbl = PrecomputedTables(mem_inst, mem_cfg)
    base_a = run_search("astar", "manhattan_scaled", mem_inst, mem_cfg, tables=mem_tbl)
    a_peak = max(90, base_a.peak_memory_nodes)
    budgets = [max(40, int(a_peak * 0.32)), max(65, int(a_peak * 0.65)), max(100, int(a_peak * 1.15))]
    mem_rows = []
    for lim in budgets:
        r_ids = run_search("ids", "zero", mem_inst, mem_cfg, memory_limit_nodes=lim, tables=mem_tbl)
        r_ast = run_search("astar", "manhattan_scaled", mem_inst, mem_cfg, memory_limit_nodes=lim, tables=mem_tbl)
        mem_rows.append(
            {
                "memory_limit": lim,
                "ids_found": r_ids.found,
                "ids_cost": r_ids.total_cost if r_ids.found else None,
                "ids_peak_memory": r_ids.peak_memory_nodes,
                "ids_reason": r_ids.reason,
                "astar_found": r_ast.found,
                "astar_cost": r_ast.total_cost if r_ast.found else None,
                "astar_peak_memory": r_ast.peak_memory_nodes,
                "astar_reason": r_ast.reason,
                "stamp": stamp("TABLE-MEMORY", config=cfg),
            }
        )
    df_mem = pd.DataFrame(mem_rows)
    df_mem.to_csv(OUTPUT_DIR / "memory_comparison.csv", index=False)
    print("\n[Part B.5] IDS vs A* Under Memory Limits:")
    print(df_mem.drop(columns=["stamp"]).to_string(index=False))

    # 6. Part C.2 Primary + 20 CMS-Seeded Random Scenarios (Mean ± 95% CI)
    bench_cfg = replace(
        cfg,
        rows=min(cfg.rows, 11),
        cols=min(cfg.cols, 11),
        num_stops=min(cfg.num_stops, 3),
        max_fuel=min(cfg.max_fuel, 20),
        node_limit=12000,
        time_limit_sec=0.25,
        dls_limit=24,
        ids_max_depth=24,
    )
    seeds = [primary.seed] + [cfg.seed + i * 997 for i in range(1, 21)]
    bench_instances = [generate_city_instance(bench_cfg, s) for s in seeds]
    bench_tables = [PrecomputedTables(inst, bench_cfg) for inst in bench_instances]

    algo_specs = [
        ("bfs", "zero", "BFS"),
        ("ucs", "zero", "UCS"),
        ("dls", "zero", "DLS"),
        ("ids", "zero", "IDS"),
        ("greedy", "custom", "Greedy (HK-TC)"),
        ("astar", "custom", "A* (HK-TC)"),
    ]
    ci_rows = []
    for algo, h_name, label in algo_specs:
        costs, nodes, times, mems = [], [], [], []
        solved = 0
        for inst, tbl in zip(bench_instances, bench_tables):
            r = run_search(
                algo, h_name, inst, bench_cfg,
                node_limit=4000 if algo in ("dls", "ids") else 12000,
                time_limit_sec=0.12 if algo in ("dls", "ids") else 0.6,
                tables=tbl,
            )
            if r.found:
                solved += 1
                costs.append(r.total_cost)
            nodes.append(float(r.nodes_expanded))
            times.append(r.runtime_ms)
            mems.append(float(r.peak_memory_nodes))
        c_ci, n_ci, t_ci, m_ci = ci95_summary(costs), ci95_summary(nodes), ci95_summary(times), ci95_summary(mems)
        ci_rows.append(
            {
                "algorithm": label,
                "solved": solved,
                "total_scenarios": len(seeds),
                "cost_mean": c_ci["mean"],
                "cost_ci95": c_ci["ci95"],
                "nodes_mean": n_ci["mean"],
                "nodes_ci95": n_ci["ci95"],
                "runtime_mean_ms": t_ci["mean"],
                "runtime_ci95_ms": t_ci["ci95"],
                "memory_mean": m_ci["mean"],
                "memory_ci95": m_ci["ci95"],
                "stamp": stamp("TABLE-BENCHMARK-CI95", config=cfg),
            }
        )
    df_ci = pd.DataFrame(ci_rows)
    df_ci.to_csv(OUTPUT_DIR / "benchmark_ci95.csv", index=False)
    save_benchmark_chart(df_ci, OUTPUT_DIR / "benchmark_nodes_ci95.png", cfg)
    print("\n[Part C.2] 21-Scenario Benchmark (Mean ± 95% CI):")
    print(df_ci.drop(columns=["stamp"]).to_string(index=False))

    # 7. Part C.4 Ablation Study
    ref_res = run_search("astar", "manhattan_scaled", primary, cfg, node_limit=80000, time_limit_sec=5.0, tables=primary_tables)
    ref_nodes = max(1, ref_res.nodes_expanded)
    ablation_specs = [
        ("custom", "Custom Full (HK-TC)", "Held-Karp DP + fuel detour + cold-chain decay bounds"),
        ("custom_no_twist", "Ablation A: No Twist Terms", "Held-Karp DP only (fuel & decay bounds removed)"),
        ("custom_no_hk", "Ablation B: No Held-Karp", "Max-single-stop directed bound + twist bounds"),
        ("farthest_stop", "Baseline: Farthest Stop", "Cheapest-terrain scaled L1 to farthest remaining stop"),
        ("manhattan_scaled", "Baseline: Scaled Manhattan", "Cheapest-terrain scaled L1 to nearest remaining stop"),
    ]
    ab_rows = []
    for h_name, variant, desc in ablation_specs:
        r = ref_res if h_name == "manhattan_scaled" else run_search(
            "astar", h_name, primary, cfg, node_limit=80000, time_limit_sec=5.0, tables=primary_tables
        )
        red = round(((ref_nodes - r.nodes_expanded) / ref_nodes) * 100.0, 1)
        ab_rows.append(
            {
                "variant": variant,
                "description": desc,
                "solved": r.found,
                "cost": r.total_cost if r.found else None,
                "nodes_expanded": r.nodes_expanded,
                "runtime_ms": r.runtime_ms,
                "peak_memory": r.peak_memory_nodes,
                "node_reduction_pct": red,
                "stamp": stamp("TABLE-ABLATION", config=cfg),
            }
        )
    df_ab = pd.DataFrame(ab_rows)
    df_ab.to_csv(OUTPUT_DIR / "ablation.csv", index=False)
    print("\n[Part C.4] Ablation Study:")
    print(df_ab.drop(columns=["stamp", "description"]).to_string(index=False))

    # Save JSON summary
    summary = {
        "stamp": stamp("RESULTS-SUMMARY", config=cfg),
        "members": [{"name": n, "cms_id": c} for n, c in cfg.members],
        "seed": primary.seed,
        "instance": {
            "rows": primary.rows,
            "cols": primary.cols,
            "depot": primary.depot,
            "stops": primary.stops,
            "chargers": primary.chargers,
            "assigned_twists": list(cfg.assigned_twists),
            "third_twist": cfg.third_twist,
            "semester_project": {
                "rival_start": primary.rival_start,
                "rival_speed": primary.rival_speed,
                "slip_probability": primary.slip_probability,
            },
        },
        "part_a_benchmark": part_a_bench,
        "reflex_failure": {k: v for k, v in reflex.items() if k != "path"},
        "consistency": consistency,
        "primary_astar": {
            "found": astar_primary.found,
            "cost": astar_primary.total_cost,
            "steps": astar_primary.steps,
            "nodes_expanded": astar_primary.nodes_expanded,
            "peak_memory": astar_primary.peak_memory_nodes,
            "runtime_ms": astar_primary.runtime_ms,
        },
        "primary_greedy": {
            "found": greedy_primary.found,
            "cost": greedy_primary.total_cost,
            "steps": greedy_primary.steps,
            "nodes_expanded": greedy_primary.nodes_expanded,
            "peak_memory": greedy_primary.peak_memory_nodes,
            "runtime_ms": greedy_primary.runtime_ms,
        },
        "baselines": baseline_rows,
        "inadmissible_case": inad_case,
        "memory_comparison": mem_rows,
        "benchmark_ci95": ci_rows,
        "ablation": ab_rows,
    }
    (OUTPUT_DIR / "results_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")

    print("\n" + "=" * 88)
    print(f"All tables & plots saved to: {OUTPUT_DIR}")
    print(stamp("RUN-ALL-COMPLETE", config=cfg))
    print("=" * 88)


if __name__ == "__main__":
    main()

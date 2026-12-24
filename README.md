# CS-370 Artificial Intelligence — Open-Ended Lab (OEL)
## Autonomous Delivery Agent: Modelling and Route Planning

**Authors (Anonymized Public Copy):**
- **Author 1** — ID: `000001`
- **Author 2** — ID: `000002`

> Every console output, CSV table, PNG plot, web UI view, and report figure automatically includes the mandatory `stamp()` identification line (Section 3.5).

---

## Active Configuration
- **Grid City:** `20×20` weighted city, `4` delivery stops, `3` charging stations, return-to-depot enabled
- **Assigned Twist 1 (Section 3.2):** Fuel Limit with Charging Stations (`fuel_charging`)
- **Assigned Twist 2 (Section 3.2):** Rush-Hour Time-Varying Costs (`rush_hour`)
- **Proposed 3rd Twist (Section 3.3):** Perishable Cold-Chain Decay (`cold_chain`)
- **Custom Heuristic (Part B.3):** **HK-TC** — Held-Karp exact multi-stop DP + fuel-detour lower bound + exact cold-chain decay floor (provably admissible & consistent)

---

## Quick Start

### 1. Reproducible Python Suite (One Command — Part C.1)
```bash
pip install -r requirements.txt
python run_all.py
```
Reproduces all experiments and saves stamped deliverables to `outputs/`:
- `outputs/results_summary.json` — Full structured summary (all metrics + metadata)
- `outputs/baseline_comparison.csv` — Part B.3 HK-TC vs Baselines & UCS
- `outputs/memory_comparison.csv` — Part B.5 IDS vs A* under tight memory limits
- `outputs/benchmark_ci95.csv` — Part C.2 21 CMS-seeded scenarios (Mean ± 95% CI)
- `outputs/ablation.csv` — Part C.4 HK-TC component ablation study
- `outputs/route_comparison.png` — Part C.3 two-algorithm route visualization (stamped)
- `outputs/benchmark_nodes_ci95.png` — Nodes expanded chart with 95% CI error bars (stamped)

### 2. Interactive Web Workbench
```bash
npm install
npm run lint    # TypeScript check
npm test        # Unit tests (all 6 algorithms, consistency, all 8+3 twists)
npm run build   # Production build
npm run dev     # Launch workbench at http://localhost:3000
```

Features 3 streamlined tabs:
- **City Map:** Editable grid (`Walls` / `Road Cost`), all 6 from-scratch algorithms, clean replay slider, dual-route comparison overlay, simple reflex agent failure overlay, active rule badges, and collapsible **Viva Settings** drawer.
- **Model & Proof:** PEAS, 6-axis environment classification, Part A.1 speed test, formal search definition, HK-TC proof & live consistency checker.
- **Results:** Part B.3 baseline comparison table, 21-city Mean ± 95% CI benchmark + bar chart, Part B.4 inadmissible heuristic gap, Part B.5 IDS vs A* memory limits, and Part C.4 ablation study.

---

## Viva Adaptation (< 5 Minutes)
1. **Python:** Edit any field in `OELConfig` inside `config.py` (grid size, stops, fuel, rush-hour settings, twists) and run `python run_all.py`.
2. **Web UI:** Expand **Viva Settings (Grid & Twists)** inside **City Map** (or toggle **Walls / Road Cost** on the grid) to adapt live.

---

## Deliverables Checklist (Section 6 & Rubric)
| Rubric Criterion | Weight | Where Covered |
| :--- | :---: | :--- |
| Conceptual Understanding & Presentation | 20% | `report/ieee_report.md` Part A/B, **Model & Proof** tab |
| Implementation & Originality | 30% | `search_algos.py`, `oel_instance.py`, `src/engine/` (from-scratch) |
| Model Selection & Training | 20% | HK-TC heuristic, consistency test, `outputs/baseline_comparison.csv` |
| System Deployment & UI | 15% | `run_all.py`, stamped PNG plots, interactive web workbench |
| Documentation & Reporting | 15% | `report/ieee_report.md`, `outputs/benchmark_ci95.csv`, `outputs/ablation.csv` |

*No search libraries are used anywhere (`networkx` shortest-path, `simpleai`, AIMA, or `gym` solvers are strictly excluded per Section 5).*

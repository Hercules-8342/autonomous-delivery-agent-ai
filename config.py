"""
Single unified configuration for CS-370 AI Open-Ended Lab (OEL)
Autonomous Delivery Agent: Modelling and Route Planning.

Edit any parameter here during the viva and re-run `python run_all.py` in < 5 minutes.
"""
from __future__ import annotations

from dataclasses import dataclass
import hashlib
from typing import Tuple


def _fnv1a_32(text: str) -> int:
    h = 2166136261
    for ch in text:
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    return 37042 if h == 0 else h


def group_seed(members: Tuple[Tuple[str, str], ...]) -> int:
    """Deterministic CMS-ID seed matching src/engine/prng.ts (order-invariant)."""
    cms_joined = "-".join(sorted(cms.strip() for _, cms in members if cms.strip()))
    return _fnv1a_32(cms_joined or "CS370-DEFAULT")


@dataclass(frozen=True)
class OELConfig:
    members: Tuple[Tuple[str, str], ...] = (
        ("Author 1", "000001"),
        ("Author 2", "000002"),
    )
    rows: int = 20  # Official PDF range: 20-40
    cols: int = 20  # Official PDF range: 20-40
    num_stops: int = 4  # Official PDF range: 4-6
    num_chargers: int = 3
    obstacle_ratio: float = 0.16
    return_to_depot: bool = True

    # Two assigned twists from Section 3.2 of the OEL specification
    assigned_twists: Tuple[str, str] = ("fuel_charging", "rush_hour")
    max_fuel: int = 28
    rush_period: int = 6
    rush_window: int = 2
    rush_multiplier: float = 1.5
    fog_radius: int = 4
    toll_budget: int = 12
    toll_fee: int = 3
    wind_dir: str = "R"
    wind_penalty: float = 1.5

    # Proposed third twist (Section 3.3): Perishable Cold-Chain Decay
    enable_third_twist: bool = True
    third_twist: str = "cold_chain"
    cold_chain_alpha: float = 0.25
    fragile_turn_penalty: float = 0.5
    elevation_slope_penalty: float = 0.5

    # Search resource limits
    dls_limit: int = 45
    ids_max_depth: int = 55
    node_limit: int = 50000
    time_limit_sec: float = 1.2

    @property
    def seed(self) -> int:
        return group_seed(self.members)


CONFIG = OELConfig()


def has_twist(config: OELConfig, twist: str) -> bool:
    return twist in config.assigned_twists


def format_members(config: OELConfig = CONFIG) -> str:
    return ", ".join(f"{name} ({cms})" for name, cms in config.members)


def config_fingerprint(config: OELConfig = CONFIG) -> str:
    key = "|".join(
        [
            str(config.seed),
            f"{config.rows}x{config.cols}",
            f"S{config.num_stops}",
            "R1" if config.return_to_depot else "R0",
            "+".join(config.assigned_twists),
            config.third_twist if config.enable_third_twist else "N3",
        ]
    )
    return f"{_fnv1a_32(key):08x}"[:6].upper()


def stamp(tag: str, seed_override: int | None = None, config: OELConfig = CONFIG) -> str:
    """
    Identification helper required on EVERY table, plot, console output,
    and report figure (CS-370 OEL Specification Section 3.5).
    """
    s = config.seed if seed_override is None else seed_override
    roster = format_members(config)
    fp = config_fingerprint(config)
    return f"CS-370 OEL | {roster} | Seed {s} | CFG-{fp} | {tag}"

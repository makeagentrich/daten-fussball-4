#!/usr/bin/env python3
"""Build UI payload from the Talent Hunter engine."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def main() -> None:
    cmd = [sys.executable, "-m", "engine.pipeline", "--client", "dc_united"]
    if "--consolidate" in sys.argv:
        cmd.append("--consolidate")
    if "--skip-export" in sys.argv:
        cmd.append("--skip-export")
    subprocess.run(cmd, check=True, cwd=ROOT)


if __name__ == "__main__":
    main()

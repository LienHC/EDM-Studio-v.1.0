"""Run every test file, six at a time: python tools/run_tests.py"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import os
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
ENV = {**os.environ, "PYTHONPATH": str(ROOT / "tests")}


def run(path):
    done = subprocess.run([sys.executable, "-X", "utf8", "-m", "unittest", f"tests.{path.stem}"], cwd=ROOT, env=ENV,
                          capture_output=True, text=True, encoding="utf-8", errors="replace")
    return path.stem, done.returncode, done.stderr


files = sorted((ROOT / "tests").glob("test_*.py"), key=lambda path: -path.stat().st_size)
total, failed = 0, []
with ThreadPoolExecutor(6) as pool:
    for name, code, text in pool.map(run, files):
        found = re.search(r"Ran (\d+) test", text)
        total += int(found[1]) if found else 0
        if code or not found:
            failed.append(name)
            print(text)
print(f"{total} tests in {len(files)} files. " + (f"FAILED: {', '.join(failed)}" if failed else "OK"))
sys.exit(bool(failed))

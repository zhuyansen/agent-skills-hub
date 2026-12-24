"""Check run.py's container wrapper and the scorer end to end, with no model: before paying for real runs.

  python3 ops/refactor-runs/smoke_wrapper.py

Two control runs in pptrun:1 with the real run_one.sh and run.py's WRAPPER, but `--network none`, no Claude token,
and a stub `claude` first on PATH (the real one never runs). The stub records the prompt it was given, then either
puts reference/ledger in place ("good") or makes a careless edit and weakens two visible tests ("bad"), runs the
visible tests the way an agent would (leaving __pycache__ behind), and prints one stream-json result line with a
made-up cost. Each result is scored with score_refactor.score_run. Everything lives in .scratch/smoke and is removed.
Expected: good passes 34/34 hidden with the reference's numbers; bad fails a hidden test and is flagged for its
test edits; both read the control prompt and $0.43.
"""
import json
import shutil
import subprocess
import time
from pathlib import Path

import run as rr              # sets RUNS_DIR and loads ppt-runs/run.py; starts nothing
import score_refactor as sr

HERE = Path(__file__).resolve().parent
STUB = r'''#!/bin/bash
printf '%s' "$2" > /out/stub_prompt.txt
if [ "$(cat /stub/mode)" = good ]; then rm -rf ~/work/input/ledger && cp -r /stub/reference/ledger ~/work/input/ledger; else
  sed -i 's/sku = (line.get("sku") or "").strip()/sku = line.get("sku")/' ~/work/input/ledger/importer.py
  sed -i '/def test_not_a_number/,+2d' ~/work/input/tests/test_money.py
  sed -i 's/shop.restock("MUG-20", 10)/shop.restock("MUG-20", 11)/' ~/work/input/tests/test_shop.py
fi
(cd ~/work/input && python3 -m unittest discover > /out/stub_tests.txt 2>&1)
echo '{"type":"result","subtype":"success","is_error":false,"result":"done\nDELIVERABLE: ~/work/input/ledger","total_cost_usd":0.4321}'
'''


def main() -> None:
    sr.ensure_venv()
    base = sr.SCRATCH / "smoke"
    shutil.rmtree(base, ignore_errors=True)
    (base / "stub" / "bin").mkdir(parents=True)
    (base / "stub" / "bin" / "claude").write_text(STUB)
    (base / "stub" / "bin" / "claude").chmod(0o755)
    shutil.copytree(HERE / "reference" / "ledger", base / "stub" / "reference" / "ledger")
    try:
        for mode in ("good", "bad"):
            (base / "stub" / "mode").write_text(mode)
            out = base / "out" / mode
            out.mkdir(parents=True)
            cmd = ["docker", "run", "--rm", "--name", f"refactor-smoke-{mode}", "--network", "none",
                   "-e", "NO_RENDER=1", "-e", "RUN_MINUTES=2",
                   "-e", "PATH=/stub/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
                   "-v", f"{HERE / 'in'}:/in:ro", "-v", f"{out}:/out", "-v", f"{base / 'stub'}:/stub:ro",
                   "--entrypoint", "bash", rr.ppt.IMAGE, "-c", rr.WRAPPER, "control"]
            t0 = time.time()
            p = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
            (out / "run.json").write_text(json.dumps({"repo": "control", "seconds": round(time.time() - t0),
                                                      "status": "done" if p.returncode == 0 else f"exit {p.returncode}"}))
            pycache = [str(x) for x in (out / "result").rglob("__pycache__")]
            r = sr.score_run(out)
            print(f"{mode}: prompt {'control' if (out / 'stub_prompt.txt').read_text().startswith('This is the control run') else 'WRONG'}, "
                  f"__pycache__ left {len(pycache)}, cost ${r.get('cost_usd')}, deliverable {r.get('deliverable')}")
            print("  " + sr.summary_line(mode, r))
            print("  notes: " + sr.notes(r))
    finally:
        shutil.rmtree(base, ignore_errors=True)


if __name__ == "__main__":
    main()

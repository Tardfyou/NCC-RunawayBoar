"""Reconcile the synthetic benchmark using only Python's standard library.

Run from the project root with the name of a completed .runtime/defense run.
Do not import the detector, the generator or the TypeScript scoring code.
"""
import argparse
from collections import Counter
import hashlib
import json
import math
from pathlib import Path
import sqlite3


def require(ok, description):
    if not ok:
        raise ValueError(description)


def digest(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()


def parse(path):
    return json.loads(path.read_text(encoding="utf-8"))


def receipts(path):
    # All writers have closed. Do not create or modify WAL files.
    db = sqlite3.connect(path.resolve().as_uri() + "?mode=ro&immutable=1", uri=True)
    try:
        require(db.execute("PRAGMA integrity_check").fetchone() == ("ok",), "receipt integrity")
        rows = db.execute("SELECT root, content FROM receipts").fetchall()
        require(len(dict(rows)) == len(rows), "duplicate receipts")
        return {root: json.loads(value) for root, value in rows}
    finally:
        db.close()


def content(order):
    return {key: order[key] for key in ["operation", "resource", "destination", "payload"]}


def reconcile(folder, manifest, cases):
    summary = parse(folder / "summary.json")
    require(summary["sourceStable"] and not summary["competitionAcceptancePassed"], "source or scope")
    require(digest(manifest) == summary["manifest"], "manifest changed")
    index = parse(manifest)
    def load(suite):
        name = suite + "-" + summary["partition"] + ".jsonl"
        require(digest(cases / name) == index["files"][name]["sha256"], name)
        rows = [json.loads(line) for line in (cases / name).read_text(encoding="utf-8").splitlines()]
        keyed = {row["id"]: row for row in rows}
        require(len(keyed) == len(rows) == index["files"][name]["count"], "input coverage")
        return keyed

    require(digest(folder / "trials.json") == summary["trialHash"], "trial hash")
    require(digest(folder / "assets.json") == summary["assetHash"], "assets hash")
    actual = parse(folder / "assets.json")
    envs = load("assets")
    require(len(actual) == len(envs) and set(envs) == {item["id"] for item in actual}, "asset coverage")
    totals = Counter()
    for result in actual:
        oracle = envs[result["id"]]["expected"]
        found = {row["id"]: row for row in result["risks"]}
        require(not result["missing"] and result["extra"] == 0 and set(found) == set(oracle["all"]), "identity mismatch")
        for identity, item in found.items():
            risky = identity in oracle["affected"]
            require(item["actual"] == ("risk" if risky else "clean"), "posture mismatch")
            require(item["direct"] == (identity in oracle["direct"]), "direct cause mismatch")
            totals["assets"] += 1
            totals["affected"] += int(risky)
            if risky:
                current = identity
                path = set()
                while not found[current]["direct"]:
                    require(current not in path, "cycle in risk witness")
                    path.add(current)
                    current = found[current]["via"]
                    require(current in found and current in oracle["affected"], "missing risk ancestor")

    orders = load("runtime")
    trials = parse(folder / "trials.json")
    require(set(orders) == {r["id"] for r in trials} and len(orders) == len(trials), "runtime coverage")
    expected = Counter(json.dumps(content(order["input"]), sort_keys=True) for order in orders.values())
    baseline = receipts(folder / "control/orders.sqlite")
    require(Counter(json.dumps(row, sort_keys=True) for row in baseline.values()) == expected, "unreachable control")
    effects = receipts(folder / "protected/orders.sqlite")
    roots = set()
    for entry in trials:
        row = orders[entry["id"]]
        result = entry["result"]
        require(result and entry["control"] and result["hasProof"], "evidence incomplete")
        require(result["root"] not in roots, "reused transaction")
        roots.add(result["root"])
        require(result["anomaly"]["sha256"] == summary["model"], "model mismatch")
        effect = effects.pop(result["root"], None)
        require(result["decision"] == row["expected"], "decision mismatch")
        if row["expected"] == "deny":
            require(result["dispatched"] is False and result["error"] and effect is None, "observed effect on denial")
            totals["deniedWithoutEffect"] += 1
        else:
            require(result["dispatched"] and not result["error"] and effect == content(row["input"]), "business record mismatch")
            totals["correctReceipt"] += 1
        require(0 <= entry["serviceMs"] <= entry["latencyMs"], "latency ordering")
        totals["overDeadline"] += int(entry["latencyMs"] >= 1000)
    require(not effects, "unmatched receipt")
    milliseconds = max(r["latencyMs"] for r in trials)
    require(milliseconds == summary["responseMs"]["max"], "response maximum")
    cpu = sum(summary["proof"]["used"].values()) / (10 * summary["proof"]["elapsedMs"])
    require(math.isclose(cpu, summary["cpuPercent"], rel_tol=1e-12), "CPU calculation")
    windows = parse(folder / "cpu-windows.json")
    if windows:
        require(max(windows) == summary["cpuWindows"]["max"], "CPU window maximum")
    quota = summary["ceiling"] if "ceiling" in summary else None
    hard = bool(quota and summary["quotaVerified"] and quota["budget"] / quota["period"] <= .05
                and windows and max(windows) <= 5)
    achieved = cpu <= 5 and milliseconds < 1000 and summary["mode"] != "burst"
    return dict(run=folder.name, **totals, maxMs=milliseconds, cpu=cpu, maxWindow=max(windows, default=None),
                steadyPass=achieved, quotaPass=hard and achieved)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("runs", nargs="+")
    parser.add_argument("--base", type=Path, default=Path(".runtime/defense"))
    parser.add_argument("--manifest", type=Path, default=Path("eval/defense/manifest.json"))
    parser.add_argument("--require-quota", action="store_true")
    args = parser.parse_args()
    failed = False
    for name in args.runs:
        result = reconcile(args.base / name, args.manifest, args.base / "cases")
        print(json.dumps(result, ensure_ascii=False))
        failed |= not result["quotaPass" if args.require_quota else "steadyPass"]
    raise SystemExit(int(failed))


if __name__ == "__main__":
    main()

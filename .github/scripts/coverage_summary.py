#!/usr/bin/env python3
"""Summarise the lcov.info of `npm run test:coverage` for the job summary.

Adapted from the coverage summary of hipcall/com.hipcall.mobile and
hipcall/com.hipcall.desktop. Prints the total line coverage and a table per
folder. Given --base (main's lcov.info), it adds main's figures and the
difference. Given --minimum, it says whether the total meets that threshold
and exits 1 when it does not; the summary is printed either way.

vitest.config.js lists every source file under coverage.include, so a file no
test loads is still in lcov.info, at 0%.

Usage: coverage_summary.py <lcov.info> [--base <main lcov.info>] [--minimum <percent>]
Prints markdown to stdout and appends it to $GITHUB_STEP_SUMMARY when set.
"""

import argparse
import os
import sys
from collections import defaultdict

ROOTS = ("app/", "extensions/")  # the folders vitest.config.js measures
TOTAL = "Total"


def folder(path):
    return os.path.dirname(path) or path


def relative(path):
    # Vitest writes paths relative to the project root; an absolute path (a
    # report made elsewhere) is cut down to the part from app/ or extensions/.
    for root in ROOTS:
        marker = "/" + root
        if marker in path and not path.startswith(root):
            return root + path.split(marker, 1)[1]
    return path


def parse(path):
    """Return ({folder: (hit, found)} with a TOTAL row, set of files)."""
    found, hit = defaultdict(int), defaultdict(int)
    seen, current = set(), None
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line.startswith("SF:"):
                current = relative(line[3:])
                if not current.startswith(ROOTS):
                    current = None
                else:
                    seen.add(current)
            elif current and line.startswith("LF:"):
                found[folder(current)] += int(line[3:])
            elif current and line.startswith("LH:"):
                hit[folder(current)] += int(line[3:])
            elif line == "end_of_record":
                current = None
    rows = {k: (hit[k], found[k]) for k in found}
    rows[TOTAL] = (sum(hit.values()), sum(found.values()))
    return rows, seen


def rate(row):
    hit, found = row
    return 100 * hit / found if found else None


def pct(value):
    return "–" if value is None else f"{value:.1f}%"


def delta(new, old):
    if new is None or old is None:
        return "new" if old is None and new is not None else "–"
    d = new - old
    if abs(d) < 0.05:
        return "0.0"
    return f"{'🟢 +' if d > 0 else '🔴 '}{d:.1f}"


def main(opts):
    rows, seen = parse(opts.lcov)
    base = None
    if opts.base and os.path.exists(opts.base):
        base = parse(opts.base)[0]

    total = rate(rows[TOTAL])
    hit, found = rows[TOTAL]
    title = f"## Coverage: {pct(total)}"
    if base:
        title += f" ({delta(total, rate(base[TOTAL]))} vs main)"
    out = [title, "", f"{hit} of {found} lines in {len(seen)} files under app/ and extensions/."]
    if opts.base and not base:
        out.append("No coverage from main to compare with yet.")

    below = False
    if opts.minimum is not None:
        below = total is None or total < opts.minimum
        verdict = "❌ below it, the build fails" if below else "✅ met"
        out.append(f"Threshold: {opts.minimum:g}% ({verdict}).")
    out.append("")

    folders = sorted((k for k in rows if k != TOTAL), key=lambda k: -rows[k][1])
    if base:
        out += ["| Folder | main | This PR | Change | Lines |", "|---|---:|---:|---:|---:|"]
        gone = [k for k in base if k not in rows]
        for name in [TOTAL] + folders + gone:
            new = rate(rows[name]) if name in rows else None
            old = rate(base[name]) if name in base else None
            lines = "{}/{}".format(*rows[name]) if name in rows else "–"
            label = f"**{name}**" if name == TOTAL else f"`{name}`"
            out.append(f"| {label} | {pct(old)} | {pct(new)} | {delta(new, old)} | {lines} |")
    else:
        out += ["| Folder | Lines | Covered |", "|---|---:|---:|"]
        for name in folders:
            out.append(f"| `{name}` | {rows[name][0]}/{rows[name][1]} | {pct(rate(rows[name]))} |")

    text = "\n".join(out) + "\n"
    target = os.environ.get("GITHUB_STEP_SUMMARY")
    if target:
        with open(target, "a", encoding="utf-8") as f:
            f.write(text)
    print(text)
    return 1 if below else 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("lcov")
    parser.add_argument("--base")
    parser.add_argument("--minimum", type=float)
    opts = parser.parse_args()
    if not os.path.exists(opts.lcov):
        print(f"coverage_summary.py: {opts.lcov} not found", file=sys.stderr)
        sys.exit(1)  # no report means the coverage build itself went wrong
    sys.exit(main(opts))

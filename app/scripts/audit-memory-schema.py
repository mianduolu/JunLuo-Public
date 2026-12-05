#!/usr/bin/env python3
"""Execute the memory base schema and inspect hot-path query plans.

Usage (from app/): python scripts/audit-memory-schema.py
"""
from __future__ import annotations

import re
import sqlite3
import sys
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
SOURCE = APP / "src" / "memory" / "memoryBaseSchema.ts"

QUERIES = {
    "queue-by-updated-at": "SELECT id FROM memories ORDER BY updated_at ASC, id ASC LIMIT 20",
    "lifecycle-by-type": "SELECT id FROM memories WHERE type = 'dynamic' ORDER BY updated_at ASC, id ASC LIMIT 20",
    "weekly-by-source-date": "SELECT id FROM memories WHERE source = 'weekly-context' AND date = '2026-10-27' ORDER BY updated_at DESC, id ASC LIMIT 1",
    "decay-by-last-active": "SELECT id FROM memories WHERE last_active_at < 1000 ORDER BY last_active_at ASC, id ASC LIMIT 50",
}


def main() -> int:
    text = SOURCE.read_text("utf-8")
    match = re.search(r"MEMORY_BASE_SCHEMA_SQL\s*=\s*`([\s\S]*?)`;", text)
    if not match:
        print("MEMORY_BASE_SCHEMA_SQL not found", file=sys.stderr)
        return 1
    schema = match.group(1)
    db = sqlite3.connect(":memory:")
    db.executescript(schema)
    indexes = [row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_memories_%' ORDER BY name")]
    print("memories indexes:", ", ".join(indexes))
    failed = 0
    for name, query in QUERIES.items():
        plan = [row[-1] for row in db.execute("EXPLAIN QUERY PLAN " + query)]
        line = " | ".join(plan)
        print(f"{name}: {line}")
        # An ordered scan of a covering index is still an index scan; only a
        # bare full-table scan is a regression.
        if re.search(r"SCAN memories(?! USING)", line):
            failed += 1
    if failed:
        print(f"\n{failed} hot-path queries still scan the full memories table.", file=sys.stderr)
        return 1
    print(f"\n{len(QUERIES)} hot-path query plans use an index.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

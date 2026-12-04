"""검증된 배치 SQLite에서 운영용 해설 문장만 내보낸다."""

from __future__ import annotations

import argparse
from contextlib import closing
import json
from pathlib import Path
import sqlite3
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ukeire_dojo.explanations import SCHEMA, problem_key  # noqa: E402
from ukeire_dojo.server import public_problem  # noqa: E402


def reader(path: Path) -> sqlite3.Connection:
    connection = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)
    connection.row_factory = sqlite3.Row
    return connection


def entries(bank: sqlite3.Connection, batches: list[Path]):
    for batch in batches:
        with closing(reader(batch)) as source:
            for item in source.execute("SELECT problem_id, evidence_json, claims_json FROM explanations"):
                pid = item["problem_id"]
                row = bank.execute("SELECT * FROM problems WHERE id = ?", (pid,)).fetchone()
                if row is None:
                    raise ValueError(f"unknown problem {pid}")
                problem = public_problem(row)
                evidence = json.loads(item["evidence_json"])
                context = ("round", "honba", "junme", "seat", "draw")
                facts, baseline = evidence["evidence"][:2]
                if evidence["problem_id"] != pid or any(problem[k] != evidence[k] for k in context):
                    raise ValueError(f"problem context mismatch for {pid}")
                if [p["score"] for p in problem["players"]] != baseline["scores"]:
                    raise ValueError(f"baseline scores mismatch for {pid}")
                tiles = [facts[label]["tile"].rstrip("r") for label in ("A", "B")]
                if tiles[0] != row["ai_best"] or tiles[1] not in json.loads(row["eff_best"]):
                    raise ValueError(f"candidate mismatch for {pid}")
                efficiency = json.loads(row["efficiency"])
                for label, tile in zip(("A", "B"), tiles, strict=True):
                    if any(facts[label][key] != efficiency[tile][key] for key in ("shanten", "ukeire", "tiles")):
                        raise ValueError(f"efficiency mismatch for {pid}")
                claims = [claim["text"] for claim in json.loads(item["claims_json"])]
                if not claims or not all(isinstance(text, str) and text.strip() for text in claims):
                    raise ValueError(f"empty explanation for {pid}")
                yield problem_key(row), json.dumps(claims, ensure_ascii=False, separators=(",", ":"))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bank", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("batches", nargs="+", type=Path)
    args = parser.parse_args()
    if args.output.resolve() in {path.resolve() for path in [args.bank, *args.batches]}:
        parser.error("output must be separate from all input databases")
    with TemporaryDirectory(dir=args.output.parent) as directory:
        staged = Path(directory) / "trainer-explanations.sqlite"
        with closing(reader(args.bank)) as bank, closing(sqlite3.connect(staged)) as output:
            output.executescript(SCHEMA)
            with output:
                output.executemany("INSERT INTO trainer_explanations VALUES (?, ?)", entries(bank, args.batches))
                count = output.execute("SELECT COUNT(*) FROM trainer_explanations").fetchone()[0]
                if not count or output.execute("PRAGMA integrity_check").fetchone() != ("ok",):
                    raise ValueError("explanation export is empty or invalid")
        staged.replace(args.output)
    print(f"Exported {count} explanations to {args.output}")


if __name__ == "__main__":
    main()

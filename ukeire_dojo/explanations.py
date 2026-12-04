"""채점이 끝난 문제에 해당하는 엡실론 시나리오 해설을 읽는다."""

from __future__ import annotations

from contextlib import closing
from hashlib import sha256
import json
import sqlite3
from pathlib import Path

SCHEMA = """
CREATE TABLE trainer_explanations (
    problem_key TEXT PRIMARY KEY,
    claims TEXT NOT NULL CHECK(json_valid(claims))
);
"""


def problem_key(row: sqlite3.Row) -> str:
    # 문제은행을 다시 구축하면 숫자 ID가 바뀔 수 있으므로 원본 위치와 분석값을 사용한다.
    fields = [row[k] for k in ("source", "round_index", "honba", "step", "seat")]
    fields.extend(json.loads(row[k]) for k in ("state", "efficiency", "ai"))
    fields.extend((row["ai_best"], row["ai_best_riichi"], sorted(json.loads(row["eff_best"]))))
    serialized = json.dumps(fields, sort_keys=True, separators=(",", ":"))
    return sha256(serialized.encode()).hexdigest()


def find_explanation(path: Path, row: sqlite3.Row) -> list[str] | None:
    if not path.is_file():
        return None
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        result = db.execute(
            "SELECT claims FROM trainer_explanations WHERE problem_key = ?", (problem_key(row),)
        ).fetchone()
    if result is None:
        return None
    claims = json.loads(result[0])
    if not isinstance(claims, list) or not claims or not all(isinstance(text, str) and text.strip() for text in claims):
        raise ValueError("invalid trainer explanation")
    return claims

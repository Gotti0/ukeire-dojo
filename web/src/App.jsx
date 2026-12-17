import { useCallback, useEffect, useState } from "react";
import { isMuted, playDiscard, setMuted } from "./discardFx.js";
import Explanation from "./Explanation.jsx";
import GameTable, { POSITIONS, RELATIVE, WINDS } from "./GameTable.jsx";
import HelpPage from "./HelpPage.jsx";
import Multiplayer from "./Multiplayer.jsx";
import ResultTable from "./ResultTable.jsx";
import { Melds, Tile } from "./TileView.jsx";
import { sortTiles, tileName, tileType } from "./tiles.js";

const ROUND_WIND = { E: "동", S: "남", W: "서", N: "북" };
const REPO_URL = "https://github.com/Gotti0/ukeire-dojo";

const DEFAULT_FILTERS = { minLoss: "0.01", disagree: "mix", oppRiichi: "any", menzen: "any", adaptive: "1" };
const PRACTICE_LABELS = {
  opp_riichi: "상대 리치 대응",
  open_hand: "울기 손",
  closed_hand: "문전 손",
};

// 문제에는 상대 손패 수가 없다. 출제 시점은 내 판단이라 상대는 모두 쯔모 전이므로 13장에서 울기 한 번당 3장을 뺀다.
function trainerSeats(problem) {
  return POSITIONS.map((position, offset) => {
    const seat = (problem.seat + offset) % 4;
    const player = problem.players[seat];
    return {
      position,
      seat,
      rel: RELATIVE[offset],
      wind: WINDS[(seat - problem.dealer + 4) % 4],
      name: null,
      score: player.score,
      riichi: player.riichi,
      doubleRiichi: false,
      river: player.river,
      melds: player.melds,
      concealed: 13 - 3 * player.melds.length,
      active: offset === 0,
      badges: null,
    };
  });
}

function Hand({ problem, result, onDiscard, onHover, busy }) {
  const legal = new Set(problem.legal);
  const marksFor = (code) => {
    if (!result) return [!legal.has(tileType(code)) && "blocked"];
    const type = tileType(code);
    return [
      type === result.tile && "chosen",
      type === result.ai_best && "ai-best",
      result.eff_best.includes(type) && "eff-best",
    ];
  };
  const tileButton = (code, key) => (
    <Tile
      key={key}
      code={code}
      marks={marksFor(code)}
      disabled={busy || Boolean(result) || !legal.has(tileType(code))}
      onHover={onHover}
      onClick={() => onDiscard(code)}
    />
  );
  return (
    <div className="hand">
      {sortTiles(problem.hand).map((code, i) => tileButton(code, i))}
      {problem.draw && <span className="draw-gap" />}
      {problem.draw && tileButton(problem.draw, "draw")}
    </div>
  );
}

const fmt = (v) => (v === null || v === undefined ? "—" : v.toFixed(3));

function Result({ problem, result, onNext }) {
  const verdict = result.matches_ai
    ? "AI 최선과 같습니다."
    : `AI 최선은 ${tileName(result.ai_best)}${result.ai_best_riichi ? "(리치)" : ""}입니다. 고른 수의 손실 ${fmt(result.chosen_ai_loss)}`;
  return (
    <div className="result">
      <div className={`verdict ${result.matches_ai ? "good" : "bad"}`}>{verdict}</div>
      {result.mistake_kind && <div className="muted">기록된 오답 유형 · {PRACTICE_LABELS[result.mistake_kind]}</div>}
      <div className="muted">
        효율 최선: {result.eff_best.map(tileName).join(", ")}
        {result.matches_efficiency ? " (고른 수가 효율 최선)" : ""} · 효율 최선의 AI 손실 {fmt(result.eff_loss)}
      </div>
      <ResultTable label="후보 타패 채점 결과">
        <thead>
          <tr>
            <th>버릴 패</th>
            <th>AI 손실</th>
            <th>리치 시</th>
            <th>샨텐</th>
            <th>유효패</th>
            <th>유효 종류</th>
          </tr>
        </thead>
        <tbody>
          {result.table.map((row) => (
            <tr
              key={row.tile}
              className={[row.tile === result.tile && "chosen-row", row.tile === result.ai_best && "ai-row"].filter(Boolean).join(" ")}
            >
              <td>
                <Tile code={row.tile} small /> {tileName(row.tile)}
              </td>
              <td>{fmt(row.ai_loss)}</td>
              <td>{fmt(row.ai_riichi)}</td>
              <td>{row.shanten === 0 ? "텐파이" : row.shanten}</td>
              <td>{row.ukeire}</td>
              <td className="waits">{row.waits.map(tileName).join(" ")}</td>
            </tr>
          ))}
        </tbody>
      </ResultTable>
      <p className="muted small-text">
        손실은 Epsilon-Prism v760이 추정한 순위 효용(1~4위 = 2/3, 1/3, 0, −1)의 최선수 대비 차이입니다. 유효패는 내 손패와 보이는 패를 뺀 남은
        장수입니다.
      </p>
      <Explanation problem={problem} result={result} />
      <button type="button" className="next" onClick={() => onNext()}>
        다음 문제 (Enter)
      </button>
    </div>
  );
}

function PracticeStats({ practice }) {
  if (!practice) return null;
  return (
    <details className="practice-stats">
      <summary>내 유형별 풀이 통계</summary>
      <table>
        <thead>
          <tr><th scope="col">유형</th><th scope="col">푼 문제</th><th scope="col">오답</th><th scope="col">오답률</th></tr>
        </thead>
        <tbody>
          {Object.entries(PRACTICE_LABELS).map(([kind, label]) => {
            const { answered, mistakes } = practice.kinds[kind];
            return (
              <tr key={kind}>
                <th scope="row">{label}</th><td>{answered}</td><td>{mistakes}</td>
                <td>{answered ? `${((100 * mistakes) / answered).toFixed(0)}%` : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="muted small-text">
        AI 손실 {practice.mistake_loss} 이상을 오답으로 기록합니다. 상대 리치가 있으면 상대 리치 대응으로 집계합니다.
      </p>
    </details>
  );
}

function Filters({ filters, onChange, busy }) {
  const select = (key, label, options) => (
    <label>
      {label}
      <select disabled={busy} value={filters[key]} onChange={(e) => onChange({ ...filters, [key]: e.target.value })}>
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="filters">
      {select("minLoss", "판단 손실 ≥", [["0", "0"], ["0.005", "0.005"], ["0.01", "0.01"], ["0.02", "0.02"], ["0.05", "0.05"]])}
      {select("disagree", "효율·AI", [["mix", "섞어서(같은 문제 1/3)"], ["1", "갈리는 문제만"], ["any", "전부"], ["0", "같은 문제만"]])}
      {select("oppRiichi", "상대 리치", [["any", "상관없음"], ["1", "있음"], ["0", "없음"]])}
      {select("menzen", "내 손", [["any", "상관없음"], ["1", "문전"], ["0", "울기"]])}
      {select("adaptive", "출제 방식", [["1", "약점 우선"], ["0", "균등 출제"]])}
    </div>
  );
}

function isHelpPage() {
  return window.location.pathname === "/help" || window.location.pathname === "/help/";
}

function initialMode() {
  if (new URLSearchParams(window.location.search).get("room")) return "multiplayer";
  try {
    if (sessionStorage.getItem("ukeire_mp_session")) return "multiplayer";
  } catch {
    // 무시한다.
  }
  return "trainer";
}

export default function App() {
  const [helpOpen, setHelpOpen] = useState(isHelpPage);
  const [mode, setMode] = useState(() => isHelpPage() ? null : initialMode());
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [problem, setProblem] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [score, setScore] = useState({ solved: 0, aiMatch: 0, lossSum: 0 });
  const [practice, setPractice] = useState(null);
  const [muted, setMutedState] = useState(isMuted);
  const [hoverTile, setHoverTile] = useState(null);

  useEffect(() => {
    const readPage = () => {
      const help = isHelpPage();
      setHelpOpen(help);
      if (!help) setMode((current) => current ?? initialMode());
    };
    window.addEventListener("popstate", readPage);
    return () => window.removeEventListener("popstate", readPage);
  }, []);

  const navigate = (nextMode) => {
    const openingHelp = nextMode === null;
    if (openingHelp !== helpOpen) {
      const url = new URL(window.location.href);
      url.pathname = openingHelp ? "/help" : "/";
      window.history.pushState(null, "", url);
      setHelpOpen(openingHelp);
    }
    if (!openingHelp) setMode(nextMode);
  };

  const load = useCallback(async (signal) => {
    setBusy(true);
    setError(null);
    setResult(null);
    setHoverTile(null);
    const query = new URLSearchParams({
      min_loss: filters.minLoss,
      disagree: filters.disagree,
      opp_riichi: filters.oppRiichi,
      menzen: filters.menzen,
      adaptive: filters.adaptive,
    });
    try {
      const response = await fetch(`/api/problem?${query}`, { signal });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || response.statusText);
      setProblem(body);
      setPractice(body.practice ?? null);
    } catch (e) {
      if (signal?.aborted) return;
      setProblem(null);
      setError(String(e.message || e));
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }, [filters]);

  useEffect(() => {
    if (mode !== "trainer") return undefined;
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load, mode]);

  const discard = async (code) => {
    // 채점 응답을 기다리면 소리가 늦으므로 클릭 즉시 낸다.
    playDiscard();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: problem.id, tile: code, attempt_id: problem.attempt_id }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || response.statusText);
      setResult(body);
      if (body.practice) setPractice(body.practice);
      setScore((s) => ({
        solved: s.solved + 1,
        aiMatch: s.aiMatch + (body.matches_ai ? 1 : 0),
        lossSum: s.lossSum + body.chosen_ai_loss,
      }));
    } catch (e) {
      setError(String(e.message || e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (helpOpen || mode !== "trainer") return undefined;
    const onKey = (e) => {
      if (e.key === "Enter" && result && !busy && !e.target.closest?.("button, select, input, textarea, summary")) load();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [helpOpen, mode, result, busy, load]);

  return (
    <div className="app">
      <header>
        <h1>ukeire-dojo</h1>
        <nav className="mode-tabs" aria-label="화면 전환">
          <button
            type="button"
            className={!helpOpen && mode === "trainer" ? "tab active" : "tab"}
            aria-current={!helpOpen && mode === "trainer" ? "page" : undefined}
            onClick={() => navigate("trainer")}
          >
            패효율 트레이너
          </button>
          <button
            type="button"
            className={!helpOpen && mode === "multiplayer" ? "tab active" : "tab"}
            aria-current={!helpOpen && mode === "multiplayer" ? "page" : undefined}
            onClick={() => navigate("multiplayer")}
          >
            동풍전 멀티플레이
          </button>
          <button
            type="button"
            className={helpOpen ? "tab active" : "tab"}
            aria-current={helpOpen ? "page" : undefined}
            onClick={() => navigate(null)}
          >
            도움말
          </button>
        </nav>
        {!helpOpen && mode === "trainer" && (
          <span className="muted">
            푼 문제 {score.solved} · AI 일치 {score.aiMatch} · 평균 손실 {score.solved ? (score.lossSum / score.solved).toFixed(3) : "—"}
          </span>
        )}
        <button
          type="button"
          className="sound-toggle"
          aria-pressed={!muted}
          onClick={() => {
            setMuted(!muted);
            setMutedState(!muted);
          }}
        >
          {muted ? "효과음 꺼짐" : "효과음 켜짐"}
        </button>
        <a className="repo-link" href={REPO_URL} target="_blank" rel="noopener noreferrer">
          GitHub
        </a>
      </header>
      {helpOpen && <HelpPage onNavigate={navigate} />}
      <main hidden={helpOpen}>
        {mode === "multiplayer" ? (
          <Multiplayer />
        ) : mode === "trainer" && (
          <>
            <Filters filters={filters} onChange={setFilters} busy={busy} />
            <PracticeStats practice={practice} />
            {error && <div className="error">{error}</div>}
            {problem && (
              <>
                <div className="table-frame">
                  <GameTable
                    seats={trainerSeats(problem)}
                    center={{
                      roundLabel: `${ROUND_WIND[problem.round[0]]}${problem.round[1]}국`,
                      honba: problem.honba,
                      kyotaku: problem.kyotaku,
                      remaining: problem.remaining,
                      junme: problem.junme,
                      dora: problem.dora,
                    }}
                    highlight={hoverTile}
                  />
                  <div className="hand-area">
                    <div className="hand-status">
                      <span className={`turn-status ${result ? "" : "my-turn"}`}>{result ? "결과" : "무엇을 버릴까요?"}</span>
                      {!result && <span className="muted small-text hover-tip">패에 마우스를 올리면 탁자 위 같은 패가 강조됩니다.</span>}
                    </div>
                    <div className="hand-row">
                      <Hand problem={problem} result={result} onDiscard={discard} onHover={setHoverTile} busy={busy} />
                      {problem.players[problem.seat].melds.length > 0 && (
                        <div className="hand-melds" role="group" aria-label="내 울기">
                          <Melds melds={problem.players[problem.seat].melds} highlight={hoverTile} />
                        </div>
                      )}
                    </div>
                  </div>
                </div>
                {result && <Result problem={problem} result={result} onNext={load} />}
              </>
            )}
          </>
        )}
      </main>
      <footer className="muted small-text">
        패 이미지: Euophrys Riichi-Trainer (CC BY 4.0) · AI: Epsilon-Prism v760 (가중치 MIT). 개인 학습용이며 온라인 대국 보조에 쓰지 않습니다. ·{" "}
        <a href={REPO_URL} target="_blank" rel="noopener noreferrer">GitHub</a>
      </footer>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import GameTable, { POSITIONS, RELATIVE, WINDS } from "./GameTable.jsx";
import PromptCopy from "./PromptCopy.jsx";
import { buildHintPrompt } from "./prompt.js";
import ResultTable from "./ResultTable.jsx";
import { Melds, Tile } from "./TileView.jsx";
import { playDiscard } from "./discardFx.js";
import { tileName } from "./tiles.js";

const STORAGE_KEY = "ukeire_mp_session";
const AUTO_KEY = "ukeire_mp_auto";
const OUTCOME_LABELS = {
  TSUMO: "쯔모 화료",
  RON: "론 화료",
  EXHAUSTIVE: "유국",
  ABORTIVE: "도중 유국",
};
const ABORTIVE_LABELS = {
  NINE_TERMINALS: "구종구패",
  FOUR_WINDS: "사풍연타",
  FOUR_RIICHI: "사가리치",
  FOUR_KANS: "사깡산료",
  TRIPLE_RON: "삼가화",
};
const CALL_TEXT = { CHI: "치", PON: "퐁", DAIMINKAN: "깡", ANKAN: "깡", KAKAN: "깡" };
const AUTO_OPTIONS = [
  ["win", "자동 화료", "쯔모·론을 할 수 있으면 바로 화료합니다."],
  ["noCall", "울기 안 함", "치·퐁·깡을 물어볼 때 자동으로 패스합니다. 론은 건너뛰지 않습니다."],
  ["tsumogiri", "쯔모기리", "리치·깡 같은 다른 선택지가 없으면 뽑은 패를 바로 버립니다."],
];
const FLASH_MS = 1400;
// 화료 글자가 먼저 보이고 정산 결과가 뜨도록 결과 표시를 조금 늦춘다.
const SETTLEMENT_DELAY_MS = 1100;

function readSession() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.roomCode && parsed.token) return parsed;
  } catch {
    // 저장소 접근이 제한된 환경에서는 무시한다.
  }
  return null;
}

function saveSession(session) {
  try {
    if (!session) {
      sessionStorage.removeItem(STORAGE_KEY);
    } else {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // 무시한다.
  }
}

function readAuto() {
  try {
    const parsed = JSON.parse(localStorage.getItem(AUTO_KEY) || "{}");
    return { win: Boolean(parsed.win), noCall: Boolean(parsed.noCall), tsumogiri: Boolean(parsed.tsumogiri) };
  } catch {
    return { win: false, noCall: false, tsumogiri: false };
  }
}

function saveAuto(auto) {
  try {
    localStorage.setItem(AUTO_KEY, JSON.stringify(auto));
  } catch {
    // 저장하지 못하면 이번 방문 동안만 유지된다.
  }
}

/** 켜 둔 자동 행동 중 지금 결정에 해당하는 것. 화료할 수 있는 결정은 자동 화료가 꺼져 있으면 건드리지 않는다. */
function autoAction(actions, auto, draw) {
  const win = actions.find((a) => a.type === "TSUMO_AGARI" || a.type === "RON_AGARI");
  if (win) return auto.win ? win : null;
  const hasDiscard = actions.some((a) => a.type === "DAHAI");
  const pass = actions.find((a) => a.type === "PASS");
  if (auto.noCall && pass && !hasDiscard) return pass;
  if (auto.tsumogiri && draw && hasDiscard && actions.every((a) => a.type === "DAHAI")) {
    return actions.find((a) => a.tsumogiri && a.tile === draw) || null;
  }
  return null;
}

function prefersReducedMotion() {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

function syncRoomQuery(roomCode) {
  const url = new URL(window.location.href);
  if (roomCode) {
    url.searchParams.set("room", roomCode);
  } else {
    url.searchParams.delete("room");
  }
  window.history.replaceState(null, "", url.pathname + url.search);
}

async function apiJson(path, { method = "GET", token = null, body = null } = {}) {
  const headers = {};
  if (token) headers["X-Player-Token"] = token;
  if (body !== null) headers["Content-Type"] = "application/json";
  const response = await fetch(path, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) {
    const err = new Error(data.error || response.statusText);
    err.status = response.status;
    throw err;
  }
  return data;
}

function seatLabel(seat, dealer, room) {
  const seatInfo = room.seats[seat];
  const wind = WINDS[(seat - dealer + 4) % 4];
  const who = seatInfo.kind === "ai" ? seatInfo.name || `AI ${seat + 1}` : seatInfo.name || `좌석 ${seat + 1}`;
  return { seatInfo, wind, who };
}

function lastEventText(match, room) {
  const ev = match.table.lastEvent;
  if (!ev || ev.kind === "NONE" || ev.seat < 0) return null;
  const { who, wind } = seatLabel(ev.seat, match.table.dealer, room);
  const prefix = `${who}(${wind}가)`;
  if (ev.kind === "DRAW") return ev.tile ? `${prefix} 쯔모 ${tileName(ev.tile)}` : `${prefix} 쯔모`;
  if (ev.kind === "DISCARD") return `${prefix} 타패 ${ev.tile ? tileName(ev.tile) : ""}`;
  if (ev.kind === "KAN") return `${prefix} 깡 ${ev.tile ? tileName(ev.tile) : ""}`;
  return null;
}

function tableSeats(room, match) {
  const me = match.table.seat;
  const settlement = match.phase !== "DECISIONS" ? match.settlement : null;
  return POSITIONS.map((position, offset) => {
    const seat = (me + offset) % 4;
    const player = match.table.players[seat];
    const { seatInfo, wind, who } = seatLabel(seat, match.table.dealer, room);
    return {
      position,
      seat,
      rel: RELATIVE[offset],
      wind,
      name: who,
      score: player.score,
      riichi: player.riichi,
      doubleRiichi: player.doubleRiichi,
      river: player.river,
      melds: player.melds,
      concealed: player.concealed,
      active: match.phase === "DECISIONS" && match.table.activeSeat === seat,
      delta: settlement ? settlement.changes[seat] : null,
      badges: (
        <>
          {seatInfo.kind === "ai" && <span className="badge ai-badge">AI</span>}
          {seatInfo.aiTakeover && <span className="badge takeover-badge">AI 대타 중</span>}
          {seatInfo.kind === "human" && !seatInfo.connected && !seatInfo.aiTakeover && (
            <span className="badge offline-badge">재접속 대기</span>
          )}
        </>
      ),
    };
  });
}

function ActionLabel({ action }) {
  switch (action.type) {
    case "DAHAI":
      return (
        <>
          <Tile code={action.tile} small /> {tileName(action.tile)}
        </>
      );
    case "RIICHI_DAHAI":
      return (
        <>
          리치 <Tile code={action.tile} small /> {tileName(action.tile)}
        </>
      );
    case "TSUMO_AGARI":
      return "쯔모 화료";
    case "RON_AGARI":
      return "론";
    case "CHI":
      return (
        <>
          치 <span className="action-tiles">{action.consumed.map((t, i) => <Tile key={i} code={t} small />)}</span>
        </>
      );
    case "PON":
      return (
        <>
          퐁{" "}
          <span className="action-tiles">
            {/* 적5를 쓰는 퐁과 쓰지 않는 퐁이 함께 나올 수 있어 손에서 내는 두 장을 그대로 보여 준다. */}
            {[action.red ? `${action.tile}r` : action.tile, action.tile].map((t, i) => <Tile key={i} code={t} small />)}
          </span>
        </>
      );
    case "DAIMINKAN":
    case "ANKAN":
    case "KAKAN":
      return (
        <>
          {{ DAIMINKAN: "대명깡", ANKAN: "암깡", KAKAN: "가깡" }[action.type]}{" "}
          <span className="action-tiles"><Tile code={action.tile} small /></span>
        </>
      );
    case "KYUSHU_KYUHAI":
      return "구종구패";
    case "PASS":
      return "패스";
    default:
      return action.type;
  }
}

function actionClass(type) {
  if (type === "TSUMO_AGARI" || type === "RON_AGARI") return "btn-win";
  if (type === "PASS") return "btn-pass";
  return "btn-call";
}

/** 탁자 위에 띄우는 결과 카드. 접으면 탁자를 볼 수 있고 진행 버튼만 남는다. */
function BoardOverlay({ title, titleClass = "", minimized, onToggle, children, actions }) {
  return (
    <div className={`board-overlay ${minimized ? "minimized" : ""}`}>
      <div className="result overlay-card">
        <div className="overlay-head">
          <div className={`verdict ${titleClass}`}>{title}</div>
          <button type="button" className="overlay-toggle" onClick={onToggle}>
            {minimized ? "결과 보기" : "탁자 보기"}
          </button>
        </div>
        {!minimized && children}
        <div className="mp-lobby-actions">{actions}</div>
      </div>
    </div>
  );
}

export default function Multiplayer() {
  const initialRoom = useMemo(() => new URLSearchParams(window.location.search).get("room") || "", []);
  const [session, setSession] = useState(() => readSession());
  const [room, setRoom] = useState(null);
  const [name, setName] = useState(() => readSession()?.name || "");
  const [joinCode, setJoinCode] = useState(() => initialRoom.toUpperCase());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [streamStatus, setStreamStatus] = useState("");
  const [riichiMode, setRiichiMode] = useState(false);
  const [hintState, setHintState] = useState(null);
  const [hintBusy, setHintBusy] = useState(false);
  const [hintError, setHintError] = useState("");
  const [hoverTile, setHoverTile] = useState(null);
  const [flashes, setFlashes] = useState([]);
  const [shownSettlement, setShownSettlement] = useState(null);
  const [minimizedOverlay, setMinimizedOverlay] = useState(null);
  const [auto, setAuto] = useState(readAuto);
  const retryDelayRef = useRef(1000);
  const hintControllerRef = useRef(null);
  const currentRevRef = useRef(null);
  const snapshotRef = useRef(null);
  const flashIdRef = useRef(0);
  const autoSentRef = useRef(null);

  const resetSession = useCallback((message = "") => {
    hintControllerRef.current?.abort();
    hintControllerRef.current = null;
    saveSession(null);
    setSession(null);
    setRoom(null);
    setStreamStatus("");
    setHintState(null);
    setHintBusy(false);
    setHintError("");
    syncRoomQuery(null);
    if (message) setError(message);
  }, []);

  const matchNumber = room?.match?.matchNumber ?? null;
  const matchPhase = room?.match?.phase ?? null;
  const decisionRevision = room?.match?.decision?.revision ?? null;
  currentRevRef.current = decisionRevision;
  // 마지막 국은 ROUND_END 없이 바로 MATCH_END가 되므로 두 단계 모두 정산 화면으로 본다.
  const settlementKey =
    (matchPhase === "ROUND_END" || matchPhase === "MATCH_END") && room?.match?.settlement
      ? `${matchNumber}-${matchPhase}-${room.match.settlement.round.kyoku}-${room.match.settlement.round.honba}`
      : null;

  const pushFlashes = useCallback((items) => {
    if (items.length === 0) return;
    const stamped = items.map((item) => ({ ...item, id: ++flashIdRef.current }));
    const ids = new Set(stamped.map((f) => f.id));
    setFlashes((current) => [...current, ...stamped]);
    window.setTimeout(() => setFlashes((current) => current.filter((f) => !ids.has(f.id))), FLASH_MS);
  }, []);

  useEffect(() => {
    const match = room?.match;
    const players = match?.table?.players;
    if (!players) {
      snapshotRef.current = null;
      return;
    }
    const prev = snapshotRef.current;
    const next = {
      matchNumber: match.matchNumber,
      phase: match.phase,
      rivers: players.map((p) => p.river.length),
      melds: players.map((p) => p.melds.length),
      kakans: players.map((p) => p.melds.filter((m) => m.type === "KAKAN").length),
    };
    snapshotRef.current = next;
    if (!prev || prev.matchNumber !== next.matchNumber) return;
    const where = (seat) => POSITIONS[(seat - match.table.seat + 4) % 4];
    const items = [];
    players.forEach((p, seat) => {
      if (next.rivers[seat] > prev.rivers[seat] && p.river.at(-1).riichi) {
        items.push({ position: where(seat), text: "리치", kind: "riichi" });
      }
      if (next.melds[seat] > prev.melds[seat]) {
        items.push({ position: where(seat), text: CALL_TEXT[p.melds.at(-1).type] || "울기", kind: "call" });
      } else if (next.kakans[seat] > prev.kakans[seat]) {
        items.push({ position: where(seat), text: "깡", kind: "call" });
      }
    });
    if (next.phase !== "DECISIONS" && prev.phase === "DECISIONS" && match.settlement) {
      const s = match.settlement;
      if (s.outcome === "TSUMO" || s.outcome === "RON") {
        s.winners.forEach((w) => items.push({ position: where(w), text: s.outcome === "TSUMO" ? "쯔모" : "론", kind: "win" }));
      } else {
        items.push({ position: "center", text: OUTCOME_LABELS[s.outcome] || "유국", kind: "draw" });
      }
    }
    pushFlashes(items);
    // 서버는 마지막 상태만 보내므로 AI가 연달아 버린 패가 한 번에 도착한다. 좌석마다 소리를 조금씩 늦춰 각각 들리게 한다.
    // 새 국이라 하천이 줄어든 좌석은 소리를 내지 않는다.
    players
      .filter((p, i) => next.rivers[i] > prev.rivers[i])
      .forEach((p, n) => playDiscard({ riichi: p.river.at(-1).riichi, delay: n * 0.12 }));
  }, [room, pushFlashes]);

  useEffect(() => {
    if (!settlementKey) return undefined;
    const timer = window.setTimeout(
      () => setShownSettlement(settlementKey),
      prefersReducedMotion() ? 0 : SETTLEMENT_DELAY_MS,
    );
    return () => window.clearTimeout(timer);
  }, [settlementKey]);

  useEffect(() => {
    hintControllerRef.current?.abort();
    hintControllerRef.current = null;
    setRiichiMode(false);
    setHintState(null);
    setHintBusy(false);
    setHintError("");
    setHoverTile(null);
  }, [matchNumber, matchPhase, decisionRevision]);

  useEffect(() => () => hintControllerRef.current?.abort(), []);

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    let active = true;
    let retryTimer = null;

    const connect = async () => {
      try {
        const response = await fetch(`/api/rooms/${encodeURIComponent(session.roomCode)}/events`, {
          headers: { "X-Player-Token": session.token },
          signal: controller.signal,
        });
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          if ([401, 403, 404].includes(response.status)) {
            if (active) resetSession(body.error || "방 연결이 만료되었습니다.");
            return;
          }
          throw new Error(body.error || response.statusText);
        }
        retryDelayRef.current = 1000;
        if (active) setStreamStatus("");
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffered = "";
        try {
          while (active) {
            const { value, done } = await reader.read();
            if (done) throw new Error("실시간 연결이 끊겼습니다.");
            buffered += value;
            const lines = buffered.split("\n");
            buffered = lines.pop();
            for (const line of lines) {
              if (!line) continue;
              const event = JSON.parse(line);
              if (event.type === "state" && active) {
                setRoom(event.state);
                setError("");
              }
            }
          }
        } finally {
          reader.releaseLock();
        }
      } catch (err) {
        if (!active || controller.signal.aborted) return;
        setStreamStatus("실시간 연결 복구 중…");
        const delay = retryDelayRef.current;
        retryDelayRef.current = Math.min(3000, delay + 1000);
        retryTimer = window.setTimeout(connect, delay);
      }
    };

    connect();
    return () => {
      active = false;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      controller.abort();
    };
  }, [session, resetSession]);

  const createRoom = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const data = await apiJson("/api/rooms", { method: "POST", body: { name } });
      const nextSession = { roomCode: data.roomCode, token: data.token, name: name.trim() };
      saveSession(nextSession);
      syncRoomQuery(data.roomCode);
      setSession(nextSession);
      setRoom(data.state);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const joinRoom = async (e) => {
    e.preventDefault();
    const code = joinCode.trim().toUpperCase();
    if (!code) {
      setError("초대 코드를 입력하세요.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const data = await apiJson(`/api/rooms/${encodeURIComponent(code)}/join`, {
        method: "POST",
        token: session?.roomCode === code ? session.token : null,
        body: { name },
      });
      const nextSession = { roomCode: data.roomCode, token: data.token, name: name.trim() };
      saveSession(nextSession);
      syncRoomQuery(data.roomCode);
      setSession(nextSession);
      setRoom(data.state);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const withRoomPost = async (suffix, body = {}) => {
    if (!session) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const nextState = await apiJson(`/api/rooms/${encodeURIComponent(session.roomCode)}/${suffix}`, {
        method: "POST",
        token: session.token,
        body,
      });
      if (suffix === "leave") {
        resetSession();
      } else {
        setRoom(nextState);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const decision = room?.match?.decision ?? null;
  const draw = room?.match?.table?.draw ?? null;
  const pendingAuto = decision && !busy ? autoAction(decision.actions || [], auto, draw) : null;
  useEffect(() => {
    if (!pendingAuto || autoSentRef.current === decisionRevision) return undefined;
    // 사람이 무엇이 자동으로 나갔는지 볼 수 있게 아주 잠깐 기다린다.
    const timer = window.setTimeout(() => {
      autoSentRef.current = decisionRevision;
      withRoomPost("action", { revision: decisionRevision, action: pendingAuto.code });
    }, 350);
    return () => window.clearTimeout(timer);
    // withRoomPost는 렌더마다 새로 만들어지지만 결정 번호가 같으면 같은 요청을 보내므로 의존성에서 뺀다.
  }, [pendingAuto?.code, decisionRevision]);

  const toggleAuto = (key) => {
    setAuto((current) => {
      const next = { ...current, [key]: !current[key] };
      saveAuto(next);
      return next;
    });
  };

  const copyInvite = async () => {
    if (!room) return;
    const url = `${window.location.origin}/?room=${room.roomCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setNotice(`초대 링크를 복사했습니다 (${room.roomCode}).`);
    } catch {
      setNotice(`초대 코드: ${room.roomCode} (${url})`);
    }
  };

  const requestHint = async () => {
    if (!session || !decision || hintBusy) return;
    const requestedRev = decision.revision;
    hintControllerRef.current?.abort();
    const controller = new AbortController();
    hintControllerRef.current = controller;
    setHintBusy(true);
    setHintError("");
    try {
      const response = await fetch(`/api/rooms/${encodeURIComponent(session.roomCode)}/hint`, {
        method: "POST",
        headers: {
          "X-Player-Token": session.token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ revision: requestedRev }),
        signal: controller.signal,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || response.statusText);
      }
      if (!controller.signal.aborted && currentRevRef.current === requestedRev && data.revision === requestedRev) {
        setHintState(data);
      }
    } catch (err) {
      if (!controller.signal.aborted && currentRevRef.current === requestedRev) {
        setHintError(err.message || "AI 추천을 불러오지 못했습니다.");
      }
    } finally {
      if (hintControllerRef.current === controller) {
        hintControllerRef.current = null;
        setHintBusy(false);
      }
    }
  };

  if (!session || !room) {
    return (
      <section className="mp-panel mp-entry-screen" aria-labelledby="mp-entry-title">
        <h2 id="mp-entry-title">동풍전 멀티플레이</h2>
        <p className="muted mp-entry-description">
          혼자라면 AI 3명과 한 경기, 친구와 함께라면 같은 패산으로 두 경기를 플레이합니다.
        </p>
        {error && <div className="error" role="alert">{error}</div>}
        {session && !room && !error && <p className="muted" role="status">방 상태를 불러오는 중…</p>}
        <form className="mp-entry" onSubmit={joinRoom}>
          <label className="mp-entry-name">
            닉네임
            <input
              type="text"
              maxLength={20}
              placeholder="표시할 이름"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={busy}
            />
          </label>
          <div className="mp-entry-options">
            <section className="mp-entry-card" aria-labelledby="mp-create-title">
              <h3 id="mp-create-title">내 방 열기</h3>
              <p>방을 만든 뒤 친구에게 초대 링크를 보낼 수 있습니다.</p>
              <button type="button" className="btn-primary" disabled={busy || !name.trim()} onClick={createRoom}>
                새 방 만들기
              </button>
            </section>
            <section className="mp-entry-card" aria-labelledby="mp-join-title">
              <h3 id="mp-join-title">초대받은 방</h3>
              <label>
                초대 코드
                <input
                  type="text"
                  maxLength={8}
                  className="code-input"
                  placeholder="초대 코드 (6자리)"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  disabled={busy}
                />
              </label>
              <button type="submit" disabled={busy || !name.trim() || !joinCode.trim()}>
                방 입장
              </button>
            </section>
          </div>
        </form>
      </section>
    );
  }

  if (room.status === "LOBBY") {
    const me = room.seats[room.mySeat];
    return (
      <section className="mp-panel mp-lobby">
        <div className="mp-lobby-head">
          <div>
            <h2>초대 방 · {room.roomCode}</h2>
            <p className="muted small-text">
              비어 있는 좌석은 대국 시작 시 AI로 채워집니다. 이탈 시 {room.disconnectGraceSeconds}초 뒤 AI가 임시 대타를 맡습니다.
            </p>
          </div>
          <div className="mp-head-buttons">
            <button type="button" onClick={copyInvite}>초대 링크 복사</button>
            <button type="button" onClick={() => withRoomPost("leave")} disabled={busy}>방 나가기</button>
          </div>
        </div>
        {streamStatus && <div className="muted small-text">{streamStatus}</div>}
        {notice && <div className="notice">{notice}</div>}
        {error && <div className="error">{error}</div>}
        <div className="seat-grid">
          {room.seats.map((slot) => (
            <div key={slot.seat} className={`seat-card ${slot.seat === room.mySeat ? "mine" : ""}`}>
              <div className="seat-card-title">
                <strong>{WINDS[slot.seat]}가 (좌석 {slot.seat + 1})</strong>
                {slot.isHost && <span className="badge host-badge">방장</span>}
                {slot.seat === room.mySeat && <span className="badge me-badge">나</span>}
              </div>
              {slot.kind === "empty" ? (
                <div className="seat-card-body">
                  <span className="muted">빈 좌석 (시작 시 AI 배정)</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => withRoomPost("seat", { seat: slot.seat })}
                  >
                    이 자리로 이동
                  </button>
                </div>
              ) : (
                <div className="seat-card-body">
                  <span>{slot.name}</span>
                  <span className={`badge ${slot.ready ? "ready-badge" : "wait-badge"}`}>
                    {slot.ready ? "준비 완료" : "대기 중"}
                  </span>
                  {!slot.connected && <span className="badge offline-badge">연결 끊김</span>}
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="mp-lobby-actions">
          <button
            type="button"
            className="btn-primary"
            disabled={busy}
            onClick={() => withRoomPost("ready", { ready: !me.ready })}
          >
            {me.ready ? "준비 취소" : "준비 완료"}
          </button>
          {room.isHost && (
            <button
              type="button"
              className="btn-start"
              disabled={busy || !room.canStart}
              onClick={() => withRoomPost("start")}
            >
              동풍전 시작
            </button>
          )}
          {room.isHost && !room.canStart && room.startBlockReason && (
            <span className="muted">{room.startBlockReason}</span>
          )}
        </div>
      </section>
    );
  }

  const match = room.match;
  const actions = decision?.actions || [];
  const dahaiActions = actions.filter((a) => a.type === "DAHAI");
  const riichiActions = actions.filter((a) => a.type === "RIICHI_DAHAI");
  const specialActions = actions.filter((a) => a.type !== "DAHAI" && a.type !== "RIICHI_DAHAI");
  const activeDiscards = riichiMode ? riichiActions : dahaiActions;
  const discardTurn = activeDiscards.length > 0;

  const findDiscardAction = (code, isDraw) => {
    const exact = activeDiscards.find((a) => a.tile === code && a.tsumogiri === isDraw);
    if (exact) return exact;
    return activeDiscards.find((a) => a.tile === code) || null;
  };

  const eventSummary = lastEventText(match, room);
  const settlement = match.settlement;
  const activeHint = decision && hintState && hintState.revision === decision.revision ? hintState : null;
  const bestAction = activeHint?.best ?? null;
  // 리치 모드에서 일반 타패를 강조하면 "이 패로 리치하라"로 읽히므로, 그때는 리치 타패가 최선일 때만 강조한다.
  const bestDiscardTile =
    bestAction && (riichiMode ? bestAction.type === "RIICHI_DAHAI" : ["DAHAI", "RIICHI_DAHAI"].includes(bestAction.type))
      ? bestAction.tile
      : null;
  const firstResult = room.firstMatchResult;
  const secondResult = room.secondMatchResult;
  const lastEvent = match.table.lastEvent;
  const myMelds = match.table.players[match.table.seat].melds;

  const handTile = (code, key, isDraw) => {
    const action = findDiscardAction(code, isDraw);
    return (
      <Tile
        key={key}
        code={code}
        marks={[
          riichiMode && action && "riichi-cand",
          code === bestDiscardTile && "ai-best",
          discardTurn && !action && "blocked",
        ]}
        disabled={busy || !decision || !action}
        onHover={setHoverTile}
        onClick={() => action && withRoomPost("action", { revision: decision.revision, action: action.code })}
      />
    );
  };

  const turnStatus =
    match.phase !== "DECISIONS"
      ? ""
      : decision
        ? (riichiMode ? "리치 선언패를 고르세요" : "행동을 선택하세요")
        : (match.decisionSubmitted ? "선택 완료 · 다른 응답을 기다리는 중…" : "다른 참가자·AI의 차례를 기다리는 중…");

  let overlay = null;
  if (match.phase === "ROUND_END" && settlement && shownSettlement === settlementKey) {
    const minimized = minimizedOverlay === settlementKey;
    overlay = (
      <BoardOverlay
        title={
          <>
            동{settlement.round.kyoku}국 {settlement.round.honba}본장 정산 ·{" "}
            {OUTCOME_LABELS[settlement.outcome] || settlement.outcome}
            {settlement.abortive ? ` (${ABORTIVE_LABELS[settlement.abortive] || settlement.abortive})` : ""}
          </>
        }
        minimized={minimized}
        onToggle={() => setMinimizedOverlay(minimized ? null : settlementKey)}
        actions={
          <>
            <button
              type="button"
              className="next"
              disabled={busy || match.roundEndConfirmed}
              onClick={() => withRoomPost("next-round", { kyoku: settlement.round.kyoku, honba: settlement.round.honba })}
            >
              {match.roundEndConfirmed ? "다른 참가자 확인 대기 중" : "다음 국 진행"}
            </button>
            <span className="muted">
              확인 {match.roundEndConfirmedCount} / {match.roundEndRequiredCount}명
            </span>
          </>
        }
      >
        {settlement.winners.length > 0 && (
          <p className="muted">
            화료: {settlement.winners.map((w) => seatLabel(w, match.table.dealer, room).who).join(", ")}
            {settlement.loser >= 0 ? ` · 방총: ${seatLabel(settlement.loser, match.table.dealer, room).who}` : ""}
          </p>
        )}
        <ResultTable label="국 정산 점수">
          <thead>
            <tr><th>좌석</th><th>참가자</th><th>변동</th><th>점수</th><th>순위</th></tr>
          </thead>
          <tbody>
            {room.seats.map((slot) => (
              <tr key={slot.seat} className={slot.seat === room.mySeat ? "ai-row" : ""}>
                <td>{WINDS[slot.seat]}가</td>
                <td>{slot.name || `좌석 ${slot.seat + 1}`}</td>
                <td className={settlement.changes[slot.seat] > 0 ? "delta-up" : settlement.changes[slot.seat] < 0 ? "delta-down" : ""}>
                  {settlement.changes[slot.seat] >= 0 ? `+${settlement.changes[slot.seat].toLocaleString()}` : settlement.changes[slot.seat].toLocaleString()}
                </td>
                <td>{settlement.scores[slot.seat].toLocaleString()}</td>
                <td>{settlement.ranks[slot.seat]}위</td>
              </tr>
            ))}
          </tbody>
        </ResultTable>
      </BoardOverlay>
    );
  } else if (room.status === "MATCH_END" && settlement && shownSettlement === settlementKey) {
    const endKey = settlementKey;
    const minimized = minimizedOverlay === endKey;
    overlay = (
      <BoardOverlay
        title={room.solo ? "싱글플레이 동풍전 종료" : "1경기 동풍전 종료"}
        titleClass="good"
        minimized={minimized}
        onToggle={() => setMinimizedOverlay(minimized ? null : endKey)}
        actions={
          <>
            {room.canStartReplay && (
              <button type="button" className="btn-start" disabled={busy} onClick={() => withRoomPost("replay")}>
                같은 패산으로 2경기 시작
              </button>
            )}
            {!room.solo && !room.canStartReplay && (
              <span className="muted">방장이 같은 패산으로 2경기를 시작할 때까지 기다리는 중…</span>
            )}
            <button type="button" onClick={() => resetSession()}>
              방 나가기
            </button>
          </>
        }
      >
        <ResultTable label="동풍전 최종 점수">
          <thead>
            <tr><th>순위</th><th>좌석</th><th>참가자</th><th>최종 점수</th><th>득실</th></tr>
          </thead>
          <tbody>
            {[...room.seats]
              .sort((a, b) => settlement.ranks[a.seat] - settlement.ranks[b.seat])
              .map((slot) => {
                const sc = settlement.scores[slot.seat];
                const diff = sc - 25000;
                return (
                  <tr key={slot.seat} className={slot.seat === room.mySeat ? "ai-row" : ""}>
                    <td className={`rank rank-${settlement.ranks[slot.seat]}`}>{settlement.ranks[slot.seat]}위</td>
                    <td>{WINDS[slot.seat]}가</td>
                    <td>{slot.name || `좌석 ${slot.seat + 1}`}</td>
                    <td>{sc.toLocaleString()}</td>
                    <td className={diff > 0 ? "delta-up" : diff < 0 ? "delta-down" : ""}>
                      {diff >= 0 ? `+${diff.toLocaleString()}` : diff.toLocaleString()}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </ResultTable>
        {!room.solo && (
          <p className="muted small-text">
            같은 좌석·25,000점·동일 국·본장 패산으로 2경기를 시작하며, 2경기에서는 자기 차례에 AI 타패 추천을 볼 수 있습니다.
          </p>
        )}
      </BoardOverlay>
    );
  }

  return (
    <section className="mp-panel">
      <div className="mp-match-bar">
        <strong>
          방 {room.roomCode} · {room.solo ? "싱글플레이" : match.matchNumber + "경기"}
          {room.solo
            ? " (타패 추천 가능)"
            : match.matchNumber === 1 ? " (AI 도움 없음)" : " (동일 패산 · 타패 추천 가능)"} ·{" "}
          동{match.round.kyoku}국 {match.round.honba}본장
        </strong>
        <span className="muted">
          내 자풍: {WINDS[(match.table.seat - match.table.dealer + 4) % 4]}가
          {match.table.furiten ? " · 후리텐" : ""}
        </span>
        {streamStatus && <span className="muted small-text">{streamStatus}</span>}
        <div className="auto-toggles" role="group" aria-label="자동 행동">
          {AUTO_OPTIONS.map(([key, label, help]) => (
            <button
              key={key}
              type="button"
              className="toggle"
              aria-pressed={auto[key]}
              title={help}
              onClick={() => toggleAuto(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {error && <div className="error">{error}</div>}

      <div className="table-frame">
        <GameTable
          seats={tableSeats(room, match)}
          center={{
            roundLabel: `동${match.round.kyoku}국`,
            honba: match.table.honba,
            kyotaku: match.table.kyotaku,
            remaining: match.table.remaining,
            dora: match.table.dora,
          }}
          highlight={hoverTile}
          lastDiscardSeat={lastEvent?.kind === "DISCARD" ? lastEvent.seat : -1}
          flashes={flashes}
          overlay={overlay}
        />

        <div className="hand-area">
          <div className="hand-status">
            {turnStatus && <span className={`turn-status ${decision ? "my-turn" : ""}`}>{turnStatus}</span>}
            {match.table.furiten && <span className="badge furiten-badge">후리텐</span>}
            {eventSummary && <span className="muted small-text event-summary">{eventSummary}</span>}
          </div>
          {decision && (match.hintAllowed || riichiActions.length > 0 || specialActions.length > 0) && (
            <div className="action-bar">
              {match.hintAllowed && (
                <button
                  type="button"
                  className="btn-hint"
                  disabled={busy || hintBusy}
                  onClick={requestHint}
                >
                  {hintBusy ? "추천 계산 중…" : dahaiActions.length > 0 ? "AI 타패 추천 보기" : "AI 추천 보기"}
                </button>
              )}
              <span className="action-spacer" />
              {riichiActions.length > 0 && (
                <button
                  type="button"
                  className={["btn-riichi", riichiMode && "active", bestAction?.type === "RIICHI_DAHAI" && "ai-best"].filter(Boolean).join(" ")}
                  disabled={busy}
                  onClick={() => setRiichiMode((v) => !v)}
                >
                  {riichiMode ? "리치 선언 취소" : "리치"}
                </button>
              )}
              {specialActions.map((a) => (
                <button
                  key={a.code}
                  type="button"
                  className={[actionClass(a.type), bestAction?.code === a.code && "ai-best"].filter(Boolean).join(" ")}
                  disabled={busy}
                  onClick={() => withRoomPost("action", { revision: decision.revision, action: a.code })}
                >
                  <ActionLabel action={a} />
                </button>
              ))}
            </div>
          )}
          <div className="hand-row">
            <div className="hand">
              {match.table.hand.map((code, i) => handTile(code, `${code}-${i}`, false))}
              {match.table.draw && <span className="draw-gap" />}
              {match.table.draw && handTile(match.table.draw, "draw", true)}
            </div>
            {myMelds.length > 0 && (
              <div className="hand-melds" role="group" aria-label="내 울기">
                <Melds melds={myMelds} highlight={hoverTile} />
              </div>
            )}
          </div>
        </div>
      </div>

      {hintError && <div className="error">{hintError}</div>}

      {activeHint && (
        <div className="hint-panel">
          <div className="verdict">
            AI 추천: <ActionLabel action={bestAction} />
          </div>
          <p className="muted small-text">
            최종 선택은 직접 합니다. 손실이 0.000에 가까울수록 AI 최선과 같습니다.
          </p>
          <table>
            <thead>
              <tr><th>선택지</th><th>AI 손실</th></tr>
            </thead>
            <tbody>
              {activeHint.candidates.map((row) => (
                <tr key={row.code} className={row.code === bestAction.code ? "ai-row" : ""}>
                  <td><ActionLabel action={row} /></td>
                  <td>{row.loss.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <PromptCopy
            key={activeHint.revision}
            prompt={buildHintPrompt(match.table, match.round, activeHint)}
          />
        </div>
      )}

      {room.status === "SERIES_END" && firstResult && secondResult && (
        <div className="result">
          <div className="verdict good">1경기 vs 2경기 결과 비교</div>
          <p className="muted small-text">
            동일한 국·본장 패산에서 AI 도움 없이 둔 1경기와 요청형 타패 추천을 참고해 둔 2경기의 결과입니다.
          </p>
          <ResultTable label="두 경기 결과 비교">
            <thead>
              <tr>
                <th>좌석</th>
                <th>참가자</th>
                <th>1경기 점수 (순위)</th>
                <th>2경기 점수 (순위)</th>
                <th>점수 변화</th>
                <th>순위 변화</th>
              </tr>
            </thead>
            <tbody>
              {room.seats.map((slot) => {
                const s1 = firstResult.scores[slot.seat];
                const r1 = firstResult.ranks[slot.seat];
                const s2 = secondResult.scores[slot.seat];
                const r2 = secondResult.ranks[slot.seat];
                const scoreDiff = s2 - s1;
                const rankDiff = r1 - r2;
                return (
                  <tr key={slot.seat} className={slot.seat === room.mySeat ? "ai-row" : ""}>
                    <td>{WINDS[slot.seat]}가</td>
                    <td>{slot.name || `좌석 ${slot.seat + 1}`}</td>
                    <td>{s1.toLocaleString()} ({r1}위)</td>
                    <td>{s2.toLocaleString()} ({r2}위)</td>
                    <td className={scoreDiff > 0 ? "delta-up" : scoreDiff < 0 ? "delta-down" : ""}>
                      {scoreDiff > 0 ? `+${scoreDiff.toLocaleString()}` : scoreDiff.toLocaleString()}
                    </td>
                    <td className={rankDiff > 0 ? "delta-up" : rankDiff < 0 ? "delta-down" : ""}>
                      {rankDiff > 0 ? `▲${rankDiff}` : rankDiff < 0 ? `▼${-rankDiff}` : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </ResultTable>
          <button type="button" className="next" onClick={() => resetSession()}>
            방 목록으로 돌아가기
          </button>
        </div>
      )}
    </section>
  );
}

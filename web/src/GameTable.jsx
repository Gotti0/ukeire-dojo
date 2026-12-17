import { Melds, Tile, matches } from "./TileView.jsx";
import { useFreshFrom } from "./discardFx.js";
import { doraOf, tileName } from "./tiles.js";

/** 내 좌석 기준 상대 위치 순서. 하가는 오른쪽, 대면은 위, 상가는 왼쪽에 앉는다. */
export const POSITIONS = ["bottom", "right", "top", "left"];
export const RELATIVE = ["나", "하가", "대면", "상가"];
export const WINDS = "동남서북";

function chunk(list, size) {
  const rows = [];
  for (let i = 0; i < list.length; i += size) rows.push(list.slice(i, i + size));
  return rows;
}

function signed(n) {
  if (n === 0) return "±0";
  return n > 0 ? `+${n.toLocaleString()}` : n.toLocaleString();
}

function Zone({ seat, highlight, lastDiscard }) {
  const freshFrom = useFreshFrom(seat.river.length);
  return (
    <div className={`zone zone-${seat.position}`}>
      <div className="zone-river">
        {chunk(seat.river, 6).map((row, r) => (
          <div className="river-row" key={r}>
            {row.map((t, c) => {
              const i = r * 6 + c;
              return (
                <Tile
                  key={i}
                  code={t.tile}
                  small
                  dim={t.called}
                  sideways={t.riichi}
                  marks={[
                    t.tsumogiri && "tsumogiri",
                    i >= freshFrom && "fresh",
                    lastDiscard && i === seat.river.length - 1 && "last",
                    matches(t.tile, highlight) && "match",
                  ]}
                />
              );
            })}
          </div>
        ))}
      </div>
      {seat.position !== "bottom" && (
        <div className="zone-hand">
          <span className="backs" role="img" aria-label={`손패 ${seat.concealed}장`}>
            {Array.from({ length: seat.concealed ?? 0 }, (_, i) => (
              <Tile key={i} code="back" small />
            ))}
          </span>
          {seat.melds.length > 0 && <Melds melds={seat.melds} highlight={highlight} />}
        </div>
      )}
    </div>
  );
}

function SeatTag({ seat }) {
  return (
    <div className={`seat-tag seat-${seat.position} ${seat.active ? "active" : ""}`}>
      <div className="seat-tag-name">
        <b>{seat.rel}</b>
        {seat.name && <span>{seat.name}</span>}
      </div>
      <div className="seat-tag-score">{seat.score.toLocaleString()}</div>
      <div className="seat-tag-badges">
        {seat.doubleRiichi && <span className="badge riichi">더블 리치</span>}
        {!seat.doubleRiichi && seat.riichi && <span className="badge riichi">리치</span>}
        {seat.badges}
      </div>
      {seat.delta !== undefined && seat.delta !== null && (
        <div className={`seat-delta ${seat.delta > 0 ? "up" : seat.delta < 0 ? "down" : ""}`}>{signed(seat.delta)}</div>
      )}
    </div>
  );
}

function CenterPanel({ seats, center, highlight }) {
  return (
    <div className="center-panel">
      {seats.map((seat) => (
        <div
          key={seat.position}
          className={`cp-side cp-${seat.position} ${seat.active ? "active" : ""} ${seat.wind === "동" ? "dealer" : ""}`}
        >
          <span className="cp-wind">{seat.wind}</span>
          <span className="cp-score">{seat.score.toLocaleString()}</span>
          {seat.riichi && <span className="riichi-stick" title="리치봉" />}
        </div>
      ))}
      <div className="cp-core">
        <div className="cp-round">{center.roundLabel}</div>
        <div className="cp-counters">
          {center.honba}본장 · 공탁 {center.kyotaku}
        </div>
        <div className="cp-remaining">
          <span>
            남은 패 <b>{center.remaining}</b>
          </span>
          {center.junme ? <span>{center.junme}순째</span> : null}
        </div>
        <div className="cp-dora" title={`도라 ${center.dora.map((d) => tileName(doraOf(d))).join(", ")}`}>
          <span className="cp-dora-label">도라</span>
          {center.dora.map((d, i) => (
            <Tile key={i} code={d} small marks={[matches(d, highlight) && "match"]} />
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * 탁자 한 판. 좌석마다 같은 배치를 그린 뒤 탁자 중심으로 돌려 하천이 중앙을 향하게 한다.
 * 글자는 돌리지 않는다. 대면 점수가 거꾸로 보이면 학습 화면에서 읽기 어렵기 때문이다.
 */
export default function GameTable({ seats, center, highlight = null, lastDiscardSeat = -1, flashes = [], overlay = null }) {
  return (
    <div className="board" aria-label="탁자">
      {seats.map((seat) => (
        <Zone key={seat.position} seat={seat} highlight={highlight} lastDiscard={seat.seat === lastDiscardSeat} />
      ))}
      <CenterPanel seats={seats} center={center} highlight={highlight} />
      {seats.map((seat) => (
        <SeatTag key={seat.position} seat={seat} />
      ))}
      <div className="flash-layer" aria-live="polite">
        {flashes.map((f) => (
          <div key={f.id} className={`flash flash-${f.position} flash-${f.kind}`}>
            {f.text}
          </div>
        ))}
      </div>
      {overlay}
    </div>
  );
}

import { tileImage, tileName, tileType } from "./tiles.js";

export function Tile({ code, small, dim, sideways, onClick, onHover, marks = [], disabled, label }) {
  const className = ["tile", small && "small", dim && "dim", sideways && "sideways", ...marks].filter(Boolean).join(" ");
  const img = <img src={tileImage(code)} alt={tileName(code)} title={tileName(code)} draggable={false} />;
  if (!onClick) return <span className={className}>{img}</span>;
  const hover = onHover
    ? {
        onMouseEnter: () => onHover(code),
        onMouseLeave: () => onHover(null),
        onFocus: () => onHover(code),
        onBlur: () => onHover(null),
      }
    : {};
  return (
    <button
      type="button"
      className={className}
      onClick={onClick}
      disabled={disabled}
      aria-label={label || `${tileName(code)} 버리기`}
      {...hover}
    >
      {img}
    </button>
  );
}

/** 손패에 올린 패와 같은 종류인지. 적5와 일반 5를 같은 패로 본다. */
export function matches(code, highlight) {
  return Boolean(highlight) && code !== "back" && tileType(code) === tileType(highlight);
}

export function Melds({ melds, highlight = null }) {
  return (
    <span className="melds">
      {melds.map((meld, i) => (
        <span className="meld" key={i}>
          {meld.tiles.map((t, j) => {
            const code = meld.type === "ANKAN" && (j === 0 || j === 3) ? "back" : t;
            return <Tile key={j} code={code} small sideways={j === meld.calledIndex} marks={[matches(code, highlight) && "match"]} />;
          })}
        </span>
      ))}
    </span>
  );
}

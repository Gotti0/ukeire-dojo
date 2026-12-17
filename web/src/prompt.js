import { doraOf, sortTiles, tileName } from "./tiles.js";

const WINDS = "동남서북";
const ROUND_WIND = { E: "동", S: "남", W: "서", N: "북" };
const RELATIVE = ["나", "하가", "대면", "상가"];
const MELD_LABELS = {
  CHI: "치",
  PON: "퐁",
  MINKAN: "대명깡",
  DAIMINKAN: "대명깡",
  ANKAN: "안깡",
  KAKAN: "가깡",
};

const fmtLoss = (value) => (value === null || value === undefined ? "—" : value.toFixed(3));
const fmtShanten = (shanten) => (shanten === 0 ? "텐파이" : String(shanten));
const fmtShantenSummary = (row) => (row ? (row.shanten === 0 ? "텐파이" : `${row.shanten}샨텐`) : "—");
const fmtTile = (code) => `${tileName(code)}(${code})`;

function formatRiver(river) {
  if (!river || river.length === 0) return "없음";
  return river
    .map((entry) => {
      const tags = [entry.riichi && "리치", entry.called && "울림", entry.tsumogiri && "쯔모기리"].filter(Boolean);
      return tags.length > 0 ? `${entry.tile}(${tags.join(",")})` : entry.tile;
    })
    .join(" ");
}

function formatMelds(melds) {
  if (!melds || melds.length === 0) return "없음";
  return melds.map((meld) => `${MELD_LABELS[meld.type] || meld.type}(${meld.tiles.join(" ")})`).join(", ");
}

function rowNotes(row, result) {
  const tags = [];
  if (row.tile === result.ai_best) tags.push("AI 최선");
  if (row.tile === result.tile) tags.push("내 선택");
  if (result.eff_best.includes(row.tile)) tags.push("효율 최선");
  return tags.join(", ") || "—";
}

function formatTableContext(table, noDrawText = "울기 직후 타패(쯔모 없음)") {
  const doraIndicators = table.dora.map(fmtTile).join(", ");
  const actualDora = table.dora.map((d) => fmtTile(doraOf(d))).join(", ");
  const handList = sortTiles(table.hand).join(" ");
  const drawText = table.draw ? `쯔모: ${fmtTile(table.draw)}` : noDrawText;

  const playerLines = [0, 1, 2, 3].map((offset) => {
    const seat = (table.seat + offset) % 4;
    const player = table.players[seat];
    const wind = WINDS[(seat - table.dealer + 4) % 4];
    const role = RELATIVE[offset];
    const riichiText = player.riichi ? "리치 중" : "비리치";
    const handKind = player.melds.length > 0 ? `울기 ${player.melds.length}개` : "문전";
    return [
      `- ${role}(${wind}가) · ${player.score.toLocaleString()}점 · ${riichiText} · ${handKind} · 비공개패 ${player.concealed}장`,
      `  - 울기: ${formatMelds(player.melds)}`,
      `  - 버림패: ${formatRiver(player.river)}`,
    ].join("\n");
  });

  return [
    `- 도라 표시패: ${doraIndicators} -> 실제 도라: ${actualDora}`,
    `- 내 손패: ${handList} / ${drawText}`,
    "- 테이블 상태:",
    ...playerLines,
  ];
}

export function buildExplanationPrompt(problem, result) {
  const roundLabel = `${ROUND_WIND[problem.round[0]] ?? problem.round[0]}${problem.round.slice(1)}국`;
  const chosenRow = result.table.find((row) => row.tile === result.tile);
  const bestRow = result.table.find((row) => row.tile === result.ai_best);
  const effBestText = result.eff_best.map(fmtTile).join(", ");

  const tableLines = [
    "| 타패 | AI 손실 | 리치 손실 | 샨텐 | 유효패 | 유효 종류 | 비고 |",
    "| --- | ---: | ---: | --- | ---: | --- | --- |",
    ...result.table.map((row) => {
      const waitsText = row.waits.length > 0 ? row.waits.join(" ") : "—";
      return `| ${fmtTile(row.tile)} | ${fmtLoss(row.ai_loss)} | ${fmtLoss(row.ai_riichi)} | ${fmtShanten(row.shanten)} | ${row.ukeire} | ${waitsText} | ${rowNotes(row, result)} |`;
    }),
  ];

  const questions = result.matches_ai
    ? [
        "1. 내 선택(AI 최선)이 다른 상위 후보 타패(특히 효율 최선 또는 차선 후보)보다 유리한 이유를 타점·도라·역, 속도·유효패, 수비·상대 리치/울기, 점수·순위 상황 관점에서 설명해 주세요.",
        "2. 이 국면에서 AI 최선을 결정지은 가장 핵심적인 요인 한 가지를 짚어 주세요.",
        "3. 비슷한 실전 국면에서 바로 떠올릴 수 있는 판단 기준 1~2가지를 요약해 주세요.",
      ]
    : [
        "1. AI 최선 타패가 내 선택보다 유리한 이유를 타점·도라·역, 속도·유효패, 수비·상대 리치/울기, 점수·순위 상황 관점에서 비교해 주세요.",
        "2. 내가 고른 타패의 위험 요소 또는 기회비용은 무엇인지 설명해 주세요.",
        "3. 비슷한 실전 국면에서 실수를 줄이기 위한 핵심 판단 기준 1~2가지를 요약해 주세요.",
      ];

  return [
    "당신은 4인 리치 마작(반장전, 적도라 있음) 전략 해설가입니다.",
    "아래에 주어진 국면 정보와 Epsilon-Prism v760 채점 수치만을 근거로 한국어로 명확하게 해설해 주세요.",
    "",
    "## 해설 규칙",
    "- 제공된 패, 점수, 버림패, 울기, 수치만 사용하고 임의로 수치를 바꾸거나 확인할 수 없는 상대 손패·패산을 단정하지 마세요.",
    "- AI 손실은 순위 효용(1~4위 = +2/3, +1/3, 0, -1)의 최선수 대비 차이이며, 방총 확률이 아닙니다.",
    "- 패 표기: m=만, p=통, s=삭, r=적5, E/S/W/N=동/남/서/북, P/F/C=백/발/중.",
    "",
    "## 국면 정보",
    `- 장/국: ${roundLabel} ${problem.honba}본장 · 공탁 ${problem.kyotaku}개 · ${problem.junme}순째 · 남은 패 ${problem.remaining}장`,
    ...formatTableContext(problem),
    "",
    "## 채점 결과 요약",
    `- 내 선택: ${fmtTile(result.tile)} (AI 손실 ${fmtLoss(result.chosen_ai_loss)}, ${fmtShantenSummary(chosenRow)}, 유효패 ${chosenRow ? chosenRow.ukeire : "—"}장)`,
    `- AI 최선: ${fmtTile(result.ai_best)}${result.ai_best_riichi ? " (리치 권장)" : ""} (AI 손실 ${fmtLoss(bestRow?.ai_loss)}, ${fmtShantenSummary(bestRow)}, 유효패 ${bestRow ? bestRow.ukeire : "—"}장)`,
    `- 효율 최선: ${effBestText} (효율 최선의 AI 손실 ${fmtLoss(result.eff_loss)})`,
    `- 판정: AI 최선 ${result.matches_ai ? "일치" : "불일치"} · 효율 최선 ${result.matches_efficiency ? "일치" : "불일치"}`,
    "",
    "## 전체 후보 타패 표",
    ...tableLines,
    "",
    "## 질문",
    ...questions,
  ].join("\n");
}

const HINT_ACTION_LABELS = {
  TSUMO_AGARI: "쯔모 화료",
  RON_AGARI: "론",
  PASS: "패스",
  KYUSHU_KYUHAI: "구종구패",
  DAIMINKAN: "대명깡",
  ANKAN: "암깡",
  KAKAN: "가깡",
};

function fmtHintAction(action) {
  switch (action.type) {
    case "DAHAI":
      return fmtTile(action.tile);
    case "RIICHI_DAHAI":
      return `리치 선언 + ${fmtTile(action.tile)}`;
    // 서버는 울 패를 적5 표시 없이 보내므로, 울 패는 "직전 타패" 줄에 맡기고 손에서 내는 패만 적는다.
    case "CHI":
      return `치 ${action.consumed.map(fmtTile).join("+")}`;
    case "PON":
      return action.red ? "퐁(적5 사용)" : "퐁";
    case "DAIMINKAN":
      return "대명깡";
    case "ANKAN":
    case "KAKAN":
      return `${HINT_ACTION_LABELS[action.type]} ${fmtTile(action.tile)}`;
    default:
      return HINT_ACTION_LABELS[action.type] || action.type;
  }
}

/** 상대 타패나 가깡에 울기·론·패스로 답하는 판단이면, 무엇에 답하는지 한 줄로 적는다. */
function respondingLine(table) {
  const ev = table.lastEvent;
  if (!ev || ev.seat < 0 || !ev.tile || (ev.kind !== "DISCARD" && ev.kind !== "KAN")) return null;
  const wind = WINDS[(ev.seat - table.dealer + 4) % 4];
  const who = `${RELATIVE[(ev.seat - table.seat + 4) % 4]}(${wind}가)`;
  return `- 직전 ${ev.kind === "DISCARD" ? "타패" : "깡"}: ${who}의 ${fmtTile(ev.tile)}`;
}

export function buildHintPrompt(table, round, hint) {
  const discardTurn = hint.candidates.some((c) => c.type === "DAHAI" || c.type === "RIICHI_DAHAI");
  const responding = discardTurn ? null : respondingLine(table);
  return [
    "당신은 4인 리치 마작 동풍전의 전략 해설가입니다.",
    discardTurn
      ? "타패를 고르기 전 국면입니다. 아래에 제공된 국면과 선택지별 AI 손실을 근거로 한국어로 설명해 주세요."
      : "상대의 패에 울기·론·패스 중 하나로 답하기 전 국면입니다. 아래에 제공된 국면과 선택지별 AI 손실을 근거로 한국어로 설명해 주세요.",
    "AI 손실은 이 국면의 합법 선택지 중 최고 평가값과의 차이입니다. 방총 확률로 해석하지 마세요.",
    "상대 손패와 패산 순서는 추정으로만 다루고, 제공되지 않은 수치는 단정하지 마세요.",
    "패 표기: m=만, p=통, s=삭, r=적5, E/S/W/N=동/남/서/북, P/F/C=백/발/중.",
    "",
    "## 국면 정보",
    `- 장/국: 동${round.kyoku}국 ${round.honba}본장 · 공탁 ${table.kyotaku}개 · 남은 패 ${table.remaining}장`,
    ...(responding ? [responding] : []),
    ...formatTableContext(table, discardTurn ? undefined : "쯔모 없음(상대 패에 대한 선택)"),
    "",
    `## AI 추천: ${fmtHintAction(hint.best)}`,
    "| 선택지 | AI 손실 |",
    "| --- | ---: |",
    ...hint.candidates.map((c) => `| ${fmtHintAction(c)} | ${fmtLoss(c.loss)} |`),
    "",
    "## 질문",
    discardTurn
      ? "추천 선택과 다른 상위 선택지의 장단점을 패효율, 타점, 수비, 점수 상황 중 이 국면에 중요한 관점에서 비교해 주세요."
      : "추천 선택과 다른 선택지(울기·론·패스)의 장단점을 손 진행 속도, 타점, 수비, 점수 상황 중 이 국면에 중요한 관점에서 비교해 주세요.",
    "평가가 비슷한 선택지가 있다면 어떤 판단 기준으로 고를 수 있는지 알려 주세요.",
  ].join("\n");
}

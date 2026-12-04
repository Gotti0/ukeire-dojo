import { useMemo } from "react";
import PromptCopy from "./PromptCopy.jsx";
import { buildExplanationPrompt } from "./prompt.js";

export default function Explanation({ problem, result }) {
  const prompt = useMemo(() => buildExplanationPrompt(problem, result), [problem, result]);
  const explanation = result.scenario_explanation;
  return (
    <>
      {explanation && (
        <section className="explanation" aria-label="엡실론 시나리오 해설">
          <h3>AI 추천과 효율 최선 비교</h3>
          {explanation.map((text, index) => <p key={index}>{text}</p>)}
        </section>
      )}
      <PromptCopy prompt={prompt} />
    </>
  );
}

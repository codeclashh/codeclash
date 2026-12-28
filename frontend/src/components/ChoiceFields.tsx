import type { NewQuestionPayload } from "../types";
import { LETTERS } from "./ui";

// Four choices, with a radio button on each to mark the correct one.
export function ChoiceFields({ name, question, change }: {
  name: string; question: NewQuestionPayload; change: (next: NewQuestionPayload) => void;
}) {
  return <fieldset className="choice-fields">
    <legend>Choices. Mark the correct one.</legend>
    {question.options.map((option, i) => <div key={i} className={`choice-field tile-${i}${question.answerIndex === i ? " is-answer" : ""}`}>
      <label className="choice-mark"><input type="radio" name={"answer-" + name} checked={question.answerIndex === i}
        aria-label={"Choice " + LETTERS[i] + " is correct"} onChange={() => change({ ...question, answerIndex: i })} />
        <span aria-hidden="true">{LETTERS[i]}</span></label>
      <input className="input" required maxLength={300} value={option} aria-label={"Choice " + LETTERS[i]} placeholder={"Choice " + LETTERS[i]}
        onChange={e => {
          const options: NewQuestionPayload["options"] = [...question.options];
          options[i] = e.target.value;
          change({ ...question, options });
        }} />
    </div>)}
  </fieldset>;
}

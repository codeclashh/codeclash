// A question with its audio clip and an optional computer voice.
import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useState } from "react";
import { mediaUrl } from "../api/client";
import { LETTERS } from "./ui";

const KEY = "quiz.readAloud";
const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;

function speak(text: string) {
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
}

export function QuestionText({ text, options, audio }: { text: string; options: string[]; audio?: string }) {
  const [on, setOn] = useState(() => canSpeak && localStorage.getItem(KEY) === "on");
  const spoken = text + ". " + options.map((option, i) => LETTERS[i] + ": " + option).join(". ");
  useEffect(() => {
    if (!on) return;
    speak(spoken);
    return () => window.speechSynthesis.cancel();
  }, [on, spoken]);
  function toggle() {
    localStorage.setItem(KEY, on ? "off" : "on");
    if (on) window.speechSynthesis.cancel();
    setOn(!on);
  }
  return <div className="question-block">
    <h2 className="question-text">{text}</h2>
    <div className="question-tools">
      {audio && <audio key={audio} controls autoPlay src={mediaUrl(audio)} aria-label="Question audio" />}
      {canSpeak && <button type="button" className="btn btn-ghost" aria-pressed={on} onClick={toggle}>
        {on ? <Volume2 size={16} aria-hidden="true" /> : <VolumeX size={16} aria-hidden="true" />}Read aloud {on ? "on" : "off"}</button>}
    </div>
  </div>;
}

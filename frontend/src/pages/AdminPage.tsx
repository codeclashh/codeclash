import { Plus, ShieldCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ApiError, createQuestion } from "../api/client";
import { useCache } from "../components/CacheContext";
import type { CreatedQuestion } from "../types";

const LETTERS = ["A", "B", "C", "D"] as const;
const CATEGORIES = ["Web", "Security", "Redis", "TypeScript", "JavaScript", "React", "Docker", "Networking", "Git", "SQL"];

export function AdminPage() {
  const { refreshStats, clearStatus } = useCache();
  const [text, setText] = useState("");
  const [options, setOptions] = useState<[string, string, string, string]>(["", "", "", ""]);
  const [answerIndex, setAnswerIndex] = useState(0);
  const [category, setCategory] = useState("Web");
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<CreatedQuestion[]>([]);

  function updateOption(index: number, value: string) {
    setOptions((prev) => {
      const next: [string, string, string, string] = [...prev] as [
        string,
        string,
        string,
        string,
      ];
      next[index] = value;
      return next;
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSuccess(null);
    setError(null);

    if (!text.trim()) {
      setError("Question text is required.");
      return;
    }
    if (options.some((opt) => !opt.trim())) {
      setError("All four options (A–D) are required.");
      return;
    }

    setSubmitting(true);
    try {
      const created = await createQuestion({
        category,
        text: text.trim(),
        options: [
          options[0].trim(),
          options[1].trim(),
          options[2].trim(),
          options[3].trim(),
        ],
        answerIndex,
      });

      setRecent((prev) => [created, ...prev]);
      setText("");
      setOptions(["", "", "", ""]);
      setAnswerIndex(0);
      setSuccess(`Question ${created.id} added and Redis cache invalidated.`);
      clearStatus();
      void refreshStats();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to create question."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="page-main">
      <div className="page-container-wide">
        <div className="section-header">
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <h1 className="page-title">Question Manager</h1>
            <span className="chip chip-primary">
              <ShieldCheck size={14} aria-hidden="true" />
              Admin
            </span>
          </div>
        </div>

        <div className="admin-grid">
          <section className="card">
            <h2 className="card-title">Add New Question</h2>
            <p className="card-subtitle">
              Submitting clears the Redis question pool cache so new questions appear immediately.
            </p>

            <form className="form-stack" onSubmit={(e) => void handleSubmit(e)}>
              {success && (
                <div className="banner banner-success" role="status">
                  <span>{success}</span>
                </div>
              )}
              {error && (
                <div className="banner banner-error" role="alert">
                  <span>{error}</span>
                </div>
              )}

              <div className="field">
                <label htmlFor="q-text">Question text</label>
                <textarea
                  id="q-text"
                  className="textarea"
                  placeholder="e.g. Which HTTP status code indicates the server understood the request but refuses to authorize it?"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  required
                />
              </div>

              <div className="form-row-2">
                {LETTERS.map((letter, idx) => (
                  <div className="field" key={letter}>
                    <label htmlFor={`opt-${idx}`}>Option {letter}</label>
                    <input
                      id={`opt-${idx}`}
                      className="input"
                      type="text"
                      placeholder={`Answer choice ${letter}`}
                      value={options[idx]}
                      onChange={(e) => updateOption(idx, e.target.value)}
                      required
                    />
                  </div>
                ))}
              </div>

              <div className="form-row-2">
                <div className="field">
                  <label htmlFor="q-answer">Correct answer</label>
                  <select
                    id="q-answer"
                    className="select"
                    value={answerIndex}
                    onChange={(e) => setAnswerIndex(Number(e.target.value))}
                  >
                    {LETTERS.map((letter, idx) => (
                      <option key={letter} value={idx}>
                        Option {letter}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="q-category">Category</label>
                  <select
                    id="q-category"
                    className="select"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  <Plus size={16} aria-hidden="true" />
                  <span>{submitting ? "Adding..." : "Add question"}</span>
                </button>
              </div>
            </form>
          </section>

          <aside className="card">
            <div className="recent-header">
              <h2 className="card-title">Recent Questions</h2>
              <span className="mono" style={{ fontSize: 12, color: "var(--on-surface-muted)" }}>
                {recent.length} added
              </span>
            </div>

            {recent.length === 0 ? (
              <p style={{ margin: 0, fontSize: 14, color: "var(--on-surface-muted)" }}>
                Questions added during this session will appear here.
              </p>
            ) : (
              <div className="recent-list">
                {recent.map((q) => (
                  <div className="recent-item" key={q.id}>
                    <div className="recent-meta">
                      <span className="chip chip-accent">{q.category}</span>
                      <span className="recent-ans">
                        Ans: {LETTERS[q.answerIndex] ?? q.answerIndex}
                      </span>
                    </div>
                    <p className="recent-text">{q.text}</p>
                  </div>
                ))}
              </div>
            )}
          </aside>
        </div>
      </div>
    </main>
  );
}

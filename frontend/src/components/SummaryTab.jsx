import { useState } from "react";
import { generateSummary } from "../api";
import MathText from "./MathText";

export default function SummaryTab({ selectedDoc }) {
  const [detailLevel, setDetailLevel] = useState("detailed");
  const [topic, setTopic] = useState("");
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleGenerate(event) {
    event.preventDefault();
    if (!selectedDoc || loading) return;

    setLoading(true);
    setError("");

    try {
      const data = await generateSummary({
        fileName: selectedDoc,
        detailLevel,
        topic,
      });
      setSummary(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>Study Guide &amp; Formulas</h2>
          <p className="muted">
            Active PDF: <strong>{selectedDoc || "None selected"}</strong>
          </p>
        </div>
      </div>

      <form className="controls" onSubmit={handleGenerate}>
        <label>
          Detail Level
          <select
            value={detailLevel}
            onChange={(e) => setDetailLevel(e.target.value)}
          >
            <option value="detailed">Detailed</option>
            <option value="concise">Concise</option>
          </select>
        </label>

        <label className="grow">
          Topic (optional)
          <input
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Leave empty for full chapter"
          />
        </label>

        <button
          type="submit"
          className="primary-btn"
          disabled={!selectedDoc || loading}
        >
          {loading ? "Summarizing..." : "Generate Summary"}
        </button>
      </form>

      {error && <p className="msg error">{error}</p>}

      {summary && (
        <div className="stack">
          <article className="card">
            <h3>Overview</h3>
            <MathText content={summary.overview} />
          </article>

          {summary.key_concepts?.length > 0 && (
            <article className="card">
              <h3>Key Concepts</h3>
              <ul className="bullet-list">
                {summary.key_concepts.map((item, idx) => (
                  <li key={idx}>
                    <MathText content={item} />
                  </li>
                ))}
              </ul>
            </article>
          )}

          {summary.definitions?.length > 0 && (
            <article className="card">
              <h3>Key Definitions</h3>
              <div className="stack-sm">
                {summary.definitions.map((item, idx) => (
                  <div key={idx} className="sub-card">
                    <div className="card-top">
                      <strong>{item.term}</strong>
                      <span className="page-tag">Page {item.page}</span>
                    </div>
                    <MathText content={item.definition} />
                  </div>
                ))}
              </div>
            </article>
          )}

          {summary.formulas_and_theorems?.length > 0 && (
            <article className="card">
              <h3>Formulas &amp; Theorems</h3>
              <div className="stack-sm">
                {summary.formulas_and_theorems.map((item, idx) => (
                  <div key={idx} className="sub-card">
                    <div className="card-top">
                      <strong>{item.name}</strong>
                      <span className="page-tag">Page {item.page}</span>
                    </div>
                    <div className="formula-box">
                      <MathText content={item.expression} isFormula />
                    </div>
                    <div className="muted when-to-use">
                      <strong>When to use:</strong>
                      <MathText content={item.when_to_use} />
                    </div>
                  </div>
                ))}
              </div>
            </article>
          )}

          {summary.exam_tips?.length > 0 && (
            <article className="card">
              <h3>Exam Tips</h3>
              <ul className="bullet-list">
                {summary.exam_tips.map((tip, idx) => (
                  <li key={idx}>
                    <MathText content={tip} />
                  </li>
                ))}
              </ul>
            </article>
          )}
        </div>
      )}
    </section>
  );
}
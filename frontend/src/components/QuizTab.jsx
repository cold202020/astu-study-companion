import { useState } from "react";
import { generateQuiz } from "../api";
const LETTERS = ["A", "B", "C", "D"];

export default function QuizTab({
  documents = [],
  selectedDoc,
  onSelectDoc,
}) {
  const docNames = documents.map((doc) =>
    typeof doc === "string" ? doc : doc.file_name
  );
  const activeDoc =
    selectedDoc && docNames.includes(selectedDoc)
      ? selectedDoc
      : docNames[0] || "";
  const [numQuestions, setNumQuestions] = useState(5);
  const [difficulty, setDifficulty] = useState("medium");
  const [topic, setTopic] = useState("");
  const [quiz, setQuiz] = useState(null);
  const [answers, setAnswers] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleGenerate(event) {
    event.preventDefault();
    if (!activeDoc || loading) return;

    setLoading(true);
    setError("");
    setAnswers({});

    try {
      const data = await generateQuiz({
        fileName: activeDoc,
        numQuestions,
        difficulty,
        topic,
      });
      setQuiz(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function handleSelectOption(qIdx, letter) {
    if (answers[qIdx]) return;
    setAnswers((prev) => ({ ...prev, [qIdx]: letter }));
  }

  const total = quiz?.questions?.length || 0;
  const answeredCount = Object.keys(answers).length;
  const correctCount = quiz
    ? quiz.questions.filter((q, idx) => answers[idx] === q.correct_option).length
    : 0;

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>Practice Quiz</h2>
        </div>
        {total > 0 && (
          <div className="score-badge">
            Score: {correctCount} / {total} ({answeredCount} answered)
          </div>
        )}
      </div>

      <div className="active-doc-bar">
        <span className="active-doc-label">Active PDF</span>
        {docNames.length === 0 ? (
          <span className="active-doc-empty">
            No lecture PDF uploaded yet — attach one in Chat.
          </span>
        ) : docNames.length === 1 ? (
          <span className="active-doc-name" title={activeDoc}>
            {activeDoc}
          </span>
        ) : (
          <select
            className="active-doc-select"
            value={activeDoc}
            onChange={(event) => onSelectDoc(event.target.value)}
            aria-label="Select lecture PDF"
          >
            {docNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        )}
      </div>

      <form className="controls" onSubmit={handleGenerate}>
        <label>
          Questions
          <input
            type="number"
            min="1"
            max="15"
            value={numQuestions}
            onChange={(e) => setNumQuestions(e.target.value)}
          />
        </label>

        <label>
          Difficulty
          <select
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value)}
          >
            <option value="easy">Easy</option>
            <option value="medium">Medium</option>
            <option value="hard">Hard</option>
          </select>
        </label>

        <label className="grow">
          Topic (optional)
          <input
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="e.g., subspaces, linear independence"
          />
        </label>

        <button
          type="submit"
          className="primary-btn"
          disabled={!activeDoc || loading}
        >
          {loading ? "Generating..." : "Generate Quiz"}
        </button>
      </form>

      {error && <p className="msg error">{error}</p>}

      {quiz && (
        <div className="stack">
          {quiz.questions.map((q, qIdx) => {
            const picked = answers[qIdx];
            return (
              <article key={qIdx} className="card">
                <div className="card-top">
                  <strong>Question {qIdx + 1}</strong>
                  <span className="page-tag">Page {q.page}</span>
                </div>
                <p className="question-text">{q.question}</p>

                <div className="options">
                  {q.options.map((opt, oIdx) => {
                    const letter = LETTERS[oIdx] || opt.trim()[0];
                    let stateClass = "";
                    if (picked) {
                      if (letter === q.correct_option) stateClass = "correct";
                      else if (letter === picked) stateClass = "wrong";
                    }
                    return (
                      <button
                        key={oIdx}
                        type="button"
                        className={`option-btn ${stateClass}`}
                        onClick={() => handleSelectOption(qIdx, letter)}
                        disabled={Boolean(picked)}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>

                {picked && (
                  <div className="explanation">
                    <strong>
                      {picked === q.correct_option ? "Correct!" : `Answer: ${q.correct_option}`}
                    </strong>{" "}
                    {q.explanation}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
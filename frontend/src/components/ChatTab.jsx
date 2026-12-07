import { useState, useEffect, useRef } from "react";
import { sendChat, uploadPdf } from "../api";
import MathText from "./MathText";

const GREETING_RE = /^(hi+|hey+|hello+|yo+|sup|greetings|good\s*(morning|afternoon|evening)|selam|salem)[!.,?\s]*$/i;
export default function ChatTab({
  chatId,
  messages = [],
  onUpdateMessages,
  onNewChat,
  hasDocuments,
  documents = [],
  documentsCount,
  selectedDoc,
  onUploadSuccess,
}) {
  const [question, setQuestion] = useState("");
  const [pendingFile, setPendingFile] = useState(null);
  const [hasUploadedDocument, setHasUploadedDocument] = useState(false);
  const [scope, setScope] = useState("all"); // "all" | "selected"
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState("");
  const [error, setError] = useState("");

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);

  const activeFileName = scope === "selected" ? selectedDoc || null : null;
  const busy = loading || uploading;
  const chatAvailable = hasDocuments || hasUploadedDocument;
  const firstAssistantIdx = messages.findIndex((m) => m.role === "assistant");
  const canSend =
    !busy &&
    (Boolean(pendingFile) || Boolean(question.trim()));

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  useEffect(() => {
    if (!uploadStatus || uploading) return;

    const timer = setTimeout(() => setUploadStatus(""), 4000);
    return () => clearTimeout(timer);
  }, [uploadStatus, uploading]);

  function handleFileChange(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const alreadyUploaded = documents.some((doc) => {
      const name = typeof doc === "string" ? doc : doc.file_name;
      return name.toLowerCase() === file.name.toLowerCase();
    });

    if (alreadyUploaded) {
      setUploadStatus("");
      setError(`"${file.name}" is already uploaded.`);
      return;
    }

    setError("");
    setUploadStatus("");
    setPendingFile(file);
    setTimeout(() => inputRef.current?.focus(), 0);
  }

  function handleRemovePendingFile() {
    setPendingFile(null);
    setError("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const trimmed = question.trim();

    if (busy) return;
    if (!pendingFile && !trimmed) return;

    let uploadedFileName = null;

    if (!pendingFile && !hasDocuments) {
      const replyText = GREETING_RE.test(trimmed)
        ? "Hi! I'm ASTU Study Companion. Click the + button below to attach a lecture PDF, and I can answer questions, explain concepts, or build quizzes and summaries from your notes."
        : "I don't have any lecture PDFs loaded yet. Click the + button below to attach your lecture notes, and I'll answer your question right away.";

      setError("");
      setQuestion("");
      onUpdateMessages(chatId, (prev) => [
        ...prev,
        { role: "user", text: trimmed },
      ]);

      setLoading(true);
      try {
        await new Promise((resolve) => setTimeout(resolve, 550));
        onUpdateMessages(chatId, (prev) => [
          ...prev,
          { role: "assistant", text: replyText, sources: [] },
        ]);
      } finally {
        setLoading(false);
      }
      return;
    }

    if (pendingFile) {
      const fileToUpload = pendingFile;
      setUploading(true);
      setUploadStatus(`Indexing "${fileToUpload.name}"...`);

      try {
        const result = await uploadPdf(fileToUpload);
        uploadedFileName = result.file_name;
        setPendingFile(null);
        setUploadStatus(
          `Added "${result.file_name}" (${result.chunks_added} chunks)`
        );
        const refreshedDocuments = await onUploadSuccess(result.file_name);
        setHasUploadedDocument(!refreshedDocuments?.length);
      } catch (err) {
        setUploadStatus("");
        setError(err.message);
        setUploading(false);
        return;
      } finally {
        setUploading(false);
      }
    }

    if (!trimmed) return;

    onUpdateMessages(chatId, (prev) => [
      ...prev,
      { role: "user", text: trimmed, attachment: uploadedFileName },
    ]);
    setQuestion("");
    setLoading(true);

    try {
      const targetDoc = uploadedFileName || activeFileName;
      const data = await sendChat(trimmed, chatId, targetDoc);
      onUpdateMessages(chatId, (prev) => [
        ...prev,
        { role: "assistant", text: data.answer, sources: data.sources || [] },
      ]);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function handleReset() {
    setError("");
    setUploadStatus("");
    setQuestion("");
    setPendingFile(null);
    onNewChat();
  }

  return (
    <section className="panel chat-panel">
      <div className="panel-header">
        <div>
          <h2>Lecture Chat</h2>
          <p className="muted">
            {scope === "selected" && selectedDoc
              ? `Searching only: ${selectedDoc}`
              : `Searching across all uploaded PDFs (${documentsCount})`}
          </p>
        </div>

        <div className="header-actions">
          <div className="scope-toggle" role="group" aria-label="Chat PDF scope">
            <button
              type="button"
              className={scope === "all" ? "active" : ""}
              onClick={() => setScope("all")}
            >
              All PDFs
            </button>
            <button
              type="button"
              className={scope === "selected" ? "active" : ""}
              onClick={() => setScope("selected")}
              disabled={!selectedDoc}
            >
              Selected PDF
            </button>
          </div>

          <button
  type="button"
  className="secondary-btn"
  onClick={handleReset}
  disabled={messages.length === 0 && !pendingFile}
  title="Save current conversation and start a new chat"
>
  + New Chat
</button>
        </div>
      </div>

      <div className="chat-log">
        {messages.length === 0 && (
          <div className="empty-state">
            {chatAvailable
              ? scope === "selected" && selectedDoc
                ? `Ask anything from "${selectedDoc}"`
                : "Ask a question across any of your uploaded lecture PDFs."
              : "Click + below to attach a lecture PDF, add an optional caption, and press send."}
          </div>
        )}

        {messages.map((msg, idx) => (
          <div key={idx} className={`bubble ${msg.role}`}>
            {msg.role === "assistant" && idx === firstAssistantIdx && (
              <div className="bubble-role">ASTU Study Companion</div>
            )}

            <div className="bubble-body">
              {msg.role === "user" && msg.attachment && (
                <div className="bubble-attachment" title={msg.attachment}>
                  <svg
                    width="13"
                    height="13"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline points="14 2 14 8 20 8" />
                  </svg>
                  <span>{msg.attachment}</span>
                </div>
              )}

              {msg.role === "assistant" ? (
                <MathText content={msg.text} />
              ) : (
                <p>{msg.text}</p>
              )}
            </div>

            {msg.sources && msg.sources.length > 0 && (
              <div className="sources">
                {msg.sources.map((src, sIdx) => (
                  <span key={sIdx} className="source-pill">
                    {src.file_name} · Pages {src.pages.join(", ")}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}

        {loading && <div className="bubble assistant muted">Thinking...</div>}
        <div ref={messagesEndRef} />
      </div>

      {uploadStatus && <p className="msg success">{uploadStatus}</p>}
      {error && <p className="msg error">{error}</p>}

      <form className="chat-form" onSubmit={handleSubmit}>
        {pendingFile && (
          <div className="staged-file-row">
            <div className="staged-file-chip" title={pendingFile.name}>
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
              </svg>
              <span className="staged-file-name">{pendingFile.name}</span>
              <button
                type="button"
                className="staged-file-remove"
                onClick={handleRemovePendingFile}
                disabled={busy}
                aria-label="Remove attached PDF"
                title="Remove PDF"
              >
                ×
              </button>
            </div>
          </div>
        )}

        <div className="chat-input-row">
          <label
            className={`attach-btn ${busy ? "disabled" : ""}`}
            title="Attach lecture PDF"
            aria-label="Attach lecture PDF"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            <input
              type="file"
              accept=".pdf"
              onChange={handleFileChange}
              disabled={busy}
              hidden
            />
          </label>

          <input
            ref={inputRef}
            type="text"
            value={question}
            onChange={(e) => {
              setQuestion(e.target.value);
              if (error) setError("");
            }}
            placeholder={
              pendingFile
                ? `Add a caption or question for "${pendingFile.name}" (optional)...`
                : chatAvailable
                ? scope === "selected" && selectedDoc
                  ? `Ask about ${selectedDoc}...`
                  : "Ask across all uploaded lecture notes..."
                : "Click + to attach a lecture PDF first..."
            }
            disabled={busy}
          />

          <button
            type="submit"
            className="send-btn"
            disabled={!canSend}
            aria-label={pendingFile ? "Upload PDF and send" : "Send message"}
            title={pendingFile ? "Upload PDF and send" : "Send message"}
          >
            {busy ? (
              <span className="send-spinner" aria-hidden="true" />
            ) : (
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="12" y1="19" x2="12" y2="5" />
                <polyline points="5 12 12 5 19 12" />
              </svg>
            )}
          </button>
        </div>
      </form>
    </section>
  );
}
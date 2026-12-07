import { useEffect, useState } from "react";
import { deleteDocument, fetchDocuments, resetChat } from "./api";
import ChatTab from "./components/ChatTab";
import QuizTab from "./components/QuizTab";
import SummaryTab from "./components/SummaryTab";
import "./App.css";
import "katex/dist/katex.min.css";
import MenuDrawer from "./components/MenuDrawer";

const CHATS_STORAGE_KEY = "astu_study_chats_v1";

function createChatId() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `session-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function loadSavedChats() {
  try {
    const raw = localStorage.getItem(CHATS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return parsed.filter(hasRealContent);
  }
}
const GREETING_ONLY_RE =
  /^(hi+|hey+|hello+|yo+|sup|greetings|good\s*(morning|afternoon|evening)|thanks?|thank\s*you|thx|ok(ay)?|cool|bye+|goodbye|see\s*ya|cya|salem|selam)[!.,?\s]*$/i;

function deriveChatTitle(messages) {
  const userMessages = messages.filter((m) => m.role === "user");

  // 1. Prefer the first meaningful (non-greeting) question
  const meaningful = userMessages.find((m) => {
    const text = (m.text || "").trim();
    return text.length > 0 && !GREETING_ONLY_RE.test(text);
  });

  if (meaningful) {
    const clean = meaningful.text.trim();
    return clean.length > 42 ? `${clean.slice(0, 42)}…` : clean;
  }

  // 2. If the student uploaded a PDF without a question yet, use the file name
  const withAttachment = userMessages.find((m) => m.attachment);
  if (withAttachment) {
    const name = withAttachment.attachment.replace(/\.pdf$/i, "");
    return name.length > 42 ? `${name.slice(0, 42)}…` : name;
  }

  // 3. Only greetings so far — hold off until a real question arrives
  return "New Chat";
}
function hasRealContent(chat) {
  return (chat?.messages || []).some((m) => {
    if (m.role !== "user") return false;
    const text = (m.text || "").trim();
    return Boolean(m.attachment) || (text.length > 0 && !GREETING_ONLY_RE.test(text));
  });
}
function resolveSelectedDoc(currentDoc, documents, preferFile) {
  if (preferFile && documents.includes(preferFile)) return preferFile;
  if (documents.length === 0) return "";
  if (!currentDoc || !documents.includes(currentDoc)) return documents[0];
  return currentDoc;
}

export default function App() {
  const [documents, setDocuments] = useState([]);
  const [selectedDoc, setSelectedDoc] = useState("");
  const [activeTab, setActiveTab] = useState("chat");
  const [loadError, setLoadError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem("theme");
    if (saved === "dark" || saved === "light") return saved;
    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  });
  const [chats, setChats] = useState(loadSavedChats);
  const [activeChatId, setActiveChatId] = useState(
    () => createChatId());
  const historyChats = chats.filter(hasRealContent);

  useEffect(() => {
    try {
      localStorage.setItem(
        CHATS_STORAGE_KEY,
        JSON.stringify(chats.filter(hasRealContent))
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [chats]);

  const activeMessages =
    chats.find((c) => c.id === activeChatId)?.messages || [];

  function handleUpdateChatMessages(chatId, updater) {
    setChats((prev) => {
      const existing = prev.find((c) => c.id === chatId);
      const currentMessages = existing ? existing.messages : [];
      const nextMessages =
        typeof updater === "function" ? updater(currentMessages) : updater;

      if (nextMessages.length === 0) {
        return prev.filter((c) => c.id !== chatId);
      }

      const updatedChat = {
        id: chatId,
        title: deriveChatTitle(nextMessages),
        messages: nextMessages,
        updatedAt: Date.now(),
      };

      const others = prev.filter((c) => c.id !== chatId);
      return [updatedChat, ...others].slice(0, 30);
    });
  }

  function handleSelectChat(chatId) {
    setActiveChatId(chatId);
    setActiveTab("chat");
  }

  function handleNewChat() {
    setActiveChatId(createChatId());
    setActiveTab("chat");
  }

  function handleDeleteChat(chatId) {
    setChats((prev) => prev.filter((c) => c.id !== chatId));
    resetChat(chatId, null).catch(() => {});

    if (activeChatId === chatId) {
      setActiveChatId(createChatId());
    }
  }
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("theme", theme);
  }, [theme]);

  async function refreshDocuments(preferFile = null) {
    try {
      const data = await fetchDocuments();
      const list = data.documents || [];
      setLoadError("");
      setDocuments(list);
      setSelectedDoc((currentDoc) =>
        resolveSelectedDoc(currentDoc, list, preferFile)
      );
      return list;
    } catch (err) {
      setLoadError(
        `Cannot reach FastAPI backend at http://127.0.0.1:8000 (${err.message})`
      );
      return null;
    }
  }

  async function handleDeleteDoc(fileName) {
    try {
      setLoadError("");
      await deleteDocument(fileName);
      const updated = documents.filter((doc) => doc !== fileName);
      setDocuments(updated);
      if (selectedDoc === fileName) {
        setSelectedDoc(updated[0] || "");
      }
    } catch (err) {
      setLoadError(`Failed to delete "${fileName}": ${err.message}`);
    }
  }

  useEffect(() => {
    let active = true;

    fetchDocuments()
      .then((data) => {
        if (!active) return;
        const list = data.documents || [];
        setLoadError("");
        setDocuments(list);
        setSelectedDoc((currentDoc) =>
          resolveSelectedDoc(currentDoc, list, null)
        );
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(
          `Cannot reach FastAPI backend at http://127.0.0.1:8000 (${err.message})`
        );
      });

    return () => {
      active = false;
    };
  }, []);

  function toggleTheme() {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <button
          type="button"
          className="hamburger-btn"
          onClick={() => setMenuOpen(true)}
          aria-label="Open menu"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </svg>
        </button>

        <span className="topbar-title">ASTU Study Companion</span>
        <span className="topbar-badge">{activeTab}</span>
      </header>

      <MenuDrawer
        isOpen={menuOpen}
        onClose={() => setMenuOpen(false)}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        documents={documents}
        selectedDoc={selectedDoc}
        onSelectDoc={setSelectedDoc}
        onDeleteDoc={handleDeleteDoc}
        chats={historyChats}
        activeChatId={activeChatId}
        onSelectChat={handleSelectChat}
        onDeleteChat={handleDeleteChat}
        theme={theme}
        onToggleTheme={toggleTheme}
      />

      <main className="main-area">
        {loadError && <p className="msg error">{loadError}</p>}

        <div className="tab-pane" hidden={activeTab !== "chat"}>
          <ChatTab
            chatId={activeChatId}
            messages={activeMessages}
            onUpdateMessages={handleUpdateChatMessages}
            onNewChat={handleNewChat}
            hasDocuments={documents.length > 0}
            documents={documents}
            onUploadSuccess={refreshDocuments}
            documentsCount={documents.length}
            selectedDoc={selectedDoc}
          />
        </div>

        <div className="tab-pane" hidden={activeTab !== "quiz"}>
          <QuizTab
           documents={documents}
           selectedDoc={selectedDoc}
           onSelectDoc={setSelectedDoc}
          />
        </div>

        <div className="tab-pane" hidden={activeTab !== "summary"}>
          <SummaryTab
           documents={documents}
           selectedDoc={selectedDoc}
           onSelectDoc={setSelectedDoc} 
          />
        </div>
      </main>
    </div>
  );
}
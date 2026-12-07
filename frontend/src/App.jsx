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
    return [];
  }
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
    () => loadSavedChats()[0]?.id || createChatId()
  );

  useEffect(() => {
    try {
      localStorage.setItem(CHATS_STORAGE_KEY, JSON.stringify(chats));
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

      const firstUser = nextMessages.find((m) => m.role === "user");
      const autoTitle = firstUser
        ? firstUser.text.slice(0, 42) +
          (firstUser.text.length > 42 ? "…" : "")
        : "Untitled Chat";

      const updatedChat = {
        id: chatId,
        title: existing?.title || autoTitle,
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
      setLoadError("");
      const data = await fetchDocuments();
      const list = data.documents || [];
      setDocuments(list);
      if (preferFile && list.includes(preferFile)) {
        setSelectedDoc(preferFile);
      } else if (list.length === 0) {
        setSelectedDoc("");
      } else if (!selectedDoc || !list.includes(selectedDoc)) {
        setSelectedDoc(list[0]);
      }
    } catch (err) {
      setLoadError(
        `Cannot reach FastAPI backend at http://127.0.0.1:8000 (${err.message})`
      );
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
    refreshDocuments();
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
        chats={chats}
        activeChatId={activeChatId}
        onSelectChat={handleSelectChat}
        onNewChat={handleNewChat}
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
          <QuizTab selectedDoc={selectedDoc} />
        </div>

        <div className="tab-pane" hidden={activeTab !== "summary"}>
          <SummaryTab selectedDoc={selectedDoc} />
        </div>
      </main>
    </div>
  );
}
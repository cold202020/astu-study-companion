import { useEffect } from "react";

export default function MenuDrawer({
  isOpen,
  onClose,
  activeTab,
  onSelectTab,
  documents,
  selectedDoc,
  onSelectDoc,
  onDeleteDoc,
  chats = [],
  activeChatId,
  onSelectChat,
  onNewChat,
  onDeleteChat,
  theme,
  onToggleTheme,
}) {
  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(e) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  const navItems = [
    { id: "chat", label: "Chat" },
    { id: "quiz", label: "Quiz" },
    { id: "summary", label: "Summary" },
  ];

  function handleTabClick(tabId) {
    onSelectTab(tabId);
    onClose();
  }

  function handleDocClick(docName) {
    onSelectDoc(docName);
    onClose();
  }

  function handleChatClick(chatId) {
    onSelectChat(chatId);
    onClose();
  }

  function handleNewChatClick() {
    onNewChat();
    onClose();
  }

  return (
    <>
      <div
        className={`drawer-backdrop ${isOpen ? "open" : ""}`}
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        className={`menu-drawer ${isOpen ? "open" : ""}`}
        aria-label="Main navigation"
        aria-hidden={!isOpen}
      >
        <div className="drawer-header">
          <div>
            <h1 className="drawer-brand">ASTU Study Companion</h1>
            <p className="drawer-subtitle">
              Upload lectures. Chat, quiz, and summarize.
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close menu"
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
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="drawer-body">
          {/* Workspace Navigation */}
          <div className="drawer-section">
            <div className="drawer-label">WORKSPACE</div>
            <nav className="drawer-nav">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`drawer-nav-item ${
                    activeTab === item.id ? "active" : ""
                  }`}
                  onClick={() => handleTabClick(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </nav>
          </div>

          {/* Uploaded PDFs */}
          <div className="drawer-section">
            <div className="drawer-label">
              LECTURE PDFS ({documents.length})
            </div>
            {documents.length === 0 ? (
              <p className="drawer-empty">No PDFs uploaded yet.</p>
            ) : (
              <ul className="drawer-doc-list">
                {documents.map((doc) => {
                  const docName = typeof doc === "string" ? doc : doc.file_name;
                  const isSelected = selectedDoc === docName;

                  return (
                    <li
                      key={docName}
                      className={`drawer-doc-item ${
                        isSelected ? "selected" : ""
                      }`}
                    >
                      <button
                        type="button"
                        className="drawer-doc-select"
                        onClick={() => handleDocClick(docName)}
                        title={docName}
                      >
                        {docName}
                      </button>
                      <button
                        type="button"
                        className="drawer-doc-delete"
                        onClick={() => onDeleteDoc(docName)}
                        aria-label={`Delete ${docName}`}
                        title={`Delete ${docName}`}
                      >
                        ×
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Chat History (below Lecture PDFs) */}
          <div className="drawer-section">
            <div className="drawer-section-header">
              <span className="drawer-label">
                CHAT HISTORY ({chats.length})
              </span>
              <button
                type="button"
                className="drawer-new-btn"
                onClick={handleNewChatClick}
                title="Start a new chat"
              >
                + New Chat
              </button>
            </div>

            {chats.length === 0 ? (
              <p className="drawer-empty">No chat history yet.</p>
            ) : (
              <ul className="drawer-doc-list">
                {chats.map((chat) => {
                  const isSelected =
                    activeTab === "chat" && activeChatId === chat.id;

                  return (
                    <li
                      key={chat.id}
                      className={`drawer-doc-item ${
                        isSelected ? "selected" : ""
                      }`}
                    >
                      <button
                        type="button"
                        className="drawer-doc-select"
                        onClick={() => handleChatClick(chat.id)}
                        title={chat.title}
                      >
                        {chat.title}
                      </button>
                      <button
                        type="button"
                        className="drawer-doc-delete"
                        onClick={() => onDeleteChat(chat.id)}
                        aria-label={`Delete chat ${chat.title}`}
                        title="Delete chat"
                      >
                        ×
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Theme Toggle pinned to bottom */}
        <div className="drawer-footer">
          <button
            type="button"
            className="drawer-theme-btn"
            onClick={onToggleTheme}
          >
            {theme === "dark" ? (
              <>
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="12" cy="12" r="5" />
                  <line x1="12" y1="1" x2="12" y2="3" />
                  <line x1="12" y1="21" x2="12" y2="23" />
                  <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                  <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                  <line x1="1" y1="12" x2="3" y2="12" />
                  <line x1="21" y1="12" x2="23" y2="12" />
                  <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
                  <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
                </svg>
                <span>Switch to Light Mode</span>
              </>
            ) : (
              <>
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
                <span>Switch to Dark Mode</span>
              </>
            )}
          </button>
        </div>
      </aside>
    </>
  );
}
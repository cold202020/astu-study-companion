// src/api.js
const API_BASE = (
  import.meta.env.VITE_API_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");
const WORKSPACE_KEY = "astu_study_workspace_id";

function getWorkspaceId() {
  let id = localStorage.getItem(WORKSPACE_KEY);
  if (!id) {
    id =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `ws-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(WORKSPACE_KEY, id);
  }
  return id;
}

function apiHeaders(extra = {}) {
  return {
    "X-Workspace-Id": getWorkspaceId(),
    ...extra,
  };
}

export function getSessionId() {
  const key = "astu_study_session_id";
  let id = localStorage.getItem(key);
  if (!id) {
    id =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `session-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(key, id);
  }
  return id;
}

async function parseResponse(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.detail || `Request failed (${response.status})`);
  }
  return data;
}

export async function fetchDocuments() {
  const res = await fetch(`${API_BASE}/documents`, {
  headers: apiHeaders(),
});
  return parseResponse(res);
}
export async function deleteDocument(fileName) {
  const res = await fetch(
    `${API_BASE}/documents/${encodeURIComponent(fileName)}`,
    {
      method: "DELETE",
      headers: apiHeaders(),
    }
  );
  return parseResponse(res);
}

export async function uploadPdf(file) {
  const formData = new FormData();
  formData.append("file", file);

  const res = await fetch(`${API_BASE}/upload`, {
    method: "POST",
    headers: apiHeaders(),
    body: formData,
  });

  return parseResponse(res);
}

export async function sendChat(
  question,
  sessionId = "web-default",
  fileName = null
) {
  const res = await fetch(`${API_BASE}/chat`, {
  method: "POST",
  headers: apiHeaders({ "Content-Type": "application/json" }),
  body: JSON.stringify({ question, session_id: sessionId, file_name: fileName }),
});
  return parseResponse(res);
}

export async function resetChat(
  sessionId = getSessionId(),
  fileName = null
) {
  const res = await fetch(`${API_BASE}/chat/reset`, {
    method: "POST",
    headers: apiHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ session_id: sessionId, file_name: fileName }),
  });
  return parseResponse(res);
}

export async function generateQuiz({
  fileName,
  numQuestions = 5,
  difficulty = "medium",
  topic = "",
}) {
  const res = await fetch(`${API_BASE}/quiz`, {
    method: "POST",
    headers: apiHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({
      file_name: fileName,
      num_questions: Number(numQuestions),
      difficulty,
      topic: topic.trim() ? topic.trim() : null,
    }),
  });
  return parseResponse(res);
}

export async function generateSummary({
  fileName,
  detailLevel = "detailed",
  topic = "",
}) {
  const res = await fetch(`${API_BASE}/summary`, {
    method: "POST",
    headers: apiHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({
      file_name: fileName,
      detail_level: detailLevel,
      topic: topic.trim() ? topic.trim() : null,
    }),
  });
  return parseResponse(res);
}
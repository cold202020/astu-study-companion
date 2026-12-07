---
title: ASTU Study Companion API
emoji: 🎓
colorFrom: green
colorTo: gray
sdk: docker
app_port: 7860
---

# ASTU Study Companion

A full-stack Retrieval-Augmented Generation (RAG) study assistant built for university students. Upload lecture PDFs to ask source-grounded questions, generate interactive multiple-choice quizzes, and create structured chapter summaries.

## Features

- **Lecture-Grounded RAG Chat:** Ask questions across all uploaded PDFs or scope answers to a single lecture file, complete with source citations, LaTeX math rendering, and out-of-scope guardrails.
- **Inline PDF Staging & Duplicate Protection:** Attach lecture PDFs directly from the chat bar with an optional question or caption, with automatic duplicate detection.
- **Interactive Quiz Generator:** Generate structured multiple-choice quizzes directly from any uploaded lecture PDF.
- **Chapter & Lecture Summaries:** Produce concise, organized summaries scoped to the active lecture file.
- **Per-Browser Workspace Isolation:** Each user automatically gets an isolated workspace (`X-Workspace-Id`) with separate PDF storage, vector indices, and conversation memory—no account signup required.
- **Persistent Chat History & Themes:** Conversations save locally in the slide-out drawer with smart title generation, paired with a clean light/dark mode toggle.

## Tech Stack

| Layer | Technologies |
|---|---|
| **Backend** | Python, FastAPI, Uvicorn, Pydantic |
| **RAG & AI** | LlamaIndex, Groq LLM, HuggingFace (`BAAI/bge-small-en-v1.5`) |
| **Frontend** | React, Vite, Custom CSS (Light & Dark Themes) |

## Project Structure

```text
astu-study-companion/
├── app/
│   ├── document_loader.py   # PDF loading & text chunking
│   ├── rag_engine.py        # Embeddings, vector index & chat/quiz/summary engines
│   └── server.py            # FastAPI routes & workspace isolation
├── frontend/
│   ├── src/
│   │   ├── components/      # ChatTab, QuizTab, SummaryTab, MenuDrawer, MathText
│   │   ├── api.js           # Backend client with X-Workspace-Id header
│   │   └── App.jsx          # Workspace state, chat history & theme management
│   └── package.json
├── main.py                  # Local backend entry point
├── requirements.txt         # Python dependencies
└── .env.example             # Environment variable template
```

## Local Setup

### Prerequisites
- Python 3.10+
- Node.js 18+
- A [Groq API key](https://console.groq.com/)
- A Google AI API key for embeddings

### 1. Clone the repository

```bash
git clone https://github.com/cold202020/astu-study-companion.git
cd astu-study-companion
```

### 2. Configure environment variables

Copy `.env.example` to `.env` in the project root and add your Groq and Google AI API keys:

```env
GROQ_API_KEY=your_groq_api_key_here
GOOGLE_API_KEY=your_google_api_key_here
ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
```

### 3. Run the FastAPI backend

```bash
python -m venv .venv

# Windows (PowerShell)
.\.venv\Scripts\Activate.ps1

# Linux / macOS
source .venv/bin/activate

pip install -r requirements.txt
uvicorn app.server:app --reload
```

The API runs at `http://127.0.0.1:8000` (interactive docs at `/docs`).

### 4. Run the React frontend

Open a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in your browser. For production deployments, set `VITE_API_URL` to your deployed FastAPI URL.

## API Overview

All application endpoints except `GET /` require an `X-Workspace-Id` header (generated automatically by the frontend).

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/` | Health check |
| `GET` | `/documents` | List PDFs in the current workspace |
| `POST` | `/upload` | Upload a PDF and rebuild the workspace index |
| `DELETE` | `/documents/{file_name}` | Delete a PDF and update the index |
| `POST` | `/chat` | Ask a question across all PDFs or one selected file |
| `POST` | `/chat/reset` | Clear backend memory for a chat session |
| `POST` | `/quiz` | Generate a structured quiz from a lecture PDF |
| `POST` | `/summary` | Generate a summary for a lecture PDF |
import os, re, shutil, hashlib
from collections import OrderedDict
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal, Optional

from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from llama_index.core import VectorStoreIndex
from llama_index.core.chat_engine.types import BaseChatEngine
from pydantic import BaseModel, Field

from app.document_loader import load_and_chunk_documents
from app.rag_engine import (
    PROJECT_ROOT,
    QuizResult,
    SummaryResult,
    configure_embedding_model,
    create_chat_engine,
    generate_quiz,
    generate_summary,
    get_or_create_index,
)

raw_origins = os.getenv(
    "ALLOWED_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173",
)
ALLOWED_ORIGINS = [
    origin.strip().rstrip("/")
    for origin in raw_origins.split(",")
    if origin.strip()
]

WORKSPACES_ROOT = (
    Path("/tmp/workspaces")
    if os.getenv("VERCEL")
    else PROJECT_ROOT / "workspaces"
)
WORKSPACE_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{8,64}$")
MAX_CACHED_INDICES = 20  # Keep server RAM bounded

# Per-workspace caches
workspace_indices: OrderedDict[str, VectorStoreIndex] = OrderedDict()
chat_sessions: dict[tuple[str, str, Optional[str]], BaseChatEngine] = {}


def get_workspace_id(
    x_workspace_id: str | None = Header(default=None, alias="X-Workspace-Id"),
) -> str:
    if not x_workspace_id or not WORKSPACE_ID_RE.match(x_workspace_id):
        raise HTTPException(status_code=400, detail="Missing or invalid X-Workspace-Id header.")
    return x_workspace_id


def get_workspace_dirs(workspace_id: str) -> tuple[Path, Path]:
    base = WORKSPACES_ROOT / workspace_id
    pdf_dir = base / "pdfs"
    storage_dir = base / "storage"
    pdf_dir.mkdir(parents=True, exist_ok=True)
    storage_dir.mkdir(parents=True, exist_ok=True)
    return pdf_dir, storage_dir


def clear_workspace_sessions(workspace_id: str) -> None:
    for key in [key for key in chat_sessions if key[0] == workspace_id]:
        chat_sessions.pop(key, None)


def get_workspace_index(
    workspace_id: str,
    force_rebuild: bool = False,
) -> Optional[VectorStoreIndex]:
    pdf_dir, storage_dir = get_workspace_dirs(workspace_id)
    pdfs = list(pdf_dir.glob("*.pdf"))

    if not pdfs:
        workspace_indices.pop(workspace_id, None)
        clear_workspace_sessions(workspace_id)
        if storage_dir.exists():
            shutil.rmtree(storage_dir)
        return None

    if not force_rebuild and workspace_id in workspace_indices:
        workspace_indices.move_to_end(workspace_id)
        return workspace_indices[workspace_id]

    if force_rebuild:
        workspace_indices.pop(workspace_id, None)
        clear_workspace_sessions(workspace_id)

    index = get_or_create_index(
        node_loader=lambda: load_and_chunk_documents(data_dir=pdf_dir),
        persist_dir=storage_dir,
        force_rebuild=force_rebuild,
    )

    workspace_indices[workspace_id] = index
    workspace_indices.move_to_end(workspace_id)
    if len(workspace_indices) > MAX_CACHED_INDICES:
        evicted_workspace_id, _ = workspace_indices.popitem(last=False)
        clear_workspace_sessions(evicted_workspace_id)

    return index


def require_workspace_pdf(pdf_dir: Path, file_name: str) -> Path:
    safe_name = Path(file_name).name
    pdf_path = pdf_dir / safe_name
    if safe_name != file_name or not pdf_path.is_file():
        raise HTTPException(status_code=404, detail="Document not found.")
    return pdf_path


def find_duplicate_pdf(upload_dir: Path, filename: str, content: bytes) -> str | None:
    """Return the existing file name if the same name or identical PDF content already exists."""
    target_lower = filename.lower()
    incoming_hash = hashlib.sha256(content).hexdigest()

    for existing in upload_dir.glob("*.pdf"):
        if existing.name.lower() == target_lower:
            return existing.name

        existing_hash = hashlib.sha256(existing.read_bytes()).hexdigest()
        if existing_hash == incoming_hash:
            return existing.name

    return None
NO_ANSWER_PATTERN = re.compile(
    r"(don['’]t know|do not know|couldn['’]t find|could not find|"
    r"not (covered|mentioned|found|included|in (your|the) (uploaded|lecture|current))|"
    r"only (help|assist) with academic)",
    re.IGNORECASE,
)
NO_SOURCES_MARKER = "[NO_SOURCES]"
MIN_SOURCE_SCORE = 0.60  # BAAI/bge-small-en-v1.5 cosine similarity floor
GREETINGS = {
    "hi", "hello", "hey", "yo", "hola", "salam", "selam",
    "good morning", "good afternoon", "good evening",
    "hi there", "hello there", "hey there", "how are you",
}


def is_greeting(text: str) -> bool:
    cleaned = re.sub(r"[^a-z\s]", "", text.lower()).strip()
    return cleaned in GREETINGS


@asynccontextmanager
async def lifespan(app: FastAPI):
    configure_embedding_model()
    yield
    chat_sessions.clear()
    workspace_indices.clear()


app = FastAPI(title="ASTU Study Companion API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
def health_check():
    return {"status": "ok"}


class ChatRequest(BaseModel):
    question: str
    session_id: str = "default"
    file_name: Optional[str] = None


class ResetRequest(BaseModel):
    session_id: str = "default"
    file_name: Optional[str] = None


class QuizRequest(BaseModel):
    file_name: str
    num_questions: int = Field(default=5, ge=1, le=15)
    difficulty: Literal["easy", "medium", "hard"] = "medium"
    topic: Optional[str] = None


class SummaryRequest(BaseModel):
    file_name: str
    detail_level: Literal["concise", "detailed"] = "detailed"
    topic: Optional[str] = None


@app.get("/documents")
def list_documents(workspace_id: str = Depends(get_workspace_id)):
    """List only this workspace's uploaded lecture PDFs."""
    pdf_dir, _ = get_workspace_dirs(workspace_id)
    files = sorted(path.name for path in pdf_dir.glob("*.pdf"))
    return {"count": len(files), "documents": files}


@app.delete("/documents/{file_name}")
def delete_document(
    file_name: str,
    workspace_id: str = Depends(get_workspace_id),
):
    """Delete one of this workspace's PDFs and rebuild its vector index."""
    pdf_dir, _ = get_workspace_dirs(workspace_id)
    safe_name = Path(file_name).name
    target = pdf_dir / safe_name

    if not target.exists():
        raise HTTPException(status_code=404, detail="Document not found.")

    target.unlink()
    get_workspace_index(workspace_id, force_rebuild=True)
    clear_workspace_sessions(workspace_id)
    return {"status": "deleted", "file_name": safe_name}


@app.post("/upload")
async def upload_lecture(
    file: UploadFile = File(...),
    workspace_id: str = Depends(get_workspace_id),
):
    """Save an uploaded PDF into this workspace and index it."""
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are supported.")

    pdf_dir, _ = get_workspace_dirs(workspace_id)
    safe_name = Path(file.filename).name
    destination = pdf_dir / safe_name
    content = await file.read()

    existing_name = find_duplicate_pdf(pdf_dir, safe_name, content)
    if existing_name:
        if existing_name.lower() == safe_name.lower():
            detail = f'"{safe_name}" is already uploaded.'
        else:
            detail = f'Duplicate file detected: this PDF is identical to "{existing_name}".'
        raise HTTPException(status_code=409, detail=detail)

    destination.write_bytes(content)

    try:
        index = get_workspace_index(workspace_id, force_rebuild=True)
        if index is None:
            raise ValueError("No lecture content was indexed from the uploaded PDF.")
        chunks_added = sum(
            1
            for node in index.docstore.docs.values()
            if node.metadata.get("file_name") == safe_name
        )
    except Exception as exc:
        destination.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail=f"Failed to index PDF: {exc}")

    clear_workspace_sessions(workspace_id)

    return {
        "status": "indexed",
        "file_name": safe_name,
        "chunks_added": chunks_added,
    }


@app.post("/chat")
def chat_endpoint(
    req: ChatRequest,
    workspace_id: str = Depends(get_workspace_id),
):
    question = req.question.strip()
    if not question:
        raise HTTPException(status_code=400, detail="Question cannot be empty.")

    pdf_dir, _ = get_workspace_dirs(workspace_id)
    uploaded_files = list(pdf_dir.glob("*.pdf"))

    if is_greeting(question):
        answer = (
            "Hello! Welcome to ASTU Study Companion. I'm prepared specifically "
            "for ASTU students and help using your uploaded lecture files only. "
            "Feel free to ask any question from the PDFs you've uploaded."
            if uploaded_files
            else "Hello! Welcome to ASTU Study Companion. I'm prepared specifically "
            "for ASTU students and can only help you using your uploaded lecture "
            "files. Upload a PDF using the + button whenever you're ready!"
        )
        return {
            "session_id": req.session_id,
            "file_name": req.file_name,
            "answer": answer,
            "sources": [],
        }

    if not uploaded_files:
        return {
            "session_id": req.session_id,
            "file_name": req.file_name,
            "answer": (
                "I'm sorry, I can't answer that because I only assist ASTU students "
                "using their uploaded lecture files. Please upload a lecture PDF with "
                "the + button, and I'll be glad to help from your notes."
            ),
            "sources": [],
        }

    if req.file_name is not None:
        require_workspace_pdf(pdf_dir, req.file_name)

    index = get_workspace_index(workspace_id)
    if index is None:
        raise HTTPException(
            status_code=400,
            detail="No lecture PDFs indexed yet. Upload a PDF via /upload first.",
        )

    session_key = (workspace_id, req.session_id, req.file_name)
    try:
        if session_key not in chat_sessions:
            chat_sessions[session_key] = create_chat_engine(
                index,
                similarity_top_k=5 if req.file_name else 8,
                file_name=req.file_name,
            )

        chat_engine = chat_sessions[session_key]
        response = chat_engine.chat(question)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"LLM error: {exc}")

    raw_answer = str(response).strip()
    clean_answer = raw_answer.replace(NO_SOURCES_MARKER, "").strip()
    hide_sources = (
        NO_SOURCES_MARKER in raw_answer
        or bool(NO_ANSWER_PATTERN.search(clean_answer))
    )

    sources: dict[str, list[str]] = {}
    if not hide_sources:
        raw_nodes = getattr(response, "source_nodes", [])
        relevant_nodes = [
            item for item in raw_nodes
            if getattr(item, "score", None) is None
            or getattr(item, "score") >= MIN_SOURCE_SCORE
        ]
        for item in relevant_nodes:
            file_name = str(item.node.metadata.get("file_name", "Unknown"))
            page = str(item.node.metadata.get("page_label", "N/A"))
            pages = sources.setdefault(file_name, [])
            if page not in pages:
                pages.append(page)

    return {
        "session_id": req.session_id,
        "file_name": req.file_name,
        "answer": clean_answer,
        "sources": [
            {"file_name": name, "pages": pages}
            for name, pages in sources.items()
        ],
    }

@app.post("/reset")
@app.post("/chat/reset")
def reset_chat(
    payload: ResetRequest,
    workspace_id: str = Depends(get_workspace_id),
):
    """Clear conversation memory for this workspace and chat."""
    keys = [
        key
        for key in chat_sessions
        if key[0] == workspace_id
        and key[1] == payload.session_id
        and (payload.file_name is None or key[2] == payload.file_name)
    ]
    for key in keys:
        chat_sessions.pop(key, None)
    return {"status": "cleared", "session_id": payload.session_id}


@app.post("/quiz", response_model=QuizResult)
def create_quiz(
    payload: QuizRequest,
    workspace_id: str = Depends(get_workspace_id),
):
    """Generate a structured multiple-choice quiz from one of this user's PDFs."""
    pdf_dir, _ = get_workspace_dirs(workspace_id)
    require_workspace_pdf(pdf_dir, payload.file_name)
    index = get_workspace_index(workspace_id)
    if index is None:
        raise HTTPException(
            status_code=400,
            detail="No lecture PDFs indexed yet. Upload a PDF via /upload first.",
        )

    try:
        return generate_quiz(
            index=index,
            file_name=payload.file_name,
            num_questions=payload.num_questions,
            difficulty=payload.difficulty,
            topic=payload.topic,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to generate quiz: {exc}")


@app.post("/summary", response_model=SummaryResult)
def create_summary(
    payload: SummaryRequest,
    workspace_id: str = Depends(get_workspace_id),
):
    """Generate a structured chapter summary for one of this user's PDFs."""
    pdf_dir, _ = get_workspace_dirs(workspace_id)
    require_workspace_pdf(pdf_dir, payload.file_name)
    index = get_workspace_index(workspace_id)
    if index is None:
        raise HTTPException(
            status_code=400,
            detail="No lecture PDFs indexed yet. Upload a PDF via /upload first.",
        )

    try:
        return generate_summary(
            index=index,
            file_name=payload.file_name,
            detail_level=payload.detail_level,
            topic=payload.topic,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to generate summary: {exc}")
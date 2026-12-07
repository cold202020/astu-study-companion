import json
import os
import re
from pathlib import Path
from typing import Callable, Literal, Optional, Sequence, TypeVar, Union

from pydantic import BaseModel, Field, ValidationError, field_validator

from dotenv import load_dotenv
from llama_index.core import (
    Settings,
    StorageContext,
    VectorStoreIndex,
    load_index_from_storage,
)
from llama_index.core.chat_engine import SimpleChatEngine
from llama_index.core.llms import ChatMessage, MessageRole
from llama_index.core.schema import BaseNode
from llama_index.core.vector_stores import ExactMatchFilter, MetadataFilters
from llama_index.embeddings.google_genai import GoogleGenAIEmbedding
from llama_index.llms.groq import Groq

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_EMBED_MODEL = "gemini-embedding-001"
DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b"
REQUIRED_INDEX_FILES = ("docstore.json", "index_store.json")

TModel = TypeVar("TModel", bound=BaseModel)

_embed_model: Optional[GoogleGenAIEmbedding] = None
_llm_cache: dict[tuple[str, float, int, bool], Groq] = {}


def configure_embedding_model(
    model_name: str = DEFAULT_EMBED_MODEL,
    verbose: bool = False,
) -> GoogleGenAIEmbedding:
    """Configure the Google embedding model once and register it with LlamaIndex."""
    global _embed_model

    if _embed_model is None or _embed_model.model_name != model_name:
        load_dotenv(PROJECT_ROOT / ".env")
        api_key = os.getenv("GOOGLE_API_KEY")
        if not api_key:
            raise ValueError(
                "GOOGLE_API_KEY not found. Add GOOGLE_API_KEY to your .env file or deployment secrets."
            )
        _embed_model = GoogleGenAIEmbedding(
            model_name=model_name,
            api_key=api_key,
        )

    Settings.embed_model = _embed_model
    if verbose:
        print(f"Embedding model configured: {model_name}")
    return _embed_model


def configure_llm(
    model_name: Optional[str] = None,
    temperature: float = 0.2,
    verbose: bool = False,
    max_tokens: int = 4096,
    json_mode: bool = False,
) -> Groq:
    """Load GROQ_API_KEY from .env and return a cached Groq LLM client."""
    load_dotenv(PROJECT_ROOT / ".env")
    api_key = os.getenv("GROQ_API_KEY")
    if not api_key:
        raise ValueError(
            "GROQ_API_KEY not found. Add GROQ_API_KEY=your_key to your .env file."
        )

    selected_model = model_name or os.getenv("GROQ_MODEL") or DEFAULT_GROQ_MODEL
    cache_key = (selected_model, temperature, max_tokens, json_mode)
    if cache_key in _llm_cache:
        llm = _llm_cache[cache_key]
        if not json_mode:
            Settings.llm = llm
        return llm

    additional_kwargs = {"response_format": {"type": "json_object"}} if json_mode else {}
    llm = Groq(
        model=selected_model,
        api_key=api_key,
        temperature=temperature,
        max_tokens=max_tokens,
        context_window=131072,
        additional_kwargs=additional_kwargs,
    )
    _llm_cache[cache_key] = llm
    if not json_mode:
        Settings.llm = llm
    if verbose:
        print(f"LLM configured (Groq): {selected_model}")
    return llm


def build_and_save_index(
    nodes: Sequence[BaseNode],
    persist_dir: Union[str, Path] = "storage",
    show_progress: bool = True,
    verbose: bool = False,
) -> VectorStoreIndex:
    """Build a vector index from document chunks and persist it to disk."""
    if not nodes:
        raise ValueError("Cannot build an index from an empty list of nodes.")

    embed_model = configure_embedding_model(verbose=verbose)
    index = VectorStoreIndex(
        nodes,
        embed_model=embed_model,
        show_progress=show_progress,
    )

    persist_path = Path(persist_dir)
    persist_path.mkdir(parents=True, exist_ok=True)
    index.storage_context.persist(persist_dir=str(persist_path))

    if verbose:
        print(f"Vector index saved to: {persist_path.resolve()}")
    return index


def load_existing_index(
    persist_dir: Union[str, Path] = "storage",
    verbose: bool = False,
) -> Optional[VectorStoreIndex]:
    """Load a previously saved vector index from disk if valid storage files exist."""
    persist_path = Path(persist_dir)
    if not persist_path.is_dir() or not all(
        (persist_path / filename).is_file() for filename in REQUIRED_INDEX_FILES
    ):
        if verbose:
            print(f"No valid saved index found at: {persist_path.resolve()}")
        return None

    embed_model = configure_embedding_model(verbose=verbose)

    try:
        storage_context = StorageContext.from_defaults(
            persist_dir=str(persist_path)
        )
        index = load_index_from_storage(
            storage_context,
            embed_model=embed_model,
        )
    except (FileNotFoundError, ValueError, OSError) as exc:
        print(f"Failed to load saved index from {persist_path.resolve()}: {exc}")
        return None

    if not isinstance(index, VectorStoreIndex):
        print(f"Unexpected index type loaded: {type(index).__name__}")
        return None

    if verbose:
        print(f"Existing vector index loaded from: {persist_path.resolve()}")
    return index


def get_or_create_index(
    node_loader: Callable[[], Sequence[BaseNode]],
    persist_dir: Union[str, Path] = "storage",
    force_rebuild: bool = False,
    show_progress: bool = False,
    verbose: bool = False,
) -> VectorStoreIndex:
    """Load an existing index from disk, or build and save a new one if needed."""
    persist_path = Path(persist_dir)
    if not force_rebuild:
        existing_index = load_existing_index(
            persist_dir=persist_path,
            verbose=verbose,
        )
        if existing_index is not None:
            return existing_index

    nodes = node_loader()
    return build_and_save_index(
        nodes=nodes,
        persist_dir=persist_path,
        show_progress=show_progress,
        verbose=verbose,
    )


def create_chat_engine(
    index: VectorStoreIndex,
    similarity_top_k: int = 8,
    file_name: Optional[str] = None,
    model_name: Optional[str] = None,
):
    """Create a multi-turn chat engine across all PDFs or scoped to one PDF."""
    llm = configure_llm(model_name=model_name)
    system_prompt = ("- Tone: Always be polite, respectful, and encouraging like a helpful university tutor. "
"Never reply with blunt phrases like 'don't know' or one-word answers.\n"
"- Scope & Guardrails:\n"
"  1. Greetings & thanks (e.g., 'hi', 'hello', 'thanks'): Reply warmly in one short sentence "
"inviting the student to ask about their uploaded lecture notes, and append [NO_SOURCES] at the very end.\n"
"  2. Out-of-scope / non-academic requests (e.g., sports, entertainment, personal chat, "
"non-study topics): Politely decline in one friendly sentence explaining that you are ASTU Study "
"Companion and only assist with academic topics from their uploaded lecture materials, then "
"append [NO_SOURCES] at the very end.\n"
"  3. Missing from uploaded notes: If the student asks an academic question that is not covered "
"in the uploaded PDFs, politely explain that you couldn't find that topic in their current notes "
"and suggest uploading the relevant lecture PDF or asking about a topic that is covered, then "
"append [NO_SOURCES] at the very end.\n"
"  4. Answered from uploaded notes: Give a clear, well-structured explanation grounded in the "
"retrieved lecture notes. Do NOT append [NO_SOURCES] in this case.\n"
"- Always respond in English unless the user writes a full academic message in another language "
"or explicitly asks you to switch languages.\n" )

    engine_kwargs = {
        "chat_mode": "condense_plus_context",
        "llm": llm,
        "similarity_top_k": similarity_top_k,
        "system_prompt": system_prompt,
    }
    if file_name:
        engine_kwargs["filters"] = MetadataFilters(
            filters=[ExactMatchFilter(key="file_name", value=file_name)]
        )

    return index.as_chat_engine(**engine_kwargs)


def create_general_chat_engine(
    model_name: Optional[str] = None,
) -> SimpleChatEngine:
    """Create a session-aware academic chat engine that does not require PDFs."""
    llm = configure_llm(model_name=model_name)
    system_prompt = (
        "You are ASTU Study Companion, a helpful university academic tutor. "
        "Answer questions about academic subjects using general knowledge, even when "
        "the student has not uploaded lecture PDFs. Stay strictly within academic "
        "subjects and academic skills, such as mathematics, science, engineering, "
        "history, languages, economics, computer science, research, and writing. "
        "Briefly respond to greetings and invite an academic question. If a request "
        "is clearly non-academic, politely decline and redirect the student to an "
        "academic topic. Never claim an answer is based on uploaded materials or "
        "invent citations. Be clear when you are uncertain."
    )
    return SimpleChatEngine.from_defaults(
        llm=llm,
        system_prompt=system_prompt,
    )


class QuizQuestion(BaseModel):
    question: str
    options: list[str]
    correct_option: Literal["A", "B", "C", "D"]
    explanation: str
    page: str = "N/A"

    @field_validator("page", mode="before")
    @classmethod
    def _coerce_page(cls, value: object) -> str:
        return "N/A" if value is None else str(value)


class _LLMQuizPayload(BaseModel):
    questions: list[QuizQuestion]


class QuizResult(BaseModel):
    file_name: str
    topic: Optional[str] = None
    difficulty: Literal["easy", "medium", "hard"]
    questions: list[QuizQuestion]


class KeyDefinition(BaseModel):
    term: str
    definition: str
    page: str = "N/A"

    @field_validator("page", mode="before")
    @classmethod
    def _coerce_page(cls, value: object) -> str:
        return "N/A" if value is None else str(value)


class KeyFormulaOrTheorem(BaseModel):
    name: str
    expression: str
    when_to_use: str
    page: str = "N/A"

    @field_validator("page", mode="before")
    @classmethod
    def _coerce_page(cls, value: object) -> str:
        return "N/A" if value is None else str(value)


class _LLMSummaryPayload(BaseModel):
    overview: str
    key_concepts: list[str] = Field(default_factory=list)
    definitions: list[KeyDefinition] = Field(default_factory=list)
    formulas_and_theorems: list[KeyFormulaOrTheorem] = Field(default_factory=list)
    exam_tips: list[str] = Field(default_factory=list)


class SummaryResult(BaseModel):
    file_name: str
    topic: Optional[str] = None
    detail_level: Literal["concise", "detailed"]
    overview: str
    key_concepts: list[str]
    definitions: list[KeyDefinition]
    formulas_and_theorems: list[KeyFormulaOrTheorem]
    exam_tips: list[str]


def _page_sort_key(node: BaseNode) -> tuple[int, str]:
    page = str(node.metadata.get("page_label", ""))
    return (int(page), page) if page.isdigit() else (10**9, page)


def _select_nodes_for_quiz(
    index: VectorStoreIndex,
    file_name: str,
    topic: Optional[str] = None,
    max_chunks: int = 12,
) -> list[BaseNode]:
    """Pull chunks strictly from one uploaded PDF."""
    if topic and topic.strip():
        filters = MetadataFilters(
            filters=[ExactMatchFilter(key="file_name", value=file_name)]
        )
        retriever = index.as_retriever(
            similarity_top_k=max_chunks,
            filters=filters,
        )
        results = retriever.retrieve(topic.strip())
        nodes = [item.node for item in results]
    else:
        file_nodes = [
            node
            for node in index.docstore.docs.values()
            if node.metadata.get("file_name") == file_name
        ]
        file_nodes.sort(key=_page_sort_key)

        if len(file_nodes) <= max_chunks:
            nodes = file_nodes
        else:
            step = (len(file_nodes) - 1) / (max_chunks - 1)
            nodes = [file_nodes[round(i * step)] for i in range(max_chunks)]

    if not nodes:
        raise ValueError(
            f"No indexed content found for '{file_name}'. "
            "Check GET /documents for exact file names."
        )
    return nodes


def _repair_invalid_json_escapes(text: str) -> str:
    """Escape stray single backslashes from LaTeX commands (e.g., \\subseteq) that break JSON."""
    valid_escapes = {r"\\", r"\"", r"\/", r"\b", r"\f", r"\n", r"\r", r"\t"}

    def _replacer(match: re.Match) -> str:
        token = match.group(0)
        if token in valid_escapes or token.startswith(r"\u"):
            return token
        return "\\" + token

    return re.sub(r"\\(?:u[0-9a-fA-F]{4}|.)", _replacer, text)


def _extract_json_object(raw_text: str) -> str:
    """Strip optional markdown code fences and isolate the outermost JSON object."""
    cleaned = raw_text.strip()
    fence_match = re.search(r"```(?:json)?\s*(\{.*\})\s*```", cleaned, re.DOTALL)
    if fence_match:
        cleaned = fence_match.group(1).strip()
    else:
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start == -1 or end == -1 or end <= start:
            raise ValueError("Model response did not contain a valid JSON object.")
        cleaned = cleaned[start : end + 1]
    return cleaned


def _parse_json_to_model(raw_text: str, schema_model: type[TModel]) -> TModel:
    """Extract, repair LaTeX escape issues if needed, and validate JSON against a Pydantic model."""
    json_text = _extract_json_object(raw_text)
    try:
        data = json.loads(json_text)
    except json.JSONDecodeError:
        repaired = _repair_invalid_json_escapes(json_text)
        data = json.loads(repaired)
    return schema_model.model_validate(data)


def _call_structured_json(
    system_prompt: str,
    user_prompt: str,
    schema_model: type[TModel],
    model_name: Optional[str] = None,
    temperature: float = 0.2,
    max_tokens: int = 8192,
) -> TModel:
    """Call Groq with JSON mode + high token limit, with fallback and one repair retry."""
    messages = [
        ChatMessage(role=MessageRole.SYSTEM, content=system_prompt),
        ChatMessage(role=MessageRole.USER, content=user_prompt),
    ]

    try:
        llm = configure_llm(
            model_name=model_name,
            temperature=temperature,
            max_tokens=max_tokens,
            json_mode=True,
        )
        raw_text = llm.chat(messages).message.content or ""
    except Exception:
        # Fallback if the selected model rejects json_object response_format
        llm = configure_llm(
            model_name=model_name,
            temperature=temperature,
            max_tokens=max_tokens,
            json_mode=False,
        )
        raw_text = llm.chat(messages).message.content or ""

    try:
        return _parse_json_to_model(raw_text, schema_model)
    except (ValueError, json.JSONDecodeError, ValidationError) as first_err:
        repair_messages = [
            *messages,
            ChatMessage(role=MessageRole.ASSISTANT, content=raw_text),
            ChatMessage(
                role=MessageRole.USER,
                content=(
                    f"Your previous output failed JSON/schema validation with error: {first_err}\n"
                    "Return ONLY one complete, valid JSON object matching the exact required schema keys. "
                    "Keep values concise so the JSON is not truncated, and double-escape every backslash in LaTeX."
                ),
            ),
        ]
        repaired_text = llm.chat(repair_messages).message.content or ""
        return _parse_json_to_model(repaired_text, schema_model)


def generate_quiz(
    index: VectorStoreIndex,
    file_name: str,
    num_questions: int = 5,
    difficulty: Literal["easy", "medium", "hard"] = "medium",
    topic: Optional[str] = None,
    model_name: Optional[str] = None,
) -> QuizResult:
    """Generate structured multiple-choice questions strictly from one PDF."""
    selected_nodes = _select_nodes_for_quiz(
        index=index,
        file_name=file_name,
        topic=topic,
        max_chunks=12,
    )

    context_blocks = []
    for node in selected_nodes:
        page = str(node.metadata.get("page_label", "N/A"))
        text = node.get_content().strip()
        if text:
            context_blocks.append(f"[Page {page}]\n{text}")

    context_str = "\n\n---\n\n".join(context_blocks)
    topic_line = f"Focus specifically on: {topic.strip()}\n" if topic and topic.strip() else ""

    system_prompt = (
        "You are ASTU Study Companion generating an exam-prep quiz.\n"
        "You MUST return ONLY a valid JSON object matching this EXACT schema:\n"
        '{\n'
        '  "questions": [\n'
        '    {\n'
        '      "question": "string",\n'
        '      "options": ["A. ...", "B. ...", "C. ...", "D. ..."],\n'
        '      "correct_option": "A",\n'
        '      "explanation": "string",\n'
        '      "page": "2"\n'
        '    }\n'
        '  ]\n'
        '}\n'
        "Rules:\n"
        "- Every question must be grounded directly in the provided lecture excerpts.\n"
        "- Provide exactly 4 options prefixed with 'A. ', 'B. ', 'C. ', 'D. '.\n"
        "- Set 'correct_option' to ONLY one letter: 'A', 'B', 'C', or 'D'.\n"
        "- Set 'page' to the matching [Page X] number as a string.\n"
        "- Write math cleanly using Unicode symbols (V, K, ∈, ℝ, →) without LaTeX backslashes."
    )

    user_prompt = (
        f"Create exactly {num_questions} multiple-choice questions at '{difficulty}' difficulty "
        f"using ONLY these lecture excerpts from {file_name}.\n"
        f"{topic_line}\n"
        "Lecture excerpts:\n"
        "---------------------\n"
        f"{context_str}\n"
        "---------------------"
    )

    parsed = _call_structured_json(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        schema_model=_LLMQuizPayload,
        model_name=model_name,
        temperature=0.3,
        max_tokens=8192,
    )

    return QuizResult(
        file_name=file_name,
        topic=topic.strip() if topic and topic.strip() else None,
        difficulty=difficulty,
        questions=parsed.questions,
    )


def generate_summary(
    index: VectorStoreIndex,
    file_name: str,
    detail_level: Literal["concise", "detailed"] = "detailed",
    topic: Optional[str] = None,
    model_name: Optional[str] = None,
) -> SummaryResult:
    """Generate a structured chapter summary, definitions, and key formulas for one PDF."""
    max_chunks = 8 if detail_level == "concise" else 14
    selected_nodes = _select_nodes_for_quiz(
        index=index,
        file_name=file_name,
        topic=topic,
        max_chunks=max_chunks,
    )

    context_blocks = []
    for node in selected_nodes:
        page = str(node.metadata.get("page_label", "N/A"))
        text = node.get_content().strip()
        if text:
            context_blocks.append(f"[Page {page}]\n{text}")

    context_str = "\n\n---\n\n".join(context_blocks)
    topic_line = (
        f"Focus specifically on: {topic.strip()}\n"
        if topic and topic.strip()
        else ""
    )
    depth_instruction = (
        "Keep each section brief: 3-4 key concepts, 3-4 definitions, 3-4 formulas/theorems, and 3 exam tips."
        if detail_level == "concise"
        else "Cover the major ideas thoroughly: 5-7 key concepts, 5-8 definitions, 5-8 formulas/theorems, and 4-5 exam tips."
    )

    system_prompt = (
        "You are ASTU Study Companion creating a structured study guide.\n"
        "You MUST return ONLY one valid JSON object using these EXACT top-level keys "
        "(do not rename keys, wrap inside another object, or add extra keys):\n"
        '{\n'
        '  "overview": "string",\n'
        '  "key_concepts": ["string"],\n'
        '  "definitions": [\n'
        '    {"term": "string", "definition": "string", "page": "string"}\n'
        '  ],\n'
        '  "formulas_and_theorems": [\n'
        '    {"name": "string", "expression": "string", "when_to_use": "string", "page": "string"}\n'
        '  ],\n'
        '  "exam_tips": ["string"]\n'
        '}\n'
        "Formatting rules:\n"
        "- Wrap mathematical symbols and equations in inline LaTeX using single dollar signs "
        '(e.g., "$S \\\\subseteq V$", "$\\\\mathbf{v} = c_1\\\\mathbf{v}_1 + \\\\dots + c_n\\\\mathbf{v}_n$").\n'
        "- Double-escape EVERY backslash inside JSON strings (\\\\in, \\\\subseteq, \\\\sum, \\\\frac, \\\\mathbf) "
        "so the output is strictly valid JSON.\n"
        "- Ground every definition, theorem, formula, and page number strictly in the excerpts."
    )

    user_prompt = (
        f'Generate a {detail_level} study guide for "{file_name}".\n'
        f"{topic_line}{depth_instruction}\n\n"
        "Lecture excerpts:\n"
        "---------------------\n"
        f"{context_str}\n"
        "---------------------"
    )

    parsed = _call_structured_json(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        schema_model=_LLMSummaryPayload,
        model_name=model_name,
        temperature=0.2,
        max_tokens=8192,
    )

    return SummaryResult(
        file_name=file_name,
        topic=topic.strip() if topic and topic.strip() else None,
        detail_level=detail_level,
        overview=parsed.overview,
        key_concepts=parsed.key_concepts,
        definitions=parsed.definitions,
        formulas_and_theorems=parsed.formulas_and_theorems,
        exam_tips=parsed.exam_tips,
    )
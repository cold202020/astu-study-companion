from pathlib import Path
from llama_index.core import SimpleDirectoryReader
from llama_index.core.node_parser import SentenceSplitter


PROJECT_ROOT = Path(__file__).resolve().parent.parent


def load_and_chunk_documents(
    data_dir: str | Path = PROJECT_ROOT / "data",
    chunk_size: int = 512,
    chunk_overlap: int = 50,
):
    """
    Loads course documents from the specified folder and splits them into chunks.
    """
    data_dir = Path(data_dir)

    if not data_dir.exists():
        data_dir.mkdir(parents=True, exist_ok=True)
        print(f"Created missing directory at: {data_dir}")
        return []

    reader = SimpleDirectoryReader(
        input_dir=str(data_dir),
        required_exts=[".pdf", ".docx", ".pptx"],
        recursive=False
    )
    documents = reader.load_data()

    if not documents:
        print(f"Warning: No valid documents (.pdf, .docx, .pptx) found in '{data_dir}'.")
        return []

    unique_files = {doc.metadata.get("file_name", "Unknown") for doc in documents}
    print(f"Loaded {len(documents)} page(s) across {len(unique_files)} file(s): {', '.join(unique_files)}")

    splitter = SentenceSplitter(
        chunk_size=chunk_size,
        chunk_overlap=chunk_overlap
    )
    nodes = splitter.get_nodes_from_documents(documents)
    print(f"Created {len(nodes)} chunks (size={chunk_size}, overlap={chunk_overlap}).")

    return nodes


if __name__ == "__main__":
    print("Testing document_loader.py independently...")
    test_nodes = load_and_chunk_documents()
    if test_nodes:
        print(f"Sample node preview: {test_nodes[0].text[:150].strip()}...")
def load_and_chunk_file(
    file_path: str | Path,
    chunk_size: int = 512,
    chunk_overlap: int = 50,
):
    """Load and chunk a single uploaded PDF file."""
    path = Path(file_path)
    if not path.is_file():
        raise FileNotFoundError(f"File not found: {path}")

    documents = SimpleDirectoryReader(input_files=[str(path)]).load_data()
    splitter = SentenceSplitter(
        chunk_size=chunk_size,
        chunk_overlap=chunk_overlap,
    )
    return splitter.get_nodes_from_documents(documents)
import sys
from typing import Sequence

from rich.console import Console
from rich.markdown import Markdown
from rich.panel import Panel

from app.document_loader import load_and_chunk_documents
from app.rag_engine import (
    DEFAULT_GROQ_MODEL,
    create_chat_engine,
    get_or_create_index,
)

console = Console()


def format_sources(source_nodes: Sequence) -> str:
    """Group retrieved chunks by file name and unique page numbers."""
    grouped: dict[str, list[str]] = {}
    for item in source_nodes:
        file_name = str(item.node.metadata.get("file_name", "Unknown"))
        page = str(item.node.metadata.get("page_label", "N/A"))
        pages = grouped.setdefault(file_name, [])
        if page not in pages:
            pages.append(page)

    return "\n".join(
        f"• [bold]{file_name}[/bold] — Pages: {', '.join(pages)}"
        for file_name, pages in grouped.items()
    )


def main() -> None:
    force_rebuild = "--rebuild" in sys.argv

    console.print(
        Panel.fit(
            "[bold cyan]ASTU Study Companion[/bold cyan]\n"
            "[dim]Commands: [bold]/reset[/bold] clear chat memory  •  "
            "[bold]q[/bold] quit[/dim]",
            border_style="cyan",
        )
    )

    try:
        status_msg = (
            "[cyan]Rebuilding vector index from PDFs...[/cyan]"
            if force_rebuild
            else "[cyan]Loading lecture index and Groq...[/cyan]"
        )
        with console.status(status_msg, spinner="dots"):
            index = get_or_create_index(
                node_loader=load_and_chunk_documents,
                force_rebuild=force_rebuild,
                show_progress=force_rebuild,
            )
            chat_engine = create_chat_engine(index, similarity_top_k=5)
    except ValueError as exc:
        console.print(f"[bold red]Setup error:[/bold red] {exc}")
        return

    console.print(
        f"[green]✓ Ready![/green] [dim](Model: {DEFAULT_GROQ_MODEL} | "
        f"Run with --rebuild after adding new PDFs)[/dim]"
    )

    while True:
        try:
            question = console.input("\n[bold cyan]You:[/bold cyan] ").strip()
        except (KeyboardInterrupt, EOFError):
            console.print("\n[dim]Goodbye![/dim]")
            break

        if not question:
            continue

        if question.lower() in {"exit", "q", "quit"}:
            console.print("[dim]Goodbye![/dim]")
            break

        if question.lower() in {"/reset", "reset"}:
            chat_engine.reset()
            console.print("[yellow]Conversation memory cleared. Starting fresh![/yellow]")
            continue

        try:
            with console.status("[green]Thinking...[/green]", spinner="dots"):
                response = chat_engine.chat(question)
        except Exception as exc:
            console.print(f"\n[bold red]Error generating answer:[/bold red] {exc}")
            continue

        answer_text = str(response).strip()
        console.print()
        console.print(
            Panel(
                Markdown(answer_text),
                title="[bold green]ASTU Study Companion[/bold green]",
                border_style="green",
                padding=(1, 2),
            )
        )

        source_nodes = getattr(response, "source_nodes", [])
        if source_nodes:
            console.print("[bold dim]Sources:[/bold dim]")
            console.print(format_sources(source_nodes), style="dim")


if __name__ == "__main__":
    main()
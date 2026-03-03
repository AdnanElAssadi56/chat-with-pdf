from typing import List, Dict, Any
import dataclasses
from pydantic_ai import Agent, RunContext
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from pydantic import BaseModel

from app.db.document_models import DocumentChunk, Document
from app.config import get_settings

settings = get_settings()


@dataclasses.dataclass
class AgentDependencies:
    """Dependencies injected into the Pydantic AI agent."""
    db: AsyncSession
    document_ids: List[int]
    # Accumulates every unique (filename, page) pair the tool retrieves.
    # The chat route reads this after streaming to emit a citations SSE event.
    cited_sources: List[Dict[str, Any]] = dataclasses.field(default_factory=list)


class ChatMessage(BaseModel):
    role: str
    content: str


# Initialize the Pydantic AI Agent
chat_agent = Agent(
    model='openai:gpt-4o-mini',
    deps_type=AgentDependencies,
    system_prompt=(
        "You are an intelligent document assistant. Answer user questions strictly based on "
        "context retrieved from the uploaded documents using the `search_documents` tool.\n\n"
        "IMPORTANT RULES:\n"
        "1. Always call `search_documents` before answering — never answer from memory.\n"
        "2. When the user's question spans MULTIPLE documents (e.g. 'compare', 'across all', "
        "'what do both say'), call the tool MULTIPLE TIMES with document-specific queries "
        "(e.g. 'revenue in doc A', 'revenue in doc B') to ensure each document is covered.\n"
        "3. Cite the source filename and page number for every claim you make.\n"
        "4. If the answer cannot be found in any document, say: "
        "'I cannot find the answer to this in the provided documents.'"
    )
)


@chat_agent.tool
async def search_documents(ctx: RunContext[AgentDependencies], query: str) -> str:
    """
    Search across all selected PDF documents for context relevant to the user's query.
    Performs a per-document similarity search so every selected document is always
    represented in the results, not just the one that matches best globally.
    Call this tool multiple times with targeted sub-queries to cover each document
    when doing cross-document comparisons.
    """
    from openai import AsyncOpenAI

    # 1. Embed the search query
    openai_client = AsyncOpenAI(api_key=settings.OPENAI_API_KEY)
    response = await openai_client.embeddings.create(
        input=query,
        model="text-embedding-3-large"
    )
    query_embedding = response.data[0].embedding

    # 2. Global similarity search with a relevance threshold.
    #
    #    Why this beats the old per-doc loop:
    #    - Per-doc loop forces chunks from EVERY selected doc regardless of relevance,
    #      so a research-paper doc gets cited even when answering a Harry Potter question.
    #    - Threshold approach lets irrelevant docs self-exclude: if all their chunks
    #      have cosine_distance ≥ THRESHOLD they simply won't appear.
    #    - When multiple docs ARE relevant they all appear proportionally.
    #
    THRESHOLD = 0.65   # cosine distance 0‑2; >0.65 ≈ not meaningfully similar
    PER_DOC_CAP = 5    # up to 5 chunks per doc for richer per-document context
    GLOBAL_LIMIT = 15  # raised to match (3 docs × 5 = 15 max)

    distance_expr = DocumentChunk.embedding.cosine_distance(query_embedding)

    stmt = (
        select(DocumentChunk, Document.filename, distance_expr.label("distance"))
        .join(Document, DocumentChunk.document_id == Document.id)
        .where(DocumentChunk.document_id.in_(ctx.deps.document_ids))
        .where(distance_expr < THRESHOLD)          # relevance gate ← key fix
        .order_by(distance_expr)
        .limit(GLOBAL_LIMIT * PER_DOC_CAP)         # over-fetch so the cap makes sense
    )

    result = await ctx.deps.db.execute(stmt)
    all_raw = result.all()

    if not all_raw:
        return "No relevant information found in the selected documents."

    # Apply per-doc cap: take at most PER_DOC_CAP chunks per document
    per_doc_count: dict[int, int] = {}
    all_rows = []
    for chunk, filename, _dist in all_raw:
        count = per_doc_count.get(chunk.document_id, 0)
        if count < PER_DOC_CAP:
            all_rows.append((chunk, filename))
            per_doc_count[chunk.document_id] = count + 1
        if len(all_rows) >= GLOBAL_LIMIT:
            break

    # 3. Format context — include filename so the model can cite sources
    context_parts = []
    seen_citations = set()
    for i, (chunk, filename) in enumerate(all_rows, 1):
        page_ref = f"[Page {chunk.page_number}]" if chunk.page_number else "[Unknown Page]"
        context_parts.append(
            f"--- Chunk {i} | Source: {filename} {page_ref} ---\n{chunk.text}\n"
        )
        # Track unique (filename, page) for UI citation chips
        key = (filename, chunk.page_number)
        if key not in seen_citations:
            seen_citations.add(key)
            ctx.deps.cited_sources.append({
                "filename": filename,
                "page": chunk.page_number,
                "snippet": chunk.text[:220].strip(),
            })

    return "\n".join(context_parts)

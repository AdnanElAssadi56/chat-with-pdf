from typing import Any, AsyncGenerator, Dict, List
import dataclasses
from pydantic_ai import Agent, RunContext
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from pydantic import BaseModel, Field

from app.db.document_models import DocumentChunk
from app.config import get_settings

settings = get_settings()

@dataclasses.dataclass
class AgentDependencies:
    """Dependencies injected into the Pydantic AI agent."""
    db: AsyncSession
    document_id: int
    
class ChatMessage(BaseModel):
    role: str
    content: str
    
# Initialize the Pydantic AI Agent
chat_agent = Agent(
    model='openai:gpt-4o-mini',
    deps_type=AgentDependencies,
    system_prompt=(
        "You are an intelligent document assistant. Your task is to answer user questions "
        "strictly based on the context provided from the uploaded document. "
        "Use the `search_document` tool to find relevant information from the PDF. "
        "If the answer cannot be found in the document, say 'I cannot find the answer to this in the document.' "
        "Always cite the page numbers if the information is available."
    )
)


@chat_agent.tool
async def search_document(ctx: RunContext[AgentDependencies], query: str) -> str:
    """
    Search the uploaded PDF document for context relevant to the user's query.
    This uses pgvector's cosine distance to find the most mathematically similar text chunks.
    """
    from openai import AsyncOpenAI
    
    # 1. Embed the search query
    openai_client = AsyncOpenAI(api_key=settings.OPENAI_API_KEY)
    response = await openai_client.embeddings.create(
        input=query,
        model="text-embedding-3-large"
    )
    query_embedding = response.data[0].embedding
    
    # 2. Search Postgres using pgvector cosine distance
    stmt = (
        select(DocumentChunk)
        .where(DocumentChunk.document_id == ctx.deps.document_id)
        .order_by(DocumentChunk.embedding.cosine_distance(query_embedding))
        .limit(5) # Get top 5 most relevant chunks
    )
    
    result = await ctx.deps.db.execute(stmt)
    chunks = result.scalars().all()
    
    if not chunks:
        return "No relevant information found in the document."
        
    # 3. Format context for the LLM
    context_parts = []
    for i, c in enumerate(chunks, 1):
        page_ref = f"[Page {c.page_number}]" if c.page_number else "[Unknown Page]"
        context_parts.append(f"--- Chunk {i} {page_ref} ---\n{c.text}\n")
        
    return "\n".join(context_parts)

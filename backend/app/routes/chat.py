import json
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from typing import List
from pydantic import BaseModel

from app.db.database import get_db
from app.db.document_models import Document
from app.services.chat_agent import chat_agent, AgentDependencies, ChatMessage

router = APIRouter(prefix="/chat", tags=["Chat"])


class ChatRequest(BaseModel):
    document_ids: List[int]
    messages: List[ChatMessage]


@router.post("/stream")
async def stream_chat(
    request: ChatRequest,
    db: AsyncSession = Depends(get_db)
):
    """
    Accepts a list of document IDs and a conversation history, then streams
    the Pydantic AI markdown response back via Server-Sent Events (SSE).
    After the answer is streamed, emits a final 'citations' event with all
    source (filename + page) pairs retrieved by the search tool.
    """
    if not request.document_ids:
        raise HTTPException(status_code=400, detail="At least one document_id is required.")

    if not request.messages:
        raise HTTPException(status_code=400, detail="Message history cannot be empty.")

    # Verify all requested documents exist
    result = await db.execute(
        select(Document).where(Document.id.in_(request.document_ids))
    )
    found_docs = result.scalars().all()
    if len(found_docs) != len(request.document_ids):
        raise HTTPException(status_code=404, detail="One or more documents not found.")

    last_user_message = request.messages[-1].content

    # cited_sources is populated by the search_documents tool during the run
    deps = AgentDependencies(db=db, document_ids=request.document_ids)

    async def generate():
        try:
            async with chat_agent.run_stream(
                last_user_message,
                deps=deps,
            ) as result:
                async for chunk_text in result.stream_text():
                    yield f"data: {json.dumps({'content': chunk_text})}\n\n"

            # After the full answer is streamed, emit all citations the tool collected
            if deps.cited_sources:
                yield f"data: {json.dumps({'citations': deps.cited_sources})}\n\n"

            yield "data: [DONE]\n\n"

        except Exception as e:
            yield f"data: {json.dumps({'error': str(e)})}\n\n"
            yield "data: [DONE]\n\n"

    return StreamingResponse(generate(), media_type="text/event-stream")

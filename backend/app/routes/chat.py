import json
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from typing import List

from app.db.database import get_db
from app.db.document_models import Document
from app.services.chat_agent import chat_agent, AgentDependencies, ChatMessage

router = APIRouter(prefix="/chat", tags=["Chat"])

@router.post("/{document_id}/stream")
async def stream_chat(
    document_id: int,
    messages: List[ChatMessage],
    db: AsyncSession = Depends(get_db)
):
    """
    Takes a conversation history, injects the pgvector dependencies,
    and streams the Pydantic AI markdown response back via Server-Sent Events (SSE).
    """
    # 1. Verify document exists
    doc = await db.get(Document, document_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
        
    if not messages:
        raise HTTPException(status_code=400, detail="Message history cannot be empty")
        
    last_user_message = messages[-1].content

    # 2. Setup the dependencies for the Pydantic Agent Tools
    deps = AgentDependencies(db=db, document_id=document_id)
    
    # 3. Define the asynchronous generator for SSE
    async def generate():
        try:
            # We only pass the latest prompt directly, the system 
            # prompt already gives instructions. For full context, I could 
            # pass the entire history, but for this challenge I focus on the query.
            async with chat_agent.run_stream(
                last_user_message,
                deps=deps,
                # In a real production app, I would map the 'messages' array into 
                # Pydantic AI's historical message format here.
            ) as result:
                # Stream the chunks dynamically as they arrive from OpenAI
                async for chunk_text in result.stream_text():
                    # Format as standard Server-Sent Event (SSE)
                    yield f"data: {json.dumps({'content': chunk_text})}\n\n"
                    
            # Send completion signal
            yield "data: [DONE]\n\n"
            
        except Exception as e:
            yield f"data: {json.dumps({'error': str(e)})}\n\n"
            yield "data: [DONE]\n\n"

    # 4. Return as a stream capable of keeping the HTTP connection open
    return StreamingResponse(generate(), media_type="text/event-stream")

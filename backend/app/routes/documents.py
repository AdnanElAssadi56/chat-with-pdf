from fastapi import APIRouter, File, UploadFile, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from typing import Dict, Any, List
from pydantic import BaseModel

from app.db.database import get_db
from app.db.document_models import Document, DocumentChunk
from app.services.document_pipeline import process_document_upload
from app.config import get_settings

settings = get_settings()
router = APIRouter(prefix="/documents", tags=["Documents"])


@router.get("")
async def list_documents(
    db: AsyncSession = Depends(get_db)
) -> List[Dict[str, Any]]:
    """
    Returns a list of all uploaded documents with id, filename, and upload timestamp.
    """
    result = await db.execute(select(Document).order_by(Document.uploaded_at.desc()))
    docs = result.scalars().all()
    return [
        {
            "id": doc.id,
            "filename": doc.filename,
            "uploaded_at": doc.uploaded_at.isoformat() if doc.uploaded_at else None,
        }
        for doc in docs
    ]


@router.delete("/{document_id}")
async def delete_document(
    document_id: int,
    db: AsyncSession = Depends(get_db)
) -> Dict[str, Any]:
    """
    Deletes a document and all its associated chunks (cascade).
    """
    doc = await db.get(Document, document_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    await db.delete(doc)
    await db.commit()
    return {"status": "success", "message": f"Document {document_id} deleted."}


@router.post("/upload")
async def upload_document(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db)
) -> Dict[str, Any]:
    """
    Receives a PDF upload, extracts the text, segments it,
    embeds the content via OpenAI, and persists the chunks in pgvector.
    """
    if not file.filename.endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are supported.")

    try:
        document = await process_document_upload(file, db)
        return {
            "status": "success",
            "message": "Document uploaded and embedded.",
            "document_id": document.id,
            "filename": document.filename
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to process document: {str(e)}")


class SuggestionsRequest(BaseModel):
    document_ids: List[int]


@router.post("/suggestions")
async def get_suggestions(
    body: SuggestionsRequest,
    db: AsyncSession = Depends(get_db)
) -> Dict[str, Any]:
    """
    Given a list of document IDs, samples a few text chunks and asks GPT
    to generate 3-4 natural starter questions the user might want to ask.
    """
    if not body.document_ids:
        raise HTTPException(status_code=400, detail="At least one document_id is required.")

    # Grab the first 2 chunks from EACH document (intro chunks best describe the doc)
    # instead of a flat LIMIT 6 that could be monopolised by one document.
    per_doc_rows = []
    for doc_id in body.document_ids:
        result = await db.execute(
            select(DocumentChunk.text, Document.filename)
            .join(Document, DocumentChunk.document_id == Document.id)
            .where(DocumentChunk.document_id == doc_id)
            .order_by(DocumentChunk.id.asc())   # earliest chunks = intro/overview
            .limit(2)
        )
        per_doc_rows.extend(result.all())

    if not per_doc_rows:
        return {"questions": []}

    sample_text = "\n\n---\n\n".join(
        f"[{filename}]\n{text[:600]}" for text, filename in per_doc_rows
    )

    from openai import AsyncOpenAI
    client = AsyncOpenAI(api_key=settings.OPENAI_API_KEY)

    prompt = (
        "You are a helpful assistant. Based on the following excerpts from one or more documents, "
        "generate exactly 3 natural, concise questions that a user might want to ask about this content. "
        "Return ONLY the questions as a JSON array of strings, no extra text.\n\n"
        f"Document excerpts:\n{sample_text}"
    )

    response = await client.chat.completions.create(
        model="gpt-4o-mini",
        messages=[{"role": "user", "content": prompt}],
        temperature=0.7,
        max_tokens=300,
    )

    raw = response.choices[0].message.content.strip()
    # Strip markdown code fences if present
    if raw.startswith("```"):
        raw = raw.split("```")[1]
        if raw.startswith("json"):
            raw = raw[4:]

    import json as _json
    try:
        questions = _json.loads(raw)
        if not isinstance(questions, list):
            questions = []
    except Exception:
        questions = []

    return {"questions": questions[:3]}


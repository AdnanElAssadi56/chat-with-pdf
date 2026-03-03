from fastapi import APIRouter, File, UploadFile, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from typing import Dict, Any

from app.db.database import get_db
from app.services.document_pipeline import process_document_upload

router = APIRouter(prefix="/documents", tags=["Documents"])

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
        # Hands the file to the pipeline to do heavy text/LLM processing
        document = await process_document_upload(file, db)
        return {
            "status": "success", 
            "message": "Document uploaded and embedded.",
            "document_id": document.id,
            "filename": document.filename
        }
    except Exception as e:
        # Standardize the error response for typical exceptions
        raise HTTPException(status_code=500, detail=f"Failed to process document: {str(e)}")

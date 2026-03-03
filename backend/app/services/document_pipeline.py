import os
from io import BytesIO
from typing import List
from fastapi import UploadFile
import fitz  # PyMuPDF
from langchain_text_splitters import RecursiveCharacterTextSplitter
from openai import AsyncOpenAI
from sqlalchemy.ext.asyncio import AsyncSession
from app.db.document_models import Document, DocumentChunk
from app.config import get_settings

settings = get_settings()

# Initialize OpenAI Client
client = AsyncOpenAI(api_key=settings.OPENAI_API_KEY)

async def extract_text_from_pdf(file_bytes: bytes) -> tuple[str, dict]:
    """
    Extracts text from a raw PDF file using PyMuPDF.
    Returns the full text and a dictionary mapping text blocks to page numbers.
    """
    doc = fitz.open(stream=file_bytes, filetype="pdf")
    full_text = ""
    # Store page-level data to ensure citations can point back to pages
    page_map = {} 
    
    for page_num in range(len(doc)):
        page = doc.load_page(page_num)
        text = page.get_text()
        if text:
            full_text += text + "\n\n"
            page_map[page_num + 1] = text

    return full_text, page_map

def chunk_text(text: str) -> List[str]:
    """
    Splits the extracted text into manageable chunks.
    Overlapping ensures context isn't lost between chunks.
    """
    text_splitter = RecursiveCharacterTextSplitter(
        chunk_size=1000,
        chunk_overlap=200,
        length_function=len,
        is_separator_regex=False,
    )
    return text_splitter.split_text(text)

async def generate_embeddings(texts: List[str]) -> List[List[float]]:
    """
    Calls OpenAI to generate vector embeddings for the text chunks.
    Uses text-embedding-3-large which emits 3072-dimensional vectors.
    """
    all_embeddings = []
    # Batch the requests in case of large PDFs (OpenAI has input array limits)
    batch_size = 100
    for i in range(0, len(texts), batch_size):
        batch = texts[i:i + batch_size]
        response = await client.embeddings.create(
            input=batch,
            model="text-embedding-3-large"
        )
        all_embeddings.extend([data.embedding for data in response.data])
        
    return all_embeddings

def estimate_page_number(chunk: str, page_map: dict) -> int | None:
    """
    A simple heuristic to find which page a chunk primarily belongs to.
    """
    for page_num, page_text in page_map.items():
        if chunk[:100] in page_text:
            return page_num
    return None

async def process_document_upload(file: UploadFile, db: AsyncSession) -> Document:
    """
    1. Save to `Document` table
    2. Extract Text & Chunk
    3. Generate Embeddings
    4. Save to `DocumentChunk` table
    """
    # 1. Create top-level Document record
    new_doc = Document(filename=file.filename)
    db.add(new_doc)
    await db.commit()
    await db.refresh(new_doc)
    
    # 2. Extract Text and Chunk
    file_bytes = await file.read()
    full_text, page_map = await extract_text_from_pdf(file_bytes)
    chunks = chunk_text(full_text)
    
    if not chunks:
        return new_doc  # Empty PDF
        
    # 3. Get Embeddings from OpenAI in batches to avoid payload limits
    embeddings = await generate_embeddings(chunks)
    
    # 4. Save Chunks to Database
    db_chunks = []
    for chunk, embedding in zip(chunks, embeddings):
        page_num = estimate_page_number(chunk, page_map)
        
        db_chunk = DocumentChunk(
            document_id=new_doc.id,
            text=chunk,
            page_number=page_num,
            embedding=embedding
        )
        db_chunks.append(db_chunk)
        
    db.add_all(db_chunks)
    await db.commit()
    
    return new_doc

# Chat with PDF — Tyce Challenge Submission

Built on top of the [raythurman2386/fastapi-react-starter](https://github.com/raythurman2386/fastapi-react-starter) template (which provided auth, routing, and project skeleton). Everything described below — the RAG pipeline, streaming chat, vector search, and all new UI components — was added as part of the [Tyce "Chat with PDF" challenge](./challenge.txt).

![app preview](frontend/public/starter.svg)

---

## What the App Does

Upload one or more PDF documents, then have a real-time conversation about them. The app uses a full RAG (Retrieval-Augmented Generation) pipeline: documents are chunked and embedded into a vector database, and every question triggers a semantic search that pulls the most relevant passages before generating an answer. Responses stream token-by-token to the UI and arrive with source citations linked back to the exact page they came from.

---

## Tech Stack

| Layer | Technology | Why |
|---|---|---|
| Backend framework | **FastAPI** | Async, fast, great SSE/streaming support |
| AI agent | **Pydantic AI** | Tool-calling agent with typed deps + streaming |
| Embeddings & chat | **OpenAI** (`text-embedding-3-large`, `gpt-4o-mini`) | High-quality 3072-dim vectors, fast mini model for suggestions |
| Vector database | **PostgreSQL + pgvector** | Cosine-distance search native in Postgres; no separate infra |
| ORM | **SQLAlchemy (async)** + asyncpg | Fully async DB operations |
| Migrations | **Alembic** | Schema versioning via `manage.py` CLI |
| PDF extraction | **PyMuPDF (fitz)** | Local extraction with page-level mapping; no OpenAI file-upload limits |
| Text splitting | **LangChain `RecursiveCharacterTextSplitter`** | Overlapping chunks preserve context across boundaries |
| Frontend framework | **React 19 + TypeScript** | Latest React, full type safety |
| UI components | **shadcn/ui + Tailwind CSS** | Accessible, composable components |
| Bundler | **Vite** | Fast HMR dev server |
| Routing | **React Router 7** | Client-side routing |
| Markdown rendering | **react-markdown** | Renders AI responses with proper formatting |

---

## Project Structure

```
fastapi-react-starter/
├── backend/
│   ├── app/
│   │   ├── main.py                    # FastAPI app, CORS, router registration
│   │   ├── config/config.py           # Pydantic settings loaded from .env
│   │   ├── db/
│   │   │   ├── database.py            # Async engine + session factory
│   │   │   ├── models.py              # User model (from starter template)
│   │   │   └── document_models.py     # Document + DocumentChunk (pgvector) ← new
│   │   ├── routes/
│   │   │   ├── auth.py                # /api/auth/* (register, login, me)
│   │   │   ├── health.py              # /api/health
│   │   │   ├── documents.py           # /api/documents/* (upload, list, delete, suggestions) ← new
│   │   │   └── chat.py                # /api/chat/stream (SSE) ← new
│   │   ├── services/
│   │   │   ├── auth.py                # JWT auth logic (from starter template)
│   │   │   ├── document_pipeline.py   # PDF → chunks → embeddings → DB ← new
│   │   │   └── chat_agent.py          # Pydantic AI agent + search tool ← new
│   │   └── utils/logger.py
│   ├── alembic/                       # Migration scripts
│   │   └── versions/
│   │       └── *_add_document_models_with_pgvector.py ← new
│   ├── manage.py                      # CLI: run / migrate / makemigrations / …
│   └── requirements.txt
├── frontend/
│   └── src/
│       ├── components/
│       │   ├── ChatInterface.tsx       # Streaming chat, citations, suggestions ← new
│       │   ├── DocumentList.tsx        # Document library + delete ← new
│       │   ├── PdfUploader.tsx         # Drag-and-drop upload ← new
│       │   └── ui/                    # shadcn/ui primitives
│       ├── pages/
│       │   ├── Home.tsx               # Landing page with DocumentList + ChatInterface
│       │   ├── Dashboard.tsx          # Template dashboard
│       │   ├── Login.tsx / Register.tsx
│       └── context/ hooks/ types/
├── docker-compose.yml                 # Postgres (pgvector image) + backend + frontend
└── setup.ps1 / setup.sh
```

---

## How It Works

### 1. Document Ingestion Pipeline (`document_pipeline.py`)

When a PDF is uploaded:

1. **Extract** — PyMuPDF (`fitz`) reads the file in-memory, extracts text page-by-page, and builds a `page_map` so every chunk can be traced back to its source page.
2. **Chunk** — `RecursiveCharacterTextSplitter` splits the full text into 1 000-character chunks with 200-character overlap. Overlap ensures context is never silently cut at a chunk boundary.
3. **Embed** — OpenAI `text-embedding-3-large` generates 3 072-dimensional vectors. Requests are batched at 100 chunks each to stay within OpenAI's array size limits regardless of how large the PDF is.
4. **Store** — A `Document` row is created, then all `DocumentChunk` rows (text + embedding + page number) are bulk-inserted into Postgres via the pgvector extension.

Because extraction and splitting happen locally, **there is no OpenAI file-upload context limit.** A 500-page PDF is handled the same as a 10-page one.

### 2. RAG Chat Agent (`chat_agent.py`)

The chat agent is built with **Pydantic AI** and given a single tool: `search_documents`.

**`search_documents` tool — how the search works:**

- The user's query is embedded with `text-embedding-3-large`
- A pgvector cosine-distance query runs against all selected documents
- A **relevance threshold of 0.65** acts as a gate: chunks further than 0.65 cosine distance are excluded entirely. This means if a document is irrelevant to the question, none of its chunks pollute the context
- A **per-document cap of 5 chunks** ensures no single document monopolises the context window when multiple documents are selected
- Up to 15 chunks total are returned, formatted with filename and page number so the model can cite them accurately

**Agent system prompt rules:**
- Always call `search_documents` before answering — never answer from memory
- For cross-document questions ("compare", "across all"), call the tool multiple times with targeted sub-queries
- Cite filename and page for every claim
- If nothing is found: say so honestly

### 3. Streaming Chat Endpoint (`chat.py`)

`POST /api/chat/stream` returns a `StreamingResponse` with `Content-Type: text/event-stream`.

The SSE protocol uses two event types:

```
data: {"content": "...accumulated text so far..."}   ← repeated as tokens arrive
data: {"citations": [{filename, page, snippet}, ...]} ← emitted once after answer is complete
data: [DONE]
```

The `cited_sources` list is populated by the `search_documents` tool during the agent run and emitted as a final event after streaming completes, so the frontend always receives citations as a single atomic update.

### 4. Suggested Questions (`documents.py → /suggestions`)

When the user selects documents but hasn't asked anything yet:

- The first 2 chunks of each selected document (intro text, earliest in the file) are sampled
- GPT-4o-mini receives up to ~600 chars per chunk and generates exactly 3 starter questions as a JSON array
- The frontend displays these as clickable pills; clicking one submits it directly as a message

---

## Frontend Components

### `ChatInterface.tsx`

The core UI component, rendered when at least one document is selected.

- **SSE reader** — uses the Fetch API with a `ReadableStream` reader to process events line-by-line. While streaming, the assistant message is updated in-place (accumulated text, not appended chunks)
- **Stop button** — an `AbortController` ref lets the user cancel mid-stream
- **Suggested questions** — fetched from `/api/documents/suggestions` when `documentIds` changes; displayed as pill buttons in the empty state; dismissed after the first message is sent
- **Citations panel (`CitationsPanel`)** — collapsible by file, then by page within each file. Each page entry shows a badge and a toggle to expand the raw excerpt (~220 chars)
- **Markdown rendering** — `react-markdown` renders the assistant response; user messages are shown as plain text

### `DocumentList.tsx`

- Lists all uploaded documents from `GET /api/documents`
- Multi-select with checkboxes; selected document IDs + filenames are lifted up to the parent page to pass into `ChatInterface`
- Delete button calls `DELETE /api/documents/{id}` and removes the document plus all its vector chunks (cascade at DB level)
- Shows upload timestamp for each document

### `PdfUploader.tsx`

- Drag-and-drop zone + click-to-browse
- Validates `.pdf` extension client-side before sending
- Posts to `POST /api/documents/upload` with `multipart/form-data`
- Shows upload progress state; triggers a document list refresh on success

---

## API Reference

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/auth/register` | Create account |
| `POST` | `/api/auth/login` | Get JWT token |
| `GET` | `/api/auth/me` | Current user info |
| `GET` | `/api/documents` | List all documents (id, filename, uploaded_at) |
| `POST` | `/api/documents/upload` | Upload + process a PDF |
| `DELETE` | `/api/documents/{id}` | Delete document and all its chunks |
| `POST` | `/api/documents/suggestions` | Generate 3 starter questions for selected docs |
| `POST` | `/api/chat/stream` | Stream RAG answer (SSE) |
| `GET` | `/api/health` | Health check |

Full interactive docs: http://localhost:8000/docs

---

## Setup

### Prerequisites

- Docker + Docker Compose (pgvector requires the `pgvector/pgvector:pg17` image, already set in `docker-compose.yml`)
- An OpenAI API key (for both embeddings and chat)

### Environment Variables

There are two `.env` files depending on which setup path you use:

**Docker path** → edit the **root `.env`** (docker-compose.yml reads from here):
```env
OPENAI_API_KEY=sk-...
# Everything else has safe defaults (postgres/postgres, fastapi_db)
```

**Manual path** → edit **`backend/.env`** (copy from `backend/.env.example`):
```env
# Database — point to the postgres container exposed on localhost
DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/fastapi_db
DB_HOST=localhost
DB_PORT=5432
DB_NAME=fastapi_db
DB_USER=postgres
DB_PASSWORD=postgres

CORS_ORIGINS=["http://localhost:5173"]
OPENAI_API_KEY=sk-...
```

**`frontend/.env`** (manual path only — copy from `frontend/.env.example`):
```env
VITE_API_URL=http://localhost:8000
```

> **Note:** Docker injects all backend env vars directly from `docker-compose.yml` — `backend/.env` is not used in the Docker path.

### Docker (Recommended)

```bash
# 1. Clone
git clone https://github.com/raythurman2386/fastapi-react-starter.git
cd fastapi-react-starter

# 2. Add your OpenAI key to the ROOT .env file (docker-compose reads from here)
echo "OPENAI_API_KEY=sk-..." >> .env

# 3. Start everything (postgres → backend with migrations → frontend)
docker compose up --build
```

| Service | URL |
|---|---|
| Frontend | http://localhost:5173 |
| Backend | http://localhost:8000 |
| Swagger | http://localhost:8000/docs |

### Manual Setup

**Backend:**

```bash
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1   # Windows
source venv/bin/activate      # Linux/macOS

pip install -r requirements.txt
cp .env.example .env           # fill in OPENAI_API_KEY and DB credentials

# Start Postgres with pgvector (easiest via Docker)
docker compose up -d postgres

# Run migrations (creates documents + document_chunks tables)
python manage.py migrate

# Start the dev server
python manage.py run
```

**Frontend:**

```bash
cd frontend
cp .env.example .env           # set VITE_API_URL=http://localhost:8000
npm install
npm run dev
```

### Database CLI

```bash
python manage.py migrate                        # apply pending migrations
python manage.py makemigrations "description"   # generate a new migration
python manage.py reset_db                       # wipe and re-apply all migrations
python manage.py db-status                      # show current migration state
python manage.py downgrade                      # roll back last migration
```

**Full reset after schema issues:**

```bash
docker compose down -v        # removes containers and the postgres volume
docker compose up --build     # starts fresh
```

---

## Challenge Requirements — How They Were Met

| Requirement | Solution |
|---|---|
| **Base** — Upload a PDF and chat about it | Full RAG pipeline: PyMuPDF extraction → LangChain chunking → OpenAI embeddings → pgvector storage → Pydantic AI agent retrieval |
| **Improvement 1** — Large PDF support | Local extraction + chunked vector search: no file is ever sent to OpenAI whole. A 500-page doc is processed in batches of 100 chunks; only the relevant excerpts reach the model per query |
| **Improvement 2** — Streaming | FastAPI `StreamingResponse` + Pydantic AI `run_stream()`; tokens arrive as SSE events; citations emitted as a final event after the answer completes |
| **Improvement 3** — Open-ended | Source citation panel (grouped by file + page, expandable excerpts), AI-generated starter question pills, relevance threshold filtering, multi-document cross-querying |

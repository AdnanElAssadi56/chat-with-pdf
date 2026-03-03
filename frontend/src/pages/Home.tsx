import { useState, useCallback, Suspense } from 'react'
import { CircleCheck, MessageSquare } from 'lucide-react'
import { ErrorBoundary } from '../features/health/ErrorBoundary'
import { HealthStatus } from '../features/health/HealthStatus'
import { LoadingStatus } from '../features/health/LoadingStatus'
import { PdfUploader } from '../components/PdfUploader'
import { DocumentList } from '../components/DocumentList'
import { ChatInterface } from '../components/ChatInterface'

export default function Home() {
  // Increment to signal DocumentList to re-fetch
  const [refreshKey, setRefreshKey] = useState(0)
  const [selectedDocIds, setSelectedDocIds] = useState<number[]>([])
  const [selectedFilenames, setSelectedFilenames] = useState<string[]>([])

  const handleUploadSuccess = (_results: { documentId: number; filename: string }[]) => {
    setRefreshKey(k => k + 1)
  }

  const handleSelectionChange = useCallback((ids: number[], filenames: string[]) => {
    setSelectedDocIds(ids)
    setSelectedFilenames(filenames)
  }, [])

  const hasDocs = selectedDocIds.length > 0

  return (
    <div className="space-y-6 py-8">
      <div className="text-center">
        <h1 className="text-4xl font-bold mb-4 text-foreground">
          Chat with PDFs
        </h1>
        <p className="text-lg text-muted-foreground w-full max-w-2xl mx-auto">
          Upload one or more documents, select them, and ask questions across all of them.
        </p>
      </div>

      {/* Upload area */}
      <PdfUploader onUploadSuccess={handleUploadSuccess} />

      {/* Document library */}
      <DocumentList
        refreshTrigger={refreshKey}
        onSelectionChange={handleSelectionChange}
      />

      {/* Chat panel — only visible when at least one doc is selected */}
      {hasDocs ? (
        <div className="mt-4">
          <ChatInterface
            documentIds={selectedDocIds}
            filenames={selectedFilenames}
          />
        </div>
      ) : (
        <div className="mt-8 grid gap-6 max-w-4xl mx-auto opacity-70">
          {/* Hint card */}
          <div className="p-5 rounded-lg border border-border bg-card text-card-foreground shadow-sm flex items-start gap-4">
            <div className="flex-shrink-0 p-2 rounded-lg bg-accent text-accent-foreground">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold mb-1 text-card-foreground">
                Select documents to start chatting
              </h2>
              <p className="text-sm text-muted-foreground">
                Upload PDFs above, then check one or more to activate the chat panel.
                The AI will search across all selected documents simultaneously.
              </p>
            </div>
          </div>

          {/* System status */}
          <div className="p-5 rounded-lg border border-border bg-card text-card-foreground shadow-sm flex items-start gap-4">
            <div className="flex-shrink-0 p-2 rounded-lg bg-accent text-accent-foreground">
              <CircleCheck className="w-5 h-5" />
            </div>
            <div className="flex-1">
              <h2 className="text-lg font-semibold mb-3 text-card-foreground">
                System Status
              </h2>
              <ErrorBoundary>
                <Suspense fallback={<LoadingStatus />}>
                  <HealthStatus />
                </Suspense>
              </ErrorBoundary>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

import { useState, Suspense } from 'react'
import { CircleCheck } from 'lucide-react'
import { ErrorBoundary } from '../features/health/ErrorBoundary'
import { HealthStatus } from '../features/health/HealthStatus'
import { LoadingStatus } from '../features/health/LoadingStatus'
import { Button } from '../components/ui/Button'
import { PdfUploader } from '../components/PdfUploader'
import { ChatInterface } from '../components/ChatInterface'

export default function Home() {

  const [activeDocumentId, setActiveDocumentId] = useState<number | null>(null)
  const [activeFilename, setActiveFilename] = useState<string>('')

  const handleUploadSuccess = (documentId: number, filename: string) => {
    setActiveDocumentId(documentId)
    setActiveFilename(filename)
  }

  return (
    <div className="space-y-6 py-8">
      <div className="text-center">
        <h1 className="text-4xl font-bold mb-4 text-foreground">
          Chat with PDF
        </h1>
        <p className="text-lg text-muted-foreground w-full max-w-2xl mx-auto">
          Upload your document to start asking questions.
        </p>
      </div>

      <div className="w-full">
        {!activeDocumentId ? (
          <PdfUploader onUploadSuccess={handleUploadSuccess} />
        ) : (
          <div className="flex flex-col items-center justify-center">
            <Button
              variant="outline"
              onClick={() => setActiveDocumentId(null)}
              className="mb-4"
            >
              Upload a Different PDF
            </Button>
            <ChatInterface documentId={activeDocumentId} filename={activeFilename} />
          </div>
        )}
      </div>

      {!activeDocumentId && (
        <div className="mt-16 grid gap-6 max-w-4xl mx-auto opacity-70">
          <div
            className="p-6 rounded-lg border border-border
              bg-card text-card-foreground shadow-sm"
          >
            <div className="flex items-start space-x-4">
              <div className="flex-shrink-0 p-2 rounded-lg bg-accent text-accent-foreground">
                <CircleCheck />
              </div>
              <div className="flex-1">
                <h2 className="text-xl font-semibold mb-4 text-card-foreground">System Status</h2>
                <ErrorBoundary>
                  <Suspense fallback={<LoadingStatus />}>
                    <HealthStatus />
                  </Suspense>
                </ErrorBoundary>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

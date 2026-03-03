import { useState, useRef } from 'react'
import { Upload, FileText, CheckCircle, AlertCircle } from 'lucide-react'
import { Button } from './ui/Button'

interface PdfUploaderProps {
    onUploadSuccess: (documentId: number, filename: string) => void
}

export function PdfUploader({ onUploadSuccess }: PdfUploaderProps) {
    const [isDragging, setIsDragging] = useState(false)
    const [isUploading, setIsUploading] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const fileInputRef = useRef<HTMLInputElement>(null)

    const handleDragOver = (e: React.DragEvent) => {
        e.preventDefault()
        setIsDragging(true)
    }

    const handleDragLeave = (e: React.DragEvent) => {
        e.preventDefault()
        setIsDragging(false)
    }

    const validateAndUpload = async (file: File) => {
        setError(null)

        if (file.type !== 'application/pdf') {
            setError('Please upload a valid PDF file.')
            return
        }

        if (file.size > 20 * 1024 * 1024) {
            setError('File is too large. Maximum size is 20MB.')
            return
        }

        setIsUploading(true)

        try {
            const formData = new FormData()
            formData.append('file', file)

            const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:8000'

            const response = await fetch(`${apiUrl}/api/documents/upload`, {
                method: 'POST',
                body: formData,
            })

            if (!response.ok) {
                const errData = await response.json()
                throw new Error(errData.detail || 'Upload failed')
            }

            const data = await response.json()
            onUploadSuccess(data.document_id, data.filename)

        } catch (err: any) {
            setError(err.message || 'An error occurred during upload.')
        } finally {
            setIsUploading(false)
        }
    }

    const handleDrop = (e: React.DragEvent) => {
        e.preventDefault()
        setIsDragging(false)

        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            validateAndUpload(e.dataTransfer.files[0])
        }
    }

    const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files.length > 0) {
            validateAndUpload(e.target.files[0])
        }
    }

    return (
        <div className="w-full max-w-2xl mx-auto mt-8">
            <div
                className={`border-2 border-dashed rounded-xl p-12 text-center transition-colors
          ${isDragging ? 'border-primary bg-primary/10' : 'border-border bg-card hover:bg-accent/50'}
        `}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => !isUploading && fileInputRef.current?.click()}
            >
                <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleFileInput}
                    accept="application/pdf"
                    className="hidden"
                />

                <div className="flex flex-col items-center space-y-4 cursor-pointer">
                    <div className="p-4 bg-primary/10 rounded-full text-primary">
                        {isUploading ? (
                            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
                        ) : (
                            <Upload className="w-8 h-8" />
                        )}
                    </div>

                    <div>
                        <h3 className="text-xl font-semibold mb-1">
                            {isUploading ? 'Extracting text and embedding...' : 'Upload your PDF Document'}
                        </h3>
                        <p className="text-muted-foreground">
                            {isUploading
                                ? 'This may take a moment for large files.'
                                : 'Drag and drop your file here, or click to browse.'}
                        </p>
                    </div>
                </div>
            </div>

            {error && (
                <div className="mt-4 p-4 bg-destructive/10 text-destructive rounded-lg flex items-center space-x-2">
                    <AlertCircle className="w-5 h-5 flex-shrink-0" />
                    <p>{error}</p>
                </div>
            )}
        </div>
    )
}

import { useState, useRef } from 'react'
import { Upload, AlertCircle, Loader2 } from 'lucide-react'
import { Button } from './ui/Button'

interface UploadResult {
    documentId: number
    filename: string
}

interface PdfUploaderProps {
    onUploadSuccess: (results: UploadResult[]) => void
}

export function PdfUploader({ onUploadSuccess }: PdfUploaderProps) {
    const [isDragging, setIsDragging] = useState(false)
    const [isUploading, setIsUploading] = useState(false)
    const [uploadProgress, setUploadProgress] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)

    const fileInputRef = useRef<HTMLInputElement>(null)
    const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:8000'

    const uploadFile = async (file: File): Promise<UploadResult> => {
        const formData = new FormData()
        formData.append('file', file)
        const response = await fetch(`${apiUrl}/api/documents/upload`, {
            method: 'POST',
            body: formData,
        })
        if (!response.ok) {
            const errData = await response.json()
            throw new Error(errData.detail || `Upload failed for ${file.name}`)
        }
        const data = await response.json()
        return { documentId: data.document_id, filename: data.filename }
    }

    const validateAndUploadAll = async (files: FileList | File[]) => {
        setError(null)
        const fileArray = Array.from(files)

        // Validate each file
        for (const file of fileArray) {
            if (file.type !== 'application/pdf') {
                setError(`"${file.name}" is not a PDF file.`)
                return
            }
            if (file.size > 20 * 1024 * 1024) {
                setError(`"${file.name}" exceeds the 20MB size limit.`)
                return
            }
        }

        setIsUploading(true)
        const results: UploadResult[] = []

        try {
            for (let i = 0; i < fileArray.length; i++) {
                const file = fileArray[i]
                setUploadProgress(
                    fileArray.length > 1
                        ? `Uploading ${i + 1} of ${fileArray.length}: ${file.name}`
                        : `Processing ${file.name}…`
                )
                const result = await uploadFile(file)
                results.push(result)
            }
            onUploadSuccess(results)
        } catch (err: any) {
            setError(err.message || 'An error occurred during upload.')
        } finally {
            setIsUploading(false)
            setUploadProgress(null)
            // Reset input so the same files can be re-uploaded if needed
            if (fileInputRef.current) fileInputRef.current.value = ''
        }
    }

    const handleDragOver = (e: React.DragEvent) => {
        e.preventDefault()
        setIsDragging(true)
    }

    const handleDragLeave = (e: React.DragEvent) => {
        e.preventDefault()
        setIsDragging(false)
    }

    const handleDrop = (e: React.DragEvent) => {
        e.preventDefault()
        setIsDragging(false)
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            validateAndUploadAll(e.dataTransfer.files)
        }
    }

    const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files.length > 0) {
            validateAndUploadAll(e.target.files)
        }
    }

    return (
        <div className="w-full max-w-2xl mx-auto">
            <div
                className={`border-2 border-dashed rounded-xl p-10 text-center transition-colors
                    ${isDragging ? 'border-primary bg-primary/10' : 'border-border bg-card hover:bg-accent/50'}
                    ${isUploading ? 'pointer-events-none opacity-80' : 'cursor-pointer'}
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
                    multiple
                    className="hidden"
                />

                <div className="flex flex-col items-center space-y-3">
                    <div className="p-4 bg-primary/10 rounded-full text-primary">
                        {isUploading
                            ? <Loader2 className="w-8 h-8 animate-spin" />
                            : <Upload className="w-8 h-8" />
                        }
                    </div>

                    <div>
                        <h3 className="text-lg font-semibold mb-1">
                            {isUploading ? (uploadProgress ?? 'Processing…') : 'Upload PDFs'}
                        </h3>
                        <p className="text-sm text-muted-foreground">
                            {isUploading
                                ? 'Please wait while your documents are being processed'
                                : 'Drag & drop or click to browse — multiple files supported'}
                        </p>
                    </div>
                </div>
            </div>

            {error && (
                <div className="mt-3 p-3 bg-destructive/10 text-destructive rounded-lg flex items-center gap-2 text-sm">
                    <AlertCircle className="w-4 h-4 flex-shrink-0" />
                    <p>{error}</p>
                </div>
            )}
        </div>
    )
}

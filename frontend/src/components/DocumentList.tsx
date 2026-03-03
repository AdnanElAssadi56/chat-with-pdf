import { useState, useEffect, useCallback } from 'react'
import { FileText, Trash2, CheckSquare, Square, Loader2, RefreshCw } from 'lucide-react'
import { Button } from './ui/Button'

interface Document {
    id: number
    filename: string
    uploaded_at: string | null
}

interface DocumentListProps {
    refreshTrigger: number
    onSelectionChange: (ids: number[], filenames: string[]) => void
}

export function DocumentList({ refreshTrigger, onSelectionChange }: DocumentListProps) {
    const [documents, setDocuments] = useState<Document[]>([])
    const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set())
    const [isLoading, setIsLoading] = useState(false)
    const [deletingId, setDeletingId] = useState<number | null>(null)
    const [error, setError] = useState<string | null>(null)

    const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:8000'

    const fetchDocuments = useCallback(async () => {
        setIsLoading(true)
        setError(null)
        try {
            const res = await fetch(`${apiUrl}/api/documents`)
            if (!res.ok) throw new Error('Failed to fetch documents')
            const data: Document[] = await res.json()
            setDocuments(data)

            // Remove any selected IDs that no longer exist
            setSelectedIds(prev => {
                const newIds = new Set([...prev].filter(id => data.some(d => d.id === id)))
                return newIds
            })
        } catch (e: any) {
            setError(e.message || 'Could not load documents.')
        } finally {
            setIsLoading(false)
        }
    }, [apiUrl])

    useEffect(() => {
        fetchDocuments()
    }, [fetchDocuments, refreshTrigger])

    // Notify parent whenever selection changes
    useEffect(() => {
        const ids = [...selectedIds]
        const filenames = ids.map(id => documents.find(d => d.id === id)?.filename ?? '')
        onSelectionChange(ids, filenames)
    }, [selectedIds, documents, onSelectionChange])

    const toggleSelect = (id: number) => {
        setSelectedIds(prev => {
            const next = new Set(prev)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            return next
        })
    }

    const toggleAll = () => {
        if (selectedIds.size === documents.length) {
            setSelectedIds(new Set())
        } else {
            setSelectedIds(new Set(documents.map(d => d.id)))
        }
    }

    const handleDelete = async (id: number) => {
        setDeletingId(id)
        try {
            const res = await fetch(`${apiUrl}/api/documents/${id}`, { method: 'DELETE' })
            if (!res.ok) throw new Error('Delete failed')
            // Remove from local state immediately for instant feedback
            setDocuments(prev => prev.filter(d => d.id !== id))
            setSelectedIds(prev => {
                const next = new Set(prev)
                next.delete(id)
                return next
            })
        } catch (e: any) {
            setError(e.message || 'Could not delete document.')
        } finally {
            setDeletingId(null)
        }
    }

    const formatDate = (iso: string | null) => {
        if (!iso) return ''
        return new Date(iso).toLocaleDateString(undefined, {
            month: 'short', day: 'numeric', year: 'numeric'
        })
    }

    const allSelected = documents.length > 0 && selectedIds.size === documents.length

    if (documents.length === 0 && !isLoading) {
        return null // hide if no documents yet
    }

    return (
        <div className="w-full max-w-2xl mx-auto mt-4">
            <div className="flex items-center justify-between mb-2 px-1">
                <div className="flex items-center gap-2">
                    <button
                        onClick={toggleAll}
                        className="text-muted-foreground hover:text-primary transition-colors"
                        title={allSelected ? 'Deselect all' : 'Select all'}
                    >
                        {allSelected
                            ? <CheckSquare className="w-4 h-4 text-primary" />
                            : <Square className="w-4 h-4" />
                        }
                    </button>
                    <span className="text-sm font-medium text-foreground">
                        {documents.length} document{documents.length !== 1 ? 's' : ''}
                        {selectedIds.size > 0 && (
                            <span className="text-primary ml-1">· {selectedIds.size} selected</span>
                        )}
                    </span>
                </div>
                <button
                    onClick={fetchDocuments}
                    className="text-muted-foreground hover:text-primary transition-colors"
                    title="Refresh"
                    disabled={isLoading}
                >
                    <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
                </button>
            </div>

            {error && (
                <p className="text-xs text-destructive mb-2 px-1">{error}</p>
            )}

            <div className="space-y-2">
                {documents.map(doc => {
                    const isSelected = selectedIds.has(doc.id)
                    const isDeleting = deletingId === doc.id
                    return (
                        <div
                            key={doc.id}
                            className={`flex items-center gap-3 p-3 rounded-lg border transition-all cursor-pointer
                                ${isSelected
                                    ? 'border-primary bg-primary/5 shadow-sm'
                                    : 'border-border bg-card hover:bg-accent/30'
                                }`}
                            onClick={() => toggleSelect(doc.id)}
                        >
                            {/* Checkbox */}
                            <div className="flex-shrink-0 text-muted-foreground">
                                {isSelected
                                    ? <CheckSquare className="w-5 h-5 text-primary" />
                                    : <Square className="w-5 h-5" />
                                }
                            </div>

                            {/* File icon */}
                            <div className={`flex-shrink-0 p-1.5 rounded-md ${isSelected ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'}`}>
                                <FileText className="w-4 h-4" />
                            </div>

                            {/* Filename + date */}
                            <div className="flex-1 min-w-0">
                                <p className="text-sm font-medium truncate text-foreground">
                                    {doc.filename}
                                </p>
                                {doc.uploaded_at && (
                                    <p className="text-xs text-muted-foreground mt-0.5">
                                        {formatDate(doc.uploaded_at)}
                                    </p>
                                )}
                            </div>

                            {/* Delete button */}
                            <Button
                                variant="ghost"
                                className="flex-shrink-0 h-8 w-8 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                                onClick={e => { e.stopPropagation(); handleDelete(doc.id) }}
                                disabled={isDeleting}
                                title="Delete document"
                            >
                                {isDeleting
                                    ? <Loader2 className="w-4 h-4 animate-spin" />
                                    : <Trash2 className="w-4 h-4" />
                                }
                            </Button>
                        </div>
                    )
                })}
            </div>
        </div>
    )
}

import { useState, useRef, useEffect, useCallback } from 'react'
import { Send, User as UserIcon, Bot, Files, BookOpen, ChevronDown, ChevronRight, Sparkles, Loader2 } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import { Button } from './ui/Button'

interface Citation {
    filename: string
    page: number | null
    snippet?: string
}

interface Message {
    role: 'user' | 'assistant'
    content: string
    citations?: Citation[]
}

interface ChatInterfaceProps {
    documentIds: number[]
    filenames: string[]
}

// ─── Citation Sources Panel ──────────────────────────────────────────────────
function CitationsPanel({ citations }: { citations: Citation[] }) {
    const [openSources, setOpenSources] = useState<Set<string>>(new Set())
    const [openSnippets, setOpenSnippets] = useState<Set<string>>(new Set())

    if (citations.length === 0) return null

    // Group by filename
    const grouped = citations.reduce<Record<string, Citation[]>>((acc, c) => {
        if (!acc[c.filename]) acc[c.filename] = []
        acc[c.filename].push(c)
        return acc
    }, {})

    const toggleSource = (filename: string) =>
        setOpenSources(prev => {
            const next = new Set(prev)
            next.has(filename) ? next.delete(filename) : next.add(filename)
            return next
        })

    const toggleSnippet = (key: string) =>
        setOpenSnippets(prev => {
            const next = new Set(prev)
            next.has(key) ? next.delete(key) : next.add(key)
            return next
        })

    const totalSources = Object.keys(grouped).length
    const totalPages = citations.length

    return (
        <div className="mt-2 rounded-xl border border-border/60 bg-muted/20 overflow-hidden text-sm">
            {/* Header */}
            <div className="flex items-center gap-2 px-3 py-2 bg-muted/30 border-b border-border/40">
                <BookOpen className="w-3.5 h-3.5 text-primary" />
                <span className="font-medium text-foreground text-xs">
                    Sources
                </span>
                <span className="ml-auto text-xs text-muted-foreground">
                    {totalPages} passage{totalPages !== 1 ? 's' : ''} · {totalSources} file{totalSources !== 1 ? 's' : ''}
                </span>
            </div>

            {/* Per-file groups */}
            <div className="divide-y divide-border/30">
                {Object.entries(grouped).map(([filename, pageCitations]) => {
                    const isOpen = openSources.has(filename)
                    return (
                        <div key={filename}>
                            {/* File row */}
                            <button
                                onClick={() => toggleSource(filename)}
                                className="w-full flex items-center gap-2 px-3 py-2 hover:bg-accent/30 transition-colors text-left"
                            >
                                {isOpen
                                    ? <ChevronDown className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                                    : <ChevronRight className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                                }
                                <span className="text-xs font-medium text-foreground truncate flex-1">
                                    {filename}
                                </span>
                                <span className="text-xs text-muted-foreground flex-shrink-0">
                                    {pageCitations.length} page{pageCitations.length !== 1 ? 's' : ''}
                                </span>
                            </button>

                            {/* Page entries */}
                            {isOpen && (
                                <div className="bg-background/40 divide-y divide-border/20">
                                    {pageCitations.map((c, ci) => {
                                        const snippetKey = `${filename}-${c.page}-${ci}`
                                        const snippetOpen = openSnippets.has(snippetKey)
                                        return (
                                            <div key={ci} className="px-4 py-2">
                                                <button
                                                    onClick={() => toggleSnippet(snippetKey)}
                                                    className="flex items-center gap-2 w-full text-left group"
                                                    disabled={!c.snippet}
                                                >
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full
                                                        bg-primary/10 text-primary text-xs font-medium flex-shrink-0">
                                                        📄 {c.page ? `Page ${c.page}` : 'Unknown page'}
                                                    </span>
                                                    {c.snippet && (
                                                        <span className="text-xs text-muted-foreground group-hover:text-foreground transition-colors truncate flex-1">
                                                            {snippetOpen ? 'Hide excerpt' : c.snippet.slice(0, 60) + '…'}
                                                        </span>
                                                    )}
                                                    {c.snippet && (
                                                        snippetOpen
                                                            ? <ChevronDown className="w-3 h-3 text-muted-foreground flex-shrink-0" />
                                                            : <ChevronRight className="w-3 h-3 text-muted-foreground flex-shrink-0" />
                                                    )}
                                                </button>

                                                {/* Expandable snippet */}
                                                {snippetOpen && c.snippet && (
                                                    <blockquote className="mt-2 pl-3 border-l-2 border-primary/30 text-xs text-muted-foreground italic leading-relaxed">
                                                        "{c.snippet}{c.snippet.length >= 220 ? '…' : ''}"
                                                    </blockquote>
                                                )}
                                            </div>
                                        )
                                    })}
                                </div>
                            )}
                        </div>
                    )
                })}
            </div>
        </div>
    )
}

export function ChatInterface({ documentIds, filenames }: ChatInterfaceProps) {
    const [messages, setMessages] = useState<Message[]>([])
    const [input, setInput] = useState('')
    const [isStreaming, setIsStreaming] = useState(false)
    const [suggestions, setSuggestions] = useState<string[]>([])
    const [isFetchingSuggestions, setIsFetchingSuggestions] = useState(false)
    const messagesEndRef = useRef<HTMLDivElement>(null)
    const abortControllerRef = useRef<AbortController | null>(null)
    const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:8000'

    // Auto-scroll to bottom
    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    }, [messages])

    // Reset conversation + fetch new suggestions when selected docs change
    const docKey = documentIds.join(',')
    useEffect(() => {
        setMessages([])
        setSuggestions([])
        if (documentIds.length === 0) return

        setIsFetchingSuggestions(true)
        fetch(`${apiUrl}/api/documents/suggestions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ document_ids: documentIds }),
        })
            .then(r => r.ok ? r.json() : { questions: [] })
            .then(data => setSuggestions(data.questions ?? []))
            .catch(() => setSuggestions([]))
            .finally(() => setIsFetchingSuggestions(false))
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [docKey])

    const submitMessage = useCallback(async (text: string) => {
        if (!text.trim() || isStreaming) return

        const userMessage = text.trim()
        setInput('')
        // Hide suggestions once the user sends any message
        setSuggestions([])
        setIsStreaming(true)

        const newMessages: Message[] = [
            ...messages,
            { role: 'user', content: userMessage }
        ]
        setMessages(newMessages)
        setMessages(prev => [...prev, { role: 'assistant', content: '' }])

        abortControllerRef.current = new AbortController()

        try {
            const response = await fetch(`${apiUrl}/api/chat/stream`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ document_ids: documentIds, messages: newMessages }),
                signal: abortControllerRef.current.signal
            })

            if (!response.ok) throw new Error('Failed to start chat stream')
            if (!response.body) throw new Error('No response body')

            const reader = response.body.getReader()
            const decoder = new TextDecoder()

            while (true) {
                const { done, value } = await reader.read()
                if (done) break

                const chunk = decoder.decode(value, { stream: true })
                for (const line of chunk.split('\n')) {
                    if (!line.startsWith('data: ')) continue
                    const dataStr = line.replace('data: ', '')
                    if (dataStr === '[DONE]') { setIsStreaming(false); return }

                    try {
                        const data = JSON.parse(dataStr)

                        if (data.error) {
                            setMessages(prev => {
                                const latest = [...prev]
                                latest[latest.length - 1].content = `**Error:** ${data.error}`
                                return latest
                            })
                            setIsStreaming(false)
                            return
                        }

                        if (data.content) {
                            setMessages(prev => {
                                const latest = [...prev]
                                latest[latest.length - 1].content = data.content
                                return latest
                            })
                        }

                        // Attach citations to the last assistant message
                        if (data.citations) {
                            setMessages(prev => {
                                const latest = [...prev]
                                latest[latest.length - 1].citations = data.citations
                                return latest
                            })
                        }
                    } catch {
                        // ignore malformed SSE chunks
                    }
                }
            }
        } catch (err: any) {
            if (err.name !== 'AbortError') {
                setMessages(prev => [
                    ...prev.slice(0, -1),
                    { role: 'assistant', content: '**Connection error. Please try again.**' }
                ])
            }
        } finally {
            setIsStreaming(false)
        }
    }, [messages, documentIds, isStreaming, apiUrl])

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault()
        submitMessage(input)
    }

    const handleStop = () => {
        abortControllerRef.current?.abort()
        setIsStreaming(false)
    }

    const headerLabel = filenames.length === 1
        ? filenames[0]
        : filenames.length === 2
            ? `${filenames[0]} & ${filenames[1]}`
            : `${filenames[0]} +${filenames.length - 1} more`

    return (
        <div className="flex flex-col h-[720px] w-full max-w-4xl mx-auto border border-border rounded-xl bg-card overflow-hidden shadow-lg">
            {/* Header */}
            <div className="flex items-center justify-between p-4 border-b border-border bg-muted/30 shrink-0">
                <div className="flex items-center space-x-2 text-primary min-w-0">
                    <Files className="w-5 h-5 flex-shrink-0" />
                    <h2 className="font-semibold text-lg pb-1 truncate">{headerLabel}</h2>
                </div>
                <div className="flex items-center space-x-2 text-sm text-muted-foreground flex-shrink-0 ml-2">
                    <span className="flex h-2 w-2 rounded-full bg-green-500" />
                    <span>{documentIds.length} doc{documentIds.length !== 1 ? 's' : ''} · Vector Search Ready</span>
                </div>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-6">
                {messages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center space-y-6 text-muted-foreground">
                        <div className="opacity-60">
                            <Bot className="w-14 h-14 mb-3 mx-auto" />
                            <p className="text-xl font-medium">
                                {documentIds.length === 1
                                    ? 'Ask questions about your document'
                                    : `Ask questions across ${documentIds.length} documents`}
                            </p>
                        </div>

                        {/* Suggested questions */}
                        {isFetchingSuggestions && (
                            <div className="flex items-center gap-2 text-sm opacity-60">
                                <Loader2 className="w-4 h-4 animate-spin" />
                                Generating starter questions…
                            </div>
                        )}

                        {!isFetchingSuggestions && suggestions.length > 0 && (
                            <div className="w-full max-w-lg space-y-2">
                                <div className="flex items-center gap-1.5 justify-center text-xs font-medium text-muted-foreground mb-3">
                                    <Sparkles className="w-3.5 h-3.5" />
                                    Suggested questions
                                </div>
                                {suggestions.map((q, i) => (
                                    <button
                                        key={i}
                                        onClick={() => submitMessage(q)}
                                        className="w-full text-left px-4 py-3 rounded-xl border border-border bg-card
                                            hover:bg-primary/5 hover:border-primary/40 transition-all text-sm text-foreground
                                            shadow-sm hover:shadow-md group"
                                    >
                                        <span className="text-primary mr-2 font-medium group-hover:underline">→</span>
                                        {q}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                ) : (
                    messages.map((message, i) => (
                        <div
                            key={i}
                            className={`flex space-x-3 ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
                        >
                            {message.role === 'assistant' && (
                                <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center text-primary mt-1">
                                    <Bot className="w-5 h-5" />
                                </div>
                            )}

                            <div className="flex flex-col gap-2 max-w-[80%]">
                                <div
                                    className={`overflow-hidden px-4 py-3 rounded-2xl ${message.role === 'user'
                                        ? 'bg-primary text-primary-foreground ml-auto'
                                        : 'bg-muted/50 text-foreground border border-border/50 shadow-sm'
                                        }`}
                                >
                                    {message.role === 'user' ? (
                                        <p className="whitespace-pre-wrap">{message.content}</p>
                                    ) : message.content === '' ? (
                                        <div className="flex items-center space-x-2 h-6 px-1">
                                            <div className="w-2 h-2 rounded-full bg-primary/60 animate-bounce [animation-delay:-0.3s]" />
                                            <div className="w-2 h-2 rounded-full bg-primary/60 animate-bounce [animation-delay:-0.15s]" />
                                            <div className="w-2 h-2 rounded-full bg-primary/60 animate-bounce" />
                                        </div>
                                    ) : (
                                        <div className="prose prose-sm dark:prose-invert max-w-none">
                                            <ReactMarkdown>{message.content}</ReactMarkdown>
                                        </div>
                                    )}
                                </div>

                                {/* Citations Sources Panel */}
                                {message.role === 'assistant' && message.citations && message.citations.length > 0 && (
                                    <CitationsPanel citations={message.citations} />
                                )}
                            </div>

                            {message.role === 'user' && (
                                <div className="flex-shrink-0 w-8 h-8 rounded-full bg-accent flex items-center justify-center text-accent-foreground mt-1">
                                    <UserIcon className="w-5 h-5" />
                                </div>
                            )}
                        </div>
                    ))
                )}
                <div ref={messagesEndRef} />
            </div>

            {/* Input */}
            <div className="p-4 border-t border-border bg-card shrink-0">
                <form onSubmit={handleSubmit} className="flex space-x-2">
                    <input
                        type="text"
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        placeholder={
                            documentIds.length === 1
                                ? 'Ask a question about the PDF…'
                                : `Ask a question across ${documentIds.length} documents…`
                        }
                        className="flex-1 px-4 py-3 rounded-xl border border-border bg-background focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
                        disabled={isStreaming}
                    />
                    {isStreaming ? (
                        <Button
                            type="button"
                            onClick={handleStop}
                            variant="destructive"
                            className="px-4 py-3 h-auto rounded-xl"
                        >
                            Stop
                        </Button>
                    ) : (
                        <Button
                            type="submit"
                            disabled={!input.trim()}
                            className="px-6 py-3 h-auto rounded-xl"
                        >
                            <Send className="w-5 h-5" />
                        </Button>
                    )}
                </form>
            </div>
        </div>
    )
}

import { useState, useRef, useEffect } from 'react'
import { Send, User as UserIcon, Bot, FileText } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import { Button } from './ui/Button'

interface Message {
    role: 'user' | 'assistant'
    content: string
}

interface ChatInterfaceProps {
    documentId: number
    filename: string
}

export function ChatInterface({ documentId, filename }: ChatInterfaceProps) {
    const [messages, setMessages] = useState<Message[]>([])
    const [input, setInput] = useState('')
    const [isStreaming, setIsStreaming] = useState(false)
    const messagesEndRef = useRef<HTMLDivElement>(null)
    const abortControllerRef = useRef<AbortController | null>(null)

    // Auto-scroll to bottom of chat
    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    }, [messages])

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!input.trim() || isStreaming) return

        const userMessage = input.trim()
        setInput('')
        setIsStreaming(true)

        // Append standard user message
        const newMessages: Message[] = [
            ...messages,
            { role: 'user', content: userMessage }
        ]

        setMessages(newMessages)

        // Create an empty assistant message slot that we will fill up chunk by chunk
        setMessages(prev => [...prev, { role: 'assistant', content: '' }])

        // Setup an AbortController so we can cancel requests if needed
        abortControllerRef.current = new AbortController()

        try {
            const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:8000'
            const response = await fetch(`${apiUrl}/api/chat/${documentId}/stream`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(newMessages),
                signal: abortControllerRef.current.signal
            })

            if (!response.ok) {
                throw new Error('Failed to start chat stream')
            }

            if (!response.body) throw new Error('No response body')

            // Required standard loop to read an open SSE readable stream
            const reader = response.body.getReader()
            const decoder = new TextDecoder()

            while (true) {
                const { done, value } = await reader.read()
                if (done) break

                const chunk = decoder.decode(value, { stream: true })
                // A single network chunk might contain multiple "data:" events
                const lines = chunk.split('\n')

                for (const line of lines) {
                    if (line.startsWith('data: ')) {
                        const dataStr = line.replace('data: ', '')

                        // Standard Pydantic AI SSE completion
                        if (dataStr === '[DONE]') {
                            setIsStreaming(false)
                            return
                        }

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
                                // Pydantic streams the full computed string at each tick, not incremental deltas
                                setMessages(prev => {
                                    const latest = [...prev]
                                    latest[latest.length - 1].content = data.content
                                    return latest
                                })
                            }
                        } catch (e) {
                            console.warn("Failed to parse SSE JSON chunk:", dataStr)
                        }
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
    }

    const handleStop = () => {
        if (abortControllerRef.current) {
            abortControllerRef.current.abort()
            setIsStreaming(false)
        }
    }

    return (
        <div className="flex flex-col h-[700px] w-full max-w-4xl mx-auto border border-border rounded-xl bg-card overflow-hidden shadow-lg mt-8">
            {/* Header */}
            <div className="flex items-center justify-between p-4 border-b border-border bg-muted/30">
                <div className="flex items-center space-x-2 text-primary">
                    <FileText className="w-5 h-5" />
                    <h2 className="font-semibold text-lg pb-1 truncate max-w-sm">
                        {filename}
                    </h2>
                </div>
                <div className="flex items-center space-x-2 text-sm text-muted-foreground">
                    <span className="flex h-2 w-2 rounded-full bg-green-500"></span>
                    <span>Vector Search Ready</span>
                </div>
            </div>

            {/* Messages View */}
            <div className="flex-1 overflow-y-auto p-4 space-y-6">
                {messages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center space-y-4 text-muted-foreground opacity-60">
                        <Bot className="w-16 h-16 mb-2" />
                        <p className="text-xl font-medium">Ask questions about your document</p>
                    </div>
                ) : (
                    messages.map((message, i) => (
                        <div
                            key={i}
                            className={`flex space-x-4 ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
                        >
                            {message.role === 'assistant' && (
                                <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center text-primary mt-1">
                                    <Bot className="w-5 h-5" />
                                </div>
                            )}

                            <div
                                className={`flex-1 overflow-hidden px-4 py-3 rounded-2xl max-w-[80%] ${message.role === 'user'
                                    ? 'bg-primary text-primary-foreground ml-auto'
                                    : 'bg-muted/50 text-foreground border border-border/50 shadow-sm'
                                    }`}
                            >
                                {message.role === 'user' ? (
                                    <p className="whitespace-pre-wrap">{message.content}</p>
                                ) : message.content === '' ? (
                                    <div className="flex items-center space-x-2 h-6 px-1">
                                        <div className="w-2 h-2 rounded-full bg-primary/60 animate-bounce [animation-delay:-0.3s]"></div>
                                        <div className="w-2 h-2 rounded-full bg-primary/60 animate-bounce [animation-delay:-0.15s]"></div>
                                        <div className="w-2 h-2 rounded-full bg-primary/60 animate-bounce"></div>
                                    </div>
                                ) : (
                                    <div className="prose prose-sm dark:prose-invert max-w-none">
                                        <ReactMarkdown>{message.content}</ReactMarkdown>
                                    </div>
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

            {/* Input Form */}
            <div className="p-4 border-t border-border bg-card">
                <form onSubmit={handleSubmit} className="flex space-x-2">
                    <input
                        type="text"
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        placeholder="Ask a question about the PDF..."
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

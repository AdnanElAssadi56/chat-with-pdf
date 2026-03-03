// The cache is REQUIRED here — React's use() + Suspense re-renders the component
// each time the promise resolves. Without this, a new promise is created every render,
// causing an infinite suspend → resolve → re-render loop.
let healthPromise: Promise<{ status: string }> | null = null

export function useHealthStatus() {
  if (!healthPromise) {
    healthPromise = fetchHealthStatus()
  }
  return healthPromise
}

async function fetchHealthStatus() {
  const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:8000'
  try {
    const response = await fetch(`${apiUrl}/api/health`)
    if (!response.ok) return { status: 'error' }
    const data = await response.json()
    return data
  } catch (error: any) {
    return { status: 'error', message: error.message }
  }
}


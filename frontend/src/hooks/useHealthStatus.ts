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


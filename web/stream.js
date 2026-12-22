export async function stream(path, payload, signal, onEvent) {
  const response = await fetch('/api/' + path, {
    method: 'POST',
    signal,
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json', 'X-Camp': '1' },
    body: JSON.stringify(payload)
  })
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    return { type: 'error', message: data.message || '服务暂时不可用，请稍后再试' }
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let line = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) throw Error('连接中断')
      const lines = (line + value).split('\n')
      line = lines.pop()
      for (const raw of lines) {
        if (!raw) continue
        const event = JSON.parse(raw)
        if (['report', 'login', 'error'].includes(event.type)) return event
        if (event.type !== 'ping') onEvent(event)
      }
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}

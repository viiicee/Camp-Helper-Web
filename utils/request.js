// Both the static site and the optional extension use the browser's own fetch.
export const origins = [
  'https://formal.api.gp.qq.com',
  'https://formal.report.gp.qq.com',
  'https://c.gp.qq.com',
  'https://open.weixin.qq.com',
  'https://long.open.weixin.qq.com'
]

export async function request(url, { signal, timeout = 20000, ...options } = {}) {
  if (!origins.includes(new URL(url).origin)) throw new Error('不支持的请求地址')
  const deadline = AbortSignal.timeout(timeout)
  const response = await fetch(url, {
    ...options,
    signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    cache: 'no-store'
  })
  if (!response.ok) throw new Error('接口请求失败')
  return response
}

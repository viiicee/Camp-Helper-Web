import { execute, inspect } from './tasks.js'
import { ApiService } from '../utils/api.js'

export function credentials(value) {
  const { userId, openId, gameOpenId, token } = value || {}
  const valid = (s) => typeof s === 'string' && /^[^\s\x00-\x1f]{1,2048}$/.test(s)
  if (
    !(typeof userId === 'string' || Number.isSafeInteger(userId)) ||
    !/^\d{1,24}$/.test(userId) ||
    !valid(openId) ||
    !valid(token) ||
    (gameOpenId != null && gameOpenId !== '' && !valid(gameOpenId))
  )
    return null
  return { userId: String(userId), openId, gameOpenId: gameOpenId || openId, token }
}

export function accountFrom(value, platform = 'import') {
  const data = value?.camp ?? value
  const camp = credentials(data)
  if (!camp) return null
  const name = String(data.nickname || data.userName || value.name || '营地用户').slice(0, 36)
  return { camp, name, platform }
}

export function parseAccount(text) {
  if (typeof text !== 'string' || text.length > 16384) return null
  try {
    const raw = text.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, '')
    return accountFrom(JSON.parse(raw))
  } catch {
    return null
  }
}

export async function verifyAccount(account, signal) {
  const api = new ApiService()
  api.signal = signal
  const info = await inspect(account.camp, api)
  signal.throwIfAborted()
  return info.error
}

export async function runTasks(value, settings, signal, update, run = execute) {
  const camp = credentials(value)
  if (!camp) return { type: 'error', message: '请重新登录', expired: true }
  const keys = ['sign', 'daily', 'weekly', 'refresh', 'interactions']
  const options = Object.fromEntries(keys.map((k) => [k, settings?.[k] === true]))
  if (!options.sign && !options.daily && !options.weekly)
    return { type: 'error', message: '请至少选择一组任务' }

  const started = Date.now()
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(300000)])
  try {
    deadline.throwIfAborted()
    update({ stage: '正在验证营地授权' })
    const { info, details } = await run(
      camp,
      options,
      (progress) => {
        deadline.throwIfAborted()
        update(progress)
      },
      deadline
    )
    deadline.throwIfAborted()
    if (info.error) return { type: 'error', message: info.error, expired: info.health === 'expired' }
    return { type: 'report', report: { ...details, started, finished: Date.now() } }
  } catch {
    signal.throwIfAborted()
    return {
      type: 'error',
      message: deadline.aborted
        ? '执行超时，请稍后核实任务进度'
        : '无法读取营地响应，请检查网络或浏览器跨域限制。'
    }
  }
}

import express from 'express'
import { fileURLToPath } from 'node:url'
import { getCode, errors } from './scan.js'
import { execute } from './tasks.js'

// Keep only the fields used by the camp API. Neither a QR session nor a task
// has a lookup ID: its response goes to the connection which opened it.
export function credentials(value) {
  const { userId, openId, gameOpenId, token } = value || {}
  const valid = (s) => typeof s === 'string' && /^[^\s\x00-\x1f]{1,2048}$/.test(s)
  if (
    !valid(userId) ||
    !/^\d{1,24}$/.test(userId) ||
    !valid(openId) ||
    !valid(token) ||
    (gameOpenId && !valid(gameOpenId))
  )
    return null
  return { userId, openId, gameOpenId: gameOpenId || openId, token }
}

export function createApp({
  provider = getCode,
  run = execute,
  origin = process.env.PUBLIC_ORIGIN
} = {}) {
  const app = express()
  const active = { scan: 0, run: 0, qq: 0 }
  app.disable('x-powered-by')
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Cache-Control': 'no-store'
    })
    next()
  })
  app.use(
    '/api',
    (req, res, next) => {
      const expected = origin || 'http://' + req.get('host')
      if (
        req.method !== 'POST' ||
        req.get('origin') !== expected ||
        (!origin && !['localhost', '127.0.0.1', '[::1]'].includes(req.hostname)) ||
        req.get('X-Camp') !== '1' ||
        !req.is('application/json')
      )
        return res.status(403).json({ message: '请从本站打开页面后重试' })
      next()
    },
    express.json({ limit: '12kb' })
  )

  function stream(type, limit, timeout, handle) {
    return async (req, res) => {
      const bucket = type === 'scan' && req.body?.platform === 'qq' ? 'qq' : type
      if (active[bucket] >= (bucket === 'qq' ? 3 : limit))
        return res.status(429).json({ message: '当前请求较多，请稍后重试' })
      active[bucket]++
      const controller = new AbortController()
      const { signal } = controller
      const send = (event) => {
        if (!res.destroyed && !res.writableEnded) res.write(JSON.stringify(event) + '\n')
      }
      const timer = setTimeout(() => {
        send({
          type: 'error',
          message: type === 'scan' ? '二维码已过期，请刷新' : '执行超时，请稍后核实任务进度'
        })
        res.end()
        controller.abort()
      }, timeout)
      const heartbeat = setInterval(() => send({ type: 'ping' }), 15000)
      res.once('close', () => controller.abort())
      res.set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'X-Accel-Buffering': 'no' })
      res.flushHeaders()
      try {
        await handle(req.body || {}, send, signal)
      } catch (e) {
        if (!signal.aborted)
          send({
            type: 'error',
            message:
              type === 'scan'
                ? errors[e.code] || '扫码登录失败，请刷新二维码'
                : '营地请求失败，请检查网络后重试'
          })
      } finally {
        clearInterval(heartbeat)
        clearTimeout(timer)
        controller.abort()
        active[bucket]--
        res.end()
      }
    }
  }

  app.post(
    '/api/scan',
    stream('scan', 32, 185000, async ({ platform }, send, signal) => {
      if (!['wechat', 'qq'].includes(platform))
        return send({ type: 'error', message: '请选择微信或 QQ' })
      const qr = await provider(platform, signal)
      try {
        signal.throwIfAborted()
        send({ type: 'qr', image: qr.image, link: qr.link })
        const result = await qr.wait(({ statusCode }) => {
          if (statusCode === 404) send({ type: 'scanned' })
        })
        signal.throwIfAborted()
        const camp = credentials(result)
        if (!camp) throw new Error()
        send({
          type: 'login',
          account: {
            camp,
            platform,
            name: String(result.nickname || result.userName || '营地用户').slice(0, 36)
          }
        })
      } finally {
        await qr.close?.()
      }
    })
  )

  app.post(
    '/api/run',
    stream('run', 16, 300000, async (body, send, signal) => {
      const camp = credentials(body.camp)
      if (!camp) return send({ type: 'error', message: '请重新扫码登录', expired: true })
      const keys = ['sign', 'daily', 'weekly', 'refresh', 'interactions']
      const options = Object.fromEntries(keys.map((k) => [k, body.options?.[k] === true]))
      if (!options.sign && !options.daily && !options.weekly)
        return send({ type: 'error', message: '请至少选择一组任务' })
      send({ type: 'stage', stage: '正在验证营地授权' })
      const started = Date.now()
      const { info, details } = await run(
        camp,
        options,
        ({ stage, phase, processed, total, waitMs }) =>
          send({ type: 'stage', stage, phase, processed, total, waitMs }),
        signal
      )
      if (info.error)
        return send({ type: 'error', message: info.error, expired: info.health === 'expired' })
      send({ type: 'report', report: { ...details, started, finished: Date.now() } })
    })
  )
  app.use('/api', (req, res) => res.status(404).json({ message: '接口不存在' }))
  app.use(express.static(fileURLToPath(new URL('../dist', import.meta.url)), { cacheControl: false }))
  app.use((err, req, res, next) => {
    if (res.headersSent) return res.end()
    res.status(400).json({ message: '请求格式错误' })
  })
  return app
}

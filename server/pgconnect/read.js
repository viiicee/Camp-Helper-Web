import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const jar = fileURLToPath(new URL('../../.pgconnect/loot.jar', import.meta.url))
const missing = { skip: true, note: '地铁战利品客户端未就绪，请安装 JDK 21 并运行 npm run prepare:loot' }
const failed = { ok: false, note: '地铁战利品客户端运行失败，请重新运行 npm run prepare:loot' }

// Each JVM owns one session. Credentials never enter argv, files or the task log.
export async function readLootHome(camp, roleId, seasonID = 0, signal) {
  if (!existsSync(jar)) return missing
  if (!camp?.userId || !camp.token || !/^[1-9]\d*$/.test(String(roleId)))
    return { ok: false, note: '地铁战利品缺少账号授权或角色信息' }
  const { userId, token } = camp
  const request = JSON.stringify({ userId: String(userId), token, roleId: String(roleId), seasonID })
  return new Promise(resolve => {
    const options = { signal, windowsHide: true, timeout: 22000, maxBuffer: 4096, encoding: 'utf8' }
    const child = execFile('java', ['-jar', jar], options, (error, stdout) => {
      if (error?.code === 'ENOENT') return resolve(missing)
      if (error?.killed) return resolve({ ok: false, note: '地铁战利品客户端超时', verify: true })
      if (error) return resolve(failed)
      switch (stdout.trim()) {
        case 'received': return resolve({ ok: true })
        case 'authorization': return resolve({ ok: false, note: '地铁战利品长连接认证失败，请检查营地授权' })
        case 'connection':
        case 'timeout': return resolve({ ok: false, note: '无法连接地铁战利品服务' })
        case 'response-timeout': return resolve({ ok: false, note: '地铁战利品首页响应超时', verify: true })
        case 'unavailable': return resolve({ ok: false, note: '营地未返回战利品首页数据', verify: true })
        default: return resolve(failed)
      }
    })
    child.stdin.on('error', () => resolve(failed))
    child.stdin.end(request)
  })
}

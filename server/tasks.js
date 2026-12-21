import { ApiService } from '../utils/api.js'
import { runDailyTasks, runWeeklyTasks } from '../utils/dailyTask.js'

import { readLootHome } from './pgconnect/read.js'

function safeRow(row, group) {
  return {
    taskId: row.id,
    point: row.point,
    group,
    name: String(row.name || row.desc || row.title || '未命名任务').slice(0, 100),
    progress: row.progress,
    status: row.status === 'acted' ? 'pending' : row.status,
    note: row.note?.startsWith('执行异常') ? '接口请求失败' : row.note
  }
}

function checkedList(res, key) {
  if (Number(res?.returnCode) !== 0 || !Array.isArray(res?.data?.[key]))
    throw new Error('invalid response')
  return res
}

class WebApi extends ApiService {
  read_loot_home(roleId, seasonID) {
    this.signal?.throwIfAborted()
    return readLootHome(this.camp, roleId, seasonID, this.signal)
  }

  async get_score_tasklist(id) {
    return checkedList(await super.get_score_tasklist(id), 'taskList')
  }
  async get_welfare_tasklist(id) {
    return checkedList(await super.get_welfare_tasklist(id), 'tasks')
  }
  async get_season_pass_task(id) {
    return checkedList(await super.get_season_pass_task(id), 'weekList')
  }
}

export async function inspect(camp, api = new WebApi()) {
  api.useCamp(camp)
  const res = await api.check_login_state()
  const list = res?.data?.user?.list
  const self = Array.isArray(list) && list.find((x) => String(x.userId) === camp.userId)
  const role = self?.roleId || (Array.isArray(list) && !list[0]?.userId && list[0]?.roleId)
  if (res?.returnCode !== 0 || !role) {
    const invalid = res?.returnCode === -30003 || /登录|登陆|凭证|过期|token/i.test(res?.returnMsg || '')
    return {
      health: invalid ? 'expired' : 'unknown',
      error: invalid ? '授权失效，请重新扫码' : '未获取到游戏角色，请检查营地绑定或重新扫码'
    }
  }
  return { health: 'ok', role: String(role) }
}

export async function execute(camp, options, update, signal, api = new WebApi()) {
  api.signal = signal
  api.interactions = options.interactions
  const info = await inspect(camp, api)
  const details = { rows: [], errors: [], rewards: [] }
  if (info.error) return { info, status: 'failed', details: { ...details, errors: [info.error] } }
  const role = info.role
  let passed = 0
  async function step(label, fn) {
    signal?.throwIfAborted()
    try {
      if ((await fn()) !== false) passed++
    } catch {
      details.errors.push(label + '请求失败，请检查网络或授权')
    }
  }
  if (options.sign)
    await step('每日签到', async () => {
      update({ phase: 'sign', stage: '正在签到', processed: 0, total: 1 })
      const res = await api.get_act_dailysigninmonthly(role)
      const code = Number(res?.returnCode)
      details.signed = code === 0 || code === -71003
      details.signText = code === 0 ? '签到成功' : code === -71003 ? '今天已签到' : '签到失败'
      update({ phase: 'sign', stage: details.signText, processed: 1, total: 1 })
      details.rows.push({
        group: '签到',
        name: '每日签到',
        status: details.signed ? 'done' : 'fail',
        note: details.signText
      })
      if (!details.signed) {
        details.errors.push('签到失败' + (Number.isFinite(code) ? ' (' + code + ')' : ''))
        return false
      }
    })
  if (options.daily)
    await step('营地与福利任务', async () => {
      const daily = await runDailyTasks(api, role, {
        onProgress: update,
        allowRefresh: options.refresh
      })
      // Count only progress confirmed by the service after all daily actions.
      if (daily.score.length) {
        update({ stage: '正在核对营地进度与活跃度' })
        const latest = await api.get_score_tasklist(role).catch(() => null)
        for (const row of daily.score) {
          const task = latest?.data.taskList.find((t) => +t.taskId === row.id)
          if (!task) {
            row.status = 'pending'
            row.note = '未能回查最新进度'
            continue
          }
          row.progress = task.process + '/' + task.require
          if (+task.status === 2) {
            row.status = 'done'
            row.note = '已完成'
          } else if (+task.status === 1) {
            row.status = 'waitClaim'
            row.note = '待领取营地奖励'
          } else if (row.status !== 'skip' && row.status !== 'fail') {
            row.status = 'pending'
            row.note = '营地尚未确认完成'
          }
        }
        const lv = latest?.data.liveness
        if (lv?.current != null) daily.liveness = lv.current + '/' + (lv.total ?? 100)
      }
      details.rows.push(
        ...daily.score.map((t) => safeRow(t, '营地')),
        ...daily.history.map((t) => safeRow(t, '福利'))
      )
      details.rewards.push(...daily.gifts, ...daily.rewards)
      details.errors.push(...daily.errors)
      details.liveness = daily.liveness
      details.refreshCount = daily.refreshCount
      return (
        !daily.errors.length ||
        !!(daily.score.length || daily.history.length || daily.gifts.length || daily.rewards.length)
      )
    })
  if (options.weekly)
    await step('手册周任务', async () => {
      const weekly = await runWeeklyTasks(api, role, { onProgress: update })
      for (const w of weekly.weeks)
        details.rows.push(...w.rows.map((t) => safeRow(t, '第' + w.weekNo + '周')))
      details.pending = weekly.waitClaim.length
      details.points = details.rows
        .filter((t) => t.group.startsWith('第') && t.status === 'waitClaim')
        .reduce((n, t) => n + (t.point || 0), 0)
    })
  const problems = details.errors.length || details.rows.some((t) => t.status === 'fail')
  return { info, status: !passed ? 'failed' : problems ? 'partial' : 'success', details }
}

import { identifyPageTask, lootSeason } from './weeklyPages.js'

/**
 * 和平营地「福利中心」每日任务自动完成。
 *
 * ## 接口来源
 * 营地 APP 抓包 + 反编译（apktool 解包）交叉验证，并参考开源实现 HdShare/GameHelperAction；
 * 2026-10-23 用本插件凭证实测全链路通过（做动作 → 状态翻转 → 领取到奖励）。
 *
 * ## 两套任务
 * - **积分任务**（签到页那份 10 条，taskId 26-36）：完成即自动入账，status 0→2；
 *   status==1 理论上存在（完成未上报），调 completescoretask 兜底。
 * - **福利任务**（每天 3 条，taskId 1001-1014，可刷新）：status 0=未做 1=做完可领 2=已领，
 *   领奖走 welfare/completetask.php，实测能领到 福利币 / 营地装饰碎片。
 *
 * ## 能自动做 / 不能自动做
 * | 任务 | 做法 |
 * |---|---|
 * | 点赞资讯 ×3 | 拉资讯流 → `/user/addlike` ×3 |
 * | 点赞动态 ×3 | 拉动态广场 → `/moment/like` ×3 |
 * | 浏览资讯 5 分钟 | `/game/batchmodulelogreport` 上报浏览埋点（服务端只认这个） |
 * | 观看直播 / PEL 直播 5 分钟 | 同上，换 eventId |
 * | 分享资讯 / 资产 / 战绩 / 复盘 / 周报 | `/user/sharecallback`（客户端分享服务端收不到回调，按了就算） |
 * | 浏览攻略专区 | `/game/getstationhome` |
 * | 观看战绩复盘 | `/h5/getpubgreplaydata4.php` |
 * | 启用对局工具 | `/play/gametoolchange`（会真的打开工具，可在 App 里关掉） |
 * | 充能资讯 | 充能榜 → `/game/recharge` |
 * | 启动游戏 / 取胜一局 / 好友观战 | **做不了**（要真实游戏行为），依赖福利任务刷新换掉 |
 *
 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** 埋点报文里的 actionTime，真机是本地时间 `YYYY-MM-DD HH:mm:ss` */
const fmtTime = (ts = Date.now()) => {
  const d = new Date(ts)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

/** 每次「页面访问」分配一个 sq_id，真机是自增的会话序号 */
let sqCounter = 0
const nextSqId = () => (sqCounter = (sqCounter + 1) % 1000)

/** 埋点上报一版的公共字段（interval 5 分钟 × 12 条 = 模拟在线时长） */
const REPORT_TEMPLATES = {
  30: { eventId: 100004, subModuleId: 27, page: 101004, moduleId: 1 }, // 浏览资讯
  31: { eventId: 10901001, subModuleId: 1, page: 109002, moduleId: 9 }, // 观看直播
  36: { eventId: 400016, subModuleId: 26, page: 102004, moduleId: 9 }, // PEL 赛事直播
  1010: { eventId: 100004, subModuleId: 27, page: 101004, moduleId: 1 }
}
const REPORT_POSTS = 5
const REPORT_BATCH = 12

/** 没法自动化的任务（要真实游戏行为） */
const CANNOT_AUTO = {
  26: '需真实启动游戏',
  27: '需真实取胜一局',
  1001: '需真实启动游戏',
  1002: '需真实获得胜利',
  1014: '需真实好友观战'
}

function ok(api, p) {
  return p && Number(p.returnCode) === 0 ? p : null
}

/**
 * 执行单个任务动作：任何异常（接口没实现、网络抖动、字段变了）都收敛成
 * { ok:false, note }，避免一条任务把整轮任务炸掉、后面的任务和进度回填全丢。
 */
async function runAction(fn, ctx) {
  ctx.api.signal?.throwIfAborted()
  try {
    const r = await fn(ctx)
    return r && typeof r === 'object' ? r : { ok: false, note: '动作无返回' }
  } catch (err) {
    return { ok: false, note: '接口请求失败' }
  }
}

/** 动作实现。都返回 { ok, note }；失败不抛异常，由调用方汇总。 */
const ACTIONS = {
  async shareInfo({ api }) {
    return ok(api, await api.share_callback('shareInfo', '1'))
      ? { ok: true }
      : { ok: false, note: '分享回调失败' }
  },
  async shareAssets({ api }) {
    return ok(api, await api.share_callback('shareAssets', ''))
      ? { ok: true }
      : { ok: false, note: '分享回调失败' }
  },
  async shareMatch({ api }) {
    return ok(api, await api.share_callback('shareMatch', ''))
      ? { ok: true }
      : { ok: false, note: '分享回调失败' }
  },
  async shareReplay({ api }) {
    return ok(api, await api.share_callback('shareH5', 'https://c.gp.qq.com/reviewV4/'))
      ? { ok: true }
      : { ok: false, note: '分享回调失败' }
  },
  async shareWeekly({ api }) {
    return ok(api, await api.share_callback('shareH5', 'https://c.gp.qq.com/camp/weekly/index'))
      ? { ok: true }
      : { ok: false, note: '分享回调失败' }
  },
  async station({ api }) {
    return ok(api, await api.get_station_home()) ? { ok: true } : { ok: false, note: '攻略专区拉取失败' }
  },
  async replay({ api }) {
    return ok(api, await api.get_replay_data()) ? { ok: true } : { ok: false, note: '复盘数据拉取失败' }
  },
  /** 点赞资讯 ×3（ctx 里缓存资讯列表，多条任务共用一次拉取） */
  async likeInfo({ api, state }) {
    if (!state.infoIds) {
      const res = await ok(api, await api.get_info_main_page())
      state.infoIds = (res?.data?.list || [])
        .map((x) => x.iInfoId)
        .filter(Boolean)
        .slice(0, 3)
    }
    if (state.infoIds.length < 3) return { ok: false, note: '资讯流不足 3 条' }
    let n = 0
    for (const id of state.infoIds) {
      const r = await ok(api, await api.add_info_like(id, '1'))
      if (r) {
        n++
      }
      await sleep(400)
    }
    return n === 3 ? { ok: true } : { ok: false, note: `只点赞成功 ${n}/3` }
  },
  /** 点赞动态 ×3 */
  async likeMoment({ api, state }) {
    if (!state.momentIds) {
      const res = await ok(api, await api.get_square_moments())
      state.momentIds = (res?.data?.list || [])
        .map((x) => x.momentId)
        .filter(Boolean)
        .slice(0, 3)
    }
    if (state.momentIds.length < 3) return { ok: false, note: '动态广场不足 3 条' }
    let n = 0
    for (const id of state.momentIds) {
      const r = await ok(api, await api.add_moment_like(id, '1'))
      if (r) {
        n++
      }
      await sleep(400)
    }
    return n === 3 ? { ok: true } : { ok: false, note: `只点赞成功 ${n}/3` }
  },
  /** 埋点上报类：浏览 5 分钟 / 看直播 5 分钟 / PEL 直播 */
  async report(taskId, { api }) {
    const tpl = REPORT_TEMPLATES[taskId]
    if (!tpl) return { ok: false, note: '无该任务的埋点配置' }
    const extData = Array.from({ length: REPORT_BATCH }, () => ({ ...tpl, reportInterval: 5 }))
    let n = 0
    for (let i = 0; i < REPORT_POSTS; i++) {
      const r = await ok(api, await api.batch_module_report(extData))
      if (r) n++
      await sleep(500)
    }
    return n === REPORT_POSTS ? { ok: true } : { ok: false, note: `上报成功 ${n}/${REPORT_POSTS}` }
  },
  /** 启用工具（积分任务 33 用 4 号，福利 1011 要开满 4 个） */
  async tool({ api }, count = 1, startId = 4) {
    let n = 0
    for (let i = 0; i < count; i++) {
      const r = await ok(api, await api.change_game_tool(startId + i, '1'))
      if (r) n++
      await sleep(400)
    }
    return n === count
      ? { ok: true, note: '工具已打开，可在 App 里关闭' }
      : { ok: false, note: `只开启 ${n}/${count}` }
  },
  async tool1(ctx) {
    return ACTIONS.tool(ctx, 1, 4)
  },
  /** 手册「开启4个对局工具」：任务不限具体哪几个（id=4 的也算），凑满 4 个即可 */
  async tool4({ api }) {
    let okCount = 0
    for (const id of [0, 1, 2, 3, 4]) {
      const r = await ok(api, await api.change_game_tool(id, '1'))
      if (r) okCount++
      if (okCount >= 4) return { ok: true, note: '工具已打开，可在 App 里关闭' }
      await sleep(400)
    }
    return { ok: false, note: `只开启 ${okCount}/4` }
  },
  /** 充能资讯 1 次 */
  async recharge({ api }) {
    const rank = await ok(api, await api.get_recharge_rank())
    const first = (rank?.data?.list || []).find((x) => x.iInfoId)
    if (!first) return { ok: false, note: '充能榜无可充能资讯' }
    return ok(api, await api.recharge_info(first.iInfoId, '1'))
      ? { ok: true }
      : { ok: false, note: '充能失败' }
  },
  /** 查看热门榜单（查看榜单类任务） */
  async hotRank({ api }) {
    return ok(api, await api.get_hot_rank()) ? { ok: true } : { ok: false, note: '热榜拉取失败' }
  }
}

/** 积分任务 taskId → 动作 */
const interactive = new Set([
  28, 29, 33, 34, 35, 55, 59, 63, 66, 67, 103, 1003, 1004, 1005, 1006, 1007, 1011, 1012, 1013
])
const blocked = (api, id) => !api.interactions && interactive.has(id)
const SCORE_ACTIONS = {
  28: (c) => ACTIONS.likeInfo(c),
  29: (c) => ACTIONS.likeMoment(c),
  30: (c) => ACTIONS.report(30, c),
  31: (c) => ACTIONS.report(31, c),
  33: (c) => ACTIONS.tool1(c),
  34: (c) => ACTIONS.shareInfo(c),
  35: (c) => ACTIONS.shareWeekly(c),
  36: (c) => ACTIONS.report(36, c)
}

/** 福利任务 taskId → 动作 */
const WELFARE_ACTIONS = {
  1003: (c) => ACTIONS.shareAssets(c),
  1004: (c) => ACTIONS.shareReplay(c),
  1005: (c) => ACTIONS.shareMatch(c),
  1006: (c) => ACTIONS.shareInfo(c),
  1007: (c) => ACTIONS.recharge(c),
  1008: (c) => ACTIONS.station(c),
  1009: (c) => ACTIONS.replay(c),
  1010: (c) => ACTIONS.report(1010, c),
  1011: (c) => ACTIONS.tool4(c),
  1012: (c) => ACTIONS.likeInfo(c),
  1013: (c) => ACTIONS.likeMoment(c)
}

/** 做一批积分任务里未完成的（只动 status==0 且可自动化的） */
async function actScoreTasks(api, roleId, state, score) {
  const rows = []
  for (const t of score?.data?.taskList || []) {
    const id = Number(t.taskId)
    const name = t.detailDesc || `任务${id}`
    state.progress(name, rows.length, score.data.taskList.length)
    const st = Number(t.status)
    if (st !== 0) {
      rows.push({
        id,
        name,
        status: st === 2 ? 'done' : 'pending',
        note: st === 2 ? '已完成' : '待确认'
      })
      continue
    }
    if (blocked(api, id)) {
      rows.push({ id, name, status: 'skip', note: '未开启互动任务' })
      continue
    }
    const fn = SCORE_ACTIONS[id]
    if (!fn) {
      rows.push({ id, name, status: 'skip', note: CANNOT_AUTO[id] || '暂不支持自动完成' })
      continue
    }
    const r = await runAction(fn, { api, roleId, state })
    rows.push({ id, name, status: r.ok ? 'acted' : 'fail', note: r.note || '' })
    await sleep(600)
  }
  return rows
}

/** 做一批福利任务里未完成的 */
async function actWelfareTasks(api, roleId, state, welfare) {
  const rows = []
  for (const t of welfare?.data?.tasks || []) {
    const id = Number(t.taskId)
    const name = t.title || t.detailDesc || `任务${id}`
    state.progress(name, rows.length, welfare.data.tasks.length)
    const st = Number(t.status)
    if (st === 2) {
      rows.push({ id, index: t.index, name, status: 'done', note: '已领取' })
      continue
    }
    if (st === 1) rows.push({ id, index: t.index, name, status: 'waitClaim', note: '可领取' })
    if (st !== 0) continue
    if (blocked(api, id)) {
      rows.push({ id, name, index: t.index, status: 'skip', note: '未开启互动任务' })
      continue
    }
    const fn = WELFARE_ACTIONS[id]
    if (!fn) {
      rows.push({
        id,
        index: t.index,
        name,
        status: 'skip',
        note: CANNOT_AUTO[id] || '暂不支持自动完成'
      })
      continue
    }
    const r = await runAction(fn, { api, roleId, state })
    rows.push({ id, index: t.index, name, status: r.ok ? 'acted' : 'fail', note: r.note || '' })
    await sleep(600)
  }
  return rows
}

export function welfareReward(task, data) {
  const name = data?.rewardName || task.rewardName || '营地奖励'
  const count = data?.rewardCount ?? task.itemCount
  return count ? `${name}×${count}` : name
}

// 领奖请求可能超时或被拒绝，但服务端已经记账。用同一轮、同一位置、同一任务核实。
async function confirmWelfare(api, roleId, welfare, task) {
  const latest = await api.get_welfare_tasklist(roleId).catch(() => null)
  if (!latest?.data || (latest.returnCode != null && Number(latest.returnCode) !== 0)) return
  if (String(latest.data.refreshCount) !== String(welfare.data.refreshCount)) return
  return latest.data.tasks?.find(
    (t) => String(t.index) === String(task.index) && Number(t.taskId) === Number(task.taskId)
  )
}

/** 领取福利任务里 status==1 的奖励 */
async function claimWelfare(api, roleId, welfare, rows, claimed) {
  let confirmed = true
  for (const t of welfare?.data?.tasks || []) {
    const row = rows.find((x) => String(x.index) === String(t.index) && x.id === Number(t.taskId))
    if (!row) continue
    if (t.maxProgress != null) row.progress = t.progress + '/' + t.maxProgress
    if (row.status === 'done' && Number(t.status) !== 2) {
      row.status = 'pending'
      row.note = '本轮进度已变化'
    }
    if (Number(t.status) === 2) {
      row.status = 'done'
      row.note = '已领取'
      continue
    }
    if (Number(t.status) !== 1) {
      if (['acted', 'waitClaim'].includes(row.status)) {
        row.status = 'pending'
        row.note = '营地尚未确认完成'
      }
      continue
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await api.complete_welfare_task(t.index, roleId).catch(() => null)
      await sleep(500)
      if (r?.returnCode != null && Number(r.returnCode) === 0) {
        row.status = 'done'
        row.note = attempt ? '重试后已领取' : '已领取'
        claimed.push(welfareReward(t, r.data))
        break
      }
      const current = await confirmWelfare(api, roleId, welfare, t)
      if (Number(current?.status) === 2) {
        row.status = 'done'
        row.note = '营地复核已领取'
        claimed.push(welfareReward(current))
        break
      }
      // 仅在重新查询仍明确可领时重试一次。状态不明时保留这一轮，避免刷掉奖励。
      if (Number(current?.status) === 1 && attempt === 0) continue
      row.status = Number(current?.status) === 1 ? 'waitClaim' : 'fail'
      const code = Number.isInteger(r?.returnCode) ? `（错误码 ${r.returnCode}）` : ''
      row.note = (Number(current?.status) === 1 ? '重试后仍待领取' : '无法确认领取结果') + code
      if (Number(current?.status) !== 1) return false
      confirmed = false
    }
  }
  return confirmed
}

/** 领活跃度礼包（status==1 才可领） */
async function claimGifts(api, roleId, score, errors) {
  const claimed = []
  for (const g of score?.data?.liveness?.livenessGiftList || []) {
    if (Number(g.status) !== 1) continue
    const r = await api.receive_liveness_gift(g.giftId, roleId).catch(() => null)
    if (Number(r?.returnCode) === 0) claimed.push(g.giftTitle || `礼包${g.giftId}`)
    else errors.push('活跃度礼包领取失败')
    await sleep(500)
  }
  return claimed
}

// 登录后的单次执行。保留每轮福利结果，某一组失败不丢弃另一组的回执。
export async function runDailyTasks(api, roleId, { allowRefresh = false, onProgress = () => {} } = {}) {
  const state = {}
  const out = {
    score: [],
    welfare: [],
    history: [],
    errors: [],
    gifts: [],
    rewards: [],
    refreshCount: 0,
    liveness: '',
    rounds: 0,
    welfareActed: 0
  }
  for (const [phase, label, run] of [
    ['score', '积分任务', runScoreRound],
    ['welfare', '福利任务', runWelfareRounds]
  ]) {
    api.signal?.throwIfAborted()
    state.progress = (stage, processed, total) =>
      onProgress({ phase, stage: String(stage).slice(0, 100), processed, total })
    state.progress('正在读取' + label)
    try {
      await run(api, roleId, state, out, allowRefresh)
    } catch {
      out.errors.push(label + '请求失败，请检查网络或授权')
    }
  }
  return out
}

async function runScoreRound(api, roleId, state, out) {
  // ---- 积分任务 ----
  const score1 = await api.get_score_tasklist(roleId)
  out.score = await actScoreTasks(api, roleId, state, score1)
  // 完成后可能有 status==1（完成待上报）的，兜底上报一次
  state.progress('正在核对任务进度', out.score.length, out.score.length)
  const score2 = await api.get_score_tasklist(roleId)
  for (const t of score2?.data?.taskList || []) {
    const row = out.score.find((x) => x.id === Number(t.taskId))
    if (row && Number(t.status) === 2) {
      row.status = 'done'
      row.note = '已完成'
    }
    if (Number(t.status) === 1) {
      const r = await api.complete_score_task(t.taskId, roleId).catch(() => null)
      if (row) row.status = Number(r?.returnCode) === 0 ? 'done' : 'fail'
      if (row) row.note = Number(r?.returnCode) === 0 ? '已上报领取' : '上报失败'
      await sleep(500)
    }
  }
  state.progress('正在检查活跃度礼包', out.score.length, out.score.length)
  out.gifts = await claimGifts(api, roleId, score2, out.errors)
  const lv = score2?.data?.liveness || {}
  out.liveness = lv.current != null ? `${lv.current}/${lv.total ?? 100}` : ''
}

async function runWelfareRounds(api, roleId, state, out, allowRefresh) {
  // ---- 福利任务（主动刷新循环：做 → 领 → 刷新 → 再做 → 再领） ----
  // refreshCount 是「已刷新次数」的负数计数（-1、-2…），不是剩余上限；
  // 能不能刷只有试了才知道：次数用尽时 refreshtask 回 -76504。
  // 刷出来的新任务里常有「服务端已判定完成、可直接领」的（它知道你今天做过什么），
  // 所以每轮做完就刷下一轮，直到接口拒绝或达到轮次上限。
  const MAX_ROUNDS = allowRefresh ? 10 : 1
  const notify = state.progress
  let welfare = await api.get_welfare_tasklist(roleId)
  let rounds = 0
  let actedTotal = 0
  while (welfare && rounds < MAX_ROUNDS) {
    rounds++
    const offset = out.history.length
    const count = welfare.data.tasks.length
    state.progress = (name, processed) =>
      notify('第' + rounds + '轮 · ' + name, offset + processed, offset + count)
    const acted = await actWelfareTasks(api, roleId, state, welfare)
    actedTotal += acted.filter((r) => r.status === 'acted').length
    out.welfare = acted
    out.history.push(...acted)

    state.progress('正在核对并领取福利奖励', count)
    welfare = await api.get_welfare_tasklist(roleId)
    const confirmed = await claimWelfare(api, roleId, welfare, acted, out.rewards)
    if (rounds >= MAX_ROUNDS || !confirmed) break

    state.progress('正在刷新福利任务', count)
    const r = await api.refresh_welfare_task(roleId)
    if (Number(r?.returnCode) !== 0 || !r?.data?.tasks) {
      if (Number(r?.returnCode) !== -76504) out.errors.push('刷新福利任务失败')
      break
    }
    out.refreshCount++
    welfare = r
    notify(
      '正在准备第' + (rounds + 1) + '轮福利',
      out.history.length,
      out.history.length + r.data.tasks.length
    )
    await sleep(1200)
  }
  out.rounds = rounds
  out.welfareActed = actedTotal
}

/* ============ 游戏手册 · 每周任务（只做不领） ============
 * 接口：/game/getseasonpasstask（formal.api，表单 + 通用凭证即可，2026-10-23 实测通过）
 * 结构：data.weekList[] { weekNo, isOpen, taskList[] { id,title,desc,progress,maxProgress,status,point } }
 * status：0=未完成 1=已完成待领 2=已领。
 * ⚠️ 用户要求：只推进任务，绝不调 /game/claimseasonpasspoints 领积分。
 */

/** 手册周任务的动作映射（按任务 id，历史赛季会复用同一批 id） */
/** 浏览资讯 N 分钟：一趟埋点算 1 分钟，只补差额（任务已经做了几成就补几趟） */
async function browseNews(ctx) {
  const need = Math.max(1, Number(ctx.task?.maxProgress || 5) - Number(ctx.task?.progress || 0))
  return repeat(ctx, need, (c) => ACTIONS.report(30, c))
}

/**
 * 「在 App 里看某页面」类任务：照抄 App 内 DataReportManager 的真实参数上报停留时长。
 * App 里的调用形如 reportModuleLogData(page, eventId, actionType, moduleId, subModuleId, seq)，
 * 停留类一般是 eventId=100001（停留时长）、actionType=1，一批 12 条 × reportInterval=5 秒 = 1 分钟。
 * 少数页面走的是别的 eventId（如好友 tab 容器 106001/100019），按真机抓包为准。
 * 页面/模块号来自反编译常量 + 真机抓包，见 docs/DEVELOPMENT.md 的「页面埋点速查」。
 */
const PAGE_STAY_TEMPLATES = {
  112: { page: 101044, moduleId: 1, subModuleId: 27 }, // 放映中心（实测：一轮 1 分钟，3 轮满）
  111: { page: 104065, moduleId: 4, subModuleId: 27 } // 地铁变卖物图鉴
}

async function pageStay(ctx) {
  const tpl = PAGE_STAY_TEMPLATES[Number(ctx.task?.id)]
  if (!tpl) return { ok: false, note: '缺该页面的埋点参数' }
  const need = Math.max(1, Number(ctx.task?.maxProgress || 1) - Number(ctx.task?.progress || 0))
  return repeat(ctx, need, async (c) => {
    // 一次「页面访问」用同一个 sq_id，tick 的 actionTime 按 5 秒一条往回排，与真机报文一致
    const sq = nextSqId()
    const startedAt = Date.now()
    const tickAt = (i, total) => fmtTime(startedAt - (total - 1 - i) * 5000)
    // 停留 tick：真机是 eventId=100001 / actionType=1，每 5 秒一条，同 sq_id + 同 seq
    const batch = Array.from({ length: 12 }, (_, i) => ({
      page: tpl.page,
      eventId: tpl.eventId || 100001,
      actionType: 1,
      moduleId: tpl.moduleId,
      subModuleId: tpl.subModuleId,
      reportInterval: 5,
      sq_id: sq,
      seq: 1,
      actionTime: tickAt(i, 12)
    }))
    const r = await ok(c.api, await c.api.batch_module_report(batch))
    await sleep(1200)
    return r ? { ok: true } : { ok: false, note: '埋点上报失败' }
  })
}

const WEEKLY_ACTIONS = {
  34: (c) => ACTIONS.shareInfo(c),
  55: (c) => repeat(c, 3, ACTIONS.shareMatch),
  103: (c) => repeat(c, 3, ACTIONS.shareMatch),
  59: (c) => repeat(c, 3, ACTIONS.shareInfo),
  63: (c) => ACTIONS.shareAssets(c),
  67: (c) => ACTIONS.shareReplay(c),
  35: (c) => ACTIONS.shareWeekly(c),
  62: browseNews, // 浏览资讯 5 分钟
  74: browseNews, // 同上（第 6 周同名任务）
  1010: (c) => ACTIONS.report(30, c),
  81: (c) => ACTIONS.hotRank(c),
  65: (c) => ACTIONS.replay(c),
  73: (c) => ACTIONS.replay(c),
  93: (c) => ACTIONS.replay(c), // 查看战绩复盘：累计 3 天，一天只能 +1，交给每日定时任务慢慢涨
  112: pageStay, // 放映中心 3 分钟
  111: pageStay, // 地铁变卖物图鉴
  66: (c) => ACTIONS.tool4(c),
  1012: (c) => ACTIONS.likeInfo(c),
  1013: (c) => ACTIONS.likeMoment(c)
}

/**
 * 同名任务在不同账号 / 赛季里 id 是变的（「分享资产」在旧号是 63、新号是 79），
 * 所以 id 匹配不到时再按标题兜底，避免同一条任务在另一个号上变成「暂不支持」。
 */
const TITLE_ACTIONS = {
  分享战绩: (c) => repeat(c, 3, ACTIONS.shareMatch),
  分享战绩复盘: (c) => repeat(c, 3, ACTIONS.shareMatch),
  分享资讯: (c) => ACTIONS.shareInfo(c),
  分享资产: (c) => ACTIONS.shareAssets(c),
  浏览资讯: browseNews,
  查看战绩复盘: (c) => ACTIONS.replay(c),
  开启对局工具: (c) => ACTIONS.tool4(c)
}

/** 手册周任务里已知无法自动完成的 */
const WEEKLY_CANNOT = {
  53: '登录和平营地，靠日常使用累计',
  61: '登录和平营地，靠日常使用累计',
  69: '登录和平营地，靠日常使用累计',
  109: '请在手机上使用营地小组件',
  104: '需真实绑定企微助手'
}

/** 按标题兜底的「不可自动完成」说明（id 会变，标题不会） */
const TITLE_CANNOT = {
  登录和平营地: '登录和平营地，靠日常使用累计',
  使用小组件: '需真机使用小组件（有 widgetslogreport 口，缺请求格式）',
  关注账号: '需真实绑定企微助手'
}

// 通用标题“查看榜单”“浏览页面”对应多个目标，必须按描述和任务 ID 区分。
export function weeklyManualReason(task) {
  return WEEKLY_CANNOT[Number(task.id)] || TITLE_CANNOT[task.title?.trim()]
}

// 同一个首页可能同时出现在多个周次，每轮只读取一次，分别核对各周进度。
const PAGE_READS = {
  wallpaper: async ({ api, roleId }) =>
    (await api.read_wallpaper_home(roleId)) ? { ok: true } : { ok: false, note: '和平壁纸库读取失败' },
  oasis: async ({ api }) =>
    (await api.read_oasis_home()) ? { ok: true } : { ok: false, note: '绿洲专区首页读取失败' },
  rank: async ({ api, roleId }) =>
    (await api.read_friend_rank(roleId)) ? { ok: true } : { ok: false, note: '好友排行榜读取失败' },
  partner: async ({ api }) =>
    (await api.read_partner_home()) ? { ok: true } : { ok: false, note: '找搭子首页读取失败' },
  loot: ({ api, roleId, task }) =>
    api.read_loot_home
      ? api.read_loot_home(roleId, lootSeason(task))
      : { skip: true, note: '请在和平营地 App 打开地铁战利品页面' }
}

function latestWeekTask(result, weekNo, id) {
  const week = result?.data?.weekList?.find((w) => Number(w.weekNo) === Number(weekNo))
  return week?.taskList?.find((t) => Number(t.id) === id)
}

/** 把单次动作重复 N 次（分享类任务是计数口，跑满次数即进度走满） */
async function repeat(ctx, n, action) {
  let okCount = 0
  for (let i = 0; i < n; i++) {
    const r = await action(ctx)
    if (r.ok) okCount++
    await sleep(700)
  }
  return okCount === n ? { ok: true } : { ok: false, note: `成功 ${okCount}/${n}` }
}

/**
 * 游戏手册每周任务：只做动作，不领取手册积分。
 * @returns {Promise<{seasonID: string, weeks: Array, acted: number, waitClaim: string[], skipped: string[]}>}
 */
export async function runWeeklyTasks(
  api,
  roleId,
  { maxWeeks = Infinity, verifyDelays = [4000, 9000, 12000], onProgress = () => {} } = {}
) {
  const state = {}
  onProgress({ phase: 'weekly', stage: '正在读取手册周任务' })
  const res = await api.get_season_pass_task(roleId)
  const data = res?.data || {}
  const reads = new Map()
  const verify = []
  const out = { seasonID: String(data.seasonID || ''), weeks: [], acted: 0, waitClaim: [], skipped: [] }

  const weeks = (data.weekList || []).slice(0, maxWeeks).filter((w) => Number(w.isOpen) === 1)
  const total = weeks.reduce((n, w) => n + (w.taskList?.length || 0), 0)
  let processed = 0
  const progress = (stage, waitMs) => onProgress({ phase: 'weekly', stage, processed, total, waitMs })
  for (const w of weeks) {
    const rows = []
    for (const t of w.taskList || []) {
      progress(('第' + w.weekNo + '周 · ' + (t.desc || t.title || '手册任务')).slice(0, 100))
      processed++
      const id = Number(t.id)
      const st = Number(t.status)
      const row = {
        id,
        desc: t.desc || '',
        title: t.title || `任务${id}`,
        progress: `${t.progress}/${t.maxProgress}`,
        status: 'done',
        note: '',
        p0: Number(t.progress) || 0
      }
      if (st === 1) {
        row.status = 'waitClaim'
        row.note = '已完成，手册积分待手动领取'
        out.waitClaim.push(t.title)
        rows.push(row)
        continue
      }
      if (st === 2) {
        rows.push(row)
        continue
      }
      const title = (t.title || '').trim()
      const page = identifyPageTask(t)
      if (page) row.page = page
      const manual =
        page === 'contest'
          ? '请在营地 App 的资讯栏查看赛事页'
          : !api.interactions && (blocked(api, id) || /^分享|开启对局工具/.test(title))
            ? '未开启互动任务'
            : weeklyManualReason(t)
      const fn =
        PAGE_READS[page] ||
        (!manual &&
          (WEEKLY_ACTIONS[id] ||
            TITLE_ACTIONS[title] ||
            (title === '查看榜单' && /热门资讯榜/.test(t.desc) && ACTIONS.hotRank)))
      if (!fn) {
        row.status = 'skip'
        row.note = manual || '请在和平营地 App 内完成'
        out.skipped.push(t.title)
        rows.push(row)
        continue
      }
      const key = page === 'loot' ? `loot:${lootSeason(t)}` : page
      const cached = reads.has(key)
      const r = cached ? reads.get(key) : await runAction(fn, { api, roleId, state, task: t })
      if (PAGE_READS[page]) {
        reads.set(key, r)
        if (r.ok || r.verify) verify.push({ weekNo: w.weekNo, row })
      }
      row.status = r.ok ? 'acted' : r.skip ? 'skip' : 'fail'
      row.note = r.note || ''
      if (r.ok) out.acted++
      if (r.skip) out.skipped.push(row.title)
      rows.push(row)
      if (!cached && !r.skip) await sleep(700)
    }
    out.weeks.push({ weekNo: w.weekNo, rows })
  }
  // 结束后再拉一次，把最新进度回填到行上（分享/浏览类计数是服务端异步确认的）
  progress('正在核对手册进度')
  let after = await api.get_season_pass_task(roleId)
  if (after?.data?.seasonID !== data.seasonID) throw new Error('手册赛季已变更，请重新执行')
  for (const ms of verifyDelays) {
    const pending = verify.some(({ weekNo, row }) => {
      const task = latestWeekTask(after, weekNo, row.id)
      return !task || (Number(task.status) === 0 && Number(task.progress) === row.p0)
    })
    if (!pending) break
    progress('等待营地同步手册进度', ms)
    await sleep(ms)
    progress('正在复查手册进度')
    // 仅重读手册，不重复访问各页面。额外查询异常时保留最近成功的快照。
    const refreshed = await api.get_season_pass_task(roleId).catch(() => null)
    if (!Array.isArray(refreshed?.data?.weekList) || refreshed.data.seasonID !== data.seasonID) break
    after = refreshed
  }
  out.waitClaim = []
  for (const w of out.weeks) {
    for (const r of w.rows) {
      const latest = latestWeekTask(after, w.weekNo, r.id)
      const st = Number(latest?.status)
      if (!latest || ![0, 1, 2].includes(st)) {
        r.status = 'pending'
        r.note = '复查时找不到任务'
        continue
      }
      if (st === 0 && ['done', 'waitClaim'].includes(r.status)) {
        r.status = 'pending'
        r.note = '营地尚未确认完成'
      }
      r.point = Number(latest.point) || 0
      r.progress = `${latest.progress}/${latest.maxProgress}`
      if (st === 2) {
        r.status = 'done'
        r.note = ''
      } else if (st === 1) {
        // 本次刚做完（或服务端异步确认）的任务，回填成「待领」，否则待领数会少算
        r.status = 'waitClaim'
        r.note = '已完成，手册积分待手动领取'
        out.waitClaim.push(r.title)
      } else if (st === 0 && r.status === 'acted' && Number(latest.progress) === r.p0) {
        if ([65, 73, 93].includes(r.id) || r.title === '查看战绩复盘') {
          // 复盘是「每天只计 1 次」的累计任务，同一天再跑本来就不会动，不算失败
          r.note = '每天最多计一次，请跨天累计'
        } else {
          // 上报成功了但进度没动 —— 别显示「已执行」骗人，标成没做成
          r.status = 'fail'
          r.note = '营地尚未确认任务进度'
          out.acted = Math.max(0, out.acted - 1)
          out.skipped.push(r.title)
        }
      }
    }
  }
  return out
}

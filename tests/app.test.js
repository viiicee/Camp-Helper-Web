import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createApp } from '../server/app.js'
import { runDailyTasks, runWeeklyTasks } from '../utils/dailyTask.js'
import { execute } from '../server/tasks.js'
import { mockCamp, fakeApi, runMock } from './fixture.js'

async function setup(t, overrides = {}) {
  const s = createApp({ origin: '', run: runMock, ...overrides }).listen(0, '127.0.0.1')
  t.after(() => {
    s.close()
    s.closeAllConnections()
  })
  await once(s, 'listening')
  const origin = 'http://127.0.0.1:' + s.address().port
  return async (path, body, headers = {}) => {
    const response = await fetch(origin + '/api/' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin, 'X-Camp': '1', ...headers },
      body: JSON.stringify(body)
    })
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.equal(response.headers.has('set-cookie'), false)
    const text = await response.text()
    const events = text
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    return { status: response.status, events, last: events.at(-1), text }
  }
}

test('refuses cross-site submissions and has no account database routes', async (t) => {
  const post = await setup(t)
  assert.equal((await post('run', {}, { origin: 'https://unrelated.invalid' })).status, 403)
  assert.equal((await post('run', {}, { 'X-Camp': '0' })).status, 403)
  assert.equal((await post('overview', {})).status, 404)
  assert.equal((await post('run', { camp: { ...mockCamp, token: '' } })).last.expired, true)
  assert.equal((await post('run', { camp: mockCamp, options: { sign: 'true' } })).last.type, 'error')
})
test('concurrent QR sessions do not share credentials or expose unnecessary fields', async (t) => {
  let closed = 0
  const post = await setup(t, {
    provider: async (platform) => ({
      image: 'test',
      link: 'test',
      wait: async (notify) => {
        notify({ statusCode: 404 })
        return { ...mockCamp, openId: platform, userSig: 'do-not-send', uin: 'private' }
      },
      close: () => closed++
    })
  })
  const results = await Promise.all(['wechat', 'qq'].map((platform) => post('scan', { platform })))
  assert.deepEqual(
    results.map((r) => r.last.account.camp.openId),
    ['wechat', 'qq']
  )
  for (const { events, text } of results) {
    assert.deepEqual(
      events.map((e) => e.type),
      ['qr', 'scanned', 'login']
    )
    assert.ok(!text.includes('do-not-send') && !text.includes('private'))
  }
  assert.equal(closed, 2)
})
test('stream ends in a redacted report and counts all unlocked weeks', async (t) => {
  const post = await setup(t)
  const result = await post('run', {
    camp: mockCamp,
    options: { sign: true, daily: true, weekly: true }
  })
  assert.ok(!result.text.includes(mockCamp.token))
  assert.equal(result.last.type, 'report')
  const stages = result.events.filter((e) => e.type === 'stage' && e.total)
  assert.deepEqual([...new Set(stages.map((e) => e.phase))], ['sign', 'score', 'welfare', 'weekly'])
  for (const event of stages) assert.ok(event.processed >= 0 && event.processed <= event.total)
  assert.equal(stages.at(-1).processed, 4)
  assert.equal(stages.at(-1).total, 4)
  const r = result.last.report
  assert.equal(r.signed, true)
  assert.equal(r.points, 100)
  assert.equal(r.pending, 2)
  assert.equal(r.rows.find((t) => t.taskId === 28).status, 'skip')
  assert.ok(!r.rows.some((t) => t.group === '第7周'))
  assert.ok(r.rows.some((t) => t.group === '第9周'))
  assert.equal(r.rows.find((t) => t.taskId === 88).status, 'skip')
})
test('authorization failure never starts tasks and never echoes upstream error text', async (t) => {
  const api = fakeApi()
  api.check_login_state = async () => ({ returnCode: -30003, returnMsg: mockCamp.token })
  const post = await setup(t, { run: (...args) => execute(...args, api) })
  const { text, last } = await post('run', { camp: mockCamp, options: { sign: true } })
  assert.equal(last.expired, true)
  assert.ok(!text.includes(mockCamp.token))
})
test('final score check catches stale completion', async () => {
  const api = fakeApi()
  let checks = 0
  api.get_score_tasklist = async () => ({
    returnCode: 0,
    data: {
      taskList: [
        { taskId: 28, detailDesc: '测试', status: ++checks < 3 ? 2 : 0, process: 0, require: 3 }
      ]
    }
  })
  const { details } = await execute(mockCamp, { daily: true, refresh: false }, () => {}, undefined, api)
  assert.equal(checks, 3)
  assert.equal(details.rows[0].status, 'pending')
  assert.equal(details.rows[0].progress, '0/3')
  assert.deepEqual(details.errors, [])
})
test('one failing task group does not discard the sign-in result', async () => {
  const api = fakeApi()
  api.get_season_pass_task = async () => {
    throw Error(mockCamp.token)
  }
  const { details } = await execute(mockCamp, { sign: true, weekly: true }, () => {}, undefined, api)
  assert.equal(details.signed, true)
  assert.equal(details.errors.length, 1)
  assert.ok(!JSON.stringify(details).includes(mockCamp.token))
})

test('welfare refresh adds the next batch without resetting processed count', async () => {
  const api = fakeApi()
  let count = 0
  api.refresh_welfare_task = async () =>
    ++count === 1 ? api.get_welfare_tasklist() : { returnCode: -76504 }
  const events = []
  await runDailyTasks(api, '9', { allowRefresh: true, onProgress: (e) => events.push(e) })
  const rounds = events.filter((e) => e.phase === 'welfare' && e.total)
  assert.ok(rounds.some((e) => e.processed === 1 && e.total === 2))
  assert.equal(rounds.at(-1).processed, 2)
  assert.equal(rounds.at(-1).total, 2)
})
test('weekly delayed verification emits the actual wait time and excludes locked weeks', async () => {
  const api = fakeApi()
  const weekly = api.get_season_pass_task
  api.get_season_pass_task = async () => {
    const result = await weekly()
    result.data.weekList[0].taskList[1].status = 0
    return result
  }
  api.read_wallpaper_home = async () => true
  const events = []
  await runWeeklyTasks(api, '9', { verifyDelays: [10], onProgress: (e) => events.push(e) })
  assert.equal(events.find((e) => e.waitMs).waitMs, 10)
  assert.equal(events.at(-1).waitMs, undefined)
  assert.equal(events.at(-1).processed, 4)
  assert.equal(events.at(-1).total, 4)
})

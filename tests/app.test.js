import test from 'node:test'
import assert from 'node:assert/strict'
import { runDailyTasks, runWeeklyTasks } from '../utils/dailyTask.js'
import { execute } from '../web/tasks.js'
import { parseAccount, runTasks } from '../web/client.js'
import { request } from '../utils/request.js'
import { mockCamp, fakeApi, runMock } from './fixture.js'

const run = (camp, options, update = () => {}, runner = runMock) =>
  runTasks(camp, options, new AbortController().signal, update, runner)

test('imports only required fields, handles plugin JSON and rejects invalid data', async () => {
  const source = { ...mockCamp, userId: 100, userSig: 'private', userName: '测试' }
  const json = JSON.stringify(source)
  const expected = { camp: mockCamp, name: '测试', platform: 'import' }
  assert.deepEqual(parseAccount(json), expected)
  assert.deepEqual(parseAccount('```json\n' + json + '\n```'), expected)
  assert.deepEqual(parseAccount(JSON.stringify({ camp: source })), expected)
  for (const data of [
    '',
    '{}',
    'x',
    ' '.repeat(16385),
    JSON.stringify({ ...source, token: 'a b' }),
    JSON.stringify({ ...source, userId: 1e20 })
  ])
    assert.equal(parseAccount(data), null)
  assert.equal((await run({ ...mockCamp, token: '' }, { sign: true })).expired, true)
  assert.equal((await run(mockCamp, { sign: 'true' })).type, 'error')
})

test('restricts browser destinations, credentials and redirects', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('{}'))
  await assert.rejects(request('https://formal.api.gp.qq.com.evil.invalid/'))
  assert.equal(fetch.mock.callCount(), 0)
  await request('https://formal.api.gp.qq.com/search/getresultbytypev2', { method: 'POST' })
  const [, opts] = fetch.mock.calls[0].arguments
  assert.equal(opts.credentials, 'omit')
  assert.equal(opts.redirect, 'error')
  assert.equal(opts.cache, 'no-store')
  assert.equal(opts.referrerPolicy, 'no-referrer')
})

test('cancellation prevents starting or saving a task run', async () => {
  const controller = new AbortController()
  const abort = () => controller.abort()
  const runner = async () => {
    abort()
    return { info: {}, details: {} }
  }
  await assert.rejects(
    runTasks(mockCamp, { sign: true }, controller.signal, () => {}, runner),
    { name: 'AbortError' }
  )
  await assert.rejects(
    runTasks(mockCamp, { sign: true }, controller.signal, () => assert.fail()),
    { name: 'AbortError' }
  )
})

test('local progress ends in a redacted report and counts all unlocked weeks', async () => {
  const events = []
  const result = await run(mockCamp, { sign: true, daily: true, weekly: true }, (event) =>
    events.push(event)
  )
  assert.ok(!JSON.stringify({ events, result }).includes(mockCamp.token))
  assert.equal(result.type, 'report')
  const stages = events.filter((e) => e.total)
  assert.deepEqual([...new Set(stages.map((e) => e.phase))], ['sign', 'score', 'welfare', 'weekly'])
  for (const event of stages) assert.ok(event.processed >= 0 && event.processed <= event.total)
  assert.equal(stages.at(-1).processed, 4)
  assert.equal(stages.at(-1).total, 4)
  const r = result.report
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
  const last = await run(mockCamp, { sign: true }, undefined, (...args) => execute(...args, api))
  assert.equal(last.expired, true)
  assert.ok(!JSON.stringify(last).includes(mockCamp.token))
})
test('subway loot is marked for manual completion on the web', async () => {
  const api = fakeApi()
  api.get_season_pass_task = async () => ({
    returnCode: 0,
    data: {
      weekList: [
        {
          weekNo: 2,
          isOpen: 1,
          taskList: [{ id: 42, desc: '查看地铁战利品', status: 0, progress: 0, maxProgress: 1 }]
        }
      ]
    }
  })
  const result = await execute(mockCamp, { weekly: true }, () => {}, undefined, api)
  assert.equal(result.details.rows[0].status, 'skip')
  assert.match(result.details.rows[0].note, /App/)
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

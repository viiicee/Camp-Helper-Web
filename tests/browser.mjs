// Local-only integration test. No requests go to the live camp service.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createApp } from '../server/app.js'
import { launchBrowser } from '../server/scan.js'
import { execute } from '../server/tasks.js'
import { fakeApi, runMock, mockCamp } from './fixture.js'

let authorize
let runs = 0
const pause = Promise.withResolvers()
const app = createApp({
  provider: async (platform, signal) => ({
    image: '/brand.svg',
    wait: () =>
      new Promise((resolve, reject) => {
        authorize = () => resolve({ ...mockCamp, nickname: '本地测试' })
        signal.addEventListener('abort', reject, { once: true })
      })
  }),
  run: (...args) => {
    runs++
    if (runs !== 1) return runMock(...args)
    const api = fakeApi()
    const weekly = api.get_season_pass_task
    api.get_season_pass_task = async () => {
      const result = await weekly()
      result.data.weekList[1].taskList.push({
        id: 73,
        desc: '累计 3 天在营地观看战绩复盘',
        progress: 1,
        maxProgress: 3,
        status: 0
      })
      return result
    }
    api.get_replay_data = async () => {
      await pause.promise
      return { returnCode: 0 }
    }
    return execute(...args, api)
  }
})
const server = app.listen(0, '127.0.0.1')
await once(server, 'listening')
let browser
try {
  browser = await launchBrowser()
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.name))
  const url = 'http://127.0.0.1:' + server.address().port
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(url)
  await page.waitForSelector('.qr img')
  await page.click('.panel .line button')
  await page.waitForSelector('dialog[open]')
  await page.click('dialog .primary')
  authorize()
  await page.waitForFunction(() => document.querySelector('.now')?.textContent.includes('战绩复盘'))
  assert.deepEqual(await page.$$eval('.meter progress', (nodes) => nodes.map((n) => [n.value, n.max])), [
    [1, 1],
    [2, 2],
    [1, 1],
    [3, 5]
  ])
  assert.equal(await page.$eval('.execution b', (e) => e.textContent), '7')
  if (process.env.PREVIEW) await page.screenshot({ path: '.work/progress.png', fullPage: true })
  pause.resolve()
  await page.waitForSelector('.report')
  assert.equal(await page.$('.execution'), null)
  assert.equal(runs, 1)
  assert.ok((await page.$eval('.claim', (e) => e.innerText)).includes('100 积分'))
  if (process.env.PREVIEW) await page.screenshot({ path: '.work/report.png', fullPage: true })
  const storage = () =>
    page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const r = indexedDB.open('camp-helper')
        r.onsuccess = () => resolve(r.result)
        r.onerror = reject
      })
      const item = await new Promise((resolve) => {
        const r = db.transaction('vault').objectStore('vault').get('current')
        r.onsuccess = () => resolve(r.result)
      })
      db.close()
      return [
        document.cookie,
        localStorage.length,
        sessionStorage.length,
        item?.key.extractable ?? null,
        Object.keys(item || {})
          .sort()
          .join(','),
        item?.cipher instanceof ArrayBuffer
      ]
    })
  assert.deepEqual(await storage(), ['', 0, 0, false, 'cipher,iv,key', true])
  await page.reload()
  await page.waitForSelector('.report')
  assert.equal(runs, 1)
  await page.setViewport({ width: 375, height: 812, isMobile: true })
  await page.waitForSelector('.report')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  if (process.env.PREVIEW) await page.screenshot({ path: '.work/report-mobile.png', fullPage: true })
  await page.click('.filters button:nth-child(3)')
  assert.equal((await page.$$('.result')).length, 2)
  const isolated = await browser.createBrowserContext()
  const other = await isolated.newPage()
  await other.goto(url)
  await other.waitForSelector('.qr img')
  assert.equal(await other.$('.report'), null)
  await isolated.close()
  await page.click('.profile button')
  await page.waitForSelector('dialog .danger')
  await page.click('dialog .danger')
  await page.waitForSelector('.qr img')
  assert.deepEqual(await storage(), ['', 0, 0, null, '', false])
  await page.reload()
  await page.waitForSelector('.qr img')
  await page.click('.panel .toggle input')
  authorize()
  await page.waitForSelector('.profile')
  assert.equal(runs, 1)
  await page.click('.panel .actions .primary')
  await page.waitForSelector('.report')
  assert.equal(runs, 2)
  assert.deepEqual(errors, [])
  console.log('通过：扫码回调、设置、自动与手动执行、加密存储、刷新恢复、报告筛选、浏览器隔离及退出清除')
} finally {
  pause.resolve()
  await browser?.close()
  server.close()
  server.closeAllConnections()
}

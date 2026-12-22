// Only the static build is served. All upstream requests are intercepted before transmission.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { preview } from 'vite'
import { unzipSync } from 'fflate'
import puppeteer from 'puppeteer-core'
import { fakeApi, mockCamp } from './fixture.js'

const executablePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  process.env.LOCALAPPDATA + '/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].find((path) => path && existsSync(path))

const api = fakeApi()
api.useCamp(mockCamp)
let runs = 0
const pause = Promise.withResolvers()
const errors = []
const base = '/Camp-Helper-Web/'
const server = await preview({
  root: 'web',
  base,
  build: { outDir: '../dist' },
  preview: { port: 0, host: '127.0.0.1' }
})
const url = server.resolvedUrls.local[0]
const extDir = await mkdtemp(join(tmpdir(), 'camp-test-'))
let browser
let wxLogin = false
let allowOrigin = false
const routes = {
  'formal.api.gp.qq.com/search/getresultbytypev2': () => api.check_login_state(),
  'c.gp.qq.com/gp/api/php/act_dailysigninmonthly.php': () => {
    runs++
    return api.get_act_dailysigninmonthly()
  },
  'c.gp.qq.com/gp/api/php/act_getscoretasklist.php': () => api.get_score_tasklist(),
  'c.gp.qq.com/gp/api/php/activity/welfare/tasklist.php': () => api.get_welfare_tasklist(),
  'formal.api.gp.qq.com/game/getseasonpasstask': async () => {
    const result = await api.get_season_pass_task()
    if (runs === 1)
      result.data.weekList[1].taskList.push({
        id: 73,
        desc: '累计 3 天在营地观看战绩复盘',
        progress: 1,
        maxProgress: 3,
        status: 0
      })
    return result
  },
  'c.gp.qq.com/h5/getpubgreplaydata4.php': async () => {
    await pause.promise
    return { returnCode: 0 }
  },
  'formal.api.gp.qq.com/user/getwxsdkticket': () => ({ returnCode: 0, data: 'test-ticket' }),
  'open.weixin.qq.com/connect/sdk/qrconnect': () => ({
    errcode: 0,
    uuid: 'test-code',
    qrcode: {
      qrcodebase64:
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZEAAAAASUVORK5CYII='
    }
  }),
  'long.open.weixin.qq.com/connect/l/qrconnect': () => ({ wx_errcode: 405, wx_code: 'fixture' }),
  'formal.api.gp.qq.com/user/login': (body) => {
    assert.equal(body.get('code'), 'fixture')
    const encrypted = atob(body.get('specialEncodeParam'))
    assert.ok(encrypted.length >= 128 && encrypted.length % 128 === 0)
    wxLogin = true
    return { returnCode: 0, data: { ...mockCamp, userName: '本地测试' } }
  }
}

async function intercept(page) {
  page.on('pageerror', (e) => errors.push(e.name))
  await page.setRequestInterception(true)
  page.on('request', async (req) => {
    const target = new URL(req.url())
    try {
      if (target.protocol === 'data:' || target.protocol === 'chrome-extension:')
        return await req.continue()
      if (req.url().startsWith(url)) {
        assert.equal(req.method(), 'GET')
        assert.ok(!target.pathname.startsWith(base + 'api/'))
        assert.ok(!req.url().includes(mockCamp.token))
        return await req.continue()
      }
      const key = target.host + target.pathname
      assert.equal(target.protocol, 'https:')
      assert.ok(routes[key], key)
      const form = new URLSearchParams(req.postData())
      if (!target.pathname.startsWith('/user/') && target.host.endsWith('.gp.qq.com')) {
        assert.equal(req.method(), 'POST')
        assert.equal(form.get('token'), mockCamp.token)
        assert.equal(form.get('openId'), mockCamp.openId)
        assert.equal(target.search, '')
      }
      const result = await routes[key](form)
      await req.respond({
        status: 200,
        contentType: 'application/json',
        headers: allowOrigin ? { 'Access-Control-Allow-Origin': '*' } : {},
        body: JSON.stringify(result)
      })
    } catch (error) {
      errors.push(error.message)
      if (!req.isInterceptResolutionHandled()) await req.abort()
    }
  })
}

try {
  browser = await puppeteer.launch({
    executablePath,
    headless: true,
    pipe: true,
    enableExtensions: true
  })
  const page = await browser.newPage()
  await intercept(page)
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(url)
  await page.waitForSelector('#account-json')
  await page.click('.panel .line button')
  await page.waitForSelector('dialog[open]')
  await page.click('dialog .primary')
  await page.click('.tabs button:last-child')
  assert.equal(await page.$eval('.extension a', (a) => a.href), url + 'camp-helper-extension.zip')
  await page.click('.tabs button:first-child')
  const testFile = join(extDir, 'test.json')
  await writeFile(testFile, JSON.stringify({ ...mockCamp, userName: '本地测试' }))
  await (await page.$('input[type=file]')).uploadFile(testFile)
  await page.waitForSelector('.selected-file')
  assert.equal(runs, 0)
  await page.click('.import-account .primary')
  await page.waitForSelector('.import-account .issue')
  assert.match(await page.$eval('.issue', (el) => el.textContent), /跨域/)
  assert.equal(runs, 0)
  allowOrigin = true
  await page.click('.import-account .primary')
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
  await intercept(other)
  await other.goto(url)
  await other.waitForSelector('#account-json')
  assert.equal(await other.$('.report'), null)
  await isolated.close()
  await page.click('.profile button')
  await page.waitForSelector('dialog .danger')
  await page.click('dialog .danger')
  await page.waitForSelector('#account-json')
  assert.deepEqual(await storage(), ['', 0, 0, null, '', false])
  await page.reload()
  await page.waitForSelector('#account-json')
  await page.click('.panel .toggle input')
  await page.type('#account-json', JSON.stringify(mockCamp))
  await page.click('.import-account .primary')
  await page.waitForSelector('.profile')
  assert.equal(runs, 1)
  await page.click('.panel .actions .primary')
  await page.waitForSelector('.report')
  assert.equal(runs, 2)
  const folder = join(extDir, 'extension')
  const zip = unzipSync(await readFile('dist/camp-helper-extension.zip'))
  for (const [name, data] of Object.entries(zip)) {
    assert.match(name, /^(assets\/)?[\w.-]+$/)
    const path = join(folder, name)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, data)
  }
  const extension = await browser.installExtension(folder)
  const tab = await browser.newPage()
  await intercept(tab)
  await tab.goto('chrome-extension://' + extension.id + '/index.html')
  await tab.waitForSelector('.report')
  assert.equal(wxLogin, true)
  assert.equal(runs, 3)
  assert.deepEqual(errors, [])
  console.log(
    '通过：子路径静态资源、直连请求、文件和文本导入、微信扩展、自动与手动执行、加密存储、刷新恢复、报告筛选、浏览器隔离及退出清除'
  )
} finally {
  pause.resolve()
  await browser?.close()
  await server.close()
  await rm(extDir, { recursive: true, force: true })
}

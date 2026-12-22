import { existsSync } from 'node:fs'

import puppeteer from 'puppeteer-core'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
import jpeg from 'jpeg-js'
import { createQQLoginSession, waitForQQLogin } from '../utils/qqPageLogin.js'
import { createWxLoginSession, waitForWxLogin } from '../utils/wxQrLogin.js'

export function launchBrowser() {
  const executablePath = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    process.env.LOCALAPPDATA + '/Google/Chrome/Application/chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  ].find((p) => p && existsSync(p))
  if (!executablePath) throw Object.assign(new Error(), { code: 'NO_CHROME' })
  return puppeteer.launch({
    executablePath,
    headless: true,
    args: ['--incognito', '--disable-disk-cache', '--disable-crash-reporter'],
    timeout: 20000
  })
}

export async function getCode(platform, signal) {
  const qq = platform === 'qq'
  const session = qq
    ? await createQQLoginSession({
        launchBrowser: async () => {
          const browser = await launchBrowser()
          if (signal.aborted) await browser.close()
          else
            signal.addEventListener('abort', () => void browser.close().catch(() => {}), { once: true })
          return browser
        }
      })
    : await createWxLoginSession()
  const bytes = qq ? session.qrcodeBuffer : Buffer.from(session.qrcodeBase64, 'base64')
  const png = bytes[0] === 137
  let link = ''
  try {
    const { width, height, data } = png ? PNG.sync.read(bytes) : jpeg.decode(bytes)
    link = jsQR(new Uint8ClampedArray(data), width, height)?.data || ''
  } catch {
    /* 图片仍可直接扫码 */
  }
  return {
    image: 'data:image/' + (png ? 'png' : 'jpeg') + ';base64,' + bytes.toString('base64'),
    link,
    wait: (onStatusChange) =>
      (qq ? waitForQQLogin : waitForWxLogin)(session, { signal, onStatusChange }),
    close: () => session.close?.()
  }
}

export const errors = {
  NO_CHROME: '未检测到 Chrome 或 Edge，请配置 CHROME_PATH',
  QR_EXPIRED: '二维码已过期，请刷新',
  QR_TIMEOUT: '扫码超时，请刷新二维码',
  QR_CANCELED: '已取消授权，请重新扫码',
  CAMP_LOGIN_FAIL: '营地拒绝了本次登录，请重新授权'
}

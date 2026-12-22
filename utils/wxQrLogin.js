import JSEncrypt from 'jsencrypt'
import jsQR from 'jsqr'
import { bytesToHex } from '@noble/hashes/utils.js'
import { request } from './request.js'

const APPID_WX = 'wxb7659468ecf2f4ce'
const CAMP_BASE = 'https://formal.api.gp.qq.com'
const WX_QR_URL = 'https://open.weixin.qq.com/connect/sdk/qrconnect'
const WX_POLL_URL = 'https://long.open.weixin.qq.com/connect/l/qrconnect'
const DEFAULT_PUBLIC_KEY =
  'MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQC0h62mV/zjJtFsNdfFNlxksfUOpjDI2KCcBrPiA8T7szABT4InLDTrdXAW84QyGNiazB0i7pgPCNGSAYbiJrCRutZ5jQsVS0Wg/RnXfwVQDJcAHJDjP5IXyroeLX7NUxDai8nPcpfRsvq6sneobyPexZSH0TlVSnecsJZTj5wu/wIDAQAB'

// The SDK's device JSON contains ASCII fields only. Each block uses the
// camp service's existing 1024-bit RSA PKCS#1 v1.5 public key.
function buildSpecialEncodeParam() {
  const timestamp = Date.now()
  const deviceId = crypto.randomUUID().replace(/-/g, '')
  const payload = {
    timestamp,
    nonce: `:${crypto.randomUUID().replace(/-/g, '')}:${timestamp}`,
    cDeviceId: deviceId,
    deviceid: deviceId,
    cDeviceImei: deviceId.slice(0, 15),
    cDeviceMac: '02:00:00:00:00:00',
    cDevicePPI: 480,
    cDeviceScreenWidth: 1080,
    cDeviceScreenHeight: 2400,
    cDeviceBrand: 'OnePlus',
    cDeviceModel: 'PHK110',
    cDeviceMem: 12 * 1024 * 1024 * 1024,
    cDeviceCPU: 'SM8650',
    cSystemVersionCode: '34',
    cDeviceNet: 'WIFI',
    cDeviceSP: 'China Mobile',
    cDeviceOaid: deviceId,
    deviceLevel: 3,
    px: 0,
    py: 0,
    wifi_ssid: 'unknown',
    wifi_mac: '02:00:00:00:00:00'
  }
  const rsa = new JSEncrypt()
  rsa.setPublicKey(DEFAULT_PUBLIC_KEY)
  const text = JSON.stringify(payload)
  let encrypted = ''
  for (let i = 0; i < text.length; i += 117) {
    const block = rsa.encrypt(text.slice(i, i + 117))
    if (!block) throw new Error('登录参数生成失败')
    encrypted += atob(block).padStart(128, '\0')
  }
  return btoa(encrypted)
}

async function createQr(signal) {
  const ticket = await (await request(CAMP_BASE + '/user/getwxsdkticket', { signal })).json()
  if (ticket.returnCode !== 0 || !ticket.data) throw new Error('获取登录票据失败')
  const ms = String(Date.now())
  const raw = `appid=${APPID_WX}&noncestr=${ms}&sdk_ticket=${ticket.data}&timestamp=${ms}`
  const signature = bytesToHex(
    new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(raw)))
  )
  const url = new URL(WX_QR_URL)
  url.search = new URLSearchParams({
    appid: APPID_WX,
    noncestr: ms,
    timestamp: ms,
    scope: 'snsapi_userinfo',
    signature
  })
  const qr = await (await request(url, { signal })).json()
  if (qr.errcode !== 0 || !qr.qrcode?.qrcodebase64 || !qr.uuid) throw new Error('获取二维码失败')
  const data = qr.qrcode.qrcodebase64
  const image = 'data:image/' + (data.startsWith('iVBOR') ? 'png' : 'jpeg') + ';base64,' + data
  return { uuid: qr.uuid, image }
}

async function readLink(image) {
  try {
    const img = new Image()
    img.src = image
    await img.decode()
    const canvas = document.createElement('canvas')
    const w = (canvas.width = img.naturalWidth)
    const h = (canvas.height = img.naturalHeight)
    const context = canvas.getContext('2d')
    context.drawImage(img, 0, 0)
    return jsQR(context.getImageData(0, 0, w, h).data, w, h)?.data || ''
  } catch {
    return ''
  }
}

async function campLoginWithWxCode(authCode, signal) {
  const form = new URLSearchParams({
    loginType: 'wx',
    code: authCode,
    autoLogin: '1',
    lastLoginTime: '0',
    lastGetRemarkTime: '0',
    appId: '1105412664',
    cClientVersionCode: '2102091536',
    cClientVersionName: '3.38.3.1625',
    cCurrentGameId: '20004',
    cGameId: '20004',
    cSystem: 'android',
    cSystemVersionCode: '34',
    cSystemVersionName: '14',
    cRand: String(Date.now()),
    cChannelId: '10003391',
    cIsArm64: 'true',
    cSupportArm64: 'true',
    cGzip: '1',
    specialEncodeParam: buildSpecialEncodeParam()
  })
  const response = await request(CAMP_BASE + '/user/login', {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Client-Proto': 'https',
      NOENCRYPT: '1'
    },
    body: form.toString()
  })
  const login = await response.json()
  if ((login.returnCode ?? login.result) !== 0 || !login.data?.token)
    throw new Error('营地拒绝了本次登录，请重新授权')
  const d = login.data
  return {
    userId: String(d.userId ?? ''),
    token: d.token,
    openId: String(d.appOpenid || d.openId || d.uin || ''),
    gameOpenId: String(d.gameOpenId || d.openId || d.uin || d.appOpenid || ''),
    nickname: d.nickname || d.userName
  }
}

export async function scanWechat(parent, update) {
  const signal = AbortSignal.any([parent, AbortSignal.timeout(185000)])
  const { uuid, image } = await createQr(signal)
  const link = await readLink(image)
  signal.throwIfAborted()
  update({ image, link })
  const url = new URL(WX_POLL_URL)
  url.search = new URLSearchParams({ f: 'json', uuid })
  while (true) {
    signal.throwIfAborted()
    let result
    try {
      result = await (await request(url, { signal, timeout: 30000 })).json()
    } catch (error) {
      signal.throwIfAborted()
      if (error.name !== 'TimeoutError') throw error
      continue
    }
    const status = result.wx_errcode ?? result.errcode
    const code = result.wx_code ?? result.code
    if (status === 405 && code) return campLoginWithWxCode(code, signal)
    if (status === 404) update({ scanned: true })
    if (status === 403 || status === 402 || status === 500)
      throw Object.assign(new Error('扫码结束'), { status })
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }
}

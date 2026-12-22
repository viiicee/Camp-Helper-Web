import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowClockwise,
  CheckCircle,
  CircleNotch,
  DownloadSimple,
  FileArrowUp,
  LinkSimple,
  QrCode,
  SlidersHorizontal,
  WarningCircle
} from '@phosphor-icons/react'
import wxIcon from 'simple-icons/icons/wechat.svg'
import { accountFrom, parseAccount, verifyAccount } from './client.js'

const extension = location.protocol === 'chrome-extension:'

function ImportAccount({ onLogin }) {
  const input = useRef()
  const file = useRef()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [selected, setSelected] = useState(null)
  const controller = useRef()
  useEffect(() => () => controller.current?.abort(), [])

  async function submit() {
    if (pending) return
    const controllerNow = new AbortController()
    controller.current = controllerNow
    const { signal } = controllerNow
    setPending(true)
    setError('')
    try {
      if (selected?.size > 16384) return setError('请使用不超过 16 KB 的个人授权文件。')
      const account = parseAccount(selected ? await selected.text() : input.current.value)
      signal.throwIfAborted()
      if (!account) return setError('格式有误，请检查 JSON 中的 userId、openId 和 token。')
      const message = await verifyAccount(account, signal)
      if (message) return setError(message)
      input.current.value = ''
      onLogin(account)
    } catch {
      if (!signal.aborted) setError('无法验证授权，请检查网络或浏览器跨域限制。')
    } finally {
      if (!signal.aborted) setPending(false)
    }
  }

  return (
    <div className="import-account">
      <label htmlFor="account-json">营地授权 JSON</label>
      <p className="muted">支持微信和 QQ 账号。仅导入你本人的授权，验证时浏览器会直连和平营地。</p>
      <div className="input-row">
        <input
          id="account-json"
          type="password"
          autoComplete="off"
          ref={input}
          disabled={pending}
          placeholder={selected ? '已选择授权文件' : '粘贴 JSON 或选择文件'}
          maxLength={16384}
          onInput={() => {
            setSelected(null)
            setError('')
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit()
          }}
        />
        <input
          type="file"
          accept=".json,application/json"
          hidden
          ref={file}
          onChange={(e) => {
            const target = e.currentTarget
            if (target.files.length) {
              setSelected(target.files[0])
              setError('')
              input.current.value = ''
            }
            target.value = ''
          }}
        />
        <button
          className="link"
          disabled={pending}
          aria-label="选择 JSON 文件"
          title="选择 JSON 文件"
          onClick={() => file.current.click()}
        >
          <FileArrowUp size={22} /> 选文件
        </button>
      </div>
      {selected && <p className="muted selected-file">{selected.name}</p>}
      {error && (
        <p className="issue" role="alert">
          {error}
        </p>
      )}
      <button disabled={pending} className="primary" onClick={submit}>
        {pending ? (
          <>
            <CircleNotch className="spin" /> 正在验证
          </>
        ) : (
          '验证并登录'
        )}
      </button>
    </div>
  )
}

function ExtensionDownload() {
  return (
    <div className="extension">
      <p>微信扫码接口限制网页跨域访问。可用桌面版 Chrome 或 Edge 在本机扩展中扫码并执行任务。</p>
      <ol>
        <li>下载并解压扩展包。</li>
        <li>在浏览器的扩展管理页开启开发者模式，选择「加载已解压的扩展程序」。</li>
        <li>选中解压目录，点击工具栏里的助手图标。</li>
      </ol>
      <a className="primary" href="./camp-helper-extension.zip" download>
        <DownloadSimple size={19} />
        下载浏览器扩展
      </a>
    </div>
  )
}

function Wechat({ onLogin }) {
  const [nonce, bump] = useState(0)
  const [qr, setQR] = useState({})
  const [copied, setCopied] = useState('')
  useEffect(() => {
    const ctl = new AbortController()
    const { signal } = ctl
    setQR({})
    setCopied('')
    async function scan() {
      const { scanWechat } = await import('../utils/wxQrLogin.js')
      signal.throwIfAborted()
      const result = await scanWechat(signal, (event) => {
        if (!signal.aborted) setQR((prev) => ({ ...prev, ...event }))
      })
      signal.throwIfAborted()
      const account = accountFrom(result, 'wechat')
      if (!account) throw new Error()
      onLogin(account)
    }
    scan().catch((error) => {
      if (signal.aborted) return
      const reason = { 402: '二维码已过期', 403: '已取消授权', 500: '微信登录服务异常' }
      setQR({
        error:
          reason[error.status] ||
          (error.name === 'TimeoutError' ? '扫码超时，请刷新' : '微信登录失败，请检查网络和扩展权限')
      })
    })
    return () => ctl.abort()
  }, [nonce])
  async function copy() {
    try {
      await navigator.clipboard.writeText(qr.link)
      setCopied('已复制，请勿转发')
    } catch {
      setCopied('复制失败，请直接扫码')
    }
  }
  return (
    <div className="qr-area" aria-live="polite">
      <div className="qr">
        {qr.error ? (
          <>
            <WarningCircle className="warn" size={30} />
            <p>{qr.error}</p>
          </>
        ) : qr.scanned ? (
          <>
            <CheckCircle weight="fill" size={40} color="#09ae6d" />
            扫码成功
          </>
        ) : qr.image ? (
          <img alt="微信登录二维码" src={qr.image} />
        ) : (
          <>
            <CircleNotch className="spin" size={32} />
            正在获取二维码
          </>
        )}
      </div>
      <div className="instruction">
        <QrCode weight="bold" />
        {qr.scanned ? '请在手机上确认登录' : '使用微信扫一扫登录和平营地'}
      </div>
      <div className="qr-actions">
        <button className="link" onClick={() => bump((n) => n + 1)}>
          <ArrowClockwise />
          刷新二维码
        </button>
        {qr.link && !qr.scanned && (
          <button className="link" onClick={copy}>
            <LinkSimple />
            {copied || '复制扫码链接'}
          </button>
        )}
      </div>
    </div>
  )
}

export function Login({ onLogin, settings, children }) {
  const [scan, setScan] = useState(extension)
  return (
    <>
      <div className="line">
        <h2>登录和平营地</h2>
        <button className="link" onClick={settings}>
          <SlidersHorizontal />
          任务设置
        </button>
      </div>
      <div className="tabs">
        <button aria-pressed={!scan} onClick={() => setScan(false)}>
          <FileArrowUp size={21} />
          本地导入
        </button>
        <button aria-pressed={scan} onClick={() => setScan(true)}>
          <img className="wechat" src={wxIcon} alt="" />
          微信扫码
        </button>
      </div>
      {!scan ? (
        <ImportAccount onLogin={onLogin} />
      ) : extension ? (
        <Wechat onLogin={onLogin} />
      ) : (
        <ExtensionDownload />
      )}
      {(!scan || extension) && children}
    </>
  )
}

import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowClockwise,
  ArrowRight,
  CheckCircle,
  CircleNotch,
  ClipboardText,
  LinkSimple,
  Parachute,
  Question,
  QrCode,
  ShieldCheck,
  SignOut,
  SlidersHorizontal,
  WarningCircle,
  X
} from '@phosphor-icons/react'
import wxIcon from 'simple-icons/icons/wechat.svg'
import qqIcon from 'simple-icons/icons/qq.svg'
import { Progress, nextProgress } from './progress.jsx'
import { Report } from './report.jsx'
import { loadLocal, saveLocal, clearLocal } from './vault.js'
import { stream } from './stream.js'
import './style.css'

const defaults = {
  auto: true,
  sign: true,
  daily: true,
  weekly: true,
  interactions: false,
  refresh: false
}
const choices = [
  ['sign', '每日签到', '已签到时会直接跳过'],
  ['daily', '营地与福利任务', '执行可用任务，领取营地奖励和活跃度礼包'],
  ['weekly', '手册周任务', '核对所有已开放周次，积分由你手动领取'],
  ['interactions', '互动任务', '允许点赞、分享回调、充能及开启对局工具。点赞会保留'],
  ['refresh', '刷新福利任务', '消耗可用刷新次数，替换当前福利任务']
]
const platforms = { wechat: '微信', qq: 'QQ' }
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('camp-helper') : null
function Toggle({ checked, change, children, disabled = false }) {
  return (
    <label className="toggle">
      <span>{children}</span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => change(e.target.checked)}
      />
    </label>
  )
}
function Modal({ close, title, children }) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="inner">
        <div className="line">
          <h2>{title}</h2>
          <button className="icon" aria-label="关闭" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
function Settings({ options, save, close }) {
  const [opts, set] = useState(options)
  const valid = opts.sign || opts.daily || opts.weekly
  return (
    <Modal title="任务设置" close={close}>
      {choices.map(([id, name, note]) => (
        <Toggle
          key={id}
          checked={opts[id]}
          disabled={
            (id === 'refresh' && !opts.daily) || (id === 'interactions' && !opts.daily && !opts.weekly)
          }
          change={(v) => set({ ...opts, [id]: v })}
        >
          {name}
          <small>{note}</small>
        </Toggle>
      ))}
      <button className="primary" disabled={!valid} onClick={() => save(opts)}>
        {valid ? '保存设置' : '请至少选择一组任务'}
      </button>
    </Modal>
  )
}
function Help({ close }) {
  return (
    <Modal title="使用与隐私" close={close}>
      <div className="help">
        <h3>如何执行任务？</h3>
        <p>
          选择微信或
          QQ，用已绑定游戏角色的账号扫码。默认授权后自动执行一次，关闭此选项可改为手动执行。任务运行期间请保持页面打开。
        </p>
        <h3>哪些操作会影响账号？</h3>
        <p>
          默认签到、执行营地及手册任务并领取营地奖励。部分任务会发送浏览或观看统计。互动和福利刷新需自行开启。手册积分请在
          App 领取。
        </p>
        <h3>数据保存在哪里？</h3>
        <p>
          登录凭证、设置和最近一次报告加密保存在此浏览器。扫码和执行时本站服务会临时处理凭证并访问营地接口，不建立账号库。请仅使用可信站点。
        </p>
        <p>
          共用设备请在使用后选择「退出并清除」。导出到设备的报告需自行删除。此工具为非官方开源项目，使用前请确认符合平台规则。
        </p>
      </div>
      <button className="primary" onClick={close}>
        我知道了
      </button>
    </Modal>
  )
}

function Login({ onLogin, options, setOptions, settings }) {
  const [platform, choose] = useState('wechat')
  const [nonce, bump] = useState(0)
  const [qr, setQR] = useState({})
  const [copied, setCopied] = useState('')
  useEffect(() => {
    const ctl = new AbortController()
    setQR({})
    setCopied('')
    stream('scan', { platform }, ctl.signal, (event) => {
      if (!ctl.signal.aborted) setQR((prev) => ({ ...prev, ...event }))
    })
      .then((event) => {
        if (ctl.signal.aborted) return
        if (event.type === 'login') onLogin(event.account)
        else setQR({ error: event.message })
      })
      .catch(() => {
        if (!ctl.signal.aborted) setQR({ error: '连接中断，请刷新二维码' })
      })
    return () => ctl.abort()
  }, [platform, nonce])
  const refresh = () => bump((n) => n + 1)
  const scanned = qr.type === 'scanned'
  async function copy() {
    try {
      await navigator.clipboard.writeText(qr.link)
      setCopied('已复制，请勿转发')
    } catch {
      setCopied('复制失败，请直接扫码')
    }
  }
  return (
    <>
      <div className="line">
        <h2>扫码登录</h2>
        <button className="link" onClick={settings}>
          <SlidersHorizontal />
          任务设置
        </button>
      </div>
      <div className="tabs">
        {Object.entries(platforms).map(([key, label]) => (
          <button key={key} aria-pressed={key === platform} onClick={() => choose(key)}>
            <img className={key} src={key === 'wechat' ? wxIcon : qqIcon} alt="" />
            {label}
          </button>
        ))}
      </div>
      <div className="qr-area" aria-live="polite">
        <div className="qr">
          {qr.error ? (
            <>
              <WarningCircle className="warn" size={30} />
              <p>{qr.error}</p>
              <button className="link" onClick={refresh}>
                重新获取
              </button>
            </>
          ) : scanned ? (
            <>
              <CheckCircle weight="fill" size={40} color="#09ae6d" />
              扫码成功
            </>
          ) : qr.image ? (
            <img alt={platforms[platform] + '登录二维码'} src={qr.image} />
          ) : (
            <>
              <CircleNotch className="spin" size={32} />
              正在获取二维码
            </>
          )}
        </div>
        <div className="instruction">
          <QrCode weight="bold" />
          {scanned ? '请在手机上确认登录' : '使用' + platforms[platform] + '扫一扫登录和平营地'}
        </div>
        <div className="qr-actions">
          <button className="link" onClick={refresh}>
            <ArrowClockwise />
            刷新二维码
          </button>
          {qr.link && !scanned && (
            <button className="link" onClick={copy}>
              <LinkSimple />
              {copied || '复制扫码链接'}
            </button>
          )}
        </div>
      </div>
      <Toggle checked={options.auto} change={(auto) => setOptions({ ...options, auto })}>
        登录后自动执行任务
      </Toggle>
    </>
  )
}

function App() {
  const [ready, setReady] = useState(false)
  const [account, setAccount] = useState(null)
  const [options, setOptions] = useState(defaults)
  const [report, setReport] = useState(null)
  const [stage, setStage] = useState('')
  const [error, setError] = useState('')
  const [storage, setStorage] = useState('')
  const [modal, setModal] = useState('')
  const [expired, setExpired] = useState(false)
  const current = useRef()
  current.current = { options, modal }
  const active = useRef(null)
  const busy = useRef(false)
  useEffect(() => {
    let alive = true
    function reset() {
      active.current?.abort()
      location.reload()
    }
    channel?.addEventListener('message', reset)
    loadLocal()
      .then((data) => {
        if (!alive || !data) return
        setAccount(data.account)
        setOptions({ ...defaults, ...data.options })
        setReport(data.report)
      })
      .catch(() => setStorage('无法读取本机数据，请重新登录。'))
      .finally(() => {
        if (alive) setReady(true)
      })
    return () => {
      alive = false
      active.current?.abort()
      channel?.removeEventListener('message', reset)
    }
  }, [])
  async function exclusive(action) {
    if (busy.current) return
    busy.current = true
    try {
      if (navigator.locks)
        await navigator.locks.request('camp-helper-write', { ifAvailable: true }, async (lock) => {
          if (!lock) {
            setError('其他标签页正在操作，请稍后再试')
            return
          }
          await action()
        })
      else await action()
    } finally {
      busy.current = false
    }
  }
  async function persist(user, opts, latest) {
    try {
      await saveLocal({ account: user, options: opts, report: latest })
      setStorage('')
      channel?.postMessage('changed')
    } catch {
      setStorage('本机保存失败，当前更改仅在本页有效。请检查浏览器存储权限。')
    }
  }
  async function run(user, opts) {
    const ctl = new AbortController()
    active.current = ctl
    setStage({ stage: '正在准备任务', started: Date.now(), counts: {} })
    setError('')
    try {
      const event = await stream('run', { camp: user.camp, options: opts }, ctl.signal, (e) => {
        if (e.type === 'stage') setStage((previous) => nextProgress(previous, e))
      })
      if (event.type === 'error') {
        setError(event.message)
        setExpired(!!event.expired)
        return
      }
      setReport(event.report)
      await persist(user, opts, event.report)
    } catch {
      setError('连接中断，未收到完整报告，请稍后再试。')
    } finally {
      active.current = null
      setStage('')
    }
  }
  function login(user) {
    const { options: opts, modal: open } = current.current
    exclusive(async () => {
      setModal('')
      setError('')
      setAccount(user)
      setReport(null)
      await persist(user, opts, null)
      if (opts.auto && !open) await run(user, opts)
    })
  }
  async function exit() {
    await exclusive(async () => {
      try {
        await clearLocal()
        channel?.postMessage('cleared')
      } catch {
        setAccount(null)
        setReport(null)
        setOptions(defaults)
        setError('')
        setStorage('已退出当前页面。浏览器拒绝清除本机数据，请在设置中删除本站数据。')
        setModal('')
        return
      }
      setAccount(null)
      setReport(null)
      setOptions(defaults)
      setModal('')
      setStorage('')
      setExpired(false)
      setError('')
    })
  }
  const close = () => setModal('')
  const settings = () => setModal('settings')
  const wide = !!(account && report && !stage)
  return (
    <>
      <header>
        <div className="brand">
          <Parachute weight="fill" size={34} />
          和平营地助手
        </div>
        <button className="help-button" onClick={() => setModal('help')}>
          <Question size={19} />
          使用说明
        </button>
      </header>
      <main className={wide ? 'expanded' : ''}>
        <div className="intro">
          <h1>营地日常，一键执行</h1>
          <p>
            {['每日签到', '营地福利', '手册周任务'].map((item) => (
              <span key={item}>
                <CheckCircle weight="fill" />
                {item}
              </span>
            ))}
          </p>
        </div>
        <div className="panel">
          {storage && (
            <p className="issue" role="alert">
              {storage}
            </p>
          )}
          {error && (
            <p className="issue" role="alert">
              {error}
            </p>
          )}
          {!ready ? (
            <div className="waiting">
              <CircleNotch className="spin" />
              正在读取本地数据
            </div>
          ) : !account ? (
            <Login onLogin={login} options={options} setOptions={setOptions} settings={settings} />
          ) : (
            <>
              <div className="line profile">
                <div>
                  <img
                    className={account.platform}
                    alt=""
                    src={account.platform === 'wechat' ? wxIcon : qqIcon}
                  />
                  <strong>{account.name}</strong>
                </div>
                <button className="link" disabled={!!stage} onClick={() => setModal('clear')}>
                  <SignOut />
                  退出并清除
                </button>
              </div>
              {stage ? (
                <Progress value={stage} options={options} />
              ) : (
                <>
                  {report ? (
                    <Report report={report} key={report.finished} />
                  ) : (
                    <div className="waiting">
                      <ClipboardText size={46} weight="duotone" />
                      <h2>{expired ? '登录已失效' : '准备就绪'}</h2>
                      <p>
                        {choices
                          .slice(0, 3)
                          .filter(([key]) => options[key])
                          .map(([, title]) => title)
                          .join(' · ')}
                      </p>
                    </div>
                  )}
                  <div className="actions">
                    <button onClick={settings} className="link">
                      <SlidersHorizontal />
                      任务设置
                    </button>
                    <button
                      className="primary"
                      onClick={() =>
                        expired ? setModal('clear') : exclusive(() => run(account, options))
                      }
                    >
                      {expired ? '重新登录' : report ? '再次执行' : '执行任务'}
                      <ArrowRight weight="bold" />
                    </button>
                  </div>
                </>
              )}
            </>
          )}
          <button className="privacy" onClick={() => setModal('help')}>
            <ShieldCheck weight="duotone" />
            登录凭证和报告仅保存在此浏览器
          </button>
        </div>
      </main>
      {modal === 'help' && <Help close={close} />}
      {modal === 'settings' && (
        <Settings
          options={options}
          close={close}
          save={(opts) => {
            setOptions(opts)
            close()
            if (account) exclusive(() => persist(account, opts, report))
          }}
        />
      )}
      {modal === 'clear' && (
        <Modal title="退出并清除数据？" close={close}>
          <div className="help">
            <p>将删除此浏览器保存的营地登录凭证、任务设置和执行报告。已领取的奖励不受影响。</p>
          </div>
          <div className="actions">
            <button className="link" onClick={close}>
              取消
            </button>
            <button className="primary danger" onClick={exit}>
              确认退出
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
createRoot(document.getElementById('root')).render(<App />)

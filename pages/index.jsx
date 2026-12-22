import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeft,
  ArrowUpRight,
  CheckCircle,
  GithubLogo,
  Parachute,
  Play,
  Monitor,
  ShieldCheck
} from '@phosphor-icons/react'
import { Progress, nextProgress } from '../web/progress.jsx'
import { Report } from '../web/report.jsx'
import '../web/style.css'
import './pages.css'

const repo = 'https://github.com/viiicee/Camp-Helper-Web'
const options = { sign: true, daily: true, weekly: true }
const groups = [
  ['sign', [{ group: '签到', name: '每日签到', status: 'done', note: '签到成功' }]],
  [
    'score',
    [
      { group: '营地', name: '浏览资讯 5 分钟', status: 'done', progress: '5/5' },
      {
        group: '营地',
        name: '为资讯点赞 3 次',
        status: 'skip',
        progress: '0/3',
        note: '未开启互动任务'
      },
      {
        group: '营地',
        name: '本日通过营地启动游戏',
        status: 'pending',
        progress: '0/1',
        note: '需在手机上启动游戏'
      }
    ]
  ],
  [
    'welfare',
    [
      { group: '福利', name: '浏览攻略专区', status: 'done', progress: '1/1' },
      { group: '福利', name: '观看战绩复盘', status: 'done', progress: '1/1' }
    ]
  ],
  [
    'weekly',
    [
      { group: '第1周', name: '查看和平壁纸库', status: 'waitClaim', progress: '1/1' },
      { group: '第2周', name: '查看找搭子首页', status: 'waitClaim', progress: '1/1' },
      {
        group: '第3周',
        name: '累计登录和平营地 5 天',
        status: 'pending',
        progress: '4/5',
        note: '需跨天累计'
      }
    ]
  ]
]
const frames = groups.flatMap(([phase, rows]) =>
  rows
    .map(({ name }, processed) => ({
      phase,
      stage: name,
      processed,
      total: rows.length
    }))
    .concat({ phase, stage: '核对任务进度', processed: rows.length, total: rows.length })
)

function Demo({ back }) {
  const [progress, setProgress] = useState(() => ({ started: Date.now(), counts: {} }))
  const [report, setReport] = useState(null)
  useEffect(() => {
    const timers = frames.map((event, i) =>
      setTimeout(() => {
        setProgress((prev) => nextProgress(prev, event))
      }, i * 480)
    )
    timers.push(
      setTimeout(() => {
        setReport({
          sample: true,
          started: progress.started,
          finished: Date.now(),
          rows: groups.flatMap(([, rows]) => rows),
          errors: [],
          pending: 2,
          points: 100,
          liveness: '60/100',
          rewards: ['营地装饰碎片 × 1', '福利币 × 5']
        })
      }, frames.length * 480)
    )
    return () => timers.forEach(clearTimeout)
  }, [progress.started])
  return (
    <div className="panel">
      <div className="line profile">
        <button className="link" onClick={back}>
          <ArrowLeft />
          返回首页
        </button>
        <span className="sample">示例数据 · 未连接账号</span>
      </div>
      {report ? <Report report={report} /> : <Progress value={progress} options={options} />}
    </div>
  )
}

function Home({ start }) {
  return (
    <section className="panel landing">
      <div className="sample">
        <ShieldCheck size={19} weight="duotone" />
        免登录体验
      </div>
      <h2>体验一次营地任务</h2>
      <p>用示例数据查看签到、福利和手册任务的执行过程，结束后可以筛选并导出报告。</p>
      <button className="primary" onClick={start}>
        <Play weight="fill" />
        开始演示
      </button>
      <div className="local">
        <h3>
          <Monitor size={20} />
          使用自己的营地账号
        </h3>
        <p>扫码和执行任务需要本机服务。请先在电脑上启动，再用同一台电脑打开本机版。</p>
        <div className="line">
          <a href={repo + '#快速开始'} target="_blank" rel="noopener noreferrer">
            安装说明
            <ArrowUpRight />
          </a>
          <a href="http://127.0.0.1:3181/" target="_blank" rel="noopener noreferrer">
            打开本机版
            <ArrowUpRight />
          </a>
        </div>
      </div>
    </section>
  )
}
function App() {
  const [demo, setDemo] = useState(false)
  return (
    <>
      <header>
        <div className="brand">
          <Parachute weight="fill" size={34} />
          和平营地助手
        </div>
        <a className="help-button" href={repo}>
          <GithubLogo size={19} weight="fill" />
          GitHub
        </a>
      </header>
      <main className={demo ? 'expanded' : ''}>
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
        {demo ? <Demo back={() => setDemo(false)} /> : <Home start={() => setDemo(true)} />}
      </main>
    </>
  )
}
createRoot(document.getElementById('root')).render(<App />)

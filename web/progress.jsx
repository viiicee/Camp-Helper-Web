import React, { useEffect, useState } from 'react'
import { CircleNotch, Clock } from '@phosphor-icons/react'

export function nextProgress(previous, event) {
  const { phase, processed, total, stage, waitMs } = event
  const counts = { ...previous.counts }
  if (phase && Number.isInteger(total)) counts[phase] = { processed, total }
  return { ...previous, stage, phase, counts, until: waitMs ? Date.now() + waitMs : 0 }
}

const steps = [
  ['sign', '每日签到', 'sign'],
  ['score', '营地任务', 'daily'],
  ['welfare', '福利任务', 'daily'],
  ['weekly', '手册周任务', 'weekly']
]
const pad = (n) => String(n).padStart(2, '0')
export function Progress({ value, options }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [])
  const { phase, counts, stage, until, started } = value
  const elapsed = Math.max(0, Math.floor((now - started) / 1000))
  const left = Math.max(0, Math.ceil((until - now) / 1000))
  const processed = Object.values(counts).reduce((n, v) => n + v.processed, 0)
  const selected = steps.filter(([, , key]) => options[key])
  const index = selected.findIndex(([id]) => id === phase)
  return (
    <section className="execution" aria-label="任务执行进度">
      <div className="line">
        <h2>正在执行</h2>
        <span className="runtime">
          <Clock size={16} />
          {pad(Math.floor(elapsed / 60))}:{pad(elapsed % 60)}
        </span>
      </div>
      <div className="now">
        <CircleNotch className="spin" size={19} weight="bold" />
        <span>
          <span role="status">{stage}</span>
          {left > 0 ? ' · ' + left + ' 秒后复查' : ''}
        </span>
      </div>
      {selected.map(([id, label], i) => {
        const count = counts[id]
        const active = phase === id
        const known = count?.total > 0
        const description = known
          ? count.processed + ' / ' + count.total
          : count
            ? '无任务'
            : active
              ? '读取中'
              : index > i
                ? '未确认'
                : '等待中'
        return (
          <div key={id} className={'meter' + (active ? ' active' : '')}>
            <span>{label}</span>
            <progress
              aria-label={label + '已处理'}
              max={known ? count.total : 1}
              value={known ? count.processed : active && !count ? undefined : 0}
            />
            <span>{description}</span>
          </div>
        )
      })}
      <p>
        已处理 <b>{processed}</b> 项（含跳过），请保持页面打开
      </p>
    </section>
  )
}

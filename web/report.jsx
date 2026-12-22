import React, { useState } from 'react'
import { DownloadSimple, CheckCircle, WarningCircle, Gift } from '@phosphor-icons/react'

const labels = { done: '已完成', waitClaim: '待领取', pending: '未完成', skip: '已跳过', fail: '未确认' }
const time = (stamp) => new Date(stamp).toLocaleString('zh-CN', { hour12: false })
function download(report) {
  const text = [
    report.sample ? '和平营地助手 · 示例报告（演示数据，未操作账号）' : '和平营地助手 · 执行报告',
    time(report.finished),
    report.liveness && '营地活跃度 ' + report.liveness,
    report.pending && '手册待领取 ' + report.pending + ' 项，共 ' + report.points + ' 分',
    ...report.rows.map((r) =>
      [r.group, r.name, r.progress, labels[r.status], r.note].filter(Boolean).join('  ')
    ),
    ...report.rewards.map((s) => '已领取 ' + s),
    ...report.errors
  ]
    .filter(Boolean)
    .join('\r\n')
  const url = URL.createObjectURL(new Blob(['\ufeff', text], { type: 'text/plain;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = (report.sample ? '营地示例报告-' : '营地任务报告-') + report.finished + '.txt'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}
export function Report({ report }) {
  const [filter, setFilter] = useState('全部')
  const { rows, errors, rewards, points, pending, liveness } = report
  const counts = { 全部: rows.length, 已完成: 0, 待领取: 0, 未完成: 0 }
  const category = (r) =>
    r.status === 'done' ? '已完成' : r.status === 'waitClaim' ? '待领取' : '未完成'
  for (const row of rows) counts[category(row)]++
  const visible = rows.filter((r) => filter === '全部' || category(r) === filter)
  return (
    <section className="report">
      <div className="line">
        <h2>{report.sample ? '示例报告' : '执行报告'}</h2>
        <button className="link" onClick={() => download(report)}>
          <DownloadSimple />
          导出报告
        </button>
      </div>
      <p className="muted">
        {time(report.finished)} · 耗时{' '}
        {Math.max(1, Math.round((report.finished - report.started) / 1000))} 秒
        {liveness ? ' · 活跃度 ' + liveness : ''}
      </p>
      {errors.map((s, i) => (
        <p className="issue" role="alert" key={i}>
          <WarningCircle />
          {s}
        </p>
      ))}
      {pending > 0 && (
        <div className="claim">
          <Gift size={19} weight="fill" />
          手册有 {pending} 项奖励待领取{points ? '，共 ' + points + ' 积分' : ''}，请在 App 领取
        </div>
      )}
      {rewards.length > 0 && (
        <details>
          <summary>本次已领取 {rewards.length} 份奖励</summary>
          <p>{rewards.join('、')}</p>
        </details>
      )}
      <nav className="filters" aria-label="筛选报告">
        {Object.entries(counts).map(([k, v]) => (
          <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>
            {k} <b>{v}</b>
          </button>
        ))}
      </nav>
      <div className="rows" key={filter} tabIndex={0} aria-label="任务明细">
        {visible.length === 0 ? (
          <p className="empty">暂无对应任务</p>
        ) : (
          visible.map((r, i) => (
            <div className="result" key={i}>
              <span>{r.group}</span>
              <div>
                <strong>{r.name}</strong>
                {r.note && (r.status !== 'done' || r.group === '签到') && <small>{r.note}</small>}
              </div>
              <span className="amount">{r.progress}</span>
              <span className={'status ' + r.status}>
                {r.status === 'done' && <CheckCircle weight="fill" />}
                {labels[r.status]}
              </span>
            </div>
          ))
        )}
      </div>
    </section>
  )
}

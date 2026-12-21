export const targets = {
  rank: { title: '好友排行榜', match: /好友排行榜/ },
  partner: { title: '找搭子首页', match: /找搭子首页/ },
  loot: { title: '地铁战利品', match: /地铁战利品/ },
  contest: { title: '和平营地赛事页', match: /和平营地赛事页/ },
  wallpaper: { title: '和平壁纸库', match: /和平壁纸库/ },
  oasis: { title: '绿洲专区页', match: /绿洲专区页/ }
}

function parseObject(value) {
  try {
    return typeof value === 'string' ? JSON.parse(value) : value
  } catch {
    return null
  }
}

// 地铁赛季与手册赛季不同，入口未指定时由营地选择当前赛季。
export function lootSeason(task) {
  const season = Number(parseObject(parseObject(task.jumpParam)?.param)?.seasonID)
  return Number.isInteger(season) && season > 0 && season <= 2147483647 ? season : 0
}

// jumpParam 仅表示客户端跳转目标，不作为请求地址或任务完成证据。
export function identifyPageTask(task) {
  const jump = parseObject(task.jumpParam)
  if (jump?.uri === 'com.tencent.gamehelper.ui.chat.FriendRankActivity') return 'rank'
  if (jump?.uri === 'com.tencent.gamehelper.subwayassets.activity.SubwayAssetsActivity') return 'loot'
  if (/^https:\/\/c(?:dev)?\.gp\.qq\.com\/camp\/tool\/wallpaper\/?(?:[?#]|$)/.test(jump?.uri))
    return 'wallpaper'
  const param = parseObject(jump?.param)
  if (param?.buttonName === 'haoyou' && param.subButtonName === '找搭子') return 'partner'
  if (param?.buttonName === 'zixun') {
    if (param.subButtonName === '赛事') return 'contest'
    if (/^绿洲(?:启元|专区)?(?:（[^）]*）)?$/.test(param.subButtonName)) return 'oasis'
  }
  return Object.keys(targets).find((k) => targets[k].match.test(task.desc))
}

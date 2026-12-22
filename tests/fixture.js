import { execute } from '../server/tasks.js'

export const mockCamp = {
  userId: '100',
  openId: 'open-for-testing',
  token: 'fixture-only',
  gameOpenId: 'test-game'
}
export function fakeApi() {
  const ok = (data) => ({ returnCode: 0, data })
  const weekly = [
    { id: 61, desc: '累计登录和平营地 5 天', progress: 4, maxProgress: 5, status: 0 },
    { id: 72, desc: '查看一次和平壁纸库', progress: 1, maxProgress: 1, status: 1, point: 50 },
    { id: 88, desc: '查看一次和平营地赛事页', progress: 0, maxProgress: 1, status: 0 }
  ]
  return {
    useCamp(c) {
      this.camp = c
    },
    async check_login_state() {
      return ok({ user: { list: [{ userId: this.camp.userId, roleId: '9' }] } })
    },
    async get_act_dailysigninmonthly() {
      return { returnCode: -71003 }
    },
    async get_score_tasklist() {
      return ok({
        taskList: [
          { taskId: 28, status: 0, process: 0, require: 3, detailDesc: '本日为资讯点赞 3 次' },
          { taskId: 30, status: 2, process: 5, require: 5, detailDesc: '本日浏览资讯 5 分钟' }
        ],
        liveness: { current: 40, total: 100 }
      })
    },
    async get_welfare_tasklist() {
      return ok({
        tasks: [
          { index: 1, taskId: 1008, status: 2, progress: 1, maxProgress: 1, title: '浏览攻略专区' }
        ]
      })
    },
    async get_season_pass_task() {
      return ok({
        seasonID: 8,
        weekList: [
          { weekNo: 1, isOpen: 1, taskList: weekly.slice(0, 2) },
          { weekNo: 3, isOpen: 1, taskList: weekly.slice(2) },
          { weekNo: 7, isOpen: 0, taskList: weekly },
          { weekNo: 9, isOpen: 1, taskList: [{ ...weekly[1], id: 106, desc: '查看找搭子首页' }] }
        ]
      })
    }
  }
}
export const runMock = (...args) => execute(...args, fakeApi())

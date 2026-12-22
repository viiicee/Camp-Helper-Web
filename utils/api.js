import crypto from 'node:crypto'
import nodeFetch from 'node-fetch'
import querystring from 'node:querystring'

// seasonId 本地写死，不依赖远端参数文件，也不随 camp 变动
const LOCAL_SEASON_ID = '0'

class ApiService {
  constructor() {
    this.main = 'https://formal.api.gp.qq.com'
    // 行为埋点单独一个域名（真机抓包确认）
    this.report = 'https://formal.report.gp.qq.com'
    this.baseUrl = {
      getresultbytypev2: '/search/getresultbytypev2',

      act_dailysigninmonthly: 'https://c.gp.qq.com/gp/api/php/act_dailysigninmonthly.php',

      // 福利中心 / 每日任务
      act_getscoretasklist: 'https://c.gp.qq.com/gp/api/php/act_getscoretasklist.php',
      completescoretask: 'https://c.gp.qq.com/gp/api/php/completescoretask.php',
      act_receivelivenessgift: 'https://c.gp.qq.com/gp/api/php/act_receivelivenessgift.php',
      welfare_tasklist: 'https://c.gp.qq.com/gp/api/php/activity/welfare/tasklist.php',
      welfare_refreshtask: 'https://c.gp.qq.com/gp/api/php/activity/welfare/refreshtask.php',
      welfare_completetask: 'https://c.gp.qq.com/gp/api/php/activity/welfare/completetask.php',
      getpubgreplaydata4: 'https://c.gp.qq.com/h5/getpubgreplaydata4.php',
      infomainpage: '/game/infomainpage',
      addlike: '/user/addlike',

      squaretagmoments: '/moment/squaretagmoments',
      momentlike: '/moment/like',
      batchmodulelogreport: '/game/batchmodulelogreport',
      gametoolchange: '/play/gametoolchange',
      sharecallback: '/user/sharecallback',
      getrechargerank: '/game/getrechargerank',
      gethotrank: '/game/gethotrank',
      friendRankInfo: '/game/getfriendrankinfo',
      friendRankList: '/game/getfriendranklist',
      partnerHome: '/yoyogo/user/getfindpartnercopywritings',
      partnerRecommendations: '/yoyogo/user/recomatchuser',

      wallpaperHome: 'https://c.gp.qq.com/gp/api/php/getwallpaperbytag.php',
      oasisHome: '/trpc/ugcsvr/homepage',
      recharge: '/game/recharge',
      getstationhome: '/game/getstationhome',
      getseasonpasstask: '/game/getseasonpasstask'
    }
    this.params = {
      roleId: '0',
      count: '5',
      gameId: '20004',
      cGameId: '20004',
      cCurrentGameId: '20004'
    }
    this.headers = {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'Mozilla/5.0 (Linux; Android 10; ONEPLUS A6000) AppleWebKit/537.36'
    }
  }

  request(url, options) {
    const timeout = AbortSignal.timeout(20000)
    const signal = this.signal ? AbortSignal.any([this.signal, timeout]) : timeout
    return nodeFetch(url, { ...options, signal, redirect: 'error' })
  }

  async get_param() {
    this.signal?.throwIfAborted()
    if (!this.camp?.token) throw new Error('请先登录')
    return { ...this.camp, seasonId: LOCAL_SEASON_ID }
  }

  useCamp(camp) {
    this.camp = camp
  }

  async check_login_state() {
    const p = await this.get_param()
    if (!p) return { result: 0, returnCode: -1, returnMsg: '无登录参数' }
    const params = {
      keyword: p.userId,
      openId: p.openId,
      gameOpenId: p.gameOpenId,
      userId: p.userId,
      token: p.token,
      seasonId: p.seasonId,
      type: 'comprehensive',
      page: '1',
      ...this.params
    }
    const postData = querystring.stringify(params)
    const res = await this.request(this.main + this.baseUrl.getresultbytypev2, {
      method: 'POST',
      headers: this.headers,
      body: postData
    })
    return res.json()
  }

  /** 每日签到 */
  async get_act_dailysigninmonthly(roleId) {
    const p = await this.get_param()
    if (!p) throw new Error('获取参数失败，无法请求act_dailysigninmonthly')
    const params = {
      ...this.params,
      openId: p.openId,
      gameOpenId: p.gameOpenId,
      userId: p.userId,
      token: p.token,
      seasonId: p.seasonId,
      roleId: String(roleId)
    }
    const postData = querystring.stringify(params)
    const res = await this.request(this.baseUrl.act_dailysigninmonthly, {
      method: 'POST',
      headers: this.headers,
      body: postData
    })
    return res.json()
  }

  async _postForm(url, params) {
    const p = await this.get_param()
    if (!p) throw new Error('获取参数失败，无法请求营地接口')
    const postData = querystring.stringify({
      openId: p.openId,
      gameOpenId: p.gameOpenId || p.openId,
      userId: p.userId,
      token: p.token,
      seasonId: p.seasonId,
      ...this.params,
      ...params
    })
    const res = await this.request(url, { method: 'POST', headers: this.headers, body: postData })
    return res.json()
  }

  async _postJson(url, params) {
    const p = await this.get_param()
    if (!p) throw new Error('获取营地授权参数失败')
    const res = await this.request(url, {
      method: 'POST',
      redirect: 'error',
      headers: { ...this.headers, 'Content-Type': 'application/json;charset=utf-8' },
      body: JSON.stringify({ ...this.params, ...p, ...params })
    })
    if (!res.ok) throw new Error('营地请求失败')
    return res.json()
  }

  /** H5 侧公共参数（source/version 固定为营地客户端值，roleId 由调用方传入） */
  _h5Base(roleId) {
    return {
      algorithm: 'v2',
      encode: '2',
      source: 'heping_yingdi',
      version: '3.1.96i',
      roleId: String(roleId || this.params.roleId || '0')
    }
  }

  /** 积分任务列表（签到页那份，10 条，含活跃度礼包） */
  async get_score_tasklist(roleId) {
    return this._postForm(this.baseUrl.act_getscoretasklist, this._h5Base(roleId))
  }

  /** 上报完成积分任务（实测多数任务完成即自动入账，此口用于 status=1 的兜底） */
  async complete_score_task(taskId, roleId) {
    return this._postForm(this.baseUrl.completescoretask, {
      ...this._h5Base(roleId),
      taskId: String(taskId)
    })
  }

  /** 领活跃度礼包（giftId 1=福利币*100 2=营地装饰碎片*50 3=福利币*200） */
  async receive_liveness_gift(giftId, roleId) {
    return this._postForm(this.baseUrl.act_receivelivenessgift, {
      ...this._h5Base(roleId),
      giftId: String(giftId)
    })
  }

  /** 福利任务列表（每天 3 条，refreshCount=剩余刷新次数） */
  async get_welfare_tasklist(roleId) {
    return this._postForm(this.baseUrl.welfare_tasklist, this._h5Base(roleId))
  }

  /** 刷新福利任务（把做不了的任务换掉，次数有限） */
  async refresh_welfare_task(roleId) {
    return this._postForm(this.baseUrl.welfare_refreshtask, this._h5Base(roleId))
  }

  /** 领取福利任务奖励（taskIndex 来自 tasklist 的 index 字段） */
  async complete_welfare_task(taskIndex, roleId) {
    return this._postForm(this.baseUrl.welfare_completetask, {
      ...this._h5Base(roleId),
      taskIndex: String(taskIndex)
    })
  }

  async get_info_main_page() {
    return this._postForm(this.main + this.baseUrl.infomainpage, {
      type: '51005184',
      pos1: '2',
      sort: '2',
      page: '1'
    })
  }

  /** 资讯点赞 / 取消点赞（like: 1=赞 0=取消） */
  async add_info_like(iInfoId, like = '1') {
    return this._postForm(this.main + this.baseUrl.addlike, {
      iInfoId: String(iInfoId),
      like: String(like)
    })
  }

  async get_square_moments() {
    return this._postForm(this.main + this.baseUrl.squaretagmoments, { tagId: '1' })
  }

  /** 动态点赞 / 取消（type: 1=赞 0=取消） */
  async add_moment_like(momentId, type = '1') {
    return this._postForm(this.main + this.baseUrl.momentlike, {
      momentId: String(momentId),
      type: String(type)
    })
  }

  /**
   * 客户端设备块：真机抓包确认，服务端只认带齐这一套字段的上报。
   * 缺 Qimei / cDeviceKey 等内容时接口照样返回 returnCode 0，但任务进度不动。
   */
  _deviceParams() {
    const p = this.camp || {}
    const areaId = String(p.areaId || this.params.areaId || '2')
    // 真机上是 Qimei（设备指纹），这里没有设备就从账号派生一个稳定值，保证同一账号始终一致
    const key =
      p.deviceKey ||
      crypto
        .createHash('md5')
        .update(String(p.openId || p.userId || ''))
        .digest('hex')
    return {
      areaId,
      platId: String(p.platId || '1'),
      cGzip: '1',
      cGameId: '20004',
      cCurrentGameId: '20004',
      cRand: String(Date.now()),
      cChannelId: '3',
      cchannelId: '3',
      cDeviceKey: key,
      cDeviceId: key,
      Qimei: key,
      pf: 'desktop_m_qq-10000144-android-2002-',
      cSystem: 'android',
      cSystemVersionName: '10',
      cSystemVersionCode: '29',
      cDeviceModel: 'ONEPLUS A6000',
      cDeviceRom: 'ONEPLUS',
      cDeviceCPU: 'arm64-v8a$',
      cDeviceScreenWidth: '1080',
      cDeviceScreenHeight: '2280',
      cDevicePPI: '420',
      cDeviceMem: '110357',
      cDeviceNet: 'WIFI',
      cClientVersionName: '3.38.3.1625',
      cClientVersionCode: '2102091536'
    }
  }

  /**
   * 行为埋点上报（浏览资讯 / 浏览页面类任务靠这个模拟）。
   * 注意域名：真机上报走 formal.report.gp.qq.com，不是 formal.api.gp.qq.com。
   */
  async batch_module_report(extData) {
    return this._postForm(this.report + this.baseUrl.batchmodulelogreport, {
      ...this._deviceParams(),
      extData: JSON.stringify(extData)
    })
  }

  /** 开关对局工具（任务要求「启用 N 个工具」） */
  async change_game_tool(id, status = '1') {
    return this._postForm(this.main + this.baseUrl.gametoolchange, {
      id: String(id),
      status: String(status)
    })
  }

  /** 分享回调（分享类任务的服务端记数口，客户端真实分享服务端收不到） */
  async share_callback(action, id = '') {
    return this._postForm(this.main + this.baseUrl.sharecallback, {
      action: String(action),
      id: String(id)
    })
  }

  /** 充能排行榜（充能任务从这取可充能的资讯） */
  async get_recharge_rank() {
    return this._postForm(this.main + this.baseUrl.getrechargerank, {})
  }

  /** 营地热榜（「查看热门榜单」类任务用；返回 result/returnCode/returnMsg + data.list[]） */
  async get_hot_rank() {
    return this._postForm(this.main + this.baseUrl.gethotrank, {})
  }

  // 赛事首页的首个栏目和标签由营地配置，避免写死某个赛季的联赛 ID。
  async read_wallpaper_home(roleId) {
    const res = await this._postForm(this.baseUrl.wallpaperHome, {
      ...this._h5Base(roleId),
      page: 1,
      pageSize: 10,
      tag: 'hot',
      typeId: 0,
      labelId: 0,
      onlyLandscape: 0
    })
    return res?.returnCode === 0 && Array.isArray(res.data?.wallpapers)
  }

  async read_oasis_home() {
    const res = await this._postJson(this.main + this.baseUrl.oasisHome, { tabID: 1 })
    return res?.returnCode === 0 && Array.isArray(res.data?.ugcTabs)
  }

  // 好友榜由营地指定默认榜单。只向任务层返回结果码，不保存好友数据。
  async read_friend_rank(roleId) {
    const params = { roleId: String(roleId) }
    const info = await this._postForm(this.main + this.baseUrl.friendRankInfo, params)
    const rankType = Number(info?.data?.defaultRankType)
    if (info?.returnCode !== 0 || !Number.isInteger(rankType) || rankType <= 0) return false
    const list = await this._postForm(this.main + this.baseUrl.friendRankList, {
      ...params,
      rankType,
      dateKey: ''
    })
    return list?.returnCode === 0 && Array.isArray(list.data?.rankList)
  }

  // 首页内容与推荐卡片均为只读请求，不修改匹配设置或向其他用户发起互动。
  async read_partner_home() {
    const home = await this._postForm(this.main + this.baseUrl.partnerHome, {})
    if (home?.returnCode !== 0) return false
    const list = await this._postForm(this.main + this.baseUrl.partnerRecommendations, {})
    return list?.returnCode === 0 && !!list.data
  }

  /** 给资讯充能 */
  async recharge_info(iInfoId, cnt = '1') {
    return this._postForm(this.main + this.baseUrl.recharge, {
      iInfoId: String(iInfoId),
      rechargeCnt: String(cnt)
    })
  }

  /** 攻略专区首页（浏览攻略任务） */
  async get_station_home() {
    return this._postForm(this.main + this.baseUrl.getstationhome, {})
  }

  /** 战绩复盘数据（观看复盘任务） */
  async get_replay_data() {
    return this._postForm(this.baseUrl.getpubgreplaydata4, {})
  }

  /** 游戏手册（赛季手册）每周任务列表（8 周，status 0未完成/1完成待领/2已领；roleId 必传，传 0 会回 -20011） */
  async get_season_pass_task(roleId) {
    return this._postForm(this.main + this.baseUrl.getseasonpasstask, { roleId: String(roleId || '') })
  }
}

export { ApiService }

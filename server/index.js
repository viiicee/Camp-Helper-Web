import { createApp } from './app.js'

const port = Number(process.env.PORT || 3181)
const host = process.env.HOST || '127.0.0.1'
if (
  !['127.0.0.1', 'localhost', '::1'].includes(host) &&
  !process.env.PUBLIC_ORIGIN?.startsWith('https://')
)
  throw Error('对外服务需配置 HTTPS 站点地址 PUBLIC_ORIGIN')
const app = createApp()
app.listen(port, host, () =>
  console.log('和平营地助手已启动', process.env.PUBLIC_ORIGIN || 'http://' + host + ':' + port)
)

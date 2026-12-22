import { readFile, readdir, writeFile } from 'node:fs/promises'
import { strToU8, zipSync } from 'fflate'
import { origins } from '../utils/request.js'

// Package only this build. The extension has no content scripts, cookie access
// or external messaging. Its toolbar action opens a self-contained local tab.
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const manifest = {
  manifest_version: 3,
  name: '和平营地助手',
  version,
  action: { default_title: '打开和平营地助手' },
  background: { service_worker: 'launch.js' },
  host_permissions: origins.map((origin) => origin + '/*')
}
const files = {
  'manifest.json': strToU8(JSON.stringify(manifest, null, 2)),
  'launch.js': strToU8(
    "chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: chrome.runtime.getURL('index.html') }))"
  ),
  LICENSE: await readFile('LICENSE')
}
const assets = (await readdir('dist/assets')).map((name) => 'assets/' + name)
for (const path of ['index.html', 'brand.svg', 'coast.webp', ...assets])
  files[path] = await readFile('dist/' + path)
await writeFile('dist/camp-helper-extension.zip', zipSync(files))

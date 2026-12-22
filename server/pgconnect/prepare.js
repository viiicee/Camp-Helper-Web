import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, mkdtemp, readFile, writeFile, rename, rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { basename, delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sources } from './compat.js'

// Only the exact APK reviewed for these class names and server settings may be loaded.
const apkHash = '37aac600567ef96a97909c83e4bf89dd5ff23a9ce75bfffe4f9094da8feec43a'
const src = fileURLToPath(new URL('.', import.meta.url))
const apk = process.env.CAMP_APK || join(src, '../../base.apk')
const dir = join(src, '../../.pgconnect')
const cache = join(dir, 'cache')

async function digest(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

async function dependency(line) {
  const [expected, path] = line.split(/\s+/)
  const target = join(cache, basename(path))
  if (await digest(target).catch(() => '') !== expected) {
    const response = await fetch('https://repo.maven.apache.org/maven2/' + path, {
      signal: AbortSignal.timeout(30000)
    })
    if (!response.ok) throw new Error('下载失败 ' + path)
    const data = Buffer.from(await response.arrayBuffer())
    if (createHash('sha256').update(data).digest('hex') !== expected)
      throw new Error('依赖校验失败 ' + path)
    await writeFile(target, data)
  }
  return target
}

async function prepare() {
  if (await digest(apk) !== apkHash) throw new Error('base.apk 与已验证的 3.38.3.1625 安装包不匹配')
  await mkdir(cache, { recursive: true })
  const lines = (await readFile(join(src, 'dependencies.sha256'), 'utf8')).trim().split(/\r?\n/)
  const build = [], runtime = []
  for (const line of lines) {
    const group = / (io\/netty|org\/json)\//.test(line) ? runtime : build
    group.push(await dependency(line))
  }
  const tmp = await mkdtemp(join(dir, 'build-'))
  const run = (tool, ...args) => execFileSync(tool, args, { cwd: tmp, windowsHide: true, encoding: 'utf8' })
  try {
    run('java', '-cp', build.join(delimiter), join(src, 'Prepare.java'), apk, 'client.jar', 'transport.jar')
    const files = []
    for (const [name, body] of Object.entries(sources)) {
      const i = name.lastIndexOf('.')
      const id = name.slice(i + 1)
      const kind = id === 'Callback' ? 'interface' : 'class'
      const file = id + '.java'
      await writeFile(join(tmp, file), `package ${name.slice(0, i)};\npublic ${kind} ${id} {\n${body}\n}\n`)
      files.push(file)
    }
    const jars = ['client.jar', 'transport.jar', ...runtime]
    run('javac', '-encoding', 'UTF-8', '-cp', jars.join(delimiter), '-d', 'classes', ...files, join(src, 'Loot.java'))
    // Relative manifest entries restrict the runtime to the pinned libraries.
    const libs = runtime.map(file => 'cache/' + basename(file))
    await writeFile(join(tmp, 'manifest'), 'Class-Path: ' + [...jars.slice(0, 2), ...libs].join(' ') + '\n')
    run('jar', '--create', '--file', 'loot.jar', '--main-class', 'Loot', '--manifest', 'manifest', '-C', 'classes', '.')
    if (run('java', '-cp', ['loot.jar', ...jars].join(delimiter), 'Loot', '--check').trim() !== 'ready')
      throw new Error('地铁战利品客户端加载失败')
    for (const name of ['client.jar', 'transport.jar', 'loot.jar'])
      await rename(join(tmp, name), join(dir, name))
    if (run('java', '-jar', join(dir, 'loot.jar'), '--check').trim() !== 'ready')
      throw new Error('安装检查失败')
    console.log('地铁战利品客户端已就绪，离线检查通过')
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
}

prepare().catch(error => {
  console.error('准备失败，请确认项目根目录有指定的 base.apk，且已安装 JDK 21。', error.message)
  process.exitCode = 1
})

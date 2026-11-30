/**
 * neko-hero 宿主半边。
 *
 * 职责只有两件：
 *  1. 把外观偏好存进一个独立的小 JSON（默认 $DSH_HOME/neko-hero.json）；
 *  2. 用 webServer 暴露一个只接受本机回环请求的同源路由，让浏览器半边读写它。
 *
 * 刻意不用 schemastery / Config / configForms：这份偏好属于运行时外观设置，
 * 用独立文件保存后，升级 dsh、重装本包、甚至换个 profile 都不会把它冲掉；
 * 而 patch 里不写死偏好，其他人装本包也不会继承我这台机器的值。
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/** 同源路由前缀；浏览器半边用同一个常量。 */
const ROUTE = '/neko-hero-api'

/**
 * @typedef {Object} HeroState
 * @property {string} badgeText
 * @property {number} badgeSize
 * @property {string} headlineText
 * @property {number} headlineSize
 * @property {string[]} headlinePresets
 * @property {boolean} rotatePresets
 * @property {number} holdSeconds
 */

/** @param {unknown} error */
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * 首次安装的默认外观：角标直接读作「猫娘版」，字号 12px。
 * headlineSize 默认 30px 是为了跟 orca-link 皮肤里写死的标题字号对齐——
 * 没自定义标题文案时数值正好等于现状，不会平白改变观感。
 */
const DEFAULTS = Object.freeze({
  badgeText: '猫娘版',
  badgeSize: 12,
  headlineText: '',
  headlineSize: 30,
  /** 自建标题预设：原本只存在浏览器 localStorage，换成存这里才不会被清站点数据/换浏览器带走。 */
  headlinePresets: [],
  /** 是否轮播全部预设。 */
  rotatePresets: false,
  /** 轮播时每句停留秒数（0.1 粒度）。 */
  holdSeconds: 5,
})

/** 数值字段的硬边界，写盘与读盘都按它夹紧（滑杆只决定可选范围）。 */
const RANGE = Object.freeze({
  badgeSize: [8, 72],
  headlineSize: [12, 96],
  holdSeconds: [1, 10],
})

/** 文本字段上限：角标要短，标题允许写几轮播句。 */
const MAX_BADGE_TEXT = 24
const MAX_HEADLINE_TEXT = 160
/** 预设条数上限。 */
const MAX_PRESETS = 20

/**
 * 把一个数值夹进闭区间并取整。
 * @param {unknown} value 任意输入。
 * @param {number} fallback 非数值时使用的默认值。
 * @param {number} min 下界（含）。
 * @param {number} max 上界（含）。
 * @returns 夹紧后的整数。
 */
function clampInt(value, fallback, min, max) {
  const num = typeof value === 'number' ? value : Number.NaN
  if (!Number.isFinite(num)) return fallback
  return Math.min(max, Math.max(min, Math.round(num)))
}

/**
 * 把停留秒数夹进范围并对齐 0.1 秒。
 * @param {unknown} value 任意输入。
 * @param {number} fallback 非数值时的默认值。
 * @returns 一位小数的秒数。
 */
function clampHold(value, fallback) {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) return fallback
  const [min, max] = RANGE.holdSeconds
  return Math.round(Math.min(max, Math.max(min, num)) * 10) / 10
}

/**
 * 归一预设数组：只留非空字符串，trim、去重、限量。
 * @param {unknown} value 任意输入。
 * @returns {string[]} 干净的预设数组。
 */
function sanitizePresets(value) {
  if (!Array.isArray(value)) return []
  const seen = new Set()
  const out = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const text = item.trim().slice(0, MAX_HEADLINE_TEXT)
    if (text === '' || seen.has(text)) continue
    seen.add(text)
    out.push(text)
    if (out.length >= MAX_PRESETS) break
  }
  return out
}

/**
 * 把任意输入归一成一份完整、可信的偏好对象。
 * @param {unknown} input 磁盘内容或请求体。
 * @returns {HeroState} 七个字段都合法的副本。
 */
function sanitize(input) {
  const src = /** @type {Partial<HeroState>} */ (input !== null && typeof input === 'object' ? input : {})
  return {
    badgeText: typeof src.badgeText === 'string' ? src.badgeText.slice(0, MAX_BADGE_TEXT) : DEFAULTS.badgeText,
    badgeSize: clampInt(src.badgeSize, DEFAULTS.badgeSize, RANGE.badgeSize[0], RANGE.badgeSize[1]),
    headlineText: typeof src.headlineText === 'string' ? src.headlineText.slice(0, MAX_HEADLINE_TEXT) : DEFAULTS.headlineText,
    headlineSize: clampInt(src.headlineSize, DEFAULTS.headlineSize, RANGE.headlineSize[0], RANGE.headlineSize[1]),
    headlinePresets: sanitizePresets(src.headlinePresets),
    rotatePresets: src.rotatePresets === true,
    holdSeconds: clampHold(src.holdSeconds, DEFAULTS.holdSeconds),
  }
}

/**
 * 数据目录：优先跟随宿主给的 DSH_HOME，缺省回到 ~/.dsh。
 * @returns 数据目录绝对路径。
 */
function dataDir() {
  const home = typeof process.env.DSH_HOME === 'string' ? process.env.DSH_HOME.trim() : ''
  return join(home === '' ? join(homedir(), '.dsh') : home, 'neko-hero')
}

/** 视觉设置（角标/标题/轮播开关/停留时长）。 */
function settingsPath() {
  return join(dataDir(), 'settings.json')
}

/**
 * 文案库单独一个文件：好找、好手动改、好单独备份。
 * 它和视觉设置分开存，改字号之类的操作不会连累到文案。
 */
function presetsPath() {
  return join(dataDir(), 'presets.json')
}

/** 每次文案变更前的留底目录。 */
function backupsDir() {
  return join(dataDir(), 'backups')
}

/** 旧版单文件布局的位置，用于一次性搬迁。 */
function legacyPath() {
  const home = typeof process.env.DSH_HOME === 'string' ? process.env.DSH_HOME.trim() : ''
  return join(home === '' ? join(homedir(), '.dsh') : home, 'neko-hero.json')
}

/** 留底最多保留几份。 */
const MAX_BACKUPS = 10

/**
 * 读一个 JSON 文件；缺失或损坏时返回 undefined，绝不因此让插件起不来。
 * @param {string} file 绝对路径。
 * @returns 解析结果或 undefined。
 */
function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return undefined
  }
}

/**
 * 原子写：先写 .tmp 再改名，避免半截文件把好数据顶掉。
 * @param {string} file 目标绝对路径。
 * @param {unknown} value 可 JSON 化的内容。
 */
function writeJsonAtomic(file, value) {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  renameSync(tmp, file)
}

/**
 * 把旧版单文件拆成新布局，只做一次；原文件改名留档而不是删除。
 */
function migrateLegacy() {
  const legacy = legacyPath()
  if (existsSync(settingsPath())) return
  const parsed = readJson(legacy)
  if (parsed === undefined) return
  const next = sanitize(parsed)
  writeJsonAtomic(presetsPath(), next.headlinePresets)
  writeJsonAtomic(settingsPath(), settingsOf(next))
  try {
    renameSync(legacy, `${legacy}.migrated`)
  } catch {
    /* 改名失败不影响新布局已经落盘 */
  }
}

/**
 * 从完整偏好里切出「除了文案库以外」的部分。
 * @param {HeroState} state 完整偏好。
 * @returns {Omit<HeroState, 'headlinePresets'>} 设置对象。
 */
function settingsOf(state) {
  const { headlinePresets: _ignored, ...rest } = state
  return rest
}

/**
 * 在覆盖文案库之前，把旧内容留一份底（上限 MAX_BACKUPS 份）。
 * @param {string[]} previous 旧文案数组。
 */
function snapshotPresets(previous) {
  const dir = backupsDir()
  try {
    mkdirSync(dir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    writeFileSync(join(dir, `presets-${stamp}.json`), `${JSON.stringify(previous, null, 2)}\n`, 'utf8')
    const files = readdirSync(dir).filter((name) => name.startsWith('presets-') && name.endsWith('.json')).sort()
    for (const stale of files.slice(0, Math.max(0, files.length - MAX_BACKUPS))) {
      try {
        unlinkSync(join(dir, stale))
      } catch {
        /* 删旧备份失败不影响本次写入 */
      }
    }
  } catch {
    /* 备份失败不能阻断保存本身 */
  }
}

/**
 * 读盘：设置与文案库分开读，缺哪个补哪个；顺带处理旧布局搬迁。
 * @returns 归一后的完整偏好。
 */
function readState() {
  migrateLegacy()
  const settings = readJson(settingsPath())
  const presets = readJson(presetsPath())
  return sanitize({
    ...(settings !== null && typeof settings === 'object' ? settings : {}),
    ...(Array.isArray(presets) ? { headlinePresets: presets } : {}),
  })
}

/**
 * 合并写入并回读归一结果；文案库变化时先留底再原子落盘。
 * @param {unknown} patch 要覆盖的字段（可为部分）。
 * @returns {HeroState} 落盘后的完整偏好。
 */
function writeState(patch) {
  const previous = readState()
  const next = sanitize({ ...previous, ...(patch !== null && typeof patch === 'object' ? patch : {}) })

  const presetsChanged = JSON.stringify(previous.headlinePresets) !== JSON.stringify(next.headlinePresets)
  if (presetsChanged && previous.headlinePresets.length > 0) snapshotPresets(previous.headlinePresets)
  if (presetsChanged) writeJsonAtomic(presetsPath(), next.headlinePresets)
  writeJsonAtomic(settingsPath(), settingsOf(next))
  return next
}

/** 只有回环主机名才算本机。 */
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1', '0000:0:0:0:0:0:0:1'])

/**
 * 从 Host 头里取出主机名（去掉端口与 IPv6 方括号以外的东西）。
 * @param {unknown} raw 原始 Host 头。
 * @returns 小写主机名。
 */
function hostnameOf(raw) {
  const host = String(raw).trim().toLowerCase()
  if (host.startsWith('[')) {
    const end = host.indexOf(']')
    return end === -1 ? host : host.slice(0, end + 1)
  }
  const colon = host.indexOf(':')
  return colon === -1 ? host : host.slice(0, colon)
}

/**
 * 拒绝非本机来源：Host 头不是回环字面量就当作跨站访问。
 * 只看 Host 不认域名，因此 DNS rebinding 也过不去。
 * @param {import('node:http').IncomingMessage} req 请求对象。
 * @returns 是回环请求时为 true。
 */
function isLoopbackRequest(req) {
  const raw = String((req && req.headers && req.headers.host) || '')
  if (raw === '') return true
  return LOOPBACK_HOSTS.has(hostnameOf(raw))
}

/**
 * 读完整个请求体。
 * @param {import('node:http').IncomingMessage} req 请求对象。
 * @returns UTF-8 文本；超过 64KB 时拒绝。
 */
function readBody(req) {
  return new Promise((resolve, reject) => {
    /** @type {Buffer[]} */
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > 65536) {
        reject(new Error('body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

/**
 * 回一个 JSON 响应。
 * @param {import('node:http').ServerResponse} res 响应对象。
 * @param {number} status HTTP 状态码。
 * @param {unknown} value 可 JSON 化的负载。
 */
function sendJson(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
}

/**
 * 路由处理器：GET 读偏好，POST 合并写偏好。
 * @param {import('node:http').IncomingMessage} req 请求对象。
 * @param {import('node:http').ServerResponse} res 响应对象。
 */
async function handle(req, res) {
  if (!isLoopbackRequest(req)) {
    sendJson(res, 403, { ok: false, error: 'neko-hero 只接受本机请求' })
    return
  }
  try {
    if (req.method === 'GET' || req.method === 'HEAD') {
      sendJson(res, 200, readState())
      return
    }
    if (req.method === 'POST') {
      const text = await readBody(req)
      let patch
      try {
        patch = JSON.parse(text === '' ? '{}' : text)
      } catch {
        sendJson(res, 400, { ok: false, error: '请求体不是合法 JSON' })
        return
      }
      sendJson(res, 200, writeState(patch))
      return
    }
    sendJson(res, 405, { ok: false, error: '只支持 GET / POST' })
  } catch (error) {
    sendJson(res, 500, { ok: false, error: errorMessage(error) })
  }
}

/**
 * 挂载路由；webServer 缺失或稍后到位都由 ctx.inject 负责，不构成硬依赖。
 * @param {import('@deepseek-ai/cordis').Context} ctx 插件上下文。
 */
export function apply(ctx) {
  ctx.inject(['webServer'], (child) => {
    const webServer = /** @type {{register: (route: {kind: string, path: string, handler: typeof handle}) => unknown} | undefined} */ (child.get('webServer'))
    if (webServer === undefined) return
    child.effect(() => {
      const registration = webServer.register({ kind: 'exact', path: ROUTE, handler: handle })
      return () => {
        if (typeof registration === 'function') registration()
      }
    })
  })
}

    import * as React from 'react'
    import type { EffectContext } from '../contracts'
    const h = React.createElement

    export interface HeroAppearance {
      badgeText: string
      badgeSize: number
      headlineText: string
      headlineSize: number
    }

    export interface HeroExtras {
      headlinePresets: string[]
      rotatePresets: boolean
      holdSeconds: number
    }

    export type HeroState = HeroAppearance & HeroExtras

    export interface TypewriterOptions {
      startIndex?: number
      skipTyping?: boolean
    }

    interface AdoptionOptions {
      pushBack?: boolean
    }

    /** 与宿主半边一致的偏好路由。 */
    const API = '/dsh-better-gui/neko-hero'
    /** 本包的插件标识，写进自己那张 style 标签便于排查。 */
    const PLUGIN = 'dsh-better-gui'

    /** 客户端镜像的默认值，必须与 index.js 的 DEFAULTS 一致。 */
    const DEFAULTS: HeroAppearance = { badgeText: '猫娘版', badgeSize: 12, headlineText: '', headlineSize: 30 }
    /** 数值滑杆的可选范围。 */
    const RANGE = { badgeSize: [8, 72], headlineSize: [12, 96] }
    /** 文本字段上限：角标要短，标题允许写几轮播句。 */
    const MAX_BADGE_TEXT = 24
    const MAX_HEADLINE_TEXT = 160

    /**
     * 自建预设的浏览器存储键。
     * 预设属于本机 UI 便利数据，不进宿主那份 neko-hero.json：
     * 一是它们随时可增删、不该跟外观设置混在一起，
     * 二是这样不必改动宿主半边、也就不必等 dsh 重启就能生效。
     */
    const PRESET_KEY = 'neko-hero:headline-presets'
    /** 预设条数上限。 */
    const MAX_PRESETS = 300
    /** 「轮播全部预设」开关的存储键。 */
    const ROTATE_KEY = 'neko-hero:rotate-presets'
    /** 「每句停留时长」的存储键。 */
    const HOLD_KEY = 'neko-hero:hold-seconds'
    /** 一次性迁移标记：预设从浏览器搬到宿主文件只做一次。 */
    const MIGRATED_KEY = 'neko-hero:presets-migrated'
    /** 每句停留的默认秒数与可选范围（滑杆粒度 0.1 秒）。 */
    const HOLD_DEFAULT = 5
    const HOLD_RANGE = [1, 10]
    /** 滑杆步进。 */
    const HOLD_STEP = 0.1

    /**
     * 打字机节奏，逐字照搬皮肤插件 orca-link 的常量，
     * 这样自建预设的登场手感跟它自带的轮播完全一致。
     * 唯一的例外是「每句停留」——皮肤写死 20 秒，这里改成滑杆可调（1–10 秒，0.1 粒度）。
     */
    const TYPE_DELAY_MS = 105
    const DELETE_DELAY_MS = 55
    const OPEN_DELAY_MS = 320
    const SEGMENT_GAP_MS = 420

    const STYLE_CSS = [
      '.nk-page{display:flex;flex-direction:column;color:var(--dsw-alias-label-primary)}',
      '.nk-row{border-bottom:.5px solid var(--dsw-alias-border-l2);padding:16px 0;display:flex;flex-direction:column;gap:10px}',
      '.nk-title{color:var(--dsw-alias-label-primary);font-size:14px;line-height:22px}',
      '.nk-desc{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}',
      '.nk-controls{display:flex;align-items:center;gap:12px;flex-wrap:wrap}',
      '.nk-range{flex:1;min-width:180px;max-width:340px;accent-color:var(--dsw-alias-label-primary-bluish)}',
      '.nk-value{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;min-width:52px;font-variant-numeric:tabular-nums}',
      '.nk-input{box-sizing:border-box;width:100%;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:14px;line-height:22px;padding:8px 12px}',
      '.nk-input:focus{outline:none;border-color:var(--dsw-alias-label-primary-bluish)}',
      '.nk-chips{display:flex;flex-wrap:wrap;gap:8px}',
      '.nk-chip{border:.5px solid var(--dsw-alias-border-l2);border-radius:999px;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:12px;line-height:18px;padding:4px 12px;cursor:pointer}',
      '.nk-chip:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.nk-chip-on{border-color:var(--dsw-alias-label-primary-bluish);color:var(--dsw-alias-label-primary-bluish)}',
      '.nk-chipwrap{display:inline-flex;align-items:center;border:.5px solid var(--dsw-alias-border-l2);border-radius:999px;background:var(--dsw-alias-bg-module-platform);overflow:hidden}',
      '.nk-chipwrap-on{border-color:var(--dsw-alias-label-primary-bluish)}',
      '.nk-chip-main{border:none;background:none;color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:12px;line-height:18px;padding:4px 6px 4px 12px;cursor:pointer;white-space:nowrap}',
      '.nk-chipwrap-on .nk-chip-main{color:var(--dsw-alias-label-primary-bluish)}',
      '.nk-chip-del{border:none;background:none;color:var(--dsw-alias-label-caption);font-family:inherit;font-size:14px;line-height:18px;padding:4px 10px 4px 0;cursor:pointer}',
      '.nk-chip-del:hover{color:var(--dsw-alias-label-primary)}',
      '.nk-btn:disabled{cursor:default;opacity:.5}',
      '.nk-badge{border:.5px solid var(--dsw-alias-interactive-bg-hover);border-radius:999px;background:var(--dsw-alias-state-business-tertiary);color:var(--dsw-alias-label-primary-bluish);font-family:var(--ds-font-family-code,monospace);font-weight:500;white-space:nowrap;display:inline-block}',
      '.nk-actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding-top:16px}',
      '.nk-btn{border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:13px;line-height:20px;padding:6px 14px;cursor:pointer}',
      '.nk-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.nk-toggle{display:inline-flex;align-items:center;gap:8px;color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;cursor:pointer;user-select:none}',
      '.nk-toggle input{accent-color:var(--dsw-alias-label-primary-bluish);cursor:pointer}',
      '.nk-hint{color:var(--dsw-alias-label-caption);font-size:12px;line-height:18px}',
    ].join('')

    /** 当前偏好（模块级单例：皮肤与设置页共享同一份）。 */
    let state: HeroAppearance = { ...DEFAULTS }
    /** 订阅者集合，设置页用它跟随实时变化。 */
    const subscribers = new Set<() => void>()
    /**
     * 三张样式表：
     *  skinEl  —— 角标与标题的字号/隐藏规则，随偏好变化
     *  typeEl  —— 只放标题 ::before 的 content，打字机每敲一个字只改这张
     *  uiEl    —— 设置页界面样式
     * 拆开是为了打字过程中不要整张皮肤表反复重建。
     */
    let skinEl: HTMLStyleElement | null = null
    let typeEl: HTMLStyleElement | null = null
    let uiEl: HTMLStyleElement | null = null
    /** 防抖写盘句柄。 */
    let saveTimer = 0
    /** 是否已经发起过首次读取。 */
    let loaded = false
    /** 用户自建标题预设（浏览器本地）。 */
    let presets = readPresets()
    /** 是否轮播全部预设。 */
    let rotatePresets = readRotateFlag()
    /** 每句停留多少秒。 */
    let holdSeconds = readHoldSeconds()
    /** 打字机的计时器集合、代次（换代即作废旧链路）与当前词组签名。 */
    const twTimers = new Set<ReturnType<typeof setTimeout>>()
    let twGeneration = 0
    let twSignature = ''
    /** 当前已「敲出来」的文字。 */
    let typedText = ''
    /** 打字机正在跑的词组、当前下标与所处阶段（typing / holding / erasing / gap）。 */
    let twPhrases: string[] = []
    let twIndex = 0
    let twPhase: '' | 'typing' | 'holding' | 'erasing' | 'gap' = ''

    /**
     * 把数值夹进闭区间并取整。
     * @param value 任意输入。
     * @param fallback 非数值时的默认值。
     * @param min 下界（含）。
     * @param max 上界（含）。
     * @returns 夹紧后的整数。
     */
    function clampInt(value: unknown, fallback: number, min: number, max: number): number {
      const num = typeof value === 'number' ? value : Number.NaN
      if (!Number.isFinite(num)) return fallback
      return Math.min(max, Math.max(min, Math.round(num)))
    }

    /**
     * 读取自建预设；存储缺失、被改坏或不可用时一律安静回落到空列表。
     * @returns 去重后的预设数组。
     */
    function readPresets() {
      try {
        const raw = window.localStorage.getItem(PRESET_KEY)
        if (raw === null || raw === '') return []
        const list = JSON.parse(raw)
        if (!Array.isArray(list)) return []
        const seen = new Set<string>()
        const out: string[] = []
        for (const item of list) {
          if (typeof item !== 'string') continue
          const text = item.trim().slice(0, MAX_HEADLINE_TEXT)
          if (text === '' || seen.has(text)) continue
          seen.add(text)
          out.push(text)
          if (out.length >= MAX_PRESETS) break
        }
        return out
      } catch {
        return []
      }
    }

    /**
     * 写回自建预设；浏览器拒绝写入时只影响下次打开，本次仍可用。
     * @param list 完整预设数组。
     */
    function writePresets(list: string[]): void {
      try {
        window.localStorage.setItem(PRESET_KEY, JSON.stringify(list))
      } catch {
        /* 隐私模式或配额不足：本次会话内仍然生效 */
      }
    }

    /**
     * 归一预设数组，规则与宿主半边一致。
     * @param value 任意输入。
     * @returns 干净的预设数组。
     */
    function sanitizePresets(value: unknown): string[] {
      if (!Array.isArray(value)) return []
      const seen = new Set<string>()
      const out: string[] = []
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
     * 是否已经做过「预设搬到宿主」的一次性迁移。
     * @returns 已迁移为 true。
     */
    function migratedPresets() {
      try {
        return window.localStorage.getItem(MIGRATED_KEY) === '1'
      } catch {
        return true
      }
    }

    /** 记下迁移已完成，避免删空预设后被旧值复活。 */
    function markPresetsMigrated() {
      try {
        window.localStorage.setItem(MIGRATED_KEY, '1')
      } catch {
        /* 标记写不进就当作未迁移，下次再试 */
      }
    }

    /**
     * 读取「轮播全部预设」开关。
     * @returns 开关状态。
     */
    function readRotateFlag() {
      try {
        return window.localStorage.getItem(ROTATE_KEY) === '1'
      } catch {
        return false
      }
    }

    /**
     * 写回「轮播全部预设」开关。
     * @param value 新状态。
     */
    function writeRotateFlag(value: boolean): void {
      try {
        window.localStorage.setItem(ROTATE_KEY, value ? '1' : '0')
      } catch {
        /* 同 writePresets：本次会话内仍然生效 */
      }
    }

    /**
     * 把停留秒数夹进范围并对齐到 0.1 秒。
     * 单独于 clampInt 存在：滑杆是小数粒度，取整会把 3.4 吃成 3。
     * @param value 任意输入。
     * @returns 一位小数的秒数。
     */
    function clampHold(value: unknown): number {
      const num = typeof value === 'number' ? value : Number(value)
      if (!Number.isFinite(num)) return HOLD_DEFAULT
      const clamped = Math.min(HOLD_RANGE[1], Math.max(HOLD_RANGE[0], num))
      return Math.round(clamped * 10) / 10
    }

    /**
     * 秒数的显示形态：整数不带小数点，其余保留一位。
     * @param value 秒数。
     * @returns 展示用字符串。
     */
    function formatHold(value: number): string {
      return Number.isInteger(value) ? String(value) : value.toFixed(1)
    }

    /**
     * 读取每句停留秒数；缺失或越界时回落到默认值。
     * @returns 秒数。
     */
    function readHoldSeconds() {
      try {
        const raw = window.localStorage.getItem(HOLD_KEY)
        if (raw === null || raw === '') return HOLD_DEFAULT
        return clampHold(Number(raw))
      } catch {
        return HOLD_DEFAULT
      }
    }

    /**
     * 写回每句停留秒数。
     * @param value 新秒数。
     */
    function writeHoldSeconds(value: number): void {
      try {
        window.localStorage.setItem(HOLD_KEY, String(value))
      } catch {
        /* 同 writePresets：本次会话内仍然生效 */
      }
    }

    /**
     * 归一化一份偏好，规则与宿主半边一致。
     * @param input 服务端返回的对象或本地部分补丁。
     * @returns 四个字段都合法的副本。
     */
    function sanitize(input: unknown): HeroAppearance {
      const src = (input !== null && typeof input === 'object' ? input : {}) as Partial<HeroAppearance>
      return {
        badgeText: typeof src.badgeText === 'string' ? src.badgeText.slice(0, MAX_BADGE_TEXT) : DEFAULTS.badgeText,
        badgeSize: clampInt(src.badgeSize, DEFAULTS.badgeSize, RANGE.badgeSize[0], RANGE.badgeSize[1]),
        headlineText: typeof src.headlineText === 'string' ? src.headlineText.slice(0, MAX_HEADLINE_TEXT) : DEFAULTS.headlineText,
        headlineSize: clampInt(src.headlineSize, DEFAULTS.headlineSize, RANGE.headlineSize[0], RANGE.headlineSize[1]),
      }
    }

    /**
     * 把一段文字转成安全的 CSS 字符串字面量。
     * @param value 原文。
     * @returns 可直接放进 `content:` 的双引号字面量。
     */
    function cssQuote(value: unknown): string {
      const escaped = String(value)
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/</g, '\\3c ')
      return `"${escaped}"`
    }

    /**
     * 把标题文案拆成轮播句组；`|` 分隔。总长度已由输入字段限制，不再另设句数上限。
     * 同一条内的重复句在这里去掉，避免随机下标变了、屏幕文字却没变。
     * @param value 原始输入。
     * @returns 非空句子数组（空输入得到空数组）。
     */
    function splitHeadline(value: unknown): string[] {
      const seen = new Set<string>()
      return String(value)
        .split('|')
        .map((part) => part.trim())
        .filter((part) => {
          if (part === '' || seen.has(part)) return false
          seen.add(part)
          return true
        })
    }

    /**
     * 按当前偏好生成覆盖 Hero 的样式。
     *
     * 标题这块有个坑必须绕开：orca-link 皮肤对同一个 span 用了 `::after` 画
     * 闪烁光标，选择器优先级远高于本包，所以任何写在那里的 `content` 都会被
     * 覆盖成空（曾表现为「点了文案标题直接消失」）。因此自定义标题一律走
     * `::before`——皮肤没占用它——原有光标继续跟着新文字闪。
     *
     * @param s 归一后的偏好。
     * @returns CSS 文本。
     */
    function buildSkin(s: HeroAppearance): string {
      const parts: string[] = []

      // 角标：原文案 12px/18px、内边距 1px 7px 0。放大时按比例给内边距，
      // 否则字变大、左右留白不变会显得挤在胶囊里。
      const bSize = s.badgeSize
      const bLine = Math.round(bSize * 1.5)
      const bPadY = Math.max(1, Math.round(bSize * 0.08))
      const bPadX = Math.max(7, Math.round(bSize * 0.58))
      const bPadB = Math.max(0, Math.round(bSize * 0.05))
      const bPadding = `padding:${bPadY}px ${bPadX}px ${bPadB}px!important`
      if (s.badgeText !== '') {
        // font-size:0 让原文字零宽退出，::after 用新文案按目标字号重新排。
        parts.push(`[class*="previewBadge"]{font-size:0!important;line-height:0!important;${bPadding}}`)
        parts.push(
          `[class*="previewBadge"]::after{content:${cssQuote(s.badgeText)};display:inline-block;` +
            `font-size:${bSize}px;line-height:${bLine}px}`,
        )
      } else {
        // 留空 = 只改字号、保留系统原文。
        parts.push(`[class*="previewBadge"]{font-size:${bSize}px!important;line-height:${bLine}px!important;${bPadding}}`)
      }

      // 首页标题。与皮肤同构地取「titleGroup 下不是角标的那个 span」：
      // 皮肤的打字机把轮播文案写进它的 textContent，所以它就是要覆盖的目标。
      // 这里只发「结构」——是否隐身、::before 怎么排；真正的文字由 typeEl 提供，
      // 打字过程中不必重建这张表。
      const hSize = s.headlineSize
      const headlineSel = '[class*="titleGroup"]>span:not([class*="previewBadge"])'
      if (headlinePhrases(s).length > 0) {
        // 有自定义/轮播文案：原文按 0 号字退出，文字交给 ::before。
        parts.push(`${headlineSel}{font-size:0!important}`)
        parts.push(
          `${headlineSel}::before{display:inline-block;` +
            `font-size:${hSize}px;line-height:1.07;white-space:nowrap}`,
        )
      } else {
        // 没自定义文案：只把字号顶上去，系统原文与皮肤的打字机轮播照常。
        parts.push(`${headlineSel}{font-size:${hSize}px!important}`)
      }

      return `/* neko-hero skin */\n${parts.join('\n')}`
    }

    /**
     * 当前该显示哪几句：优先「轮播全部预设」，否则用输入框自己的文案。
     * 两条路径都支持用 | 拆成多句。
     * @param s 要计算的偏好（默认取当前生效值）。
     * @returns 词组；空数组表示不接管，交还系统/皮肤。
     */
    function headlinePhrases(s: HeroAppearance = state): string[] {
      if (rotatePresets && presets.length > 0) {
        const out: string[] = []
        const seen = new Set<string>()
        for (const preset of presets) {
          for (const phrase of splitHeadline(preset)) {
            // 不同预设也可能拆出同一句；池按文本去重才真正保证不连播同句。
            if (seen.has(phrase)) continue
            seen.add(phrase)
            out.push(phrase)
          }
        }
        return out
      }
      return splitHeadline(s.headlineText)
    }

    /** 重新生成皮肤样式表。 */
    function applySkin() {
      if (skinEl !== null) skinEl.textContent = buildSkin(state)
    }

    /** 通知所有订阅者（设置页据此重渲染）。 */
    function notify() {
      for (const fn of [...subscribers]) {
        try {
          fn()
        } catch (error) {
          console.error('neko-hero subscriber crashed:', error)
        }
      }
    }

    /**
     * 本地立即生效（拖动滑杆时不等待写盘）。
     * @param patch 部分偏好。
     */
    function applyLocal(patch: Partial<HeroAppearance>): void {
      state = sanitize({ ...state, ...patch })
      applySkin()
      syncHeadline()
      notify()
    }

    /** 按当前文字重排标题：只有一句就静态显示，多句才开打字机。 */
    function syncHeadline() {
      const phrases = headlinePhrases()
      const signature = JSON.stringify(phrases)
      if (signature === twSignature) {
        // 词组没变（比如只是在拖字号）：保留当前画面，别把正在敲的字重新敲一遍。
        applySkin()
        renderTyped(typedText)
        return
      }
      twSignature = signature
      if (phrases.length <= 1) {
        clearTypewriter()
        typedText = phrases.length === 1 ? phrases[0] : ''
        renderTyped(typedText)
        return
      }
      startTypewriter(phrases)
    }

    /**
     * 把当前进度写进 typeEl；空串等于撤掉 ::before。
     * @param value 已敲出的文字。
     */
    function renderTyped(value: string): void {
      typedText = value
      if (typeEl === null) return
      if (value === '') {
        typeEl.textContent = ''
        return
      }
      typeEl.textContent =
        '[class*="titleGroup"]>span:not([class*="previewBadge"])::before{content:' +
        `${cssQuote(value)}}`
    }

    /** 停掉打字机并作废在途的定时器。 */
    function clearTypewriter() {
      twGeneration += 1
      for (const timer of twTimers) clearTimeout(timer)
      twTimers.clear()
      twPhase = ''
      twPhrases = []
    }

    /**
     * 排一个只属于本代次的定时器。
     * @param fn 回调。
     * @param delay 毫秒。
     * @param token 代次。
     */
    function scheduleType(fn: () => void, delay: number, token: number): void {
      const timer = setTimeout(() => {
        twTimers.delete(timer)
        if (token === twGeneration) fn()
      }, delay)
      twTimers.add(timer)
    }

    /**
     * O(1) 随机选取下一句；已知当前下标时从其余项中等概率选择，避免同项连播。
     * 不洗牌、不复制数组，预设从几条增长到几百条都不会增加单次切换开销。
     */
    function randomPhraseIndex(length: number, previous = -1, random: () => number = Math.random): number {
      if (length <= 1) return 0
      const unit = Math.min(1 - Number.EPSILON, Math.max(0, random()))
      if (!Number.isInteger(previous) || previous < 0 || previous >= length) {
        return Math.floor(unit * length)
      }
      const offset = Math.floor(unit * (length - 1))
      return offset >= previous ? offset + 1 : offset
    }

    /**
     * 按字符簇切分，避免把 emoji / 组合字拆成半个。
     * @param value 原文。
     * @returns 字符簇数组。
     */
    function splitGraphemes(value: string): string[] {
      if (typeof Intl.Segmenter === 'function') {
        const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
        return Array.from(segmenter.segment(value), ({ segment }) => segment)
      }
      return Array.from(value)
    }

    /**
     * 打字机主循环：敲出来 → 停一会儿 → 逐字删掉 → 随机下一句。
     * 打字节奏与皮肤一致；「停一会儿」的时长由每句停留滑杆决定。
     * 减少动态效果时直接静态显示，不跑动画。
     * @param phrases 词组。
     * @param options 可选：startIndex 从第几句开始；skipTyping 直接整句显示（改停留时长时用，避免重敲）。
     */
    function startTypewriter(phrases: string[], options: TypewriterOptions = {}): void {
      clearTypewriter()
      const token = twGeneration
      twPhrases = phrases
      twIndex = options.startIndex !== undefined
        ? options.startIndex % phrases.length
        : randomPhraseIndex(phrases.length)

      const reducedMotion =
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
      if (reducedMotion) {
        twPhase = 'holding'
        typedText = phrases[twIndex]
        renderTyped(typedText)
        return
      }

      const eraseThen = (graphemes: string[], onDone: () => void): void => {
        twPhase = 'erasing'
        let left = graphemes.length
        const step = () => {
          left -= 1
          renderTyped(graphemes.slice(0, left).join(''))
          if (left > 0) scheduleType(step, DELETE_DELAY_MS, token)
          else onDone()
        }
        scheduleType(step, DELETE_DELAY_MS, token)
      }

      const holdThenErase = (graphemes: string[]): void => {
        twPhase = 'holding'
        scheduleType(
          () => eraseThen(graphemes, () => scheduleType(next, SEGMENT_GAP_MS, token)),
          holdSeconds * 1000,
          token,
        )
      }

      const typePhrase = (text: string): void => {
        twPhase = 'typing'
        const graphemes = splitGraphemes(text)
        let length = 0
        const step = () => {
          length += 1
          renderTyped(graphemes.slice(0, length).join(''))
          if (length < graphemes.length) scheduleType(step, TYPE_DELAY_MS, token)
          else holdThenErase(graphemes)
        }
        step()
      }

      function next() {
        twIndex = randomPhraseIndex(phrases.length, twIndex)
        twPhase = 'gap'
        scheduleType(() => typePhrase(phrases[twIndex]), OPEN_DELAY_MS, token)
      }

      if (options.skipTyping === true) {
        // 已经在屏幕上的整句：不重敲，直接从「停留」续上。
        const text = phrases[twIndex]
        typedText = text
        renderTyped(text)
        holdThenErase(splitGraphemes(text))
        return
      }

      twPhase = 'gap'
      scheduleType(() => typePhrase(phrases[twIndex]), OPEN_DELAY_MS, token)
    }

    /**
     * 调整每句停留时长；若此刻正停在某句上，立刻按新时长重排这次停留。
     * @param value 秒。
     */
    function setHoldSeconds(value: unknown): void {
      const next = clampHold(value)
      if (holdSeconds === next) return
      holdSeconds = next
      writeHoldSeconds(holdSeconds)
      schedulePersist()
      if (twPhase === 'holding' && twPhrases.length > 0) {
        startTypewriter(twPhrases, { startIndex: twIndex, skipTyping: true })
      }
      notify()
    }

    /**
     * 把当前完整偏好写回宿主；失败不影响已经生效的本地观感。
     * 预设/轮播开关/停留时长也一起写——它们原本只在 localStorage，
     * 一旦清站点数据或换浏览器就没了，这也是这次事故的根源。
     */
    async function persist() {
      try {
        const res = await fetch(API, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...state,
            headlinePresets: presets,
            rotatePresets,
            holdSeconds,
          }),
        })
        if (!res.ok) return
        const next = await res.json()
        if (next !== null && typeof next === 'object') {
          state = sanitize(next)
          adoptServerExtras(next, { pushBack: false })
          applySkin()
          syncHeadline()
          notify()
        }
      } catch {
        /* 离线或宿主未就绪：本地观感保留，下次改动会再写一次 */
      }
    }

    /** 防抖写盘（预设/开关这类低频改动走它）。 */
    function schedulePersist() {
      if (saveTimer !== 0) clearTimeout(saveTimer)
      saveTimer = setTimeout(() => {
        saveTimer = 0
        void persist()
      }, 350)
    }

    /**
     * 采用宿主返回的预设/开关/停留时长。
     * 旧宿主没有这三个字段——此时保持浏览器里的值不动，行为与升级前一致。
     * @param raw 宿主返回的原始对象。
     * @param options pushBack 为 true 时，把浏览器里的值迁移上传。
     */
    function adoptServerExtras(raw: Partial<HeroState>, options: AdoptionOptions = {}): void {
      const hasPresets = Array.isArray(raw.headlinePresets)
      const serverPresets = hasPresets ? sanitizePresets(raw.headlinePresets) : []

      // 首次迁移：宿主还没我们的预设、浏览器里却有——此时以浏览器为准，
      // 把预设连同轮播开关/停留时长整组抬上去，绝不能用宿主的空值反覆盖。
      if (hasPresets && serverPresets.length === 0 && !migratedPresets() && presets.length > 0) {
        markPresetsMigrated()
        if (options.pushBack !== false) schedulePersist()
        return
      }

      if (hasPresets) {
        presets = serverPresets
        writePresets(presets)
      }
      if (typeof raw.rotatePresets === 'boolean') rotatePresets = raw.rotatePresets
      if (raw.holdSeconds !== undefined) holdSeconds = clampHold(raw.holdSeconds)
    }

    /**
     * 把当前输入存成一条预设（与「不修改」平级）。
     * @param raw 输入框里的原文。
     */
    function savePreset(raw: unknown): void {
      const text = String(raw).trim().slice(0, MAX_HEADLINE_TEXT)
      if (text === '' || presets.includes(text) || presets.length >= MAX_PRESETS) return
      presets = [...presets, text]
      writePresets(presets)
      markPresetsMigrated()
      schedulePersist()
      // 开着「轮播全部预设」时，新存的这条要马上加入轮播队列。
      syncHeadline()
      notify()
    }

    /**
     * 删掉一条预设；只动预设列表，不改当前生效的文案。
     * @param text 预设原文。
     */
    function deletePreset(text: string): void {
      const next = presets.filter((item) => item !== text)
      if (next.length === presets.length) return
      presets = next
      writePresets(presets)
      markPresetsMigrated()
      schedulePersist()
      syncHeadline()
      notify()
    }

    /**
     * 切换「轮播全部预设」。
     * @param value 新状态。
     */
    function setRotatePresets(value: unknown): void {
      const next = value === true
      if (rotatePresets === next) return
      rotatePresets = next
      writeRotateFlag(rotatePresets)
      schedulePersist()
      syncHeadline()
      notify()
    }

    /**
     * 应用一处改动：先本地生效，再防抖落盘。
     * @param patch 部分偏好。
     */
    function update(patch: Partial<HeroAppearance>): void {
      applyLocal(patch)
      if (saveTimer !== 0) clearTimeout(saveTimer)
      saveTimer = setTimeout(() => {
        saveTimer = 0
        void persist()
      }, 350)
    }

    /** 从宿主读取已保存的偏好。 */
    async function load() {
      try {
        const res = await fetch(API, { cache: 'no-store' })
        if (!res.ok) return
        const next = await res.json()
        if (next !== null && typeof next === 'object') {
          state = sanitize(next)
          adoptServerExtras(next, { pushBack: true })
          applySkin()
          syncHeadline()
          notify()
        }
      } catch {
        /* 读不到就用默认值，皮肤仍然是「猫娘版」 */
      }
    }

    /**
     * 一行设置项的外壳。
     * @param title 标题。
     * @param desc 说明。
     * @param children 控件。
     * @returns 行元素。
     */
    function row(title: string, desc: string, children: React.ReactNode): React.ReactNode {
      return h(
        'div',
        { className: 'nk-row', key: title },
        h('div', { className: 'nk-title' }, title),
        h('div', { className: 'nk-desc' }, desc),
        children,
      )
    }

    /** 设置页：角标文案 / 角标字号 / 首页标题 / 标题字号 / 恢复默认。 */
    export function NekoHeroSection() {
      const [snap, setSnap] = React.useState({ ...state })

      React.useEffect(() => {
        const onChange = () => setSnap({ ...state })
        subscribers.add(onChange)
        if (!loaded) {
          loaded = true
          void load()
        }
        return () => {
          subscribers.delete(onChange)
        }
      }, [])

      const badgeText = snap.badgeText
      const previewText = badgeText !== '' ? badgeText : '预览版'
      const previewStyle = {
        fontSize: `${snap.badgeSize}px`,
        lineHeight: `${Math.round(snap.badgeSize * 1.5)}px`,
        padding: `${Math.max(1, Math.round(snap.badgeSize * 0.08))}px ${Math.max(7, Math.round(snap.badgeSize * 0.58))}px`,
      }
      // 轮播时标题由预设队列决定，输入框与胶囊都不代表「当前显示的那句」，所以不高亮任何一条。
      const rotating = rotatePresets && presets.length > 0

      return h(
        'div',
        { className: 'nk-page' },

        row(
          '角标文案',
          '新建会话页标题右侧的小角标。留空则保留系统原文（预览版）。',
          h('input', {
            className: 'nk-input',
            type: 'text',
            value: badgeText,
            maxLength: MAX_BADGE_TEXT,
            placeholder: '猫娘版',
            'aria-label': '角标文案',
            onChange: (event) => update({ badgeText: event.target.value }),
          }),
        ),

        row(
          '角标字号',
          '拖动滑杆立即预览，右侧是真实胶囊样式的等比预览。',
          h(
            'div',
            { className: 'nk-controls' },
            h('input', {
              className: 'nk-range',
              type: 'range',
              min: RANGE.badgeSize[0],
              max: RANGE.badgeSize[1],
              step: 1,
              value: snap.badgeSize,
              'aria-label': '角标字号',
              onChange: (event) => update({ badgeSize: Number(event.target.value) }),
            }),
            h('span', { className: 'nk-value' }, `${snap.badgeSize} px`),
            h('span', { className: 'nk-badge', style: previewStyle }, previewText),
          ),
        ),

        row(
          '首页标题文案',
          '选「不修改」保留皮肤自带的轮播；输入框里写你自己的文案后可存成预设，最多 300 条。用 | 分隔多句可轮播。',
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
            h(
              'div',
              { className: 'nk-controls' },
              h('input', {
                className: 'nk-input',
                style: { flex: '1 1 220px', width: 'auto' },
                type: 'text',
                value: snap.headlineText,
                maxLength: MAX_HEADLINE_TEXT,
                placeholder: '留空 = 不修改（保留皮肤轮播）',
                'aria-label': '首页标题文案',
                onChange: (event) => update({ headlineText: event.target.value }),
              }),
              h(
                'button',
                {
                  type: 'button',
                  className: 'nk-btn',
                  disabled: snap.headlineText.trim() === '' || presets.includes(snap.headlineText.trim()) || presets.length >= MAX_PRESETS,
                  onClick: () => savePreset(snap.headlineText),
                },
                presets.includes(snap.headlineText.trim())
                  ? '已保存'
                  : presets.length >= MAX_PRESETS ? `已达 ${MAX_PRESETS} 条上限` : '保存为预设',
              ),
            ),
            h(
              'div',
              { className: 'nk-chips' },
              // 「不修改」固定第一条：清空文案 = 交还给皮肤自己的轮播。
              h(
                'button',
                {
                  key: '__none__',
                  type: 'button',
                  className: (snap.headlineText.trim() === '' && !rotating) ? 'nk-chip nk-chip-on' : 'nk-chip',
                  onClick: () => update({ headlineText: '' }),
                },
                '不修改',
              ),
              ...presets.map((text) =>
                h(
                  'span',
                  { key: text, className: (snap.headlineText.trim() === text && !rotating) ? 'nk-chipwrap nk-chipwrap-on' : 'nk-chipwrap' },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'nk-chip-main',
                      onClick: () => update({ headlineText: text }),
                    },
                    text.replace(/\|/g, ' ／ '),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'nk-chip-del',
                      'aria-label': `删除预设：${text.replace(/\|/g, ' ／ ')}`,
                      title: '删除这条预设',
                      onClick: () => deletePreset(text),
                    },
                    '×',
                  ),
                ),
              ),
            ),
            h(
              'label',
              { className: 'nk-toggle' },
              h('input', {
                type: 'checkbox',
                checked: rotatePresets,
                onChange: (event) => setRotatePresets(event.target.checked),
              }),
              h(
                'span',
                null,
                `轮播全部预设${presets.length > 0 ? `（${presets.length} 条，像皮肤那样逐字敲）` : '（还没有预设）'}`,
              ),
            ),
            rotating
              ? h('div', { className: 'nk-desc' }, '轮播中：从预设拆出的句子池里随机抽取，同一句不会连续出现；输入框内容暂不生效。')
              : null,
          ),
        ),

        row(
          '标题字号',
          '自定义文案与皮肤自带轮播都按这个字号排版；默认 30px 与原皮肤一致，关掉皮肤后系统原文是 26px。',
          h(
            'div',
            { className: 'nk-controls' },
            h('input', {
              className: 'nk-range',
              type: 'range',
              min: RANGE.headlineSize[0],
              max: RANGE.headlineSize[1],
              step: 1,
              value: snap.headlineSize,
              'aria-label': '标题字号',
              onChange: (event) => update({ headlineSize: Number(event.target.value) }),
            }),
            h('span', { className: 'nk-value' }, `${snap.headlineSize} px`),
          ),
        ),

        row(
          '每句停留',
          `轮播时一句敲完后停多久再开始删。${HOLD_RANGE[0]}–${HOLD_RANGE[1]} 秒，0.1 步进；拖动时当前这一句会立刻按新时长重排。`,
          h(
            'div',
            { className: 'nk-controls' },
            h('input', {
              className: 'nk-range',
              type: 'range',
              min: HOLD_RANGE[0],
              max: HOLD_RANGE[1],
              step: HOLD_STEP,
              value: holdSeconds,
              'aria-label': '每句停留秒数',
              onChange: (event) => setHoldSeconds(Number(event.target.value)),
            }),
            h('span', { className: 'nk-value' }, `${formatHold(holdSeconds)} 秒`),
          ),
        ),

        h(
          'div',
          { className: 'nk-actions' },
          h(
            'button',
            {
              type: 'button',
              className: 'nk-btn',
              onClick: () => update({ ...DEFAULTS }),
            },
            '恢复默认',
          ),
          h(
            'span',
            { className: 'nk-hint' },
            '角标、标题、预设与轮播设置均保存在本机 ~/.dsh/neko-hero/，不会随插件发布。',
          ),
        ),
      )
    }

    /**
     * 挂载皮肤并读取本机偏好；返回完整清理函数。
     */
    export function mountNekoHero(): () => void {
      if (typeof document === 'undefined') return () => {}
      // 界面样式（静态）与皮肤（随偏好变化）分开两张表，避免拖动滑杆时反复重写界面 CSS。
      uiEl = document.createElement('style')
      uiEl.dataset.plugin = PLUGIN
      uiEl.textContent = STYLE_CSS
      document.head.appendChild(uiEl)

      skinEl = document.createElement('style')
      skinEl.dataset.plugin = PLUGIN
      skinEl.dataset.pluginSkin = 'hero'
      document.head.appendChild(skinEl)

      // 打字机专用的极薄样式表：只承载 ::before 的 content。
      typeEl = document.createElement('style')
      typeEl.dataset.plugin = PLUGIN
      typeEl.dataset.pluginSkin = 'hero-typed'
      document.head.appendChild(typeEl)

      const dispose = () => {
        if (saveTimer !== 0) {
          clearTimeout(saveTimer)
          saveTimer = 0
        }
        clearTypewriter()
        if (uiEl !== null) uiEl.remove()
        if (skinEl !== null) skinEl.remove()
        if (typeEl !== null) typeEl.remove()
        uiEl = null
        skinEl = null
        typeEl = null
      }

      // 先用默认值把「猫娘版」立刻铺上，再异步用已保存的偏好覆盖，
      // 这样即使宿主路由慢一拍，界面也不会先闪回系统原文。
      applySkin()
      syncHeadline()
      void load()
      return dispose
    }

    export function apply(ctx: EffectContext): void {
      ctx.effect(() => mountNekoHero(), 'dsh-better-gui: neko hero lifecycle')
    }

    // The unified dbg entry owns service injection.
    export const inject: string[] = []
    // 纯函数与预设读写暴露给 node --test 做回归（宿主不消费）。
    export const __test = {
      buildSkin,
      splitHeadline,
      sanitize,
      savePreset,
      deletePreset,
      listPresets: () => [...presets],
      setRotatePresets,
      isRotatePresets: () => rotatePresets,
      setHoldSeconds,
      getHoldSeconds: () => holdSeconds,
      headlinePhrases,
      randomPhraseIndex,
      splitGraphemes,
      clearTypewriter,
      adoptServerExtras,
      sanitizePresets,
    }

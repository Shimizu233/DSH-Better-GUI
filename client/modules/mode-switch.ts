    import * as react from 'react'
    import * as jsxRuntime from 'react/jsx-runtime'
    declare const require: (id: string) => any
    const { useState, useEffect, useRef, useCallback, useSyncExternalStore } = react
    const jsx = jsxRuntime.jsx
    const jsxs = jsxRuntime.jsxs

    // Portal so the panel escapes the header's overflow/transform box, which
    // otherwise clips a fixed-position child (header rows use transforms).
    let createPortal: typeof import('react-dom').createPortal | null = null
    try {
      const reactDom = require(`react-dom`)
      if (reactDom !== null && typeof reactDom.createPortal === `function`) createPortal = reactDom.createPortal
    } catch { /* fall back to inline rendering */ }

    // ---------------------------------------------------------------- styles
    const STYLE_ID = `dsh-better-gui/mode-switch.css`
    const CSS = `
.dms-chip{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 9px;border-radius:13px;
  border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.35));background:transparent;color:inherit;
  font:inherit;font-size:12px;line-height:1;cursor:pointer;white-space:nowrap;max-width:210px;overflow:hidden}
.dms-chip:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12))}
.dms-chip[data-open="true"]{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.16))}
.dms-chip:disabled{opacity:.55;cursor:default}
.dms-chip-name{overflow:hidden;text-overflow:ellipsis}
.dms-chip-caret{opacity:.55;font-size:9px;line-height:1}
.dms-panel{position:fixed;z-index:1200;min-width:220px;max-width:310px;padding:6px;border-radius:10px;
  background:var(--dsw-alias-bg-layer-3,#1f1f22);border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));
  box-shadow:0 10px 30px rgba(0,0,0,.38);max-height:min(60vh,420px);overflow:auto}
.dms-row{display:flex;flex-direction:column;gap:2px;padding:6px 8px;border-radius:6px;cursor:pointer;color:inherit}
.dms-row:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14))}
.dms-row[data-current="true"]{background:var(--dsw-alias-interactive-bg-selected,rgba(100,150,255,.18))}
.dms-row-name{font-size:13px;line-height:1.35}
.dms-row-desc{font-size:11px;line-height:1.4;opacity:.62;white-space:normal}
.dms-note{font-size:11px;opacity:.75;padding:5px 8px}
.dms-note[data-error="true"]{color:var(--dsw-alias-state-error-primary,#e5645b);opacity:1}
`
    function ensureStyle(): HTMLStyleElement | null {
      if (typeof document === `undefined`) return null
      const existing = document.querySelector<HTMLStyleElement>(`style[data-plugin-css="${STYLE_ID}"]`)
      if (existing !== null) return existing
      const tag = document.createElement(`style`)
      tag.dataset.plugin = `dsh-better-gui`
      tag.dataset.pluginCss = STYLE_ID
      tag.textContent = CSS
      document.head.appendChild(tag)
      return tag
    }

    // ------------------------------------------------------------- constants
    // Renames applied by this plugin (not by dsh's locale dictionaries), so they
    // survive upgrades.
    const RENAME: Record<string, string> = { standard: `标准模式喵`, cordis: `创造模式喵` }
    // Built-in presets publish no `description` in the roster: dsh keeps theirs
    // in its own locale dictionaries, which is why they showed up blank. These
    // mirror the shipped Chinese copy so every row reads the same.
    const DESCRIPTION: Record<string, string> = {
      standard: `处理代码、文件和资料，适合大多数任务。Agent 会按需使用检索、编辑和终端等工具。`,
      cordis: `用对话定制 DSH：让 Agent 编写插件，添加新功能或界面；也能组合工具和提示词，创建自己的模式。`,
    }
    // Kept out of the picker; still reachable by the model via mode_switch.
    const HIDDEN = new Set([`minimal`, `ptc`])
    const FALLBACK_LABEL = `模式`

    const displayName = (row: any) => RENAME[row?.id] ?? row?.name ?? row?.id ?? ``
    /** Roster description when present; the built-in copy otherwise. */
    const displayDesc = (row: any) => {
      const own = row?.description
      if (typeof own === `string` && own !== ``) return own
      return DESCRIPTION[row?.id] ?? ``
    }
    const presetIdOf = (session: any) => {
      const value = session?.projectionValues?.agentPreset
      return typeof value === `string` ? value : undefined
    }
    const isObject = (value: any) => value !== null && typeof value === `object`

    /** Normalize either a RemoteResult or a bare roster into { presets } rows. */
    function rowsOf(result: any) {
      if (!isObject(result)) return { rows: [], error: `模式列表不可用` }
      if (result.ok === false) return { rows: [], error: String(result.error?.message ?? `模式列表不可用`) }
      const payload = result.ok === true ? result.value : result
      const presets = Array.isArray(payload?.presets) ? payload.presets : []
      return { rows: presets.filter((row: any) => !HIDDEN.has(row?.id)), error: null }
    }

    // ------------------------------------------------------------- component
    function ModeChip(props: {
      sessionsStore: any
      listPresets: () => any
      selectPreset: (id: string, preset: string) => any
      sessionId?: string
    }) {
      const { sessionsStore, listPresets, selectPreset, sessionId } = props

      // Subscribe straight to the session store. This is the part the official
      // label got wrong after the upgrade, so it is implemented explicitly here.
      const sessions = useSyncExternalStore(
        (onChange) => {
          if (!isObject(sessionsStore) || typeof sessionsStore.subscribe !== `function`) return () => {}
          const off = sessionsStore.subscribe(onChange)
          return typeof off === `function` ? off : () => {}
        },
        () => (isObject(sessionsStore) && typeof sessionsStore.getSnapshot === `function`
          ? sessionsStore.getSnapshot()
          : undefined),
      )

      const resolvedSessionId = sessionId ?? (isObject(sessions) ? sessions.current : undefined)
      const session = isObject(sessions) && resolvedSessionId !== undefined
        ? sessions.byId?.[resolvedSessionId]
        : undefined
      const presetId = presetIdOf(session)

      const [rows, setRows] = useState<any[] | null>(null)
      const [error, setError] = useState<string | null>(null)
      const [open, setOpen] = useState(false)
      const [busy, setBusy] = useState(false)
      const [pos, setPos] = useState({ top: 0, left: 0 })
      const buttonRef = useRef<HTMLButtonElement | null>(null)

      const refresh = useCallback(() => {
        Promise.resolve()
          .then(() => listPresets())
          .then((result) => {
            const parsed = rowsOf(result)
            setRows(parsed.rows)
            setError(parsed.error)
          })
          .catch((err) => {
            setRows([])
            setError(err instanceof Error ? err.message : String(err))
          })
      }, [listPresets])

      useEffect(() => { refresh() }, [refresh])

      useEffect(() => {
        if (!open) return undefined
        const onPointerDown = (event: MouseEvent) => {
          const target = event.target as Node | null
          const panel = document.getElementById(`dms-panel`)
          if (panel !== null && panel.contains(target)) return
          if (buttonRef.current !== null && buttonRef.current.contains(target)) return
          setOpen(false)
        }
        const onKey = (event: KeyboardEvent) => { if (event.key === `Escape`) setOpen(false) }
        document.addEventListener(`mousedown`, onPointerDown, true)
        document.addEventListener(`keydown`, onKey, true)
        return () => {
          document.removeEventListener(`mousedown`, onPointerDown, true)
          document.removeEventListener(`keydown`, onKey, true)
        }
      }, [open])

      const toggle = () => {
        if (!open && buttonRef.current !== null) {
          const rect = buttonRef.current.getBoundingClientRect()
          const viewport = typeof window !== `undefined` ? window.innerWidth : 1280
          const PANEL_W = 300
          const left = Math.min(Math.max(8, Math.round(rect.right - PANEL_W)), Math.max(8, viewport - PANEL_W - 8))
          setPos({ top: Math.round(rect.bottom + 6), left })
          refresh()
        }
        setOpen((value) => !value)
      }

      const choose = (id: string) => {
        setOpen(false)
        if (id === presetId || busy) return
        if (resolvedSessionId === undefined) {
          setError(`没有活动会话 / no active session`)
          return
        }
        setBusy(true)
        setError(null)
        Promise.resolve()
          .then(() => selectPreset(resolvedSessionId, id))
          .then((result) => {
            setBusy(false)
            if (isObject(result) && result.ok === false) {
              setError(String(result.error?.message ?? `切换失败`))
              return
            }
            refresh()
          })
          .catch((err) => {
            setBusy(false)
            setError(err instanceof Error ? err.message : String(err))
          })
      }

      const current = Array.isArray(rows) ? rows.find((row) => row.id === presetId) : undefined
      const label = current !== undefined
        ? displayName(current)
        : (typeof presetId === `string` && presetId !== `` ? presetId : FALLBACK_LABEL)

      const menu = open
        ? jsx(`div`, {
            id: `dms-panel`,
            className: `dms-panel`,
            style: { top: `${pos.top}px`, left: `${pos.left}px` },
            children: [
              ...(Array.isArray(rows) && rows.length > 0
                ? rows.map((row) =>
                    jsxs(
                      `div`,
                      {
                        className: `dms-row`,
                        'data-current': row.id === presetId ? `true` : `false`,
                        onClick: () => choose(row.id),
                        children: [
                          jsx(`span`, { className: `dms-row-name`, children: displayName(row) }),
                          displayDesc(row) !== ``
                            ? jsx(`span`, { className: `dms-row-desc`, children: displayDesc(row) })
                            : null,
                        ],
                      },
                      row.id,
                    ),
                  )
                : [jsx(`div`, { className: `dms-note`, children: error ?? `正在加载模式…` }, `loading`)]),
              error !== null && Array.isArray(rows) && rows.length > 0
                ? jsx(`div`, { className: `dms-note`, 'data-error': `true`, children: error }, `err`)
                : null,
            ],
          })
        : null

      // Mount the panel on <body> when a portal is available, so no ancestor's
      // overflow/transform can clip or re-anchor it.
      const mountedMenu = menu !== null && createPortal !== null && typeof document !== `undefined`
        ? createPortal(menu, document.body)
        : menu

      return jsxs(react.Fragment, {
        children: [
          jsxs(`button`, {
            ref: buttonRef,
            type: `button`,
            className: `dms-chip`,
            'data-open': open ? `true` : `false`,
            title: error ?? `切换本会话的模式 / switch this session's mode`,
            disabled: busy,
            onClick: toggle,
            children: [
              jsx(`span`, { className: `dms-chip-name`, children: label }),
              jsx(`span`, { className: `dms-chip-caret`, children: open ? `▲` : `▼` }),
            ],
          }),
          mountedMenu,
        ],
      })
    }

    // ----------------------------------------------------------------- plugin
    export const inject = [`slots`, `sessions`, `remote`, `remote.agentPresets`]

    export function mountModeSwitch(ctx: any): () => void {
      const style = ensureStyle()

      const listPresets = () => ctx.remote.agentPresets.list()
      const selectPreset = (id: string, preset: string) => ctx.remote.agentPresets.select(id, preset)

      const register = () =>
        ctx.slots.register(
          {
            name: `conversation.session.header.actions`,
            id: `mode-switch`,
            order: -20,
            // The slot passes the owning session down; fall back to the store's
            // current session when a slot does not supply one.
            inject: (sessionId: any) => ({
              sessionId,
              sessionsStore: ctx.sessions.list,
              listPresets,
              selectPreset,
            }),
          },
          ModeChip,
        )

      // Register through the slot's own injector, mirroring how shipped and
      // community plugins mount header entries.
      const unregister = typeof ctx.slots.inject === `function`
        ? ctx.slots.inject(`conversation.session.header.actions`, register)
        : register()

      try {
        console.info(`[dsh-mode-switch] header mode chip registered`)
      } catch { /* console may be unavailable */ }
      return () => {
        if (typeof unregister === 'function') unregister()
        style?.remove()
      }
    }

    export function apply(ctx: any): void {
      ctx.effect(() => mountModeSwitch(ctx), 'dsh-better-gui: mode switch chip')
    }

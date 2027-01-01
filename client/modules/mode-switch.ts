    import * as react from 'react'
    import * as jsxRuntime from 'react/jsx-runtime'
    import type { ConfigForm, ConfigForms } from '../contracts'
    declare const require: (id: string) => any
    const { useState, useEffect, useRef, useCallback, useId } = react
    const jsx = jsxRuntime.jsx
    const jsxs = jsxRuntime.jsxs

    /** Safely resolve a sibling ConfigForm, rejecting mocks that echo the same form instance. */
    export function tryConfigForm<T>(
      configForms: ConfigForms | undefined,
      namespace: string,
      excludeForm?: unknown,
    ): ConfigForm<T> | undefined {
      if (!configForms || typeof configForms.get !== 'function') return undefined
      try {
        const form = configForms.get<T>(namespace)
        if (!form || form === excludeForm) return undefined
        return form
      } catch {
        return undefined
      }
    }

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
.dms-row:focus-visible{outline:2px solid var(--dsw-alias-border-focus,rgba(100,150,255,.75));outline-offset:-2px}
.dms-row[data-current="true"]{background:var(--dsw-alias-interactive-bg-selected,rgba(100,150,255,.18))}
.dms-row[aria-disabled="true"]{opacity:.55;cursor:default}
.dms-row-name{font-size:13px;line-height:1.35}
.dms-row-desc{font-size:11px;line-height:1.4;opacity:.62;white-space:normal}
.dms-row-desc[data-error="true"]{color:var(--dsw-alias-state-error-primary,#e5645b);opacity:1}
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
    const dictionaries = {
      zh: {
        switchHint: `切换本会话的模式`,
        menuLabel: `本会话模式`,
        listUnavailable: `模式列表不可用`,
        serviceUnavailable: `当前宿主没有模式切换接口`,
        switchFailed: `切换失败`,
        noSession: `没有活动会话`,
        loading: `正在加载模式…`,
      },
      en: {
        switchHint: `Switch this session's mode`,
        menuLabel: `Session mode`,
        listUnavailable: `The mode list is unavailable`,
        serviceUnavailable: `The current Host exposes no mode-switching API`,
        switchFailed: `Switch failed`,
        noSession: `No active session`,
        loading: `Loading modes…`,
      },
    }
    export interface OfficialCopyEntry {
      name: string
      description: string
      fallbackName?: string
      fallbackDescription?: string
    }
    export const OFFICIAL_COPY_KEYS: Record<string, OfficialCopyEntry> = {
      standard: {name: `presetStandardName`, description: `presetStandardDescription`},
      cordis: {name: `presetCordisName`, description: `presetCordisDescription`},
      chat: {name: `presetChatName`, description: `presetChatDescription`},
      ptc: {
        name: `presetAgentName`,
        description: `presetAgentDescription`,
        fallbackName: `presetPtcName`,
        fallbackDescription: `presetPtcDescription`,
      },
      minimal: {name: `presetMinimalName`, description: `presetMinimalDescription`},
    }
    type ModeTranslate = (key: string) => string
    type Presentation = Record<string, {name?: string; hidden?: boolean}>
    /** Resolve an official copy key, falling back across DSH releases (e.g. presetAgentName -> presetPtcName). */
    export function translateOfficialCopy(
      presetT: ModeTranslate,
      primaryKey: string | undefined,
      fallbackKey: string | undefined,
      fallbackValue: string,
    ): string {
      if (primaryKey !== undefined) {
        const value = presetT(primaryKey)
        if (typeof value === `string` && value !== `` && value !== primaryKey) return value
      }
      if (fallbackKey !== undefined) {
        const value = presetT(fallbackKey)
        if (typeof value === `string` && value !== `` && value !== fallbackKey) return value
      }
      return fallbackValue
    }
    const isOfficialPreset = (row: any) =>
      typeof row?.id === `string` && row?.name === undefined && Object.hasOwn(OFFICIAL_COPY_KEYS, row.id)
    const officialName = (id: string, presetT: ModeTranslate, presentation: Presentation) => {
      const override = presentation[id]?.name?.trim()
      if (override) return override.slice(0, 80)
      const entry = OFFICIAL_COPY_KEYS[id]
      return translateOfficialCopy(presetT, entry?.name, entry?.fallbackName, id)
    }
    const displayName = (row: any, presetT: ModeTranslate, presentation: Presentation) => {
      if (isOfficialPreset(row)) return officialName(row.id, presetT, presentation)
      return row?.name ?? row?.id ?? ``
    }
    /** Roster description when present; the built-in copy otherwise. */
    const displayDesc = (row: any, presetT: ModeTranslate) => {
      const own = row?.description
      if (typeof own === `string` && own !== ``) return own
      const entry = OFFICIAL_COPY_KEYS[row?.id]
      return translateOfficialCopy(presetT, entry?.description, entry?.fallbackDescription, ``)
    }
    const presetIdOf = (session: any) => {
      const values = session?.projectionValues
      if (typeof values?.agentPreset !== `string`) return undefined
      if (values.sessionListMetadata?.blank === false && values.agentPresetSelectable === true) return undefined
      return values.agentPreset
    }
    const isObject = (value: any) => value !== null && typeof value === `object`

    /** Normalize either a RemoteResult or a bare roster into { presets } rows. */
    function rowsOf(
      result: any,
      t: ModeTranslate,
      presentation: Presentation,
      chatPolicy?: { managed: boolean; enabled: boolean },
    ) {
      if (!isObject(result)) return { rows: [], error: t(`listUnavailable`) }
      if (result.ok === false) return { rows: [], error: String(result.error?.message ?? t(`listUnavailable`)) }
      const payload = result.ok === true ? result.value : result
      const presets = Array.isArray(payload?.presets) ? payload.presets : []
      const legacyManaged = typeof payload?.legacyEnabled === 'boolean'
      const legacyIds = new Set(Array.isArray(payload?.legacyIds) ? payload.legacyIds : [])
      return {
        rows: presets.filter((row: any) => {
          if (!isOfficialPreset(row)) return true
          if (row.id === `chat` && chatPolicy?.managed === true) {
            return row.isDefault === true || chatPolicy.enabled === true
          }
          if (legacyManaged && legacyIds.has(row.id)) return true
          return presentation[row.id]?.hidden !== true
        }),
        error: null,
      }
    }

    // ------------------------------------------------------------- component
    function ModeChip(props: {
      useSessions: (selector: (state: any) => any) => any
      listPresets: () => any
      selectPreset: (id: string, preset: string) => any
      sessionId: string
      t: ModeTranslate
      presetT: ModeTranslate
      presentation: Presentation
      chatForm?: ConfigForm<{ chatEnabled?: boolean }>
    }) {
      const { useSessions, listPresets, selectPreset, sessionId, t, presetT, presentation, chatForm } = props

      // Use the header slot's official Session standard prop, exactly as the
      // shipped AgentPresetLabel does. The projection update after a successful
      // switch therefore refreshes this replacement without a second store.
      const presetId = useSessions((state: any) => presetIdOf(state?.byId?.[sessionId]))

      const [chatSnap, setChatSnap] = useState(() => chatForm?.getSnapshot())
      useEffect(() => {
        if (!chatForm) {
          setChatSnap(undefined)
          return undefined
        }
        setChatSnap(chatForm.getSnapshot())
        return chatForm.subscribe(() => setChatSnap(chatForm.getSnapshot()))
      }, [chatForm])
      const chatManaged = chatSnap?.status === 'ready'
      const chatEnabled = chatSnap?.value?.chatEnabled === true

      const [rows, setRows] = useState<any[] | null>(null)
      const [error, setError] = useState<string | null>(null)
      const [open, setOpen] = useState(false)
      const [busy, setBusy] = useState(false)
      const [pos, setPos] = useState({ top: 0, left: 0 })
      const buttonRef = useRef<HTMLButtonElement | null>(null)
      const panelRef = useRef<HTMLDivElement | null>(null)
      const rowRefs = useRef<Array<HTMLElement | null>>([])
      const panelId = useId()

      const refresh = useCallback(() => {
        Promise.resolve()
          .then(() => listPresets())
          .then((result) => {
            const parsed = rowsOf(result, t, presentation, { managed: chatManaged, enabled: chatEnabled })
            setRows(parsed.rows)
            setError(parsed.error)
          })
          .catch((err) => {
            setRows([])
            setError(err instanceof Error ? err.message : String(err))
          })
      }, [listPresets, t, presentation, chatManaged, chatEnabled])

      useEffect(() => { if (presetId !== undefined) refresh() }, [refresh, presetId])

      useEffect(() => {
        if (!open || !Array.isArray(rows) || rows.length === 0) return
        const current = rows.findIndex((row) => row.id === presetId && row.broken === undefined)
        const first = rows.findIndex((row) => row.broken === undefined)
        rowRefs.current[current >= 0 ? current : first]?.focus()
      }, [open, rows, presetId])

      useEffect(() => {
        if (!open) return undefined
        const onPointerDown = (event: MouseEvent) => {
          const target = event.target as Node | null
          const panel = panelRef.current
          if (panel !== null && panel.contains(target)) return
          if (buttonRef.current !== null && buttonRef.current.contains(target)) return
          setOpen(false)
        }
        const onKey = (event: KeyboardEvent) => {
          if (event.key !== `Escape`) return
          setOpen(false)
          buttonRef.current?.focus()
        }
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
          const PANEL_W = 310
          const left = Math.min(Math.max(8, Math.round(rect.right - PANEL_W)), Math.max(8, viewport - PANEL_W - 8))
          setPos({ top: Math.round(rect.bottom + 6), left })
          setError(null)
          refresh()
        }
        setOpen((value) => !value)
      }

      const choose = (id: string) => {
        if (busy) return
        const row = rows?.find((entry) => entry.id === id)
        if (typeof row?.broken === `string`) {
          setError(row.broken)
          return
        }
        if (id === presetId) {
          setOpen(false)
          buttonRef.current?.focus()
          return
        }
        if (typeof sessionId !== `string` || sessionId === ``) {
          setError(t(`noSession`))
          return
        }
        setBusy(true)
        setError(null)
        Promise.resolve()
          .then(() => selectPreset(sessionId, id))
          .then((result) => {
            setBusy(false)
            if (isObject(result) && result.ok === false) {
              setError(String(result.error?.message ?? t(`switchFailed`)))
              return
            }
            setOpen(false)
            buttonRef.current?.focus()
            refresh()
          })
          .catch((err) => {
            setBusy(false)
            setError(err instanceof Error ? err.message : String(err))
          })
      }

      const onRowKey = (event: any, index: number, id: string) => {
        if (event.key === `Enter` || event.key === ` `) {
          event.preventDefault()
          choose(id)
          return
        }
        if (!Array.isArray(rows)) return
        const enabled = rows.map((row, rowIndex) => row.broken === undefined ? rowIndex : -1)
          .filter((rowIndex) => rowIndex >= 0)
        const position = enabled.indexOf(index)
        let next = -1
        if (event.key === `ArrowDown`) next = enabled[(position + 1) % enabled.length]
        if (event.key === `ArrowUp`) next = enabled[(position - 1 + enabled.length) % enabled.length]
        if (event.key === `Home`) next = enabled[0]
        if (event.key === `End`) next = enabled[enabled.length - 1]
        if (next === undefined || next < 0) return
        event.preventDefault()
        rowRefs.current[next]?.focus()
      }

      // Match the official label: deployments without a preset render nothing;
      // the official new-session seat owns the initial choice instead.
      if (presetId === undefined) return null

      const current = Array.isArray(rows) ? rows.find((row) => row.id === presetId) : undefined
      const label = current !== undefined
        ? displayName(current, presetT, presentation)
        : officialName(presetId, presetT, presentation)

      const menu = open
        ? jsx(`div`, {
            id: panelId,
            ref: panelRef,
            className: `dms-panel`,
            role: `menu`,
            'aria-label': t(`menuLabel`),
            'aria-busy': busy,
            style: { top: `${pos.top}px`, left: `${pos.left}px` },
            children: [
              ...(Array.isArray(rows) && rows.length > 0
                ? rows.map((row, index) =>
                    jsxs(
                      `div`,
                      {
                        ref: (node: HTMLElement | null) => { rowRefs.current[index] = node },
                        className: `dms-row`,
                        role: `menuitemradio`,
                        tabIndex: row.broken === undefined ? 0 : -1,
                        'aria-checked': row.id === presetId,
                        'aria-disabled': row.broken !== undefined || busy,
                        title: row.broken,
                        'data-current': row.id === presetId ? `true` : `false`,
                        onClick: () => choose(row.id),
                        onKeyDown: (event: any) => onRowKey(event, index, row.id),
                        children: [
                          jsx(`span`, { className: `dms-row-name`, children: displayName(row, presetT, presentation) }),
                          displayDesc(row, presetT) !== ``
                            ? jsx(`span`, { className: `dms-row-desc`, children: displayDesc(row, presetT) })
                            : null,
                          typeof row.broken === `string`
                            ? jsx(`span`, { className: `dms-row-desc`, 'data-error': `true`, children: row.broken })
                            : null,
                        ],
                      },
                      row.id,
                    ),
                  )
                : [jsx(`div`, {
                    className: `dms-note`, role: error !== null ? `alert` : `status`,
                    'data-error': error !== null ? `true` : undefined,
                    children: error ?? t(`loading`),
                  }, `loading`)]),
              error !== null && Array.isArray(rows) && rows.length > 0
                ? jsx(`div`, { className: `dms-note`, role: `alert`, 'data-error': `true`, children: error }, `err`)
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
            'aria-haspopup': `menu`,
            'aria-expanded': open,
            'aria-controls': open ? panelId : undefined,
            title: error ?? t(`switchHint`),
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
    export function mountModeSwitch(ctx: any, presentation: Presentation = {}): () => void {
      const style = ensureStyle()
      const unregisterLocale = ctx.locale.register(`mode-switch`, dictionaries)
      const t: ModeTranslate = ctx.locale.bind(`mode-switch`)
      const presetT: ModeTranslate = ctx.locale.bind(`settings.agentPreset`)

      // Keep this module's optional dependency out of the unified Client entry:
      // a host without agentPresets must not disable every unrelated dbg module.
      let agentPresets: any
      ctx.inject([`remote.agentPresets`], (scope: any) => {
        const service = scope.remote?.agentPresets ?? scope[`remote.agentPresets`]
        if (!service) return
        scope.effect(() => {
          agentPresets = service
          return () => { if (agentPresets === service) agentPresets = undefined }
        }, `dsh-better-gui: optional agent preset remote`)
      })
      const service = () => {
        if (!agentPresets) throw new Error(t(`serviceUnavailable`))
        return agentPresets
      }
      const listPresets = () => service().list()
      const selectPreset = (id: string, preset: string) => service().select(id, preset)

      const configForms = ctx.configForms ?? ctx.get?.(`configForms`)
      const betterGuiForm = tryConfigForm(configForms, `better-gui`)
      const chatForm = tryConfigForm<{ chatEnabled?: boolean }>(configForms, `ui-agent-preset`, betterGuiForm)

      const register = () =>
        ctx.slots.register(
          {
            name: `conversation.session.header.actions`,
            // Reuse the shipped AgentPresetLabel's cell instead of adding a
            // second header entry. SlotCore renders the lowest-priority live
            // occupant, so -1 shadows the official default (0); disposing this
            // registration restores the official label automatically.
            id: `agent-preset`,
            order: -10,
            priority: -1,
            locale: `mode-switch`,
            inject: () => ({
              listPresets,
              selectPreset,
              presetT,
              presentation,
              chatForm,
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
        console.info(`[dsh-mode-switch] official header label shadowed through its slot`)
      } catch { /* console may be unavailable */ }
      return () => {
        if (typeof unregister === 'function') unregister()
        if (typeof unregisterLocale === 'function') unregisterLocale()
        style?.remove()
      }
    }

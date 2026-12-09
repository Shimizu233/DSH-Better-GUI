    import * as React from 'react'
    const h = React.createElement

    interface CatalogEffort { id: string; name?: string }
    interface CatalogModel {
      id: string
      name?: string
      reasoning?: {defaultEffort?: string; efforts?: CatalogEffort[]}
    }
    interface CatalogGroup { id: string; name?: string; models?: CatalogModel[] }
    interface CatalogState { groups: CatalogGroup[]; loading: boolean; error: string | null }
    type Translate = (key: string, values?: Record<string, any>) => string
    const NS = 'auto-default'

    export const dictionaries = {
      zh: {
        nav: '自动审查',
        title: '自动审查',
        subtitle: '独立控制评审请求，不改变主会话的模型、思考强度或 Prompt。关闭的选项继续沿用官方自动审查行为。',
        modelTitle: '指定评审模型',
        modelDescription: '仅替换 purpose = auto-review 请求的 provider 和 model。',
        modelLabel: '评审模型',
        modelPlaceholder: '选择评审模型',
        effortTitle: '指定评审模型思考强度',
        effortDescription: '独立覆盖 reasoningEffort；不要求同时指定评审模型。',
        effortLabel: '思考强度',
        effortPlaceholder: '选择思考强度',
        effortInputPlaceholder: '输入模型支持的思考强度 ID',
        promptTitle: '指定评审模型 Prompt',
        promptDescription: '默认文本来自官方 REVIEW_POLICY。编辑并保存后，开启开关才会替换官方 Prompt。',
        promptLabel: '评审系统 Prompt',
        savePrompt: '保存 Prompt',
        resetPrompt: '恢复官方 Prompt',
        savedRouteMissing: '当前保存的模型不在目录中，原值已保留；重新选择前不会改写。',
        savedValue: '保留值',
        incompleteModel: '已开启模型覆盖，但尚未选择完整的评审模型；评审会安全失败，不会执行被审调用。',
        incompleteEffort: '已开启思考强度覆盖，但尚未选择强度；评审会安全失败，不会执行被审调用。',
        emptyPrompt: 'Prompt 不能为空。可以恢复官方 Prompt 后再保存。',
        catalogError: '模型目录加载失败',
        retry: '重试',
        settingsUnavailable: '自动审查配置尚未就绪。请确认插件已启用，然后重试。',
        saveRejected: '设置未被宿主接受，已恢复为最新值。',
        saveFailed: '保存失败：{message}',
        loading: '正在读取设置与模型目录…',
        saving: '正在保存…',
        switchModel: '启用指定评审模型',
        switchEffort: '启用指定评审思考强度',
        switchPrompt: '启用指定评审 Prompt',
        officialDefault: '官方默认',
        unionEfforts: '未指定评审模型时，目录汇总所有已公告的强度；请确认各会话主模型支持所选值。',
        exactEfforts: '强度选项来自所选评审模型的适配器元数据。',
        defaultEffort: '该模型默认强度：{effort}',
      },
      en: {
        nav: 'Auto review',
        title: 'Auto review',
        subtitle: 'Control reviewer requests independently without changing the main conversation model, effort, or prompt. Disabled options retain the official behavior.',
        modelTitle: 'Override reviewer model',
        modelDescription: 'Replace only the provider and model of requests whose purpose is auto-review.',
        modelLabel: 'Reviewer model',
        modelPlaceholder: 'Select a reviewer model',
        effortTitle: 'Override reviewer reasoning effort',
        effortDescription: 'Override reasoningEffort independently, without requiring a reviewer model override.',
        effortLabel: 'Reasoning effort',
        effortPlaceholder: 'Select a reasoning effort',
        effortInputPlaceholder: 'Enter an effort ID supported by the model',
        promptTitle: 'Override reviewer prompt',
        promptDescription: 'The default text is the official REVIEW_POLICY. Save your edits and enable the switch to replace the official prompt.',
        promptLabel: 'Reviewer system prompt',
        savePrompt: 'Save prompt',
        resetPrompt: 'Restore official prompt',
        savedRouteMissing: 'The saved model is absent from the catalog. Its value is retained until you select another one.',
        savedValue: 'Saved value',
        incompleteModel: 'Model override is enabled without a complete reviewer route. Review will fail closed and the reviewed call will not execute.',
        incompleteEffort: 'Effort override is enabled without an effort. Review will fail closed and the reviewed call will not execute.',
        emptyPrompt: 'The prompt cannot be empty. Restore the official prompt, then save again.',
        catalogError: 'Could not load the model catalog',
        retry: 'Retry',
        settingsUnavailable: 'Auto review settings are not ready. Enable the plugin, then retry.',
        saveRejected: 'The Host rejected the write and restored the latest values.',
        saveFailed: 'Could not save: {message}',
        loading: 'Loading settings and model catalog…',
        saving: 'Saving…',
        switchModel: 'Enable reviewer model override',
        switchEffort: 'Enable reviewer effort override',
        switchPrompt: 'Enable reviewer prompt override',
        officialDefault: 'Official default',
        unionEfforts: 'Without a reviewer model override, this lists every advertised effort. Confirm that each main-session model supports your choice.',
        exactEfforts: 'Effort choices come from the selected reviewer model’s adapter metadata.',
        defaultEffort: 'Model default effort: {effort}',
      },
    }

    const CSS = `
.adr-page{display:flex;flex-direction:column;gap:16px;max-width:760px;color:var(--dsw-alias-label-primary)}
.adr-heading{margin:0;font-size:20px;line-height:28px;font-weight:600}
.adr-subtitle{margin:0;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:21px}
.adr-card{display:flex;flex-direction:column;gap:14px;padding:16px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}
.adr-card__head{display:flex;align-items:flex-start;justify-content:space-between;gap:20px}
.adr-card__head>div{min-width:0}
.adr-card__title{margin:0 0 4px;font-size:14px;line-height:22px;font-weight:600}
.adr-card__description{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:19px}
.adr-switch{position:relative;flex:none;width:38px;height:22px;padding:2px;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;background:var(--dsw-alias-bg-layer-2);cursor:pointer;box-sizing:border-box}
.adr-switch__thumb{display:block;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-label-secondary);transition:transform .16s ease,background .16s ease}
.adr-switch[data-checked="true"]{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}
.adr-switch[data-checked="true"] .adr-switch__thumb{transform:translateX(16px);background:var(--dsw-alias-bg-base)}
.adr-switch:focus-visible,.adr-button:focus-visible,.adr-select:focus-visible,.adr-textarea:focus-visible,.adr-input:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.adr-switch:disabled,.adr-button:disabled,.adr-select:disabled,.adr-textarea:disabled,.adr-input:disabled{opacity:.55;cursor:not-allowed}
.adr-control{display:flex;flex-direction:column;gap:6px}
.adr-control__label{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.adr-select,.adr-input,.adr-textarea{box-sizing:border-box;width:100%;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px}
.adr-select,.adr-input{min-height:36px;padding:6px 10px}
.adr-textarea{min-height:300px;padding:12px;resize:vertical;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;line-height:1.55;tab-size:2}
.adr-actions{display:flex;flex-wrap:wrap;gap:8px}
.adr-button{min-height:32px;padding:5px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;cursor:pointer}
.adr-note{margin:0;font-size:12px;line-height:19px;color:var(--dsw-alias-label-secondary)}
.adr-note[data-tone="warn"]{color:var(--dsw-alias-state-warn-primary)}
.adr-note[data-tone="error"]{color:var(--dsw-alias-state-error-primary)}
.adr-note[data-tone="success"]{color:var(--dsw-alias-state-success-primary)}
.adr-status{min-height:19px;margin:0;font-size:12px;line-height:19px;color:var(--dsw-alias-label-secondary)}
@media(max-width:640px){.adr-card__head{gap:12px}.adr-textarea{min-height:240px}}
`

    function Switch({ id, label, checked, disabled, onChange }: {
      id: string
      label: string
      checked: boolean
      disabled: boolean
      onChange: (checked: boolean) => void
    }) {
      return h('button', {
        type: 'button',
        role: 'switch',
        'aria-label': label,
        'aria-checked': checked,
        'data-checked': String(checked),
        'data-adr-switch': id,
        className: 'adr-switch',
        disabled,
        onClick: () => onChange(!checked),
      }, h('span', { className: 'adr-switch__thumb', 'aria-hidden': true }))
    }

    function Note({ tone = 'info', children }: {tone?: string; children?: React.ReactNode}) {
      return h('p', { className: 'adr-note', 'data-tone': tone, role: tone === 'error' ? 'alert' : undefined }, children)
    }

    const settingPath = (field: string) => ['review', field]

    /** Install the modern catalog only inside its optional injected scope. */
    export function createModelCatalogLoader(ctx: any): () => Promise<any> {
      let modern: (() => Promise<any>) | null = null
      ctx.inject(['remote.models'], (scope: any) => {
        const models = scope.remote?.models ?? scope['remote.models']
        const catalog = models?.catalog
        if (!models || typeof catalog !== 'function') return
        scope.effect(() => {
          const loader = () => catalog.call(models)
          modern = loader
          return () => { if (modern === loader) modern = null }
        }, 'auto-default: modern model catalog')
      })
      return () => {
        if (modern) return modern()
        // remote.session is a declared parent dependency, so legacy access is safe.
        const session = ctx.remote?.session
        const legacy = session?.modelCatalog
        if (typeof legacy === 'function') return legacy.call(session)
        return Promise.reject(new Error('The current Host exposes no model catalog API'))
      }
    }

    export function AutoReviewSettings({ form, loadCatalog, t }: {
      form: any
      loadCatalog: () => Promise<any>
      t: Translate
    }) {
      const [snapshot, setSnapshot] = React.useState(() => form.getSnapshot())
      const [catalog, setCatalog] = React.useState<CatalogState>({ groups: [], loading: true, error: null })
      const [catalogAttempt, setCatalogAttempt] = React.useState(0)
      const [pending, setPending] = React.useState(0)
      const [error, setError] = React.useState<string | null>(null)
      const [promptDraft, setPromptDraft] = React.useState('')
      const [promptDirty, setPromptDirty] = React.useState(false)

      React.useEffect(() => form.subscribe(() => setSnapshot(form.getSnapshot())), [form])
      React.useEffect(() => {
        let active = true
        setCatalog((current) => ({ ...current, loading: true, error: null }))
        // Start through a resolved promise so a missing/throwing API becomes
        // local catalog error state instead of crashing the unified settings page.
        Promise.resolve().then(() => loadCatalog()).then((response) => {
          if (!active) return
          if (!response?.ok) {
            const failure = response?.error
            throw new Error(failure ? `${failure.code}: ${failure.message}` : 'Invalid model catalog response')
          }
          setCatalog({ groups: response.value.groups ?? [], loading: false, error: null })
        }).catch((failure) => {
          if (active) setCatalog({ groups: [], loading: false, error: failure instanceof Error ? failure.message : String(failure) })
        })
        return () => { active = false }
      }, [loadCatalog, catalogAttempt])

      const review = snapshot.value?.review ?? {}
      const modelEnabled = review.modelEnabled === true
      const effortEnabled = review.effortEnabled === true
      const promptEnabled = review.promptEnabled === true
      const provider = typeof review.provider === 'string' ? review.provider : ''
      const model = typeof review.model === 'string' ? review.model : ''
      const reasoningEffort = typeof review.reasoningEffort === 'string' ? review.reasoningEffort : ''

      React.useEffect(() => {
        if (!promptDirty && typeof review.prompt === 'string') setPromptDraft(review.prompt)
      }, [review.prompt, promptDirty])

      const disabled = pending > 0 || snapshot.status !== 'ready' || !snapshot.writable
      const routes = catalog.groups.flatMap((group) => (group.models ?? []).map((entry) => ({
        provider: group.id,
        model: entry.id,
        name: entry.name ?? entry.id,
        providerName: group.name ?? group.id,
        reasoning: entry.reasoning,
      })))
      const routeKey = provider !== '' && model !== '' ? JSON.stringify([provider, model]) : ''
      const selectedRoute = routes.find((route) => route.provider === provider && route.model === model)
      const routeAvailable = selectedRoute !== undefined

      async function commit(ops: any[]) {
        setPending((count) => count + 1)
        try {
          const accepted = await form.mutate(ops)
          setError(accepted ? null : t('saveRejected'))
          return accepted
        } catch (failure) {
          setError(t('saveFailed', { message: failure instanceof Error ? failure.message : String(failure) }))
          return false
        } finally {
          setPending((count) => count - 1)
        }
      }

      async function savePrompt() {
        if (!promptDirty) return
        if (await commit([{ op: 'set', path: settingPath('prompt'), value: promptDraft }])) setPromptDirty(false)
      }

      async function resetPrompt() {
        if (await commit([{ op: 'unset', path: settingPath('prompt') }])) setPromptDirty(false)
      }

      const effortMap = new Map()
      const effortSources = modelEnabled ? (selectedRoute === undefined ? [] : [selectedRoute]) : routes
      for (const route of effortSources) {
        for (const effort of route.reasoning?.efforts ?? []) {
          if (!effortMap.has(effort.id)) effortMap.set(effort.id, effort)
        }
      }
      const efforts = [...effortMap.values()]
      const effortAvailable = efforts.some((effort) => effort.id === reasoningEffort)
      const defaultEffort = selectedRoute?.reasoning?.defaultEffort

      return h('div', { className: 'adr-page', 'data-adr-page': 'auto-review' },
        h('style', null, CSS),
        h('h1', { className: 'adr-heading' }, t('title')),
        h('p', { className: 'adr-subtitle' }, t('subtitle')),

        snapshot.status !== 'ready' ? h(Note, { tone: 'warn' }, t('settingsUnavailable')) : null,
        catalog.error !== null ? h('div', null,
          h(Note, { tone: 'error' }, `${t('catalogError')}: ${catalog.error}`),
          h('button', { type: 'button', className: 'adr-button', onClick: () => setCatalogAttempt((value) => value + 1) }, t('retry')),
        ) : null,

        h('section', { className: 'adr-card', 'data-adr-field': 'model' },
          h('div', { className: 'adr-card__head' },
            h('div', null,
              h('h2', { className: 'adr-card__title' }, t('modelTitle')),
              h('p', { className: 'adr-card__description' }, t('modelDescription')),
            ),
            h(Switch, {
              id: 'model', label: t('switchModel'), checked: modelEnabled, disabled,
              onChange: (checked: boolean) => commit([{ op: 'set', path: settingPath('modelEnabled'), value: checked }]),
            }),
          ),
          h('label', { className: 'adr-control' },
            h('span', { className: 'adr-control__label' }, t('modelLabel')),
            h('select', {
              className: 'adr-select', 'aria-label': t('modelLabel'), 'data-adr-input': 'model',
              value: routeKey, disabled: disabled || catalog.loading,
              onChange: (event: any) => {
                if (event.target.value === '') return commit([
                  { op: 'set', path: settingPath('provider'), value: '' },
                  { op: 'set', path: settingPath('model'), value: '' },
                ])
                const [nextProvider, nextModel] = JSON.parse(event.target.value)
                return commit([
                  { op: 'set', path: settingPath('provider'), value: nextProvider },
                  { op: 'set', path: settingPath('model'), value: nextModel },
                ])
              },
            },
              h('option', { value: '' }, t('modelPlaceholder')),
              routeKey !== '' && !routeAvailable ? h('option', { value: routeKey }, `${provider}/${model} (${t('savedValue')})`) : null,
              catalog.groups.map((group) => h('optgroup', { key: group.id, label: group.name ?? group.id },
                (group.models ?? []).map((entry) => h('option', {
                  key: `${group.id}/${entry.id}`, value: JSON.stringify([group.id, entry.id]),
                }, entry.name ?? entry.id)),
              )),
            ),
          ),
          routeKey !== '' && !routeAvailable ? h(Note, { tone: 'warn' }, t('savedRouteMissing')) : null,
          modelEnabled && routeKey === '' ? h(Note, { tone: 'error' }, t('incompleteModel')) : null,
        ),

        h('section', { className: 'adr-card', 'data-adr-field': 'effort' },
          h('div', { className: 'adr-card__head' },
            h('div', null,
              h('h2', { className: 'adr-card__title' }, t('effortTitle')),
              h('p', { className: 'adr-card__description' }, t('effortDescription')),
            ),
            h(Switch, {
              id: 'effort', label: t('switchEffort'), checked: effortEnabled, disabled,
              onChange: (checked: boolean) => commit([{ op: 'set', path: settingPath('effortEnabled'), value: checked }]),
            }),
          ),
          h('label', { className: 'adr-control' },
            h('span', { className: 'adr-control__label' }, t('effortLabel')),
            efforts.length > 0 ? h('select', {
              className: 'adr-select', 'aria-label': t('effortLabel'), 'data-adr-input': 'effort',
              value: reasoningEffort, disabled: disabled || catalog.loading,
              onChange: (event: any) => commit([{ op: 'set', path: settingPath('reasoningEffort'), value: event.target.value }]),
            },
              h('option', { value: '' }, t('effortPlaceholder')),
              reasoningEffort !== '' && !effortAvailable ? h('option', { value: reasoningEffort }, reasoningEffort) : null,
              efforts.map((effort) => h('option', { key: effort.id, value: effort.id }, effort.name ?? effort.id)),
            ) : h('input', {
              className: 'adr-input', 'aria-label': t('effortLabel'), 'data-adr-input': 'effort',
              defaultValue: reasoningEffort, key: reasoningEffort, placeholder: t('effortInputPlaceholder'), disabled,
              onBlur: (event: any) => commit([{ op: 'set', path: settingPath('reasoningEffort'), value: event.target.value }]),
            }),
          ),
          h(Note, null, modelEnabled ? t('exactEfforts') : t('unionEfforts')),
          defaultEffort !== undefined ? h(Note, null, t('defaultEffort', { effort: defaultEffort })) : null,
          effortEnabled && reasoningEffort.trim() === '' ? h(Note, { tone: 'error' }, t('incompleteEffort')) : null,
        ),

        h('section', { className: 'adr-card', 'data-adr-field': 'prompt' },
          h('div', { className: 'adr-card__head' },
            h('div', null,
              h('h2', { className: 'adr-card__title' }, t('promptTitle')),
              h('p', { className: 'adr-card__description' }, t('promptDescription')),
            ),
            h(Switch, {
              id: 'prompt', label: t('switchPrompt'), checked: promptEnabled, disabled,
              onChange: (checked: boolean) => commit([{ op: 'set', path: settingPath('promptEnabled'), value: checked }]),
            }),
          ),
          h('label', { className: 'adr-control' },
            h('span', { className: 'adr-control__label' }, t('promptLabel')),
            h('textarea', {
              className: 'adr-textarea', 'aria-label': t('promptLabel'), 'data-adr-input': 'prompt',
              value: promptDraft, disabled, spellCheck: false,
              onChange: (event: any) => { setPromptDraft(event.target.value); setPromptDirty(true) },
              onBlur: savePrompt,
            }),
          ),
          h('div', { className: 'adr-actions' },
            h('button', { type: 'button', className: 'adr-button', 'data-adr-action': 'save-prompt', disabled: disabled || !promptDirty, onClick: savePrompt }, t('savePrompt')),
            h('button', { type: 'button', className: 'adr-button', 'data-adr-action': 'reset-prompt', disabled, onClick: resetPrompt }, t('resetPrompt')),
          ),
          promptEnabled && promptDraft.trim() === '' ? h(Note, { tone: 'error' }, t('emptyPrompt')) : null,
        ),

        h('p', { className: 'adr-status', 'aria-live': 'polite' },
          pending > 0 ? t('saving') : error ?? (snapshot.status !== 'ready' || catalog.loading ? t('loading') : ''),
        ),
      )
    }

    export const inject = ['slots', 'locale', 'configForms', 'remote', 'remote.session']
    export function apply(ctx: any) {
      const slots = ctx.slots ?? ctx.get?.('slots')
      const locale = ctx.locale ?? ctx.get?.('locale')
      const configForms = ctx.configForms ?? ctx.get?.('configForms')
      const remote = ctx.remote ?? ctx.get?.('remote')
      if (!slots || !locale || !configForms || !remote?.session) return
      const loadCatalog = createModelCatalogLoader(ctx)
      ctx.effect(() => locale.register(NS, dictionaries), 'auto-default: settings dictionaries')
      const t = locale.bind(NS)
      const form = configForms.get('auto-review-controls')
      ctx.effect(() => slots.inject('settings.section', () => slots.register({
        name: 'settings.section',
        id: 'auto-review',
        order: 18,
        label: () => t('nav'),
      }, () => h(AutoReviewSettings, { form, loadCatalog, t }))), 'auto-default: Auto review settings')
    }

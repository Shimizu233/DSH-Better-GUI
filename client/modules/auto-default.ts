import * as React from 'react'
const h = React.createElement

type Translate = (key: string, values?: Record<string, any>) => string
const NS = 'auto-default'

export const dictionaries = {
  zh: {
    nav: '自动审查',
    title: '自动审查',
    subtitle: '评审模型与思考强度现在直接由 DSH 官方「自动审查」设置管理；这里仅覆写评审系统 Prompt，不影响主会话或其他调用。',
    promptTitle: '指定评审模型 Prompt',
    promptDescription: '默认文本对齐 DSH 0.4.1+ 的标准评审策略（verdict 工具协议）。编辑并保存后，开启开关才会替换官方 Prompt；压缩请求会自动保留官方压缩指令。',
    promptLabel: '评审系统 Prompt',
    savePrompt: '保存 Prompt',
    resetPrompt: '恢复官方 Prompt',
    emptyPrompt: 'Prompt 不能为空。可以恢复官方 Prompt 后再保存。',
    settingsUnavailable: '自动审查配置尚未就绪。请确认插件已启用，然后重试。',
    saveRejected: '设置未被宿主接受，已恢复为最新值。',
    saveFailed: '保存失败：{message}',
    loading: '正在读取设置…',
    saving: '正在保存…',
    switchPrompt: '启用指定评审 Prompt',
  },
  en: {
    nav: 'Auto review',
    title: 'Auto review',
    subtitle: 'Reviewer model and reasoning effort are now managed directly in DSH’s official Auto review settings. This section only overrides the reviewer system prompt.',
    promptTitle: 'Override reviewer prompt',
    promptDescription: 'The default text matches the DSH 0.4.1+ standard policy (verdict tool protocol). Save your edits and enable the switch to replace the official prompt; compaction requests always keep the official compaction instruction.',
    promptLabel: 'Reviewer system prompt',
    savePrompt: 'Save prompt',
    resetPrompt: 'Restore official prompt',
    emptyPrompt: 'The prompt cannot be empty. Restore the official prompt, then save again.',
    settingsUnavailable: 'Auto review settings are not ready. Enable the plugin, then retry.',
    saveRejected: 'The Host rejected the write and restored the latest values.',
    saveFailed: 'Could not save: {message}',
    loading: 'Loading settings…',
    saving: 'Saving…',
    switchPrompt: 'Enable reviewer prompt override',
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
.adr-switch:focus-visible,.adr-button:focus-visible,.adr-textarea:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.adr-switch:disabled,.adr-button:disabled,.adr-textarea:disabled{opacity:.55;cursor:not-allowed}
.adr-control{display:flex;flex-direction:column;gap:6px}
.adr-control__label{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.adr-textarea{box-sizing:border-box;width:100%;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;min-height:300px;padding:12px;resize:vertical;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;line-height:1.55;tab-size:2}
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

export function AutoReviewSettings({ form, t }: {
  form: any
  t: Translate
}) {
  const [snapshot, setSnapshot] = React.useState(() => form.getSnapshot())
  const [pending, setPending] = React.useState(0)
  const [error, setError] = React.useState<string | null>(null)
  const [promptDraft, setPromptDraft] = React.useState('')
  const [promptDirty, setPromptDirty] = React.useState(false)

  React.useEffect(() => form.subscribe(() => setSnapshot(form.getSnapshot())), [form])

  const review = snapshot.value?.review ?? {}
  const promptEnabled = review.promptEnabled === true

  React.useEffect(() => {
    if (!promptDirty && typeof review.prompt === 'string') setPromptDraft(review.prompt)
  }, [review.prompt, promptDirty])

  const disabled = pending > 0 || snapshot.status !== 'ready' || !snapshot.writable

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

  return h('div', { className: 'adr-page', 'data-adr-page': 'auto-review' },
    h('style', null, CSS),
    h('h1', { className: 'adr-heading' }, t('title')),
    h('p', { className: 'adr-subtitle' }, t('subtitle')),

    snapshot.status !== 'ready' ? h(Note, { tone: 'warn' }, t('settingsUnavailable')) : null,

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
      pending > 0 ? t('saving') : error ?? (snapshot.status !== 'ready' ? t('loading') : ''),
    ),
  )
}

export const inject = ['slots', 'locale', 'configForms']
export function apply(ctx: any) {
  const slots = ctx.slots ?? ctx.get?.('slots')
  const locale = ctx.locale ?? ctx.get?.('locale')
  const configForms = ctx.configForms ?? ctx.get?.('configForms')
  if (!slots || !locale || !configForms) return
  ctx.effect(() => locale.register(NS, dictionaries), 'auto-default: settings dictionaries')
  const t = locale.bind(NS)
  const form = configForms.get('auto-review-controls')
  ctx.effect(() => slots.inject('settings.section', () => slots.register({
    name: 'settings.section',
    id: 'auto-review',
    order: 18,
    label: () => t('nav'),
  }, () => h(AutoReviewSettings, { form, t }))), 'auto-default: Auto review settings')
}

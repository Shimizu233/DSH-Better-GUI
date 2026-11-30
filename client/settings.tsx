import * as React from 'react';
import type { ModuleId } from '../src/config.js';
import type { ConfigForm, SettingsPathOp } from './contracts';
import { NekoHeroSection } from './modules/neko-hero';
import { AutoReviewSettings } from './modules/auto-default';
import {
  DEFAULT_SIDEBAR_VISIBILITY,
  SidebarShortcuts,
  type SidebarVisibility,
} from './modules/sidebar-row-hider';

interface ModuleSwitch {
  enabled: boolean;
}

interface SidebarConfig extends ModuleSwitch, Partial<SidebarVisibility> {}
interface NoAuthConfig extends ModuleSwitch {
  allowRemote?: boolean;
  relaxSourceFence?: boolean;
  relaxSourceFenceScope?: 'navigation' | 'all';
}

export interface BetterGuiConfig {
  review?: any;
  modules: Partial<Record<ModuleId, ModuleSwitch>> & {
    sidebarRowHider?: SidebarConfig;
    noAuth?: NoAuthConfig;
  };
}

export type Translate = (key: string, values?: Record<string, string | number>) => string;

export const dictionaries = {
  zh: {
    nav: 'Better GUI',
    title: 'Better GUI',
    subtitle: '把本地增强能力收进同一个插件。每个模块独立开闭，未就绪的模块不会参与运行。',
    pending: '待迁移',
    unavailable: '配置尚未就绪，请确认 Better GUI 已启用。',
    readOnly: '当前配置不可写。',
    saving: '正在保存…',
    saveRejected: '设置未被宿主接受，已恢复为最新值。',
    saveFailed: '保存失败：{message}',
    'sidebar.title': '侧栏条目隐藏',
    'sidebar.description': '按条目隐藏侧栏表面，不关闭拥有它的插件；原面板入口仍可从下方打开。',
    'sidebar.rows': '选择要隐藏的条目',
    'sidebar.agentsAnywhere': 'Agents Anywhere（远程控制）',
    'sidebar.remote': 'DS Harness Remote（Remote）',
    'sidebar.guizangDesign': '歸藏设计',
    'sidebar.forgeReview': '代码评审',
    'sidebar.toolkitDock': '输入区下方的插件体检停靠栏',
    'sidebar.external': '其他插件可通过 dbg Client 的 registerSidebarRule({ key, selector }) 注册额外规则。',
    'auto.title': '自动审查',
    'auto.description': '新会话默认 Auto review，并独立覆盖评审模型、思考强度与 Prompt。',
    'neko.title': '首页标题与角标',
    'neko.description': '自定义首页标题、角标、字号与轮播文案。',
    'mode.title': '模式切换',
    'mode.description': '提供模式工具、会话内热切换和顶部模式菜单。',
    'noAuth.title': '本机认证与来源围栏',
    'noAuth.description': '管理本机免令牌及来源围栏行为；安全边界会在后续迁移中保留。',
    'noAuth.allowRemote': '允许在非回环 trustedHosts 部署上启用（高风险）',
    'noAuth.relax': '放宽浏览器来源围栏',
    'noAuth.scope': '来源围栏放宽范围',
    'noAuth.navigation': '仅 GET / HEAD 导航',
    'noAuth.all': '所有方法（包括写操作）',
    'noAuth.warning': '关闭模块后，官方令牌与来源围栏立即恢复。现有页面可能需要重新认证。',
    'derived.title': '自定义预设',
    'derived.description': '只替换 Prompt，其余能力动态追随上游标准模式。',
    'workspace.title': '工作区打开目录',
    'workspace.description': '把工作区悬浮卡的复制行为改为打开目录，并支持窗口置前。',
  },
  en: {
    nav: 'Better GUI',
    title: 'Better GUI',
    subtitle: 'Local enhancements in one plugin. Each module has an independent lifecycle and unavailable modules stay inert.',
    pending: 'Not migrated',
    unavailable: 'Settings are not ready. Make sure Better GUI is enabled.',
    readOnly: 'The current configuration is read-only.',
    saving: 'Saving…',
    saveRejected: 'The Host rejected the write and restored the latest values.',
    saveFailed: 'Could not save: {message}',
    'sidebar.title': 'Sidebar row visibility',
    'sidebar.description': 'Hide rendered rows without disabling their owning plugins. Original panel controls remain available below.',
    'sidebar.rows': 'Rows to hide',
    'sidebar.agentsAnywhere': 'Agents Anywhere (Remote Control)',
    'sidebar.remote': 'DS Harness Remote (Remote)',
    'sidebar.guizangDesign': 'Guizang Design',
    'sidebar.forgeReview': 'Code review',
    'sidebar.toolkitDock': 'Plugin toolkit dock below the composer',
    'sidebar.external': 'Other plugins can call registerSidebarRule({ key, selector }) from the dbg Client module.',
    'auto.title': 'Auto review',
    'auto.description': 'Default new sessions to Auto review and override the reviewer model, effort, and prompt independently.',
    'neko.title': 'Home title and badge',
    'neko.description': 'Customize the home title, badge, font sizes, and rotating copy.',
    'mode.title': 'Mode switching',
    'mode.description': 'Provide the mode tool, in-session switching, and the header mode menu.',
    'noAuth.title': 'Local authentication and source fence',
    'noAuth.description': 'Manage local token admission and source-fence behavior while preserving the safety gates.',
    'noAuth.allowRemote': 'Enable for non-loopback trustedHosts deployments (high risk)',
    'noAuth.relax': 'Relax the browser source fence',
    'noAuth.scope': 'Source-fence scope',
    'noAuth.navigation': 'GET / HEAD navigation only',
    'noAuth.all': 'All methods, including writes',
    'noAuth.warning': 'Disabling this module restores the official token and source-fence behavior. Open pages may need to authenticate again.',
    'derived.title': 'Custom presets',
    'derived.description': 'Replace only the prompt while tracking the upstream Standard mode tools and settings.',
    'workspace.title': 'Open workspace directory',
    'workspace.description': 'Open a workspace directory from its hover card and bring the window to the foreground.',
  },
};

const MODULES: {id: ModuleId; title: string; description: string; ready: boolean}[] = [
  { id: 'sidebarRowHider', title: 'sidebar.title', description: 'sidebar.description', ready: true },
  { id: 'workspaceOpenDir', title: 'workspace.title', description: 'workspace.description', ready: true },
  { id: 'nekoHero', title: 'neko.title', description: 'neko.description', ready: true },
  { id: 'autoDefault', title: 'auto.title', description: 'auto.description', ready: true },
  { id: 'modeSwitch', title: 'mode.title', description: 'mode.description', ready: true },
  { id: 'noAuth', title: 'noAuth.title', description: 'noAuth.description', ready: true },
  { id: 'derivedPresets', title: 'derived.title', description: 'derived.description', ready: false },
];

const SIDEBAR_ROWS: {key: keyof SidebarVisibility; label: string}[] = [
  { key: 'agentsAnywhere', label: 'sidebar.agentsAnywhere' },
  { key: 'remote', label: 'sidebar.remote' },
  { key: 'guizangDesign', label: 'sidebar.guizangDesign' },
  { key: 'forgeReview', label: 'sidebar.forgeReview' },
  { key: 'toolkitDock', label: 'sidebar.toolkitDock' },
];

const CSS = `
.dbg-page{display:flex;flex-direction:column;gap:16px;max-width:820px;color:var(--dsw-alias-label-primary)}
.dbg-heading{margin:0;font-size:20px;line-height:28px;font-weight:600}
.dbg-subtitle,.dbg-note{margin:0;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:21px}
.dbg-card{display:flex;flex-direction:column;gap:14px;padding:16px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}
.dbg-card__head{display:flex;align-items:flex-start;justify-content:space-between;gap:20px}
.dbg-card__title{margin:0 0 4px;font-size:14px;line-height:22px;font-weight:600}
.dbg-card__description{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:19px}
.dbg-switch{position:relative;flex:none;width:38px;height:22px;padding:2px;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;background:var(--dsw-alias-bg-layer-2);cursor:pointer;box-sizing:border-box}
.dbg-switch__thumb{display:block;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-label-secondary);transition:transform .16s ease,background .16s ease}
.dbg-switch[data-checked="true"]{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}
.dbg-switch[data-checked="true"] .dbg-switch__thumb{transform:translateX(16px);background:var(--dsw-alias-bg-base)}
.dbg-switch:disabled,.dbg-check:disabled{opacity:.55;cursor:not-allowed}
.dbg-switch:focus-visible,.dbg-check:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dbg-fields{display:flex;flex-direction:column;gap:10px;border-top:1px solid var(--dsw-alias-border-l2);padding-top:14px}
.dbg-check-row{display:flex;align-items:center;gap:9px;font-size:13px;line-height:20px;cursor:pointer}
.dbg-check{accent-color:var(--dsw-alias-brand-primary)}
.dbg-select{box-sizing:border-box;min-height:34px;padding:6px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px}
.dbg-code{font-family:var(--ds-font-family-code,monospace);font-size:12px;word-break:break-word}
.dbg-status{min-height:20px;margin:0;color:var(--dsw-alias-label-secondary);font-size:12px}
@media(max-width:640px){.dbg-card__head{gap:12px}}
`;

function Switch(props: {
  id: string;
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return <button
    type="button"
    role="switch"
    aria-label={props.label}
    aria-checked={props.checked}
    data-checked={String(props.checked)}
    data-dbg-switch={props.id}
    className="dbg-switch"
    disabled={props.disabled}
    onClick={() => props.onChange(!props.checked)}
  ><span className="dbg-switch__thumb" aria-hidden="true" /></button>;
}

export function SettingsPage({form, t, autoT, remote}: {
  form: ConfigForm<BetterGuiConfig>;
  t: Translate;
  autoT: Translate;
  remote: any;
}) {
  const [snapshot, setSnapshot] = React.useState(() => form.getSnapshot());
  const [pending, setPending] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => form.subscribe(() => setSnapshot(form.getSnapshot())), [form]);

  const commit = async (ops: readonly SettingsPathOp[]) => {
    setPending(value => value + 1);
    setError(null);
    try {
      const accepted = await form.mutate(ops);
      if (!accepted) setError(t('saveRejected'));
    } catch (reason) {
      setError(t('saveFailed', {message: reason instanceof Error ? reason.message : String(reason)}));
    } finally {
      setPending(value => value - 1);
    }
  };

  const config = snapshot.value;
  const disabled = snapshot.status !== 'ready' || !snapshot.writable || pending > 0;
  const sidebar = config?.modules.sidebarRowHider;
  const noAuth = config?.modules.noAuth;
  const visibility: SidebarVisibility = {
    ...DEFAULT_SIDEBAR_VISIBILITY,
    ...sidebar,
  };

  return <div className="dbg-page">
    <style>{CSS}</style>
    <h1 className="dbg-heading">{t('title')}</h1>
    <p className="dbg-subtitle">{t('subtitle')}</p>
    {snapshot.status === 'unavailable' ? <p className="dbg-note" role="alert">{t('unavailable')}</p> : null}
    {MODULES.map(module => {
      const enabled = config?.modules[module.id]?.enabled === true;
      return <section className="dbg-card" data-dbg-module={module.id} key={module.id}>
        <div className="dbg-card__head">
          <div>
            <h2 className="dbg-card__title">{t(module.title)}</h2>
            <p className="dbg-card__description">{t(module.description)}</p>
          </div>
          {module.ready ? <Switch
            id={module.id}
            label={t(module.title)}
            checked={enabled}
            disabled={disabled}
            onChange={checked => { void commit([{op: 'set', path: ['modules', module.id, 'enabled'], value: checked}]); }}
          /> : <span className="dbg-note">{t('pending')}</span>}
        </div>
        {module.id === 'sidebarRowHider' && module.ready ? <div className="dbg-fields">
          <strong>{t('sidebar.rows')}</strong>
          {SIDEBAR_ROWS.map(row => <label className="dbg-check-row" key={row.key}>
            <input
              className="dbg-check"
              type="checkbox"
              checked={visibility[row.key]}
              disabled={disabled}
              data-dbg-sidebar-row={row.key}
              onChange={event => { void commit([{op: 'set', path: ['modules', 'sidebarRowHider', row.key], value: event.target.checked}]); }}
            />
            <span>{t(row.label)}</span>
          </label>)}
          <p className="dbg-note">{t('sidebar.external')} <code className="dbg-code">registerSidebarRule</code></p>
          {enabled ? <SidebarShortcuts visibility={visibility} /> : null}
        </div> : null}
        {module.id === 'nekoHero' && enabled ? <NekoHeroSection /> : null}
        {module.id === 'autoDefault' && enabled ? <AutoReviewSettings form={form} remote={remote} t={autoT} /> : null}
        {module.id === 'noAuth' ? <div className="dbg-fields">
          <p className="dbg-note">{t('noAuth.warning')}</p>
          <div className="dbg-card__head">
            <span className="dbg-card__description">{t('noAuth.allowRemote')}</span>
            <Switch
              id="noAuth-allowRemote"
              label={t('noAuth.allowRemote')}
              checked={noAuth?.allowRemote === true}
              disabled={disabled}
              onChange={checked => { void commit([{op: 'set', path: ['modules', 'noAuth', 'allowRemote'], value: checked}]); }}
            />
          </div>
          <div className="dbg-card__head">
            <span className="dbg-card__description">{t('noAuth.relax')}</span>
            <Switch
              id="noAuth-relaxSourceFence"
              label={t('noAuth.relax')}
              checked={noAuth?.relaxSourceFence !== false}
              disabled={disabled}
              onChange={checked => { void commit([{op: 'set', path: ['modules', 'noAuth', 'relaxSourceFence'], value: checked}]); }}
            />
          </div>
          <label className="dbg-check-row">
            <span>{t('noAuth.scope')}</span>
            <select
              className="dbg-select"
              value={noAuth?.relaxSourceFenceScope === 'all' ? 'all' : 'navigation'}
              disabled={disabled}
              data-dbg-noauth-scope
              onChange={event => { void commit([{op: 'set', path: ['modules', 'noAuth', 'relaxSourceFenceScope'], value: event.target.value}]); }}
            >
              <option value="navigation">{t('noAuth.navigation')}</option>
              <option value="all">{t('noAuth.all')}</option>
            </select>
          </label>
        </div> : null}
      </section>;
    })}
    <p className="dbg-status" aria-live="polite">
      {pending > 0 ? t('saving') : error ?? (!snapshot.writable ? t('readOnly') : '')}
    </p>
  </div>;
}

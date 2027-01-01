import * as React from 'react';
import type { ModuleId } from '../src/config.js';
import type { ConfigForm, ConfigForms, SettingsPathOp } from './contracts';
import { NekoHeroSection } from './modules/neko-hero';
import { AutoReviewSettings } from './modules/auto-default';
import { DerivedPresetsSettings } from './modules/derived-presets';
import { ModePresentationSettings, type ModePresentationMap } from './modules/mode-presentation';
import {
  ALL_SIDEBAR_TARGETS_AVAILABLE,
  DEFAULT_SIDEBAR_VISIBILITY,
  getExternalSidebarRuleCount,
  SidebarShortcuts,
  subscribeExternalRules,
  type SidebarAvailability,
  type SidebarVisibility,
} from './modules/sidebar-row-hider';

export interface SidebarTargetsStore {
  getSnapshot(): SidebarAvailability;
  subscribe(listener: () => void): () => void;
  refresh(): Promise<void>;
  dispose(): void;
}

interface ModuleSwitch {
  enabled: boolean;
}

interface SidebarConfig extends ModuleSwitch, Partial<SidebarVisibility> {}
interface NoAuthConfig extends ModuleSwitch {
  allowRemote?: boolean;
  relaxSourceFence?: boolean;
  relaxSourceFenceScope?: 'navigation' | 'all';
}

interface ModeSwitchConfig extends ModuleSwitch {
  presentation?: ModePresentationMap;
}

export interface BetterGuiConfig {
  review?: any;
  modules: Partial<Record<ModuleId, ModuleSwitch>> & {
    modeSwitch?: ModeSwitchConfig;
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
    'auto.description': '新会话默认 Auto review，并仅覆写评审系统 Prompt（模型与思考强度由 DSH 官方设置管理）。',
    'neko.title': '首页标题与角标',
    'neko.description': '自定义首页标题、角标、字号与轮播文案。',
    'mode.title': '模式切换',
    'mode.description': '提供模式工具、会话内热切换，并将官方顶部模式标签替换为可切换菜单。',
    'modePresentation.help': '这里修改官方模式在 dbg 菜单中的显示名称与显隐；聊天模式（chatEnabled）和传统模式（legacyEnabled）直接与 DSH 官方「会话模式」设置双向同步，极简等官方默认隐藏的模式也可以在此显式开启。名称留空并失焦即可恢复官方名称。',
    'modePresentation.loading': '正在读取官方模式清单…',
    'modePresentation.failed': '官方模式清单读取失败：{message}',
    'modePresentation.retry': '重试',
    'modePresentation.invalid': '宿主返回了无法识别的模式清单。',
    'modePresentation.name': '显示名称',
    'modePresentation.visible': '显示',
    'modePresentation.reset': '重置',
    'modePresentation.custom': '自定义模式不在这张表中覆盖；请使用下方「自定义预设」完整管理。隐藏的官方模式仍可由 mode_switch 工具选择。',
    'noAuth.title': '本机认证与来源围栏',
    'noAuth.description': '管理本机免令牌及来源围栏行为；安全边界会在后续迁移中保留。',
    'noAuth.allowRemote': '允许在非回环 trustedHosts 部署上启用（高风险）',
    'noAuth.relax': '放宽浏览器来源围栏',
    'noAuth.scope': '来源围栏放宽范围',
    'noAuth.navigation': '仅 GET / HEAD 导航',
    'noAuth.all': '所有方法（包括写操作）',
    'noAuth.warning': '关闭模块后，官方令牌与来源围栏立即恢复。现有页面可能需要重新认证。',
    'derived.title': '自定义预设',
    'derived.description': '只替换 Prompt，其余能力动态追随上游 ptc（智能体模式）。',
    'derived.help': '替换模式使用你的完整人格前缀；追加模式保留官方前缀并追加你的文本。保存后立即更新模式列表，新会话使用新版本；已有会话可重新切换模式来接续。预设只保存在本机，不进入插件仓库。',
    'derived.loading': '正在读取本机预设…',
    'derived.empty': '还没有自定义预设。先添加一条，再填写 ID、名称与 Prompt。',
    'derived.id': '模式 ID（小写字母、数字与连字符）',
    'derived.name': '显示名称',
    'derived.descriptionField': '模式简介（可选，留空使用默认说明）',
    'derived.descriptionPlaceholder': '自定义 Prompt 预设；工具与配置跟随上游 ptc（智能体模式）。',
    'derived.mode': 'Prompt 写入方式',
    'derived.replace': '替换人格前缀',
    'derived.append': '追加到官方人格之后',
    'derived.prompt': 'Prompt 内容',
    'derived.promptPlaceholder': '输入这个模式的私人 Prompt…',
    'derived.delete': '删除此预设',
    'derived.add': '添加预设',
    'derived.save': '保存并应用',
    'derived.saving': '正在保存并注册…',
    'derived.saved': '预设已保存并应用。',
    'derived.reload': '重新读取',
    'derived.customName': '自定义模式',
    'derived.invalid': '请检查：ID 仅含小写字母、数字和连字符；ID 不可重复，名称和 Prompt 不能为空。',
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
    'auto.description': 'Default new sessions to Auto review and override only the reviewer system prompt (model and effort are managed by DSH).',
    'neko.title': 'Home title and badge',
    'neko.description': 'Customize the home title, badge, font sizes, and rotating copy.',
    'mode.title': 'Mode switching',
    'mode.description': 'Provide the mode tool and in-session switching, replacing the official header label with a switcher.',
    'modePresentation.help': 'Customize display names and visibility for official modes. Chat (chatEnabled) and Legacy (legacyEnabled) sync bidirectionally with DSH Session modes settings, and built-in hidden modes such as Minimal can be shown here. Clear a name and leave the field to restore the official name.',
    'modePresentation.loading': 'Loading the official preset roster…',
    'modePresentation.failed': 'Could not load the official preset roster: {message}',
    'modePresentation.retry': 'Retry',
    'modePresentation.invalid': 'The Host returned an unrecognized preset roster.',
    'modePresentation.name': 'Display name',
    'modePresentation.visible': 'Visible',
    'modePresentation.reset': 'Reset',
    'modePresentation.custom': 'Custom modes are managed fully in Custom presets below, not overridden here. Hidden official presets remain available to the mode_switch tool.',
    'noAuth.title': 'Local authentication and source fence',
    'noAuth.description': 'Manage local token admission and source-fence behavior while preserving the safety gates.',
    'noAuth.allowRemote': 'Enable for non-loopback trustedHosts deployments (high risk)',
    'noAuth.relax': 'Relax the browser source fence',
    'noAuth.scope': 'Source-fence scope',
    'noAuth.navigation': 'GET / HEAD navigation only',
    'noAuth.all': 'All methods, including writes',
    'noAuth.warning': 'Disabling this module restores the official token and source-fence behavior. Open pages may need to authenticate again.',
    'derived.title': 'Custom presets',
    'derived.description': 'Replace only the prompt while tracking the upstream ptc (Agent Mode) tools and settings.',
    'derived.help': 'Replace uses your complete persona prefix; Append keeps the official prefix and adds your text. Saving updates the roster immediately. New sessions use the new revision; an existing session can reselect its mode. Presets stay on this machine and never enter the package repository.',
    'derived.loading': 'Loading local presets…',
    'derived.empty': 'No custom presets yet. Add one, then provide its ID, name, and prompt.',
    'derived.id': 'Mode ID (lowercase letters, digits, and hyphens)',
    'derived.name': 'Display name',
    'derived.descriptionField': 'Description (optional; leave blank for default)',
    'derived.descriptionPlaceholder': 'Custom prompt preset; tools and settings follow upstream ptc (Agent Mode).',
    'derived.mode': 'Prompt mode',
    'derived.replace': 'Replace the persona prefix',
    'derived.append': 'Append after the official persona',
    'derived.prompt': 'Prompt',
    'derived.promptPlaceholder': 'Enter the private prompt for this mode…',
    'derived.delete': 'Delete preset',
    'derived.add': 'Add preset',
    'derived.save': 'Save and apply',
    'derived.saving': 'Saving and registering…',
    'derived.saved': 'Presets saved and applied.',
    'derived.reload': 'Reload',
    'derived.customName': 'Custom mode',
    'derived.invalid': 'Check the entries: IDs contain only lowercase letters, digits, and hyphens; IDs must be unique, and names and prompts cannot be empty.',
  },
};

const MODULES: {id: ModuleId; title: string; description: string; ready: boolean}[] = [
  { id: 'sidebarRowHider', title: 'sidebar.title', description: 'sidebar.description', ready: true },
  { id: 'nekoHero', title: 'neko.title', description: 'neko.description', ready: true },
  { id: 'autoDefault', title: 'auto.title', description: 'auto.description', ready: true },
  { id: 'modeSwitch', title: 'mode.title', description: 'mode.description', ready: true },
  { id: 'noAuth', title: 'noAuth.title', description: 'noAuth.description', ready: true },
  { id: 'derivedPresets', title: 'derived.title', description: 'derived.description', ready: true },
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
.dbg-input,.dbg-textarea{box-sizing:border-box;width:100%;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;padding:7px 10px}
.dbg-textarea{min-height:220px;resize:vertical;font-family:var(--ds-font-family-code,monospace);line-height:1.55;tab-size:2}
.dbg-button{min-height:32px;padding:5px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;cursor:pointer}
.dbg-button:disabled,.dbg-input:disabled,.dbg-textarea:disabled,.dbg-select:disabled{opacity:.55;cursor:not-allowed}
.dbg-input:focus-visible,.dbg-textarea:focus-visible,.dbg-select:focus-visible,.dbg-button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dbg-derived{display:flex;flex-direction:column;gap:14px;border-top:1px solid var(--dsw-alias-border-l2);padding-top:14px}
.dbg-status{min-height:20px;margin:0;color:var(--dsw-alias-label-secondary);font-size:12px}
.dbg-mode-row{display:grid;grid-template-columns:minmax(120px,1fr) minmax(180px,2fr) auto auto;gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid var(--dsw-alias-border-l2)}
.dbg-mode-row:last-child{border-bottom:0}
.dbg-mode-id{display:flex;flex-direction:column;gap:2px;min-width:0}
.dbg-mode-name-label{display:flex;align-items:center;gap:8px;font-size:12px}
.dbg-mode-name-label .dbg-input{min-width:0}
@media(max-width:640px){.dbg-card__head{gap:12px}}
@media(max-width:640px){.dbg-mode-row{grid-template-columns:1fr auto}.dbg-mode-name-label{grid-column:1/-1}}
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

export function SettingsPage({form, configForms, t, autoT, presetT, sidebarTargetsStore, sidebarTargets}: {
  form: ConfigForm<BetterGuiConfig>;
  configForms?: ConfigForms;
  t: Translate;
  autoT: Translate;
  presetT: Translate;
  sidebarTargetsStore?: SidebarTargetsStore;
  sidebarTargets?: SidebarAvailability;
}) {
  const [snapshot, setSnapshot] = React.useState(() => form.getSnapshot());
  const [pending, setPending] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);
  const [storeTargets, setStoreTargets] = React.useState<SidebarAvailability>(
    () => sidebarTargets ?? sidebarTargetsStore?.getSnapshot() ?? ALL_SIDEBAR_TARGETS_AVAILABLE,
  );
  const [externalRuleCount, setExternalRuleCount] = React.useState(() => getExternalSidebarRuleCount());

  React.useEffect(() => form.subscribe(() => setSnapshot(form.getSnapshot())), [form]);
  React.useEffect(() => {
    if (sidebarTargets !== undefined) {
      setStoreTargets(sidebarTargets);
      return undefined;
    }
    if (!sidebarTargetsStore) return undefined;
    setStoreTargets(sidebarTargetsStore.getSnapshot());
    const unsubscribe = sidebarTargetsStore.subscribe(() => {
      setStoreTargets(sidebarTargetsStore.getSnapshot());
    });
    void sidebarTargetsStore.refresh();
    return unsubscribe;
  }, [sidebarTargetsStore, sidebarTargets]);
  React.useEffect(() => {
    setExternalRuleCount(getExternalSidebarRuleCount());
    return subscribeExternalRules(() => setExternalRuleCount(getExternalSidebarRuleCount()));
  }, []);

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
  const modePresentation = config?.modules.modeSwitch?.presentation ?? {};
  const visibility: SidebarVisibility = {
    ...DEFAULT_SIDEBAR_VISIBILITY,
    ...sidebar,
  };
  const resolvedTargets = sidebarTargets ?? storeTargets;
  const visibleSidebarRows = SIDEBAR_ROWS.filter(row => resolvedTargets[row.key] === true);
  const showSidebarModule = visibleSidebarRows.length > 0 || externalRuleCount > 0;

  return <div className="dbg-page">
    <style>{CSS}</style>
    <h1 className="dbg-heading">{t('title')}</h1>
    <p className="dbg-subtitle">{t('subtitle')}</p>
    {snapshot.status === 'unavailable' ? <p className="dbg-note" role="alert">{t('unavailable')}</p> : null}
    {MODULES.map(module => {
      if (module.id === 'sidebarRowHider' && !showSidebarModule) return null;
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
          {visibleSidebarRows.length > 0 ? <>
            <strong>{t('sidebar.rows')}</strong>
            {visibleSidebarRows.map(row => <label className="dbg-check-row" key={row.key}>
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
          </> : null}
          <p className="dbg-note">{t('sidebar.external')} <code className="dbg-code">registerSidebarRule</code></p>
          {enabled ? <SidebarShortcuts visibility={visibility} available={resolvedTargets} /> : null}
        </div> : null}
        {module.id === 'nekoHero' && enabled ? <NekoHeroSection /> : null}
        {module.id === 'autoDefault' && enabled ? <AutoReviewSettings form={form} t={autoT} /> : null}
        {module.id === 'modeSwitch' && enabled ? <ModePresentationSettings
          t={t}
          presetT={presetT}
          presentation={modePresentation}
          disabled={disabled}
          commit={commit}
          configForms={configForms}
          betterGuiForm={form}
        /> : null}
        {module.id === 'derivedPresets' && enabled ? <DerivedPresetsSettings t={t} /> : null}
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

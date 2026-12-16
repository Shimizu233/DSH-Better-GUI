import { createElement } from 'react';
import type { ClientContext } from './contracts';
import { watchModule } from './lifecycle';
import {
  DEFAULT_SIDEBAR_VISIBILITY,
  mountSidebar,
  type SidebarVisibility,
} from './modules/sidebar-row-hider';
import { dictionaries, SettingsPage, type BetterGuiConfig, type Translate } from './settings';
import { mountWorkspace, type WorkspaceClientContext } from './modules/workspace-open-dir';
import { mountNekoHero } from './modules/neko-hero';
import { createModelCatalogLoader, dictionaries as autoDictionaries } from './modules/auto-default';
import { mountModeSwitch } from './modules/mode-switch';

export { registerSidebarRule } from './modules/sidebar-row-hider';
export type { ExternalSidebarRule } from './modules/sidebar-row-hider';
export type { BetterGuiConfig } from './settings';

export const inject = ['slots', 'locale', 'configForms', 'remote', 'remote.session'];

function sidebarVisibility(config: BetterGuiConfig | undefined): SidebarVisibility {
  return {
    ...DEFAULT_SIDEBAR_VISIBILITY,
    ...config?.modules.sidebarRowHider,
  };
}

export function apply(ctx: ClientContext): void {
  const slots = ctx.slots ?? ctx.get<NonNullable<ClientContext['slots']>>('slots');
  const locale = ctx.locale ?? ctx.get<NonNullable<ClientContext['locale']>>('locale');
  const configForms = ctx.configForms ?? ctx.get<NonNullable<ClientContext['configForms']>>('configForms');
  if (!slots || !locale || !configForms) return;

  ctx.effect(() => locale.register('better-gui', dictionaries), 'dsh-better-gui: locale');
  ctx.effect(() => locale.register('auto-default', autoDictionaries), 'dsh-better-gui: auto review locale');
  const t: Translate = locale.bind('better-gui');
  const autoT: Translate = locale.bind('auto-default');
  const presetT: Translate = locale.bind('settings.agentPreset');
  const form = configForms.get<BetterGuiConfig>('better-gui');
  const loadCatalog = createModelCatalogLoader(ctx);

  watchModule(
    ctx,
    form,
    value => value?.modules.sidebarRowHider?.enabled === true ? sidebarVisibility(value) : null,
    value => mountSidebar(sidebarVisibility(value)),
    'dsh-better-gui: sidebar module lifecycle',
  );
  watchModule(
    ctx,
    form,
    value => value?.modules.workspaceOpenDir?.enabled === true ? {} : null,
    () => mountWorkspace(ctx as WorkspaceClientContext),
    'dsh-better-gui: workspace module lifecycle',
  );
  watchModule(
    ctx,
    form,
    value => value?.modules.nekoHero?.enabled === true ? {} : null,
    () => mountNekoHero(),
    'dsh-better-gui: neko hero lifecycle',
  );
  watchModule(
    ctx,
    form,
    value => value?.modules.modeSwitch?.enabled === true ? value.modules.modeSwitch.presentation ?? {} : null,
    value => mountModeSwitch(ctx, value?.modules.modeSwitch?.presentation ?? {}),
    'dsh-better-gui: mode switch lifecycle',
  );
  ctx.effect(() => slots.inject('settings.section', () => slots.register({
    name: 'settings.section',
    id: 'better-gui',
    order: 19,
    label: () => t('nav'),
  }, () => createElement(SettingsPage, {form, t, autoT, presetT, loadCatalog}))), 'dsh-better-gui: unified settings');
}

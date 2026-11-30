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
  const t: Translate = locale.bind('better-gui');
  const form = configForms.get<BetterGuiConfig>('better-gui');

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
  ctx.effect(() => slots.inject('settings.section', () => slots.register({
    name: 'settings.section',
    id: 'better-gui',
    order: 19,
    label: () => t('nav'),
  }, () => createElement(SettingsPage, {form, t}))), 'dsh-better-gui: unified settings');
}

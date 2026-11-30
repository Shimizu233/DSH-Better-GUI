import { createElement } from 'react';
import type { ClientContext, ConfigForm, Dispose } from './contracts';
import {
  DEFAULT_SIDEBAR_VISIBILITY,
  mountSidebar,
  type SidebarVisibility,
} from './modules/sidebar-row-hider';
import { dictionaries, SettingsPage, type BetterGuiConfig, type Translate } from './settings';

export { registerSidebarRule } from './modules/sidebar-row-hider';
export type { ExternalSidebarRule } from './modules/sidebar-row-hider';
export type { BetterGuiConfig } from './settings';

export const inject = ['slots', 'locale', 'configForms'];

function sidebarVisibility(config: BetterGuiConfig | undefined): SidebarVisibility {
  return {
    ...DEFAULT_SIDEBAR_VISIBILITY,
    ...config?.modules.sidebarRowHider,
  };
}

function watchSidebar(ctx: ClientContext, form: ConfigForm<BetterGuiConfig>): void {
  ctx.effect(() => {
    let mounted: Dispose | undefined;
    let signature = '';

    const sync = () => {
      const value = form.getSnapshot().value;
      const enabled = value?.modules.sidebarRowHider?.enabled === true;
      const visibility = sidebarVisibility(value);
      const nextSignature = enabled ? JSON.stringify(visibility) : '';
      if (nextSignature === signature) return;
      mounted?.();
      mounted = undefined;
      signature = nextSignature;
      if (enabled) mounted = mountSidebar(visibility);
    };

    sync();
    const unsubscribe = form.subscribe(sync);
    return () => {
      unsubscribe();
      mounted?.();
    };
  }, 'dsh-better-gui: sidebar module lifecycle');
}

export function apply(ctx: ClientContext): void {
  const slots = ctx.slots ?? ctx.get<NonNullable<ClientContext['slots']>>('slots');
  const locale = ctx.locale ?? ctx.get<NonNullable<ClientContext['locale']>>('locale');
  const configForms = ctx.configForms ?? ctx.get<NonNullable<ClientContext['configForms']>>('configForms');
  if (!slots || !locale || !configForms) return;

  ctx.effect(() => locale.register('better-gui', dictionaries), 'dsh-better-gui: locale');
  const t: Translate = locale.bind('better-gui');
  const form = configForms.get<BetterGuiConfig>('better-gui');

  watchSidebar(ctx, form);
  ctx.effect(() => slots.inject('settings.section', () => slots.register({
    name: 'settings.section',
    id: 'better-gui',
    order: 19,
    label: () => t('nav'),
  }, () => createElement(SettingsPage, {form, t}))), 'dsh-better-gui: unified settings');
}

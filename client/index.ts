import { createElement } from 'react';
import type { ClientContext } from './contracts';
import { watchModule } from './lifecycle';
import {
  DEFAULT_SIDEBAR_VISIBILITY,
  fetchSidebarTargets,
  mountSidebar,
  NO_SIDEBAR_TARGETS_AVAILABLE,
  type SidebarAvailability,
  type SidebarVisibility,
} from './modules/sidebar-row-hider';
import {
  dictionaries,
  SettingsPage,
  type BetterGuiConfig,
  type SidebarTargetsStore,
  type Translate,
} from './settings';
import { mountNekoHero } from './modules/neko-hero';
import { dictionaries as autoDictionaries } from './modules/auto-default';
import { mountModeSwitch } from './modules/mode-switch';

export { registerSidebarRule } from './modules/sidebar-row-hider';
export type { ExternalSidebarRule, SidebarAvailability } from './modules/sidebar-row-hider';
export type { BetterGuiConfig, SidebarTargetsStore } from './settings';

export const inject = ['slots', 'locale', 'configForms', 'remote'];

function sidebarVisibility(config: BetterGuiConfig | undefined): SidebarVisibility {
  return {
    ...DEFAULT_SIDEBAR_VISIBILITY,
    ...config?.modules.sidebarRowHider,
  };
}

function createSidebarTargetsStore(): SidebarTargetsStore {
  let current: SidebarAvailability = { ...NO_SIDEBAR_TARGETS_AVAILABLE };
  let resolved = false;
  let inFlight: Promise<void> | null = null;
  let disposed = false;
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const listener of [...listeners]) listener();
  };

  const refresh = () => {
    if (disposed) return Promise.resolve();
    if (inFlight !== null) return inFlight;
    const run = fetchSidebarTargets().then((next) => {
      if (disposed) return;
      const changed = !resolved || JSON.stringify(current) !== JSON.stringify(next);
      current = next;
      resolved = true;
      if (changed) notify();
    }).finally(() => {
      if (inFlight === run) inFlight = null;
    });
    inFlight = run;
    return run;
  };

  return {
    getSnapshot: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    refresh,
    dispose() {
      disposed = true;
      listeners.clear();
    },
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
  const sidebarTargetsStore = createSidebarTargetsStore();

  ctx.effect(() => {
    void sidebarTargetsStore.refresh();
    return () => sidebarTargetsStore.dispose();
  }, 'dsh-better-gui: sidebar target discovery');

  ctx.effect(() => {
    let mounted: (() => void) | undefined;
    let signature: string | undefined;

    const sync = () => {
      const value = form.getSnapshot().value;
      const enabled = value?.modules.sidebarRowHider?.enabled === true;
      if (!enabled) {
        mounted?.();
        mounted = undefined;
        signature = undefined;
        return;
      }
      const visibility = sidebarVisibility(value);
      const available = sidebarTargetsStore.getSnapshot();
      const nextSignature = JSON.stringify([visibility, available]);
      if (nextSignature === signature) return;
      mounted?.();
      signature = nextSignature;
      mounted = mountSidebar(visibility, available);
    };

    sync();
    const offForm = form.subscribe(sync);
    const offTargets = sidebarTargetsStore.subscribe(sync);
    return () => {
      offForm();
      offTargets();
      mounted?.();
    };
  }, 'dsh-better-gui: sidebar module lifecycle');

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
  }, () => createElement(SettingsPage, {form, configForms, t, autoT, presetT, sidebarTargetsStore}))), 'dsh-better-gui: unified settings');
}

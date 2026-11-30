import type { Context } from '@deepseek-ai/cordis';
import { readModuleEnabled, type ModuleContainer } from './config.js';
import * as workspaceOpenDir from './modules/workspace-open-dir.js';
import * as nekoHero from './modules/neko-hero.js';
import * as autoDefault from './modules/auto-default/index.js';
import * as modeSwitch from './modules/mode-switch.js';
import * as noAuth from './modules/no-auth.js';
import * as derivedPresets from './modules/derived-presets.js';
import { readNoAuthConfig } from './config.js';

export { Config } from './config.js';

export const name = 'dsh-better-gui';
export const inject: string[] = [];

export function apply(ctx: Context, config: ModuleContainer): void {
  workspaceOpenDir.apply(ctx, () => readModuleEnabled(config, 'workspaceOpenDir'));
  nekoHero.apply(ctx, () => readModuleEnabled(config, 'nekoHero'));
  autoDefault.apply(ctx, config, () => readModuleEnabled(config, 'autoDefault'));
  modeSwitch.apply(ctx, () => readModuleEnabled(config, 'modeSwitch'));
  noAuth.apply(ctx, {...readNoAuthConfig(config), enabled: true}, () => readModuleEnabled(config, 'noAuth'));
  derivedPresets.apply(ctx, {isEnabled: () => readModuleEnabled(config, 'derivedPresets')});
}

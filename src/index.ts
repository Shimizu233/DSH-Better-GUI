import type { Context } from '@deepseek-ai/cordis';
import { readModuleEnabled, type ModuleContainer } from './config.js';
import * as workspaceOpenDir from './modules/workspace-open-dir.js';
import * as nekoHero from './modules/neko-hero.js';
import * as autoDefault from './modules/auto-default/index.js';
import * as modeSwitch from './modules/mode-switch.js';

export { Config } from './config.js';

export const name = 'dsh-better-gui';
export const inject: string[] = [];

export function apply(ctx: Context, config: ModuleContainer): void {
  workspaceOpenDir.apply(ctx, () => readModuleEnabled(config, 'workspaceOpenDir'));
  nekoHero.apply(ctx, () => readModuleEnabled(config, 'nekoHero'));
  autoDefault.apply(ctx, config, () => readModuleEnabled(config, 'autoDefault'));
  modeSwitch.apply(ctx, () => readModuleEnabled(config, 'modeSwitch'));
}

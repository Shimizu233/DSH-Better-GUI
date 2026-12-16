import type { Context } from '@deepseek-ai/cordis';
import { readModuleEnabled, type ModuleContainer } from './config.js';
import * as workspaceOpenDir from './modules/workspace-open-dir.js';
import * as nekoHero from './modules/neko-hero.js';
import * as autoDefault from './modules/auto-default/index.js';
import * as modeSwitch from './modules/mode-switch.js';
import * as noAuth from './modules/no-auth.js';
import * as derivedPresets from './modules/derived-presets.js';
import { readNoAuthConfig, readModePresentation } from './config.js';

export { Config } from './config.js';

export const name = 'dsh-better-gui';
// Unified module calls do not inherit each migrated module's own inject metadata.
// These services are read synchronously by no-auth / mode-switch / workspace routes,
// so the parent fiber must wait for them instead of racing their publication.
export const inject: string[] = ['connection', 'connection.authentication', 'webServer', 'tools'];

export function apply(ctx: Context, config: ModuleContainer): void {
  workspaceOpenDir.apply(ctx, () => readModuleEnabled(config, 'workspaceOpenDir'));
  nekoHero.apply(ctx, () => readModuleEnabled(config, 'nekoHero'));
  autoDefault.apply(ctx, config, () => readModuleEnabled(config, 'autoDefault'));
  modeSwitch.apply(ctx, () => readModuleEnabled(config, 'modeSwitch'), () => readModePresentation(config));
  noAuth.apply(ctx, {...readNoAuthConfig(config), enabled: true}, () => readModuleEnabled(config, 'noAuth'));
  derivedPresets.apply(ctx, {isEnabled: () => readModuleEnabled(config, 'derivedPresets')});
}

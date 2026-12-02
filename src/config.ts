import z from '@deepseek-ai/schemastery';
import { reviewerSchema } from './modules/auto-default/config.js';

export const MODULE_IDS = [
  'autoDefault',
  'nekoHero',
  'modeSwitch',
  'noAuth',
  'derivedPresets',
  'sidebarRowHider',
  'workspaceOpenDir',
] as const;

export type ModuleId = typeof MODULE_IDS[number];

export const SIDEBAR_ROW_KEYS = [
  'agentsAnywhere',
  'remote',
  'guizangDesign',
  'forgeReview',
  'toolkitDock',
] as const;

export type SidebarRowKey = typeof SIDEBAR_ROW_KEYS[number];
export type SidebarVisibility = Record<SidebarRowKey, boolean>;

export interface ModuleSwitchConfig {
  enabled: boolean;
}

const moduleSwitch = z.object({
  enabled: z.boolean().default(false),
}).default({}).volatile();

const sidebarModuleSwitch = z.object({
  enabled: z.boolean().default(false),
  agentsAnywhere: z.boolean().default(true),
  remote: z.boolean().default(true),
  guizangDesign: z.boolean().default(true),
  forgeReview: z.boolean().default(true),
  toolkitDock: z.boolean().default(true),
}).default({}).volatile();

const noAuthModuleSwitch = z.object({
  enabled: z.boolean().default(false),
  allowRemote: z.boolean().default(false),
  relaxSourceFence: z.boolean().default(true),
  relaxSourceFenceScope: z.string().default('navigation'),
}).default({}).volatile();

const autoDefaultModuleSwitch = z.object({
  enabled: z.boolean().default(false),
  // The user's choice lives in dbg, never in the official permission config,
  // whose schema cannot persist the contributed `auto` preset.
  defaultPreset: z.string().default('auto').volatile(),
}).default({}).volatile();

/** Loader and the settings form share this schema. Every module starts disabled. */
export const Config = z.object({
  review: reviewerSchema,
  modules: z.object({
    autoDefault: autoDefaultModuleSwitch,
    nekoHero: moduleSwitch,
    modeSwitch: moduleSwitch,
    noAuth: noAuthModuleSwitch,
    derivedPresets: moduleSwitch,
    sidebarRowHider: sidebarModuleSwitch,
    workspaceOpenDir: moduleSwitch,
  }).default({}),
});

interface VolatileValue<T> {
  get(): T;
}

type MaybeVolatile<T> = T | VolatileValue<T>;

export interface ModuleContainer {
  modules?: MaybeVolatile<Partial<Record<ModuleId, MaybeVolatile<Partial<ModuleSwitchConfig>>>>>;
}

function unwrap<T>(value: MaybeVolatile<T> | undefined): T | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'object' && value !== null && 'get' in value && typeof value.get === 'function') {
    return value.get();
  }
  return value as T;
}

/** Read both Loader volatile references and plain objects used by tests. */
export function readModuleEnabled(config: ModuleContainer | undefined, id: ModuleId): boolean {
  const modules = unwrap(config?.modules);
  const module = unwrap(modules?.[id]);
  return module?.enabled === true;
}

/** Read the five built-in sidebar switches, preserving their legacy defaults. */
export function readSidebarVisibility(config: ModuleContainer | undefined): SidebarVisibility {
  const modules = unwrap(config?.modules);
  const source = unwrap(modules?.sidebarRowHider) as Partial<SidebarVisibility> | undefined;
  return Object.fromEntries(
    SIDEBAR_ROW_KEYS.map(key => [key, source?.[key] !== false]),
  ) as SidebarVisibility;
}

export interface NoAuthModuleConfig {
  allowRemote: boolean;
  relaxSourceFence: boolean;
  relaxSourceFenceScope: 'navigation' | 'all';
}

export function readNoAuthConfig(config: ModuleContainer | undefined): NoAuthModuleConfig {
  const modules = unwrap(config?.modules);
  const source = unwrap(modules?.noAuth) as Partial<NoAuthModuleConfig> | undefined;
  return {
    allowRemote: source?.allowRemote === true,
    relaxSourceFence: source?.relaxSourceFence !== false,
    relaxSourceFenceScope: source?.relaxSourceFenceScope === 'all' ? 'all' : 'navigation',
  };
}

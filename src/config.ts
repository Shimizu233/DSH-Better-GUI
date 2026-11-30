import z from '@deepseek-ai/schemastery';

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

export interface ModuleSwitchConfig {
  enabled: boolean;
}

const moduleSwitch = z.object({
  enabled: z.boolean().default(false),
}).default({}).volatile();

/** Loader and the settings form share this schema. Every module starts disabled. */
export const Config = z.object({
  modules: z.object({
    autoDefault: moduleSwitch,
    nekoHero: moduleSwitch,
    modeSwitch: moduleSwitch,
    noAuth: moduleSwitch,
    derivedPresets: moduleSwitch,
    sidebarRowHider: moduleSwitch,
    workspaceOpenDir: moduleSwitch,
  }).default({}),
});

interface VolatileValue<T> {
  get(): T;
}

type MaybeVolatile<T> = T | VolatileValue<T>;

interface ModuleContainer {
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

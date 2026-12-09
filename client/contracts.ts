export type Dispose = () => void;
export type EffectResult = void | Dispose | Iterable<Dispose>;

export interface EffectContext {
  effect(callback: () => EffectResult, description?: string): void;
}

export interface SlotOptions {
  name: string;
  id: string;
  order?: number;
  /** Lowest priority wins when a registration reuses an existing list id. */
  priority?: number;
  label?: string | (() => string);
}

export interface SlotRegistry {
  inject(key: string, callback: () => EffectResult): Dispose;
  register(options: SlotOptions, component: unknown): Dispose;
}

export interface LocaleService {
  register(namespace: string, dictionaries: Record<string, Record<string, string>>): Dispose;
  bind(namespace: string): (key: string, values?: Record<string, string | number>) => string;
}

export interface SettingsPathOp {
  op: 'set' | 'unset';
  path: string[];
  value?: unknown;
}

export interface ConfigFormSnapshot<T> {
  status: 'loading' | 'ready' | 'unavailable';
  value: T | undefined;
  revision: number | undefined;
  writable: boolean;
}

export interface ConfigForm<T> {
  getSnapshot(): ConfigFormSnapshot<T>;
  subscribe(listener: () => void): Dispose;
  mutate(ops: readonly SettingsPathOp[], expectedRevision?: number): Promise<boolean>;
}

export interface ConfigForms {
  get<T>(entryId: string): ConfigForm<T>;
}

export interface ClientContext extends EffectContext {
  remote?: any;
  slots?: SlotRegistry;
  locale?: LocaleService;
  configForms?: ConfigForms;
  get<T = unknown>(key: string): T | undefined;
  inject(names: string[], callback: (context: any) => void): unknown;
}

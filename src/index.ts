import type { Context } from '@deepseek-ai/cordis';

export { Config } from './config.js';

export const name = 'dsh-better-gui';
export const inject: string[] = [];

export function apply(_ctx: Context, _config: unknown): void {
  // Modules are attached here after their migration and isolated verification.
}

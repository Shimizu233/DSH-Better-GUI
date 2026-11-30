import type { ClientContext, ConfigForm, Dispose } from './contracts';

/** Mount a module from resolved settings and dispose it before every change or unload. */
export function watchModule<T>(
  ctx: ClientContext,
  form: ConfigForm<T>,
  select: (value: T | undefined) => unknown,
  mount: (value: T | undefined) => Dispose,
  description: string,
): void {
  ctx.effect(() => {
    let mounted: Dispose | undefined;
    let signature: string | undefined;

    const sync = () => {
      const value = form.getSnapshot().value;
      const selected = select(value);
      const nextSignature = selected === null ? undefined : JSON.stringify(selected);
      if (nextSignature === signature) return;
      mounted?.();
      mounted = undefined;
      signature = nextSignature;
      if (selected !== null) mounted = mount(value);
    };

    sync();
    const unsubscribe = form.subscribe(sync);
    return () => {
      unsubscribe();
      mounted?.();
    };
  }, description);
}

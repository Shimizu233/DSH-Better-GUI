import * as React from 'react';
import type { Translate } from '../settings';

export type PromptMode = 'replace' | 'append';

/** Wire type mirrored from the Host without importing Node modules into Client. */
export interface CustomPreset {
  id: string;
  name: string;
  prompt: string;
  mode: PromptMode;
  order?: number;
  description?: string;
}

async function responseJson(response: Response): Promise<any> {
  const value = await response.json();
  if (!response.ok) throw new Error(value?.error ?? `HTTP ${response.status}`);
  return value;
}

export function DerivedPresetsSettings({t}: {t: Translate}) {
  const [presets, setPresets] = React.useState<CustomPreset[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setMessage(null);
    try {
      const response = await fetch('/dsh-better-gui/presets', {cache: 'no-store'});
      const value = await responseJson(response);
      setPresets(Array.isArray(value?.presets) ? value.presets : []);
      setDirty(false);
      if (typeof value?.error === 'string' && value.error !== '') setMessage(value.error);
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setLoading(false);
    }
  };

  React.useEffect(() => { void load(); }, []);

  const update = (index: number, patch: Partial<CustomPreset>) => {
    setPresets(current => current.map((preset, at) => at === index ? {...preset, ...patch} : preset));
    setDirty(true);
  };

  const add = () => {
    let index = presets.length + 1;
    let id = `custom-${index}`;
    while (presets.some(preset => preset.id === id)) id = `custom-${++index}`;
    setPresets(current => [...current, {
      id,
      name: t('derived.customName'),
      prompt: '',
      mode: 'replace',
      order: 20 + current.length,
    }]);
    setDirty(true);
  };

  const save = async () => {
    const ids = presets.map(preset => preset.id.trim());
    if (presets.some(preset => !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(preset.id.trim()) || preset.name.trim() === '' || preset.prompt.trim() === '') || new Set(ids).size !== ids.length) {
      setMessage(t('derived.invalid'));
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      const response = await fetch('/dsh-better-gui/presets', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({presets}),
      });
      const value = await responseJson(response);
      setPresets(Array.isArray(value?.presets) ? value.presets : presets);
      setDirty(false);
      setMessage(typeof value?.error === 'string' && value.error !== '' ? value.error : t('derived.saved'));
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
    }
  };

  return <div className="dbg-derived" data-dbg-derived>
    <p className="dbg-note">{t('derived.help')}</p>
    {loading ? <p className="dbg-note">{t('derived.loading')}</p> : null}
    {!loading && presets.length === 0 ? <p className="dbg-note">{t('derived.empty')}</p> : null}
    {presets.map((preset, index) => <div className="dbg-fields" key={index}>
      <label className="dbg-check-row">
        <span>{t('derived.id')}</span>
        <input className="dbg-input" value={preset.id} data-dbg-preset-id={index}
          disabled={saving} onChange={event => update(index, {id: event.target.value})} />
      </label>
      <label className="dbg-check-row">
        <span>{t('derived.name')}</span>
        <input className="dbg-input" value={preset.name} data-dbg-preset-name={index}
          disabled={saving} onChange={event => update(index, {name: event.target.value})} />
      </label>
      <label className="dbg-check-row">
        <span>{t('derived.descriptionField')}</span>
        <input className="dbg-input" value={preset.description ?? ''} placeholder={t('derived.descriptionPlaceholder')}
          maxLength={240} data-dbg-preset-description={index}
          disabled={saving} onChange={event => update(index, {description: event.target.value})} />
      </label>
      <label className="dbg-check-row">
        <span>{t('derived.mode')}</span>
        <select className="dbg-select" value={preset.mode} data-dbg-preset-mode={index}
          disabled={saving} onChange={event => update(index, {mode: event.target.value as PromptMode})}>
          <option value="replace">{t('derived.replace')}</option>
          <option value="append">{t('derived.append')}</option>
        </select>
      </label>
      <textarea className="dbg-textarea" value={preset.prompt} placeholder={t('derived.promptPlaceholder')}
        aria-label={t('derived.prompt')} data-dbg-preset-prompt={index}
        disabled={saving} onChange={event => update(index, {prompt: event.target.value})} />
      <div>
        <button type="button" className="dbg-button" data-dbg-preset-delete={index} disabled={saving}
          onClick={() => {
            setPresets(current => current.filter((_item, at) => at !== index));
            setDirty(true);
          }}>{t('derived.delete')}</button>
      </div>
    </div>)}
    <div className="dbg-check-row">
      <button type="button" className="dbg-button" data-dbg-preset-add disabled={saving || loading} onClick={add}>{t('derived.add')}</button>
      <button type="button" className="dbg-button" data-dbg-preset-save disabled={!dirty || saving} onClick={() => { void save(); }}>
        {saving ? t('derived.saving') : t('derived.save')}
      </button>
      <button type="button" className="dbg-button" data-dbg-preset-reload onClick={() => { void load(); }}>{t('derived.reload')}</button>
    </div>
    {message ? <p className="dbg-note" role="status">{message}</p> : null}
  </div>;
}

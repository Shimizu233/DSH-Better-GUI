import * as React from 'react';
import type { SettingsPathOp } from '../contracts';
import type { Translate } from '../settings';
import { OFFICIAL_COPY_KEYS, translateOfficialCopy } from './mode-switch';

const ROSTER_ROUTE = '/dsh-better-gui/mode-roster';

interface OfficialPresetRow {
  id: string;
  name?: string;
  description?: string;
  broken?: string;
}

export interface ModePresentationEntry {
  name?: string;
  hidden?: boolean;
}

export type ModePresentationMap = Record<string, ModePresentationEntry>;

interface ModePresentationSettingsProps {
  t: Translate;
  presetT: Translate;
  presentation: ModePresentationMap;
  disabled: boolean;
  commit: (ops: readonly SettingsPathOp[]) => Promise<void>;
}

function officialName(id: string, presetT: Translate): string {
  const entry = OFFICIAL_COPY_KEYS[id];
  return translateOfficialCopy(presetT, entry?.name, entry?.fallbackName, id);
}

/** Edit display-only preferences while preserving every preset's actual composition. */
export function ModePresentationSettings({
  t, presetT, presentation, disabled, commit,
}: ModePresentationSettingsProps) {
  const [rows, setRows] = React.useState<OfficialPresetRow[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [attempt, setAttempt] = React.useState(0);
  const [drafts, setDrafts] = React.useState<Record<string, string>>({});

  React.useEffect(() => {
    let active = true;
    setError(null);
    fetch(ROSTER_ROUTE, {cache: 'no-store'})
      .then(async response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const roster = await response.json();
        if (!Array.isArray(roster?.presets)) throw new Error(t('modePresentation.invalid'));
        if (active) setRows(roster.presets.filter((row: any) => typeof row?.id === 'string'));
      })
      .catch(reason => {
        if (!active) return;
        setRows([]);
        setError(reason instanceof Error ? reason.message : String(reason));
      });
    return () => { active = false; };
  }, [attempt, t]);

  const saveName = (id: string) => {
    const value = (drafts[id] ?? presentation[id]?.name ?? '').trim();
    const path = ['modules', 'modeSwitch', 'presentation', id, 'name'];
    void commit(value === ''
      ? [{op: 'unset', path}]
      : [{op: 'set', path, value}]);
  };

  return <div className="dbg-fields" data-dbg-mode-presentation>
    <p className="dbg-note">{t('modePresentation.help')}</p>
    {rows === null ? <p className="dbg-note">{t('modePresentation.loading')}</p> : null}
    {error !== null ? <div className="dbg-check-row" role="alert">
      <span className="dbg-note">{t('modePresentation.failed', {message: error})}</span>
      <button type="button" className="dbg-button" onClick={() => setAttempt(value => value + 1)}>
        {t('modePresentation.retry')}
      </button>
    </div> : null}
    {rows !== null && error === null ? rows.map(row => {
      const id = row.id;
      const original = officialName(id, presetT);
      const hidden = presentation[id]?.hidden === true;
      const value = drafts[id] ?? presentation[id]?.name ?? '';
      return <div className="dbg-mode-row" data-dbg-mode-row={id} key={id}>
        <div className="dbg-mode-id">
          <strong>{original}</strong>
          <code className="dbg-code">{id}</code>
        </div>
        <label className="dbg-mode-name-label">
          <span>{t('modePresentation.name')}</span>
          <input
            className="dbg-input"
            type="text"
            value={value}
            placeholder={original}
            maxLength={80}
            disabled={disabled}
            data-dbg-mode-name={id}
            aria-label={`${t('modePresentation.name')}: ${original}`}
            onChange={event => setDrafts(current => ({...current, [id]: event.target.value}))}
            onBlur={() => saveName(id)}
            onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
          />
        </label>
        <label className="dbg-check-row">
          <input
            className="dbg-check"
            type="checkbox"
            checked={!hidden}
            disabled={disabled}
            data-dbg-mode-visible={id}
            onChange={event => {
              void commit(event.target.checked
                ? [{op: 'unset', path: ['modules', 'modeSwitch', 'presentation', id, 'hidden']}]
                : [{op: 'set', path: ['modules', 'modeSwitch', 'presentation', id, 'hidden'], value: true}]);
            }}
          />
          <span>{t('modePresentation.visible')}</span>
        </label>
        <button
          type="button"
          className="dbg-button"
          disabled={disabled}
          data-dbg-mode-reset={id}
          onClick={() => {
            setDrafts(current => {
              const next = {...current};
              delete next[id];
              return next;
            });
            void commit([
              {op: 'unset', path: ['modules', 'modeSwitch', 'presentation', id, 'name']},
              {op: 'unset', path: ['modules', 'modeSwitch', 'presentation', id, 'hidden']},
            ]);
          }}
        >{t('modePresentation.reset')}</button>
        {row.broken ? <p className="dbg-note" role="alert">{row.broken}</p> : null}
      </div>;
    }) : null}
    <p className="dbg-note">{t('modePresentation.custom')}</p>
  </div>;
}

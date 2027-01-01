import * as React from 'react';
import type { ConfigForm, ConfigForms, SettingsPathOp } from '../contracts';
import type { Translate } from '../settings';
import { OFFICIAL_COPY_KEYS, translateOfficialCopy, tryConfigForm } from './mode-switch';

const ROSTER_ROUTE = '/dsh-better-gui/mode-roster';

interface OfficialPresetRow {
  id: string;
  name?: string;
  description?: string;
  broken?: string;
  isDefault?: boolean;
  availability?: string;
}

interface RosterMeta {
  legacyIds: ReadonlySet<string>;
  legacyEnabled?: boolean;
  chatManagedByHost: boolean;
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
  configForms?: ConfigForms;
  betterGuiForm?: ConfigForm<any>;
}

function officialName(id: string, presetT: Translate): string {
  const entry = OFFICIAL_COPY_KEYS[id];
  return translateOfficialCopy(presetT, entry?.name, entry?.fallbackName, id);
}

/** Edit display-only preferences while staying synchronized with DSH's native mode visibility switches. */
export function ModePresentationSettings({
  t, presetT, presentation, disabled, commit, configForms, betterGuiForm,
}: ModePresentationSettingsProps) {
  const [rows, setRows] = React.useState<OfficialPresetRow[] | null>(null);
  const [rosterMeta, setRosterMeta] = React.useState<RosterMeta>({
    legacyIds: new Set(),
    chatManagedByHost: false,
  });
  const [error, setError] = React.useState<string | null>(null);
  const [syncing, setSyncing] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  const [drafts, setDrafts] = React.useState<Record<string, string>>({});

  const chatForm = React.useMemo(
    () => tryConfigForm<{ chatEnabled?: boolean }>(configForms, 'ui-agent-preset', betterGuiForm),
    [configForms, betterGuiForm],
  );
  const registryForm = React.useMemo(
    () => tryConfigForm<{ legacyEnabled?: boolean }>(configForms, 'agent-preset-registry', betterGuiForm),
    [configForms, betterGuiForm],
  );
  const [chatSnap, setChatSnap] = React.useState(() => chatForm?.getSnapshot());
  const [regSnap, setRegSnap] = React.useState(() => registryForm?.getSnapshot());

  React.useEffect(() => {
    if (!chatForm) {
      setChatSnap(undefined);
      return undefined;
    }
    setChatSnap(chatForm.getSnapshot());
    return chatForm.subscribe(() => setChatSnap(chatForm.getSnapshot()));
  }, [chatForm]);

  React.useEffect(() => {
    if (!registryForm) {
      setRegSnap(undefined);
      return undefined;
    }
    setRegSnap(registryForm.getSnapshot());
    return registryForm.subscribe(() => setRegSnap(registryForm.getSnapshot()));
  }, [registryForm]);

  React.useEffect(() => {
    let active = true;
    setError(null);
    fetch(ROSTER_ROUTE, {cache: 'no-store'})
      .then(async response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const roster = await response.json();
        if (!Array.isArray(roster?.presets)) throw new Error(t('modePresentation.invalid'));
        if (!active) return;
        setRows(roster.presets.filter((row: any) => typeof row?.id === 'string'));
        setRosterMeta({
          legacyIds: new Set(Array.isArray(roster.legacyIds) ? roster.legacyIds : []),
          legacyEnabled: typeof roster.legacyEnabled === 'boolean' ? roster.legacyEnabled : undefined,
          chatManagedByHost: roster.chatManagedByHost === true,
        });
      })
      .catch(reason => {
        if (!active) return;
        setRows([]);
        setError(reason instanceof Error ? reason.message : String(reason));
      });
    return () => { active = false; };
  }, [attempt, t]);

  const mutateHostForm = async (
    targetForm: ConfigForm<any>,
    ops: readonly SettingsPathOp[],
    staleHiddenId?: string,
  ) => {
    setSyncing(true);
    setError(null);
    try {
      const accepted = await targetForm.mutate(ops);
      if (!accepted) {
        setError(t('saveRejected'));
        return;
      }
      if (staleHiddenId !== undefined && presentation[staleHiddenId]?.hidden !== undefined) {
        await commit([{op: 'unset', path: ['modules', 'modeSwitch', 'presentation', staleHiddenId, 'hidden']}]);
      }
      setAttempt(value => value + 1);
    } catch (reason) {
      setError(t('saveFailed', {message: reason instanceof Error ? reason.message : String(reason)}));
    } finally {
      setSyncing(false);
    }
  };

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
      const isLegacyManaged = rosterMeta.legacyIds.has(id) && typeof rosterMeta.legacyEnabled === 'boolean';
      const isChatManaged = id === 'chat' && (rosterMeta.chatManagedByHost || chatSnap?.status === 'ready');
      const isHostHidden = row.availability === 'hidden';
      const chatIsDefault = row.isDefault === true;

      let visible: boolean;
      let toggleDisabled: boolean;
      let onToggle: (nextVisible: boolean) => void;

      if (isLegacyManaged) {
        visible = regSnap?.status === 'ready' && typeof regSnap.value?.legacyEnabled === 'boolean'
          ? regSnap.value.legacyEnabled
          : (rosterMeta.legacyEnabled as boolean);
        toggleDisabled = disabled || syncing || (registryForm !== undefined && (regSnap?.status !== 'ready' || !regSnap.writable));
        onToggle = nextVisible => {
          if (registryForm) {
            void mutateHostForm(registryForm, [{op: 'set', path: ['legacyEnabled'], value: nextVisible}], id);
          } else {
            void commit(nextVisible
              ? [{op: 'unset', path: ['modules', 'modeSwitch', 'presentation', id, 'hidden']}]
              : [{op: 'set', path: ['modules', 'modeSwitch', 'presentation', id, 'hidden'], value: true}]);
          }
        };
      } else if (isChatManaged) {
        visible = chatForm !== undefined && chatSnap?.status === 'ready'
          ? (chatIsDefault || chatSnap.value?.chatEnabled === true)
          : presentation[id]?.hidden !== true;
        toggleDisabled = disabled || syncing || chatIsDefault || (chatForm !== undefined && (chatSnap?.status !== 'ready' || !chatSnap.writable));
        onToggle = nextVisible => {
          if (chatForm) {
            void mutateHostForm(chatForm, [{op: 'set', path: ['chatEnabled'], value: nextVisible}], id);
          } else {
            void commit(nextVisible
              ? [{op: 'unset', path: ['modules', 'modeSwitch', 'presentation', id, 'hidden']}]
              : [{op: 'set', path: ['modules', 'modeSwitch', 'presentation', id, 'hidden'], value: true}]);
          }
        };
      } else if (isHostHidden) {
        visible = presentation[id]?.hidden === false;
        toggleDisabled = disabled || syncing;
        onToggle = nextVisible => {
          void commit(nextVisible
            ? [{op: 'set', path: ['modules', 'modeSwitch', 'presentation', id, 'hidden'], value: false}]
            : [{op: 'unset', path: ['modules', 'modeSwitch', 'presentation', id, 'hidden']}]);
        };
      } else {
        visible = presentation[id]?.hidden !== true;
        toggleDisabled = disabled || syncing;
        onToggle = nextVisible => {
          void commit(nextVisible
            ? [{op: 'unset', path: ['modules', 'modeSwitch', 'presentation', id, 'hidden']}]
            : [{op: 'set', path: ['modules', 'modeSwitch', 'presentation', id, 'hidden'], value: true}]);
        };
      }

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
            checked={visible}
            disabled={toggleDisabled}
            data-dbg-mode-visible={id}
            onChange={event => onToggle(event.target.checked)}
          />
          <span>{t('modePresentation.visible')}</span>
        </label>
        <button
          type="button"
          className="dbg-button"
          disabled={disabled || syncing}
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

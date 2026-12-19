import { useEffect, useState } from 'react';
import { getJson } from '../api';
import ErrorDialog from './ErrorDialog';

const fields = [
  ['name', 'Название'],
  ['roomNumber', 'Номер комнаты'],
  ['location', 'Расположение'],
  ['floor', 'Этаж'],
  ['capacity', 'Вместимость'],
  ['description', 'Описание']
];

export default function RoomForm({ room, onSave, onCancel }) {
  const [values, setValues] = useState(() => Object.fromEntries(
    fields.map(([field]) => [field, String(room?.[field] ?? '')])
  ));
  const [rules, setRules] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    getJson('/api/validation')
      .then(settings => { if (active) setRules(settings.room); })
      .catch(err => { if (active) setLoadError(err); });
    return () => { active = false; };
  }, []);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const payload = Object.fromEntries(fields.map(([field]) => {
      const value = values[field].trim();
      return [field, 'min' in rules[field] ? (value === '' ? null : Number(value)) : value];
    }));

    setBusy(true);
    try {
      await onSave(payload);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="room-form">
      {loadError && <p className="form-warning" role="alert">Правила валидации недоступны. {loadError.message}</p>}
      {!rules && !loadError && <p role="status">Загрузка правил валидации…</p>}
      {rules && (
        <form className="form-panel" onSubmit={submit}>
          <div className="form-grid">
            {fields.map(([field, label]) => {
              const rule = rules[field];
              const props = {
                id: field,
                name: field,
                value: values[field],
                required: rule.required,
                onChange: event => setValues(current => ({ ...current, [field]: event.target.value }))
              };
              return (
                <div className={'field ' + (field === 'name' || field === 'description' ? 'full-width' : '')} key={field}>
                  <label htmlFor={field}>{label}{rule.required ? ' *' : ''}</label>
                  {field === 'description'
                    ? <textarea {...props} rows={4} minLength={rule.minLength} maxLength={rule.maxLength} />
                    : 'min' in rule
                      ? <input {...props} type="number" step="1" min={rule.min} max={rule.max} />
                      : <input {...props} minLength={rule.minLength} maxLength={rule.maxLength} />}
                  <small>{'min' in rule
                    ? 'От ' + rule.min + ' до ' + rule.max
                    : 'До ' + rule.maxLength + ' символов'}</small>
                </div>
              );
            })}
          </div>
          <div className="form-actions">
            <button type="submit" className="button" disabled={busy}>{room ? 'Сохранить изменения' : 'Добавить комнату'}</button>
            <button type="button" className="button button-secondary" disabled={busy} onClick={onCancel}>Отмена</button>
          </div>
        </form>
      )}
      {!rules && <button className="button button-secondary" type="button" onClick={onCancel}>Отмена</button>}
      {error && <ErrorDialog title="Комната не сохранена" error={error} onClose={() => setError(null)} />}
    </div>
  );
}

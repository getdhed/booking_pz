import { useEffect, useId, useRef } from 'react';

export default function ErrorDialog({ title, error, onClose }) {
  const dialog = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    if (!element.open) element.showModal();
    return () => { if (element.open) element.close(); };
  }, []);

  return (
    <dialog ref={dialog} className="error-dialog" aria-labelledby={titleId} onCancel={event => {
      event.preventDefault();
      onClose();
    }}>
      <p className="error-code">Код {error.status || 500}</p>
      <h2 id={titleId}>{title}</h2>
      <p role="alert">{error.message}</p>
      {Array.isArray(error.details) && (
        <ul className="error-list">{error.details.map((detail, index) => <li key={index}>{detail}</li>)}</ul>
      )}
      {error.code === 'stale_revision' && (
        <div>
          <p>Закройте форму и обновите карточку перед повторным изменением.</p>
          {error.details?.current && <pre>{JSON.stringify(error.details.current, null, 2)}</pre>}
        </div>
      )}
      <button className="button" type="button" onClick={onClose}>Закрыть</button>
    </dialog>
  );
}

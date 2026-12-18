(() => {
  const fields = Array.from(
    document.querySelectorAll('textarea[data-autosize]')
  );

  const numericFields = Array.from(
    document.querySelectorAll('input[type="number"][data-max-digits]')
  );

  const formFields = Array.from(
    document.querySelectorAll('input, textarea, select')
  );

  // Единое сообщение для всех ошибок браузерной валидации
  const validationMessage = 'Введите корректные значения.';

  function update(field) {
    const counter = document.getElementById(`${field.id}-count`);

    if (counter) {
      counter.textContent = `${field.value.length} / ${field.maxLength}`;
      counter.hidden = false;
    }

    const styles = window.getComputedStyle(field);

    const border =
      parseFloat(styles.borderTopWidth) +
      parseFloat(styles.borderBottomWidth);

    const minHeight = parseFloat(styles.minHeight);
    const maxHeight = parseFloat(styles.maxHeight);

    // Сбрасываем высоту, чтобы textarea могла
    // как увеличиваться, так и уменьшаться.
    field.style.height = 'auto';

    const contentHeight = field.scrollHeight + border;

    const height = Math.max(
      minHeight,
      Math.min(contentHeight, maxHeight)
    );

    field.style.height = `${height}px`;

    field.style.overflowY =
      contentHeight > height ? 'auto' : 'hidden';
  }

  function updateAll() {
    fields.forEach(update);
  }

  // Автоматическое изменение размера textarea
  fields.forEach((field) => {
    field.addEventListener('input', () => update(field));
  });

  // Ограничение количества цифр в числовых полях
  numericFields.forEach((field) => {
    const maxDigits = Number(field.dataset.maxDigits);

    field.addEventListener('input', () => {
      if (field.value.length > maxDigits) {
        field.value = field.value.slice(0, maxDigits);
      }
    });

    field.addEventListener('paste', (event) => {
      const pastedText =
        event.clipboardData?.getData('text') || '';

      if (
        pastedText.length > maxDigits ||
        field.value.length + pastedText.length > maxDigits
      ) {
        event.preventDefault();
        field.setCustomValidity(validationMessage);
        field.reportValidity();
      }
    });
  });

  // Проверяем стандартные HTML-ограничения,
  // но заменяем системный текст браузера своим.
  function updateValidation(field) {
    // Сначала убираем старое пользовательское сообщение.
    field.setCustomValidity('');

    // После этого браузер снова проверяет:
    // required, min, max, step, pattern и т.д.
    if (!field.validity.valid) {
      field.setCustomValidity(validationMessage);
    }
  }

  formFields.forEach((field) => {
    field.addEventListener('input', () => {
      updateValidation(field);
    });

    field.addEventListener('change', () => {
      updateValidation(field);
    });

    field.addEventListener('invalid', () => {
      field.setCustomValidity(validationMessage);
    });
  });

  let pendingFrame;

  window.addEventListener('resize', () => {
    window.cancelAnimationFrame(pendingFrame);

    pendingFrame = window.requestAnimationFrame(updateAll);
  });

  window.addEventListener('pageshow', updateAll);

  updateAll();

  const editForm = document.querySelector('[data-room-edit]');
  if (editForm) {
    const note = document.getElementById('room-sync-note');
    let checking = false;
    async function checkVersion() {
      if (document.hidden || checking) return;
      checking = true;
      try {
        const response = await fetch('/api/rooms/' + editForm.dataset.roomEdit, { cache: 'no-store' });
        if (response.status === 404) {
          note.textContent = 'Комната удалена другим администратором. Отправьте форму, чтобы сохранить ваши правки в архиве.';
          note.hidden = false;
        } else if (response.ok) {
          const current = await response.json();
          if (current.revision !== Number(editForm.elements.revision.value)) {
            note.textContent = 'Комната изменилась в другой вкладке. Ваши правки находятся в форме. При сохранении будет показано сравнение версий.';
            note.hidden = false;
          }
        }
      } catch {
        // При потере связи форма остаётся доступной с введёнными значениями.
      } finally {
        checking = false;
      }
    }
    setInterval(checkVersion, 4000);
    document.addEventListener('visibilitychange', checkVersion);
  }
})();

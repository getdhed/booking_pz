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
})();
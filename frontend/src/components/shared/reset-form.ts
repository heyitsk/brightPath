/**
 * form.reset() that also gets the dropdowns right. Use it instead of form.reset() wherever a form
 * shows the stored values again after a save (or new filters after a navigation).
 *
 * Why: React keeps a text input's or checkbox's default up to date, but a <select>'s default stays
 * the value from its first render; and a controlled <select> has no default at all, so reset() shows
 * its first option while React still holds the real value. Either way the next submit sent the wrong
 * value (e.g. a second Save undid the first). Each select therefore renders the value it should go
 * back to in `data-reset-to` (attributes are updated on every render), and is set to it here.
 */
export function resetForm(form: HTMLFormElement | null) {
  if (!form) return
  form.reset()
  for (const select of form.querySelectorAll<HTMLSelectElement>('select[data-reset-to]')) {
    select.value = select.dataset.resetTo ?? ''
  }
}

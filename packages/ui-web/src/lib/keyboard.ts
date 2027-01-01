/** The keyboard of a phone stays open after a search, on top of what was found. */
export function hideKeyboard(): void {
  if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
}

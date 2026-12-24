export function downloadText(filename: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  // Deferred so the browser has started reading the blob.
  setTimeout(() => URL.revokeObjectURL(url));
}

export const downloadJson = (filename: string, data: unknown): void =>
  downloadText(filename, JSON.stringify(data, null, 2), 'application/json');

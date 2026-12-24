/** Opens the line with a server while the code that is going to ask it something is still arriving. */
export function greet(address: string | undefined): void {
  const url = URL.parse(address ?? '');
  if (!url) return;
  const link = document.createElement('link');
  link.rel = 'preconnect';
  link.href = url.origin;
  link.crossOrigin = 'anonymous';
  document.head.append(link);
}

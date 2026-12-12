export function initArticleCodeCopy() {
 for (const button of document.querySelectorAll<HTMLButtonElement>('.native-article-body .article-code-copy')) {
  if (button.dataset.ready) continue;
  button.dataset.ready = 'true';
  button.hidden = false;
  const label = button.querySelector<HTMLElement>('[data-copy-text]')!;
  const block = button.closest('.article-code-block')!;
  const code = block.querySelector('pre code')!;
  const status = block.querySelector<HTMLElement>('.article-code-status')!;
  let timer: ReturnType<typeof setTimeout>;
  button.addEventListener('click', async () => {
   // textContent preserves newlines and spaces, and excludes toolbar labels.
   const text = code.textContent || '';
   clearTimeout(timer);
   try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
    await navigator.clipboard.writeText(text);
    label.textContent = 'Kopyalandı';
    status.textContent = 'Bloğun tamamı panoya kopyalandı.';
   } catch {
    // Keep the complete text selected when clipboard permission is unavailable.
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(code);
    selection?.removeAllRanges();
    selection?.addRange(range);
    label.textContent = 'Metin seçildi';
    status.textContent = 'Panoya erişilemedi. Seçili metni cihazının Kopyala komutuyla kopyalayabilirsin.';
   }
   timer = setTimeout(() => {label.textContent = button.dataset.copyLabel || 'Kopyala';}, 2500);
  });
 }
}

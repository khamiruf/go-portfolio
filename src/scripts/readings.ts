import { replaceUrl } from './navigation';
import { setupShelves } from './bookshelf';

const sel = document.getElementById('tag-select') as HTMLSelectElement | null;
const root = document.documentElement;
let preference: string | null = null;
try { preference = localStorage.getItem('books-view'); } catch {}
root.dataset.booksView = preference === 'grid' ? 'grid' : 'shelf';
try {
  setupShelves();
  root.dataset.booksReady = 'true';
} catch (error) {
  // A shelf-only failure must not hide the ordinary book links.
  root.dataset.booksView = 'grid';
  console.warn('Bookshelf unavailable; showing the cover grid.', error);
}

function applyFilter(tag: string) {
  if (sel) sel.value = tag;
  const all = tag === '';
  document.querySelectorAll<HTMLElement>('.book-card, .shelf-book').forEach((el) => {
    el.hidden = !all && !JSON.parse(el.dataset.tags ?? '[]').includes(tag);
  });
  document.querySelectorAll<HTMLElement>('.books-section').forEach((section) => {
    const left = section.querySelectorAll('.book-card:not([hidden])').length;
    // An empty to-read shelf has its own message.
    section.hidden = left === 0 && !(all && section.dataset.section === 'want');
    section.querySelector('.section-count')!.textContent = String(left);
  });
  const count = document.getElementById('books-count')!;
  const cards = document.querySelectorAll('.book-card:not([hidden])').length;
  const toRead = document.querySelectorAll('[data-section="want"] .book-card:not([hidden])').length;
  count.textContent = `${cards - toRead} on the shelf${toRead > 0 ? ` · ${toRead} to read` : ''}`;
  const clear = document.getElementById('tag-clear');
  if (clear) clear.hidden = all;
  document.dispatchEvent(new Event('books:filter'));
}

if (sel) {
  sel.addEventListener('change', () => {
    applyFilter(sel.value);
    // Keep the filter in the URL so it can be shared and survives back/forward.
    const url = new URL(location.href);
    if (sel.value === '') url.searchParams.delete('tag');
    else url.searchParams.set('tag', sel.value);
    replaceUrl(url);
  });

  document.getElementById('tag-clear')!.addEventListener('click', () => {
    sel.value = '';
    sel.dispatchEvent(new Event('change'));
    sel.focus();
  });

  const initial = new URLSearchParams(location.search).get('tag');
  if (initial && [...sel.options].some((o) => o.value === initial)) applyFilter(initial);
  else applyFilter('');
}

if (!sel) applyFilter('');
// Preserve the selected book on arrival and when changing from shelf to grid.
function restoreGridBook() {
  if (root.dataset.booksView !== 'grid') return;
  const from = new URLSearchParams(location.search).get('book');
  if (!from) return;
  document
    .querySelector(`.book-card:not([hidden])[href="/readings/${CSS.escape(from)}/"]`)
    ?.scrollIntoView({ block: 'center' });
}
document.addEventListener('books:view', restoreGridBook);
restoreGridBook();

window.addEventListener('popstate', () => {
  const tag = new URLSearchParams(location.search).get('tag') ?? '';
  applyFilter(sel && [...sel.options].some((o) => o.value === tag) ? tag : '');
});

const switches = document.querySelectorAll<HTMLButtonElement>('.view-switch button');
const markView = () =>
  switches.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === root.dataset.booksView)));
markView();
switches.forEach((b) =>
  b.addEventListener('click', () => {
    root.dataset.booksView = b.dataset.view;
    try {
      localStorage.setItem('books-view', b.dataset.view!);
    } catch {
      // Storage blocked — the switch still works for this page.
    }
    markView();
    document.dispatchEvent(new Event('books:view'));
  }),
);

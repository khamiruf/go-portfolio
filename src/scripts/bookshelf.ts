import { replaceUrl } from './navigation';
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

function setUp(shelf: HTMLElement) {
  const part = (name: string) => document.getElementById(`${shelf.id}-${name}`)!;
  const byId = (id: string) => part(`info-${id}`);
  const scroller = part('scroll');
  const wanted = shelf.classList.contains('shelf-wanted');
  const books = [...shelf.querySelectorAll<HTMLElement>('.shelf-book')];
  const groups = [...shelf.querySelectorAll<HTMLElement>('.shelf-group')];
  const visible = () => books.filter((b) => !b.hidden);

  /** The book the panel describes; it may have been closed again. */
  let current: HTMLElement | null = null;

  function loadCover(book?: HTMLElement) {
    const img = book?.querySelector<HTMLImageElement>('img[data-src]');
    if (!img) return;
    img.src = img.dataset.src!;
    delete img.dataset.src;
  }

  function describe(book: HTMLElement) {
    const { title = '', by = '', rating, meta = '', link = '', excerpt = '', long } = book.dataset;
    byId('title').textContent = title;
    byId('by').textContent = by;
    byId('rating').hidden = !rating;
    byId('rating').style.setProperty('--rating', rating ?? '0');
    if (rating) byId('rating').setAttribute('aria-label', `Rated ${rating} out of 5`);
    byId('meta').textContent = meta;
    byId('excerpt').textContent = excerpt;
    byId('excerpt').hidden = !excerpt;
    byId('link').hidden = !link;
    byId('link').textContent = link;
    byId('link').setAttribute('href', book.getAttribute('href') ?? '');
    byId('link').classList.toggle('has-notes', long !== undefined);
  }

  /** Keep the open book in the URL, so Back and shared links return to it. */
  function remember(slug: string | null) {
    if (wanted) return; // nowhere to come back from
    const url = new URL(location.href);
    if (slug) url.searchParams.set('book', slug);
    else url.searchParams.delete('book');
    replaceUrl(url);
  }

  /** Only the current book is a tab stop; the arrow keys move between books. */
  function setCurrent(book: HTMLElement) {
    if (current) sight.unobserve(current);
    current = book;
    sight.observe(book);
    books.forEach((b) => (b.tabIndex = b === book ? 0 : -1));
    years.forEach((y, i) => {
      if (groups[i].contains(book)) y.setAttribute('aria-current', 'true');
      else y.removeAttribute('aria-current');
    });
  }

  /** Centre the final open geometry, even before its layout has settled. */
  function centre(book: HTMLElement, smooth: boolean) {
    let left = book.getBoundingClientRect().left - scroller.getBoundingClientRect().left + scroller.scrollLeft;
    const style = getComputedStyle(book);
    left -= parseFloat(style.marginLeft);
    const width = book.offsetHeight * parseFloat(style.getPropertyValue('--ratio'));
    const gap = parseFloat(style.getPropertyValue('--book-open-gap'));
    left += gap + width / 2 - scroller.clientWidth / 2;
    scroller.scrollTo({
      left,
      behavior: smooth && !reduced.matches ? 'smooth' : 'auto',
    });
  }

  function closeAll() {
    books.filter((b) => b.classList.contains('open')).forEach(close);
    remember(null);
    showBook.hidden = true;
  }

  async function close(book: HTMLElement) {
    book.classList.remove('open');
    book.removeAttribute('aria-current');
    await Promise.allSettled(book.getAnimations({ subtree: true }).map((a) => a.finished));
    if (!book.classList.contains('open')) book.classList.remove('live');
  }

  /**
   * `announce` has screen readers read out the panel, for when focus isn't
   * moving to the book itself.
   */
  function open(book: HTMLElement, { byVisitor = true, announce = false } = {}) {
    byId('text').setAttribute('aria-live', announce ? 'polite' : 'off');
    books.filter((b) => b !== book && b.classList.contains('open')).forEach(close);
    setCurrent(book);
    describe(book);
    loadCover(book);
    book.classList.add('live');
    // Establish the closed 3D face before starting its transform.
    book.getBoundingClientRect();
    book.classList.add('open');
    centre(book, byVisitor);
    book.setAttribute('aria-current', 'true');
    if (byVisitor) remember(book.dataset.slug!);
    // Have the neighbours ready for the arrows.
    const list = visible();
    const i = list.indexOf(book);
    loadCover(list[i - 1]);
    loadCover(list[i + 1]);
  }

  function step(by: number) {
    const list = visible();
    if (!list.length) return;
    const i = current ? list.indexOf(current) : -1;
    const next = list[(i + by + list.length) % list.length];
    const hadFocus = books.includes(document.activeElement as HTMLElement);
    open(next, { announce: !hadFocus });
    if (hadFocus) next.focus({ preventScroll: true });
  }

  /** Shrink spine text to fit. Every slot is searched in step, so each round
      costs one layout instead of one per book. */
  function fitText() {
    if (document.documentElement.dataset.booksView !== 'shelf') return;
    // Filtered-out books have no size to measure, so show them meanwhile. This
    // is synchronous and never painted.
    const section = shelf.closest<HTMLElement>('.books-section');
    const hidden = [section, shelf, ...groups, ...books].filter((el): el is HTMLElement => !!el?.hidden);
    hidden.forEach((el) => (el.hidden = false));
    const slots = [...shelf.querySelectorAll<HTMLElement>('.shelf-slot')].map((el) => {
      const isTitle = el.classList.contains('shelf-title');
      const w = parseFloat(getComputedStyle(el).getPropertyValue('--w'));
      return {
        el,
        text: el.firstElementChild as HTMLElement,
        lo: 7,
        hi: isTitle ? Math.min(28, w * 0.62) : Math.min(13, w * 0.38),
      };
    });
    for (let round = 0; round < 6; round++) {
      // Try the largest size first; most short titles fit straight away.
      const sizes = slots.map((s) => (round === 0 ? s.hi : (s.lo + s.hi) / 2));
      slots.forEach((s, i) => (s.el.style.fontSize = `${sizes[i]}px`));
      const fits = slots.map(
        ({ el, text }) => text.offsetHeight <= el.clientHeight && text.offsetWidth <= el.clientWidth - 4,
      );
      slots.forEach((s, i) => (fits[i] ? (s.lo = sizes[i]) : (s.hi = sizes[i])));
    }
    slots.forEach((s) => (s.el.style.fontSize = `${s.lo}px`));
    hidden.forEach((el) => (el.hidden = true));
  }

  // Set up when displayed: a hidden shelf has no sizes to measure.
  let ready = false;
  function show() {
    if (document.documentElement.dataset.booksView !== 'shelf') return;
    fitText();
    if (ready) {
      recentre(); // a filter may have changed the row while it was hidden
      return;
    }
    ready = true;
    document.fonts.ready.then(fitText);
    const asked = new URLSearchParams(location.search).get('book');
    const first = visible().find((b) => b.dataset.slug === asked) ?? firstPick();
    if (!first) return;
    prev.disabled = next.disabled = visible().length < 2;
    open(first, { byVisitor: false });
    if (asked) remember(first.dataset.slug!);
  }

  function recentre() {
    if (current?.classList.contains('open') && !current.hidden) centre(current, false);
  }

  // Spine heights and the row's width depend on the window.
  let resized = 0;
  let lastSize = '';
  new ResizeObserver(() => {
    clearTimeout(resized);
    resized = window.setTimeout(() => {
      const size = `${scroller.clientWidth} ${scroller.clientHeight}`;
      if (!ready || !scroller.clientWidth || size === lastSize) return;
      if (lastSize) {
        fitText();
        recentre();
      }
      lastSize = size;
    }, 150);
  }).observe(scroller);

  shelf.addEventListener('click', (e) => {
    const book = (e.target as Element).closest<HTMLElement>('.shelf-book');
    // Leave "open in a new tab" clicks to the browser.
    if (!book || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    // The row slides after the first half of a double click, so the second half
    // can land on another book. Ignore it.
    if (e.detail > 1) {
      e.preventDefault();
    } else if (!book.classList.contains('open')) {
      e.preventDefault();
      open(book);
    } else if (wanted) {
      closeAll();
    }
  });
  // Start fetching a cover as soon as someone looks likely to open it.
  for (const type of ['pointerover', 'focusin']) {
    shelf.addEventListener(type, (e) => {
      loadCover((e.target as Element).closest<HTMLElement>('.shelf-book') ?? undefined);
    });
  }
  shelf.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return; // e.g. Alt+← is Back
    if (wanted && e.repeat && e.key === 'Enter' && books.includes(e.target as HTMLElement)) {
    e.preventDefault(); // holding Enter would turn the book back and forth
  } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      step(e.key === 'ArrowRight' ? 1 : -1);
    } else if (e.key === 'Escape') {
      closeAll();
    }
  });
  const prev = part('prev') as HTMLButtonElement;
  const next = part('next') as HTMLButtonElement;
  prev.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));

  // Offer a way back when the open book has been scrolled out of sight.
  const showBook = part('show');
  const sight = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.target === current) showBook.hidden = e.isIntersecting || !current.classList.contains('open');
      }
    },
    { root: scroller, rootMargin: '9999px 0px' },
  );
  showBook.addEventListener('click', () => {
    if (current) centre(current, true);
    showBook.hidden = true;
    current?.focus({ preventScroll: true });
  });

  const years = [...shelf.querySelectorAll<HTMLElement>('.shelf-years button')];
  // Open the year's newest book rather than only scrolling: the last years share
  // the end of the shelf, so scrolling alone can look like nothing happened.
  years.forEach((button) =>
    button.addEventListener('click', () => {
      const first = groups[Number(button.dataset.group)].querySelector<HTMLElement>('.shelf-book:not([hidden])');
      if (!first) return;
      open(first, { announce: true });
    }),
  );

  /** Where to start: the newest book with something to read. */
  const firstPick = () => visible().find((b) => b.dataset.long !== undefined) ?? visible()[0];

  document.addEventListener('books:view', show);
  document.addEventListener('books:filter', () => {
    groups.forEach((g, i) => {
      g.hidden = !g.querySelector('.shelf-book:not([hidden])');
      if (years[i]) years[i].hidden = g.hidden;
    });
    const list = visible();
    shelf.hidden = list.length === 0;
    if (!wanted) document.getElementById('shelf-empty')!.hidden = list.length > 0;
    prev.disabled = next.disabled = list.length < 2;
    if (!ready || !list.length) return;
    if (!current || current.hidden) open(firstPick(), { byVisitor: false });
    else recentre();
  });
  show();
}

export function setupShelves() {
document.querySelectorAll<HTMLElement>('.shelf').forEach(setUp);
}

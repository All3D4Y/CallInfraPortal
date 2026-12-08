/**
 * Enables clicking and dragging any `.modal-header` to reposition its `.modal-card`
 * across the entire portal, with viewport clamping and double-click to re-center.
 */

const INTERACTIVE_SELECTOR =
  'button, a, input, select, textarea, label, [role="button"], [role="switch"], [contenteditable="true"], [data-no-modal-drag="true"]';

interface ActiveDrag {
  card: HTMLElement;
  startX: number;
  startY: number;
  origX: number;
  origY: number;
  minDx: number;
  maxDx: number;
  minDy: number;
  maxDy: number;
  moved: boolean;
}

function readDragOffset(card: HTMLElement): { x: number; y: number } {
  const x = Number.parseFloat(card.dataset.modalDragX || '0');
  const y = Number.parseFloat(card.dataset.modalDragY || '0');
  return {
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
  };
}

function applyDragOffset(card: HTMLElement, x: number, y: number) {
  const rx = Math.round(x);
  const ry = Math.round(y);
  card.dataset.modalDragX = String(rx);
  card.dataset.modalDragY = String(ry);
  if (rx === 0 && ry === 0) {
    card.style.transform = '';
    delete card.dataset.modalDragged;
  } else {
    card.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
    card.dataset.modalDragged = 'true';
  }
}

export function attachDraggableModalHandlers(win: Window): () => void {
  const doc = win.document;
  let active: ActiveDrag | null = null;
  let suppressClickUntil = 0;

  const endDrag = () => {
    if (!active) return;
    active.card.classList.remove('is-modal-dragging');
    doc.body?.classList.remove('is-modal-dragging-any');
    if (active.moved) {
      suppressClickUntil = Date.now() + 120;
    }
    active = null;
  };

  const onMouseDown = (e: MouseEvent) => {
    if (e.button !== 0) return;
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    const header = target.closest('.modal-header') as HTMLElement | null;
    if (!header) return;
    const card = header.closest('.modal-card') as HTMLElement | null;
    if (!card) return;

    // Ignore clicks on buttons, inputs, links, switches inside the title bar
    const interactive = target.closest(INTERACTIVE_SELECTOR);
    if (interactive && header.contains(interactive)) return;

    const rect = card.getBoundingClientRect();
    const { x: origX, y: origY } = readDragOffset(card);
    const vw = win.innerWidth || doc.documentElement.clientWidth || 1280;
    const vh = win.innerHeight || doc.documentElement.clientHeight || 800;

    // Keep titlebar reachable inside viewport (at least 80px horizontal overlap, top >= 8px, bottom <= vh - 56px)
    const minDx = Math.min(0, 80 - rect.right);
    const maxDx = Math.max(0, vw - 80 - rect.left);
    const minDy = Math.min(0, 8 - rect.top);
    const maxDy = Math.max(0, vh - 56 - rect.top);

    active = {
      card,
      startX: e.clientX,
      startY: e.clientY,
      origX,
      origY,
      minDx,
      maxDx,
      minDy,
      maxDy,
      moved: false,
    };

    card.classList.add('is-modal-dragging');
    doc.body?.classList.add('is-modal-dragging-any');
    e.preventDefault();
  };

  const onMouseMove = (e: MouseEvent) => {
    if (!active) return;
    const rawDx = e.clientX - active.startX;
    const rawDy = e.clientY - active.startY;
    if (!active.moved && Math.hypot(rawDx, rawDy) < 3) return;
    active.moved = true;

    const clampedDx = Math.max(active.minDx, Math.min(active.maxDx, rawDx));
    const clampedDy = Math.max(active.minDy, Math.min(active.maxDy, rawDy));
    applyDragOffset(active.card, active.origX + clampedDx, active.origY + clampedDy);
  };

  const onMouseUp = () => {
    if (!active) return;
    endDrag();
  };

  const onClickCapture = (e: MouseEvent) => {
    if (Date.now() < suppressClickUntil) {
      e.stopPropagation();
      e.preventDefault();
    }
  };

  const onDblClick = (e: MouseEvent) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    const header = target.closest('.modal-header') as HTMLElement | null;
    if (!header) return;
    const interactive = target.closest(INTERACTIVE_SELECTOR);
    if (interactive && header.contains(interactive)) return;
    const card = header.closest('.modal-card') as HTMLElement | null;
    if (!card || !card.dataset.modalDragged) return;
    applyDragOffset(card, 0, 0);
  };

  const onResize = () => {
    const vw = win.innerWidth || doc.documentElement.clientWidth || 1280;
    const vh = win.innerHeight || doc.documentElement.clientHeight || 800;
    doc.querySelectorAll<HTMLElement>('.modal-card[data-modal-dragged="true"]').forEach((card) => {
      const rect = card.getBoundingClientRect();
      const { x, y } = readDragOffset(card);
      let nx = x;
      let ny = y;
      if (rect.top < 8) ny += 8 - rect.top;
      if (rect.top > vh - 56) ny -= rect.top - (vh - 56);
      if (rect.right < 80) nx += 80 - rect.right;
      if (rect.left > vw - 80) nx -= rect.left - (vw - 80);
      if (nx !== x || ny !== y) applyDragOffset(card, nx, ny);
    });
  };

  win.addEventListener('mousedown', onMouseDown, false);
  win.addEventListener('mousemove', onMouseMove, false);
  win.addEventListener('mouseup', onMouseUp, false);
  win.addEventListener('click', onClickCapture, true);
  win.addEventListener('dblclick', onDblClick, false);
  win.addEventListener('blur', endDrag);
  win.addEventListener('resize', onResize);

  return () => {
    endDrag();
    win.removeEventListener('mousedown', onMouseDown, false);
    win.removeEventListener('mousemove', onMouseMove, false);
    win.removeEventListener('mouseup', onMouseUp, false);
    win.removeEventListener('click', onClickCapture, true);
    win.removeEventListener('dblclick', onDblClick, false);
    win.removeEventListener('blur', endDrag);
    win.removeEventListener('resize', onResize);
  };
}

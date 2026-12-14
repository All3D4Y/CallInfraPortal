import React, { useCallback, useEffect, useRef } from 'react';

export type SelectionChange<K> = readonly [key: K, checked: boolean];

let nextScopeSeq = 1;

export function applySetSelectionChanges<K>(
  setState: React.Dispatch<React.SetStateAction<Set<K>>>,
  changes: ReadonlyArray<SelectionChange<K>>
) {
  if (changes.length === 0) return;
  setState((prev) => {
    let mutated = false;
    const next = new Set(prev);
    for (const [k, checked] of changes) {
      if (checked) {
        if (!next.has(k)) {
          next.add(k);
          mutated = true;
        }
      } else if (next.has(k)) {
        next.delete(k);
        mutated = true;
      }
    }
    return mutated ? next : prev;
  });
}

export function applyRecordSelectionChanges<K extends string | number>(
  setState: React.Dispatch<React.SetStateAction<Record<K, boolean>>>,
  changes: ReadonlyArray<SelectionChange<K>>
) {
  if (changes.length === 0) return;
  setState((prev) => {
    let mutated = false;
    const next = { ...prev };
    for (const [k, checked] of changes) {
      if (checked) {
        if (!next[k]) {
          next[k] = true;
          mutated = true;
        }
      } else if (next[k]) {
        delete next[k];
        mutated = true;
      }
    }
    return mutated ? next : prev;
  });
}

export interface UseCheckboxRangeSelectOptions<K extends string | number> {
  /** Exact visible/rendered ordered list of selectable keys. */
  orderedKeys: ReadonlyArray<K>;
  /** Lookup whether a key is currently selected. */
  isSelected: (key: K) => boolean;
  /** Atomic batch update of selection state. */
  applyChanges: (changes: ReadonlyArray<SelectionChange<K>>) => void;
  /** Disable interactions (e.g., while busy or read-only). */
  disabled?: boolean;
}

interface DragState<K> {
  active: boolean;
  startIdx: number;
  lastHoverIdx: number;
  minTouchedIdx: number;
  maxTouchedIdx: number;
  targetChecked: boolean;
  preDragChecked: Map<K, boolean>;
  scrollEl: HTMLElement | null;
  pointerX: number;
  pointerY: number;
  rafId: number | null;
}

function findScrollParent(el: HTMLElement | null): HTMLElement | null {
  let cur = el?.parentElement || null;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const st = window.getComputedStyle(cur);
    const oy = st.overflowY;
    if ((oy === 'auto' || oy === 'scroll') && cur.scrollHeight > cur.clientHeight + 2) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return null;
}

/**
 * Reusable multi-select interaction hook for checkbox columns and vertical checkbox lists:
 * - Dragging in the checkbox column continuously paints (check/uncheck) the dragged range with
 *   gapless fast-move coverage, overshoot rollback, and scroll-container edge auto-scrolling.
 * - Shift+Click selects/deselects the full contiguous range between the last anchor item and target.
 * - Keyboard Space toggling remains fully functional without mouse/change double-toggling.
 */
export function useCheckboxRangeSelect<K extends string | number>(
  options: UseCheckboxRangeSelectOptions<K>
) {
  const scopeIdRef = useRef<string>('');
  if (!scopeIdRef.current) {
    scopeIdRef.current = `cb-range-${nextScopeSeq++}`;
  }
  const scopeId = scopeIdRef.current;

  const orderedKeysRef = useRef<ReadonlyArray<K>>(options.orderedKeys);
  const isSelectedRef = useRef(options.isSelected);
  const applyChangesRef = useRef(options.applyChanges);
  const disabledRef = useRef(Boolean(options.disabled));

  orderedKeysRef.current = options.orderedKeys;
  isSelectedRef.current = options.isSelected;
  applyChangesRef.current = options.applyChanges;
  disabledRef.current = Boolean(options.disabled);

  const anchorRef = useRef<{ key: K; checked: boolean } | null>(null);
  const dragRef = useRef<DragState<K> | null>(null);
  const mouseCycleActiveRef = useRef(false);
  const mouseCycleTimerRef = useRef<number | null>(null);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  const scheduleMouseCycleReset = useCallback(() => {
    if (mouseCycleTimerRef.current !== null) {
      window.clearTimeout(mouseCycleTimerRef.current);
    }
    mouseCycleTimerRef.current = window.setTimeout(() => {
      mouseCycleActiveRef.current = false;
      mouseCycleTimerRef.current = null;
    }, 0);
  }, []);

  const updateDragToIndex = useCallback((targetIdx: number) => {
    const d = dragRef.current;
    if (!d || !d.active) return;
    const keys = orderedKeysRef.current;
    if (targetIdx < 0 || targetIdx >= keys.length) return;
    if (targetIdx === d.lastHoverIdx) return;

    const prevLo = Math.min(d.startIdx, d.lastHoverIdx);
    const prevHi = Math.max(d.startIdx, d.lastHoverIdx);
    const nextLo = Math.min(d.startIdx, targetIdx);
    const nextHi = Math.max(d.startIdx, targetIdx);

    const lo = Math.min(prevLo, nextLo, d.minTouchedIdx);
    const hi = Math.max(prevHi, nextHi, d.maxTouchedIdx);

    const changes: Array<SelectionChange<K>> = [];
    for (let i = lo; i <= hi; i++) {
      const k = keys[i];
      if (k === undefined) continue;
      const desired =
        i >= nextLo && i <= nextHi
          ? d.targetChecked
          : Boolean(d.preDragChecked.get(k));
      changes.push([k, desired]);
    }

    d.lastHoverIdx = targetIdx;
    d.minTouchedIdx = Math.min(d.minTouchedIdx, nextLo);
    d.maxTouchedIdx = Math.max(d.maxTouchedIdx, nextHi);
    if (changes.length > 0) {
      applyChangesRef.current(changes);
    }
  }, []);

  const hitTestIndexAt = useCallback(
    (clientX: number, clientY: number, scrollEl: HTMLElement | null): number | null => {
      const selector = `[data-cb-scope="${scopeId}"]`;
      const direct = document.elementFromPoint(clientX, clientY)?.closest(selector);
      if (direct) {
        const raw = direct.getAttribute('data-cb-idx');
        if (raw !== null) {
          const parsed = Number(raw);
          if (Number.isInteger(parsed)) return parsed;
        }
      }
      if (scrollEl) {
        const rect = scrollEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const probeX = Math.max(rect.left + 8, Math.min(rect.right - 8, rect.left + 18));
          const probeY = Math.max(rect.top + 6, Math.min(rect.bottom - 6, clientY));
          const fallback = document.elementFromPoint(probeX, probeY)?.closest(selector);
          if (fallback) {
            const raw = fallback.getAttribute('data-cb-idx');
            if (raw !== null) {
              const parsed = Number(raw);
              if (Number.isInteger(parsed)) return parsed;
            }
          }
        }
      }
      return null;
    },
    [scopeId]
  );

  const finishInteraction = useCallback(() => {
    cleanupListenersRef.current?.();
    cleanupListenersRef.current = null;

    const d = dragRef.current;
    if (d) {
      if (d.rafId !== null) {
        window.cancelAnimationFrame(d.rafId);
      }
      if (d.active) {
        const keys = orderedKeysRef.current;
        const endKey = keys[d.lastHoverIdx];
        if (endKey !== undefined) {
          anchorRef.current = { key: endKey, checked: d.targetChecked };
        }
      }
      dragRef.current = null;
    }

    document.body.classList.remove('is-cb-range-dragging');
    scheduleMouseCycleReset();
  }, [scheduleMouseCycleReset]);

  const attachMouseUpOnly = useCallback(() => {
    cleanupListenersRef.current?.();
    const onUp = () => finishInteraction();
    window.addEventListener('mouseup', onUp, true);
    window.addEventListener('blur', onUp);
    cleanupListenersRef.current = () => {
      window.removeEventListener('mouseup', onUp, true);
      window.removeEventListener('blur', onUp);
    };
  }, [finishInteraction]);

  const attachDragListeners = useCallback(() => {
    cleanupListenersRef.current?.();

    const stepAutoScroll = () => {
      const d = dragRef.current;
      if (!d || !d.active || !d.scrollEl) {
        if (d) d.rafId = null;
        return;
      }
      const rect = d.scrollEl.getBoundingClientRect();
      const edge = 30;
      let delta = 0;
      if (d.pointerY < rect.top + edge) {
        delta = -Math.max(4, Math.min(18, Math.round((rect.top + edge - d.pointerY) * 0.45)));
      } else if (d.pointerY > rect.bottom - edge) {
        delta = Math.max(4, Math.min(18, Math.round((d.pointerY - (rect.bottom - edge)) * 0.45)));
      }
      if (delta !== 0) {
        const prevTop = d.scrollEl.scrollTop;
        d.scrollEl.scrollTop = prevTop + delta;
        if (d.scrollEl.scrollTop !== prevTop) {
          const hit = hitTestIndexAt(d.pointerX, d.pointerY, d.scrollEl);
          if (hit !== null) {
            updateDragToIndex(hit);
          }
        }
        d.rafId = window.requestAnimationFrame(stepAutoScroll);
      } else {
        d.rafId = null;
      }
    };

    const onMove = (ev: MouseEvent) => {
      const d = dragRef.current;
      if (!d || !d.active) return;
      if ((ev.buttons & 1) === 0) {
        finishInteraction();
        return;
      }
      d.pointerX = ev.clientX;
      d.pointerY = ev.clientY;
      const hit = hitTestIndexAt(ev.clientX, ev.clientY, d.scrollEl);
      if (hit !== null) {
        updateDragToIndex(hit);
      }
      if (d.scrollEl && d.rafId === null) {
        const rect = d.scrollEl.getBoundingClientRect();
        if (ev.clientY < rect.top + 30 || ev.clientY > rect.bottom - 30) {
          d.rafId = window.requestAnimationFrame(stepAutoScroll);
        }
      }
    };

    const onUp = () => finishInteraction();

    window.addEventListener('mousemove', onMove, true);
    window.addEventListener('mouseup', onUp, true);
    window.addEventListener('blur', onUp);

    cleanupListenersRef.current = () => {
      window.removeEventListener('mousemove', onMove, true);
      window.removeEventListener('mouseup', onUp, true);
      window.removeEventListener('blur', onUp);
    };
  }, [finishInteraction, hitTestIndexAt, updateDragToIndex]);

  useEffect(() => {
    return () => {
      cleanupListenersRef.current?.();
      cleanupListenersRef.current = null;
      if (dragRef.current?.rafId !== null && dragRef.current?.rafId !== undefined) {
        window.cancelAnimationFrame(dragRef.current.rafId);
      }
      dragRef.current = null;
      if (mouseCycleTimerRef.current !== null) {
        window.clearTimeout(mouseCycleTimerRef.current);
        mouseCycleTimerRef.current = null;
      }
      document.body.classList.remove('is-cb-range-dragging');
    };
  }, []);

  const handleMouseDown = useCallback(
    (key: K, e: React.MouseEvent, allowDrag: boolean) => {
      if (disabledRef.current || e.button !== 0) return;
      const keys = orderedKeysRef.current;
      const idx = keys.indexOf(key);
      if (idx === -1) return;

      e.preventDefault();
      e.stopPropagation();

      if (mouseCycleTimerRef.current !== null) {
        window.clearTimeout(mouseCycleTimerRef.current);
        mouseCycleTimerRef.current = null;
      }
      mouseCycleActiveRef.current = true;

      const wasChecked = isSelectedRef.current(key);

      // Shift + Click range select/deselect
      if (e.shiftKey && anchorRef.current !== null) {
        const anchorIdx = keys.indexOf(anchorRef.current.key);
        if (anchorIdx !== -1) {
          const lo = Math.min(anchorIdx, idx);
          const hi = Math.max(anchorIdx, idx);
          const targetState = anchorRef.current.checked;
          const changes: Array<SelectionChange<K>> = [];
          for (let i = lo; i <= hi; i++) {
            changes.push([keys[i], targetState]);
          }
          applyChangesRef.current(changes);
          attachMouseUpOnly();
          return;
        }
      }

      const targetChecked = !wasChecked;
      anchorRef.current = { key, checked: targetChecked };

      if (!allowDrag) {
        applyChangesRef.current([[key, targetChecked]]);
        attachMouseUpOnly();
        return;
      }

      const preDragChecked = new Map<K, boolean>();
      for (let i = 0; i < keys.length; i++) {
        preDragChecked.set(keys[i], isSelectedRef.current(keys[i]));
      }

      const scrollEl = findScrollParent(e.currentTarget as HTMLElement | null);
      dragRef.current = {
        active: true,
        startIdx: idx,
        lastHoverIdx: idx,
        minTouchedIdx: idx,
        maxTouchedIdx: idx,
        targetChecked,
        preDragChecked,
        scrollEl,
        pointerX: e.clientX,
        pointerY: e.clientY,
        rafId: null,
      };

      document.body.classList.add('is-cb-range-dragging');
      applyChangesRef.current([[key, targetChecked]]);
      attachDragListeners();
    },
    [attachDragListeners, attachMouseUpOnly]
  );

  const handleMouseEnter = useCallback(
    (idx: number) => {
      if (!dragRef.current?.active) return;
      updateDragToIndex(idx);
    },
    [updateDragToIndex]
  );

  const handleInputChange = useCallback((key: K, checked: boolean) => {
    if (disabledRef.current || mouseCycleActiveRef.current) return;
    anchorRef.current = { key, checked };
    applyChangesRef.current([[key, checked]]);
  }, []);

  /** Spread onto the checkbox column <td> (or a vertical selectable <label> row). */
  const getCellProps = useCallback(
    (key: K, idx: number) => ({
      'data-cb-scope': scopeId,
      'data-cb-idx': idx,
      onMouseDown: (e: React.MouseEvent) => handleMouseDown(key, e, true),
      onMouseEnter: () => handleMouseEnter(idx),
      onClick: (e: React.MouseEvent) => {
        e.stopPropagation();
        if (mouseCycleActiveRef.current) {
          e.preventDefault();
        }
      },
      onDoubleClick: (e: React.MouseEvent) => {
        e.stopPropagation();
      },
    }),
    [scopeId, handleMouseDown, handleMouseEnter]
  );

  /** Spread onto the parent <tr> so vertical dragging stays smooth even if cursor drifts right. */
  const getRowProps = useCallback(
    (idx: number) => ({
      'data-cb-scope': scopeId,
      'data-cb-idx': idx,
      onMouseEnter: () => handleMouseEnter(idx),
    }),
    [scopeId, handleMouseEnter]
  );

  /** Spread onto <input type="checkbox"> inside the cell/label. */
  const getInputProps = useCallback(
    (key: K) => ({
      onClick: (e: React.MouseEvent<HTMLInputElement>) => {
        if (mouseCycleActiveRef.current) {
          e.preventDefault();
        }
      },
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
        handleInputChange(key, e.target.checked);
      },
    }),
    [handleInputChange]
  );

  /** Spread onto tile/card checkbox <label> where Shift+Click is needed without interfering with marquee drag. */
  const getShiftLabelProps = useCallback(
    (key: K) => ({
      onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
      onMouseDown: (e: React.MouseEvent) => handleMouseDown(key, e, false),
      onClick: (e: React.MouseEvent) => {
        e.stopPropagation();
        if (mouseCycleActiveRef.current) {
          e.preventDefault();
        }
      },
    }),
    [handleMouseDown]
  );

  /** Optional helper for rows where dragging non-input row body cells should also start drag-select (e.g. PersonPage Excel view). */
  const handleRowBodyMouseDown = useCallback(
    (key: K, e: React.MouseEvent) => {
      if (disabledRef.current || e.button !== 0) return;
      const target = e.target as HTMLElement;
      if (target.closest('input, button, select, textarea, a')) return;
      handleMouseDown(key, e, true);
    },
    [handleMouseDown]
  );

  return {
    getCellProps,
    getRowProps,
    getInputProps,
    getShiftLabelProps,
    handleRowBodyMouseDown,
  };
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Filter, RotateCcw, Search, X } from 'lucide-react';
import {
  RecseeChannelPairDto,
  RecseeSystemPairDto,
  SttAccountDto,
  SttGroupNodeDto,
} from '../../types/portal';

export interface ActiveFilterChip {
  key: string;
  label: string;
  onRemove: () => void;
}

export const ActiveFilterChipsBar: React.FC<{
  chips: ActiveFilterChip[];
  onResetAll: () => void;
}> = ({ chips, onResetAll }) => {
  if (chips.length === 0) return null;
  return (
    <div className="media-active-chips-bar">
      <span className="media-active-chips-label">적용된 필터</span>
      {chips.map((c) => (
        <span key={c.key} className="media-active-chip">
          <span>{c.label}</span>
          <button
            type="button"
            className="media-active-chip-x"
            onClick={c.onRemove}
            title={`${c.label} 필터 해제`}
          >
            <X size={11} />
          </button>
        </span>
      ))}
      <button type="button" className="btn xs" onClick={onResetAll}>
        <RotateCcw size={11} /> 전체 초기화
      </button>
    </div>
  );
};

/* ==================== Recsee Channel Multi-Select Popover ==================== */

export const RecseeChannelFilterPopover: React.FC<{
  systems: RecseeSystemPairDto[];
  pairs: RecseeChannelPairDto[];
  selectedCodes: Set<string>;
  onChange: (next: Set<string>) => void;
}> = ({ systems, pairs, selectedCodes, onChange }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (hostRef.current && !hostRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const countByMainCode = useMemo(() => {
    const map = new Map<string, number>();
    systems.forEach((s) => map.set(s.mainCode, 0));
    pairs.forEach((p) => {
      const mCode = p.main?.sysCode || '';
      const dCode = p.dual?.sysCode || '';
      systems.forEach((s) => {
        const expectedDual = s.dualCode || s.mainCode.replace(/^A/i, 'B');
        if (mCode === s.mainCode || dCode === expectedDual) {
          map.set(s.mainCode, (map.get(s.mainCode) || 0) + 1);
        }
      });
    });
    return map;
  }, [systems, pairs]);

  const filteredSystems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return systems;
    return systems.filter(
      (s) =>
        s.mainName.toLowerCase().includes(q) ||
        (s.dualName || '').toLowerCase().includes(q)
    );
  }, [systems, query]);

  const toggleCode = (code: string) => {
    const next = new Set(selectedCodes);
    if (next.has(code)) next.delete(code);
    else next.add(code);
    onChange(next);
  };

  const singleSelectedName =
    selectedCodes.size === 1
      ? systems.find((s) => selectedCodes.has(s.mainCode))?.mainName || '1개 선택'
      : '';

  return (
    <div ref={hostRef} style={{ position: 'relative' }}>
      <button
        type="button"
        className={`btn sm person-detail-btn${open || selectedCodes.size > 0 ? ' is-active' : ''}`}
        onClick={() => setOpen((v) => !v)}
      >
        <Filter size={12} />
        <span>
          {selectedCodes.size === 0
            ? '채널 필터: 전체'
            : selectedCodes.size === 1
              ? `채널: ${singleSelectedName}`
              : `채널: ${selectedCodes.size}개 선택`}
        </span>
        <ChevronDown size={12} />
      </button>

      {open && (
        <div className="media-filter-popover">
          <div className="media-filter-popover-head">
            <span style={{ fontWeight: 700, fontSize: 12 }}>녹취 채널 서버 선택</span>
            {selectedCodes.size > 0 && (
              <button
                type="button"
                className="btn xs"
                onClick={() => onChange(new Set())}
              >
                초기화
              </button>
            )}
          </div>

          <div style={{ position: 'relative' }}>
            <Search
              size={13}
              style={{ position: 'absolute', left: 9, top: 8, color: 'var(--muted)' }}
            />
            <input
              className="input sm"
              style={{ paddingLeft: 28, width: '100%' }}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="채널 서버 검색..."
              autoFocus
            />
          </div>

          <div className="media-filter-popover-list">
            {filteredSystems.length === 0 ? (
              <div style={{ padding: 14, textAlign: 'center', fontSize: 12, color: 'var(--muted)' }}>
                일치하는 채널 서버가 없습니다.
              </div>
            ) : (
              filteredSystems.map((s) => {
                const checked = selectedCodes.has(s.mainCode);
                const cnt = countByMainCode.get(s.mainCode) || 0;
                return (
                  <label key={s.mainCode} className={`media-filter-option${checked ? ' is-checked' : ''}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCode(s.mainCode)}
                    />
                    <span style={{ flex: 1, fontWeight: checked ? 700 : 500, fontSize: 12.5 }}>
                      {s.mainName}
                    </span>
                    <span className="chip" style={{ fontSize: 10.5 }}>
                      {cnt}쌍
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/* ==================== STT Hierarchical Group Tree Filter ==================== */

export interface SttGroupTreeContext {
  orderedNodes: SttGroupNodeDto[];
  nodeById: Map<string, SttGroupNodeDto>;
  childrenById: Map<string, string[]>;
  descendantsById: Map<string, Set<string>>;
  directCountById: Map<string, number>;
  totalCountById: Map<string, number>;
  resolveAccountGroupId: (acc: SttAccountDto) => string;
}

export function buildSttGroupHierarchy(
  rawGroups: SttGroupNodeDto[],
  accounts: SttAccountDto[]
): SttGroupTreeContext {
  const nodeById = new Map<string, SttGroupNodeDto>();
  const childrenById = new Map<string, string[]>();
  const orderedBase = [...(rawGroups || [])];

  orderedBase.forEach((g) => {
    nodeById.set(g.id, g);
    childrenById.set(g.id, []);
  });

  const roots: SttGroupNodeDto[] = [];
  orderedBase.forEach((g) => {
    if (g.parentId && g.parentId !== '#' && nodeById.has(g.parentId)) {
      childrenById.get(g.parentId)!.push(g.id);
    } else {
      roots.push(g);
    }
  });

  const textLowerToId = new Map<string, string>();
  const pathLowerToId = new Map<string, string>();
  orderedBase.forEach((g) => {
    const tKey = (g.text || '').trim().toLowerCase();
    const pKey = (g.pathLabel || '').trim().toLowerCase();
    if (tKey && !textLowerToId.has(tKey)) textLowerToId.set(tKey, g.id);
    if (pKey && !pathLowerToId.has(pKey)) pathLowerToId.set(pKey, g.id);
  });

  const rawGroupNodes = new Map<string, SttGroupNodeDto>();
  const resolveAccountGroupId = (acc: SttAccountDto): string => {
    const gNum = (acc.groupNum || '').trim();
    if (gNum && gNum !== '0' && nodeById.has(gNum)) {
      return gNum;
    }
    const gName = (acc.groupName || '').trim();
    const lower = gName.toLowerCase();
    if (lower) {
      const exactText = textLowerToId.get(lower);
      if (exactText) return exactText;
      const exactPath = pathLowerToId.get(lower);
      if (exactPath) return exactPath;
    }
    const fallbackName = gName || gNum || '미분류';
    const virtualId = `__RAW__:${fallbackName}`;
    if (!rawGroupNodes.has(virtualId)) {
      const vn: SttGroupNodeDto = {
        id: virtualId,
        parentId: '#',
        text: fallbackName,
        pathLabel: fallbackName,
        depth: 0,
      };
      rawGroupNodes.set(virtualId, vn);
      nodeById.set(virtualId, vn);
      childrenById.set(virtualId, []);
      roots.push(vn);
    }
    return virtualId;
  };

  const directCountById = new Map<string, number>();
  accounts.forEach((a) => {
    const gid = resolveAccountGroupId(a);
    directCountById.set(gid, (directCountById.get(gid) || 0) + 1);
  });

  // Preserve visual hierarchy DFS order
  const orderedNodes: SttGroupNodeDto[] = [];
  const visited = new Set<string>();
  const visitDfs = (id: string) => {
    if (visited.has(id)) return;
    visited.add(id);
    const n = nodeById.get(id);
    if (!n) return;
    orderedNodes.push(n);
    for (const cid of childrenById.get(id) || []) {
      visitDfs(cid);
    }
  };
  roots.forEach((r) => visitDfs(r.id));
  orderedBase.forEach((g) => visitDfs(g.id));

  const descendantsById = new Map<string, Set<string>>();
  const totalCountById = new Map<string, number>();
  const collectSubtree = (id: string): Set<string> => {
    const cached = descendantsById.get(id);
    if (cached) return cached;
    const set = new Set<string>([id]);
    let total = directCountById.get(id) || 0;
    for (const cid of childrenById.get(id) || []) {
      const sub = collectSubtree(cid);
      sub.forEach((x) => set.add(x));
      total += totalCountById.get(cid) || 0;
    }
    descendantsById.set(id, set);
    totalCountById.set(id, total);
    return set;
  };
  orderedNodes.forEach((n) => collectSubtree(n.id));

  return {
    orderedNodes,
    nodeById,
    childrenById,
    descendantsById,
    directCountById,
    totalCountById,
    resolveAccountGroupId,
  };
}

export function summarizeSelectedGroupChips(
  selectedIds: Set<string>,
  tree: SttGroupTreeContext
): { key: string; label: string; removeIds: Set<string> }[] {
  if (selectedIds.size === 0) return [];
  const covered = new Set<string>();
  const chips: { key: string; label: string; removeIds: Set<string> }[] = [];

  for (const node of tree.orderedNodes) {
    if (covered.has(node.id) || !selectedIds.has(node.id)) continue;
    const sub = tree.descendantsById.get(node.id) || new Set([node.id]);
    const allSubSelected = Array.from(sub).every((id) => selectedIds.has(id));
    if (allSubSelected && sub.size > 1) {
      sub.forEach((id) => covered.add(id));
      chips.push({
        key: node.id,
        label: `${node.text} (하위 포함)`,
        removeIds: sub,
      });
    } else if ((tree.childrenById.get(node.id) || []).length === 0 || (tree.directCountById.get(node.id) || 0) > 0 || !allSubSelected) {
      covered.add(node.id);
      chips.push({
        key: node.id,
        label: node.text,
        removeIds: new Set([node.id]),
      });
    }
  }
  return chips;
}

export function pickSingleCreateGroupFromFilter(
  selectedIds: Set<string>,
  tree: SttGroupTreeContext
): string {
  if (selectedIds.size === 0) return '';
  if (selectedIds.size === 1) {
    const onlyId = Array.from(selectedIds)[0];
    return onlyId.startsWith('__RAW__:') ? '' : onlyId;
  }
  const summary = summarizeSelectedGroupChips(selectedIds, tree);
  if (summary.length === 1 && !summary[0].key.startsWith('__RAW__:')) {
    return summary[0].key;
  }
  return '';
}

const IndeterminateCheckbox: React.FC<{
  checked: boolean;
  indeterminate: boolean;
  onChange: () => void;
}> = ({ checked, indeterminate, onChange }) => {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) {
      ref.current.indeterminate = indeterminate && !checked;
    }
  }, [checked, indeterminate]);
  return <input ref={ref} type="checkbox" checked={checked} onChange={onChange} />;
};

export const SttGroupFilterPopover: React.FC<{
  tree: SttGroupTreeContext;
  selectedIds: Set<string>;
  onChange: (next: Set<string>) => void;
}> = ({ tree, selectedIds, onChange }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (hostRef.current && !hostRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const visibleNodes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return tree.orderedNodes.filter((n) => {
        // Hide if any ancestor is collapsed
        let curParent = n.parentId;
        while (curParent && curParent !== '#') {
          if (collapsed.has(curParent)) return false;
          const p = tree.nodeById.get(curParent);
          curParent = p ? p.parentId : '#';
        }
        return true;
      });
    }
    const matchingOrAncestor = new Set<string>();
    tree.orderedNodes.forEach((n) => {
      if (
        n.text.toLowerCase().includes(q) ||
        (n.pathLabel || '').toLowerCase().includes(q)
      ) {
        matchingOrAncestor.add(n.id);
        let curParent = n.parentId;
        while (curParent && curParent !== '#') {
          matchingOrAncestor.add(curParent);
          const p = tree.nodeById.get(curParent);
          curParent = p ? p.parentId : '#';
        }
      }
    });
    return tree.orderedNodes.filter((n) => matchingOrAncestor.has(n.id));
  }, [tree, query, collapsed]);

  const toggleGroupNode = (nodeId: string) => {
    const sub = tree.descendantsById.get(nodeId) || new Set([nodeId]);
    const allSelected = Array.from(sub).every((id) => selectedIds.has(id));
    const next = new Set(selectedIds);
    if (allSelected) {
      sub.forEach((id) => next.delete(id));
    } else {
      sub.forEach((id) => next.add(id));
    }
    onChange(next);
  };

  const toggleCollapse = (e: React.MouseEvent, nodeId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  };

  const chipSummary = useMemo(
    () => summarizeSelectedGroupChips(selectedIds, tree),
    [selectedIds, tree]
  );

  return (
    <div ref={hostRef} style={{ position: 'relative' }}>
      <button
        type="button"
        className={`btn sm person-detail-btn${open || selectedIds.size > 0 ? ' is-active' : ''}`}
        onClick={() => setOpen((v) => !v)}
      >
        <Filter size={12} />
        <span>
          {selectedIds.size === 0
            ? '소속 그룹: 전체'
            : chipSummary.length === 1
              ? `소속 그룹: ${chipSummary[0].label}`
              : `소속 그룹: ${selectedIds.size}개 선택`}
        </span>
        <ChevronDown size={12} />
      </button>

      {open && (
        <div className="media-filter-popover" style={{ width: 350 }}>
          <div className="media-filter-popover-head">
            <span style={{ fontWeight: 700, fontSize: 12 }}>소속 그룹 선택</span>
            {selectedIds.size > 0 && (
              <button
                type="button"
                className="btn xs"
                onClick={() => onChange(new Set())}
              >
                초기화
              </button>
            )}
          </div>

          <div style={{ position: 'relative' }}>
            <Search
              size={13}
              style={{ position: 'absolute', left: 9, top: 8, color: 'var(--muted)' }}
            />
            <input
              className="input sm"
              style={{ paddingLeft: 28, width: '100%' }}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="소속 그룹명 또는 경로 검색..."
              autoFocus
            />
          </div>

          <div className="media-filter-popover-list" style={{ maxHeight: 310 }}>
            {visibleNodes.length === 0 ? (
              <div style={{ padding: 14, textAlign: 'center', fontSize: 12, color: 'var(--muted)' }}>
                일치하는 소속 그룹이 없습니다.
              </div>
            ) : (
              visibleNodes.map((n) => {
                const sub = tree.descendantsById.get(n.id) || new Set([n.id]);
                const childList = tree.childrenById.get(n.id) || [];
                const hasChildren = childList.length > 0;
                const allChecked = Array.from(sub).every((id) => selectedIds.has(id));
                const someChecked = !allChecked && Array.from(sub).some((id) => selectedIds.has(id));
                const count = tree.totalCountById.get(n.id) || 0;
                const isCollapsed = !query.trim() && collapsed.has(n.id);

                return (
                  <label
                    key={n.id}
                    className={`media-filter-option${allChecked ? ' is-checked' : ''}`}
                    style={{ paddingLeft: 8 + Math.min(n.depth, 4) * 14 }}
                  >
                    {hasChildren ? (
                      <button
                        type="button"
                        className="media-tree-caret"
                        onClick={(e) => toggleCollapse(e, n.id)}
                        title={isCollapsed ? '펼치기' : '접기'}
                      >
                        {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                      </button>
                    ) : (
                      <span style={{ width: 14, flexShrink: 0 }} />
                    )}
                    <IndeterminateCheckbox
                      checked={allChecked}
                      indeterminate={someChecked}
                      onChange={() => toggleGroupNode(n.id)}
                    />
                    <span
                      style={{
                        flex: 1,
                        fontWeight: allChecked || n.depth === 0 ? 700 : 500,
                        fontSize: 12.5,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={n.pathLabel}
                    >
                      {n.text}
                    </span>
                    <span className="chip" style={{ fontSize: 10.5 }}>
                      {count}명
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  FolderOpen,
  Headphones,
  Layers,
  Loader2,
  Lock,
  MousePointerClick,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { CenterSpotlightPicker } from '../components/CenterSpotlightPicker';
import {
  AgentGroupItem,
  AgentGroupPersonItem,
  AgentGroupWorkspaceResponse,
  CustomerDto,
} from '../types/portal';

interface Props {
  customers: CustomerDto[];
}

interface MarqueeRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const MAX_CARD_CHIPS = 8;

export const AgentGroupPage: React.FC<Props> = ({ customers }) => {
  const { user } = useAuth();
  const { notify } = useToast();

  // Center scope restriction: mirror backend strict center scoping
  const allowedCustomers = useMemo(() => {
    if (user?.restrictToAssigned && user.role !== 'ADMIN') {
      const allowed = new Set((user.assignedCustomers || []).map((c) => c.trim().toLowerCase()));
      return customers.filter((c) => allowed.has(c.name.trim().toLowerCase()));
    }
    return customers;
  }, [customers, user]);

  const [selectedCenter, setSelectedCenter] = useState<string>('');
  const [workspace, setWorkspace] = useState<AgentGroupWorkspaceResponse | null>(null);
  const [loading, setLoading] = useState(false);

  // Draft target DBIDs per group DBID (A안: stage changes locally, batch save later)
  const [draftByGroup, setDraftByGroup] = useState<Record<number, number[]>>({});
  const [savingAll, setSavingAll] = useState(false);
  const [savingGroupDbid, setSavingGroupDbid] = useState<number | null>(null);
  const [saveProgress, setSaveProgress] = useState<{ done: number; total: number } | null>(null);
  const [lastSavedSummary, setLastSavedSummary] = useState<string | null>(null);

  // Left pane (Agent Group set cards) filters
  const [groupFilter, setGroupFilter] = useState('');
  const [onlyDirtyGroups, setOnlyDirtyGroups] = useState(false);

  // Right pane (Person pool) filters & selection
  const [poolSearch, setPoolSearch] = useState('');
  const [onlyUnassigned, setOnlyUnassigned] = useState(false);
  const [includeOtherCenters, setIncludeOtherCenters] = useState(false);
  const [selectedPoolDbids, setSelectedPoolDbids] = useState<Record<number, boolean>>({});
  const [marqueeRect, setMarqueeRect] = useState<MarqueeRect | null>(null);

  const poolScrollRef = useRef<HTMLDivElement>(null);
  const marqueeCleanupRef = useRef<(() => void) | null>(null);
  const lastMarqueeEndedAtRef = useRef<number>(0);

  // Pool -> Group Drag & Drop state
  const [draggingAssignDbids, setDraggingAssignDbids] = useState<number[]>([]);
  const draggingAssignRef = useRef<number[]>([]);
  const [dragOverGroupDbid, setDragOverGroupDbid] = useState<number | null>(null);

  // Modal editor (click group card to inspect/edit members)
  const [editingGroupDbid, setEditingGroupDbid] = useState<number | null>(null);
  const [modalSearch, setModalSearch] = useState('');
  const [draggingModalMemberDbid, setDraggingModalMemberDbid] = useState<number | null>(null);
  const draggingModalDbidRef = useRef<number | null>(null);
  const [isOverTrash, setIsOverTrash] = useState(false);

  // Auto-select when user only has access to 1 center
  useEffect(() => {
    if (!selectedCenter && allowedCustomers.length === 1) {
      setSelectedCenter(allowedCustomers[0].name);
    } else if (
      selectedCenter &&
      allowedCustomers.length > 0 &&
      !allowedCustomers.some((c) => c.name === selectedCenter)
    ) {
      setSelectedCenter(allowedCustomers[0].name);
    }
  }, [allowedCustomers, selectedCenter]);

  useEffect(() => {
    return () => {
      marqueeCleanupRef.current?.();
    };
  }, []);

  const loadWorkspace = useCallback(
    async (cname: string, crossCenter: boolean, forceRefresh: boolean) => {
      if (!cname) {
        setWorkspace(null);
        return;
      }
      setLoading(true);
      try {
        const res = await api.getAgentGroupWorkspace(cname, crossCenter, forceRefresh);
        setWorkspace(res);
        if (!res.canIncludeOtherCenters && crossCenter) {
          setIncludeOtherCenters(false);
        }
      } catch (e: any) {
        notify(e.message || 'Agent Group 정보를 불러오지 못했습니다.', 'err');
      } finally {
        setLoading(false);
      }
    },
    [notify]
  );

  // Reload whenever selectedCenter changes
  useEffect(() => {
    marqueeCleanupRef.current?.();
    setDraftByGroup({});
    setLastSavedSummary(null);
    setGroupFilter('');
    setOnlyDirtyGroups(false);
    setPoolSearch('');
    setOnlyUnassigned(false);
    setIncludeOtherCenters(false);
    setSelectedPoolDbids({});
    setEditingGroupDbid(null);
    setModalSearch('');
    setDraggingAssignDbids([]);
    draggingAssignRef.current = [];
    setDragOverGroupDbid(null);
    setDraggingModalMemberDbid(null);
    draggingModalDbidRef.current = null;
    setIsOverTrash(false);

    if (selectedCenter) {
      loadWorkspace(selectedCenter, false, false);
    } else {
      setWorkspace(null);
    }
  }, [selectedCenter, loadWorkspace]);

  const handleToggleOtherCenters = (next: boolean) => {
    setIncludeOtherCenters(next);
    if (selectedCenter && next && (!workspace?.otherCenterAgents || workspace.otherCenterAgents.length === 0)) {
      loadWorkspace(selectedCenter, true, false);
    }
  };

  // Person lookup across center persons, existing cross-center members, and loaded other-center agents
  const personByDbid = useMemo(() => {
    const map = new Map<number, AgentGroupPersonItem>();
    if (!workspace) return map;
    workspace.centerPersons.forEach((p) => map.set(p.dbid, p));
    workspace.extraMembers.forEach((p) => {
      if (!map.has(p.dbid)) map.set(p.dbid, p);
    });
    workspace.otherCenterAgents.forEach((p) => {
      if (!map.has(p.dbid)) map.set(p.dbid, p);
    });
    return map;
  }, [workspace]);

  const getDraftSet = useCallback(
    (g: AgentGroupItem): Set<number> => {
      const draft = draftByGroup[g.dbid];
      return new Set(draft !== undefined ? draft : g.memberPersonDbids);
    },
    [draftByGroup]
  );

  const setDraftSet = (g: AgentGroupItem, nextSet: Set<number>) => {
    setLastSavedSummary(null);
    const origSet = new Set(g.memberPersonDbids);
    const same =
      nextSet.size === origSet.size && Array.from(nextSet).every((id) => origSet.has(id));
    setDraftByGroup((prev) => {
      const next = { ...prev };
      if (same) delete next[g.dbid];
      else next[g.dbid] = Array.from(nextSet);
      return next;
    });
  };

  const dirtyGroups = useMemo(() => {
    if (!workspace) return [];
    return workspace.groups.filter((g) => !g.virtualGroup && draftByGroup[g.dbid] !== undefined);
  }, [workspace, draftByGroup]);

  useEffect(() => {
    if (dirtyGroups.length === 0 && onlyDirtyGroups) {
      setOnlyDirtyGroups(false);
    }
  }, [dirtyGroups.length, onlyDirtyGroups]);

  const dirtyTotals = useMemo(() => {
    let added = 0;
    let removed = 0;
    for (const g of dirtyGroups) {
      const origSet = new Set(g.memberPersonDbids);
      const curSet = getDraftSet(g);
      curSet.forEach((id) => {
        if (!origSet.has(id)) added++;
      });
      origSet.forEach((id) => {
        if (!curSet.has(id)) removed++;
      });
    }
    return { groups: dirtyGroups.length, added, removed };
  }, [dirtyGroups, getDraftSet]);

  // Live effective group count per person accounting for unsaved drafts
  const effectiveGroupCountMap = useMemo(() => {
    const map = new Map<number, number>();
    if (!workspace) return map;
    const origCount = new Map<number, number>();
    const draftCount = new Map<number, number>();
    for (const g of workspace.groups) {
      for (const id of g.memberPersonDbids) {
        origCount.set(id, (origCount.get(id) || 0) + 1);
      }
      const cur = draftByGroup[g.dbid] !== undefined ? draftByGroup[g.dbid] : g.memberPersonDbids;
      for (const id of cur) {
        draftCount.set(id, (draftCount.get(id) || 0) + 1);
      }
    }
    personByDbid.forEach((p, dbid) => {
      const delta = (draftCount.get(dbid) || 0) - (origCount.get(dbid) || 0);
      map.set(dbid, Math.max(0, p.groupCount + delta));
    });
    return map;
  }, [workspace, draftByGroup, personByDbid]);

  const filteredGroups = useMemo(() => {
    if (!workspace) return [];
    const q = groupFilter.trim().toLowerCase();
    return workspace.groups.filter((g) => {
      if (onlyDirtyGroups && draftByGroup[g.dbid] === undefined) return false;
      if (!q) return true;
      return g.name.toLowerCase().includes(q) || (g.shortFolder || '').toLowerCase().includes(q);
    });
  }, [workspace, groupFilter, onlyDirtyGroups, draftByGroup]);

  const { rightAssignable, rightNonAgents } = useMemo(() => {
    const assignable: AgentGroupPersonItem[] = [];
    const nonAgents: AgentGroupPersonItem[] = [];
    if (!workspace) return { rightAssignable: assignable, rightNonAgents: nonAgents };

    const q = poolSearch.trim().toLowerCase();
    for (const p of workspace.centerPersons) {
      if (q && !matchesPersonQuery(p, q)) continue;
      if (p.isAgent) {
        const cnt = effectiveGroupCountMap.get(p.dbid) ?? p.groupCount;
        if (onlyUnassigned && cnt > 0) continue;
        assignable.push(p);
      } else if (q) {
        nonAgents.push(p);
      }
    }

    if (includeOtherCenters && workspace.canIncludeOtherCenters) {
      for (const p of workspace.otherCenterAgents) {
        const cnt = effectiveGroupCountMap.get(p.dbid) ?? p.groupCount;
        if (onlyUnassigned && cnt > 0) continue;
        if (q && !matchesPersonQuery(p, q)) continue;
        assignable.push(p);
      }
    }
    return { rightAssignable: assignable, rightNonAgents: nonAgents };
  }, [workspace, poolSearch, onlyUnassigned, includeOtherCenters, effectiveGroupCountMap]);

  const selectedPoolList = useMemo(() => {
    return Object.entries(selectedPoolDbids)
      .filter(([, checked]) => checked)
      .map(([k]) => Number(k))
      .filter((id) => personByDbid.get(id)?.isAgent);
  }, [selectedPoolDbids, personByDbid]);

  // Highlight group cards that already contain selected pool member(s)
  const groupsWithSelectedMembers = useMemo(() => {
    const set = new Set<number>();
    if (!workspace || selectedPoolList.length === 0) return set;
    for (const g of workspace.groups) {
      const members = getDraftSet(g);
      if (selectedPoolList.some((id) => members.has(id))) {
        set.add(g.dbid);
      }
    }
    return set;
  }, [workspace, selectedPoolList, getDraftSet]);

  const editingGroup = useMemo(() => {
    if (!workspace || editingGroupDbid === null) return null;
    return workspace.groups.find((g) => g.dbid === editingGroupDbid) || null;
  }, [workspace, editingGroupDbid]);

  const centerAgentCount = useMemo(
    () => (workspace ? workspace.centerPersons.filter((p) => p.isAgent).length : 0),
    [workspace]
  );

  // Mutations on draft
  const handleAssignMany = (g: AgentGroupItem, dbids: number[]) => {
    if (g.virtualGroup || dbids.length === 0) return;
    const s = getDraftSet(g);
    let addedHere = 0;
    dbids.forEach((id) => {
      const p = personByDbid.get(id);
      if (!p || !p.isAgent) return;
      if (!s.has(id)) {
        s.add(id);
        addedHere++;
      }
    });
    setDraftSet(g, s);
    if (addedHere > 0) {
      notify(`'${g.name}'에 ${addedHere}명 임시 추가됨 (저장 전)`, 'info');
    } else {
      notify(`선택한 상담사는 이미 '${g.name}'에 소속되어 있습니다.`, 'info');
    }
  };

  const handleAssignPerson = (g: AgentGroupItem, personDbid: number) => {
    if (g.virtualGroup) return;
    const s = getDraftSet(g);
    s.add(personDbid);
    setDraftSet(g, s);
  };

  const handleUnassignPerson = (g: AgentGroupItem, personDbid: number) => {
    if (g.virtualGroup) return;
    const s = getDraftSet(g);
    s.delete(personDbid);
    setDraftSet(g, s);
  };

  const handleClearGroup = (g: AgentGroupItem) => {
    if (g.virtualGroup) return;
    setDraftSet(g, new Set());
  };

  const handleRevertGroup = (g: AgentGroupItem) => {
    setDraftByGroup((prev) => {
      const next = { ...prev };
      delete next[g.dbid];
      return next;
    });
  };

  const handleRevertAll = () => {
    setDraftByGroup({});
    setLastSavedSummary(null);
  };

  const handleSaveSingleGroup = async (g: AgentGroupItem) => {
    if (!workspace || g.virtualGroup) return;
    const origSet = new Set(g.memberPersonDbids);
    const curSet = getDraftSet(g);
    const addPersonDbids = Array.from(curSet).filter((id) => !origSet.has(id));
    const removePersonDbids = Array.from(origSet).filter((id) => !curSet.has(id));
    if (addPersonDbids.length === 0 && removePersonDbids.length === 0) return;

    setSavingGroupDbid(g.dbid);
    try {
      const res = await api.assignAgentGroupMembers({
        customerName: workspace.customer,
        groupDbid: g.dbid,
        addPersonDbids,
        removePersonDbids,
      });
      notify(res.message || `'${g.name}' 저장 완료`, 'ok');
      const parts: string[] = [];
      if (addPersonDbids.length > 0) parts.push(`+${addPersonDbids.length}명 추가`);
      if (removePersonDbids.length > 0) parts.push(`-${removePersonDbids.length}명 해제`);
      setLastSavedSummary(`'${g.name}' 반영 완료 (${parts.join(' · ')})`);
      setDraftByGroup((prev) => {
        const next = { ...prev };
        delete next[g.dbid];
        return next;
      });
      await loadWorkspace(workspace.customer, includeOtherCenters, false);
    } catch (e: any) {
      notify(e.message || 'Agent Group 저장 실패', 'err');
    } finally {
      setSavingGroupDbid(null);
    }
  };

  const handleSaveAllDirty = async () => {
    if (!workspace || dirtyGroups.length === 0) return;
    setSavingAll(true);
    setSaveProgress({ done: 0, total: dirtyGroups.length });

    let succeeded = 0;
    let totalAdded = 0;
    let totalRemoved = 0;
    const remainingDraft = { ...draftByGroup };

    try {
      for (let i = 0; i < dirtyGroups.length; i++) {
        const g = dirtyGroups[i];
        const origSet = new Set(g.memberPersonDbids);
        const curSet = getDraftSet(g);
        const addPersonDbids = Array.from(curSet).filter((id) => !origSet.has(id));
        const removePersonDbids = Array.from(origSet).filter((id) => !curSet.has(id));
        if (addPersonDbids.length === 0 && removePersonDbids.length === 0) {
          delete remainingDraft[g.dbid];
          continue;
        }
        await api.assignAgentGroupMembers({
          customerName: workspace.customer,
          groupDbid: g.dbid,
          addPersonDbids,
          removePersonDbids,
        });
        delete remainingDraft[g.dbid];
        succeeded++;
        totalAdded += addPersonDbids.length;
        totalRemoved += removePersonDbids.length;
        setSaveProgress({ done: i + 1, total: dirtyGroups.length });
      }
      setDraftByGroup(remainingDraft);
      const summary = `${succeeded}개 그룹 반영 완료 (+${totalAdded}명 추가 · -${totalRemoved}명 해제)`;
      notify(summary, 'ok');
      setLastSavedSummary(summary);
      await loadWorkspace(workspace.customer, includeOtherCenters, false);
    } catch (e: any) {
      setDraftByGroup(remainingDraft);
      if (succeeded > 0) {
        await loadWorkspace(workspace.customer, includeOtherCenters, false);
      }
      notify(e.message || '일부 Agent Group 저장에 실패했습니다.', 'err');
    } finally {
      setSavingAll(false);
      setSaveProgress(null);
    }
  };

  const handleReturnToCenterPicker = () => {
    if (allowedCustomers.length === 1) return;
    if (
      dirtyGroups.length > 0 &&
      !window.confirm('저장하지 않은 배정 변경사항이 있습니다. 센터 선택으로 이동하면 변경사항이 초기화됩니다. 계속할까요?')
    ) {
      return;
    }
    setSelectedCenter('');
  };

  const handleRefreshWorkspace = () => {
    if (!selectedCenter) return;
    if (
      dirtyGroups.length > 0 &&
      !window.confirm('저장하지 않은 배정 변경사항이 있습니다. 새로고침하면 변경사항이 초기화됩니다. 계속할까요?')
    ) {
      return;
    }
    setDraftByGroup({});
    setLastSavedSummary(null);
    loadWorkspace(selectedCenter, includeOtherCenters, true);
  };

  // ==================== Marquee Box Selection in Right Pool ====================
  const handlePoolPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const frameEl = poolScrollRef.current;
    if (!frameEl) return;

    const frameRect = frameEl.getBoundingClientRect();
    // Ignore clicks on scrollbars
    if (e.clientX - frameRect.left > frameEl.clientWidth || e.clientY - frameRect.top > frameEl.clientHeight) {
      return;
    }

    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-ag-pool-dbid], button, input, label, a')) {
      // Do NOT run marquee when starting on a draggable icon or UI control
      return;
    }

    const toContentPos = (clientX: number, clientY: number) => ({
      x: Math.max(0, Math.min(frameEl.scrollWidth, clientX - frameRect.left + frameEl.scrollLeft)),
      y: Math.max(0, Math.min(frameEl.scrollHeight, clientY - frameRect.top + frameEl.scrollTop)),
    });

    const start = toContentPos(e.clientX, e.clientY);
    const additive = e.ctrlKey || e.metaKey || e.shiftKey;
    const baseSel = additive ? { ...selectedPoolDbids } : {};
    let active = false;

    const onMove = (ev: PointerEvent) => {
      if (rightAssignable.length === 0) return;
      const cur = toContentPos(ev.clientX, ev.clientY);
      const dx = cur.x - start.x;
      const dy = cur.y - start.y;
      if (!active && Math.hypot(dx, dy) < 6) return;
      active = true;

      const box: MarqueeRect = {
        left: Math.min(start.x, cur.x),
        top: Math.min(start.y, cur.y),
        width: Math.abs(dx),
        height: Math.abs(dy),
      };
      setMarqueeRect(box);

      const boxRight = box.left + box.width;
      const boxBottom = box.top + box.height;
      const nextSel: Record<number, boolean> = { ...baseSel };

      const curFrameRect = frameEl.getBoundingClientRect();
      frameEl.querySelectorAll<HTMLElement>('[data-ag-pool-dbid]').forEach((itemEl) => {
        const raw = itemEl.dataset.agPoolDbid;
        if (!raw) return;
        const dbid = Number(raw);
        const ir = itemEl.getBoundingClientRect();
        const itemLeft = ir.left - curFrameRect.left + frameEl.scrollLeft;
        const itemTop = ir.top - curFrameRect.top + frameEl.scrollTop;
        const itemRight = itemLeft + ir.width;
        const itemBottom = itemTop + ir.height;
        const intersects = !(
          itemRight < box.left ||
          itemLeft > boxRight ||
          itemBottom < box.top ||
          itemTop > boxBottom
        );
        if (intersects) nextSel[dbid] = true;
      });
      setSelectedPoolDbids(nextSel);
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      marqueeCleanupRef.current = null;
      setMarqueeRect(null);
    };

    const onPointerUp = () => {
      cleanup();
      if (active) {
        lastMarqueeEndedAtRef.current = performance.now();
      } else if (!additive) {
        // Empty space click clears all selected persons
        setSelectedPoolDbids({});
      }
    };

    const onPointerCancel = () => {
      cleanup();
    };

    marqueeCleanupRef.current?.();
    marqueeCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
  };

  // ==================== Pool Drag -> Left Set Card ====================
  const handlePoolTileClick = (e: React.MouseEvent, p: AgentGroupPersonItem) => {
    if (!p.isAgent) return;
    if (performance.now() - lastMarqueeEndedAtRef.current < 160) return;
    if (e.ctrlKey || e.metaKey) {
      setSelectedPoolDbids((prev) => {
        const next = { ...prev };
        if (next[p.dbid]) delete next[p.dbid];
        else next[p.dbid] = true;
        return next;
      });
    } else {
      setSelectedPoolDbids({ [p.dbid]: true });
    }
  };

  const handlePoolTileDragStart = (e: React.DragEvent, p: AgentGroupPersonItem) => {
    if (!p.isAgent) {
      e.preventDefault();
      return;
    }
    const dbids = selectedPoolDbids[p.dbid] && selectedPoolList.length > 0 ? selectedPoolList : [p.dbid];
    draggingAssignRef.current = dbids;
    setDraggingAssignDbids(dbids);

    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setData('text/plain', JSON.stringify({ kind: 'assign', dbids }));

    const label =
      dbids.length > 1
        ? `${dbids.length}명 그룹 배정`
        : `${p.displayName}${p.agentLogin ? ` (${p.agentLogin})` : ''}`;
    setCustomDragBadge(e, label, 'assign');
  };

  const handlePoolTileDragEnd = () => {
    draggingAssignRef.current = [];
    setDraggingAssignDbids([]);
    setDragOverGroupDbid(null);
  };

  const handleGroupCardDragOver = (e: React.DragEvent, g: AgentGroupItem) => {
    if (draggingAssignRef.current.length === 0) return;
    if (g.virtualGroup) {
      e.dataTransfer.dropEffect = 'none';
      if (dragOverGroupDbid !== g.dbid) setDragOverGroupDbid(g.dbid);
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (dragOverGroupDbid !== g.dbid) {
      setDragOverGroupDbid(g.dbid);
    }
  };

  const handleGroupCardDrop = (e: React.DragEvent, g: AgentGroupItem) => {
    e.preventDefault();
    let dbids = draggingAssignRef.current;
    if (dbids.length === 0) {
      try {
        const raw = e.dataTransfer.getData('text/plain');
        const parsed = JSON.parse(raw);
        if (parsed?.kind === 'assign' && Array.isArray(parsed.dbids)) {
          dbids = parsed.dbids;
        }
      } catch {
        // ignore invalid payload
      }
    }
    draggingAssignRef.current = [];
    setDraggingAssignDbids([]);
    setDragOverGroupDbid(null);
    if (!g.virtualGroup && dbids.length > 0) {
      handleAssignMany(g, dbids);
    }
  };

  // ==================== Modal Close / Trash Dropzone ====================
  const closeModal = () => {
    setEditingGroupDbid(null);
    setModalSearch('');
    setDraggingModalMemberDbid(null);
    draggingModalDbidRef.current = null;
    setIsOverTrash(false);
  };

  const handleModalMemberDragStart = (e: React.DragEvent, p: AgentGroupPersonItem) => {
    if (!editingGroup || editingGroup.virtualGroup) {
      e.preventDefault();
      return;
    }
    draggingModalDbidRef.current = p.dbid;
    setDraggingModalMemberDbid(p.dbid);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', JSON.stringify({ kind: 'remove', dbid: p.dbid }));
    setCustomDragBadge(e, `${p.displayName} 제거`, 'remove');
  };

  const handleModalMemberDragEnd = () => {
    draggingModalDbidRef.current = null;
    setDraggingModalMemberDbid(null);
    setIsOverTrash(false);
  };

  const handleTrashDrop = (e: React.DragEvent) => {
    e.preventDefault();
    let targetDbid = draggingModalDbidRef.current;
    if (targetDbid === null) {
      try {
        const parsed = JSON.parse(e.dataTransfer.getData('text/plain'));
        if (parsed?.kind === 'remove' && typeof parsed.dbid === 'number') {
          targetDbid = parsed.dbid;
        }
      } catch {
        // ignore
      }
    }
    if (editingGroup && !editingGroup.virtualGroup && targetDbid !== null) {
      handleUnassignPerson(editingGroup, targetDbid);
    }
    draggingModalDbidRef.current = null;
    setDraggingModalMemberDbid(null);
    setIsOverTrash(false);
  };

  // Precompute modal items when open
  const modalItems = useMemo(() => {
    if (!editingGroup) return [];
    const origSet = new Set(editingGroup.memberPersonDbids);
    const curSet = getDraftSet(editingGroup);
    const q = modalSearch.trim().toLowerCase();

    const added: { person: AgentGroupPersonItem; status: 'added' }[] = [];
    const normal: { person: AgentGroupPersonItem; status: 'normal' }[] = [];
    const removed: { person: AgentGroupPersonItem; status: 'removed' }[] = [];

    curSet.forEach((id) => {
      const p = personByDbid.get(id) || fallbackPerson(id);
      if (origSet.has(id)) normal.push({ person: p, status: 'normal' });
      else added.push({ person: p, status: 'added' });
    });
    origSet.forEach((id) => {
      if (!curSet.has(id)) {
        removed.push({ person: personByDbid.get(id) || fallbackPerson(id), status: 'removed' });
      }
    });

    added.sort((a, b) => a.person.displayName.localeCompare(b.person.displayName, 'ko'));
    normal.sort((a, b) => a.person.displayName.localeCompare(b.person.displayName, 'ko'));
    removed.sort((a, b) => a.person.displayName.localeCompare(b.person.displayName, 'ko'));

    const all = [...added, ...normal, ...removed];
    if (!q) return all;
    return all.filter((item) => matchesPersonQuery(item.person, q));
  }, [editingGroup, getDraftSet, modalSearch, personByDbid]);

  const busy = loading || savingAll || savingGroupDbid !== null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Sub-header */}
      <div className="sub-header">
        <div className="block-title-group">
          <span className="block-title">Agent Group 배정</span>

          {selectedCenter && (
            <>
              <span className="pill neutral" style={{ fontWeight: 700, fontSize: 12 }}>
                {selectedCenter}
                {allowedCustomers.find((c) => c.name === selectedCenter)?.floor
                  ? ` (${allowedCustomers.find((c) => c.name === selectedCenter)?.floor})`
                  : ''}
              </span>

              {allowedCustomers.length > 1 && (
                <button
                  type="button"
                  className="prov-center-back-btn"
                  disabled={busy}
                  onClick={handleReturnToCenterPicker}
                  title="센터 선택 화면으로 돌아가기"
                >
                  <ArrowLeft size={13} /> 센터 선택으로
                </button>
              )}

              {workspace && (
                <span className="chip" style={{ marginLeft: 2 }}>
                  그룹 {workspace.groups.length}개 · 상담사 {centerAgentCount}명
                </span>
              )}
            </>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {selectedCenter && (
            <button
              type="button"
              className="btn sm"
              disabled={busy}
              onClick={handleRefreshWorkspace}
              title="Config Server 최신 정보 다시 불러오기"
            >
              <RefreshCw size={12} className={loading ? 'spin' : undefined} /> 새로고침
            </button>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', padding: 14, gap: 10 }}>
        {!selectedCenter ? (
          <div style={{ flex: 1, overflow: 'auto' }}>
            {allowedCustomers.length === 0 ? (
              <div className="center-hero-wrap">
                <div className="card" style={{ padding: 28, textAlign: 'center', maxWidth: 460 }}>
                  <Lock size={26} style={{ color: 'var(--warn)', marginBottom: 8 }} />
                  <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>배정된 소속 센터가 없습니다</div>
                  <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                    관리자(ADMIN)에게 계정 · 권한 관리에서 소속 센터 지정을 요청해 주세요.
                  </div>
                </div>
              </div>
            ) : (
              <CenterSpotlightPicker customers={allowedCustomers} onSelect={setSelectedCenter} />
            )}
          </div>
        ) : loading && !workspace ? (
          <div style={{ paddingTop: 32 }}>
            <div className="prov-busy-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                <Loader2 size={17} className="spin" style={{ color: 'var(--primary)' }} />
                <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text)' }}>
                  &apos;{selectedCenter}&apos; Agent Group · 상담사 조회 중...
                </span>
              </div>
              <div className="prov-busy-progress-track">
                <div className="prov-busy-progress-bar" />
              </div>
            </div>
          </div>
        ) : workspace && workspace.groups.length === 0 ? (
          <div style={{ flex: 1, overflow: 'auto' }}>
            <div className="card prov-step-card" style={{ marginTop: 24, textAlign: 'center', padding: 28 }}>
              <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>
                &apos;{workspace.customer}&apos; 센터에 등록된 Agent Group이 없습니다.
              </div>
              <div style={{ color: 'var(--muted)', fontSize: 12.5 }}>
                센터 설정 또는 그룹 구성을 확인해 주세요.
              </div>
            </div>
            {allowedCustomers.length > 1 && (
              <div className="prov-home-action-row">
                <button type="button" className="btn primary prov-home-btn" onClick={handleReturnToCenterPicker}>
                  <RotateCcw size={13} /> 처음으로
                </button>
              </div>
            )}
          </div>
        ) : (
          /* Left/Right Split Workspace */
          <>
            <div className={`ag-ws-split${draggingAssignDbids.length > 0 ? ' is-dragging-pool' : ''}`}>
              {/* ==================== LEFT PANE: Agent Group Set Cards ==================== */}
              <section className="ag-ws-pane">
                <div className="ag-ws-pane-head">
                  <div className="ag-ws-pane-title-row">
                    <div className="ag-ws-pane-title">
                      <Layers size={15} style={{ color: 'var(--primary)' }} />
                      <span>Agent Group 집합</span>
                      <span className="pill neutral mono">{filteredGroups.length}개</span>
                    </div>

                    {dirtyTotals.groups > 0 && (
                      <button
                        type="button"
                        className={`pill ${onlyDirtyGroups ? 'warn' : 'neutral'}`}
                        style={{ cursor: 'pointer', fontWeight: 700 }}
                        onClick={() => setOnlyDirtyGroups((v) => !v)}
                        title="변경된 그룹만 필터링"
                      >
                        변경됨 {dirtyTotals.groups}
                      </button>
                    )}
                  </div>

                  <div className="ag-ws-toolbar">
                    <div style={{ position: 'relative', flex: 1, minWidth: 160 }}>
                      <Search size={12} style={{ position: 'absolute', left: 9, top: 9, color: 'var(--muted)' }} />
                      <input
                        className="input sm"
                        style={{ paddingLeft: 27, width: '100%' }}
                        value={groupFilter}
                        onChange={(e) => setGroupFilter(e.target.value)}
                        placeholder="Agent Group 이름 · 폴더 검색..."
                      />
                    </div>
                  </div>
                </div>

                <div className="ag-ws-scroll">
                  {filteredGroups.length === 0 ? (
                    <div className="ag-empty-note" style={{ marginTop: 18 }}>
                      검색 조건에 일치하는 Agent Group이 없습니다.
                    </div>
                  ) : (
                    <div className="ag-set-grid">
                      {filteredGroups.map((g) => {
                        const origSet = new Set(g.memberPersonDbids);
                        const curSet = getDraftSet(g);
                        const addedIds = Array.from(curSet).filter((id) => !origSet.has(id));
                        const removedIds = Array.from(origSet).filter((id) => !curSet.has(id));
                        const hasChanges = !g.virtualGroup && (addedIds.length > 0 || removedIds.length > 0);
                        const isDropHover = dragOverGroupDbid === g.dbid && draggingAssignDbids.length > 0;
                        const containsSelected = groupsWithSelectedMembers.has(g.dbid);

                        // How many dragged persons would actually be added here
                        const wouldAddCount =
                          isDropHover && !g.virtualGroup
                            ? draggingAssignDbids.filter((id) => !curSet.has(id)).length
                            : 0;

                        // Sort chips: newly added first, then existing members alphabetically
                        const sortedChips: { dbid: number; name: string; added: boolean }[] = [];
                        addedIds
                          .map((id) => ({ dbid: id, name: personByDbid.get(id)?.displayName || `#${id}`, added: true }))
                          .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
                          .forEach((item) => sortedChips.push(item));
                        Array.from(curSet)
                          .filter((id) => origSet.has(id))
                          .map((id) => ({ dbid: id, name: personByDbid.get(id)?.displayName || `#${id}`, added: false }))
                          .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
                          .forEach((item) => sortedChips.push(item));

                        const visibleChips = sortedChips.slice(0, MAX_CARD_CHIPS);
                        const overflow = Math.max(0, sortedChips.length - visibleChips.length);

                        const cardClasses = [
                          'ag-set-card',
                          g.virtualGroup ? 'is-virtual' : '',
                          hasChanges ? 'is-dirty' : '',
                          containsSelected && !isDropHover ? 'has-selected-member' : '',
                          isDropHover
                            ? g.virtualGroup
                              ? 'is-drop-blocked'
                              : wouldAddCount > 0
                              ? 'is-drop-ready'
                              : 'is-drop-noop'
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' ');

                        return (
                          <div
                            key={g.dbid}
                            role="button"
                            tabIndex={0}
                            className={cardClasses}
                            onClick={() => {
                              setEditingGroupDbid(g.dbid);
                              setModalSearch('');
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setEditingGroupDbid(g.dbid);
                                setModalSearch('');
                              }
                            }}
                            onDragEnter={(e) => handleGroupCardDragOver(e, g)}
                            onDragOver={(e) => handleGroupCardDragOver(e, g)}
                            onDragLeave={() => {
                              if (dragOverGroupDbid === g.dbid) setDragOverGroupDbid(null);
                            }}
                            onDrop={(e) => handleGroupCardDrop(e, g)}
                            title={
                              g.virtualGroup
                                ? '가상 그룹 · 클릭하여 멤버 목록 확인'
                                : '클릭하여 멤버 편집 (우클릭·휴지통 제거) · 오른쪽에서 상담사 드래그하여 배정'
                            }
                          >
                            {/* Card Header */}
                            <div className="ag-set-card-head">
                              <div className="ag-set-title-wrap">
                                {g.virtualGroup && <Lock size={12} style={{ color: 'var(--muted)', flexShrink: 0 }} />}
                                <span className="ag-set-title">{g.name}</span>
                              </div>

                              <div className="ag-set-badges">
                                {g.state === 'CFGDisabled' && <span className="pill warn">비활성</span>}
                                {g.virtualGroup && <span className="pill">가상</span>}
                                {hasChanges && (
                                  <span className="pill warn mono">
                                    {addedIds.length > 0 ? `+${addedIds.length}` : ''}
                                    {addedIds.length > 0 && removedIds.length > 0 ? '/' : ''}
                                    {removedIds.length > 0 ? `-${removedIds.length}` : ''}
                                  </span>
                                )}
                                <span className={`pill mono ${curSet.size > 0 ? 'ok' : ''}`}>
                                  {hasChanges ? `${origSet.size}→${curSet.size}` : `${curSet.size}명`}
                                </span>
                              </div>
                            </div>

                            {/* Card Set Enclosure Body (fixed height — A안) */}
                            <div className="ag-set-venn">
                              {isDropHover && (
                                <div
                                  className={`ag-set-drop-overlay ${
                                    g.virtualGroup ? 'is-blocked' : wouldAddCount > 0 ? 'is-ready' : 'is-noop'
                                  }`}
                                >
                                  {g.virtualGroup
                                    ? '가상 그룹 · 수동 배정 불가'
                                    : wouldAddCount > 0
                                    ? `+${wouldAddCount}명 여기에 배정`
                                    : '이미 모두 소속된 상담사입니다'}
                                </div>
                              )}

                              {curSet.size === 0 ? (
                                <div className="ag-set-empty">
                                  {g.virtualGroup
                                    ? '배정된 멤버 없음'
                                    : '비어 있음 · 상담사를 끌어다 배정'}
                                </div>
                              ) : (
                                <div className="ag-set-chips">
                                  {visibleChips.map((chip) => (
                                    <span
                                      key={chip.dbid}
                                      className={`ag-set-chip${chip.added ? ' is-added' : ''}`}
                                      title={chip.added ? `${chip.name} (+추가 예정)` : chip.name}
                                    >
                                      {chip.added ? `+${chip.name}` : chip.name}
                                    </span>
                                  ))}
                                  {overflow > 0 && (
                                    <span className="ag-set-more">외 {overflow}명</span>
                                  )}
                                </div>
                              )}
                            </div>

                            {/* Card Footer */}
                            <div className="ag-set-card-foot">
                              <span className="ag-set-folder" title={g.folderPath || g.shortFolder}>
                                <FolderOpen size={11} />
                                {g.shortFolder || '기본 폴더'}
                              </span>
                              <span className="ag-set-action-hint">
                                {removedIds.length > 0 && (
                                  <span className="ag-set-removed-hint">-{removedIds.length}명 해제 예정 · </span>
                                )}
                                {g.virtualGroup ? '조회' : '클릭하여 편집'}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>

              {/* ==================== RIGHT PANE: Center Person Icon Pool ==================== */}
              <section className="ag-ws-pane">
                <div className="ag-ws-pane-head">
                  <div className="ag-ws-pane-title-row">
                    <div className="ag-ws-pane-title">
                      <Users size={15} style={{ color: 'var(--oxe)' }} />
                      <span>센터 상담사</span>
                      <span className="pill neutral mono">{rightAssignable.length}명</span>
                    </div>

                    {selectedPoolList.length > 0 && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span className="pill ok mono">{selectedPoolList.length}명 선택</span>
                        <button
                          type="button"
                          className="btn xs"
                          onClick={() => setSelectedPoolDbids({})}
                          title="선택 일괄 해제"
                        >
                          <X size={11} /> 해제
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="ag-ws-toolbar">
                    <div style={{ position: 'relative', flex: 1, minWidth: 150 }}>
                      <Search size={12} style={{ position: 'absolute', left: 9, top: 9, color: 'var(--muted)' }} />
                      <input
                        className="input sm"
                        style={{ paddingLeft: 27, width: '100%' }}
                        value={poolSearch}
                        onChange={(e) => setPoolSearch(e.target.value)}
                        placeholder="이름 · 사번 · Login 검색..."
                      />
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={onlyUnassigned}
                      className={`prov-switch sm${onlyUnassigned ? ' is-on' : ''}`}
                      title="어느 그룹에도 배정되지 않은 상담사만 표시"
                      onClick={() => setOnlyUnassigned((v) => !v)}
                    >
                      <span className="prov-switch-track">
                        <span className="prov-switch-thumb" />
                      </span>
                      <span className="prov-switch-label">미배정만</span>
                    </button>

                    {workspace?.canIncludeOtherCenters && (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={includeOtherCenters}
                        className={`prov-switch sm${includeOtherCenters ? ' is-on' : ''}`}
                        title="다른 센터 소속 상담사도 검색하여 배정"
                        onClick={() => handleToggleOtherCenters(!includeOtherCenters)}
                      >
                        <span className="prov-switch-track">
                          <span className="prov-switch-thumb" />
                        </span>
                        <span className="prov-switch-label">타 센터 포함</span>
                      </button>
                    )}
                  </div>

                  <div className="ag-pool-hint-line">
                    <MousePointerClick size={12} />
                    <span>
                      빈 공간 드래그: 영역 선택 · Ctrl+클릭: 다중 선택 · 아이콘을 왼쪽 그룹 카드로 드래그해 배정
                    </span>
                  </div>
                </div>

                {/* Scrollable Pool with Pointer Marquee */}
                <div
                  ref={poolScrollRef}
                  className={`ag-pool-scroll${marqueeRect ? ' is-marquee-dragging' : ''}`}
                  onPointerDown={handlePoolPointerDown}
                >
                  <div className="ag-pool-inner">
                    {marqueeRect && <div className="ag-marquee-box" style={marqueeRect} />}

                    {rightAssignable.length === 0 && rightNonAgents.length === 0 ? (
                      <div className="ag-empty-note" style={{ marginTop: 18 }}>
                        {poolSearch || onlyUnassigned
                          ? '조건에 맞는 상담사가 없습니다.'
                          : '표시할 상담사가 없습니다.'}
                      </div>
                    ) : (
                      <div className="ag-pool-grid">
                        {rightAssignable.map((p) => {
                          const isSelected = Boolean(selectedPoolDbids[p.dbid]);
                          const isDraggingThis = draggingAssignDbids.includes(p.dbid);
                          const grpCount = effectiveGroupCountMap.get(p.dbid) ?? p.groupCount;
                          const subLabel =
                            p.employeeId && p.employeeId !== p.displayName ? p.employeeId : p.userName;

                          return (
                            <div
                              key={p.dbid}
                              data-ag-pool-dbid={p.dbid}
                              role="button"
                              tabIndex={0}
                              draggable={p.isAgent}
                              className={`ag-pool-tile${isSelected ? ' is-selected' : ''}${isDraggingThis ? ' is-dragging' : ''}`}
                              onClick={(e) => handlePoolTileClick(e, p)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  setSelectedPoolDbids((prev) => ({ ...prev, [p.dbid]: !prev[p.dbid] }));
                                }
                              }}
                              onDragStart={(e) => handlePoolTileDragStart(e, p)}
                              onDragEnd={handlePoolTileDragEnd}
                              title={
                                isSelected && selectedPoolList.length > 1
                                  ? `선택된 ${selectedPoolList.length}명을 왼쪽 그룹 카드로 드래그해 일괄 배정`
                                  : '드래그하여 왼쪽 Agent Group에 배정 · Ctrl+클릭으로 다중 선택'
                              }
                            >
                              {isSelected && (
                                <span className="ag-tile-check">
                                  <CheckCircle2 size={14} />
                                </span>
                              )}

                              <span
                                className={`ag-tile-badge ${
                                  p.crossCenter ? 'is-cross' : grpCount === 0 ? 'is-unassigned' : 'is-assigned'
                                }`}
                              >
                                {p.crossCenter ? p.customerName || '타센터' : grpCount === 0 ? '미배정' : `${grpCount}그룹`}
                              </span>

                              <div className="person-cm-avatar is-agent">
                                <Headphones size={18} />
                              </div>

                              <div className="ag-tile-name">{p.displayName}</div>
                              <div className="ag-tile-sub mono">{subLabel || '-'}</div>
                              {p.agentLogin ? (
                                <div className="ag-tile-login mono">{p.agentLogin}</div>
                              ) : (
                                <div className="ag-tile-login is-missing">Login 없음</div>
                              )}
                            </div>
                          );
                        })}

                        {rightNonAgents.map((p) => (
                          <div
                            key={p.dbid}
                            className="ag-pool-tile is-disabled"
                            title="Agent 계정이 아니므로 Agent Group에 배정할 수 없습니다."
                          >
                            <span className="ag-tile-badge is-disabled">Non-Agent</span>
                            <div className="person-cm-avatar is-general">
                              <User size={18} />
                            </div>
                            <div className="ag-tile-name">{p.displayName}</div>
                            <div className="ag-tile-sub mono">{p.employeeId || p.userName || '-'}</div>
                            <div className="ag-tile-login is-missing">배정 불가</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </section>
            </div>

            {/* Bottom Progressive-Disclosure Draft Save Bar (A안) */}
            {dirtyTotals.groups > 0 ? (
              <div className="ag-global-save-bar">
                <div className="ag-global-save-info">
                  <strong style={{ fontSize: 13 }}>미저장 변경사항</strong>
                  <span className="pill neutral mono">그룹 {dirtyTotals.groups}개</span>
                  {dirtyTotals.added > 0 && <span className="pill ok mono">+{dirtyTotals.added}명 추가</span>}
                  {dirtyTotals.removed > 0 && <span className="pill err mono">-{dirtyTotals.removed}명 해제</span>}
                  <div className="ag-dirty-chips">
                    {dirtyGroups.slice(0, 5).map((g) => (
                      <button
                        key={g.dbid}
                        type="button"
                        className="ag-dirty-chip-btn"
                        onClick={() => {
                          setEditingGroupDbid(g.dbid);
                          setModalSearch('');
                        }}
                        title="클릭하여 변경된 그룹 멤버 확인/편집"
                      >
                        {g.name}
                      </button>
                    ))}
                    {dirtyGroups.length > 5 && (
                      <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>외 {dirtyGroups.length - 5}개</span>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                  {saveProgress && (
                    <span className="mono" style={{ fontSize: 12, color: 'var(--muted)' }}>
                      ({saveProgress.done}/{saveProgress.total})
                    </span>
                  )}
                  <button
                    type="button"
                    className="btn sm"
                    disabled={savingAll || savingGroupDbid !== null}
                    onClick={handleRevertAll}
                  >
                    <RotateCcw size={12} /> 전체 되돌리기
                  </button>
                  <button
                    type="button"
                    className="btn sm primary"
                    disabled={savingAll || savingGroupDbid !== null}
                    onClick={handleSaveAllDirty}
                  >
                    {savingAll ? (
                      <>
                        <Loader2 size={12} className="spin" /> 저장 중...
                      </>
                    ) : (
                      <>
                        <Save size={12} /> 변경사항 전체 저장
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              lastSavedSummary && (
                <div className="ag-global-done-bar">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13 }}>
                    <CheckCircle2 size={16} />
                    <span>{lastSavedSummary}</span>
                  </div>
                  <button type="button" className="btn xs" onClick={() => setLastSavedSummary(null)}>
                    확인
                  </button>
                </div>
              )
            )}
          </>
        )}
      </div>

      {/* ==================== MODAL: Click Group Card -> Member Edit + Right-Click & Trash Dropzone ==================== */}
      {editingGroup && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeModal();
          }}
        >
          <div
            className="modal-card ag-edit-modal"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <Layers size={15} style={{ color: 'var(--primary)', flexShrink: 0 }} />
                <strong style={{ fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {editingGroup.name}
                </strong>
                {editingGroup.state === 'CFGDisabled' && <span className="pill warn">비활성</span>}
                {editingGroup.virtualGroup && <span className="pill">가상 그룹 (조회 전용)</span>}
                {(() => {
                  const orig = new Set(editingGroup.memberPersonDbids);
                  const cur = getDraftSet(editingGroup);
                  const addCnt = Array.from(cur).filter((id) => !orig.has(id)).length;
                  const remCnt = Array.from(orig).filter((id) => !cur.has(id)).length;
                  return (
                    <>
                      <span className="pill ok mono">{cur.size}명</span>
                      {!editingGroup.virtualGroup && addCnt > 0 && (
                        <span className="pill ok mono">+{addCnt}</span>
                      )}
                      {!editingGroup.virtualGroup && remCnt > 0 && (
                        <span className="pill err mono">-{remCnt}</span>
                      )}
                    </>
                  );
                })()}
              </div>

              <button type="button" className="btn xs" onClick={closeModal} title="닫기 (Esc)">
                <X size={13} />
              </button>
            </div>

            {/* Modal Sub-Toolbar */}
            <div className="ag-edit-modal-toolbar">
              <div style={{ position: 'relative', flex: 1, minWidth: 180 }}>
                <Search size={12} style={{ position: 'absolute', left: 9, top: 9, color: 'var(--muted)' }} />
                <input
                  className="input sm"
                  style={{ paddingLeft: 27, width: '100%' }}
                  value={modalSearch}
                  onChange={(e) => setModalSearch(e.target.value)}
                  placeholder="그룹 소속 상담사 검색..."
                />
              </div>

              {!editingGroup.virtualGroup && (
                <div className="ag-edit-guide">
                  우클릭: 즉시 해제 · 드래그: 하단 휴지통으로 제거 · 해제 예정 클릭: 복구
                </div>
              )}
            </div>

            {/* Modal Body + Anchored Trash Dropzone Overlay */}
            <div className="ag-modal-body-wrap">
              <div className="modal-body ag-edit-modal-body">
                {modalItems.length === 0 ? (
                  <div className="ag-empty-note" style={{ marginTop: 24 }}>
                    {modalSearch
                      ? '검색 조건에 일치하는 멤버가 없습니다.'
                      : '이 Agent Group에 배정된 상담사가 없습니다.'}
                  </div>
                ) : (
                  <div className="ag-modal-member-grid">
                    {modalItems.map(({ person, status }) => {
                      const canDragRemove = !editingGroup.virtualGroup && status !== 'removed';
                      const subLabel =
                        person.employeeId && person.employeeId !== person.displayName
                          ? person.employeeId
                          : person.userName;

                      return (
                        <div
                          key={person.dbid}
                          draggable={canDragRemove}
                          className={`ag-modal-member-tile is-${status}${
                            draggingModalMemberDbid === person.dbid ? ' is-dragging' : ''
                          }`}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            if (editingGroup.virtualGroup || status === 'removed') return;
                            handleUnassignPerson(editingGroup, person.dbid);
                          }}
                          onClick={() => {
                            if (editingGroup.virtualGroup) return;
                            if (status === 'removed') {
                              handleAssignPerson(editingGroup, person.dbid);
                            }
                          }}
                          onDragStart={(e) => handleModalMemberDragStart(e, person)}
                          onDragEnd={handleModalMemberDragEnd}
                          title={
                            editingGroup.virtualGroup
                              ? '가상 그룹 멤버 (조회 전용)'
                              : status === 'removed'
                              ? '클릭하여 해제 예정 취소 (복구)'
                              : '우클릭하거나 하단 휴지통으로 드래그하여 그룹에서 제거'
                          }
                        >
                          {!editingGroup.virtualGroup && status !== 'removed' && (
                            <button
                              type="button"
                              className="ag-modal-tile-remove"
                              draggable={false}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleUnassignPerson(editingGroup, person.dbid);
                              }}
                              title="이 그룹에서 제거"
                            >
                              <X size={11} />
                            </button>
                          )}

                          {status === 'added' && <span className="ag-modal-status-pill is-added">+추가</span>}
                          {status === 'removed' && (
                            <span className="ag-modal-status-pill is-removed">해제 예정 · 복구</span>
                          )}

                          <div className={`person-cm-avatar ${status === 'removed' ? 'is-general' : 'is-agent'}`}>
                            <Headphones size={17} />
                          </div>

                          <div className="ag-tile-name">{person.displayName}</div>
                          <div className="ag-tile-sub mono">{subLabel || '-'}</div>
                          {person.agentLogin ? (
                            <div className="ag-tile-login mono">{person.agentLogin}</div>
                          ) : (
                            <div className="ag-tile-login is-missing">Login 없음</div>
                          )}
                          {person.crossCenter && (
                            <span className="chip" style={{ fontSize: 10, padding: '1px 6px' }}>
                              {person.customerName || '타센터'}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Dynamic Trash Dropzone shown only while dragging a member icon inside the modal */}
              {draggingModalMemberDbid !== null && !editingGroup.virtualGroup && (
                <div
                  className={`ag-trash-dropzone${isOverTrash ? ' is-over' : ''}`}
                  onDragEnter={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    setIsOverTrash(true);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (!isOverTrash) setIsOverTrash(true);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setIsOverTrash(false);
                    }
                  }}
                  onDrop={handleTrashDrop}
                >
                  <Trash2 size={20} />
                  <span>
                    {isOverTrash
                      ? `놓으면 '${editingGroup.name}'에서 제거됩니다`
                      : `여기로 드래그하여 '${editingGroup.name}'에서 제거`}
                  </span>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="modal-footer">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {!editingGroup.virtualGroup && getDraftSet(editingGroup).size > 0 && (
                  <button
                    type="button"
                    className="btn sm"
                    disabled={savingGroupDbid === editingGroup.dbid || savingAll}
                    onClick={() => handleClearGroup(editingGroup)}
                  >
                    <Trash2 size={12} /> 모두 해제
                  </button>
                )}
                {!editingGroup.virtualGroup && draftByGroup[editingGroup.dbid] !== undefined && (
                  <button
                    type="button"
                    className="btn sm"
                    disabled={savingGroupDbid === editingGroup.dbid || savingAll}
                    onClick={() => handleRevertGroup(editingGroup)}
                  >
                    <RotateCcw size={12} /> 이 그룹 되돌리기
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button type="button" className="btn sm" onClick={closeModal}>
                  닫기
                </button>
                {!editingGroup.virtualGroup && draftByGroup[editingGroup.dbid] !== undefined && (
                  <button
                    type="button"
                    className="btn sm primary"
                    disabled={savingGroupDbid === editingGroup.dbid || savingAll}
                    onClick={() => handleSaveSingleGroup(editingGroup)}
                  >
                    {savingGroupDbid === editingGroup.dbid ? (
                      <>
                        <Loader2 size={12} className="spin" /> 저장 중...
                      </>
                    ) : (
                      <>
                        <Save size={12} /> 이 그룹 바로 저장
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function setCustomDragBadge(e: React.DragEvent, label: string, variant: 'assign' | 'remove') {
  const badge = document.createElement('div');
  badge.className = `ag-drag-ghost-pill is-${variant}`;
  badge.textContent = label;
  document.body.appendChild(badge);
  e.dataTransfer.setDragImage(badge, 18, 18);
  window.setTimeout(() => {
    if (badge.parentNode) badge.parentNode.removeChild(badge);
  }, 0);
}

function matchesPersonQuery(p: AgentGroupPersonItem, q: string): boolean {
  return (
    p.displayName.toLowerCase().includes(q) ||
    p.employeeId.toLowerCase().includes(q) ||
    p.userName.toLowerCase().includes(q) ||
    p.agentLogin.toLowerCase().includes(q) ||
    (p.customerName || '').toLowerCase().includes(q)
  );
}

function fallbackPerson(dbid: number): AgentGroupPersonItem {
  return {
    dbid,
    employeeId: '',
    userName: `DBID#${dbid}`,
    firstName: '',
    lastName: '',
    displayName: `DBID#${dbid}`,
    isAgent: true,
    enabled: true,
    agentLogin: '',
    folderPath: '',
    customerName: '',
    crossCenter: false,
    groupCount: 1,
  };
}

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  FolderOpen,
  Headphones,
  Layers,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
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
  embedded?: boolean;
  controlledCenterName?: string;
  refreshNonce?: number;
  personMutatedNonce?: number;
  onReturnToCenter?: () => void;
  onSummaryChange?: (summary: { groups: number; agents: number } | null) => void;
  onBusyChange?: (busy: boolean) => void;
  onDirtyCountChange?: (count: number) => void;
}

interface MarqueeRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const MAX_CARD_CHIPS = 8;

export const AgentGroupPage: React.FC<Props> = ({
  customers,
  embedded = false,
  controlledCenterName,
  refreshNonce,
  personMutatedNonce,
  onReturnToCenter,
  onSummaryChange,
  onBusyChange,
  onDirtyCountChange,
}) => {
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

  // Left pane (Groups) filter
  const [onlyDirtyGroups, setOnlyDirtyGroups] = useState(false);

  // Right pane (Persons) filters & selection
  const [onlyUnassigned, setOnlyUnassigned] = useState(false);
  const [includeOtherCenters, setIncludeOtherCenters] = useState(false);
  const [selectedPoolDbids, setSelectedPoolDbids] = useState<Record<number, boolean>>({});
  const [poolMarqueeRect, setPoolMarqueeRect] = useState<MarqueeRect | null>(null);

  const poolScrollRef = useRef<HTMLDivElement>(null);
  const poolMarqueeCleanupRef = useRef<(() => void) | null>(null);
  const lastPoolMarqueeEndedAtRef = useRef<number>(0);

  // Pool -> Group Drag & Drop state
  const [draggingAssignDbids, setDraggingAssignDbids] = useState<number[]>([]);
  const draggingAssignRef = useRef<number[]>([]);
  const [dragOverGroupDbid, setDragOverGroupDbid] = useState<number | null>(null);

  // Modal editor (click group card to inspect/edit members with marquee/Ctrl+click/right-click/trash)
  const [editingGroupDbid, setEditingGroupDbid] = useState<number | null>(null);
  const [selectedModalDbids, setSelectedModalDbids] = useState<Record<number, boolean>>({});
  const [modalMarqueeRect, setModalMarqueeRect] = useState<MarqueeRect | null>(null);
  const modalScrollRef = useRef<HTMLDivElement>(null);
  const modalMarqueeCleanupRef = useRef<(() => void) | null>(null);
  const lastModalMarqueeEndedAtRef = useRef<number>(0);

  const [draggingModalMemberDbids, setDraggingModalMemberDbids] = useState<number[]>([]);
  const draggingModalDbidsRef = useRef<number[]>([]);
  const [isOverTrash, setIsOverTrash] = useState(false);

  // Auto-select when user only has access to 1 center (standalone) or sync from parent (embedded)
  useEffect(() => {
    if (embedded) {
      setSelectedCenter(controlledCenterName || '');
      return;
    }
    if (!selectedCenter && allowedCustomers.length === 1) {
      setSelectedCenter(allowedCustomers[0].name);
    } else if (
      selectedCenter &&
      allowedCustomers.length > 0 &&
      !allowedCustomers.some((c) => c.name === selectedCenter)
    ) {
      setSelectedCenter(allowedCustomers[0].name);
    }
  }, [embedded, controlledCenterName, allowedCustomers, selectedCenter]);

  useEffect(() => {
    return () => {
      poolMarqueeCleanupRef.current?.();
      modalMarqueeCleanupRef.current?.();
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
    poolMarqueeCleanupRef.current?.();
    modalMarqueeCleanupRef.current?.();
    setDraftByGroup({});
    setLastSavedSummary(null);
    setOnlyDirtyGroups(false);
    setOnlyUnassigned(false);
    setIncludeOtherCenters(false);
    setSelectedPoolDbids({});
    setEditingGroupDbid(null);
    setSelectedModalDbids({});
    setDraggingAssignDbids([]);
    draggingAssignRef.current = [];
    setDragOverGroupDbid(null);
    setDraggingModalMemberDbids([]);
    draggingModalDbidsRef.current = [];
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
    if (!onlyDirtyGroups) return workspace.groups;
    return workspace.groups.filter((g) => draftByGroup[g.dbid] !== undefined);
  }, [workspace, onlyDirtyGroups, draftByGroup]);

  const rightAssignable = useMemo(() => {
    const assignable: AgentGroupPersonItem[] = [];
    if (!workspace) return assignable;

    for (const p of workspace.centerPersons) {
      if (!p.isAgent) continue;
      const cnt = effectiveGroupCountMap.get(p.dbid) ?? p.groupCount;
      if (onlyUnassigned && cnt > 0) continue;
      assignable.push(p);
    }

    if (includeOtherCenters && workspace.canIncludeOtherCenters) {
      for (const p of workspace.otherCenterAgents) {
        const cnt = effectiveGroupCountMap.get(p.dbid) ?? p.groupCount;
        if (onlyUnassigned && cnt > 0) continue;
        assignable.push(p);
      }
    }
    return assignable;
  }, [workspace, onlyUnassigned, includeOtherCenters, effectiveGroupCountMap]);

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

  const selectedModalList = useMemo(() => {
    if (!editingGroup) return [];
    const curSet = getDraftSet(editingGroup);
    return Object.entries(selectedModalDbids)
      .filter(([, checked]) => checked)
      .map(([k]) => Number(k))
      .filter((id) => curSet.has(id));
  }, [selectedModalDbids, editingGroup, getDraftSet]);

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

  const handleUnassignMany = (g: AgentGroupItem, dbids: number[]) => {
    if (g.virtualGroup || dbids.length === 0) return;
    const s = getDraftSet(g);
    dbids.forEach((id) => s.delete(id));
    setDraftSet(g, s);
    setSelectedModalDbids((prev) => {
      const next = { ...prev };
      dbids.forEach((id) => delete next[id]);
      return next;
    });
  };

  const handleClearGroup = (g: AgentGroupItem) => {
    if (g.virtualGroup) return;
    setDraftSet(g, new Set());
    setSelectedModalDbids({});
  };

  const handleRevertGroup = (g: AgentGroupItem) => {
    setDraftByGroup((prev) => {
      const next = { ...prev };
      delete next[g.dbid];
      return next;
    });
    setSelectedModalDbids({});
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
    if (embedded && onReturnToCenter) {
      onReturnToCenter();
      return;
    }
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

  const openGroupModal = (g: AgentGroupItem) => {
    modalMarqueeCleanupRef.current?.();
    setEditingGroupDbid(g.dbid);
    setSelectedModalDbids({});
    setModalMarqueeRect(null);
    setDraggingModalMemberDbids([]);
    draggingModalDbidsRef.current = [];
    setIsOverTrash(false);
  };

  const closeModal = () => {
    modalMarqueeCleanupRef.current?.();
    setEditingGroupDbid(null);
    setSelectedModalDbids({});
    setModalMarqueeRect(null);
    setDraggingModalMemberDbids([]);
    draggingModalDbidsRef.current = [];
    setIsOverTrash(false);
  };

  // ==================== Pool Marquee & Drag -> Left Group Card ====================
  const handlePoolPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (rightAssignable.length === 0) return;
    startMarqueeSelection({
      e,
      frameEl: poolScrollRef.current,
      itemAttr: 'data-ag-pool-dbid',
      baseSelected: selectedPoolDbids,
      setSelected: setSelectedPoolDbids,
      setRect: setPoolMarqueeRect,
      cleanupRef: poolMarqueeCleanupRef,
      lastEndedAtRef: lastPoolMarqueeEndedAtRef,
    });
  };

  const handlePoolTileClick = (e: React.MouseEvent, p: AgentGroupPersonItem) => {
    if (!p.isAgent) return;
    if (performance.now() - lastPoolMarqueeEndedAtRef.current < 160) return;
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
        const parsed = JSON.parse(e.dataTransfer.getData('text/plain'));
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

  // ==================== Modal Marquee, Ctrl+Click & Multi-Drag -> Trash Dropzone ====================
  const handleModalPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!editingGroup || editingGroup.virtualGroup) return;
    startMarqueeSelection({
      e,
      frameEl: modalScrollRef.current,
      itemAttr: 'data-ag-modal-dbid',
      baseSelected: selectedModalDbids,
      setSelected: setSelectedModalDbids,
      setRect: setModalMarqueeRect,
      cleanupRef: modalMarqueeCleanupRef,
      lastEndedAtRef: lastModalMarqueeEndedAtRef,
    });
  };

  const handleModalMemberClick = (
    e: React.MouseEvent,
    p: AgentGroupPersonItem,
    status: 'added' | 'normal' | 'removed'
  ) => {
    if (!editingGroup || editingGroup.virtualGroup) return;
    if (performance.now() - lastModalMarqueeEndedAtRef.current < 160) return;
    if (status === 'removed') {
      handleAssignPerson(editingGroup, p.dbid);
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      setSelectedModalDbids((prev) => {
        const next = { ...prev };
        if (next[p.dbid]) delete next[p.dbid];
        else next[p.dbid] = true;
        return next;
      });
    } else {
      setSelectedModalDbids({ [p.dbid]: true });
    }
  };

  const handleModalMemberContextMenu = (
    e: React.MouseEvent,
    p: AgentGroupPersonItem,
    status: 'added' | 'normal' | 'removed'
  ) => {
    e.preventDefault();
    if (!editingGroup || editingGroup.virtualGroup || status === 'removed') return;
    const targets =
      selectedModalDbids[p.dbid] && selectedModalList.length > 0 ? selectedModalList : [p.dbid];
    handleUnassignMany(editingGroup, targets);
  };

  const handleModalMemberDragStart = (e: React.DragEvent, p: AgentGroupPersonItem) => {
    if (!editingGroup || editingGroup.virtualGroup) {
      e.preventDefault();
      return;
    }
    const dbids =
      selectedModalDbids[p.dbid] && selectedModalList.length > 0 ? selectedModalList : [p.dbid];
    draggingModalDbidsRef.current = dbids;
    setDraggingModalMemberDbids(dbids);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', JSON.stringify({ kind: 'remove', dbids }));
    const label = dbids.length > 1 ? `${dbids.length}명 그룹에서 제거` : `${p.displayName} 제거`;
    setCustomDragBadge(e, label, 'remove');
  };

  const handleModalMemberDragEnd = () => {
    draggingModalDbidsRef.current = [];
    setDraggingModalMemberDbids([]);
    setIsOverTrash(false);
  };

  const handleTrashDrop = (e: React.DragEvent) => {
    e.preventDefault();
    let targets = draggingModalDbidsRef.current;
    if (targets.length === 0) {
      try {
        const parsed = JSON.parse(e.dataTransfer.getData('text/plain'));
        if (parsed?.kind === 'remove' && Array.isArray(parsed.dbids)) {
          targets = parsed.dbids;
        }
      } catch {
        // ignore
      }
    }
    if (editingGroup && !editingGroup.virtualGroup && targets.length > 0) {
      handleUnassignMany(editingGroup, targets);
    }
    draggingModalDbidsRef.current = [];
    setDraggingModalMemberDbids([]);
    setIsOverTrash(false);
  };

  // Precompute modal items when open
  const modalItems = useMemo(() => {
    if (!editingGroup) return [];
    const origSet = new Set(editingGroup.memberPersonDbids);
    const curSet = getDraftSet(editingGroup);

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

    return [...added, ...normal, ...removed];
  }, [editingGroup, getDraftSet, personByDbid]);

  const busy = loading || savingAll || savingGroupDbid !== null;

  const prevRefreshNonceRef = useRef(refreshNonce || 0);
  useEffect(() => {
    if (refreshNonce && refreshNonce !== prevRefreshNonceRef.current) {
      prevRefreshNonceRef.current = refreshNonce;
      handleRefreshWorkspace();
    }
  }, [refreshNonce]);

  const prevPersonMutatedNonceRef = useRef(personMutatedNonce || 0);
  useEffect(() => {
    if (personMutatedNonce && personMutatedNonce !== prevPersonMutatedNonceRef.current) {
      prevPersonMutatedNonceRef.current = personMutatedNonce;
      if (selectedCenter && dirtyGroups.length === 0) {
        loadWorkspace(selectedCenter, includeOtherCenters, true);
      }
    }
  }, [personMutatedNonce, selectedCenter, dirtyGroups.length, includeOtherCenters, loadWorkspace]);

  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  useEffect(() => {
    onDirtyCountChange?.(dirtyGroups.length);
  }, [dirtyGroups.length, onDirtyCountChange]);

  useEffect(() => {
    onSummaryChange?.(
      workspace ? { groups: workspace.groups.length, agents: centerAgentCount } : null
    );
  }, [workspace, centerAgentCount, onSummaryChange]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Sub-header (Standalone mode only; embedded mode shares parent sub-header) */}
      {!embedded && (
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
      )}

      {/* Main Content */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          padding: 14,
          gap: 10,
        }}
      >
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
                  &apos;{selectedCenter}&apos; 그룹 · 상담사 조회 중...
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
              {/* ==================== LEFT PANE: 그룹 ==================== */}
              <section className="ag-ws-pane">
                <div className="ag-ws-pane-head is-compact">
                  <div className="ag-ws-pane-title-row">
                    <div className="ag-ws-pane-title">
                      <Layers size={15} style={{ color: 'var(--primary)' }} />
                      <span>그룹</span>
                      <span className="pill neutral mono">{filteredGroups.length}개</span>
                    </div>

                    {dirtyTotals.groups > 0 && (
                      <button
                        type="button"
                        className={`pill ${onlyDirtyGroups ? 'warn' : 'neutral'}`}
                        style={{ cursor: 'pointer', fontWeight: 700 }}
                        onClick={() => setOnlyDirtyGroups((v) => !v)}
                        title="변경된 그룹만 보기"
                      >
                        변경됨 {dirtyTotals.groups}
                      </button>
                    )}
                  </div>
                </div>

                <div className="ag-ws-scroll">
                  <div className="ag-set-grid">
                    {filteredGroups.map((g) => {
                      const origSet = new Set(g.memberPersonDbids);
                      const curSet = getDraftSet(g);
                      const addedIds = Array.from(curSet).filter((id) => !origSet.has(id));
                      const removedIds = Array.from(origSet).filter((id) => !curSet.has(id));
                      const hasChanges = !g.virtualGroup && (addedIds.length > 0 || removedIds.length > 0);
                      const isDropHover = dragOverGroupDbid === g.dbid && draggingAssignDbids.length > 0;
                      const containsSelected = groupsWithSelectedMembers.has(g.dbid);

                      const wouldAddCount =
                        isDropHover && !g.virtualGroup
                          ? draggingAssignDbids.filter((id) => !curSet.has(id)).length
                          : 0;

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
                          onClick={() => openGroupModal(g)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              openGroupModal(g);
                            }
                          }}
                          onDragEnter={(e) => handleGroupCardDragOver(e, g)}
                          onDragOver={(e) => handleGroupCardDragOver(e, g)}
                          onDragLeave={() => {
                            if (dragOverGroupDbid === g.dbid) setDragOverGroupDbid(null);
                          }}
                          onDrop={(e) => handleGroupCardDrop(e, g)}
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

                          {/* Card Set Enclosure Body */}
                          <div className="ag-set-venn">
                            {isDropHover && (
                              <div
                                className={`ag-set-drop-overlay ${
                                  g.virtualGroup ? 'is-blocked' : wouldAddCount > 0 ? 'is-ready' : 'is-noop'
                                }`}
                              >
                                {g.virtualGroup
                                  ? '가상 그룹 · 배정 불가'
                                  : wouldAddCount > 0
                                  ? `+${wouldAddCount}명 배정`
                                  : '이미 소속됨'}
                              </div>
                            )}

                            {curSet.size === 0 ? (
                              <div className="ag-set-empty">
                                {g.virtualGroup ? '배정된 멤버 없음' : '비어 있음'}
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
                                {overflow > 0 && <span className="ag-set-more">외 {overflow}명</span>}
                              </div>
                            )}
                          </div>

                          {/* Card Footer */}
                          <div className="ag-set-card-foot">
                            <span className="ag-set-folder" title={g.folderPath || g.shortFolder}>
                              <FolderOpen size={11} />
                              {g.shortFolder || '기본 폴더'}
                            </span>
                            {removedIds.length > 0 && (
                              <span className="ag-set-removed-hint">-{removedIds.length}명 해제 예정</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>

              {/* ==================== RIGHT PANE: 상담사 ==================== */}
              <section className="ag-ws-pane">
                <div className="ag-ws-pane-head is-compact">
                  <div className="ag-ws-pane-title-row">
                    <div className="ag-ws-pane-title">
                      <Users size={15} style={{ color: 'var(--oxe)' }} />
                      <span>상담사</span>
                      <span className="pill neutral mono">{rightAssignable.length}명</span>
                    </div>

                    <div className="ag-ws-header-controls">
                      {selectedPoolList.length > 0 && (
                        <>
                          <span className="pill ok mono">{selectedPoolList.length}명 선택</span>
                          <button
                            type="button"
                            className="btn xs"
                            onClick={() => setSelectedPoolDbids({})}
                            title="선택 일괄 해제"
                          >
                            <X size={11} /> 해제
                          </button>
                        </>
                      )}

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
                          title="다른 센터 소속 상담사 포함"
                          onClick={() => handleToggleOtherCenters(!includeOtherCenters)}
                        >
                          <span className="prov-switch-track">
                            <span className="prov-switch-thumb" />
                          </span>
                          <span className="prov-switch-label">타 센터 포함</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Scrollable Pool with Pointer Marquee */}
                <div
                  ref={poolScrollRef}
                  className={`ag-pool-scroll${poolMarqueeRect ? ' is-marquee-dragging' : ''}`}
                  onPointerDown={handlePoolPointerDown}
                >
                  <div className="ag-pool-inner">
                    {poolMarqueeRect && <div className="ag-marquee-box" style={poolMarqueeRect} />}

                    {rightAssignable.length === 0 ? (
                      <div className="ag-empty-note" style={{ marginTop: 18 }}>
                        {onlyUnassigned ? '미배정 상담사가 없습니다.' : '표시할 상담사가 없습니다.'}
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
                              className={`ag-pool-tile${isSelected ? ' is-selected' : ''}${
                                isDraggingThis ? ' is-dragging' : ''
                              }`}
                              onClick={(e) => handlePoolTileClick(e, p)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  setSelectedPoolDbids((prev) => ({ ...prev, [p.dbid]: !prev[p.dbid] }));
                                }
                              }}
                              onDragStart={(e) => handlePoolTileDragStart(e, p)}
                              onDragEnd={handlePoolTileDragEnd}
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
                                {p.crossCenter
                                  ? p.customerName || '타센터'
                                  : grpCount === 0
                                  ? '미배정'
                                  : `${grpCount}그룹`}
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
                      </div>
                    )}
                  </div>
                </div>
              </section>
            </div>

            {/* Bottom Progressive-Disclosure Draft Save Bar */}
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
                        onClick={() => openGroupModal(g)}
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

      {/* ==================== MODAL: Group Member Edit (Marquee + Ctrl+Click + Multi-Right-Click / Multi-Drag Trash) ==================== */}
      {editingGroup && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeModal();
          }}
        >
          <div className="modal-card ag-edit-modal" onClick={(e) => e.stopPropagation()}>
            {/* Modal Header */}
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <Layers size={15} style={{ color: 'var(--primary)', flexShrink: 0 }} />
                <strong style={{ fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {editingGroup.name}
                </strong>
                {editingGroup.state === 'CFGDisabled' && <span className="pill warn">비활성</span>}
                {editingGroup.virtualGroup && <span className="pill">가상 그룹</span>}
                {(() => {
                  const orig = new Set(editingGroup.memberPersonDbids);
                  const cur = getDraftSet(editingGroup);
                  const addCnt = Array.from(cur).filter((id) => !orig.has(id)).length;
                  const remCnt = Array.from(orig).filter((id) => !cur.has(id)).length;
                  return (
                    <>
                      <span className="pill ok mono">{cur.size}명</span>
                      {!editingGroup.virtualGroup && addCnt > 0 && <span className="pill ok mono">+{addCnt}</span>}
                      {!editingGroup.virtualGroup && remCnt > 0 && <span className="pill err mono">-{remCnt}</span>}
                    </>
                  );
                })()}
                {!editingGroup.virtualGroup && selectedModalList.length > 0 && (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginLeft: 4 }}>
                    <span className="pill ok mono">{selectedModalList.length}명 선택</span>
                    <button
                      type="button"
                      className="btn xs"
                      onClick={() => handleUnassignMany(editingGroup, selectedModalList)}
                      title="선택한 멤버 일괄 해제"
                    >
                      <Trash2 size={11} /> 선택 제거
                    </button>
                    <button
                      type="button"
                      className="btn xs"
                      onClick={() => setSelectedModalDbids({})}
                      title="선택 해제"
                    >
                      <X size={11} />
                    </button>
                  </div>
                )}
              </div>

              <button type="button" className="btn xs" onClick={closeModal} title="닫기 (Esc)">
                <X size={13} />
              </button>
            </div>

            {/* Modal Body with Marquee + Trash Dropzone Overlay */}
            <div className="ag-modal-body-wrap">
              <div
                ref={modalScrollRef}
                className={`modal-body ag-edit-modal-body${modalMarqueeRect ? ' is-marquee-dragging' : ''}`}
                onPointerDown={handleModalPointerDown}
              >
                <div className="ag-modal-scroll-inner">
                  {modalMarqueeRect && <div className="ag-marquee-box" style={modalMarqueeRect} />}

                  {modalItems.length === 0 ? (
                    <div className="ag-empty-note" style={{ marginTop: 24 }}>
                      이 그룹에 배정된 상담사가 없습니다.
                    </div>
                  ) : (
                    <div className="ag-modal-member-grid">
                      {modalItems.map(({ person, status }) => {
                        const isActive = !editingGroup.virtualGroup && status !== 'removed';
                        const isSelected = isActive && Boolean(selectedModalDbids[person.dbid]);
                        const isDraggingThis = draggingModalMemberDbids.includes(person.dbid);
                        const subLabel =
                          person.employeeId && person.employeeId !== person.displayName
                            ? person.employeeId
                            : person.userName;

                        return (
                          <div
                            key={person.dbid}
                            {...(isActive ? { 'data-ag-modal-dbid': person.dbid } : {})}
                            draggable={isActive}
                            className={`ag-modal-member-tile is-${status}${isSelected ? ' is-selected' : ''}${
                              isDraggingThis ? ' is-dragging' : ''
                            }`}
                            onClick={(e) => handleModalMemberClick(e, person, status)}
                            onContextMenu={(e) => handleModalMemberContextMenu(e, person, status)}
                            onDragStart={(e) => handleModalMemberDragStart(e, person)}
                            onDragEnd={handleModalMemberDragEnd}
                          >
                            {isSelected && (
                              <span className="ag-tile-check">
                                <CheckCircle2 size={14} />
                              </span>
                            )}

                            {isActive && (
                              <button
                                type="button"
                                className="ag-modal-tile-remove"
                                draggable={false}
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleUnassignMany(editingGroup, [person.dbid]);
                                }}
                                title="이 그룹에서 제거"
                              >
                                <X size={11} />
                              </button>
                            )}

                            {status === 'added' && (
                              <span className={`ag-modal-status-pill is-added${isSelected ? ' has-check' : ''}`}>
                                +추가
                              </span>
                            )}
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
              </div>

              {/* Dynamic Trash Dropzone shown only while dragging member icon(s) */}
              {draggingModalMemberDbids.length > 0 && !editingGroup.virtualGroup && (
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
                      ? `놓으면 ${
                          draggingModalMemberDbids.length > 1 ? `${draggingModalMemberDbids.length}명이 ` : ''
                        }'${editingGroup.name}'에서 제거됩니다`
                      : `여기로 드래그하여 ${
                          draggingModalMemberDbids.length > 1 ? `${draggingModalMemberDbids.length}명 ` : ''
                        }'${editingGroup.name}'에서 제거`}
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

function startMarqueeSelection({
  e,
  frameEl,
  itemAttr,
  baseSelected,
  setSelected,
  setRect,
  cleanupRef,
  lastEndedAtRef,
}: {
  e: React.PointerEvent<HTMLDivElement>;
  frameEl: HTMLDivElement | null;
  itemAttr: string;
  baseSelected: Record<number, boolean>;
  setSelected: React.Dispatch<React.SetStateAction<Record<number, boolean>>>;
  setRect: React.Dispatch<React.SetStateAction<MarqueeRect | null>>;
  cleanupRef: React.MutableRefObject<(() => void) | null>;
  lastEndedAtRef: React.MutableRefObject<number>;
}) {
  if (e.button !== 0 || !frameEl) return;
  const frameRect = frameEl.getBoundingClientRect();
  if (e.clientX - frameRect.left > frameEl.clientWidth || e.clientY - frameRect.top > frameEl.clientHeight) {
    return;
  }

  const target = e.target as HTMLElement | null;
  if (target?.closest(`[${itemAttr}], button, input, label, a`)) {
    return;
  }

  const toContentPos = (clientX: number, clientY: number) => ({
    x: Math.max(0, Math.min(frameEl.scrollWidth, clientX - frameRect.left + frameEl.scrollLeft)),
    y: Math.max(0, Math.min(frameEl.scrollHeight, clientY - frameRect.top + frameEl.scrollTop)),
  });

  const start = toContentPos(e.clientX, e.clientY);
  const additive = e.ctrlKey || e.metaKey || e.shiftKey;
  const baseSel = additive ? { ...baseSelected } : {};
  let active = false;

  const onMove = (ev: PointerEvent) => {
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
    setRect(box);

    const boxRight = box.left + box.width;
    const boxBottom = box.top + box.height;
    const nextSel: Record<number, boolean> = { ...baseSel };

    const curFrameRect = frameEl.getBoundingClientRect();
    frameEl.querySelectorAll<HTMLElement>(`[${itemAttr}]`).forEach((itemEl) => {
      const raw = itemEl.getAttribute(itemAttr);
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
    setSelected(nextSel);
  };

  const cleanup = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
    cleanupRef.current = null;
    setRect(null);
  };

  const onPointerUp = () => {
    cleanup();
    if (active) {
      lastEndedAtRef.current = performance.now();
    } else if (!additive) {
      setSelected({});
    }
  };

  const onPointerCancel = () => {
    cleanup();
  };

  cleanupRef.current?.();
  cleanupRef.current = cleanup;
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerCancel);
}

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

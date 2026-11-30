import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  UserCheck,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import {
  AgentGroupItem,
  AgentGroupPersonItem,
  AgentGroupWorkspaceResponse,
  CustomerDto,
} from '../types/portal';

interface Props {
  customers: CustomerDto[];
}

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
  const [centerSearch, setCenterSearch] = useState<string>('');
  const [workspace, setWorkspace] = useState<AgentGroupWorkspaceResponse | null>(null);
  const [loading, setLoading] = useState(false);

  // Accordion & inline interaction state (Progressive Disclosure)
  const [expandedGroups, setExpandedGroups] = useState<Record<number, boolean>>({});
  const [groupFilter, setGroupFilter] = useState('');
  const [memberSearchByGroup, setMemberSearchByGroup] = useState<Record<number, string>>({});
  const [poolSearchByGroup, setPoolSearchByGroup] = useState<Record<number, string>>({});
  const [onlyUnassignedByGroup, setOnlyUnassignedByGroup] = useState<Record<number, boolean>>({});
  const [includeOtherCenters, setIncludeOtherCenters] = useState(false);

  // Draft target DBIDs per group DBID (only populated when modified)
  const [draftByGroup, setDraftByGroup] = useState<Record<number, number[]>>({});
  const [savingGroupDbid, setSavingGroupDbid] = useState<number | null>(null);
  const [lastSavedByGroup, setLastSavedByGroup] = useState<Record<number, string>>({});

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

  // Reload whenever selectedCenter changes (reset transient drafts/expansions)
  useEffect(() => {
    setExpandedGroups({});
    setDraftByGroup({});
    setLastSavedByGroup({});
    setGroupFilter('');
    setMemberSearchByGroup({});
    setPoolSearchByGroup({});
    setOnlyUnassignedByGroup({});
    setIncludeOtherCenters(false);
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

  // Person lookup map across center persons, existing cross-center group members, and loaded other-center agents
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

  const filteredCenterChoices = useMemo(() => {
    const q = centerSearch.trim().toLowerCase();
    if (!q) return allowedCustomers;
    return allowedCustomers.filter(
      (c) => c.name.toLowerCase().includes(q) || (c.floor || '').toLowerCase().includes(q)
    );
  }, [allowedCustomers, centerSearch]);

  const filteredGroups = useMemo(() => {
    if (!workspace) return [];
    const q = groupFilter.trim().toLowerCase();
    if (!q) return workspace.groups;
    return workspace.groups.filter(
      (g) => g.name.toLowerCase().includes(q) || (g.shortFolder || '').toLowerCase().includes(q)
    );
  }, [workspace, groupFilter]);

  const getDraftSet = (g: AgentGroupItem): Set<number> => {
    const draft = draftByGroup[g.dbid];
    return new Set(draft !== undefined ? draft : g.memberPersonDbids);
  };

  const setDraftSet = (g: AgentGroupItem, nextSet: Set<number>) => {
    setLastSavedByGroup((prev) => {
      if (!prev[g.dbid]) return prev;
      const next = { ...prev };
      delete next[g.dbid];
      return next;
    });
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

  const toggleGroupExpand = (g: AgentGroupItem) => {
    if (g.virtualGroup) return;
    const willCollapse = Boolean(expandedGroups[g.dbid]);
    setExpandedGroups((prev) => ({ ...prev, [g.dbid]: !prev[g.dbid] }));
    if (willCollapse) {
      setLastSavedByGroup((prev) => {
        if (!prev[g.dbid]) return prev;
        const next = { ...prev };
        delete next[g.dbid];
        return next;
      });
    }
  };

  const handleAssignPerson = (g: AgentGroupItem, personDbid: number) => {
    const s = getDraftSet(g);
    s.add(personDbid);
    setDraftSet(g, s);
  };

  const handleUnassignPerson = (g: AgentGroupItem, personDbid: number) => {
    const s = getDraftSet(g);
    s.delete(personDbid);
    setDraftSet(g, s);
  };

  const handleAssignAllFiltered = (g: AgentGroupItem, persons: AgentGroupPersonItem[]) => {
    const s = getDraftSet(g);
    persons.forEach((p) => {
      if (p.isAgent) s.add(p.dbid);
    });
    setDraftSet(g, s);
  };

  const handleClearGroup = (g: AgentGroupItem) => {
    setDraftSet(g, new Set());
  };

  const handleRevertGroup = (g: AgentGroupItem) => {
    setDraftByGroup((prev) => {
      const next = { ...prev };
      delete next[g.dbid];
      return next;
    });
  };

  const handleSaveGroup = async (g: AgentGroupItem) => {
    if (!workspace) return;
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
      const sumParts: string[] = [];
      if (addPersonDbids.length > 0) sumParts.push(`+${addPersonDbids.length}명 추가`);
      if (removePersonDbids.length > 0) sumParts.push(`-${removePersonDbids.length}명 해제`);
      setLastSavedByGroup((prev) => ({ ...prev, [g.dbid]: sumParts.join(' · ') || '반영 완료' }));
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

  const centerAgentCount = useMemo(
    () => (workspace ? workspace.centerPersons.filter((p) => p.isAgent).length : 0),
    [workspace]
  );

  const anyExpanded = useMemo(() => Object.values(expandedGroups).some(Boolean), [expandedGroups]);

  const handleReturnToCenterPicker = () => {
    setCenterSearch('');
    if (allowedCustomers.length !== 1) {
      setSelectedCenter('');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Clean Single Sub-Header */}
      <div className="sub-header">
        <div className="block-title-group">
          <span className="block-accent" />
          <span className="block-title">Agent Group 배정</span>

          {selectedCenter && (
            <>
              <select
                className="select sm"
                style={{ width: 220 }}
                value={selectedCenter}
                onChange={(e) => setSelectedCenter(e.target.value)}
                disabled={allowedCustomers.length <= 1 && Boolean(selectedCenter)}
              >
                {allowedCustomers.length !== 1 && <option value="">-- 센터 선택 --</option>}
                {allowedCustomers.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name} {c.floor ? `(${c.floor})` : ''}
                  </option>
                ))}
              </select>

              {workspace && (
                <span className="block-subtitle" style={{ marginLeft: 4 }}>
                  그룹 {workspace.groups.length}개 · 상담사 {centerAgentCount}명
                </span>
              )}
            </>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {workspace && workspace.groups.length > 4 && (
            <div style={{ position: 'relative', width: 200 }}>
              <Search size={12} style={{ position: 'absolute', left: 8, top: 8, color: 'var(--muted)' }} />
              <input
                className="input sm"
                style={{ paddingLeft: 26 }}
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value)}
                placeholder="Agent Group 검색..."
              />
            </div>
          )}

          {selectedCenter && (
            <button
              type="button"
              className="btn sm"
              disabled={loading}
              onClick={() => loadWorkspace(selectedCenter, includeOtherCenters, true)}
              title="Config Server 최신 정보 다시 불러오기"
            >
              <RefreshCw size={12} className={loading ? 'spin' : undefined} /> 새로고침
            </button>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 14 }}>
        {!selectedCenter ? (
          /* Level 1: Minimal Center Selector View */
          <div className="card prov-center-card">
            <div className="block-header" style={{ marginBottom: 12 }}>
              <div className="block-title-group">
                <Building2 size={16} style={{ color: 'var(--primary)' }} />
                <span className="block-title">센터를 선택해 상담사를 배정하세요</span>
              </div>
              <span className="block-subtitle">{allowedCustomers.length}개 센터</span>
            </div>

            <div style={{ position: 'relative', marginBottom: 14 }}>
              <Search size={14} style={{ position: 'absolute', left: 11, top: 9, color: 'var(--muted)' }} />
              <input
                className="input"
                style={{ paddingLeft: 32 }}
                value={centerSearch}
                onChange={(e) => setCenterSearch(e.target.value)}
                placeholder="센터명 또는 층/위치 검색 (예: GS네트웍스, LGEIT, 25층)..."
                autoFocus
              />
            </div>

            {filteredCenterChoices.length === 0 ? (
              <div style={{ padding: 28, textAlign: 'center', color: 'var(--muted)', fontSize: 12.5 }}>
                일치하는 센터가 없습니다.
              </div>
            ) : (
              <div className="ag-center-picker-grid">
                {filteredCenterChoices.map((c) => (
                  <button
                    key={c.name}
                    type="button"
                    className="ag-center-pick-btn"
                    onClick={() => setSelectedCenter(c.name)}
                  >
                    <span className="ag-center-pick-name">{c.name}</span>
                    {c.floor && <span className="ag-center-pick-floor">{c.floor}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : loading && !workspace ? (
          <div style={{ paddingTop: 32 }}>
            <div className="prov-busy-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                <Loader2 size={17} className="spin" style={{ color: 'var(--primary)' }} />
                <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text)' }}>
                  Config Server에서 &apos;{selectedCenter}&apos; Agent Group · Person 조회 중...
                </span>
              </div>
              <div className="prov-busy-progress-track">
                <div className="prov-busy-progress-bar" />
              </div>
            </div>
          </div>
        ) : workspace && workspace.groups.length === 0 ? (
          <>
            <div className="card prov-step-card" style={{ marginTop: 24, textAlign: 'center', padding: 28 }}>
              <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>
                &apos;{workspace.customer}&apos; 센터에 매핑된 Agent Group이 없습니다.
              </div>
              <div style={{ color: 'var(--muted)', fontSize: 12.5 }}>
                Genesys Configuration Manager (`Agent Groups`) 폴더 구성 또는 센터명을 확인해 주세요.
              </div>
            </div>
            {allowedCustomers.length > 1 && (
              <div className="prov-home-action-row">
                <button
                  type="button"
                  className="btn primary prov-home-btn"
                  onClick={handleReturnToCenterPicker}
                >
                  <RotateCcw size={13} /> 처음으로
                </button>
              </div>
            )}
          </>
        ) : (
          /* Level 2 & 3: Progressive Disclosure Accordion List */
          <>
            <div className={`ag-accordion-stack${anyExpanded ? ' has-expanded' : ''}`}>
              {!anyExpanded && filteredGroups.some((g) => !g.virtualGroup) && (
                <div className="ag-guide-hint">
                  <span>아래 Agent Group 중 배정할 그룹을 클릭해 펼친 뒤 상담사를 추가·해제하세요.</span>
                </div>
              )}
              {filteredGroups.map((g) => {
              const isExpanded = !g.virtualGroup && Boolean(expandedGroups[g.dbid]);
              const origSet = new Set(g.memberPersonDbids);
              const curSet = getDraftSet(g);
              const addedIds = Array.from(curSet).filter((id) => !origSet.has(id));
              const removedIds = Array.from(origSet).filter((id) => !curSet.has(id));
              const hasChanges = addedIds.length > 0 || removedIds.length > 0;
              const isSaving = savingGroupDbid === g.dbid;

              const memQuery = (memberSearchByGroup[g.dbid] || '').trim().toLowerCase();
              const poolQuery = (poolSearchByGroup[g.dbid] || '').trim().toLowerCase();
              const onlyUnassigned = Boolean(onlyUnassignedByGroup[g.dbid]);

              // Build left list entries: +added (green), existing normal, -removed (strikethrough)
              const leftRows: { person: AgentGroupPersonItem; status: 'added' | 'normal' | 'removed' }[] = [];
              if (isExpanded) {
                const addItems: { person: AgentGroupPersonItem; status: 'added' }[] = [];
                const normItems: { person: AgentGroupPersonItem; status: 'normal' }[] = [];
                const remItems: { person: AgentGroupPersonItem; status: 'removed' }[] = [];

                curSet.forEach((id) => {
                  const p = personByDbid.get(id) || fallbackPerson(id);
                  if (origSet.has(id)) normItems.push({ person: p, status: 'normal' });
                  else addItems.push({ person: p, status: 'added' });
                });
                removedIds.forEach((id) => {
                  remItems.push({ person: personByDbid.get(id) || fallbackPerson(id), status: 'removed' });
                });

                normItems.sort((a, b) => a.person.displayName.localeCompare(b.person.displayName, 'ko'));
                addItems.sort((a, b) => a.person.displayName.localeCompare(b.person.displayName, 'ko'));
                remItems.sort((a, b) => a.person.displayName.localeCompare(b.person.displayName, 'ko'));

                const combined = [...addItems, ...normItems, ...remItems];
                for (const item of combined) {
                  if (!memQuery || matchesPersonQuery(item.person, memQuery)) {
                    leftRows.push(item);
                  }
                }
              }

              // Build right pool: center agents not in curSet (+ optional cross-center agents when permitted)
              const rightAssignable: AgentGroupPersonItem[] = [];
              const rightNonAgents: AgentGroupPersonItem[] = [];
              if (isExpanded && workspace) {
                for (const p of workspace.centerPersons) {
                  if (curSet.has(p.dbid)) continue;
                  if (poolQuery && !matchesPersonQuery(p, poolQuery)) continue;
                  if (p.isAgent) {
                    if (onlyUnassigned && p.groupCount > 0) continue;
                    rightAssignable.push(p);
                  } else if (poolQuery) {
                    rightNonAgents.push(p);
                  }
                }

                if (includeOtherCenters && workspace.canIncludeOtherCenters) {
                  for (const p of workspace.otherCenterAgents) {
                    if (curSet.has(p.dbid)) continue;
                    if (onlyUnassigned && p.groupCount > 0) continue;
                    if (poolQuery && !matchesPersonQuery(p, poolQuery)) continue;
                    rightAssignable.push(p);
                  }
                }
              }

              // Preview names for collapsed bar
              const previewMembers = Array.from(curSet)
                .slice(0, 6)
                .map((id) => personByDbid.get(id)?.displayName || `#${id}`);
              const previewOverflow = Math.max(0, curSet.size - previewMembers.length);

              return (
                <div
                  key={g.dbid}
                  className={`card ag-card ${isExpanded ? 'is-expanded' : ''} ${g.virtualGroup ? 'is-virtual' : ''} ${hasChanges ? 'is-dirty' : ''}`}
                >
                  {/* Accordion Header */}
                  <div
                    className="ag-card-header"
                    onClick={() => toggleGroupExpand(g)}
                    title={
                      g.virtualGroup
                        ? `가상 그룹(${g.virtualReason || 'VGSL 규칙'})은 정적 상담사 배정을 지원하지 않습니다.`
                        : isExpanded
                        ? '클릭하여 접기'
                        : '클릭하여 펼쳐서 상담사 배정'
                    }
                  >
                    <div className="ag-card-head-left">
                      <span className="ag-chevron">
                        {g.virtualGroup ? (
                          <Lock size={14} style={{ color: 'var(--muted)' }} />
                        ) : isExpanded ? (
                          <ChevronDown size={15} />
                        ) : (
                          <ChevronRight size={15} />
                        )}
                      </span>
                      <span className="ag-group-name">{g.name}</span>
                      {g.shortFolder && <span className="chip">{g.shortFolder}</span>}
                      {g.state === 'CFGDisabled' && <span className="pill warn">비활성</span>}
                      {g.virtualGroup && (
                        <span className="pill" title={g.virtualReason}>
                          가상 그룹 · 규칙 기반(배정 불가)
                        </span>
                      )}
                    </div>

                    {!isExpanded && !g.virtualGroup && (
                      <div className="ag-preview-strip">
                        {curSet.size === 0 ? (
                          <span className="ag-preview-empty">배정된 상담사 없음 · 클릭하여 배정</span>
                        ) : (
                          <>
                            {previewMembers.map((nm, idx) => (
                              <span key={idx} className="ag-mini-chip">
                                {nm}
                              </span>
                            ))}
                            {previewOverflow > 0 && (
                              <span className="ag-preview-more">외 {previewOverflow}명</span>
                            )}
                          </>
                        )}
                      </div>
                    )}

                    <div className="ag-card-head-right">
                      {hasChanges && (
                        <span className="pill warn mono">
                          {addedIds.length > 0 ? `+${addedIds.length}` : ''}
                          {addedIds.length > 0 && removedIds.length > 0 ? ' / ' : ''}
                          {removedIds.length > 0 ? `-${removedIds.length}` : ''}
                        </span>
                      )}
                      {!g.virtualGroup && (
                        <span className={`pill mono ${curSet.size > 0 ? 'ok' : ''}`}>
                          {hasChanges ? `${origSet.size} → ${curSet.size}명` : `${curSet.size}명`}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Level 3: Expanded Inline Assignment Body */}
                  {isExpanded && (
                    <div className="ag-card-body">
                      <div className="ag-split-grid">
                        {/* Left: Currently Assigned Shortcuts */}
                        <div className="ag-pane">
                          <div className="ag-pane-head">
                            <span className="ag-pane-title">
                              <UserCheck size={13} style={{ color: 'var(--oxe)' }} />
                              배정된 상담사 (Shortcut · {curSet.size}명)
                            </span>
                            {curSet.size > 0 && (
                              <button
                                type="button"
                                className="btn xs"
                                onClick={() => handleClearGroup(g)}
                                title="이 그룹의 모든 배정 해제 (저장 시 반영)"
                              >
                                <UserMinus size={11} /> 모두 해제
                              </button>
                            )}
                          </div>

                          {(curSet.size + removedIds.length > 8 || memQuery) && (
                            <div style={{ position: 'relative' }}>
                              <Search size={12} style={{ position: 'absolute', left: 8, top: 8, color: 'var(--muted)' }} />
                              <input
                                className="input sm"
                                style={{ paddingLeft: 26 }}
                                value={memberSearchByGroup[g.dbid] || ''}
                                onChange={(e) =>
                                  setMemberSearchByGroup((p) => ({ ...p, [g.dbid]: e.target.value }))
                                }
                                placeholder="배정된 상담사 검색..."
                              />
                            </div>
                          )}

                          <div className="ag-list-box">
                            {leftRows.length === 0 ? (
                              <div className="ag-empty-note">
                                {curSet.size === 0 && removedIds.length === 0
                                  ? '배정된 상담사가 없습니다. 우측 목록에서 상담사를 클릭해 추가하세요.'
                                  : '검색 조건에 일치하는 상담사가 없습니다.'}
                              </div>
                            ) : (
                              leftRows.map(({ person, status }) => (
                                <button
                                  key={person.dbid}
                                  type="button"
                                  className={`ag-person-row is-${status}`}
                                  onClick={() =>
                                    status === 'removed'
                                      ? handleAssignPerson(g, person.dbid)
                                      : handleUnassignPerson(g, person.dbid)
                                  }
                                  title={
                                    status === 'added'
                                      ? '클릭하여 추가 취소'
                                      : status === 'removed'
                                      ? '클릭하여 해제 취소(복구)'
                                      : '클릭하여 그룹에서 배정 해제'
                                  }
                                >
                                  <div className="ag-person-main">
                                    <span className="ag-person-name">{person.displayName}</span>
                                    {person.employeeId && person.employeeId !== person.displayName && (
                                      <span className="ag-person-id mono">{person.employeeId}</span>
                                    )}
                                    {person.agentLogin ? (
                                      <span className="ag-login-tag mono">{person.agentLogin}</span>
                                    ) : (
                                      <span className="ag-warn-tag">Login 없음</span>
                                    )}
                                    {person.crossCenter && (
                                      <span className="chip">{person.customerName || '타 센터'}</span>
                                    )}
                                  </div>
                                  <span className="ag-row-action">
                                    {status === 'added' ? (
                                      <span className="pill ok">+추가 (취소)</span>
                                    ) : status === 'removed' ? (
                                      <span className="pill err">해제 예정 · 복구</span>
                                    ) : (
                                      <span className="ag-remove-hint">
                                        <X size={12} /> 해제
                                      </span>
                                    )}
                                  </span>
                                </button>
                              ))
                            )}
                          </div>
                        </div>

                        {/* Right: Available Persons Pool */}
                        <div className="ag-pane">
                          <div className="ag-pane-head">
                            <span className="ag-pane-title">
                              <UserPlus size={13} style={{ color: 'var(--primary)' }} />
                              배정 가능한 상담사 ({rightAssignable.length}명)
                            </span>
                            {rightAssignable.length > 1 && rightAssignable.length <= 150 && (
                              <button
                                type="button"
                                className="btn xs"
                                onClick={() => handleAssignAllFiltered(g, rightAssignable)}
                              >
                                <Plus size={11} /> {rightAssignable.length}명 전체 배정
                              </button>
                            )}
                          </div>

                          <div className="ag-pool-toolbar">
                            <div style={{ position: 'relative', flex: 1, minWidth: 140 }}>
                              <Search size={12} style={{ position: 'absolute', left: 8, top: 8, color: 'var(--muted)' }} />
                              <input
                                className="input sm"
                                style={{ paddingLeft: 26 }}
                                value={poolSearchByGroup[g.dbid] || ''}
                                onChange={(e) =>
                                  setPoolSearchByGroup((p) => ({ ...p, [g.dbid]: e.target.value }))
                                }
                                placeholder="이름 · 사번 · Login 검색..."
                              />
                            </div>

                            <button
                              type="button"
                              role="switch"
                              aria-checked={onlyUnassigned}
                              className={`prov-switch sm${onlyUnassigned ? ' is-on' : ''}`}
                              title="어느 그룹에도 배정되지 않은 신규/대기 상담사만 표시"
                              onClick={() =>
                                setOnlyUnassignedByGroup((p) => ({ ...p, [g.dbid]: !onlyUnassigned }))
                              }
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
                                title="다른 센터 소속 상담사도 검색하여 배정 (관리자/운영자 전용)"
                                onClick={() => handleToggleOtherCenters(!includeOtherCenters)}
                              >
                                <span className="prov-switch-track">
                                  <span className="prov-switch-thumb" />
                                </span>
                                <span className="prov-switch-label">타 센터 포함</span>
                              </button>
                            )}
                          </div>

                          <div className="ag-list-box">
                            {rightAssignable.length === 0 && rightNonAgents.length === 0 ? (
                              <div className="ag-empty-note">
                                {poolQuery || onlyUnassigned
                                  ? '조건에 맞는 배정 가능 상담사가 없습니다.'
                                  : '센터의 모든 상담사가 이미 이 그룹에 배정되어 있습니다.'}
                              </div>
                            ) : (
                              <>
                                {rightAssignable.map((p) => (
                                  <button
                                    key={p.dbid}
                                    type="button"
                                    className="ag-person-row"
                                    onClick={() => handleAssignPerson(g, p.dbid)}
                                    title="클릭하여 즉시 이 Agent Group에 배정"
                                  >
                                    <div className="ag-person-main">
                                      <span className="ag-person-name">{p.displayName}</span>
                                      {p.employeeId && p.employeeId !== p.displayName && (
                                        <span className="ag-person-id mono">{p.employeeId}</span>
                                      )}
                                      {p.agentLogin ? (
                                        <span className="ag-login-tag mono">{p.agentLogin}</span>
                                      ) : (
                                        <span className="ag-warn-tag">Login 없음</span>
                                      )}
                                      {p.crossCenter ? (
                                        <span className="chip">{p.customerName || '타 센터'}</span>
                                      ) : p.groupCount === 0 ? (
                                        <span className="ag-unassigned-tag">미배정</span>
                                      ) : (
                                        <span className="ag-grp-cnt-tag">{p.groupCount}그룹</span>
                                      )}
                                    </div>
                                    <span className="ag-add-hint">
                                      <Plus size={12} /> 배정
                                    </span>
                                  </button>
                                ))}

                                {rightNonAgents.map((p) => (
                                  <div key={p.dbid} className="ag-person-row is-disabled">
                                    <div className="ag-person-main">
                                      <span className="ag-person-name">{p.displayName}</span>
                                      {p.employeeId && <span className="ag-person-id mono">{p.employeeId}</span>}
                                    </div>
                                    <span className="chip">Non-Agent (배정불가)</span>
                                  </div>
                                ))}
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Progressive Disclosure: Inline Save Footer appears ONLY on changes */}
                      {hasChanges ? (
                        <div className="ag-save-bar">
                          <div className="ag-save-bar-row">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <strong style={{ fontSize: 12.5 }}>변경 사항:</strong>
                              {addedIds.length > 0 && (
                                <span className="pill ok">+{addedIds.length}명 Shortcut 추가</span>
                              )}
                              {removedIds.length > 0 && (
                                <span className="pill err">-{removedIds.length}명 해제</span>
                              )}
                            </div>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <button
                                type="button"
                                className="btn sm"
                                disabled={isSaving}
                                onClick={() => handleRevertGroup(g)}
                              >
                                <RotateCcw size={12} /> 되돌리기
                              </button>
                              <button
                                type="button"
                                className="btn sm primary"
                                disabled={isSaving}
                                onClick={() => handleSaveGroup(g)}
                              >
                                {isSaving ? (
                                  <>
                                    <Loader2 size={12} className="spin" /> 반영 중...
                                  </>
                                ) : (
                                  <>
                                    <Save size={12} /> Config Server 반영
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                          {isSaving && (
                            <div className="prov-busy-progress-track" style={{ maxWidth: '100%' }}>
                              <div className="prov-busy-progress-bar" />
                            </div>
                          )}
                        </div>
                      ) : (
                        lastSavedByGroup[g.dbid] && (
                          <div className="ag-save-done">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13 }}>
                              <CheckCircle2 size={16} />
                              <span>Config Server 반영 ---완료됨</span>
                              <span className="mono" style={{ fontSize: 12, fontWeight: 500 }}>
                                ({lastSavedByGroup[g.dbid]})
                              </span>
                            </div>
                            <button
                              type="button"
                              className="btn xs"
                              onClick={() =>
                                setLastSavedByGroup((prev) => {
                                  const next = { ...prev };
                                  delete next[g.dbid];
                                  return next;
                                })
                              }
                            >
                              확인
                            </button>
                          </div>
                        )
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            </div>
            {!loading && allowedCustomers.length > 1 && (
              <div className="prov-home-action-row">
                <button
                  type="button"
                  className="btn primary prov-home-btn"
                  onClick={handleReturnToCenterPicker}
                >
                  <RotateCcw size={13} /> 처음으로
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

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

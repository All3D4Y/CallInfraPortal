import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Camera,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  GitCompare,
  Radio,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Square,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useToast } from '../components/Toast';
import {
  CustomerDto,
  DiffEntryDto,
  SnapshotDiffResponse,
  SnapshotMetaDto,
} from '../types/portal';
import { SnapshotPickerModal } from '../components/snapshots/SnapshotPickerModal';
import { SnapshotSaveModal } from '../components/snapshots/SnapshotSaveModal';
import { SnapshotInlineDiffCard } from '../components/snapshots/SnapshotInlineDiffCard';
import {
  buildAddedRemovedHighlights,
  orderFieldDiffsForDisplay,
  truncDiffText,
} from '../utils/snapshotDiffFormat';

interface Props {
  customers: CustomerDto[];
  canRestore?: boolean;
}

const DIFF_TYPE_LABEL: Record<DiffEntryDto['diffType'], string> = {
  ADDED: '+ 추가됨',
  REMOVED: '- 삭제됨',
  MODIFIED: '~ 수정됨',
  UNCHANGED: '= 동일',
};

export const SnapshotsPage: React.FC<Props> = ({ customers, canRestore = true }) => {
  const { notify } = useToast();

  const [snapshots, setSnapshots] = useState<SnapshotMetaDto[]>([]);
  const [leftId, setLeftId] = useState('');
  const [rightId, setRightId] = useState('__LIVE__');

  // Progressive Disclosure toggles
  const [pickerMode, setPickerMode] = useState<'left' | 'right' | null>(null);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [showRestoreOptions, setShowRestoreOptions] = useState(false);

  // Filters
  const [diffCustFilter, setDiffCustFilter] = useState('전체');
  const [diffCategory, setDiffCategory] = useState('ALL');
  const [diffSearch, setDiffSearch] = useState('');
  const [onlyChanged, setOnlyChanged] = useState(true);
  const [typeFilter, setTypeFilter] = useState<'ALL' | DiffEntryDto['diffType']>('ALL');

  // Results & inline accordion state
  const [diffResp, setDiffResp] = useState<SnapshotDiffResponse | null>(null);
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [selectedKeys, setSelectedKeys] = useState<Record<string, boolean>>({});

  // Restore
  const [dryRun, setDryRun] = useState(true);
  const [deleteAdded, setDeleteAdded] = useState(false);
  const [restoreLogs, setRestoreLogs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const loadList = useCallback(async () => {
    try {
      const res = await api.listSnapshots();
      setSnapshots(res.items);
      if (res.items.length > 0 && !leftId) {
        setLeftId(res.items[0].id);
      }
    } catch (e: any) {
      notify(e.message, 'err');
    }
  }, [leftId, notify]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const leftMeta = useMemo(
    () => snapshots.find((s) => s.id === leftId) || null,
    [snapshots, leftId]
  );

  const rightMeta = useMemo(
    () => (rightId === '__LIVE__' ? null : snapshots.find((s) => s.id === rightId) || null),
    [snapshots, rightId]
  );

  const handleCapture = async (
    customLabel: string,
    customerName: string,
    includeGroupsAndScripts: boolean
  ) => {
    setBusy(true);
    try {
      const res = await api.captureSnapshot(customLabel, customerName, includeGroupsAndScripts);
      await loadList();
      setLeftId(res.meta.id);
      setSaveModalOpen(false);
      notify(
        `스냅샷 저장 완료: '${res.meta.label}' (${res.meta.totalObjects.toLocaleString()}개, ${res.elapsedSeconds}초)`,
        'ok'
      );
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleRenameSnap = async (id: string, newLabel: string) => {
    try {
      const updated = await api.renameSnapshot(id, newLabel);
      setSnapshots((prev) => prev.map((s) => (s.id === id ? updated : s)));
      setDiffResp((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          leftMeta: prev.leftMeta?.id === id ? updated : prev.leftMeta,
          rightMeta: prev.rightMeta?.id === id ? updated : prev.rightMeta,
        };
      });
      notify('스냅샷 이름이 수정되었습니다.', 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
      throw e;
    }
  };

  const handleDeleteSnap = async (id: string) => {
    const target = snapshots.find((s) => s.id === id);
    if (!window.confirm(`스냅샷 '${target?.label || id}'을(를) 삭제하시겠습니까?`)) return;
    try {
      await api.deleteSnapshot(id);
      await loadList();
      if (leftId === id) setLeftId('');
      if (rightId === id) setRightId('__LIVE__');
      notify('스냅샷 삭제 완료', 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    }
  };

  const handleSwapSources = () => {
    if (!leftId || !rightId || rightId === '__LIVE__') return;
    const prevLeft = leftId;
    setLeftId(rightId);
    setRightId(prevLeft);
  };

  const handleDiff = async () => {
    if (!leftId || !rightId) return notify('비교할 기준(Left) 및 비교 대상(Right)을 선택하세요.', 'warn');
    setBusy(true);
    try {
      const resp = await api.diffSnapshot({
        leftId,
        rightId,
        customerFilter: diffCustFilter === '전체' ? '' : diffCustFilter,
        categoryFilter: diffCategory,
        searchText: diffSearch,
        onlyChanged,
      });
      setDiffResp(resp);
      setTypeFilter('ALL');
      setSelectedKeys({});
      setExpandedKeys({});
      notify(
        `비교 완료: 추가 ${resp.addedCount}, 삭제 ${resp.removedCount}, 수정 ${resp.modifiedCount} (${resp.elapsedSeconds}초)`,
        'ok'
      );
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async () => {
    const keys = Object.entries(selectedKeys)
      .filter(([, v]) => v)
      .map(([k]) => k);
    if (!leftId) return notify('복구 기준 스냅샷(Left)을 선택하세요.', 'warn');
    if (keys.length === 0) return notify('복원할 항목을 체크하세요.', 'warn');
    const targetName = leftMeta?.label || leftId;
    if (
      !dryRun &&
      !window.confirm(
        `기준 스냅샷 '${targetName}' 상태로 선택한 ${keys.length}건을 실제 Config Server에 복원하시겠습니까?`
      )
    ) {
      return;
    }

    setBusy(true);
    try {
      const resp = await api.restoreSnapshot(leftId, keys, deleteAdded, dryRun);
      setRestoreLogs(resp.logs);
      notify(
        `${dryRun ? '[Dry-Run]' : '[복원 완료]'} 재생성 ${resp.recreatedCount}, 업데이트 ${resp.updatedCount}, 삭제 ${resp.deletedCount}, 실패 ${resp.failedCount}`,
        resp.failedCount === 0 ? 'ok' : 'warn'
      );
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const visibleEntries = useMemo(() => {
    if (!diffResp) return [];
    if (typeFilter === 'ALL') return diffResp.entries;
    return diffResp.entries.filter((e) => e.diffType === typeFilter);
  }, [diffResp, typeFilter]);

  const selectableVisible = useMemo(
    () => visibleEntries.filter((e) => e.diffType !== 'UNCHANGED'),
    [visibleEntries]
  );

  const allVisibleSelected =
    selectableVisible.length > 0 && selectableVisible.every((e) => selectedKeys[e.identityKey]);

  const toggleAllVisible = () => {
    setSelectedKeys((prev) => {
      const next = { ...prev };
      selectableVisible.forEach((e) => {
        next[e.identityKey] = !allVisibleSelected;
      });
      return next;
    });
  };

  const toggleRowExpand = (identityKey: string) => {
    setExpandedKeys((prev) => ({ ...prev, [identityKey]: !prev[identityKey] }));
  };

  const expandedCount = Object.values(expandedKeys).filter(Boolean).length;
  const checkedCount = Object.values(selectedKeys).filter(Boolean).length;
  const activeAdvancedCount = (diffCategory !== 'ALL' ? 1 : 0) + (!onlyChanged ? 1 : 0);

  const badgeStyle = (t: DiffEntryDto['diffType']) => {
    if (t === 'ADDED') return 'ok';
    if (t === 'REMOVED') return 'err';
    if (t === 'MODIFIED') return 'warn';
    return '';
  };

  const renderRowChangeCell = (entry: DiffEntryDto) => {
    if (entry.diffType === 'MODIFIED' && entry.fieldDiffs?.length > 0) {
      const ordered = orderFieldDiffsForDisplay(entry.fieldDiffs);
      const previewItems = ordered.slice(0, 2);
      const remain = ordered.length - previewItems.length;

      return (
        <div className="snap-inline-preview-list">
          {previewItems.map((item) => (
            <div key={item.field} className="snap-inline-preview-item">
              <span className="snap-inline-field-name">
                {item.label}
                {item.isDerived ? '(연관)' : ''}
              </span>

              {item.kvDiffs ? (
                <span style={{ color: 'var(--muted)', fontSize: 11 }}>
                  {item.kvDiffs
                    .slice(0, 2)
                    .map((kv) => kv.key)
                    .join(', ')}
                  {item.kvDiffs.length > 2 ? ` 외 ${item.kvDiffs.length - 2}키` : ''} 변경
                </span>
              ) : item.tokenDiff ? (
                <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                  {item.tokenDiff.removed.slice(0, 2).map((r) => (
                    <span key={`r-${r}`} className="snap-mini-old mono">
                      -{truncDiffText(r, 18)}
                    </span>
                  ))}
                  {item.tokenDiff.added.slice(0, 2).map((a) => (
                    <span key={`a-${a}`} className="snap-mini-new mono">
                      +{truncDiffText(a, 18)}
                    </span>
                  ))}
                  {item.tokenDiff.removed.length + item.tokenDiff.added.length > 4 && (
                    <span className="chip" style={{ fontSize: 10 }}>…</span>
                  )}
                </span>
              ) : (
                <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span className="snap-mini-old mono">{truncDiffText(item.raw.beforeVal, 22)}</span>
                  <ArrowRight size={11} style={{ color: 'var(--muted)', flexShrink: 0 }} />
                  <span className="snap-mini-new mono">{truncDiffText(item.raw.afterVal, 22)}</span>
                </span>
              )}
            </div>
          ))}
          {remain > 0 && (
            <span className="chip" style={{ fontSize: 10.5 }}>
              +{remain}개 항목 더보기
            </span>
          )}
        </div>
      );
    }

    if (entry.diffType === 'ADDED' || entry.diffType === 'REMOVED') {
      const highlights = buildAddedRemovedHighlights(entry);
      if (highlights.length > 0) {
        return (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 11.5, color: 'var(--muted)' }}>
            {highlights.map((h) => (
              <span key={h}>{h}</span>
            ))}
          </div>
        );
      }
    }

    return <span style={{ color: 'var(--muted)', fontSize: 11.5 }}>{entry.summary || '-'}</span>;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Top Header */}
      <div className="sub-header">
        <div className="block-title-group">
          <span className="block-accent" />
          <span className="block-title">스냅샷 · 복구</span>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {canRestore ? (
            <button
              type="button"
              className="btn sm primary"
              disabled={busy}
              onClick={() => setSaveModalOpen(true)}
            >
              <Camera size={13} /> + 새 스냅샷 저장
            </button>
          ) : (
            <span className="pill warn">조회 · Diff 전용 권한 (캡처/삭제/복원 잠금)</span>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          padding: 12,
          overflow: 'hidden',
        }}
      >
        {/* Level 1: Compact Comparison Picker & Core Filters */}
        <div className="card snap-compare-bar">
          <div className="snap-compare-main-row">
            <button
              type="button"
              className="snap-source-btn"
              onClick={() => setPickerMode('left')}
              title="클릭하여 기준 스냅샷 선택 · 관리"
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="snap-source-tag">기준 스냅샷 (Left · 복구 원본)</div>
                <div className="snap-source-name">
                  {leftMeta ? leftMeta.label || leftMeta.id : '스냅샷을 선택하세요'}
                </div>
                <div className="snap-source-sub mono">
                  {leftMeta
                    ? `${leftMeta.createdAt} · ${leftMeta.customerScope || '전체'} (${leftMeta.totalObjects.toLocaleString()}건)`
                    : `저장된 스냅샷 ${snapshots.length}개`}
                </div>
              </div>
              <ChevronDown size={15} style={{ color: 'var(--muted)', flexShrink: 0 }} />
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <span style={{ fontWeight: 800, fontSize: 12, color: 'var(--muted)', padding: '0 2px' }}>vs</span>
              <button
                type="button"
                className="btn xs"
                disabled={!leftId || !rightId || rightId === '__LIVE__'}
                onClick={handleSwapSources}
                title="Left / Right 맞바꾸기 (저장된 스냅샷 간 비교 시)"
              >
                <ArrowLeftRight size={12} />
              </button>
            </div>

            <button
              type="button"
              className="snap-source-btn is-right"
              onClick={() => setPickerMode('right')}
              title="클릭하여 비교 대상 선택"
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="snap-source-tag">비교 대상 (Right)</div>
                <div className="snap-source-name" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  {rightId === '__LIVE__' ? (
                    <>
                      <Radio size={13} style={{ color: 'var(--oxe)', flexShrink: 0 }} />
                      <span>실시간 Config (__LIVE__)</span>
                    </>
                  ) : (
                    rightMeta?.label || rightId || '비교 대상을 선택하세요'
                  )}
                </div>
                <div className="snap-source-sub mono">
                  {rightId === '__LIVE__'
                    ? '현재 실서버 Config Server 상태'
                    : rightMeta
                      ? `${rightMeta.createdAt} · ${rightMeta.customerScope || '전체'} (${rightMeta.totalObjects.toLocaleString()}건)`
                      : ''}
                </div>
              </div>
              <ChevronDown size={15} style={{ color: 'var(--muted)', flexShrink: 0 }} />
            </button>

            <select
              className="select sm"
              style={{ width: 145, height: 'auto', minHeight: 38 }}
              value={diffCustFilter}
              onChange={(e) => setDiffCustFilter(e.target.value)}
            >
              <option value="전체">전체 고객사</option>
              {customers.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>

            <div style={{ position: 'relative', flex: '1 1 180px', minWidth: 160, display: 'flex' }}>
              <Search
                size={13}
                style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)' }}
              />
              <input
                className="input sm"
                style={{ paddingLeft: 30, paddingRight: diffSearch ? 26 : 10, height: 'auto', width: '100%' }}
                value={diffSearch}
                onChange={(e) => setDiffSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleDiff();
                }}
                placeholder="이름, ID, 내선, 변경값 검색..."
              />
              {diffSearch && (
                <button
                  type="button"
                  className="center-hero-modal-clear"
                  style={{ top: '50%', transform: 'translateY(-50%)' }}
                  onClick={() => setDiffSearch('')}
                  title="검색어 지우기"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            <button
              type="button"
              className={`btn sm ${showAdvancedFilters || activeAdvancedCount > 0 ? 'oxe' : ''}`}
              style={{ height: 'auto', minHeight: 38 }}
              onClick={() => setShowAdvancedFilters((v) => !v)}
              title="분류 · 동일 항목 포함 등 상세 필터"
            >
              <SlidersHorizontal size={13} />
              <span>상세 필터</span>
              {activeAdvancedCount > 0 && <span className="chip">{activeAdvancedCount}</span>}
            </button>

            <button
              type="button"
              className="btn sm primary"
              style={{ height: 'auto', minHeight: 38, padding: '0 16px' }}
              disabled={busy}
              onClick={handleDiff}
            >
              <GitCompare size={13} /> {busy ? '비교 중...' : '차이 비교'}
            </button>
          </div>

          {showAdvancedFilters && (
            <div className="snap-advanced-strip">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ color: 'var(--muted)', fontWeight: 600 }}>객체 분류</span>
                <select
                  className="select sm"
                  style={{ width: 140 }}
                  value={diffCategory}
                  onChange={(e) => setDiffCategory(e.target.value)}
                >
                  <option value="ALL">전체 분류</option>
                  <option value="Person">Person</option>
                  <option value="Agent Login">Agent Login</option>
                  <option value="Agent DN">Agent DN</option>
                  <option value="ACD Position">ACD Position</option>
                  <option value="Place">Place</option>
                  <option value="RSI">RSI</option>
                  <option value="VQueue">VQueue</option>
                  <option value="Agent Group">Agent Group</option>
                  <option value="Place Group">Place Group</option>
                  <option value="DN Group">DN Group</option>
                  <option value="Script">Script</option>
                </select>
              </div>

              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={onlyChanged}
                  onChange={(e) => setOnlyChanged(e.target.checked)}
                />
                <span>변경된 항목만 보기 (동일 항목 제외)</span>
              </label>

              {activeAdvancedCount > 0 && (
                <button
                  type="button"
                  className="btn xs"
                  onClick={() => {
                    setDiffCategory('ALL');
                    setOnlyChanged(true);
                  }}
                >
                  필터 초기화
                </button>
              )}
            </div>
          )}
        </div>

        {/* Level 2: Diff Type Filter Bar */}
        {diffResp && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                className={`btn xs ${typeFilter === 'ALL' ? 'primary' : ''}`}
                onClick={() => setTypeFilter('ALL')}
              >
                전체 ({diffResp.entries.length})
              </button>
              <button
                type="button"
                className={`btn xs ${typeFilter === 'ADDED' ? 'primary' : ''}`}
                onClick={() => setTypeFilter('ADDED')}
              >
                + 추가 ({diffResp.addedCount})
              </button>
              <button
                type="button"
                className={`btn xs ${typeFilter === 'REMOVED' ? 'danger' : ''}`}
                onClick={() => setTypeFilter('REMOVED')}
              >
                - 삭제 ({diffResp.removedCount})
              </button>
              <button
                type="button"
                className={`btn xs ${typeFilter === 'MODIFIED' ? 'warn' : ''}`}
                onClick={() => setTypeFilter('MODIFIED')}
              >
                ~ 수정 ({diffResp.modifiedCount})
              </button>
              {!onlyChanged && (
                <button
                  type="button"
                  className={`btn xs ${typeFilter === 'UNCHANGED' ? 'primary' : ''}`}
                  onClick={() => setTypeFilter('UNCHANGED')}
                >
                  = 동일 ({diffResp.unchangedCount})
                </button>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5, color: 'var(--muted)' }}>
              {expandedCount > 0 && (
                <button
                  type="button"
                  className="btn xs"
                  onClick={() => setExpandedKeys({})}
                >
                  펼침 모두 접기 ({expandedCount})
                </button>
              )}
              <span>
                행 클릭 시 상세 Before → After 비교 · 소요 {diffResp.elapsedSeconds}초
              </span>
            </div>
          </div>
        )}

        {/* Level 2 & 3: Full-Width Diff Table + Inline Accordion */}
        <div className="table-wrap" style={{ flex: 1, minHeight: 0 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: 34, textAlign: 'center' }}>
                  <button
                    type="button"
                    className="btn xs"
                    style={{ padding: 2, border: 'none', background: 'transparent' }}
                    onClick={toggleAllVisible}
                    title="표시된 변경 항목 전체 선택/해제"
                  >
                    {allVisibleSelected ? <CheckSquare size={14} /> : <Square size={14} />}
                  </button>
                </th>
                <th style={{ width: 88 }}>상태</th>
                <th style={{ width: 105 }}>분류</th>
                <th style={{ width: 210 }}>객체 (이름 · ID)</th>
                <th style={{ width: 115 }}>고객사</th>
                <th>변경 내용 (이전 → 이후)</th>
                <th style={{ width: 32 }} />
              </tr>
            </thead>
            <tbody>
              {!diffResp ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', color: 'var(--muted)', padding: 48 }}>
                    상단에서 <strong>기준 스냅샷(Left)</strong>과 <strong>비교 대상(Right)</strong>을 선택한 뒤{' '}
                    <strong>[차이 비교]</strong>를 누르세요.
                  </td>
                </tr>
              ) : visibleEntries.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', color: 'var(--muted)', padding: 42 }}>
                    조건에 해당하는 변경 내역이 없습니다.
                  </td>
                </tr>
              ) : (
                visibleEntries.map((e) => {
                  const isExpanded = Boolean(expandedKeys[e.identityKey]);
                  const showDisplayName = e.name && e.name !== e.naturalKey;
                  return (
                    <React.Fragment key={e.identityKey}>
                      <tr
                        className={isExpanded ? 'selected-row' : ''}
                        onClick={() => toggleRowExpand(e.identityKey)}
                        style={{ cursor: 'pointer' }}
                      >
                        <td style={{ textAlign: 'center' }} onClick={(ev) => ev.stopPropagation()}>
                          {e.diffType !== 'UNCHANGED' && (
                            <input
                              type="checkbox"
                              checked={Boolean(selectedKeys[e.identityKey])}
                              onChange={(ev) =>
                                setSelectedKeys((p) => ({ ...p, [e.identityKey]: ev.target.checked }))
                              }
                            />
                          )}
                        </td>
                        <td>
                          <span className={`pill ${badgeStyle(e.diffType)}`}>
                            {DIFF_TYPE_LABEL[e.diffType] || e.diffType}
                          </span>
                        </td>
                        <td>{e.category}</td>
                        <td>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                            {showDisplayName ? (
                              <>
                                <span style={{ fontWeight: 700 }}>{e.name}</span>
                                <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                                  {e.naturalKey}
                                </span>
                              </>
                            ) : (
                              <span className="mono" style={{ fontWeight: 700 }}>
                                {e.naturalKey}
                              </span>
                            )}
                          </div>
                        </td>
                        <td>{e.customerInferred || '-'}</td>
                        <td>{renderRowChangeCell(e)}</td>
                        <td style={{ textAlign: 'center', color: 'var(--muted)' }}>
                          {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="snap-diff-accordion-row">
                          <td colSpan={7}>
                            <SnapshotInlineDiffCard entry={e} />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Level 4: Contextual Restore Action Bar (appears only when items are checked) */}
        {canRestore && checkedCount > 0 && (
          <div className="snap-restore-bar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span className="pill ok">복구 선택 {checkedCount}건</span>
              <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                기준: <strong style={{ color: 'var(--text)' }}>{leftMeta?.label || leftId || '-'}</strong>
              </span>
              <button
                type="button"
                className="btn xs"
                onClick={() => setSelectedKeys({})}
              >
                선택 해제
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={dryRun}
                  onChange={(e) => setDryRun(e.target.checked)}
                />
                Dry-Run (모의 복구)
              </label>

              <button
                type="button"
                className={`btn xs ${showRestoreOptions || deleteAdded ? 'warn' : ''}`}
                onClick={() => setShowRestoreOptions((v) => !v)}
              >
                복원 옵션 {deleteAdded ? '(삭제 포함)' : ''}
              </button>

              {showRestoreOptions && (
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={deleteAdded}
                    onChange={(e) => setDeleteAdded(e.target.checked)}
                  />
                  추가 객체 삭제 포함
                </label>
              )}

              <button
                type="button"
                className={`btn sm ${dryRun ? 'primary' : 'danger'}`}
                disabled={busy}
                onClick={handleRestore}
              >
                <RotateCcw size={12} />
                {dryRun ? '선택 Dry-Run 실행' : '기준 스냅샷으로 복원'}
              </button>
            </div>
          </div>
        )}

        {/* Restore Execution Logs (only shown after restore/dry-run run) */}
        {restoreLogs.length > 0 && (
          <div className="card" style={{ height: 135, display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 12, fontWeight: 700 }}>복원 실행 결과 로그</span>
              <button type="button" className="btn xs" onClick={() => setRestoreLogs([])}>
                <X size={11} /> 로그 닫기
              </button>
            </div>
            <div className="console-box" style={{ flex: 1 }}>
              {restoreLogs.join('\n')}
            </div>
          </div>
        )}
      </div>

      {/* Snapshot Picker Modal (Icon / Detail List view + Rename / Delete) */}
      <SnapshotPickerModal
        open={pickerMode !== null}
        mode={pickerMode || 'left'}
        snapshots={snapshots}
        selectedId={pickerMode === 'right' ? rightId : leftId}
        otherSelectedId={pickerMode === 'right' ? leftId : rightId}
        canRestore={canRestore}
        onSelect={(id) => {
          if (pickerMode === 'left') setLeftId(id);
          else if (pickerMode === 'right') setRightId(id);
        }}
        onRename={handleRenameSnap}
        onDelete={handleDeleteSnap}
        onClose={() => setPickerMode(null)}
      />

      {/* Save Snapshot Modal */}
      <SnapshotSaveModal
        open={saveModalOpen}
        customers={customers}
        busy={busy}
        onSave={handleCapture}
        onClose={() => setSaveModalOpen(false)}
      />
    </div>
  );
};

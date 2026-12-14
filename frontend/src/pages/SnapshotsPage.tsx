import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Camera,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  GitCompare,
  Loader2,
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
  applyRecordSelectionChanges,
  useCheckboxRangeSelect,
} from '../hooks/useCheckboxRangeSelect';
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
  getSnapshotFieldLabel,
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

const STANDARD_CATEGORIES = [
  'Person',
  'Agent Login',
  'Agent DN',
  'ACD Position',
  'Place',
  'RSI',
  'VQueue',
  'Agent Group',
  'Place Group',
  'DN Group',
  'Script',
  'Folder',
];

export const SnapshotsPage: React.FC<Props> = ({ customers, canRestore = true }) => {
  const { notify } = useToast();

  const [snapshots, setSnapshots] = useState<SnapshotMetaDto[]>([]);
  const [leftId, setLeftId] = useState('');
  const [rightId, setRightId] = useState('__LIVE__');

  // Progressive Disclosure toggles
  const [pickerMode, setPickerMode] = useState<'left' | 'right' | null>(null);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [showDetailFilter, setShowDetailFilter] = useState(false);
  const [showRestoreOptions, setShowRestoreOptions] = useState(false);

  // Post-compare client-side filters (unified inside 상세 필터)
  const [diffCustFilter, setDiffCustFilter] = useState('전체');
  const [diffCategory, setDiffCategory] = useState('ALL');
  const [diffSearch, setDiffSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | DiffEntryDto['diffType']>('ALL');

  // Results & inline accordion state
  const [diffResp, setDiffResp] = useState<SnapshotDiffResponse | null>(null);
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [selectedKeys, setSelectedKeys] = useState<Record<string, boolean>>({});

  // Restore
  const [dryRun, setDryRun] = useState(true);
  const [deleteAdded, setDeleteAdded] = useState(false);
  const [restoreLogs, setRestoreLogs] = useState<string[]>([]);
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false);
  const [restoreConfirmText, setRestoreConfirmText] = useState('');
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
        `스냅샷 저장 완료: '${res.meta.label}' (${res.meta.totalObjects.toLocaleString()}개)`,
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
        customerFilter: '',
        categoryFilter: 'ALL',
        searchText: '',
        onlyChanged: true,
      });
      setDiffResp(resp);
      setTypeFilter('ALL');
      setSelectedKeys({});
      setExpandedKeys({});
      setRestoreLogs([]);
      notify(
        `비교 완료: 추가 ${resp.addedCount}, 삭제 ${resp.removedCount}, 수정 ${resp.modifiedCount}`,
        'ok'
      );
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const executeRestore = async (keys: string[], isDryRun: boolean) => {
    setBusy(true);
    try {
      const resp = await api.restoreSnapshot(leftId, keys, deleteAdded, isDryRun);
      setRestoreLogs(resp.logs);
      notify(
        `${isDryRun ? '[Dry-Run]' : '[복원 완료]'} 재생성 ${resp.recreatedCount}, 업데이트 ${resp.updatedCount}, 삭제 ${resp.deletedCount}, 실패 ${resp.failedCount}`,
        resp.failedCount === 0 ? 'ok' : 'warn'
      );
      if (!isDryRun) {
        await loadList();
        setRestoreConfirmOpen(false);
        setRestoreConfirmText('');
      }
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

    if (dryRun) {
      await executeRestore(keys, true);
      return;
    }

    setRestoreConfirmText('');
    setRestoreConfirmOpen(true);
  };

  const selectedRestoreSummary = useMemo(() => {
    let added = 0;
    let removed = 0;
    let modified = 0;
    const keys = new Set(
      Object.entries(selectedKeys)
        .filter(([, v]) => v)
        .map(([k]) => k)
    );
    (diffResp?.entries || []).forEach((e) => {
      if (!keys.has(e.identityKey)) return;
      if (e.diffType === 'ADDED') added++;
      else if (e.diffType === 'REMOVED') removed++;
      else if (e.diffType === 'MODIFIED') modified++;
    });
    return { total: keys.size, added, removed, modified };
  }, [diffResp, selectedKeys]);

  const availableCustomerOptions = useMemo(() => {
    const set = new Set(customers.map((c) => c.name));
    (diffResp?.entries || []).forEach((e) => {
      if (e.customerInferred) set.add(e.customerInferred);
    });
    return Array.from(set).sort();
  }, [customers, diffResp]);

  const availableCategoryOptions = useMemo(() => {
    const present = new Set((diffResp?.entries || []).map((e) => e.category).filter(Boolean));
    const ordered = STANDARD_CATEGORIES.filter((c) => present.has(c));
    present.forEach((c) => {
      if (!ordered.includes(c)) ordered.push(c);
    });
    return ordered.length > 0 ? ordered : STANDARD_CATEGORIES;
  }, [diffResp]);

  // Client-side filter over compared results (고객사 + 분류 + 검색어)
  const detailFilteredEntries = useMemo(() => {
    if (!diffResp) return [];
    const cust = diffCustFilter === '전체' ? '' : diffCustFilter.toLowerCase();
    const cat = diffCategory === 'ALL' ? '' : diffCategory.toLowerCase();
    const q = diffSearch.trim().toLowerCase();

    return diffResp.entries.filter((e) => {
      if (cust) {
        const matchCust =
          (e.customerInferred || '').toLowerCase() === cust ||
          (e.beforeFolderPath || '').toLowerCase().includes(cust) ||
          (e.afterFolderPath || '').toLowerCase().includes(cust);
        if (!matchCust) return false;
      }
      if (cat && (e.category || '').toLowerCase() !== cat) {
        return false;
      }
      if (q) {
        const hitBase =
          (e.naturalKey || '').toLowerCase().includes(q) ||
          (e.name || '').toLowerCase().includes(q) ||
          (e.category || '').toLowerCase().includes(q) ||
          (e.customerInferred || '').toLowerCase().includes(q) ||
          (e.summary || '').toLowerCase().includes(q) ||
          (e.beforeFolderPath || '').toLowerCase().includes(q) ||
          (e.afterFolderPath || '').toLowerCase().includes(q);
        const hitFields = (e.fieldDiffs || []).some(
          (f) =>
            f.field.toLowerCase().includes(q) ||
            getSnapshotFieldLabel(f.field).toLowerCase().includes(q) ||
            (f.beforeVal || '').toLowerCase().includes(q) ||
            (f.afterVal || '').toLowerCase().includes(q)
        );
        if (!hitBase && !hitFields) return false;
      }
      return true;
    });
  }, [diffResp, diffCustFilter, diffCategory, diffSearch]);

  const filteredTypeCounts = useMemo(() => {
    let added = 0;
    let removed = 0;
    let modified = 0;
    detailFilteredEntries.forEach((e) => {
      if (e.diffType === 'ADDED') added++;
      else if (e.diffType === 'REMOVED') removed++;
      else if (e.diffType === 'MODIFIED') modified++;
    });
    return { total: detailFilteredEntries.length, added, removed, modified };
  }, [detailFilteredEntries]);

  const visibleEntries = useMemo(() => {
    if (typeFilter === 'ALL') return detailFilteredEntries;
    return detailFilteredEntries.filter((e) => e.diffType === typeFilter);
  }, [detailFilteredEntries, typeFilter]);

  const selectableVisible = useMemo(
    () => visibleEntries.filter((e) => e.diffType !== 'UNCHANGED'),
    [visibleEntries]
  );

  const selectableVisibleKeys = useMemo(
    () => selectableVisible.map((e) => e.identityKey),
    [selectableVisible]
  );
  const selectableIdxByKey = useMemo(() => {
    const map = new Map<string, number>();
    selectableVisibleKeys.forEach((k, i) => map.set(k, i));
    return map;
  }, [selectableVisibleKeys]);
  const diffRangeSel = useCheckboxRangeSelect<string>({
    orderedKeys: selectableVisibleKeys,
    isSelected: (k) => Boolean(selectedKeys[k]),
    applyChanges: (changes) => applyRecordSelectionChanges(setSelectedKeys, changes),
  });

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
  const activeDetailFilterCount =
    (diffCustFilter !== '전체' ? 1 : 0) +
    (diffCategory !== 'ALL' ? 1 : 0) +
    (diffSearch.trim() ? 1 : 0);

  const resetDetailFilters = () => {
    setDiffCustFilter('전체');
    setDiffCategory('ALL');
    setDiffSearch('');
  };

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
          <span className="block-title">스냅샷 · 복구</span>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {canRestore ? (
            <button
              type="button"
              className="snap-save-cta"
              disabled={busy}
              onClick={() => setSaveModalOpen(true)}
            >
              <Camera size={14} strokeWidth={2.2} />
              <span>새 스냅샷 저장</span>
            </button>
          ) : (
            <span className="pill warn">조회 · Diff 전용 권한 (캡처/삭제/복원 잠금)</span>
          )}
        </div>
      </div>

      {/* Unified Transition Stage: Compare Dock glides smoothly from center to top */}
      <div className={`snap-workspace ${diffResp ? 'is-compared' : ''}`}>
        <div className="snap-top-spacer" />

        <div className="snap-hero-header">
          <h2 className="snap-hero-title">스냅샷 비교 · 복구</h2>
          <p className="snap-hero-sub">
            저장된 스냅샷 {snapshots.length}개 · 기준과 비교 대상을 선택해 변경 이력을 비교하고 항목별로 복구합니다
          </p>
        </div>

        <div className="snap-compare-dock">
          <button
            type="button"
            className="snap-source-btn"
            onClick={() => setPickerMode('left')}
            title="클릭하여 기준 스냅샷 선택 · 관리"
          >
            <div className="snap-source-icon-box">
              <Camera size={21} strokeWidth={2} />
            </div>
            <div className="snap-source-text">
              <div className="snap-source-tag">
                <span>기준 스냅샷 (Left · 복구 원본)</span>
                {leftMeta?.snapshotKind === 'AUTO' && (
                  <span className="pill ok" style={{ fontSize: 9.5, padding: '1px 5px', marginLeft: 5 }}>
                    자동
                  </span>
                )}
                {leftMeta?.snapshotKind === 'CKPT' && (
                  <span className="pill warn" style={{ fontSize: 9.5, padding: '1px 5px', marginLeft: 5 }}>
                    안전백업
                  </span>
                )}
              </div>
              <div className="snap-source-name">
                {leftMeta ? leftMeta.label || leftMeta.id : '기준 스냅샷을 선택하세요'}
              </div>
              <div className="snap-source-sub mono">
                {leftMeta
                  ? `${leftMeta.createdAt} · ${leftMeta.customerScope || '전체'} (${leftMeta.totalObjects.toLocaleString()}건)`
                  : `저장된 스냅샷 ${snapshots.length}개`}
              </div>
            </div>
            <ChevronDown size={15} className="snap-source-caret" />
          </button>

          <div className="snap-vs-cluster">
            <span className="snap-vs-badge">VS</span>
            <button
              type="button"
              className="snap-swap-btn"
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
            <div className="snap-source-icon-box is-right">
              {rightId === '__LIVE__' ? <Radio size={21} strokeWidth={2} /> : <Camera size={21} strokeWidth={2} />}
            </div>
            <div className="snap-source-text">
              <div className="snap-source-tag">
                {rightId === '__LIVE__' && <span className="snap-live-dot" />}
                <span>비교 대상 (Right){rightId === '__LIVE__' ? ' · LIVE' : ''}</span>
                {rightId !== '__LIVE__' && rightMeta?.snapshotKind === 'AUTO' && (
                  <span className="pill ok" style={{ fontSize: 9.5, padding: '1px 5px', marginLeft: 5 }}>
                    자동
                  </span>
                )}
                {rightId !== '__LIVE__' && rightMeta?.snapshotKind === 'CKPT' && (
                  <span className="pill warn" style={{ fontSize: 9.5, padding: '1px 5px', marginLeft: 5 }}>
                    안전백업
                  </span>
                )}
              </div>
              <div className="snap-source-name">
                {rightId === '__LIVE__'
                  ? '실시간 Config (__LIVE__)'
                  : rightMeta?.label || rightId || '비교 대상을 선택하세요'}
              </div>
              <div className="snap-source-sub mono">
                {rightId === '__LIVE__'
                  ? '현재 실서버 Config Server 상태'
                  : rightMeta
                    ? `${rightMeta.createdAt} · ${rightMeta.customerScope || '전체'} (${rightMeta.totalObjects.toLocaleString()}건)`
                    : ''}
              </div>
            </div>
            <ChevronDown size={15} className="snap-source-caret" />
          </button>

          <button
            type="button"
            className="snap-compare-go-btn"
            disabled={busy || !leftId || !rightId}
            onClick={handleDiff}
          >
            <span className="snap-compare-go-icon">
              {busy ? <Loader2 size={18} className="spin" /> : <GitCompare size={18} />}
            </span>
            <span>{busy ? '비교 중...' : '차이 비교'}</span>
          </button>
        </div>

        {diffResp && (
          <div className="snap-results-shell">
            {/* Level 2: Diff Result Toolbar + Unified 상세 필터 */}
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '8px 12px' }}>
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
                  전체 ({filteredTypeCounts.total})
                </button>
                <button
                  type="button"
                  className={`btn xs ${typeFilter === 'ADDED' ? 'primary' : ''}`}
                  onClick={() => setTypeFilter('ADDED')}
                >
                  + 추가 ({filteredTypeCounts.added})
                </button>
                <button
                  type="button"
                  className={`btn xs ${typeFilter === 'REMOVED' ? 'danger' : ''}`}
                  onClick={() => setTypeFilter('REMOVED')}
                >
                  - 삭제 ({filteredTypeCounts.removed})
                </button>
                <button
                  type="button"
                  className={`btn xs ${typeFilter === 'MODIFIED' ? 'warn' : ''}`}
                  onClick={() => setTypeFilter('MODIFIED')}
                >
                  ~ 수정 ({filteredTypeCounts.modified})
                </button>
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
                <button
                  type="button"
                  className={`btn xs ${showDetailFilter || activeDetailFilterCount > 0 ? 'oxe' : ''}`}
                  onClick={() => setShowDetailFilter((v) => !v)}
                  title="검색된 변경사항 내에서 고객사 · 분류 · 키워드 필터링"
                >
                  <SlidersHorizontal size={12} />
                  <span>상세 필터</span>
                  {activeDetailFilterCount > 0 && (
                    <span className="chip" style={{ fontSize: 10, padding: '0 5px' }}>
                      {activeDetailFilterCount}
                    </span>
                  )}
                </button>
              </div>
            </div>

            {showDetailFilter && (
              <div className="snap-advanced-strip">
                <select
                  className="select sm"
                  style={{ width: 160 }}
                  value={diffCustFilter}
                  onChange={(e) => setDiffCustFilter(e.target.value)}
                >
                  <option value="전체">전체 고객사</option>
                  {availableCustomerOptions.map((cname) => (
                    <option key={cname} value={cname}>
                      {cname}
                    </option>
                  ))}
                </select>

                <select
                  className="select sm"
                  style={{ width: 140 }}
                  value={diffCategory}
                  onChange={(e) => setDiffCategory(e.target.value)}
                >
                  <option value="ALL">전체 분류</option>
                  {availableCategoryOptions.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>

                <div style={{ position: 'relative', flex: '1 1 200px', minWidth: 180 }}>
                  <Search
                    size={13}
                    style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)' }}
                  />
                  <input
                    className="input sm"
                    style={{ paddingLeft: 28, paddingRight: diffSearch ? 26 : 10, width: '100%' }}
                    value={diffSearch}
                    onChange={(e) => setDiffSearch(e.target.value)}
                    placeholder="변경된 항목 내 이름, ID, 내선, 변경값 검색..."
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

                {activeDetailFilterCount > 0 && (
                  <button type="button" className="btn xs" onClick={resetDetailFilters}>
                    필터 초기화
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Diff Table + Inline Accordion */}
          <div className="table-wrap is-fit">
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
                {visibleEntries.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', color: 'var(--muted)', padding: 42 }}>
                      {activeDetailFilterCount > 0
                        ? '필터 조건에 해당하는 변경 내역이 없습니다.'
                        : '선택한 스냅샷 사이에 변경된 내역이 없습니다.'}
                    </td>
                  </tr>
                ) : (
                  visibleEntries.map((e) => {
                    const isExpanded = Boolean(expandedKeys[e.identityKey]);
                    const isChecked = Boolean(selectedKeys[e.identityKey]);
                    const selIdx = selectableIdxByKey.get(e.identityKey);
                    const showDisplayName = e.name && e.name !== e.naturalKey;
                    return (
                      <React.Fragment key={e.identityKey}>
                        <tr
                          className={`${isExpanded ? 'selected-row' : ''}${!isExpanded && isChecked ? ' is-selected-row' : ''}`.trim()}
                          onClick={() => toggleRowExpand(e.identityKey)}
                          style={{ cursor: 'pointer' }}
                          {...(selIdx !== undefined ? diffRangeSel.getRowProps(selIdx) : {})}
                        >
                          <td
                            className={selIdx !== undefined ? 'cb-select-cell' : undefined}
                            style={selIdx === undefined ? { textAlign: 'center' } : undefined}
                            {...(selIdx !== undefined
                              ? diffRangeSel.getCellProps(e.identityKey, selIdx)
                              : { onClick: (ev: React.MouseEvent) => ev.stopPropagation() })}
                          >
                            {selIdx !== undefined && (
                              <input
                                type="checkbox"
                                checked={isChecked}
                                {...diffRangeSel.getInputProps(e.identityKey)}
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

          {/* Level 4: Contextual Restore Action Bar */}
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
                {!dryRun && (
                  <span className="pill err" style={{ fontSize: 11 }}>
                    실서버 반영 모드
                  </span>
                )}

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

          {/* Restore Execution Logs */}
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
        )}
      </div>

      {/* Snapshot Picker Modal */}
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

      {/* Typed Confirmation Modal for Live Snapshot Restore */}
      {restoreConfirmOpen && (
        <div
          className="modal-backdrop"
          onClick={() => {
            if (!busy) {
              setRestoreConfirmOpen(false);
              setRestoreConfirmText('');
            }
          }}
        >
          <div
            className="modal-card"
            style={{ width: 490, maxWidth: 'calc(100vw - 32px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <AlertTriangle size={16} style={{ color: 'var(--err-fg)' }} />
                <span style={{ fontWeight: 800, fontSize: 14, color: 'var(--err-fg)' }}>
                  실서버 스냅샷 복구 최종 확인
                </span>
              </div>
              <button
                type="button"
                className="btn xs"
                disabled={busy}
                onClick={() => {
                  setRestoreConfirmOpen(false);
                  setRestoreConfirmText('');
                }}
              >
                <X size={12} /> 닫기
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (busy || restoreConfirmText.trim() !== '복구한다') return;
                const keys = Object.entries(selectedKeys)
                  .filter(([, v]) => v)
                  .map(([k]) => k);
                void executeRestore(keys, false);
              }}
            >
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 9,
                    background: 'var(--err-bg)',
                    border: '1px solid color-mix(in srgb, var(--err-fg) 30%, transparent)',
                    fontSize: 12.5,
                    lineHeight: 1.55,
                  }}
                >
                  <div>
                    <strong>기준 스냅샷:</strong> {leftMeta?.label || leftId}
                  </div>
                  <div>
                    <strong>복원 대상:</strong> 총 <strong>{selectedRestoreSummary.total}건</strong>
                    <span style={{ color: 'var(--muted)', marginLeft: 6 }}>
                      (수정 {selectedRestoreSummary.modified} · 삭제됨 재생성 {selectedRestoreSummary.removed} · 신규 추가{' '}
                      {selectedRestoreSummary.added})
                    </span>
                  </div>
                  {selectedRestoreSummary.added > 0 && deleteAdded && (
                    <div style={{ color: 'var(--err-fg)', fontWeight: 700, marginTop: 4 }}>
                      ⚠ &apos;추가 객체 삭제 포함&apos;이 활성화되어 실서버 신규 객체가 삭제됩니다.
                    </div>
                  )}
                  {selectedRestoreSummary.added > 0 && !deleteAdded && (
                    <div style={{ color: 'var(--muted)', fontSize: 11.5, marginTop: 4 }}>
                      ※ &apos;추가 객체 삭제 포함&apos;이 꺼져 있어 신규 추가 {selectedRestoreSummary.added}건은 삭제되지 않고 건너뜁니다.
                    </div>
                  )}
                </div>

                <div>
                  <label className="field-label">
                    실제 Config Server에 반영하려면 아래 입력칸에 <strong style={{ color: 'var(--err-fg)' }}>복구한다</strong>를 입력하세요.
                  </label>
                  <input
                    className="input"
                    value={restoreConfirmText}
                    onChange={(e) => setRestoreConfirmText(e.target.value)}
                    placeholder="복구한다"
                    disabled={busy}
                    autoFocus
                  />
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn sm"
                  disabled={busy}
                  onClick={() => {
                    setRestoreConfirmOpen(false);
                    setRestoreConfirmText('');
                  }}
                >
                  취소
                </button>
                <button
                  type="submit"
                  className="btn sm danger"
                  disabled={busy || restoreConfirmText.trim() !== '복구한다'}
                >
                  <RotateCcw size={13} /> {busy ? '복원 실행 중...' : '실제 복구 실행'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

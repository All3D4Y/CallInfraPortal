import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Download,
  Filter,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { api } from '../api/client';
import { useToast } from './Toast';
import { SegmentedTabs } from './SegmentedTabs';
import { UnusedIdleBadge, buildUnusedTooltip } from './UnusedIdleBadge';
import { UnusedUnifiedDeleteModal } from './UnusedUnifiedDeleteModal';
import {
  applySetSelectionChanges,
  useCheckboxRangeSelect,
} from '../hooks/useCheckboxRangeSelect';
import {
  UnusedItemsResponse,
  UnusedResourceItemDto,
} from '../types/portal';

interface Props {
  canLookup: boolean;
  initialSearch?: string;
  canUnifiedDelete: boolean;
  canProvisionWrite: boolean;
  canPersonManage: boolean;
  canApRead: boolean;
  canMediaWrite: boolean;
  onSearchResource: (query: string, customerName: string) => void;
}

export const UnusedResourcesTab: React.FC<Props> = ({
  canLookup,
  initialSearch = '',
  canUnifiedDelete,
  canProvisionWrite,
  canPersonManage,
  canApRead,
  canMediaWrite,
  onSearchResource,
}) => {
  const { notify } = useToast();
  const [resourceType, setResourceType] = useState<'ALL' | 'EXT' | 'AGENT'>('ALL');
  const [customer, setCustomer] = useState('전체');
  const [stageId, setStageId] = useState('ALL');
  const [search, setSearch] = useState(initialSearch);
  const [includeNew, setIncludeNew] = useState(false);
  const [typeMenuOpen, setTypeMenuOpen] = useState(false);
  const typeHeaderRef = useRef<HTMLTableCellElement | null>(null);

  useEffect(() => {
    if (initialSearch) {
      setSearch(initialSearch);
    }
  }, [initialSearch]);

  useEffect(() => {
    if (!typeMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (typeHeaderRef.current && !typeHeaderRef.current.contains(e.target as Node)) {
        setTypeMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTypeMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [typeMenuOpen]);

  const [data, setData] = useState<UnusedItemsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [deleteTargets, setDeleteTargets] = useState<UnusedResourceItemDto[]>([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getUnusedItems({
        resourceType,
        customer: customer === '전체' ? '' : customer,
        stageId: stageId === 'ALL' ? '' : stageId,
        search: search.trim(),
        includeNew,
        limit: 1500,
      });
      setData(res);
      setSyncing(Boolean(res.syncRunning));
      setSelectedIds(new Set());
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setLoading(false);
    }
  }, [resourceType, customer, stageId, search, includeNew, notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!syncing) return;
    const id = window.setInterval(() => {
      api
        .getUnusedStatus()
        .then((st) => {
          if (!st.running) {
            setSyncing(false);
            notify(st.lastSyncSummary || '미사용 자원 새로고침이 완료되었습니다.', st.lastSyncStatus === 'ERROR' ? 'err' : 'ok');
            void loadData();
          }
        })
        .catch(() => {});
    }, 2000);
    return () => window.clearInterval(id);
  }, [syncing, loadData, notify]);

  const handleManualRefresh = async () => {
    try {
      const st = await api.triggerUnusedSync({
        mode: customer !== '전체' ? 'CENTER_AP' : 'INCREMENTAL',
        customerName: customer !== '전체' ? customer : '',
      });
      setSyncing(Boolean(st.running));
      notify(
        customer !== '전체'
          ? `'${customer}' 활동 이력 갱신을 시작했습니다.`
          : '미사용 자원 최신 활동 동기화를 시작했습니다.',
        'info'
      );
    } catch (e: any) {
      notify(e.message, 'err');
    }
  };

  const items = data?.items || [];
  const showActionsCol = canLookup || canUnifiedDelete;
  const colSpan = 6 + (canUnifiedDelete ? 1 : 0) + (showActionsCol ? 1 : 0);
  const allChecked = items.length > 0 && items.every((i) => selectedIds.has(i.id));

  const visibleItemIds = useMemo(() => items.map((i) => i.id), [items]);
  const unusedRangeSel = useCheckboxRangeSelect<number>({
    orderedKeys: visibleItemIds,
    isSelected: (id) => selectedIds.has(id),
    applyChanges: (changes) => applySetSelectionChanges(setSelectedIds, changes),
    disabled: !canUnifiedDelete,
  });

  const toggleAll = () => {
    if (allChecked) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map((i) => i.id)));
    }
  };

  const selectedItems = useMemo(
    () => items.filter((i) => selectedIds.has(i.id)),
    [items, selectedIds]
  );

  const openBulkDelete = (targets: UnusedResourceItemDto[]) => {
    if (targets.length === 0) return;
    const custs = new Set(targets.map((t) => t.customerName).filter(Boolean));
    if (custs.size > 1) {
      notify('통합 삭제는 안전을 위해 한 번에 1개 고객사(센터) 대상만 선택해 실행할 수 있습니다.', 'warn');
      return;
    }
    setDeleteTargets(targets);
  };

  const exportCsv = () => {
    if (!items.length) return;
    const headers = ['유형', '고객사', '키/번호', '이름', '내선', 'CTI ID', 'AP ID', '최근 녹취', '최근 AP 로그인', '최종 활동일', '미사용 일수', '상태'];
    const rows = [
      headers,
      ...items.map((x) => [
        x.resourceType === 'EXT' ? '내선' : '상담사',
        x.customerName,
        x.resourceKey,
        x.displayName,
        x.extNum,
        x.ctiLoginId,
        x.apAgentId,
        x.lastRecAt,
        x.lastApLoginAt,
        x.lastActiveAt,
        x.idleLabel,
        x.stageLabel,
      ]),
    ];
    const csv = '\uFEFF' + rows.map((r) => r.map((c) => `"${String(c || '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'unused_resources.csv';
    a.click();
  };

  const stages = data?.policy?.stages || [];

  return (
    <div className="portal-page-viewport is-fixed tab-panel-enter">
      <div className="portal-page-shell is-fill" style={{ gap: 10 }}>
        {/* Compact Filter Bar */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <SegmentedTabs<'ALL' | 'EXT' | 'AGENT'>
                value={resourceType}
                onChange={setResourceType}
                ariaLabel="미사용 자원 유형"
                items={[
                  { value: 'ALL', label: `전체 (${data?.typeCounts?.ALL ?? 0})` },
                  { value: 'EXT', label: `내선 · 녹취 (${data?.typeCounts?.EXT ?? 0})` },
                  { value: 'AGENT', label: `상담사 · AP/CTI (${data?.typeCounts?.AGENT ?? 0})` },
                ]}
              />

              <select
                className="select sm"
                style={{ width: 175 }}
                value={customer}
                onChange={(e) => setCustomer(e.target.value)}
              >
                <option value="전체">전체 고객사</option>
                {(data?.customers || []).map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>

              <input
                className="input sm"
                style={{ width: 200 }}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="번호, ID, 이름, 센터 검색..."
              />

              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, cursor: 'pointer', color: 'var(--muted)' }}>
                <input type="checkbox" checked={includeNew} onChange={(e) => setIncludeNew(e.target.checked)} />
                신규 포함
              </label>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {data?.lastSyncAt && (
                <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                  동기화: {data.lastSyncAt}
                </span>
              )}
              <button
                type="button"
                className="btn sm"
                disabled={syncing || loading}
                onClick={handleManualRefresh}
                title="최신 녹취 · AP 로그인 이력 즉시 동기화"
              >
                <RefreshCw size={12} className={syncing || loading ? 'spin' : undefined} />
                {syncing ? '동기화 중...' : '새로고침'}
              </button>
              <button type="button" className="btn sm" disabled={!items.length} onClick={exportCsv}>
                <Download size={12} /> CSV
              </button>
              {canUnifiedDelete && (
                <button
                  type="button"
                  className="btn sm danger"
                  disabled={selectedItems.length === 0}
                  onClick={() => openBulkDelete(selectedItems)}
                >
                  <Trash2 size={12} /> 선택 통합 삭제 ({selectedItems.length})
                </button>
              )}
            </div>
          </div>

          {/* Dynamic Stage Filter Chips */}
          {stages.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`btn xs ${stageId === 'ALL' ? 'primary' : ''}`}
                onClick={() => setStageId('ALL')}
              >
                전체 단계
              </button>
              {stages.map((st) => {
                const cnt = data?.stageCounts?.[st.id] ?? 0;
                const active = stageId === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    className={`btn xs ${active ? 'primary' : ''}`}
                    onClick={() => setStageId(active ? 'ALL' : st.id)}
                    style={
                      !active
                        ? {
                            borderColor: `color-mix(in srgb, ${st.color} 40%, var(--border))`,
                          }
                        : undefined
                    }
                  >
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: '50%',
                        background: active ? 'currentColor' : st.color,
                        display: 'inline-block',
                      }}
                    />
                    {st.label} ({st.minDays}일+) · {cnt}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Table */}
        <div className="table-wrap is-fit">
          <table className="data-table">
            <thead>
              <tr>
                {canUnifiedDelete && (
                  <th style={{ width: 34, textAlign: 'center' }}>
                    <input type="checkbox" checked={allChecked} onChange={toggleAll} />
                  </th>
                )}
                <th
                  ref={typeHeaderRef}
                  style={{ width: 108, position: 'relative', overflow: 'visible', zIndex: typeMenuOpen ? 35 : undefined }}
                >
                  <button
                    type="button"
                    onClick={() => setTypeMenuOpen((v) => !v)}
                    title="구분 필터 (전체 / 내선 / 상담사)"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      border: 'none',
                      background:
                        resourceType !== 'ALL'
                          ? 'color-mix(in srgb, var(--primary) 14%, transparent)'
                          : 'transparent',
                      color: resourceType !== 'ALL' ? 'var(--primary)' : 'inherit',
                      font: 'inherit',
                      fontWeight: 700,
                      padding: '2px 6px',
                      marginLeft: -6,
                      borderRadius: 6,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <span>
                      {resourceType === 'ALL'
                        ? '구분'
                        : resourceType === 'EXT'
                          ? '구분: 내선'
                          : '구분: 상담사'}
                    </span>
                    <Filter size={11} />
                    <ChevronDown size={11} />
                  </button>

                  {typeMenuOpen && (
                    <div
                      className="media-filter-popover"
                      style={{
                        left: 0,
                        top: 'calc(100% + 4px)',
                        width: 196,
                        padding: 6,
                        zIndex: 40,
                        textAlign: 'left',
                      }}
                    >
                      {(
                        [
                          { val: 'ALL' as const, label: '전체', cnt: data?.typeCounts?.ALL ?? 0 },
                          { val: 'EXT' as const, label: '내선 (녹취)', cnt: data?.typeCounts?.EXT ?? 0 },
                          { val: 'AGENT' as const, label: '상담사 (AP/CTI)', cnt: data?.typeCounts?.AGENT ?? 0 },
                        ]
                      ).map((opt) => {
                        const active = resourceType === opt.val;
                        return (
                          <button
                            key={opt.val}
                            type="button"
                            onClick={() => {
                              setResourceType(opt.val);
                              setTypeMenuOpen(false);
                            }}
                            style={{
                              width: '100%',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 8,
                              padding: '6px 8px',
                              border: 'none',
                              borderRadius: 6,
                              cursor: 'pointer',
                              fontSize: 12,
                              fontWeight: active ? 700 : 500,
                              background: active
                                ? 'color-mix(in srgb, var(--primary) 14%, transparent)'
                                : 'transparent',
                              color: active ? 'var(--primary)' : 'var(--fg)',
                            }}
                          >
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              <span style={{ width: 13, display: 'inline-flex', justifyContent: 'center' }}>
                                {active && <Check size={12} />}
                              </span>
                              {opt.label}
                            </span>
                            <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                              {opt.cnt}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </th>
                <th style={{ width: 145 }}>고객사</th>
                <th style={{ width: 140 }}>번호 / ID</th>
                <th>이름 · 연결 정보</th>
                <th style={{ width: 135 }}>최종 활동일</th>
                <th style={{ width: 150 }}>미사용 일수</th>
                {showActionsCol && <th style={{ width: 130, textAlign: 'right' }}>작업</th>}
              </tr>
            </thead>
            <tbody>
              {loading && !data ? (
                <tr>
                  <td colSpan={colSpan} style={{ textAlign: 'center', padding: 36, color: 'var(--muted)' }}>
                    <Loader2 size={16} className="spin" style={{ verticalAlign: 'middle', marginRight: 6 }} />
                    미사용 자원 목록 불러오는 중...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={colSpan} style={{ textAlign: 'center', padding: 36, color: 'var(--muted)' }}>
                    표시할 미사용 자원이 없습니다.
                  </td>
                </tr>
              ) : (
                items.map((it, idx) => {
                  const linkParts: string[] = [];
                  if (it.resourceType === 'AGENT' && it.extNum) linkParts.push(`내선 ${it.extNum}`);
                  if (it.ctiLoginId) linkParts.push(`CTI ${it.ctiLoginId}`);
                  if (it.apAgentId && it.apAgentId !== it.resourceKey) linkParts.push(`AP ${it.apAgentId}`);
                  if (it.personEmpId && it.personEmpId !== it.resourceKey) linkParts.push(`사번 ${it.personEmpId}`);

                  return (
                    <tr
                      key={it.id}
                      className={selectedIds.has(it.id) ? 'selected-row' : ''}
                      {...(canUnifiedDelete ? unusedRangeSel.getRowProps(idx) : {})}
                    >
                      {canUnifiedDelete && (
                        <td
                          className="cb-select-cell"
                          {...unusedRangeSel.getCellProps(it.id, idx)}
                        >
                          <input
                            type="checkbox"
                            checked={selectedIds.has(it.id)}
                            {...unusedRangeSel.getInputProps(it.id)}
                          />
                        </td>
                      )}
                      <td>
                        <button
                          type="button"
                          onClick={() =>
                            setResourceType((prev) =>
                              prev === it.resourceType ? 'ALL' : (it.resourceType as 'EXT' | 'AGENT')
                            )
                          }
                          title={
                            resourceType === it.resourceType
                              ? '클릭하여 구분 필터 해제 (전체 보기)'
                              : `클릭하여 '${it.resourceType === 'EXT' ? '내선' : '상담사'}'만 필터링`
                          }
                          className={`pill ${it.resourceType === 'EXT' ? 'ok' : 'neutral'}`}
                          style={{ border: 'none', cursor: 'pointer' }}
                        >
                          {it.resourceType === 'EXT' ? '내선' : '상담사'}
                        </button>
                      </td>
                      <td style={{ fontWeight: 600 }}>{it.customerName || '-'}</td>
                      <td className="mono" style={{ fontWeight: 700 }}>{it.resourceKey}</td>
                      <td>
                        <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                          {it.displayName && it.displayName !== it.resourceKey ? it.displayName : '-'}
                        </div>
                        {linkParts.length > 0 && (
                          <div className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                            {linkParts.join(' · ')}
                          </div>
                        )}
                      </td>
                      <td className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }} title={buildUnusedTooltip(it)}>
                        {it.lastActiveAt || `기록 없음 (${it.capDays}일+)`}
                      </td>
                      <td>
                        <UnusedIdleBadge item={it} showStage />
                      </td>
                      {showActionsCol && (
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'inline-flex', gap: 4 }}>
                            {canLookup && (
                              <button
                                type="button"
                                className="btn xs"
                                onClick={() => onSearchResource(it.resourceKey, it.customerName || '전체')}
                                title="통합 검색에서 상세 조회"
                              >
                                <Search size={11} /> 조회
                              </button>
                            )}
                            {canUnifiedDelete && (
                              <button
                                type="button"
                                className="btn xs danger"
                                onClick={() => openBulkDelete([it])}
                                title="연관 자원(녹취·STT·AP·Person·Config·OXE) 통합 삭제"
                              >
                                <Trash2 size={11} /> 삭제
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <UnusedUnifiedDeleteModal
        open={deleteTargets.length > 0}
        items={deleteTargets}
        canProvisionWrite={canProvisionWrite}
        canPersonManage={canPersonManage}
        canApRead={canApRead}
        canMediaWrite={canMediaWrite}
        onClose={() => setDeleteTargets([])}
        onDeleted={() => {
          void loadData();
        }}
      />
    </div>
  );
};

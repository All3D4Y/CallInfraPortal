import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Check,
  LayoutGrid,
  List,
  Pencil,
  Radio,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { SnapshotMetaDto } from '../../types/portal';

interface Props {
  open: boolean;
  mode: 'left' | 'right';
  snapshots: SnapshotMetaDto[];
  selectedId: string;
  otherSelectedId?: string;
  canRestore?: boolean;
  onSelect: (id: string) => void;
  onRename: (id: string, newLabel: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onClose: () => void;
}

const VIEW_STORAGE_KEY = 'call_infra_snapshot_picker_view';

function formatCategoryBrief(counts?: Record<string, number>): string {
  if (!counts) return '';
  const priority = ['Person', 'Agent Login', 'Agent DN', 'Place', 'ACD Position', 'Agent Group'];
  const parts: string[] = [];
  for (const key of priority) {
    if (counts[key]) parts.push(`${key} ${counts[key]}`);
    if (parts.length >= 3) break;
  }
  return parts.join(' · ');
}

function getKindSearchText(kind?: string): string {
  if (kind === 'AUTO') return '자동 auto';
  if (kind === 'CKPT') return '안전백업 ckpt';
  return '수동 manual';
}

function renderKindBadge(kind?: string) {
  if (kind === 'AUTO') {
    return (
      <span className="pill ok" style={{ fontSize: 10, padding: '1px 6px' }}>
        자동
      </span>
    );
  }
  if (kind === 'CKPT') {
    return (
      <span className="pill warn" style={{ fontSize: 10, padding: '1px 6px' }}>
        안전백업
      </span>
    );
  }
  return null;
}

export const SnapshotPickerModal: React.FC<Props> = ({
  open,
  mode,
  snapshots,
  selectedId,
  otherSelectedId,
  canRestore = true,
  onSelect,
  onRename,
  onDelete,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() => {
    try {
      const saved = window.localStorage.getItem(VIEW_STORAGE_KEY);
      return saved === 'list' ? 'list' : 'grid';
    } catch {
      return 'grid';
    }
  });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setEditingId(null);
      setEditingLabel('');
    }
  }, [open, mode]);

  const changeViewMode = (next: 'grid' | 'list') => {
    setViewMode(next);
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {}
  };

  const filteredSnapshots = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return snapshots;
    return snapshots.filter(
      (s) =>
        (s.label || '').toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q) ||
        (s.customerScope || '').toLowerCase().includes(q) ||
        (s.createdBy || '').toLowerCase().includes(q) ||
        (s.createdAt || '').toLowerCase().includes(q) ||
        getKindSearchText(s.snapshotKind).includes(q)
    );
  }, [snapshots, query]);

  const showLiveOption =
    mode === 'right' &&
    (!query.trim() ||
      '실시간 config __live__ live 현재'.includes(query.trim().toLowerCase()) ||
      query.trim().toLowerCase().includes('live') ||
      query.trim().includes('실시간'));

  if (!open) return null;

  const startRename = (s: SnapshotMetaDto, ev: React.MouseEvent) => {
    ev.stopPropagation();
    setEditingId(s.id);
    setEditingLabel(s.label || s.id);
  };

  const cancelRename = (ev?: React.MouseEvent) => {
    ev?.stopPropagation();
    setEditingId(null);
    setEditingLabel('');
  };

  const submitRename = async (id: string, ev?: React.FormEvent | React.MouseEvent) => {
    ev?.stopPropagation();
    ev?.preventDefault();
    const trimmed = editingLabel.trim();
    if (!trimmed) return;
    setSavingId(id);
    try {
      await onRename(id, trimmed);
      setEditingId(null);
      setEditingLabel('');
    } finally {
      setSavingId(null);
    }
  };

  const handleDeleteClick = async (s: SnapshotMetaDto, ev: React.MouseEvent) => {
    ev.stopPropagation();
    await onDelete(s.id);
  };

  const pickItem = (id: string) => {
    if (editingId) return;
    onSelect(id);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ width: 920, maxWidth: 'calc(100vw - 32px)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Camera size={16} style={{ color: mode === 'left' ? 'var(--primary)' : 'var(--oxe)' }} />
            <span style={{ fontWeight: 700, fontSize: 14 }}>
              {mode === 'left' ? '기준 스냅샷 선택 (Left · 복구 원본)' : '비교 대상 선택 (Right)'}
            </span>
            <span className="pill neutral">{snapshots.length}개 저장됨</span>
          </div>
          <button type="button" className="btn xs" onClick={onClose}>
            <X size={12} /> 닫기
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="snap-picker-toolbar">
            <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
              <Search
                size={14}
                style={{ position: 'absolute', left: 10, top: 9, color: 'var(--muted)' }}
              />
              <input
                className="input"
                style={{ paddingLeft: 32, paddingRight: query ? 28 : 10 }}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && query) {
                    e.stopPropagation();
                    setQuery('');
                  }
                }}
                placeholder="스냅샷 이름, 날짜, 범위(고객사), 작성자 검색..."
                autoFocus
              />
              {query && (
                <button
                  type="button"
                  className="center-hero-modal-clear"
                  onClick={() => setQuery('')}
                  title="검색어 지우기"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <div className="snap-view-switch" role="group" aria-label="스냅샷 보기 방식">
              <button
                type="button"
                className={`snap-view-btn ${viewMode === 'grid' ? 'is-active' : ''}`}
                onClick={() => changeViewMode('grid')}
                title="아이콘 카드 보기"
              >
                <LayoutGrid size={13} />
                <span>아이콘</span>
              </button>
              <button
                type="button"
                className={`snap-view-btn ${viewMode === 'list' ? 'is-active' : ''}`}
                onClick={() => changeViewMode('list')}
                title="자세히 목록 보기"
              >
                <List size={13} />
                <span>자세히</span>
              </button>
            </div>
          </div>

          {viewMode === 'grid' ? (
            <div className="snap-picker-grid">
              {showLiveOption && (
                <div
                  role="button"
                  tabIndex={0}
                  className={`snap-picker-card is-live ${selectedId === '__LIVE__' ? 'is-picked' : ''}`}
                  onClick={() => pickItem('__LIVE__')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      pickItem('__LIVE__');
                    }
                  }}
                >
                  <div className="snap-picker-card-top">
                    <div className="snap-picker-icon is-live">
                      <Radio size={18} />
                    </div>
                    <span className="pill oxe">LIVE</span>
                  </div>
                  <div className="snap-picker-title">실시간 Config (__LIVE__)</div>
                  <div className="snap-picker-meta">현재 연결된 Config Server 실서버 상태와 즉시 비교</div>
                  {selectedId === '__LIVE__' && (
                    <div className="snap-picker-picked-check">
                      <Check size={12} />
                    </div>
                  )}
                </div>
              )}

              {filteredSnapshots.map((s) => {
                const isSelected = selectedId === s.id;
                const isOther = Boolean(otherSelectedId && otherSelectedId === s.id);
                const isEditing = editingId === s.id;
                return (
                  <div
                    key={s.id}
                    role="button"
                    tabIndex={0}
                    className={`snap-picker-card ${isSelected ? 'is-picked' : ''}`}
                    onClick={() => pickItem(s.id)}
                    onKeyDown={(e) => {
                      if (!isEditing && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        pickItem(s.id);
                      }
                    }}
                  >
                    <div className="snap-picker-card-top">
                      <div className="snap-picker-icon">
                        <Camera size={17} />
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        {renderKindBadge(s.snapshotKind)}
                        {isOther && <span className="chip" style={{ fontSize: 10 }}>반대편 선택</span>}
                        {canRestore && !isEditing && (
                          <>
                            <button
                              type="button"
                              className="btn xs"
                              style={{ padding: '2px 5px' }}
                              onClick={(ev) => startRename(s, ev)}
                              title="스냅샷 이름 수정"
                            >
                              <Pencil size={11} />
                            </button>
                            <button
                              type="button"
                              className="btn xs danger"
                              style={{ padding: '2px 5px' }}
                              onClick={(ev) => handleDeleteClick(s, ev)}
                              title="스냅샷 삭제"
                            >
                              <Trash2 size={11} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {isEditing ? (
                      <form
                        onSubmit={(ev) => submitRename(s.id, ev)}
                        onClick={(ev) => ev.stopPropagation()}
                        style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%' }}
                      >
                        <input
                          className="input sm"
                          value={editingLabel}
                          onChange={(e) => setEditingLabel(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              e.stopPropagation();
                              cancelRename();
                            }
                          }}
                          autoFocus
                        />
                        <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                          <button type="button" className="btn xs" onClick={cancelRename}>
                            취소
                          </button>
                          <button
                            type="submit"
                            className="btn xs primary"
                            disabled={savingId === s.id || !editingLabel.trim()}
                          >
                            저장
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <div className="snap-picker-title" title={s.label || s.id}>
                          {s.label || s.id}
                        </div>
                        <div className="snap-picker-meta">
                          <span className="mono">{s.createdAt}</span>
                          <span>
                            {s.customerScope || '전체'} · {s.totalObjects.toLocaleString()}건
                          </span>
                        </div>
                      </>
                    )}

                    {isSelected && (
                      <div className="snap-picker-picked-check">
                        <Check size={12} />
                      </div>
                    )}
                  </div>
                );
              })}

              {filteredSnapshots.length === 0 && !showLiveOption && (
                <div style={{ gridColumn: '1 / -1', padding: 36, textAlign: 'center', color: 'var(--muted)' }}>
                  조건에 맞는 스냅샷이 없습니다.
                </div>
              )}
            </div>
          ) : (
            <div className="table-wrap" style={{ maxHeight: 430 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: 34 }} />
                    <th>스냅샷 이름</th>
                    <th style={{ width: 145 }}>생성 일시</th>
                    <th style={{ width: 105 }}>범위</th>
                    <th>객체 · 구성</th>
                    <th style={{ width: 105 }}>용량 · 작성자</th>
                    {canRestore && <th style={{ width: 88, textAlign: 'right' }}>관리</th>}
                  </tr>
                </thead>
                <tbody>
                  {showLiveOption && (
                    <tr
                      className={selectedId === '__LIVE__' ? 'selected-row' : ''}
                      style={{ cursor: 'pointer' }}
                      onClick={() => pickItem('__LIVE__')}
                    >
                      <td style={{ textAlign: 'center' }}>
                        {selectedId === '__LIVE__' && <Check size={14} style={{ color: 'var(--oxe)' }} />}
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                          <span className="pill oxe">LIVE</span>
                          <span>실시간 Config (__LIVE__)</span>
                        </div>
                      </td>
                      <td className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>실시간</td>
                      <td>전체</td>
                      <td style={{ fontSize: 11.5, color: 'var(--muted)' }}>현재 Config Server 기준 즉시 조회</td>
                      <td>-</td>
                      {canRestore && <td />}
                    </tr>
                  )}

                  {filteredSnapshots.map((s) => {
                    const isSelected = selectedId === s.id;
                    const isOther = Boolean(otherSelectedId && otherSelectedId === s.id);
                    const isEditing = editingId === s.id;
                    return (
                      <tr
                        key={s.id}
                        className={isSelected ? 'selected-row' : ''}
                        style={{ cursor: 'pointer' }}
                        onClick={() => pickItem(s.id)}
                      >
                        <td style={{ textAlign: 'center' }}>
                          {isSelected && <Check size={14} style={{ color: 'var(--primary)' }} />}
                        </td>
                        <td>
                          {isEditing ? (
                            <form
                              onSubmit={(ev) => submitRename(s.id, ev)}
                              onClick={(ev) => ev.stopPropagation()}
                              style={{ display: 'flex', alignItems: 'center', gap: 4 }}
                            >
                              <input
                                className="input sm"
                                style={{ flex: 1 }}
                                value={editingLabel}
                                onChange={(e) => setEditingLabel(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') {
                                    e.stopPropagation();
                                    cancelRename();
                                  }
                                }}
                                autoFocus
                              />
                              <button
                                type="submit"
                                className="btn xs primary"
                                disabled={savingId === s.id || !editingLabel.trim()}
                              >
                                저장
                              </button>
                              <button type="button" className="btn xs" onClick={cancelRename}>
                                취소
                              </button>
                            </form>
                          ) : (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span style={{ fontWeight: 700 }}>{s.label || s.id}</span>
                              {renderKindBadge(s.snapshotKind)}
                              {isOther && <span className="chip" style={{ fontSize: 10 }}>반대편 선택</span>}
                            </div>
                          )}
                        </td>
                        <td className="mono" style={{ fontSize: 11 }}>{s.createdAt}</td>
                        <td>
                          <span className="chip">{s.customerScope || '전체'}</span>
                        </td>
                        <td style={{ fontSize: 11.5 }}>
                          <span className="mono" style={{ fontWeight: 700 }}>
                            {s.totalObjects.toLocaleString()}건
                          </span>
                          <span style={{ color: 'var(--muted)', marginLeft: 6 }}>
                            {formatCategoryBrief(s.countsByCategory)}
                          </span>
                        </td>
                        <td style={{ fontSize: 11, color: 'var(--muted)' }}>
                          {(s.sizeBytes / 1024).toFixed(0)}KB · {s.createdBy}
                        </td>
                        {canRestore && (
                          <td style={{ textAlign: 'right' }} onClick={(ev) => ev.stopPropagation()}>
                            <div style={{ display: 'inline-flex', gap: 4 }}>
                              <button
                                type="button"
                                className="btn xs"
                                onClick={(ev) => startRename(s, ev)}
                                title="이름 수정"
                              >
                                <Pencil size={11} />
                              </button>
                              <button
                                type="button"
                                className="btn xs danger"
                                onClick={(ev) => handleDeleteClick(s, ev)}
                                title="삭제"
                              >
                                <Trash2 size={11} />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}

                  {filteredSnapshots.length === 0 && !showLiveOption && (
                    <tr>
                      <td colSpan={canRestore ? 7 : 6} style={{ textAlign: 'center', padding: 32, color: 'var(--muted)' }}>
                        조건에 맞는 스냅샷이 없습니다.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

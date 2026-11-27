import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Camera,
  CheckSquare,
  GitCompare,
  History,
  RotateCcw,
  Square,
  Trash2,
} from 'lucide-react';
import { api } from '../api/client';
import { useToast } from '../components/Toast';
import {
  CustomerDto,
  DiffEntryDto,
  SnapshotDiffResponse,
  SnapshotMetaDto,
} from '../types/portal';

interface Props {
  customers: CustomerDto[];
  canRestore?: boolean;
}

const LIST_LIKE_FIELDS = new Set(['dns', 'places', 'agents', 'agentLogins', 'agentGroups', 'dnGroups', 'placeGroups', 'dnNumbers', 'assignedPersons', 'skills']);

function computeListTokenDiff(beforeVal: string, afterVal: string): { added: string[]; removed: string[] } | null {
  const bParts = (beforeVal || '').split(',').map((s) => s.trim()).filter(Boolean);
  const aParts = (afterVal || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (bParts.length <= 1 && aParts.length <= 1) return null;
  const bSet = new Set(bParts);
  const aSet = new Set(aParts);
  return {
    added: aParts.filter((x) => !bSet.has(x)),
    removed: bParts.filter((x) => !aSet.has(x)),
  };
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
  const [label, setLabel] = useState('');
  const [captureCust, setCaptureCust] = useState('전체');
  const [includeGs, setIncludeGs] = useState(true);

  // Diff controls
  const [leftId, setLeftId] = useState('');
  const [rightId, setRightId] = useState('__LIVE__');
  const [diffCustFilter, setDiffCustFilter] = useState('전체');
  const [diffCategory, setDiffCategory] = useState('ALL');
  const [diffSearch, setDiffSearch] = useState('');
  const [onlyChanged, setOnlyChanged] = useState(true);
  const [typeFilter, setTypeFilter] = useState<'ALL' | DiffEntryDto['diffType']>('ALL');

  const [diffResp, setDiffResp] = useState<SnapshotDiffResponse | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<DiffEntryDto | null>(null);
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

  const handleCapture = async () => {
    setBusy(true);
    try {
      const res = await api.captureSnapshot(
        label.trim() || `수동_${new Date().toISOString().slice(0, 16).replace('T', ' ')}`,
        captureCust === '전체' ? '' : captureCust,
        includeGs
      );
      setLabel('');
      await loadList();
      setLeftId(res.meta.id);
      notify(`스냅샷 저장 완료: ${res.meta.totalObjects}개 객체 (${res.elapsedSeconds}초)`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSnap = async (id: string) => {
    if (!window.confirm(`스냅샷 '${id}'를 삭제하시겠습니까?`)) return;
    try {
      await api.deleteSnapshot(id);
      await loadList();
      if (leftId === id) setLeftId('');
      notify('스냅샷 삭제 완료', 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    }
  };

  const handleDiff = async () => {
    if (!leftId || !rightId) return notify('비교할 Left 및 Right 소스를 선택하세요.', 'warn');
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
      setSelectedEntry(resp.entries[0] || null);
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
    if (keys.length === 0) return notify('복원할 Diff 항목을 체크하세요.', 'warn');
    if (
      !dryRun &&
      !window.confirm(
        `기준 스냅샷 '${leftId}' 상태로 선택한 ${keys.length}건을 실제 Config Server에 복원하시겠습니까?`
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

  const badgeStyle = (t: DiffEntryDto['diffType']) => {
    if (t === 'ADDED') return 'ok';
    if (t === 'REMOVED') return 'err';
    if (t === 'MODIFIED') return 'warn';
    return '';
  };

  const checkedCount = Object.values(selectedKeys).filter(Boolean).length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div className="sub-header">
        <div className="block-title-group">
          <span className="block-accent" />
          <span className="block-title">Config 스냅샷 · 변경 비교 · 복구</span>
          <span className="block-subtitle">
            기준(Left/Before) vs 비교(Right/After) 필드 단위 Side-by-Side 비교 및 선택 복원
          </span>
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            className="input sm"
            style={{ width: 190 }}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="스냅샷 라벨 (예: 작업전)"
          />
          <select className="select sm" style={{ width: 150 }} value={captureCust} onChange={(e) => setCaptureCust(e.target.value)}>
            <option value="전체">전체 객체</option>
            {customers.map((c) => (
              <option key={c.name} value={c.name}>{c.name}</option>
            ))}
          </select>
          {canRestore ? (
            <>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5 }}>
                <input type="checkbox" checked={includeGs} onChange={(e) => setIncludeGs(e.target.checked)} />
                Group/Script
              </label>
              <button className="btn sm primary" disabled={busy} onClick={handleCapture}>
                <Camera size={12} /> 현재 Config 스냅샷 저장
              </button>
            </>
          ) : (
            <span className="pill warn">조회 · Diff 전용 권한 (캡처/삭제/복원 잠금)</span>
          )}
        </div>
      </div>

      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'grid',
          gridTemplateColumns: '290px 1fr',
          gap: 10,
          padding: 12,
          overflow: 'hidden',
        }}
      >
        {/* LEFT: Snapshot List */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          <div className="block-header">
            <div className="block-title-group">
              <History size={14} />
              <span className="block-title">스냅샷 목록 ({snapshots.length})</span>
            </div>
          </div>
          <div style={{ flex: 1, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 7 }}>
            {snapshots.map((s) => (
              <div
                key={s.id}
                style={{
                  padding: 9,
                  borderRadius: 7,
                  border: `1px solid ${leftId === s.id ? 'var(--primary)' : rightId === s.id ? 'var(--oxe)' : 'var(--border)'}`,
                  background: leftId === s.id ? 'var(--chip-bg)' : 'var(--surface-alt)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3 }}>
                  <span style={{ fontWeight: 700, fontSize: 12 }}>{s.label || s.id}</span>
                  {canRestore && (
                    <button className="btn xs danger" onClick={() => handleDeleteSnap(s.id)} title="삭제">
                      <Trash2 size={10} />
                    </button>
                  )}
                </div>
                <div className="mono" style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                  {s.createdAt} · {s.totalObjects}건 · {(s.sizeBytes / 1024).toFixed(0)}KB
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 6 }}>
                  범위: {s.customerScope || '전체'} · {s.createdBy}
                </div>
                <div style={{ display: 'flex', gap: 5 }}>
                  <button className={`btn xs ${leftId === s.id ? 'primary' : ''}`} onClick={() => setLeftId(s.id)}>
                    Left (기준)
                  </button>
                  <button className={`btn xs ${rightId === s.id ? 'oxe' : ''}`} onClick={() => setRightId(s.id)}>
                    Right (비교)
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* RIGHT: Diff + Side-by-Side Field Inspector + Restore */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0 }}>
          {/* Filter / Compare Controls */}
          <div className="card" style={{ display: 'flex', flexWrap: 'wrap', gap: 7, alignItems: 'center' }}>
            <select className="select sm" style={{ width: 205 }} value={leftId} onChange={(e) => setLeftId(e.target.value)}>
              <option value="">-- 기준 Left (복구원본) --</option>
              {snapshots.map((s) => (
                <option key={s.id} value={s.id}>{s.label || s.id} ({s.createdAt})</option>
              ))}
            </select>
            <span style={{ fontWeight: 700, color: 'var(--muted)' }}>vs</span>
            <select className="select sm" style={{ width: 205 }} value={rightId} onChange={(e) => setRightId(e.target.value)}>
              <option value="__LIVE__">실시간 Config (__LIVE__)</option>
              {snapshots.map((s) => (
                <option key={s.id} value={s.id}>{s.label || s.id} ({s.createdAt})</option>
              ))}
            </select>
            <select className="select sm" style={{ width: 135 }} value={diffCustFilter} onChange={(e) => setDiffCustFilter(e.target.value)}>
              <option value="전체">전체 고객사</option>
              {customers.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
            </select>
            <select className="select sm" style={{ width: 120 }} value={diffCategory} onChange={(e) => setDiffCategory(e.target.value)}>
              <option value="ALL">전체 분류</option>
              <option value="Agent DN">Agent DN</option>
              <option value="ACD Position">ACD Position</option>
              <option value="RSI">RSI</option>
              <option value="VQueue">VQueue</option>
              <option value="Place">Place</option>
              <option value="Agent Login">Agent Login</option>
              <option value="Person">Person</option>
              <option value="Place Group">Place Group</option>
              <option value="Agent Group">Agent Group</option>
              <option value="DN Group">DN Group</option>
              <option value="Script">Script</option>
            </select>
            <input
              className="input sm"
              style={{ flex: 1, minWidth: 140 }}
              value={diffSearch}
              onChange={(e) => setDiffSearch(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleDiff(); }}
              placeholder="키/이름/필드값 검색..."
            />
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5 }}>
              <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} />
              변경만
            </label>
            <button className="btn sm primary" disabled={busy} onClick={handleDiff}>
              <GitCompare size={12} /> 차이 비교
            </button>
          </div>

          {/* Clickable Summary Filter Pills + Restore Controls */}
          {diffResp && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                <button
                  className={`btn xs ${typeFilter === 'ALL' ? 'primary' : ''}`}
                  onClick={() => setTypeFilter('ALL')}
                >
                  전체 ({diffResp.entries.length})
                </button>
                <button
                  className={`btn xs ${typeFilter === 'ADDED' ? 'primary' : ''}`}
                  onClick={() => setTypeFilter('ADDED')}
                >
                  + 추가 ({diffResp.addedCount})
                </button>
                <button
                  className={`btn xs ${typeFilter === 'REMOVED' ? 'danger' : ''}`}
                  onClick={() => setTypeFilter('REMOVED')}
                >
                  - 삭제 ({diffResp.removedCount})
                </button>
                <button
                  className={`btn xs ${typeFilter === 'MODIFIED' ? 'warn' : ''}`}
                  onClick={() => setTypeFilter('MODIFIED')}
                >
                  ~ 수정 ({diffResp.modifiedCount})
                </button>
                {!onlyChanged && (
                  <button
                    className={`btn xs ${typeFilter === 'UNCHANGED' ? 'primary' : ''}`}
                    onClick={() => setTypeFilter('UNCHANGED')}
                  >
                    = 동일 ({diffResp.unchangedCount})
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="chip">선택 {checkedCount}건</span>
                {canRestore && (
                  <>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5 }}>
                      <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} />
                      Dry-Run (모의 복구)
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5 }}>
                      <input type="checkbox" checked={deleteAdded} onChange={(e) => setDeleteAdded(e.target.checked)} />
                      추가 객체 삭제 포함
                    </label>
                    <button className={`btn sm ${dryRun ? '' : 'danger'}`} disabled={busy} onClick={handleRestore}>
                      <RotateCcw size={12} />
                      {dryRun ? '선택 Dry-Run' : '기준 스냅샷으로 복원'}
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Split Diff Table + Side-by-Side Inspector */}
          <div
            style={{
              flex: 1,
              minHeight: 0,
              display: 'grid',
              gridTemplateColumns: selectedEntry ? '1fr 440px' : '1fr',
              gap: 10,
            }}
          >
            <div className="table-wrap">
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
                    <th>상태</th>
                    <th>분류</th>
                    <th>객체 키 / 이름</th>
                    <th>고객사</th>
                    <th>변경 필드 / 요약</th>
                  </tr>
                </thead>
                <tbody>
                  {!diffResp ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', color: 'var(--muted)', padding: 36 }}>
                        좌측에서 기준 스냅샷(Left)과 비교 대상(Right)을 선택 후 [차이 비교]를 누르세요.
                      </td>
                    </tr>
                  ) : visibleEntries.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', color: 'var(--muted)', padding: 36 }}>
                        조건에 해당하는 변경 내역이 없습니다.
                      </td>
                    </tr>
                  ) : (
                    visibleEntries.map((e) => {
                      const isSel = selectedEntry?.identityKey === e.identityKey;
                      return (
                        <tr
                          key={e.identityKey}
                          className={isSel ? 'selected-row' : ''}
                          onClick={() => setSelectedEntry(e)}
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
                          <td className="mono" style={{ fontWeight: 700 }}>{e.naturalKey}</td>
                          <td>{e.customerInferred || '-'}</td>
                          <td style={{ fontSize: 11.5 }}>
                            {e.fieldDiffs && e.fieldDiffs.length > 0 ? (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                                {e.fieldDiffs.map((f) => (
                                  <span key={f.field} className="chip mono" style={{ fontSize: 10.5 }}>
                                    {f.field}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span style={{ color: 'var(--muted)' }}>{e.summary}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Side-by-Side Before / After Inspector */}
            {selectedEntry && (
              <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8, minHeight: 0, overflow: 'auto' }}>
                <div className="block-header" style={{ marginBottom: 0 }}>
                  <div className="block-title-group">
                    <span className={`pill ${badgeStyle(selectedEntry.diffType)}`}>
                      {DIFF_TYPE_LABEL[selectedEntry.diffType]}
                    </span>
                    <span className="block-title mono">{selectedEntry.naturalKey}</span>
                  </div>
                  <button className="btn xs" onClick={() => setSelectedEntry(null)}>닫기</button>
                </div>

                <div
                  style={{
                    padding: 8,
                    borderRadius: 6,
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    fontSize: 11,
                  }}
                >
                  <div style={{ color: 'var(--muted)' }}>
                    객체 ID: <span className="mono">{selectedEntry.identityKey}</span> · 고객사: {selectedEntry.customerInferred || '-'}
                  </div>
                  {(selectedEntry.beforeFolderPath || selectedEntry.afterFolderPath) && (
                    <div style={{ marginTop: 4, lineHeight: 1.5 }}>
                      <div>
                        <strong>Before 경로:</strong>{' '}
                        <span className="mono" style={{ color: selectedEntry.beforeFolderPath !== selectedEntry.afterFolderPath ? 'var(--err-fg)' : 'var(--text)' }}>
                          {selectedEntry.beforeFolderPath || '(없음)'}
                        </span>
                      </div>
                      <div>
                        <strong>After 경로:</strong>{' '}
                        <span className="mono" style={{ color: selectedEntry.beforeFolderPath !== selectedEntry.afterFolderPath ? 'var(--ok-fg)' : 'var(--text)' }}>
                          {selectedEntry.afterFolderPath || '(없음)'}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {selectedEntry.fieldDiffs && selectedEntry.fieldDiffs.length > 0 ? (
                  <div className="table-wrap" style={{ flex: 1 }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th style={{ width: 95 }}>필드</th>
                          <th>기준 Left (Before)</th>
                          <th>비교 Right (After)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedEntry.fieldDiffs.map((f) => {
                          const tokenDiff = LIST_LIKE_FIELDS.has(f.field)
                            ? computeListTokenDiff(f.beforeVal, f.afterVal)
                            : null;
                          return (
                            <React.Fragment key={f.field}>
                              <tr>
                                <td className="mono" style={{ fontWeight: 700, fontSize: 11 }}>{f.field}</td>
                                <td
                                  className="mono"
                                  style={{
                                    fontSize: 11,
                                    wordBreak: 'break-all',
                                    background: f.beforeVal ? 'var(--err-bg)' : undefined,
                                    color: f.beforeVal ? 'var(--err-fg)' : 'var(--muted)',
                                  }}
                                >
                                  {f.beforeVal || '(빈 값)'}
                                </td>
                                <td
                                  className="mono"
                                  style={{
                                    fontSize: 11,
                                    wordBreak: 'break-all',
                                    background: f.afterVal ? 'var(--ok-bg)' : undefined,
                                    color: f.afterVal ? 'var(--ok-fg)' : 'var(--muted)',
                                  }}
                                >
                                  {f.afterVal || '(빈 값)'}
                                </td>
                              </tr>
                              {tokenDiff && (tokenDiff.added.length > 0 || tokenDiff.removed.length > 0) && (
                                <tr>
                                  <td style={{ fontSize: 10.5, color: 'var(--muted)' }}>항목 변화</td>
                                  <td colSpan={2} style={{ fontSize: 11 }}>
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                                      {tokenDiff.removed.map((r) => (
                                        <span key={'rem-' + r} className="pill err mono">- {r}</span>
                                      ))}
                                      {tokenDiff.added.map((a) => (
                                        <span key={'add-' + a} className="pill ok mono">+ {a}</span>
                                      ))}
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div style={{ color: 'var(--muted)', fontSize: 12, padding: 12 }}>
                    {selectedEntry.summary || '세부 필드 차이 없음'}
                  </div>
                )}
              </div>
            )}
          </div>

          {restoreLogs.length > 0 && (
            <div className="card" style={{ height: 125, display: 'flex', flexDirection: 'column' }}>
              <div className="console-box" style={{ flex: 1 }}>{restoreLogs.join('\n')}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

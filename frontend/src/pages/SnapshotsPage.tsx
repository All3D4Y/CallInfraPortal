import React, { useCallback, useEffect, useState } from 'react';
import { Camera, GitCompare, History, RotateCcw, Trash2 } from 'lucide-react';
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
}

export const SnapshotsPage: React.FC<Props> = ({ customers }) => {
  const { notify } = useToast();

  const [snapshots, setSnapshots] = useState<SnapshotMetaDto[]>([]);
  const [label, setLabel] = useState('');
  const [captureCust, setCaptureCust] = useState('전체');
  const [includeGs, setIncludeGs] = useState(true);

  // Diff
  const [leftId, setLeftId] = useState('');
  const [rightId, setRightId] = useState('__LIVE__');
  const [diffCustFilter, setDiffCustFilter] = useState('전체');
  const [diffCategory, setDiffCategory] = useState('ALL');
  const [diffSearch, setDiffSearch] = useState('');
  const [onlyChanged, setOnlyChanged] = useState(true);
  const [diffResp, setDiffResp] = useState<SnapshotDiffResponse | null>(null);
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
      setSelectedKeys({});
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

  const badgeStyle = (t: DiffEntryDto['diffType']) => {
    if (t === 'ADDED') return 'ok';
    if (t === 'REMOVED') return 'err';
    if (t === 'MODIFIED') return 'warn';
    return '';
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div className="sub-header">
        <div className="block-title-group">
          <span className="block-accent" />
          <span className="block-title">Config 스냅샷 · 변경 비교 · 복구</span>
          <span className="block-subtitle">
            PostgreSQL 저장 스냅샷 간 비교 또는 실시간 Config(__LIVE__)와 비교 후 선택 복구
          </span>
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <input
            className="input sm"
            style={{ width: 200 }}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="스냅샷 라벨 (예: 작업전 백업)"
          />
          <select className="select sm" style={{ width: 150 }} value={captureCust} onChange={(e) => setCaptureCust(e.target.value)}>
            <option value="전체">전체 객체</option>
            {customers.map((c) => (
              <option key={c.name} value={c.name}>{c.name}</option>
            ))}
          </select>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5 }}>
            <input type="checkbox" checked={includeGs} onChange={(e) => setIncludeGs(e.target.checked)} />
            Group/Script
          </label>
          <button className="btn sm primary" disabled={busy} onClick={handleCapture}>
            <Camera size={12} /> 현재 Config 스냅샷 저장
          </button>
        </div>
      </div>

      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'grid',
          gridTemplateColumns: '340px 1fr',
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
              <span className="block-title">저장된 스냅샷 ({snapshots.length})</span>
            </div>
          </div>
          <div style={{ flex: 1, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 7 }}>
            {snapshots.map((s) => (
              <div
                key={s.id}
                style={{
                  padding: 9,
                  borderRadius: 7,
                  border: `1px solid ${leftId === s.id ? 'var(--primary)' : 'var(--border)'}`,
                  background: leftId === s.id ? 'var(--chip-bg)' : 'var(--surface-alt)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3 }}>
                  <span style={{ fontWeight: 700, fontSize: 12.5 }}>{s.label || s.id}</span>
                  <button className="btn xs danger" onClick={() => handleDeleteSnap(s.id)} title="삭제">
                    <Trash2 size={10} />
                  </button>
                </div>
                <div className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                  {s.createdAt} · {s.totalObjects}객체 · {(s.sizeBytes / 1024).toFixed(0)}KB
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 6 }}>
                  범위: {s.customerScope || '전체'} · 생성: {s.createdBy}
                </div>
                <div style={{ display: 'flex', gap: 5 }}>
                  <button className={`btn xs ${leftId === s.id ? 'primary' : ''}`} onClick={() => setLeftId(s.id)}>
                    기준(Left) 지정
                  </button>
                  <button className={`btn xs ${rightId === s.id ? 'oxe' : ''}`} onClick={() => setRightId(s.id)}>
                    비교(Right) 지정
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* RIGHT: Diff + Restore */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0 }}>
          <div className="card" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <select className="select sm" style={{ width: 210 }} value={leftId} onChange={(e) => setLeftId(e.target.value)}>
              <option value="">-- 기준 (Left/복구원본) --</option>
              {snapshots.map((s) => (
                <option key={s.id} value={s.id}>{s.label || s.id} ({s.createdAt})</option>
              ))}
            </select>
            <span>vs</span>
            <select className="select sm" style={{ width: 210 }} value={rightId} onChange={(e) => setRightId(e.target.value)}>
              <option value="__LIVE__">실시간 Config (__LIVE__)</option>
              {snapshots.map((s) => (
                <option key={s.id} value={s.id}>{s.label || s.id} ({s.createdAt})</option>
              ))}
            </select>
            <select className="select sm" style={{ width: 130 }} value={diffCustFilter} onChange={(e) => setDiffCustFilter(e.target.value)}>
              <option value="전체">전체 고객사</option>
              {customers.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
            </select>
            <select className="select sm" style={{ width: 110 }} value={diffCategory} onChange={(e) => setDiffCategory(e.target.value)}>
              <option value="ALL">전체 분류</option>
              <option value="DN">DN</option>
              <option value="Place">Place</option>
              <option value="Agent Login">Agent Login</option>
              <option value="Person">Person</option>
            </select>
            <input
              className="input sm"
              style={{ width: 150 }}
              value={diffSearch}
              onChange={(e) => setDiffSearch(e.target.value)}
              placeholder="키/이름 필터..."
            />
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5 }}>
              <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} />
              변경만 보기
            </label>
            <button className="btn sm primary" disabled={busy} onClick={handleDiff}>
              <GitCompare size={12} /> 차이 비교
            </button>
          </div>

          {diffResp && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', gap: 6 }}>
                <span className="pill ok">+추가 {diffResp.addedCount}</span>
                <span className="pill err">-삭제(Left에 존재) {diffResp.removedCount}</span>
                <span className="pill warn">~수정 {diffResp.modifiedCount}</span>
                <span className="pill">=동일 {diffResp.unchangedCount}</span>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5 }}>
                  <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} />
                  Dry-Run (모의 복구)
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5 }}>
                  <input type="checkbox" checked={deleteAdded} onChange={(e) => setDeleteAdded(e.target.checked)} />
                  추가된 객체 삭제 포함
                </label>
                <button className={`btn sm ${dryRun ? '' : 'danger'}`} disabled={busy} onClick={handleRestore}>
                  <RotateCcw size={12} />
                  {dryRun ? '선택 항목 Dry-Run' : '기준 스냅샷으로 Config 복원'}
                </button>
              </div>
            </div>
          )}

          <div className="table-wrap" style={{ flex: 1 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: 32 }}>선택</th>
                  <th>상태</th>
                  <th>분류</th>
                  <th>키 / 이름</th>
                  <th>고객사</th>
                  <th>변경 요약 / 필드 차이</th>
                </tr>
              </thead>
              <tbody>
                {!diffResp ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', color: 'var(--muted)', padding: 36 }}>
                      좌측에서 기준 스냅샷을 고르고 [차이 비교]를 누르세요.
                    </td>
                  </tr>
                ) : (
                  diffResp.entries.map((e) => (
                    <tr key={e.identityKey}>
                      <td style={{ textAlign: 'center' }}>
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
                      <td><span className={`pill ${badgeStyle(e.diffType)}`}>{e.diffType}</span></td>
                      <td>{e.category}</td>
                      <td className="mono" style={{ fontWeight: 700 }}>{e.naturalKey}</td>
                      <td>{e.customerInferred || '-'}</td>
                      <td style={{ fontSize: 11.5 }}>
                        <div>{e.summary}</div>
                        {e.fieldDiffs && e.fieldDiffs.length > 0 && (
                          <div className="mono" style={{ color: 'var(--muted)', fontSize: 11 }}>
                            {e.fieldDiffs.map((f) => `${f.field}: "${f.beforeVal}" → "${f.afterVal}"`).join(' | ')}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {restoreLogs.length > 0 && (
            <div className="card" style={{ height: 140, display: 'flex', flexDirection: 'column' }}>
              <div className="console-box" style={{ flex: 1 }}>{restoreLogs.join('\n')}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

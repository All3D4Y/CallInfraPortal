import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Camera, Download, Eye, GitCompare, History, RotateCcw, Search, Table2, X } from 'lucide-react';
import { api } from '../../api/client';
import { useToast } from '../Toast';
import {
  DialPlanBackupMetaDto,
  DialPlanBackupPreviewResponse,
  DialPlanDatabaseDto,
} from '../../types/portal';

interface Props {
  open: boolean;
  canWrite?: boolean;
  onClose: () => void;
  onRestored: (db: DialPlanDatabaseDto) => void;
}

const CHANGE_BADGE: Record<string, { label: string; cls: string }> = {
  ADDED: { label: '+ 신규(현재 추가됨)', cls: 'ok' },
  REMOVED: { label: '- 삭제(현재 없음)', cls: 'err' },
  MODIFIED: { label: '~ 변경됨', cls: 'warn' },
  UNCHANGED: { label: '= 동일', cls: 'neutral' },
};

export const BackupRestoreModal: React.FC<Props> = ({
  open,
  canWrite = true,
  onClose,
  onRestored,
}) => {
  const { notify } = useToast();
  const [items, setItems] = useState<DialPlanBackupMetaDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [restoringId, setRestoringId] = useState<number | null>(null);

  // Manual version capture
  const [memoInput, setMemoInput] = useState('');
  const [creating, setCreating] = useState(false);

  // Preview pane
  const [previewLoadingId, setPreviewLoadingId] = useState<number | null>(null);
  const [preview, setPreview] = useState<DialPlanBackupPreviewResponse | null>(null);
  const [previewTab, setPreviewTab] = useState<'diff' | 'centers' | 'resources'>('diff');
  const [diffOnlyChanged, setDiffOnlyChanged] = useState(true);
  const [centerFilter, setCenterFilter] = useState('');
  const [selectedCenterId, setSelectedCenterId] = useState('');
  const [resourceTab, setResourceTab] = useState<'pri' | 'entity' | 'dvg' | 'hw'>('pri');
  const [exportBusyKey, setExportBusyKey] = useState('');

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.listBackups();
      setItems(list);
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    if (!open) {
      setPreview(null);
      setMemoInput('');
      return;
    }
    loadList();
  }, [open, loadList]);

  const handleCreateManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    setCreating(true);
    try {
      const created = await api.createBackup(memoInput.trim());
      setMemoInput('');
      setItems((prev) => [created, ...prev]);
      notify(`선번장 버전 #${created.id} 저장 완료`, 'ok');
    } catch (err: any) {
      notify(err.message, 'err');
    } finally {
      setCreating(false);
    }
  };

  const handleOpenPreview = async (b: DialPlanBackupMetaDto, defaultTab?: 'diff' | 'centers' | 'resources') => {
    setPreviewLoadingId(b.id);
    try {
      const res = await api.previewBackup(b.id);
      setPreview(res);
      setCenterFilter('');
      setSelectedCenterId(res.database?.centers?.[0]?.id || '');
      if (defaultTab) setPreviewTab(defaultTab);
    } catch (e: any) {
      notify(`미리보기 로드 실패: ${e.message}`, 'err');
    } finally {
      setPreviewLoadingId(null);
    }
  };

  const handleExportVersion = async (backupId: number, fmt: 'xlsx' | 'csv' | 'json') => {
    const key = `${backupId}:${fmt}`;
    setExportBusyKey(key);
    try {
      await api.exportBackupVersion(backupId, fmt);
      notify(`버전 #${backupId} ${fmt.toUpperCase()} 내보내기 완료`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setExportBusyKey('');
    }
  };

  const handleRestore = async (b: DialPlanBackupMetaDto) => {
    if (!canWrite) return;
    if (
      !window.confirm(
        `버전 #${b.id} '${b.memo || b.backupName}' (${b.createdAt}) 상태로 선번장 DB를 복원하시겠습니까?\n(복원 직전 현재 상태도 자동 백업됩니다.)`
      )
    ) {
      return;
    }
    setRestoringId(b.id);
    try {
      const db = await api.restoreBackup(b.id);
      notify(`버전 #${b.id} 복원 완료 (${db.centers.length}개 센터)`, 'ok');
      onRestored(db);
      onClose();
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setRestoringId(null);
    }
  };

  const diffCounts = useMemo(() => {
    const diffs = preview?.centerDiffs || [];
    return {
      added: diffs.filter((d) => d.changeType === 'ADDED').length,
      removed: diffs.filter((d) => d.changeType === 'REMOVED').length,
      modified: diffs.filter((d) => d.changeType === 'MODIFIED').length,
      unchanged: diffs.filter((d) => d.changeType === 'UNCHANGED').length,
    };
  }, [preview]);

  const filteredDiffs = useMemo(() => {
    const q = centerFilter.trim().toLowerCase();
    return (preview?.centerDiffs || []).filter((d) => {
      if (diffOnlyChanged && d.changeType === 'UNCHANGED') return false;
      if (!q) return true;
      return d.project.toLowerCase().includes(q) || d.centerId.toLowerCase().includes(q);
    });
  }, [preview, diffOnlyChanged, centerFilter]);

  const filteredCenters = useMemo(() => {
    const q = centerFilter.trim().toLowerCase();
    return (preview?.database?.centers || []).filter((c) => {
      if (!q) return true;
      return (
        c.project.toLowerCase().includes(q) ||
        c.location.toLowerCase().includes(q) ||
        c.lines.some(
          (l) =>
            (l.mainNumber || '').toLowerCase().includes(q) ||
            (l.phoneExt || '').toLowerCase().includes(q) ||
            (l.loginId || '').toLowerCase().includes(q)
        )
      );
    });
  }, [preview, centerFilter]);

  const activePreviewCenter = useMemo(() => {
    const list = filteredCenters;
    return list.find((c) => c.id === selectedCenterId) || list[0] || null;
  }, [filteredCenters, selectedCenterId]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={() => restoringId === null && onClose()}>
      <div
        className="modal-card"
        style={{ width: preview ? 1120 : 920, maxWidth: '96vw', maxHeight: '90vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <History size={15} />
            <span style={{ fontWeight: 700 }}>선번장 버전 관리 · 미리보기 · 내보내기</span>
            <span className="chip">{items.length}개 버전</span>
          </div>
          <button type="button" className="btn xs" disabled={restoringId !== null} onClick={onClose}>
            <X size={14} /> 닫기
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {canWrite && (
            <form
              onSubmit={handleCreateManual}
              style={{
                display: 'flex',
                gap: 8,
                alignItems: 'center',
                padding: '9px 11px',
                borderRadius: 7,
                border: '1px solid var(--border)',
                background: 'var(--surface-alt)',
                flexWrap: 'wrap',
              }}
            >
              <Camera size={14} style={{ color: 'var(--primary)', flexShrink: 0 }} />
              <span style={{ fontSize: 12, fontWeight: 700, flexShrink: 0 }}>새 수동 버전 저장</span>
              <input
                className="input sm"
                style={{ flex: 1, minWidth: 220 }}
                value={memoInput}
                onChange={(e) => setMemoInput(e.target.value)}
                placeholder="버전 메모 입력 (예: OO센터 오픈 전 기준선)"
              />
              <button type="submit" className="btn sm primary" disabled={creating}>
                <Camera size={12} /> {creating ? '저장 중...' : '현재 버전 저장'}
              </button>
            </form>
          )}

          {loading ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--muted)' }}>버전 목록 조회 중...</div>
          ) : items.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--muted)' }}>
              아직 저장된 선번장 버전이 없습니다. 선번장 저장/가져오기 또는 수동 버전 저장 시 생성됩니다.
            </div>
          ) : (
            <div className="table-wrap" style={{ maxHeight: preview ? 210 : 420 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: 56 }}>버전</th>
                    <th style={{ width: 148 }}>생성 일시</th>
                    <th>사유 · 메모</th>
                    <th style={{ width: 88 }}>작업자</th>
                    <th style={{ width: 76 }}>크기</th>
                    <th style={{ width: 290 }}>미리보기 · 내보내기 · 복원</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((b) => {
                    const isPreviewed = preview?.meta?.id === b.id;
                    return (
                      <tr
                        key={b.id}
                        style={isPreviewed ? { background: 'var(--chip-bg)' } : undefined}
                      >
                        <td className="mono" style={{ fontWeight: 700 }}>v{b.id}</td>
                        <td className="mono" style={{ fontSize: 11.5 }}>{b.createdAt}</td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span className={`chip ${b.reason === 'MANUAL' ? 'oxe' : ''}`}>{b.reason}</span>
                            {b.memo ? (
                              <span style={{ fontSize: 12, fontWeight: 600 }}>{b.memo}</span>
                            ) : (
                              <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>{b.backupName}</span>
                            )}
                          </div>
                        </td>
                        <td>{b.createdBy}</td>
                        <td className="mono">{(b.sizeBytes / 1024).toFixed(1)} KB</td>
                        <td>
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className={`btn xs ${isPreviewed ? 'primary' : ''}`}
                              disabled={previewLoadingId === b.id}
                              onClick={() => handleOpenPreview(b)}
                              title="버전 내용 및 현재 대비 차이 미리보기"
                            >
                              <Eye size={11} /> {previewLoadingId === b.id ? '로딩...' : '미리보기'}
                            </button>
                            <button
                              type="button"
                              className="btn xs"
                              disabled={exportBusyKey === `${b.id}:xlsx`}
                              onClick={() => handleExportVersion(b.id, 'xlsx')}
                              title="이 버전을 Excel(9시트)로 내보내기"
                            >
                              <Download size={10} /> XLSX
                            </button>
                            <button
                              type="button"
                              className="btn xs"
                              disabled={exportBusyKey === `${b.id}:csv`}
                              onClick={() => handleExportVersion(b.id, 'csv')}
                              title="이 버전을 CSV로 내보내기"
                            >
                              CSV
                            </button>
                            <button
                              type="button"
                              className="btn xs"
                              disabled={exportBusyKey === `${b.id}:json`}
                              onClick={() => handleExportVersion(b.id, 'json')}
                              title="이 버전을 JSON으로 내보내기"
                            >
                              JSON
                            </button>
                            {canWrite && (
                              <button
                                type="button"
                                className="btn xs warn"
                                disabled={restoringId !== null}
                                onClick={() => handleRestore(b)}
                              >
                                <RotateCcw size={11} /> 복원
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Selected Version Preview Workspace */}
          {preview && (
            <div
              className="card"
              style={{
                padding: 10,
                background: 'var(--surface-alt)',
                borderColor: 'var(--primary)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="pill ok">버전 v{preview.meta.id} 미리보기</span>
                  <span style={{ fontSize: 12, fontWeight: 700 }}>
                    {preview.meta.memo || preview.meta.backupName} ({preview.meta.createdAt})
                  </span>
                  <span className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                    백업 {preview.backupCenterCount}센터 · {preview.backupLineCount}회선 / 현재 {preview.liveCenterCount}센터 · {preview.liveLineCount}회선
                  </span>
                </div>

                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  <div className="segmented">
                    <button
                      type="button"
                      className={`segmented-btn ${previewTab === 'diff' ? 'active' : ''}`}
                      onClick={() => setPreviewTab('diff')}
                    >
                      <GitCompare size={11} style={{ marginRight: 4, verticalAlign: 'middle' }} />
                      현재 대비 차이 ({diffCounts.added + diffCounts.removed + diffCounts.modified})
                    </button>
                    <button
                      type="button"
                      className={`segmented-btn ${previewTab === 'centers' ? 'active' : ''}`}
                      onClick={() => setPreviewTab('centers')}
                    >
                      <Table2 size={11} style={{ marginRight: 4, verticalAlign: 'middle' }} />
                      센터 · 회선 ({preview.backupCenterCount})
                    </button>
                    <button
                      type="button"
                      className={`segmented-btn ${previewTab === 'resources' ? 'active' : ''}`}
                      onClick={() => setPreviewTab('resources')}
                    >
                      자원 · 멘트 · PRI+
                    </button>
                  </div>
                  <button type="button" className="btn xs" onClick={() => setPreview(null)}>
                    미리보기 닫기
                  </button>
                </div>
              </div>

              {(previewTab === 'diff' || previewTab === 'centers') && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ position: 'relative', width: 260 }}>
                    <Search size={13} style={{ position: 'absolute', left: 9, top: 8, color: 'var(--muted)' }} />
                    <input
                      className="input sm"
                      style={{ paddingLeft: 28 }}
                      value={centerFilter}
                      onChange={(e) => setCenterFilter(e.target.value)}
                      placeholder="센터명 · 대표번호 · 내선 필터..."
                    />
                  </div>
                  {previewTab === 'diff' && (
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 11.5 }}>
                      <span className="pill ok">+신규 {diffCounts.added}</span>
                      <span className="pill err">-삭제 {diffCounts.removed}</span>
                      <span className="pill warn">~수정 {diffCounts.modified}</span>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={diffOnlyChanged}
                          onChange={(e) => setDiffOnlyChanged(e.target.checked)}
                        />
                        변경된 센터만 보기
                      </label>
                    </div>
                  )}
                </div>
              )}

              {previewTab === 'diff' && (
                <div className="table-wrap" style={{ maxHeight: 240, background: 'var(--surface)' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>구분</th>
                        <th>프로젝트(센터)</th>
                        <th>백업 시점 상태 · 회선</th>
                        <th>현재 라이브 상태 · 회선</th>
                        <th style={{ width: 90 }}>상세</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredDiffs.length === 0 ? (
                        <tr>
                          <td colSpan={5} style={{ textAlign: 'center', color: 'var(--muted)', padding: 16 }}>
                            현재 라이브 선번장과 차이가 있는 센터가 없습니다.
                          </td>
                        </tr>
                      ) : (
                        filteredDiffs.map((d) => {
                          const badge = CHANGE_BADGE[d.changeType] || CHANGE_BADGE.UNCHANGED;
                          return (
                            <tr key={d.centerId}>
                              <td><span className={`pill ${badge.cls}`}>{badge.label}</span></td>
                              <td style={{ fontWeight: 700 }}>{d.project}</td>
                              <td className="mono" style={{ fontSize: 11.5 }}>
                                {d.backupStatus ? `${d.backupStatus} · ${d.backupLines}줄` : '-'}
                              </td>
                              <td className="mono" style={{ fontSize: 11.5 }}>
                                {d.liveStatus ? `${d.liveStatus} · ${d.liveLines}줄` : '-'}
                              </td>
                              <td>
                                {d.backupStatus && (
                                  <button
                                    type="button"
                                    className="btn xs"
                                    onClick={() => {
                                      setSelectedCenterId(d.centerId);
                                      setPreviewTab('centers');
                                    }}
                                  >
                                    회선 보기
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {previewTab === 'centers' && (
                <div style={{ display: 'grid', gridTemplateColumns: '240px minmax(0, 1fr)', gap: 8 }}>
                  <div
                    className="table-wrap"
                    style={{ maxHeight: 250, background: 'var(--surface)', padding: 4 }}
                  >
                    {filteredCenters.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setSelectedCenterId(c.id)}
                        style={{
                          width: '100%',
                          textAlign: 'left',
                          padding: '6px 8px',
                          borderRadius: 5,
                          border: 'none',
                          background: activePreviewCenter?.id === c.id ? 'var(--chip-bg)' : 'transparent',
                          color: 'var(--text)',
                          cursor: 'pointer',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          fontSize: 11.5,
                          fontFamily: 'inherit',
                        }}
                      >
                        <span style={{ fontWeight: activePreviewCenter?.id === c.id ? 700 : 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {c.project}
                        </span>
                        <span className="mono" style={{ fontSize: 10.5, color: 'var(--muted)', flexShrink: 0, marginLeft: 4 }}>
                          {c.lines.length}줄
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="table-wrap" style={{ maxHeight: 250, background: 'var(--surface)' }}>
                    {activePreviewCenter ? (
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>세부업무</th>
                            <th>대표번호</th>
                            <th>착신번호</th>
                            <th>인입 RSI</th>
                            <th>상담 RSI</th>
                            <th>PG</th>
                            <th>Phone 내선</th>
                            <th>Login-ID</th>
                            <th>Entity NO</th>
                            <th>비고</th>
                          </tr>
                        </thead>
                        <tbody>
                          {activePreviewCenter.lines.length === 0 ? (
                            <tr>
                              <td colSpan={10} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                                등록된 회선 없음
                              </td>
                            </tr>
                          ) : (
                            activePreviewCenter.lines.map((l, idx) => (
                              <tr key={idx}>
                                <td>{l.subTask || '-'}</td>
                                <td className="mono">{l.mainNumber || '-'}</td>
                                <td className="mono">{l.incomingNumber || '-'}</td>
                                <td className="mono">{l.inboundRsi || '-'}</td>
                                <td className="mono">{l.agentTransferRsi || '-'}</td>
                                <td className="mono">{l.agentPg || '-'}</td>
                                <td className="mono">{l.phoneExt || '-'}</td>
                                <td className="mono">{l.loginId || '-'}</td>
                                <td className="mono">{l.entityNo || '-'}</td>
                                <td style={{ fontSize: 11 }}>{l.note || '-'}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    ) : (
                      <div style={{ padding: 20, textAlign: 'center', color: 'var(--muted)' }}>선택된 센터 없음</div>
                    )}
                  </div>
                </div>
              )}

              {previewTab === 'resources' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button type="button" className={`btn xs ${resourceTab === 'pri' ? 'primary' : ''}`} onClick={() => setResourceTab('pri')}>
                      PRI 트렁크 ({preview.database.priTrunks?.length || 0})
                    </button>
                    <button type="button" className={`btn xs ${resourceTab === 'entity' ? 'primary' : ''}`} onClick={() => setResourceTab('entity')}>
                      Entity ({preview.database.entities?.length || 0})
                    </button>
                    <button type="button" className={`btn xs ${resourceTab === 'dvg' ? 'primary' : ''}`} onClick={() => setResourceTab('dvg')}>
                      D.V.G 멘트 ({preview.database.dvgPrompts?.length || 0})
                    </button>
                    <button type="button" className={`btn xs ${resourceTab === 'hw' ? 'primary' : ''}`} onClick={() => setResourceTab('hw')}>
                      IP-IVR {preview.database.ipIvrChannels?.length || 0} · GPA {preview.database.gpaBoards?.length || 0} · PBX {preview.database.pbxHardware?.length || 0} · MDF {preview.database.mdfBlocks?.length || 0}
                    </button>
                  </div>

                  <div className="table-wrap" style={{ maxHeight: 220, background: 'var(--surface)' }}>
                    {resourceTab === 'pri' && (
                      <table className="data-table">
                        <thead><tr><th>보드</th><th>Logical</th><th>TG</th><th>상태</th><th>사용센터</th><th>트렁크명</th><th>가입자번호</th><th>비고</th></tr></thead>
                        <tbody>
                          {(preview.database.priTrunks || []).map((r, i) => (
                            <tr key={i}><td className="mono">{r.boardSlot}</td><td className="mono">{r.logical}</td><td className="mono">{r.tgNew}</td><td>{r.status}</td><td>{r.centerName}</td><td>{r.trunkGroupName}</td><td className="mono">{r.subscriberNo}</td><td>{r.note}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                    {resourceTab === 'entity' && (
                      <table className="data-table">
                        <thead><tr><th>Entity</th><th>엔티티명</th><th>Disc.Num</th><th>비고</th></tr></thead>
                        <tbody>
                          {(preview.database.entities || []).map((r, i) => (
                            <tr key={i}><td className="mono">{r.entityNo}</td><td>{r.entityName}</td><td className="mono">{r.discNum}</td><td>{r.note}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                    {resourceTab === 'dvg' && (
                      <table className="data-table">
                        <thead><tr><th>대역</th><th>카테고리</th><th>세부구분</th><th>D.V.G NO</th><th>내용</th><th>보드</th></tr></thead>
                        <tbody>
                          {(preview.database.dvgPrompts || []).slice(0, 150).map((r, i) => (
                            <tr key={i}><td className="mono">{r.band}</td><td>{r.category}</td><td>{r.subCategory}</td><td className="mono">{r.dvgNo}</td><td>{r.content}</td><td className="mono">{r.board}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                    {resourceTab === 'hw' && (
                      <table className="data-table">
                        <thead><tr><th>구분</th><th>항목</th><th>상세</th><th>비고</th></tr></thead>
                        <tbody>
                          {(preview.database.ipIvrChannels || []).map((r, i) => (
                            <tr key={`iv-${i}`}><td>IP-IVR</td><td>{r.deviceName} ({r.centerName})</td><td className="mono">DN {r.ivrDn} · {r.channelCount}ch</td><td>{r.note}</td></tr>
                          ))}
                          {(preview.database.gpaBoards || []).map((r, i) => (
                            <tr key={`gp-${i}`}><td>GPA</td><td className="mono">{r.boardLocation}</td><td className="mono">잔여 {r.remainingTime}</td><td>{r.note}</td></tr>
                          ))}
                          {(preview.database.pbxHardware || []).map((r, i) => (
                            <tr key={`pb-${i}`}><td>PBX H/W</td><td>{r.pbxSet} {r.boardSlot}</td><td className="mono">{r.boardName} ({r.ipAddress})</td><td>{r.note}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
            수동 버전은 자동 삭제 대상에서 제외되어 안전하게 보관됩니다.
          </span>
          <button type="button" className="btn" disabled={restoringId !== null} onClick={onClose}>닫기</button>
        </div>
      </div>
    </div>
  );
};

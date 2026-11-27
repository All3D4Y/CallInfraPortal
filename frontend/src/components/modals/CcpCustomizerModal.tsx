import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Columns3,
  Grid,
  LayoutTemplate,
  Lock,
  Minus,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Unlock,
  X,
} from 'lucide-react';
import {
  CcpBlockId,
  CcpWorkspaceConfig,
  CcpWorkspacePresetId,
} from '../../types/portal';
import {
  CCP_BLOCK_META,
  CCP_BLOCK_ORDER,
  CCP_MAX_H,
  CCP_MIN_H,
  CCP_MIN_W,
  applyWorkspacePreset,
  clampNum,
  computeVisualLayout,
  createDefaultCcpWorkspace,
  resizeBlockInMap,
} from '../../utils/ccpGridLayout';
import { UserPreferences } from '../../utils/userPrefs';

interface Props {
  open: boolean;
  initialBlock?: CcpBlockId;
  prefs: UserPreferences;
  onSavePrefs: (next: UserPreferences) => void;
  onClose: () => void;
}

type ModalTab = 'layout' | 'columns' | 'alerts';

export const CcpCustomizerModal: React.FC<Props> = ({
  open,
  initialBlock,
  prefs,
  onSavePrefs,
  onClose,
}) => {
  const [tab, setTab] = useState<ModalTab>(initialBlock ? 'columns' : 'layout');
  const [selectedBlock, setSelectedBlock] = useState<CcpBlockId>(initialBlock || 'agents');
  const [ws, setWs] = useState<CcpWorkspaceConfig>(() => prefs.ccpWorkspace);
  const [warnWaiting, setWarnWaiting] = useState(String(prefs.ccpWarnWaiting ?? 3));
  const [warnWaitSec, setWarnWaitSec] = useState(String(prefs.ccpWarnWaitSec ?? 30));
  const [warnSla, setWarnSla] = useState(String(prefs.ccpWarnSla ?? 85));

  useEffect(() => {
    if (!open) return;
    setWs(prefs.ccpWorkspace);
    setWarnWaiting(String(prefs.ccpWarnWaiting ?? 3));
    setWarnWaitSec(String(prefs.ccpWarnWaitSec ?? 30));
    setWarnSla(String(prefs.ccpWarnSla ?? 85));
    if (initialBlock) {
      setSelectedBlock(initialBlock);
      setTab('columns');
    } else {
      setTab('layout');
    }
  }, [open, initialBlock, prefs]);

  const previewCenterIds = useMemo(
    () =>
      CCP_BLOCK_ORDER.filter(
        (id) => ws.blocks[id]?.visible && CCP_BLOCK_META[id].scope !== 'GLOBAL'
      ),
    [ws.blocks]
  );
  const previewLayout = useMemo(
    () => computeVisualLayout(ws.blocks, previewCenterIds),
    [ws.blocks, previewCenterIds]
  );

  if (!open) return null;

  const commit = (closeAfter: boolean) => {
    const nextPrefs: UserPreferences = {
      ...prefs,
      ccpWarnWaiting: clampNum(parseInt(warnWaiting, 10) || 3, 1, 999),
      ccpWarnWaitSec: clampNum(parseInt(warnWaitSec, 10) || 30, 1, 3600),
      ccpWarnSla: Math.max(1, Math.min(100, parseFloat(warnSla) || 85)),
      ccpWidgets: {
        queues: ws.blocks.queues.visible,
        agents: ws.blocks.agents.visible,
        calls: ws.blocks.calls.visible,
        sla: ws.blocks.sla.visible,
      },
      ccpWorkspace: ws,
    };
    onSavePrefs(nextPrefs);
    if (closeAfter) onClose();
  };

  const applyPreset = (presetId: CcpWorkspacePresetId) => {
    setWs((cur) => applyWorkspacePreset(presetId, cur));
  };

  const updateBlock = (id: CcpBlockId, updater: (cur: CcpWorkspaceConfig['blocks'][CcpBlockId]) => CcpWorkspaceConfig['blocks'][CcpBlockId]) => {
    setWs((cur) => ({
      ...cur,
      blocks: {
        ...cur.blocks,
        [id]: updater(cur.blocks[id]),
      },
    }));
  };

  const changeBlockSize = (id: CcpBlockId, deltaW: number, deltaH: number) => {
    setWs((cur) => {
      const b = cur.blocks[id];
      const activeIds = CCP_BLOCK_ORDER.filter((x) => cur.blocks[x].visible);
      const nextBlocks = resizeBlockInMap(
        cur.blocks,
        activeIds.includes(id) ? activeIds : [...activeIds, id],
        id,
        clampNum(b.w + deltaW, CCP_MIN_W, 12),
        clampNum(b.h + deltaH, CCP_MIN_H, CCP_MAX_H)
      );
      return { ...cur, blocks: nextBlocks };
    });
  };

  const setAgentColumnPreset = (mode: 'core3' | 'core4' | 'all') => {
    updateBlock('agents', (b) => {
      const cols = { ...b.columns };
      if (mode === 'all') {
        for (const c of CCP_BLOCK_META.agents.columns) cols[c.key] = true;
      } else {
        for (const c of CCP_BLOCK_META.agents.columns) cols[c.key] = false;
        cols.name = true;
        cols.status = true;
        cols.duration = true;
        cols.employeeId = mode === 'core4';
      }
      return { ...b, columns: cols };
    });
  };

  const activeMeta = CCP_BLOCK_META[selectedBlock];
  const activeBlock = ws.blocks[selectedBlock];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ width: 'min(820px, 95vw)', maxHeight: '92vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <SlidersHorizontal size={15} style={{ color: 'var(--oxe)' }} />
            <span style={{ fontWeight: 800, fontSize: 13.5 }}>실시간 CCP 위젯 커스텀 설정</span>
            <span className="chip">계정별 DB 동기화</span>
          </div>
          <button className="btn xs" onClick={onClose} title="닫기">
            <X size={14} />
          </button>
        </div>

        <div
          style={{
            padding: '8px 14px',
            borderBottom: '1px solid var(--border)',
            background: 'var(--surface-alt)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <div className="segmented">
            <button
              className={`segmented-btn ${tab === 'layout' ? 'active' : ''}`}
              onClick={() => setTab('layout')}
            >
              <LayoutTemplate size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              블록 배치 · 크기 · 폰트
            </button>
            <button
              className={`segmented-btn ${tab === 'columns' ? 'active' : ''}`}
              onClick={() => setTab('columns')}
            >
              <Columns3 size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              열(컬럼) · 행 필터 · 정렬
            </button>
            <button
              className={`segmented-btn ${tab === 'alerts' ? 'active' : ''}`}
              onClick={() => setTab('alerts')}
            >
              <Bell size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              개인 경보 임계치
            </button>
          </div>

          <button
            type="button"
            className="btn xs"
            onClick={() => {
              setWs(createDefaultCcpWorkspace());
              setWarnWaiting('3');
              setWarnWaitSec('30');
              setWarnSla('85');
            }}
          >
            <RotateCcw size={11} /> 기본값 복원
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {tab === 'layout' && (
            <>
              <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <span style={{ fontWeight: 700, fontSize: 12.5 }}>빠른 레이아웃 프리셋</span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button type="button" className="btn xs" onClick={() => applyPreset('standard-2x2')}>
                      <Grid size={11} /> 표준 2×2
                    </button>
                    <button type="button" className="btn xs" onClick={() => applyPreset('agents-focus')}>
                      상담원 집중 (좌7/우5)
                    </button>
                    <button type="button" className="btn xs oxe" onClick={() => applyPreset('widget-agents-only')}>
                      미니 코너 (상담원 단독)
                    </button>
                    <button type="button" className="btn xs" onClick={() => applyPreset('widget-slim-stack')}>
                      세로 2단 (큐+상담원)
                    </button>
                  </div>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                    gap: 10,
                    paddingTop: 8,
                    borderTop: '1px dashed var(--border)',
                    alignItems: 'center',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>전역 폰트 크기</span>
                    <button
                      type="button"
                      className="btn xs"
                      onClick={() => setWs((p) => ({ ...p, fontSizePx: clampNum(p.fontSizePx - 1, 9, 22) }))}
                    >
                      <Minus size={11} />
                    </button>
                    <input
                      type="range"
                      min={9}
                      max={20}
                      value={ws.fontSizePx}
                      onChange={(e) => setWs((p) => ({ ...p, fontSizePx: Number(e.target.value) }))}
                      style={{ flex: 1 }}
                    />
                    <button
                      type="button"
                      className="btn xs"
                      onClick={() => setWs((p) => ({ ...p, fontSizePx: clampNum(p.fontSizePx + 1, 9, 22) }))}
                    >
                      <Plus size={11} />
                    </button>
                    <span className="chip mono">{ws.fontSizePx}px</span>
                  </div>

                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 12 }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={ws.fillWindow}
                        onChange={(e) => setWs((p) => ({ ...p, fillWindow: e.target.checked }))}
                      />
                      위젯 창 높이에 맞춤 채우기
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={ws.compactMode}
                        onChange={(e) => setWs((p) => ({ ...p, compactMode: e.target.checked }))}
                      />
                      컴팩트 여백
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={ws.layoutLocked}
                        onChange={(e) => setWs((p) => ({ ...p, layoutLocked: e.target.checked }))}
                      />
                      {ws.layoutLocked ? <Lock size={11} /> : <Unlock size={11} />}
                      드래그·크기조절 잠금
                    </label>
                  </div>
                </div>
              </div>

              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th style={{ width: 52, textAlign: 'center' }}>표시</th>
                      <th>블록</th>
                      <th style={{ width: 76, textAlign: 'center' }}>적용 화면</th>
                      <th style={{ width: 120, textAlign: 'center' }}>가로 (12열 기준)</th>
                      <th style={{ width: 112, textAlign: 'center' }}>세로 높이</th>
                      <th style={{ width: 125, textAlign: 'center' }}>개별 폰트</th>
                      <th style={{ width: 88, textAlign: 'center' }}>세부 설정</th>
                    </tr>
                  </thead>
                  <tbody>
                    {CCP_BLOCK_ORDER.map((id) => {
                      const meta = CCP_BLOCK_META[id];
                      const b = ws.blocks[id];
                      const scopeLabel = meta.scope === 'ALL' ? '공통' : meta.scope === 'GLOBAL' ? '전체센터' : '센터상세';
                      return (
                        <tr key={id}>
                          <td style={{ textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              checked={b.visible}
                              onChange={() => updateBlock(id, (cur) => ({ ...cur, visible: !cur.visible }))}
                            />
                          </td>
                          <td>
                            <div style={{ fontWeight: 700 }}>{meta.title}</div>
                            <div style={{ fontSize: 11, color: 'var(--muted)' }}>{meta.description}</div>
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <span className="chip">{scopeLabel}</span>
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <button type="button" className="btn xs" onClick={() => changeBlockSize(id, -1, 0)}>
                                -
                              </button>
                              <span className="mono" style={{ minWidth: 36, fontWeight: 700 }}>{b.w}열</span>
                              <button type="button" className="btn xs" onClick={() => changeBlockSize(id, 1, 0)}>
                                +
                              </button>
                            </div>
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <button type="button" className="btn xs" onClick={() => changeBlockSize(id, 0, -1)}>
                                -
                              </button>
                              <span className="mono" style={{ minWidth: 32, fontWeight: 700 }}>{b.h}행</span>
                              <button type="button" className="btn xs" onClick={() => changeBlockSize(id, 0, 1)}>
                                +
                              </button>
                            </div>
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                              <button
                                type="button"
                                className="btn xs"
                                onClick={() =>
                                  updateBlock(id, (cur) => ({
                                    ...cur,
                                    fontSizePx: clampNum((cur.fontSizePx ?? ws.fontSizePx) - 1, 9, 24),
                                  }))
                                }
                              >
                                -
                              </button>
                              <span className="mono" style={{ minWidth: 38, fontSize: 11.5 }}>
                                {b.fontSizePx ? `${b.fontSizePx}px` : '전역'}
                              </span>
                              <button
                                type="button"
                                className="btn xs"
                                onClick={() =>
                                  updateBlock(id, (cur) => ({
                                    ...cur,
                                    fontSizePx: clampNum((cur.fontSizePx ?? ws.fontSizePx) + 1, 9, 24),
                                  }))
                                }
                              >
                                +
                              </button>
                            </div>
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <button
                              type="button"
                              className="btn xs"
                              onClick={() => {
                                setSelectedBlock(id);
                                setTab('columns');
                              }}
                            >
                              열·필터
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="card" style={{ padding: '8px 10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: 11.5 }}>
                  <strong>센터 상세 화면 배치 미리보기 (실제 창에서는 타이틀바 드래그·모서리 리사이즈 가능)</strong>
                  <span className="muted">12컬럼 × {previewLayout.maxRow}행</span>
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(12, 1fr)',
                    gridTemplateRows: `repeat(${previewLayout.maxRow}, 14px)`,
                    gap: 3,
                    background: 'var(--app-bg)',
                    padding: 6,
                    borderRadius: 6,
                    border: '1px solid var(--border)',
                  }}
                >
                  {previewCenterIds.map((id) => {
                    const r = previewLayout.rects.get(id);
                    if (!r) return null;
                    return (
                      <div
                        key={id}
                        onClick={() => {
                          setSelectedBlock(id);
                          setTab('columns');
                        }}
                        style={{
                          gridColumn: `${r.x + 1} / span ${r.w}`,
                          gridRow: `${r.y + 1} / span ${r.h}`,
                          background: 'var(--chip-bg)',
                          border: '1px solid var(--primary)',
                          borderRadius: 4,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: 10.5,
                          fontWeight: 700,
                          color: 'var(--chip-fg)',
                          cursor: 'pointer',
                          overflow: 'hidden',
                        }}
                        title="클릭하여 열·필터 편집"
                      >
                        {CCP_BLOCK_META[id].shortTitle} ({r.w}×{r.h})
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {tab === 'columns' && (
            <>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {CCP_BLOCK_ORDER.map((id) => {
                  const active = selectedBlock === id;
                  const visible = ws.blocks[id].visible;
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`btn sm ${active ? 'primary' : ''}`}
                      onClick={() => setSelectedBlock(id)}
                    >
                      {CCP_BLOCK_META[id].shortTitle}
                      {!visible && <span style={{ opacity: 0.65 }}>(숨김)</span>}
                    </button>
                  );
                })}
              </div>

              <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>{activeMeta.title}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{activeMeta.description}</div>
                  </div>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={activeBlock.visible}
                      onChange={() => updateBlock(selectedBlock, (b) => ({ ...b, visible: !b.visible }))}
                    />
                    이 블록 표시하기
                  </label>
                </div>

                {selectedBlock === 'agents' && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 600 }}>빠른 열 조합:</span>
                    <button type="button" className="btn xs oxe" onClick={() => setAgentColumnPreset('core3')}>
                      핵심 3열 (이름·상태·지속시간)
                    </button>
                    <button type="button" className="btn xs" onClick={() => setAgentColumnPreset('core4')}>
                      기본 4열 (사번·이름·상태·지속시간)
                    </button>
                    <button type="button" className="btn xs" onClick={() => setAgentColumnPreset('all')}>
                      전체 열 표시
                    </button>
                  </div>
                )}

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <span style={{ fontSize: 12, fontWeight: 700 }}>표시할 열 / 지표 (체크 해제 시 위젯에서 숨김)</span>
                    <button
                      type="button"
                      className="btn xs"
                      onClick={() =>
                        updateBlock(selectedBlock, (b) => {
                          const allOn: Record<string, boolean> = {};
                          for (const c of activeMeta.columns) allOn[c.key] = true;
                          return { ...b, columns: allOn };
                        })
                      }
                    >
                      모두 선택
                    </button>
                  </div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(185px, 1fr))',
                      gap: 7,
                      padding: 10,
                      borderRadius: 7,
                      border: '1px solid var(--border)',
                      background: 'var(--surface-alt)',
                    }}
                  >
                    {activeMeta.columns.map((col) => {
                      const checked = activeBlock.columns[col.key] ?? col.defaultVisible !== false;
                      return (
                        <label
                          key={col.key}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 7,
                            fontSize: 12,
                            cursor: 'pointer',
                            fontWeight: checked ? 600 : 400,
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              updateBlock(selectedBlock, (b) => ({
                                ...b,
                                columns: { ...b.columns, [col.key]: !checked },
                              }))
                            }
                          />
                          {col.label}
                        </label>
                      );
                    })}
                  </div>
                </div>

                {(activeMeta.rowFilters.length > 0 || activeMeta.sortOptions.length > 0) && (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                      gap: 10,
                    }}
                  >
                    {activeMeta.rowFilters.length > 0 && (
                      <div>
                        <label className="field-label">기본 행 필터링</label>
                        <select
                          className="select sm"
                          value={activeBlock.rowFilter}
                          onChange={(e) =>
                            updateBlock(selectedBlock, (b) => ({ ...b, rowFilter: e.target.value }))
                          }
                        >
                          {activeMeta.rowFilters.map((f) => (
                            <option key={f.value} value={f.value}>
                              {f.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {activeMeta.sortOptions.length > 0 && (
                      <div>
                        <label className="field-label">기본 정렬 순서</label>
                        <select
                          className="select sm"
                          value={activeBlock.sortBy}
                          onChange={(e) =>
                            updateBlock(selectedBlock, (b) => ({ ...b, sortBy: e.target.value }))
                          }
                        >
                          {activeMeta.sortOptions.map((s) => (
                            <option key={s.value} value={s.value}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}

                <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingTop: 6, borderTop: '1px dashed var(--border)' }}>
                  <span style={{ fontSize: 12, fontWeight: 700 }}>이 블록 폰트 크기:</span>
                  <button
                    type="button"
                    className="btn xs"
                    onClick={() =>
                      updateBlock(selectedBlock, (b) => ({
                        ...b,
                        fontSizePx: clampNum((b.fontSizePx ?? ws.fontSizePx) - 1, 9, 24),
                      }))
                    }
                  >
                    <Minus size={11} />
                  </button>
                  <input
                    type="range"
                    min={9}
                    max={22}
                    value={activeBlock.fontSizePx ?? ws.fontSizePx}
                    onChange={(e) =>
                      updateBlock(selectedBlock, (b) => ({ ...b, fontSizePx: Number(e.target.value) }))
                    }
                    style={{ maxWidth: 200, flex: 1 }}
                  />
                  <button
                    type="button"
                    className="btn xs"
                    onClick={() =>
                      updateBlock(selectedBlock, (b) => ({
                        ...b,
                        fontSizePx: clampNum((b.fontSizePx ?? ws.fontSizePx) + 1, 9, 24),
                      }))
                    }
                  >
                    <Plus size={11} />
                  </button>
                  <span className="chip mono">
                    {activeBlock.fontSizePx ? `${activeBlock.fontSizePx}px (개별)` : `${ws.fontSizePx}px (전역)`}
                  </span>
                  {activeBlock.fontSizePx !== undefined && (
                    <button
                      type="button"
                      className="btn xs"
                      onClick={() => updateBlock(selectedBlock, (b) => ({ ...b, fontSizePx: undefined }))}
                    >
                      전역 따름
                    </button>
                  )}
                </div>
              </div>
            </>
          )}

          {tab === 'alerts' && (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                개인별 실시간 경보 임계치를 설정합니다. 대기호·최장대기·SLA 위젯 및 전 센터 요약표의 경고 색상에 즉시 반영됩니다.
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(150px, 1fr))', gap: 10 }}>
                <div>
                  <label className="field-label">대기호 경고 (&gt;= 콜)</label>
                  <input
                    className="input mono"
                    value={warnWaiting}
                    onChange={(e) => setWarnWaiting(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label">최장 대기시간 (&gt;= 초)</label>
                  <input
                    className="input mono"
                    value={warnWaitSec}
                    onChange={(e) => setWarnWaitSec(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label">목표 SLA 미달 (&lt; %)</label>
                  <input
                    className="input mono"
                    value={warnSla}
                    onChange={(e) => setWarnSla(e.target.value)}
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
            저장 시 현재 계정의 PostgreSQL DB 개인 설정에 반영됩니다.
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" onClick={() => commit(false)}>
              적용
            </button>
            <button type="button" className="btn primary" onClick={() => commit(true)}>
              저장 &amp; 닫기
            </button>
            <button type="button" className="btn" onClick={onClose}>
              취소
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

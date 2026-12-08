import React, { useEffect } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  Plus,
  Search,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import { SegmentedTabs } from '../SegmentedTabs';
import {
  CustomerDto,
  PersonManageItem,
  RecseeOverlapResponse,
  RecseeOverviewResponse,
  SttOverviewResponse,
} from '../../types/portal';
import { ExtIpPair } from '../../utils/mediaSpec';

/* ==================== Modal 1: New Recsee Recording Channel ==================== */

interface RecseeCreateModalProps {
  open: boolean;
  overview: RecseeOverviewResponse;
  canWrite: boolean;
  selectedSysCode: string;
  setSelectedSysCode: (v: string) => void;
  includeDual: boolean;
  setIncludeDual: (v: boolean) => void;
  recUse: string;
  setRecUse: (v: string) => void;
  recType: string;
  setRecType: (v: string) => void;
  recMethod: string;
  setRecMethod: (v: string) => void;
  screenYn: string;
  setScreenYn: (v: string) => void;
  showRecOptions: boolean;
  setShowRecOptions: React.Dispatch<React.SetStateAction<boolean>>;
  inputMode: 'range' | 'paste';
  setInputMode: (v: 'range' | 'paste') => void;
  extSpec: string;
  setExtSpec: (v: string) => void;
  startIp: string;
  setStartIp: (v: string) => void;
  pasteRaw: string;
  setPasteRaw: (v: string) => void;
  parsed: { pairs: ExtIpPair[]; errors: string[] };
  ready: boolean;
  overlap: RecseeOverlapResponse | null;
  setOverlap: (v: RecseeOverlapResponse | null) => void;
  busy: boolean;
  onOverlapCheck: () => void;
  onCreate: () => void;
  onClose: () => void;
}

export const RecseeCreateModal: React.FC<RecseeCreateModalProps> = ({
  open,
  overview,
  canWrite,
  selectedSysCode,
  setSelectedSysCode,
  includeDual,
  setIncludeDual,
  recUse,
  setRecUse,
  recType,
  setRecType,
  recMethod,
  setRecMethod,
  screenYn,
  setScreenYn,
  showRecOptions,
  setShowRecOptions,
  inputMode,
  setInputMode,
  extSpec,
  setExtSpec,
  startIp,
  setStartIp,
  pasteRaw,
  setPasteRaw,
  parsed,
  ready,
  overlap,
  setOverlap,
  busy,
  onOverlapCheck,
  onCreate,
  onClose,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  const curSys = overview.systems.find((s) => s.mainCode === selectedSysCode);
  const targetLabel = curSys
    ? includeDual && curSys.dualName
      ? `${curSys.mainName} + ${curSys.dualName}`
      : curSys.mainName
    : selectedSysCode;

  return (
    <div className="modal-backdrop" onClick={() => !busy && onClose()}>
      <div
        className="modal-card"
        style={{ width: 920, maxWidth: 'calc(100vw - 32px)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Plus size={16} style={{ color: 'var(--primary)' }} />
            <span style={{ fontWeight: 700, fontSize: 14 }}>신규 녹취 채널 등록</span>
            {curSys && (
              <span className={`pill ${curSys.minAvailable > 50 ? 'ok' : 'warn'}`}>
                잔여 {curSys.minAvailable}
              </span>
            )}
          </div>
          <button type="button" className="btn xs" disabled={busy} onClick={onClose}>
            <X size={12} /> 닫기
          </button>
        </div>

        <div
          className="modal-body"
          style={{ display: 'flex', flexDirection: 'column', gap: 12, maxHeight: 'calc(100vh - 170px)', overflow: 'auto' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>대상 녹취 서버</span>
              <select
                className="select sm"
                style={{ width: 230 }}
                value={selectedSysCode}
                onChange={(e) => {
                  setSelectedSysCode(e.target.value);
                  setOverlap(null);
                }}
              >
                {overview.systems.map((s) => (
                  <option key={s.mainCode} value={s.mainCode}>
                    {s.mainName} (여유 {s.minAvailable}){s.recommended ? ' · 추천' : ''}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className={`btn xs person-detail-btn${showRecOptions ? ' is-active' : ''}`}
                onClick={() => setShowRecOptions((v) => !v)}
              >
                <SlidersHorizontal size={12} />
                <span>옵션</span>
                {showRecOptions ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>
            </div>

            <SegmentedTabs<'range' | 'paste'>
              value={inputMode}
              onChange={setInputMode}
              items={[
                { value: 'range', label: '내선 범위 + 시작 IP' },
                { value: 'paste', label: '엑셀 붙여넣기' },
              ]}
            />
          </div>

          {showRecOptions && (
            <div style={{ padding: 10, borderRadius: 8, background: 'var(--surface-alt)', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                <input type="checkbox" checked={includeDual} onChange={(e) => setIncludeDual(e.target.checked)} />
                <span>메인 + 이중화(_dual) 동시 등록</span>
              </label>
              <div className="infra-fields-4">
                <div>
                  <label className="field-label">녹취 사용</label>
                  <select className="select sm" value={recUse} onChange={(e) => setRecUse(e.target.value)}>
                    <option value="Y">Y (사용)</option>
                    <option value="N">N (미사용)</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">녹취 유형</label>
                  <select className="select sm" value={recType} onChange={(e) => setRecType(e.target.value)}>
                    <option value="I">I (전수)</option>
                    <option value="R">R (선택)</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">녹취 방식</label>
                  <select className="select sm" value={recMethod} onChange={(e) => setRecMethod(e.target.value)}>
                    <option value="T">T (RTP/IP)</option>
                    <option value="R">R</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">화면 녹화</label>
                  <select className="select sm" value={screenYn} onChange={(e) => setScreenYn(e.target.value)}>
                    <option value="N">N (미사용)</option>
                    <option value="Y">Y (사용)</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          <div className="media-create-grid">
            <div className="media-create-pane">
              {inputMode === 'range' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div>
                    <label className="field-label">내선번호 목록 또는 범위 (예: 35018~35022)</label>
                    <input
                      className="input mono"
                      value={extSpec}
                      onChange={(e) => {
                        setExtSpec(e.target.value);
                        setOverlap(null);
                      }}
                      placeholder="35018~35022 또는 35018 35019"
                      autoFocus
                    />
                  </div>
                  <div>
                    <label className="field-label">시작 VOIP IP (내선 순서대로 +1 자동 매칭)</label>
                    <input
                      className="input mono"
                      value={startIp}
                      onChange={(e) => {
                        setStartIp(e.target.value);
                        setOverlap(null);
                      }}
                      placeholder="10.62.146.148"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="field-label">한 줄에 하나씩 "내선번호 [탭/공백/쉼표] VOIP IP" 붙여넣기</label>
                  <textarea
                    className="textarea mono"
                    rows={5}
                    value={pasteRaw}
                    onChange={(e) => {
                      setPasteRaw(e.target.value);
                      setOverlap(null);
                    }}
                    placeholder={'35018\t10.62.146.148\n35019\t10.62.146.149'}
                    autoFocus
                  />
                </div>
              )}

              <div className="media-target-strip">
                <span style={{ color: 'var(--muted)' }}>
                  등록 대상: <strong style={{ color: 'var(--text)' }}>{targetLabel}</strong>
                </span>
                {curSys && (
                  <span className={`pill ${curSys.minAvailable > 50 ? 'ok' : 'warn'}`}>
                    잔여 {curSys.minAvailable}
                  </span>
                )}
              </div>

              {parsed.errors.length > 0 && (
                <div className="prov-error-banner">
                  {parsed.errors.map((err, idx) => <div key={idx}>• {err}</div>)}
                </div>
              )}
            </div>

            <div className="media-create-preview-pane">
              {!ready ? (
                <div className="media-preview-placeholder">
                  <strong>매핑 미리보기 · 등록 실행</strong>
                  <span>내선번호와 시작 VOIP IP를 입력하면 매핑 목록, 중복 검증 및 등록 실행 버튼이 표시됩니다.</span>
                </div>
              ) : (
                <div className="prov-input-ready-reveal" style={{ display: 'flex', flexDirection: 'column', gap: 10, height: '100%', justifyContent: 'space-between' }}>
                  <div style={{ maxHeight: 250, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>내선번호</th>
                          <th>VOIP IP</th>
                          <th>등록 대상</th>
                          <th>사전 검증 결과</th>
                        </tr>
                      </thead>
                      <tbody>
                        {parsed.pairs.map((p, idx) => {
                          const ov = overlap?.items?.find((it) => it.extNum === p.ext);
                          return (
                            <tr key={p.ext}>
                              <td>{idx + 1}</td>
                              <td className="mono">{p.ext}</td>
                              <td className="mono">{p.ip}</td>
                              <td>{targetLabel}</td>
                              <td>
                                {ov ? (
                                  <span className={`pill ${ov.ok ? 'ok' : 'err'}`}>
                                    <span className="dot" />
                                    {ov.message}
                                  </span>
                                ) : (
                                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>미검증</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <button type="button" className="btn sm" disabled={busy} onClick={onClose}>
            닫기
          </button>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn sm"
              disabled={!ready || busy}
              onClick={onOverlapCheck}
            >
              <Search size={12} /> 중복 · 라이선스 사전 검증{ready ? ` (${parsed.pairs.length}건)` : ''}
            </button>
            {canWrite && (
              <button
                type="button"
                className="btn sm primary"
                disabled={!ready || busy}
                onClick={onCreate}
              >
                {busy ? <Loader2 size={12} className="spin" /> : <Plus size={12} />}
                녹취 채널 등록 실행{ready ? ` (${parsed.pairs.length}쌍)` : ''}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

/* ==================== Modal 2: New STT Channel ==================== */

interface SttChannelCreateModalProps {
  open: boolean;
  overview: SttOverviewResponse;
  canWrite: boolean;
  inputMode: 'range' | 'paste';
  setInputMode: (v: 'range' | 'paste') => void;
  optionsOpen: boolean;
  setOptionsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  extSpec: string;
  setExtSpec: (v: string) => void;
  startIp: string;
  setStartIp: (v: string) => void;
  customSlot: string;
  setCustomSlot: (v: string) => void;
  pasteRaw: string;
  setPasteRaw: (v: string) => void;
  parsed: { pairs: ExtIpPair[]; errors: string[] };
  ready: boolean;
  previewSlots: (ExtIpPair & { assignedSlot: number | null })[];
  busy: boolean;
  onCreate: () => void;
  onClose: () => void;
}

export const SttChannelCreateModal: React.FC<SttChannelCreateModalProps> = ({
  open,
  overview,
  canWrite,
  inputMode,
  setInputMode,
  optionsOpen,
  setOptionsOpen,
  extSpec,
  setExtSpec,
  startIp,
  setStartIp,
  customSlot,
  setCustomSlot,
  pasteRaw,
  setPasteRaw,
  parsed,
  ready,
  previewSlots,
  busy,
  onCreate,
  onClose,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={() => !busy && onClose()}>
      <div
        className="modal-card"
        style={{ width: 880, maxWidth: 'calc(100vw - 32px)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Plus size={16} style={{ color: 'var(--oxe)' }} />
            <span style={{ fontWeight: 700, fontSize: 14 }}>신규 STT 채널 등록 (빈 슬롯 자동 배정)</span>
            <span className={`pill ${overview.availableCount > 0 ? 'ok' : 'err'}`}>
              잔여 {overview.availableCount}
            </span>
          </div>
          <button type="button" className="btn xs" disabled={busy} onClick={onClose}>
            <X size={12} /> 닫기
          </button>
        </div>

        <div
          className="modal-body"
          style={{ display: 'flex', flexDirection: 'column', gap: 12, maxHeight: 'calc(100vh - 170px)', overflow: 'auto' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className={`btn xs person-detail-btn${optionsOpen ? ' is-active' : ''}`}
              onClick={() => setOptionsOpen((v) => !v)}
            >
              <SlidersHorizontal size={12} />
              <span>상세 옵션</span>
              {optionsOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            </button>
            <SegmentedTabs<'range' | 'paste'>
              value={inputMode}
              onChange={setInputMode}
              items={[
                { value: 'range', label: '내선 범위 + 시작 IP' },
                { value: 'paste', label: '엑셀 붙여넣기' },
              ]}
            />
          </div>

          {optionsOpen && (
            <div style={{ padding: 10, borderRadius: 8, background: 'var(--surface-alt)' }}>
              <label className="field-label">지정 채널 번호 (단건 입력 시, 비우면 빈 슬롯 최솟값 자동 배정)</label>
              <input
                className="input sm mono"
                style={{ maxWidth: 240 }}
                value={customSlot}
                onChange={(e) => setCustomSlot(e.target.value)}
                placeholder={overview.freeSlots[0] ? `자동 (#${overview.freeSlots[0]})` : '자동'}
              />
            </div>
          )}

          <div className="media-create-grid">
            <div className="media-create-pane">
              {inputMode === 'range' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div>
                    <label className="field-label">내선번호 (예: 35018~35020)</label>
                    <input className="input mono" value={extSpec} onChange={(e) => setExtSpec(e.target.value)} placeholder="35018" autoFocus />
                  </div>
                  <div>
                    <label className="field-label">시작 VOIP IP</label>
                    <input className="input mono" value={startIp} onChange={(e) => setStartIp(e.target.value)} placeholder="10.62.146.148" />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="field-label">한 줄에 하나씩 "내선번호 [탭/공백/쉼표] VOIP IP" 붙여넣기</label>
                  <textarea
                    className="textarea mono"
                    rows={5}
                    value={pasteRaw}
                    onChange={(e) => setPasteRaw(e.target.value)}
                    placeholder={'35018\t10.62.146.148'}
                    autoFocus
                  />
                </div>
              )}

              <div className="media-target-strip">
                <span style={{ color: 'var(--muted)' }}>
                  다음 자동 배정 슬롯{' '}
                  <strong className="mono" style={{ color: 'var(--oxe)' }}>
                    {overview.freeSlots[0] != null ? `#${overview.freeSlots[0]}` : '-'}
                  </strong>
                </span>
                <span className={`pill ${overview.availableCount > 0 ? 'ok' : 'err'}`}>
                  잔여 {overview.availableCount}
                </span>
              </div>

              {parsed.errors.length > 0 && (
                <div className="prov-error-banner">
                  {parsed.errors.map((e, i) => <div key={i}>• {e}</div>)}
                </div>
              )}
            </div>

            <div className="media-create-preview-pane">
              {!ready ? (
                <div className="media-preview-placeholder">
                  <strong>배정 예정 슬롯 · 등록 실행</strong>
                  <span>내선번호와 VOIP IP를 입력하면 자동 배정될 CH# 번호를 미리 확인할 수 있습니다.</span>
                </div>
              ) : (
                <div className="prov-input-ready-reveal" style={{ maxHeight: 250, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>내선번호</th>
                        <th>VOIP IP</th>
                        <th>배정 예정 채널 번호</th>
                      </tr>
                    </thead>
                    <tbody>
                      {previewSlots.map((p, idx) => (
                        <tr key={p.ext}>
                          <td>{idx + 1}</td>
                          <td className="mono">{p.ext}</td>
                          <td className="mono">{p.ip}</td>
                          <td className="mono">
                            {p.assignedSlot != null ? (
                              <span className="pill ok"><span className="dot" /> CH#{p.assignedSlot}</span>
                            ) : (
                              <span className="pill err"><span className="dot" /> 가용 슬롯 없음</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn sm" disabled={busy} onClick={onClose}>
            닫기
          </button>
          {canWrite && (
            <button
              type="button"
              className="btn sm primary"
              disabled={!ready || busy}
              onClick={onCreate}
            >
              {busy ? <Loader2 size={12} className="spin" /> : <Plus size={12} />}
              STT 채널 등록 실행{ready ? ` (${parsed.pairs.length}건)` : ''}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

/* ==================== Modal 3: New STT Agent Account ==================== */

interface SttAccountCreateModalProps {
  open: boolean;
  overview: SttOverviewResponse;
  canWrite: boolean;
  customers: CustomerDto[];
  selectedGroup: string;
  setSelectedGroup: (v: string) => void;
  selectedAuth: string;
  setSelectedAuth: (v: string) => void;
  detailOpen: boolean;
  setDetailOpen: React.Dispatch<React.SetStateAction<boolean>>;
  source: 'genesys' | 'manual';
  setSource: (v: 'genesys' | 'manual') => void;
  accCustomer: string;
  setAccCustomer: (v: string) => void;
  genesysPersons: PersonManageItem[];
  genesysLoading: boolean;
  selectedPersonKeys: Set<string>;
  setSelectedPersonKeys: (v: Set<string>) => void;
  personExtMap: Record<string, string>;
  setPersonExtMap: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  personIpMap: Record<string, string>;
  setPersonIpMap: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  manualRows: { userName: string; userId: string; ext: string; ctiId: string; voIP: string }[];
  setManualRows: React.Dispatch<
    React.SetStateAction<{ userName: string; userId: string; ext: string; ctiId: string; voIP: string }[]>
  >;
  readyCount: number;
  busy: boolean;
  onFetchGenesysPersons: () => void;
  onCreate: () => void;
  onClose: () => void;
}

export const SttAccountCreateModal: React.FC<SttAccountCreateModalProps> = ({
  open,
  overview,
  canWrite,
  customers,
  selectedGroup,
  setSelectedGroup,
  selectedAuth,
  setSelectedAuth,
  detailOpen,
  setDetailOpen,
  source,
  setSource,
  accCustomer,
  setAccCustomer,
  genesysPersons,
  genesysLoading,
  selectedPersonKeys,
  setSelectedPersonKeys,
  personExtMap,
  setPersonExtMap,
  personIpMap,
  setPersonIpMap,
  manualRows,
  setManualRows,
  readyCount,
  busy,
  onFetchGenesysPersons,
  onCreate,
  onClose,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  const selectedAuthName =
    overview.authGroups.find((a) => a.authType === selectedAuth)?.authTypeName || 'Default Users';

  return (
    <div className="modal-backdrop" onClick={() => !busy && onClose()}>
      <div
        className="modal-card"
        style={{ width: 960, maxWidth: 'calc(100vw - 32px)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Plus size={16} style={{ color: 'var(--oxe)' }} />
            <span style={{ fontWeight: 700, fontSize: 14 }}>신규 STT 상담사 계정 등록</span>
          </div>
          <button type="button" className="btn xs" disabled={busy} onClick={onClose}>
            <X size={12} /> 닫기
          </button>
        </div>

        <div
          className="modal-body"
          style={{ display: 'flex', flexDirection: 'column', gap: 12, maxHeight: 'calc(100vh - 170px)', overflow: 'auto' }}
        >
          {/* Step 1: Select Group */}
          <div className="card prov-step-card" style={{ maxWidth: 'none', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="block-header" style={{ marginBottom: 0 }}>
              <div className="block-title-group">
                <span className={`prov-step-badge ${selectedGroup ? 'is-done' : 'is-active'}`}>
                  {selectedGroup ? <Check size={11} /> : 'Step 1'}
                </span>
                <span className="block-title">소속 그룹 선택</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="chip">{selectedAuthName} · 초기 PW {overview.defaultUserPw || 'ucess1!'}</span>
                <button
                  type="button"
                  className={`btn xs person-detail-btn${detailOpen ? ' is-active' : ''}`}
                  onClick={() => setDetailOpen((v) => !v)}
                >
                  <SlidersHorizontal size={12} />
                  <span>권한/초기PW</span>
                  {detailOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                </button>
              </div>
            </div>

            <select
              className="select"
              value={selectedGroup}
              onChange={(e) => setSelectedGroup(e.target.value)}
            >
              <option value="">-- 소속 그룹 선택 --</option>
              {overview.groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.pathLabel}
                </option>
              ))}
            </select>

            {detailOpen && (
              <div className="infra-summary-grid-2" style={{ marginBottom: 0, padding: 10, borderRadius: 8, background: 'var(--surface-alt)' }}>
                <div>
                  <label className="field-label">권한 그룹</label>
                  <select
                    className="select sm"
                    value={selectedAuth}
                    onChange={(e) => setSelectedAuth(e.target.value)}
                  >
                    {overview.authGroups.length === 0 ? (
                      <option value="1000">Default Users</option>
                    ) : (
                      overview.authGroups.map((a) => (
                        <option key={a.authType} value={a.authType}>
                          {a.authTypeName}
                        </option>
                      ))
                    )}
                  </select>
                </div>
                <div>
                  <label className="field-label">초기 비밀번호</label>
                  <input className="input sm mono" readOnly value={overview.defaultUserPw || 'ucess1!'} />
                </div>
              </div>
            )}
          </div>

          {/* Step 2 */}
          {selectedGroup && (
            <div className="card prov-step-card prov-input-ready-reveal" style={{ maxWidth: 'none', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="block-header" style={{ marginBottom: 0 }}>
                <div className="block-title-group">
                  <span className="prov-step-badge is-active">Step 2</span>
                  <span className="block-title">등록할 상담사 지정</span>
                </div>
                <SegmentedTabs<'genesys' | 'manual'>
                  value={source}
                  onChange={setSource}
                  items={[
                    { value: 'genesys', label: 'Genesys 센터 불러오기' },
                    { value: 'manual', label: '직접 입력' },
                  ]}
                />
              </div>

              {source === 'genesys' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Users size={14} style={{ color: 'var(--primary)' }} />
                    <select
                      className="select sm"
                      style={{ width: 240 }}
                      value={accCustomer}
                      onChange={(e) => setAccCustomer(e.target.value)}
                    >
                      <option value="">-- 센터 선택 --</option>
                      {customers.map((c) => (
                        <option key={c.name} value={c.name}>{c.name}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn sm"
                      disabled={!accCustomer || genesysLoading}
                      onClick={onFetchGenesysPersons}
                    >
                      {genesysLoading ? <Loader2 size={12} className="spin" /> : <Search size={12} />} 상담사 불러오기
                    </button>
                  </div>

                  {genesysPersons.length > 0 && (
                    <div style={{ maxHeight: 280, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 6 }}>
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th style={{ width: 32 }}>선택</th>
                            <th>상담사명 (First/User)</th>
                            <th>상담사 ID (EmpID)</th>
                            <th>CTI ID (Agent Login)</th>
                            <th>내선번호</th>
                            <th>VOIP IP</th>
                          </tr>
                        </thead>
                        <tbody>
                          {genesysPersons.map((p) => {
                            const key = p.employeeId || p.userName;
                            const checked = selectedPersonKeys.has(key);
                            return (
                              <tr key={key}>
                                <td>
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => {
                                      const next = new Set(selectedPersonKeys);
                                      if (e.target.checked) next.add(key);
                                      else next.delete(key);
                                      setSelectedPersonKeys(next);
                                    }}
                                  />
                                </td>
                                <td className="mono">{p.firstName || p.userName}</td>
                                <td className="mono">{p.employeeId}</td>
                                <td className="mono">{p.agentLogins?.[0] || p.agentLogin || '-'}</td>
                                <td>
                                  <input
                                    className="input sm mono"
                                    value={personExtMap[key] || ''}
                                    onChange={(e) => setPersonExtMap((m) => ({ ...m, [key]: e.target.value }))}
                                    placeholder="예: 35018"
                                  />
                                </td>
                                <td>
                                  <input
                                    className="input sm mono"
                                    value={personIpMap[key] || ''}
                                    onChange={(e) => setPersonIpMap((m) => ({ ...m, [key]: e.target.value }))}
                                    placeholder="예: 10.62.146.148"
                                  />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="btn xs"
                      onClick={() =>
                        setManualRows((r) => [...r, { userName: '', userId: '', ext: '', ctiId: '', voIP: '' }])
                      }
                    >
                      <Plus size={11} /> 행 추가
                    </button>
                  </div>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>상담사명 (User ID)</th>
                        <th>상담사 ID (EmpID)</th>
                        <th>내선번호</th>
                        <th>CTI ID</th>
                        <th>VOIP IP</th>
                      </tr>
                    </thead>
                    <tbody>
                      {manualRows.map((row, idx) => (
                        <tr key={idx}>
                          <td>
                            <input
                              className="input sm mono"
                              value={row.userName}
                              onChange={(e) =>
                                setManualRows((prev) => prev.map((x, i) => (i === idx ? { ...x, userName: e.target.value } : x)))
                              }
                              placeholder="First Name / User ID"
                            />
                          </td>
                          <td>
                            <input
                              className="input sm mono"
                              value={row.userId}
                              onChange={(e) =>
                                setManualRows((prev) => prev.map((x, i) => (i === idx ? { ...x, userId: e.target.value } : x)))
                              }
                              placeholder="Employee ID"
                            />
                          </td>
                          <td>
                            <input
                              className="input sm mono"
                              value={row.ext}
                              onChange={(e) =>
                                setManualRows((prev) => prev.map((x, i) => (i === idx ? { ...x, ext: e.target.value } : x)))
                              }
                              placeholder="35018"
                            />
                          </td>
                          <td>
                            <input
                              className="input sm mono"
                              value={row.ctiId}
                              onChange={(e) =>
                                setManualRows((prev) => prev.map((x, i) => (i === idx ? { ...x, ctiId: e.target.value } : x)))
                              }
                              placeholder="75018"
                            />
                          </td>
                          <td>
                            <input
                              className="input sm mono"
                              value={row.voIP}
                              onChange={(e) =>
                                setManualRows((prev) => prev.map((x, i) => (i === idx ? { ...x, voIP: e.target.value } : x)))
                              }
                              placeholder="10.62.146.148"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn sm" disabled={busy} onClick={onClose}>
            닫기
          </button>
          {canWrite && (
            <button
              type="button"
              className="btn sm primary"
              disabled={!selectedGroup || readyCount === 0 || busy}
              onClick={onCreate}
            >
              {busy ? <Loader2 size={12} className="spin" /> : <Plus size={12} />}
              STT 상담사 계정 생성{readyCount > 0 ? ` (${readyCount}명)` : ''}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

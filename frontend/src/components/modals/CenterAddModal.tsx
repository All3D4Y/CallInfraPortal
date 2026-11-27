import React, { useMemo, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { api } from '../../api/client';
import { useToast } from '../Toast';
import { CmCenterItemResult, CustomerDto, OxePresetDto } from '../../types/portal';

interface Props {
  open: boolean;
  onClose: () => void;
  existingCustomers: CustomerDto[];
  switchName?: string;
  onCreated: () => void;
}

const LOCATIONS = [
  '없음 (상위 폴더 직접)',
  '1층', '2층', '3층', '4층', '5층', '6층', '7층', '8층', '9층', '10층', '11층', '12층', '13층', '14층',
  '가산', '구로', '여의도', '성수', '강남', '기타',
];

const emptyPreset = (): OxePresetDto => ({
  label: '',
  entityNo: '',
  entityName: '',
  agentPg: '',
  sampleExt: '',
  sampleLoginId: '',
  source: 'Manual',
  dnRange: '',
  ctiRange: '',
  note: '',
});

export const CenterAddModal: React.FC<Props> = ({
  open,
  onClose,
  existingCustomers,
  switchName = 'TServerAlcatel',
  onCreated,
}) => {
  const { notify } = useToast();
  const [location, setLocation] = useState(LOCATIONS[0]);
  const [centerName, setCenterName] = useState('');
  const [note, setNote] = useState('');
  const [useVQueue, setUseVQueue] = useState(false);
  const [useIvr, setUseIvr] = useState(false);
  const [createConfigFolders, setCreateConfigFolders] = useState(true);
  const [presets, setPresets] = useState<OxePresetDto[]>([emptyPreset()]);
  const [checkedItems, setCheckedItems] = useState<CmCenterItemResult[] | null>(null);
  const [logs, setLogs] = useState<string[]>([
    '신규 센터명과 옵션(VQueue, IVR)을 입력한 후 [Config 사전 점검] 또는 [Config 생성 + 센터 저장]을 실행하세요.',
  ]);
  const [busy, setBusy] = useState(false);

  const effectiveLoc = location.startsWith('없음') ? '' : location.trim();
  const existingCustomer = useMemo(() => {
    const key = centerName.trim().toLowerCase();
    return key ? existingCustomers.find((c) => c.name.trim().toLowerCase() === key) : undefined;
  }, [centerName, existingCustomers]);

  const previewRows = useMemo(() => {
    if (checkedItems) return checkedItems;
    const cn = centerName.trim() || '(센터명)';
    const locParts = effectiveLoc ? [effectiveLoc, cn] : [cn];
    const items: { label: string; kind: string; path: string; status: string }[] = [
      { label: 'Persons 폴더', kind: 'Folder', path: ['Configuration', 'Environment', 'Persons', ...locParts].join(' > '), status: '예정' },
      { label: 'Places (AGENT) 폴더', kind: 'Folder', path: ['Configuration', 'Environment', 'Places', 'AGENT', ...locParts].join(' > '), status: '예정' },
      { label: 'Agent Logins 폴더', kind: 'Folder', path: ['Configuration', 'Environment', 'Switches', switchName, 'Agent Logins', ...locParts].join(' > '), status: '예정' },
      { label: 'ACDPosition 폴더', kind: 'Folder', path: ['Configuration', 'Environment', 'Switches', switchName, 'DNs', 'ACDPosition', ...locParts].join(' > '), status: '예정' },
      { label: 'AGENT_DN 폴더', kind: 'Folder', path: ['Configuration', 'Environment', 'Switches', switchName, 'DNs', 'AGENT_DN', ...locParts].join(' > '), status: '예정' },
      { label: 'RSI 폴더', kind: 'Folder', path: ['Configuration', 'Environment', 'Switches', switchName, 'DNs', 'RSI', ...locParts].join(' > '), status: '예정' },
      { label: 'Agent Groups 폴더', kind: 'Folder', path: ['Configuration', 'Environment', 'Agent Groups', cn].join(' > '), status: '예정' },
      { label: 'DN Groups 폴더', kind: 'Folder', path: ['Configuration', 'Environment', 'DN Groups', cn].join(' > '), status: '예정' },
      { label: 'Scripts (유세스파트너스)', kind: 'Folder', path: ['Configuration', 'Environment', 'Scripts', '유세스파트너스', cn].join(' > '), status: '예정' },
      { label: 'VQueue 폴더', kind: 'Folder', path: ['Configuration', 'Environment', 'Switches', switchName, 'DNs', 'VQueue', cn].join(' > '), status: useVQueue ? '생성 예정' : '옵션 미사용' },
      { label: 'Place Group 오브젝트', kind: 'PlaceGroup', path: ['Configuration', 'Environment', 'Place Groups', cn].join(' > '), status: useIvr ? '생성 예정' : '옵션 미사용' },
    ];
    return items;
  }, [checkedItems, centerName, effectiveLoc, switchName, useVQueue, useIvr]);

  if (!open) return null;

  const fillSample = () => {
    setLocation('8층');
    setCenterName('FTEST');
    setNote('웹 포탈 테스트 센터');
    setUseVQueue(false);
    setUseIvr(false);
    setPresets([
      {
        label: '테스트 인바운드 (Ent 99 / PG 699)',
        entityNo: '99',
        entityName: 'FTEST',
        agentPg: '699',
        sampleExt: '39950',
        sampleLoginId: '79950',
        source: 'Sample',
        dnRange: '39950~39955',
        ctiRange: '79950~79955',
        note: '테스트용 대역',
      },
    ]);
    setCheckedItems(null);
  };

  const resetForm = () => {
    setLocation(LOCATIONS[0]);
    setCenterName('');
    setNote('');
    setUseVQueue(false);
    setUseIvr(false);
    setCreateConfigFolders(true);
    setPresets([emptyPreset()]);
    setCheckedItems(null);
    setLogs(['초기화 완료']);
  };

  const handlePrecheck = async () => {
    const cn = centerName.trim();
    if (!cn) return notify('센터명을 입력하세요.', 'warn');
    setBusy(true);
    try {
      const resp = await api.checkCenter({
        centerName: cn,
        location: effectiveLoc,
        useVQueue,
        useIvr,
      });
      setCheckedItems(resp.items);
      setLogs(resp.logs);
      notify('Config 사전 점검 완료', 'ok');
    } catch (e: any) {
      setLogs((prev) => [...prev, `[오류] ${e.message}`]);
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async () => {
    const cn = centerName.trim();
    if (!cn) return notify('센터명을 입력하세요.', 'warn');
    setBusy(true);
    try {
      const locSegs = effectiveLoc ? [effectiveLoc, cn] : [cn];
      const validPresets = presets.filter(
        (p) =>
          p.entityNo.trim() ||
          p.agentPg.trim() ||
          p.sampleExt.trim() ||
          p.sampleLoginId.trim() ||
          p.dnRange.trim() ||
          p.ctiRange.trim() ||
          p.label.trim()
      );
      const payload: CustomerDto = {
        name: cn,
        floor: effectiveLoc,
        agentLogin: locSegs,
        acdPosition: locSegs,
        agentDn: locSegs,
        place: locSegs,
        rsi: locSegs,
        useVQueue,
        useIvr,
        note: note.trim(),
        oxePresets: validPresets.map((p, idx) => ({
          ...p,
          label:
            p.label.trim() ||
            `${cn} #${idx + 1} (Ent ${p.entityNo.trim() || '-'} / PG ${p.agentPg.trim() || '-'})`,
        })),
      };

      const resp = await api.popupCreateCenter(payload, createConfigFolders);
      if (resp.cmResult?.items) setCheckedItems(resp.cmResult.items);
      if (resp.cmResult?.logs) setLogs(resp.cmResult.logs);
      else setLogs((prev) => [...prev, resp.message]);

      notify(resp.message || `센터 '${cn}' 생성 완료`, 'ok');
      onCreated();
    } catch (e: any) {
      setLogs((prev) => [...prev, `[오류] ${e.message}`]);
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const updatePreset = (idx: number, field: keyof OxePresetDto, val: string) => {
    setPresets((prev) => prev.map((row, i) => (i === idx ? { ...row, [field]: val } : row)));
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 1120, height: '86vh' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="chip">Config · 선번장</span>
            <span style={{ fontWeight: 700, fontSize: 13.5 }}>신규 센터 추가</span>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>
              Configuration\Environment 폴더 · Place Group · 선번장 DB & 프리셋 동시 등록
            </span>
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <button className="btn xs" onClick={fillSample}>예시 채우기 (FTEST)</button>
            <button className="btn xs" onClick={resetForm}>초기화</button>
            <button className="btn xs" onClick={onClose}><X size={14} /></button>
          </div>
        </div>

        <div className="modal-body" style={{ display: 'grid', gridTemplateColumns: '520px 1fr', gap: 12, overflow: 'hidden' }}>
          {/* LEFT */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, overflow: 'auto' }}>
            <div className="card">
              <div className="block-header">
                <div className="block-title-group">
                  <span className="block-accent" />
                  <span className="block-title">센터 기본 정보</span>
                </div>
                <span className={`pill ${existingCustomer ? 'warn' : ''}`}>
                  {existingCustomer ? '기존 카탈로그 존재' : '신규'}
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 8, marginBottom: 8 }}>
                <div>
                  <label className="field-label">위치 (층수/지역)</label>
                  <select
                    className="select"
                    value={location}
                    onChange={(e) => {
                      setLocation(e.target.value);
                      setCheckedItems(null);
                    }}
                  >
                    {LOCATIONS.map((l) => (
                      <option key={l} value={l}>{l}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">센터명 *</label>
                  <input
                    className="input"
                    value={centerName}
                    onChange={(e) => {
                      setCenterName(e.target.value);
                      setCheckedItems(null);
                    }}
                    placeholder="예: 더본, __TEST__"
                  />
                </div>
              </div>

              <div style={{ marginBottom: 8 }}>
                <label className="field-label">비고 (선택)</label>
                <input className="input sm" value={note} onChange={(e) => setNote(e.target.value)} />
              </div>

              <div
                style={{
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--border)',
                  borderRadius: 6,
                  padding: '8px 10px',
                  marginBottom: 10,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  fontSize: 12,
                }}
              >
                <div style={{ fontWeight: 600 }}>Config 구성 옵션</div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input type="checkbox" checked={createConfigFolders} onChange={(e) => setCreateConfigFolders(e.target.checked)} />
                  Genesys Config 폴더 자동 생성 포함
                </label>
                <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={useVQueue}
                      onChange={(e) => {
                        setUseVQueue(e.target.checked);
                        setCheckedItems(null);
                      }}
                    />
                    VQueue 사용 (DNs\VQueue)
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={useIvr}
                      onChange={(e) => {
                        setUseIvr(e.target.checked);
                        setCheckedItems(null);
                      }}
                    />
                    IVR 사용 (Place Group)
                  </label>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn" disabled={busy} onClick={handlePrecheck}>
                  Config 사전 점검
                </button>
                <button className="btn primary" disabled={busy} onClick={handleCreate}>
                  {createConfigFolders ? 'Config 생성 + 센터 저장' : '선번장 · 프리셋만 저장'}
                </button>
              </div>
            </div>

            <div className="card" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 240 }}>
              <div className="block-header">
                <div className="block-title-group">
                  <span className="block-accent oxe" />
                  <span className="block-title">OXE 프리셋 · 선번장</span>
                  <span className="block-subtitle">(선택 · 다건)</span>
                </div>
                <button className="btn xs" onClick={() => setPresets((p) => [...p, emptyPreset()])}>
                  <Plus size={12} /> 추가
                </button>
              </div>

              <div className="table-wrap" style={{ flex: 1 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>라벨</th>
                      <th>Ent</th>
                      <th>PG</th>
                      <th>기준내선</th>
                      <th>기준CTI</th>
                      <th>내선대역</th>
                      <th>CTI대역</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {presets.map((p, idx) => (
                      <tr key={idx}>
                        <td><input className="input sm" style={{ minWidth: 110 }} value={p.label} onChange={(e) => updatePreset(idx, 'label', e.target.value)} placeholder="자동" /></td>
                        <td><input className="input sm mono" style={{ width: 52 }} value={p.entityNo} onChange={(e) => updatePreset(idx, 'entityNo', e.target.value)} /></td>
                        <td><input className="input sm mono" style={{ width: 54 }} value={p.agentPg} onChange={(e) => updatePreset(idx, 'agentPg', e.target.value)} /></td>
                        <td><input className="input sm mono" style={{ width: 66 }} value={p.sampleExt} onChange={(e) => updatePreset(idx, 'sampleExt', e.target.value)} /></td>
                        <td><input className="input sm mono" style={{ width: 66 }} value={p.sampleLoginId} onChange={(e) => updatePreset(idx, 'sampleLoginId', e.target.value)} /></td>
                        <td><input className="input sm mono" style={{ width: 96 }} value={p.dnRange} onChange={(e) => updatePreset(idx, 'dnRange', e.target.value)} /></td>
                        <td><input className="input sm mono" style={{ width: 96 }} value={p.ctiRange} onChange={(e) => updatePreset(idx, 'ctiRange', e.target.value)} /></td>
                        <td>
                          {presets.length > 1 && (
                            <button className="btn xs" onClick={() => setPresets((prev) => prev.filter((_, i) => i !== idx))}>
                              <Trash2 size={12} />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* RIGHT */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0 }}>
            <div className="card" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
              <div className="block-header">
                <div className="block-title-group">
                  <span className="block-accent" />
                  <span className="block-title">생성 대상 Config 경로 미리보기</span>
                </div>
                <span className="chip">총 {previewRows.length}건</span>
              </div>
              <div className="table-wrap" style={{ flex: 1 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>항목</th>
                      <th>유형</th>
                      <th>Config 경로</th>
                      <th>상태</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.map((item: any, idx) => (
                      <tr key={idx}>
                        <td style={{ fontWeight: 600 }}>{item.label}</td>
                        <td>{item.kind}</td>
                        <td className="mono" style={{ fontSize: 11 }}>{item.path}</td>
                        <td>
                          <span
                            className={`pill ${
                              item.status === 'CREATED' || item.status === 'OK' || item.status === 'EXISTS'
                                ? 'ok'
                                : item.status === 'FAILED'
                                ? 'err'
                                : item.status === 'CREATE_TARGET' || item.status === 'MISSING'
                                ? 'warn'
                                : ''
                            }`}
                          >
                            {item.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card" style={{ height: 180, display: 'flex', flexDirection: 'column' }}>
              <div className="block-header" style={{ marginBottom: 6 }}>
                <span className="block-title">실행 로그</span>
              </div>
              <div className="console-box" style={{ flex: 1 }}>
                {logs.join('\n')}
              </div>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
            센터 생성 시 PostgreSQL 선번장(dialplan_centers) 및 고객사 프리셋(cm_customers)에 함께 반영됩니다.
          </span>
          <button className="btn" onClick={onClose}>닫기</button>
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { Copy, Database, X } from 'lucide-react';
import { api } from '../../api/client';
import { useToast } from '../Toast';
import { EmptyNumberReportDto, ExternalResourceConnectorDto } from '../../types/portal';
import { UserPreferences } from '../../utils/userPrefs';

interface Props {
  open: boolean;
  onClose: () => void;
  prefs?: UserPreferences;
}

export const EmptyNumberModal: React.FC<Props> = ({ open, onClose, prefs }) => {
  const { notify } = useToast();
  const [data, setData] = useState<EmptyNumberReportDto | null>(null);
  const [connectors, setConnectors] = useState<ExternalResourceConnectorDto[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    Promise.all([
      api.emptyNumbers(),
      api.getResourceConnectors().catch(() => ({ connectors: [] })),
    ])
      .then(([report, conn]) => {
        setData(report);
        setConnectors(conn.connectors || []);
      })
      .catch((e) => notify(e.message, 'err'))
      .finally(() => setLoading(false));
  }, [open, notify]);

  const entityMin = Number(prefs?.emptyEntityMin || '10') || 10;
  const entityMax = Number(prefs?.emptyEntityMax || '150') || 150;
  const p6Min = Number(prefs?.empty6xxMin || '600') || 600;
  const p6Max = Number(prefs?.empty6xxMax || '699') || 699;

  const filteredEntities = useMemo(() => {
    const raw = data?.freeEntityNumbers || [];
    return raw.filter((v) => {
      const n = Number(v);
      return Number.isNaN(n) || (n >= entityMin && n <= entityMax);
    });
  }, [data, entityMin, entityMax]);

  const filtered6xx = useMemo(() => {
    const raw = data?.freeCenter6xxPrefixes || [];
    return raw.filter((v) => {
      const n = Number(v);
      return Number.isNaN(n) || (n >= p6Min && n <= p6Max);
    });
  }, [data, p6Min, p6Max]);

  if (!open) return null;

  const copyNum = (val: string) => {
    navigator.clipboard.writeText(val);
    notify(`'${val}' 클립보드 복사됨`, 'ok');
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 860, maxHeight: '88vh' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="chip">RESOURCE SCAN</span>
            <span style={{ fontWeight: 700 }}>미할당 번호 · 미사용 자원 스캔 (개인 범위 &amp; 외부 DB 연동 틀)</span>
          </div>
          <button className="btn xs" onClick={onClose}><X size={14} /></button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* Connector Framework Banner */}
          <div className="card" style={{ background: 'var(--surface-alt)' }}>
            <div className="block-header" style={{ marginBottom: 6 }}>
              <div className="block-title-group">
                <Database size={14} style={{ color: 'var(--primary)' }} />
                <span className="block-title">스캔 연동 소스 상태</span>
              </div>
              <span className="block-subtitle">
                개인 스캔 기준은 [개인 설정 &gt; 내 정합성 · 스캔 기준]에서 계정별로 변경 가능
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              {connectors.map((c) => {
                const userEnabled =
                  c.id === 'rec-db'
                    ? prefs?.emptyRecDbEnabled
                    : c.id === 'ap-db'
                      ? prefs?.emptyApDbEnabled
                      : true;
                const profileNote =
                  c.id === 'rec-db'
                    ? prefs?.recDbProfile
                    : c.id === 'ap-db'
                      ? prefs?.apDbProfile
                      : '';
                return (
                  <div
                    key={c.id}
                    style={{
                      padding: 8,
                      borderRadius: 6,
                      border: '1px solid var(--border)',
                      background: 'var(--surface)',
                      fontSize: 11.5,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                      <strong style={{ fontSize: 12 }}>{c.label}</strong>
                      <span className={`pill ${c.status === 'CONNECTED' ? 'ok' : 'warn'}`}>
                        {c.status === 'CONNECTED' ? '연동됨' : '연동 예정(틀)'}
                      </span>
                    </div>
                    <div style={{ color: 'var(--muted)', lineHeight: 1.4 }}>{c.detail}</div>
                    {c.configurable && (
                      <div style={{ marginTop: 4, fontSize: 11, color: userEnabled ? 'var(--primary)' : 'var(--muted)' }}>
                        내 설정: {userEnabled ? `활성 예정${profileNote ? ` (${profileNote})` : ''}` : '미포함'}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {loading || !data ? (
            <div style={{ padding: 30, textAlign: 'center', color: 'var(--muted)' }}>
              선번장 전체 리소스 스캔 중...
            </div>
          ) : (
            <>
              <div className="card">
                <div className="block-header">
                  <span className="block-title">미사용 Entity NO (내 범위: {entityMin} ~ {entityMax})</span>
                  <span className="chip">{filteredEntities.length}개 가용</span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {filteredEntities.slice(0, 60).map((n) => (
                    <button key={n} className="btn xs mono" onClick={() => copyNum(n)}>
                      {n} <Copy size={10} />
                    </button>
                  ))}
                  {filteredEntities.length > 60 && (
                    <span className="muted" style={{ fontSize: 11.5 }}>
                      외 {filteredEntities.length - 60}개
                    </span>
                  )}
                  {filteredEntities.length === 0 && (
                    <span className="muted" style={{ fontSize: 11.5 }}>설정 범위 내 가용 Entity가 없습니다.</span>
                  )}
                </div>
              </div>

              <div className="card">
                <div className="block-header">
                  <span className="block-title">미사용 6XX 센터 대역 (내 범위: {p6Min} ~ {p6Max})</span>
                  <span className="chip">{filtered6xx.length}개 가용</span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {filtered6xx.slice(0, 60).map((n) => (
                    <button key={n} className="btn xs mono" onClick={() => copyNum(n)}>
                      {n}
                    </button>
                  ))}
                  {filtered6xx.length === 0 && (
                    <span className="muted" style={{ fontSize: 11.5 }}>설정 범위 내 가용 6XX 대역이 없습니다.</span>
                  )}
                </div>
              </div>

              <div className="card">
                <div className="block-header">
                  <span className="block-title">미사용 IP IVR DN (21001~21120 / 22001~22120 / 23001~23100)</span>
                  <span className="chip">{data.freeIvrDns.length}개 가용</span>
                </div>
                <div className="mono" style={{ fontSize: 12, lineHeight: 1.6, maxHeight: 110, overflow: 'auto' }}>
                  {data.freeIvrDns.slice(0, 80).join(', ')}
                  {data.freeIvrDns.length > 80 ? ` ... (총 ${data.freeIvrDns.length}개)` : ''}
                </div>
              </div>

              <div className="card">
                <div className="block-header">
                  <span className="block-title">미사용 D.V.G 멘트 번호</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {Object.entries(data.freeDvgByBand || {}).map(([band, nums]) => (
                    <div key={band} style={{ fontSize: 12 }}>
                      <strong className="mono">{band}:</strong>{' '}
                      <span className="mono" style={{ color: 'var(--muted)' }}>
                        {nums.slice(0, 24).join(', ')}
                        {nums.length > 24 ? ` ... (${nums.length}개 가용)` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="modal-footer">
          <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>번호를 클릭하면 클립보드에 복사됩니다.</span>
          <button className="btn" onClick={onClose}>닫기</button>
        </div>
      </div>
    </div>
  );
};

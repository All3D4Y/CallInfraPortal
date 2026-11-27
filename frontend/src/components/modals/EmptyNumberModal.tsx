import React, { useEffect, useState } from 'react';
import { Copy, X } from 'lucide-react';
import { api } from '../../api/client';
import { useToast } from '../Toast';
import { EmptyNumberReportDto } from '../../types/portal';

interface Props {
  open: boolean;
  onClose: () => void;
}

export const EmptyNumberModal: React.FC<Props> = ({ open, onClose }) => {
  const { notify } = useToast();
  const [data, setData] = useState<EmptyNumberReportDto | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    api
      .emptyNumbers()
      .then(setData)
      .catch((e) => notify(e.message, 'err'))
      .finally(() => setLoading(false));
  }, [open, notify]);

  if (!open) return null;

  const copyNum = (val: string) => {
    navigator.clipboard.writeText(val);
    notify(`'${val}' 클립보드 복사됨`, 'ok');
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 820, maxHeight: '85vh' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="chip">RESOURCE SCAN</span>
            <span style={{ fontWeight: 700 }}>미할당 번호 찾기 (Entity · 6XX 대역 · IP IVR DN · D.V.G 멘트)</span>
          </div>
          <button className="btn xs" onClick={onClose}><X size={14} /></button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {loading || !data ? (
            <div style={{ padding: 30, textAlign: 'center', color: 'var(--muted)' }}>
              선번장 전체 리소스 스캔 중...
            </div>
          ) : (
            <>
              <div className="card">
                <div className="block-header">
                  <span className="block-title">미사용 Entity NO (10 ~ 150 기준)</span>
                  <span className="chip">{data.freeEntityNumbers.length}개 가용</span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {data.freeEntityNumbers.slice(0, 60).map((n) => (
                    <button key={n} className="btn xs mono" onClick={() => copyNum(n)}>
                      {n} <Copy size={10} />
                    </button>
                  ))}
                  {data.freeEntityNumbers.length > 60 && (
                    <span className="muted" style={{ fontSize: 11.5 }}>
                      외 {data.freeEntityNumbers.length - 60}개
                    </span>
                  )}
                </div>
              </div>

              <div className="card">
                <div className="block-header">
                  <span className="block-title">미사용 6XX 센터 대역 (RSI · Pilot · Queue · PG)</span>
                  <span className="chip">{data.freeCenter6xxPrefixes.length}개 가용</span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {data.freeCenter6xxPrefixes.slice(0, 60).map((n) => (
                    <button key={n} className="btn xs mono" onClick={() => copyNum(n)}>
                      {n}
                    </button>
                  ))}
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

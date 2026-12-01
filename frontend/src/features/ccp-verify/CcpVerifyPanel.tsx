import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Download, FileCode2, GitCompare, RefreshCw, X } from 'lucide-react';
import { api } from '../../api/client';
import { useToast } from '../../components/Toast';
import { SegmentedTabs } from '../../components/SegmentedTabs';

interface RawMetricSnapshot {
  key: string;
  tier: string;
  customerName: string;
  objectId: string;
  objectType: string;
  statType: string;
  timeProfile: string;
  timeRange: string;
  filter: string;
  statisticId?: number;
  status: string;
  lastError: string;
  intValue?: number | null;
  stringValue: string;
  intervalLength?: number | null;
  serverTimestamp?: number | null;
  rawStateSummary: string;
  updatedAtMs: number;
}

interface VerifyRawResponse {
  customerName: string;
  rawMetrics: RawMetricSnapshot[];
  computedValues: Record<string, unknown>;
  generatedAtMs: number;
}

interface DiffRow {
  metricKey: string;
  label: string;
  portalValue: number;
  ccpulseValue?: number | null;
  delta?: number | null;
  status: string;
  sourceStatTypes: string;
}

interface VerifyDiffResponse {
  customerName: string;
  totalRows: number;
  matchedCount: number;
  mismatchCount: number;
  rows: DiffRow[];
}

interface Props {
  customerName: string;
  onClose: () => void;
}

const CcpVerifyPanel: React.FC<Props> = ({ customerName, onClose }) => {
  const { notify } = useToast();
  const [tab, setTab] = useState<'raw' | 'diff'>('raw');
  const [rawResp, setRawResp] = useState<VerifyRawResponse | null>(null);
  const [diffResp, setDiffResp] = useState<VerifyDiffResponse | null>(null);
  const [pastedText, setPastedText] = useState(
    'loggedInAgents=14\nwaitAgents=7\nonCallAgents=2\nacwAgents=2\nnotReadyAgents=3\nenteredCalls=0\nansweredCalls=0\nabandonedCalls=0\nslaPercent=0'
  );
  const [loading, setLoading] = useState(false);
  const [rawFilter, setRawFilter] = useState('');

  const loadRaw = useCallback(async () => {
    setLoading(true);
    try {
      const qs = customerName ? `?customer=${encodeURIComponent(customerName)}` : '';
      const res = await api.rawGet<VerifyRawResponse>(`/api/ccp/verify/raw${qs}`);
      setRawResp(res);
    } catch (e: any) {
      notify(`검증 데이터 조회 실패: ${e.message}`, 'err');
    } finally {
      setLoading(false);
    }
  }, [customerName, notify]);

  useEffect(() => {
    loadRaw();
  }, [loadRaw]);

  const runDiff = async () => {
    if (!customerName) {
      return notify('상단에서 비교할 특정 센터를 먼저 선택하세요.', 'warn');
    }
    setLoading(true);
    try {
      const res = await api.rawPost<VerifyDiffResponse>('/api/ccp/verify/diff', {
        customerName,
        pastedText,
      });
      setDiffResp(res);
      notify(`CCPulse+ 대조 완료 (일치 ${res.matchedCount}건, 차이 ${res.mismatchCount}건)`, res.mismatchCount === 0 ? 'ok' : 'warn');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setLoading(false);
    }
  };

  const filteredRaw = (rawResp?.rawMetrics || []).filter((r) => {
    const q = rawFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      r.objectId.toLowerCase().includes(q) ||
      r.statType.toLowerCase().includes(q) ||
      r.status.toLowerCase().includes(q) ||
      r.filter.toLowerCase().includes(q)
    );
  });

  return (
    <div className="card" style={{ borderColor: 'var(--oxe)', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="block-header" style={{ marginBottom: 0 }}>
        <div className="block-title-group">
          <GitCompare size={15} />
          <span className="block-title">CCPulse+ 교차 검증 모듈 (독립 탈부착 모드)</span>
          <span className="chip">{customerName || '전체 센터'}</span>
          <span className="pill warn">검증 완료 후 ccp.verify.enabled=false로 제거 가능</span>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <SegmentedTabs
            value={tab}
            onChange={setTab}
            ariaLabel="교차 검증 보기 탭"
            items={[
              {
                value: 'raw',
                label: (
                  <>
                    <FileCode2 size={11} /> 원시 EventInfo ({filteredRaw.length})
                  </>
                ),
              },
              {
                value: 'diff',
                label: (
                  <>
                    <CheckCircle2 size={11} /> CCPulse+ 수치 비교
                  </>
                ),
              },
            ]}
          />
          <button className="btn xs" disabled={loading} onClick={loadRaw}>
            <RefreshCw size={11} /> 새로고침
          </button>
          <button
            className="btn xs"
            onClick={() => api.rawDownload(`/api/ccp/verify/export?format=csv&customer=${encodeURIComponent(customerName || '')}`, 'ccp_verify_report.csv')}
          >
            <Download size={11} /> CSV
          </button>
          <button
            className="btn xs"
            onClick={() => api.rawDownload(`/api/ccp/verify/export?format=json&customer=${encodeURIComponent(customerName || '')}`, 'ccp_verify_report.json')}
          >
            <Download size={11} /> JSON
          </button>
          <button className="btn xs" onClick={onClose} title="검증 패널 닫기"><X size={13} /></button>
        </div>
      </div>

      {tab === 'raw' ? (
        <>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              className="input sm"
              style={{ width: 260 }}
              value={rawFilter}
              onChange={(e) => setRawFilter(e.target.value)}
              placeholder="StatType, ObjectId, Filter, Status 검색..."
            />
            <span className="muted" style={{ fontSize: 11.5 }}>
              TimeProfile / TimeRange / StatServer EventInfo 원시 값과 포털 구독 상태 실시간 확인
            </span>
          </div>

          <div className="table-wrap" style={{ maxHeight: 320 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Tier</th>
                  <th>센터</th>
                  <th>Type</th>
                  <th>ObjectId</th>
                  <th>StatType</th>
                  <th>Profile / Range / Filter</th>
                  <th>상태</th>
                  <th>IntVal</th>
                  <th>StringVal</th>
                  <th>Interval(s)</th>
                  <th>비고 / 오류</th>
                </tr>
              </thead>
              <tbody>
                {filteredRaw.slice(0, 200).map((r) => (
                  <tr key={r.key}>
                    <td><span className="chip">{r.tier}</span></td>
                    <td>{r.customerName}</td>
                    <td className="mono">{r.objectType}</td>
                    <td className="mono" style={{ fontSize: 11 }}>{r.objectId}</td>
                    <td className="mono" style={{ fontWeight: 700 }}>{r.statType}</td>
                    <td className="mono" style={{ fontSize: 11 }}>
                      {[r.timeProfile, r.timeRange, r.filter].filter(Boolean).join(' / ') || '-'}
                    </td>
                    <td>
                      <span className={`pill ${r.status === 'OPENED' ? 'ok' : r.status === 'ERROR' ? 'err' : 'warn'}`}>
                        {r.status}
                      </span>
                    </td>
                    <td className="mono">{r.intValue ?? '-'}</td>
                    <td className="mono">{r.stringValue || '-'}</td>
                    <td className="mono">{r.intervalLength ?? '-'}</td>
                    <td style={{ fontSize: 11, color: r.lastError ? 'var(--err-fg)' : 'var(--muted)' }}>
                      {r.lastError || r.rawStateSummary.slice(0, 80) || '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: '320px 1fr', gap: 10 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="field-label">CCPulse+ 수치 입력/붙여넣기 (`항목=값` 또는 `항목,값`)</div>
            <textarea
              className="textarea mono"
              rows={11}
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
            />
            <button className="btn sm primary" disabled={loading || !customerName} onClick={runDiff}>
              <GitCompare size={12} /> 선택 센터 1:1 오차 비교
            </button>
          </div>

          <div className="table-wrap" style={{ maxHeight: 300 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>지표</th>
                  <th>StatType 근거</th>
                  <th>포탈 값</th>
                  <th>CCPulse+ 값</th>
                  <th>차이(Δ)</th>
                  <th>판정</th>
                </tr>
              </thead>
              <tbody>
                {!diffResp ? (
                  <tr><td colSpan={6} style={{ textAlign: 'center', color: 'var(--muted)', padding: 24 }}>왼쪽에서 CCPulse+ 값을 넣고 비교를 실행하세요.</td></tr>
                ) : (
                  diffResp.rows.map((row) => (
                    <tr key={row.metricKey}>
                      <td style={{ fontWeight: 700 }}>{row.label}</td>
                      <td className="mono" style={{ fontSize: 11 }}>{row.sourceStatTypes}</td>
                      <td className="mono" style={{ fontWeight: 700 }}>{row.portalValue}</td>
                      <td className="mono">{row.ccpulseValue ?? '-'}</td>
                      <td className="mono">{row.delta ?? '-'}</td>
                      <td>
                        <span className={`pill ${row.status === 'MATCH' ? 'ok' : row.status === 'DIFF' ? 'err' : ''}`}>
                          {row.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default CcpVerifyPanel;

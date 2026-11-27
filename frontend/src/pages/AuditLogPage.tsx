import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, FileText, Search } from 'lucide-react';
import { api } from '../api/client';
import { useToast } from '../components/Toast';
import { AuditLogRowDto } from '../types/portal';

export const AuditLogPage: React.FC = () => {
  const { notify } = useToast();

  const [operator, setOperator] = useState('');
  const [action, setAction] = useState('ALL');
  const [target, setTarget] = useState('ALL');
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [page, setPage] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [items, setItems] = useState<AuditLogRowDto[]>([]);
  const [selected, setSelected] = useState<AuditLogRowDto | null>(null);
  const [loading, setLoading] = useState(false);

  const pageSize = 50;

  const fetchLogs = useCallback(
    async (targetPage = page) => {
      setLoading(true);
      try {
        const res = await api.queryAuditLogs({
          operator: operator.trim(),
          action: action === 'ALL' ? '' : action,
          target: target === 'ALL' ? '' : target,
          search: search.trim(),
          fromDate,
          toDate,
          page: targetPage,
          size: pageSize,
        });
        setItems(res.items);
        setTotalCount(res.totalCount);
        setPage(res.page);
      } catch (e: any) {
        notify(e.message, 'err');
      } finally {
        setLoading(false);
      }
    },
    [operator, action, target, search, fromDate, toDate, page, notify]
  );

  useEffect(() => {
    fetchLogs(0);
  }, []); // initial load

  const actionTone = (act: string) => {
    if (act === 'CREATE' || act === 'LOGIN' || act === 'CAPTURE') return 'ok';
    if (act === 'DELETE' || act === 'ERROR') return 'err';
    if (act === 'UPDATE' || act === 'RESTORE' || act === 'IMPORT') return 'warn';
    return '';
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div className="sub-header">
        <div className="block-title-group">
          <span className="block-accent" />
          <span className="block-title">운영 감사 로그 (Audit Log)</span>
          <span className="block-subtitle">
            로그인, Config 변경, OXE 스크립트 생성, 선번장 편집·백업 복원 전체 이력
          </span>
        </div>
        <button
          className="btn sm"
          onClick={() =>
            api
              .exportAuditCsv({
                operator: operator.trim(),
                action: action === 'ALL' ? '' : action,
                target: target === 'ALL' ? '' : target,
                search: search.trim(),
                fromDate,
                toDate,
              })
              .catch((e) => notify(e.message, 'err'))
          }
        >
          <Download size={12} /> CSV 내보내기
        </button>
      </div>

      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10, padding: 12 }}>
        <div className="card" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <input
            className="input sm"
            style={{ width: 120 }}
            value={operator}
            onChange={(e) => setOperator(e.target.value)}
            placeholder="작업자 (admin)"
          />
          <select className="select sm" style={{ width: 125 }} value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="ALL">전체 대상</option>
            <option value="Config">Config</option>
            <option value="DialPlan">DialPlan</option>
            <option value="OXE">OXE</option>
            <option value="Snapshot">Snapshot</option>
            <option value="Catalog">Catalog</option>
            <option value="Portal">Portal</option>
            <option value="Auth">Auth</option>
          </select>
          <select className="select sm" style={{ width: 130 }} value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="ALL">전체 액션</option>
            <option value="LOGIN">LOGIN</option>
            <option value="CREATE">CREATE</option>
            <option value="UPDATE">UPDATE</option>
            <option value="DELETE">DELETE</option>
            <option value="GENERATE">GENERATE</option>
            <option value="CAPTURE">CAPTURE</option>
            <option value="RESTORE">RESTORE</option>
            <option value="EXPORT">EXPORT</option>
            <option value="IMPORT">IMPORT</option>
            <option value="ERROR">ERROR</option>
          </select>
          <input type="date" className="input sm" style={{ width: 140 }} value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          <span>~</span>
          <input type="date" className="input sm" style={{ width: 140 }} value={toDate} onChange={(e) => setToDate(e.target.value)} />
          <input
            className="input sm"
            style={{ flex: 1, minWidth: 180 }}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') fetchLogs(0); }}
            placeholder="고객사, 객체명, 상세 내역 검색..."
          />
          <button className="btn sm primary" disabled={loading} onClick={() => fetchLogs(0)}>
            <Search size={12} /> 조회
          </button>
        </div>

        <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: selected ? '1fr 340px' : '1fr', gap: 10 }}>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>일시</th>
                  <th>작업자</th>
                  <th>액션</th>
                  <th>대상</th>
                  <th>유형</th>
                  <th>객체명</th>
                  <th>고객사</th>
                  <th>상세 내용</th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', color: 'var(--muted)', padding: 30 }}>
                      조건에 해당하는 감사 로그가 없습니다.
                    </td>
                  </tr>
                ) : (
                  items.map((row) => (
                    <tr
                      key={row.id}
                      className={selected?.id === row.id ? 'selected-row' : ''}
                      onClick={() => setSelected(row)}
                      style={{ cursor: 'pointer' }}
                    >
                      <td className="mono" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>{row.createdAt}</td>
                      <td className="mono" style={{ fontWeight: 700 }}>{row.operatorUsername}</td>
                      <td><span className={`pill ${actionTone(row.action)}`}>{row.action}</span></td>
                      <td>{row.target}</td>
                      <td>{row.objectType}</td>
                      <td className="mono">{row.objectName}</td>
                      <td>{row.customer || '-'}</td>
                      <td style={{ fontSize: 11.5 }}>{row.detail}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {selected && (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8, overflow: 'auto' }}>
              <div className="block-header" style={{ marginBottom: 0 }}>
                <div className="block-title-group">
                  <FileText size={14} />
                  <span className="block-title">로그 상세 #{selected.id}</span>
                </div>
                <button className="btn xs" onClick={() => setSelected(null)}>닫기</button>
              </div>
              <div style={{ fontSize: 12 }}>
                <div><strong>일시:</strong> <span className="mono">{selected.createdAt}</span></div>
                <div><strong>작업자:</strong> <span className="mono">{selected.operatorUsername}</span></div>
                <div><strong>경로:</strong> <span className="mono">{selected.folderPath || '-'}</span></div>
                <div style={{ marginTop: 6 }}><strong>상세:</strong> {selected.detail}</div>
              </div>
              <div className="field-label" style={{ marginTop: 4 }}>메타데이터 (JSON)</div>
              <pre className="console-box" style={{ flex: 1 }}>
                {JSON.stringify(selected.metadata || {}, null, 2)}
              </pre>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="chip">총 {totalCount}건 · 페이지 {page + 1} / {totalPages}</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button className="btn sm" disabled={page <= 0 || loading} onClick={() => fetchLogs(page - 1)}>
              <ChevronLeft size={13} /> 이전
            </button>
            <button className="btn sm" disabled={page + 1 >= totalPages || loading} onClick={() => fetchLogs(page + 1)}>
              다음 <ChevronRight size={13} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

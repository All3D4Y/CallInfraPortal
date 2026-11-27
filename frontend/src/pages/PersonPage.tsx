import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  ListChecks,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { api } from '../api/client';
import { useToast } from '../components/Toast';
import {
  CustomerDto,
  PersonBatchPayloadItem,
  PersonLoginPoolItem,
  PersonManageItem,
} from '../types/portal';

interface Props {
  customers: CustomerDto[];
}

export const PersonPage: React.FC<Props> = ({ customers }) => {
  const { notify } = useToast();
  const [subMode, setSubMode] = useState<'create' | 'manage'>('create');

  // Shared customer selection
  const [custSearch, setCustSearch] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [lastName, setLastName] = useState('');

  // Create mode inputs
  const [inputMode, setInputMode] = useState<'rule' | 'paste'>('rule');
  const [prefix, setPrefix] = useState('PTEST');
  const [seqSpec, setSeqSpec] = useState('001~005');
  const [sameAsEmp, setSameAsEmp] = useState(true);
  const [manualNames, setManualNames] = useState('');
  const [isAgentRule, setIsAgentRule] = useState(true);
  const [pasteText, setPasteText] = useState('');

  const [doGeneral, setDoGeneral] = useState(true);
  const [doAgentLogin, setDoAgentLogin] = useState(true);

  // Login pool
  const [loginPool, setLoginPool] = useState<PersonLoginPoolItem[]>([]);
  const [hideInUse, setHideInUse] = useState(true);
  const [distMode, setDistMode] = useState<'auto' | 'manual' | 'direct'>('auto');
  const [pickedLogins, setPickedLogins] = useState<string[]>([]);
  const [manualSelectedLogin, setManualSelectedLogin] = useState<string>('');

  // Staging list
  const [staging, setStaging] = useState<PersonBatchPayloadItem[]>([]);

  // Manage existing persons
  const [existingList, setExistingList] = useState<PersonManageItem[]>([]);
  const [existingOriginals, setExistingOriginals] = useState<Record<string, PersonManageItem>>({});
  const [selectedExisting, setSelectedExisting] = useState<Record<string, boolean>>({});
  const [manageFilter, setManageFilter] = useState('');

  const [logs, setLogs] = useState<string[]>(['고객사 선택 후 Person 목록을 구성하거나 기존 Person을 조회하세요.']);
  const [busy, setBusy] = useState(false);

  const filteredCustomers = useMemo(() => {
    const q = custSearch.trim().toLowerCase();
    return q ? customers.filter((c) => c.name.toLowerCase().includes(q) || (c.floor || '').toLowerCase().includes(q)) : customers;
  }, [customers, custSearch]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.name === customerName) || null,
    [customers, customerName]
  );

  const visibleLogins = useMemo(
    () => (hideInUse ? loginPool.filter((l) => l.isAvailable) : loginPool),
    [loginPool, hideInUse]
  );

  const filteredExisting = useMemo(() => {
    const q = manageFilter.trim().toLowerCase();
    if (!q) return existingList;
    return existingList.filter(
      (p) =>
        p.userName.toLowerCase().includes(q) ||
        p.employeeId.toLowerCase().includes(q) ||
        p.firstName.toLowerCase().includes(q) ||
        p.agentLogin.toLowerCase().includes(q)
    );
  }, [existingList, manageFilter]);

  const appendLogs = (lines: string[]) => setLogs((prev) => [...prev.slice(-250), ...lines]);

  const onCustomerChange = (cname: string) => {
    setCustomerName(cname);
    setLastName(cname);
    setLoginPool([]);
    setPickedLogins([]);
    setExistingList([]);
    setSelectedExisting({});
  };

  const expandRuleItems = (): PersonBatchPayloadItem[] => {
    const pfx = prefix.trim();
    const tokens = seqSpec
      .split(/[\s,;]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    const seqs: string[] = [];
    for (const tok of tokens) {
      const m = tok.match(/^(\d+)\s*[~\-]\s*(\d+)$/);
      if (m) {
        const startStr = m[1];
        const s = parseInt(startStr, 10);
        const e = parseInt(m[2], 10);
        const width = startStr.length;
        if (e >= s && e - s <= 2000) {
          for (let n = s; n <= e; n++) {
            seqs.push(String(n).padStart(width, '0'));
          }
        }
      } else {
        seqs.push(tok);
      }
    }
    const nameTokens = manualNames
      .split(/[\r\n,;]+/)
      .map((x) => x.trim())
      .filter((x, i, arr) => x.length > 0 || arr.length > 1);

    return seqs.map((sq, idx) => {
      const empId = pfx + sq;
      const nm = !sameAsEmp && nameTokens[idx] ? nameTokens[idx] : empId;
      return {
        employeeId: empId,
        userName: nm,
        firstName: nm,
        lastName: lastName.trim() || customerName,
        isAgent: isAgentRule,
        agentLogin: '',
      };
    });
  };

  const parsePasteItems = (): PersonBatchPayloadItem[] => {
    const lines = pasteText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const out: PersonBatchPayloadItem[] = [];
    for (const line of lines) {
      const cols = line.includes('\t') ? line.split('\t') : line.split(',');
      const c0 = (cols[0] || '').trim();
      const c1 = (cols[1] || '').trim();
      const c2 = (cols[2] || '').trim();
      if (!c0) continue;
      let userName = c0;
      let agentLogin = '';
      if (cols.length >= 3) {
        userName = c1 || c0;
        agentLogin = c2;
      } else if (cols.length === 2) {
        if (/^\d{4,6}$/.test(c1)) {
          userName = c0;
          agentLogin = c1;
        } else {
          userName = c1 || c0;
        }
      }
      out.push({
        employeeId: c0,
        userName,
        firstName: userName,
        lastName: lastName.trim() || customerName,
        isAgent: true,
        agentLogin,
      });
    }
    return out;
  };

  const buildItems = (append: boolean) => {
    const built = inputMode === 'rule' ? expandRuleItems() : parsePasteItems();
    if (built.length === 0) return notify('생성할 항목을 올바르게 입력하세요.', 'warn');
    if (append) setStaging((prev) => [...prev, ...built]);
    else setStaging(built);
    notify(`${built.length}건 ${append ? '추가' : '미리보기 채움'}`, 'ok');
  };

  const fetchLoginPool = async () => {
    if (!customerName) return notify('고객사를 선택하세요.', 'warn');
    setBusy(true);
    try {
      const res = await api.fetchPersonLogins(customerName);
      setLoginPool(res.items);
      setPickedLogins([]);
      appendLogs(res.logs);
      notify(`Login ${res.totalCount}건 조회 (가용 ${res.availableCount}건)`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleDistributeAuto = () => {
    const pool =
      pickedLogins.length > 0
        ? pickedLogins
        : visibleLogins.filter((l) => l.isAvailable).map((l) => l.loginId);
    if (pool.length === 0) return notify('분배할 가용 Login이 없습니다.', 'warn');
    setStaging((prev) =>
      prev.map((row, idx) => ({
        ...row,
        agentLogin: idx < pool.length ? pool[idx] : row.agentLogin,
      }))
    );
    notify(`${Math.min(staging.length, pool.length)}명에게 Agent Login 1:1 자동 분배 완료`, 'ok');
  };

  const handleCheckDuplicates = async () => {
    if (!customerName || staging.length === 0) return notify('고객사와 대상 목록을 먼저 채우세요.', 'warn');
    setBusy(true);
    try {
      const res = await api.checkPersons(customerName, staging);
      appendLogs(res.logs);
      if (res.dupEmpIds.length === 0 && res.dupUserNames.length === 0) {
        notify(`중복 없음 (${res.cleanEmpIds.length}건 생성 가능)`, 'ok');
      } else {
        notify(`중복 발견: 사번 ${res.dupEmpIds.length}건, 이름 ${res.dupUserNames.length}건`, 'warn');
      }
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePersons = async () => {
    if (!customerName || staging.length === 0) return notify('고객사와 대상 목록을 먼저 채우세요.', 'warn');
    if (staging.length > 30 && !window.confirm(`Person ${staging.length}건을 Config Server에 생성하시겠습니까?`)) return;
    setBusy(true);
    try {
      const res = await api.createPersons(customerName, doGeneral, doAgentLogin, staging);
      appendLogs(res.logs);
      notify(
        `Person 생성: 성공 ${res.createdItems.length}건, 스킵 ${res.skipped.length}건, 실패 ${res.failed.length}건`,
        res.failed.length === 0 ? 'ok' : 'warn'
      );
      if (res.createdItems.length > 0 && loginPool.length > 0) {
        fetchLoginPool();
      }
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleLoadExisting = async () => {
    if (!customerName) return notify('고객사를 선택하세요.', 'warn');
    setBusy(true);
    try {
      const res = await api.listPersons(customerName);
      setExistingList(res.items);
      const orig: Record<string, PersonManageItem> = {};
      res.items.forEach((p) => {
        orig[p.userName] = { ...p };
      });
      setExistingOriginals(orig);
      setSelectedExisting({});
      appendLogs(res.logs);
      notify(`Person ${res.totalCount}건 조회 완료`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateExisting = async () => {
    const selected = existingList.filter((p) => selectedExisting[p.userName]);
    if (selected.length === 0) return notify('수정할 Person 체크박스를 선택하세요.', 'warn');
    const payload = selected.map((p) => {
      const orig = existingOriginals[p.userName] || p;
      return {
        originalUserName: orig.userName,
        originalEmployeeId: orig.employeeId,
        userName: p.userName,
        firstName: p.firstName,
        lastName: p.lastName,
        employeeId: p.employeeId,
        isAgent: p.isAgent,
        agentLogin: p.agentLogin,
        updateGeneral: true,
        updateAgentLogin: p.isAgent,
      };
    });
    setBusy(true);
    try {
      const res = await api.updatePersons(customerName, payload);
      appendLogs(res.logs);
      notify(`Person 수정 완료 (${res.updatedItems.length}건, 실패 ${res.failed.length}건)`, res.failed.length === 0 ? 'ok' : 'warn');
      handleLoadExisting();
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteExisting = async () => {
    const selected = existingList.filter((p) => selectedExisting[p.userName]);
    if (selected.length === 0) return notify('삭제할 Person 체크박스를 선택하세요.', 'warn');
    if (!window.confirm(`선택한 Person ${selected.length}명을 Config Server에서 삭제하시겠습니까?`)) return;
    const payload = selected.map((p) => ({
      originalUserName: p.userName,
      originalEmployeeId: p.employeeId,
      userName: p.userName,
      employeeId: p.employeeId,
    }));
    setBusy(true);
    try {
      const res = await api.deletePersons(customerName, payload);
      appendLogs(res.logs);
      notify(`Person 삭제 완료 (${res.deletedItems.length}건)`, res.failed.length === 0 ? 'ok' : 'warn');
      handleLoadExisting();
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div className="sub-header">
        <div className="block-title-group">
          <span className="block-accent" />
          <span className="block-title">Person 관리 (Genesys Config)</span>
          <span className="block-subtitle">상담사 일괄 등록 · Agent Login Pool 1:1 배정 · 기존 Person 수정/삭제</span>
        </div>

        <div className="segmented">
          <button
            className={`segmented-btn ${subMode === 'create' ? 'active' : ''}`}
            onClick={() => setSubMode('create')}
          >
            <UserPlus size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
            신규 Person 대량 등록
          </button>
          <button
            className={`segmented-btn ${subMode === 'manage' ? 'active' : ''}`}
            onClick={() => setSubMode('manage')}
          >
            <Users size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
            기존 Person 조회 · 수정 · 삭제
          </button>
        </div>
      </div>

      {/* Customer selector bar */}
      <div
        style={{
          padding: '8px 14px',
          background: 'var(--surface)',
          borderBottom: '1px solid var(--border)',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <span style={{ fontWeight: 700, fontSize: 12 }}>고객사/센터</span>
        <select
          className="select sm"
          style={{ width: 250 }}
          value={customerName}
          onChange={(e) => onCustomerChange(e.target.value)}
        >
          <option value="">-- 고객사 선택 --</option>
          {filteredCustomers.map((c) => (
            <option key={c.name} value={c.name}>
              {c.floor ? `[${c.floor}] ` : ''}{c.name}
            </option>
          ))}
        </select>
        <input
          className="input sm"
          style={{ width: 150 }}
          value={custSearch}
          onChange={(e) => setCustSearch(e.target.value)}
          placeholder="센터 검색..."
        />
        <span style={{ fontWeight: 700, fontSize: 12, marginLeft: 8 }}>Last Name</span>
        <input
          className="input sm"
          style={{ width: 150 }}
          value={lastName}
          onChange={(e) => setLastName(e.target.value)}
        />
        {selectedCustomer && (
          <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
            {'Persons > '}
            {selectedCustomer.floor ? `${selectedCustomer.floor} > ` : ''}
            {selectedCustomer.name}
          </span>
        )}
      </div>

      {subMode === 'create' ? (
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: 'grid',
            gridTemplateColumns: '430px 1fr',
            gap: 12,
            padding: 12,
            overflow: 'hidden',
          }}
        >
          {/* LEFT: Generator */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, overflow: 'auto' }}>
            <div className="card">
              <div className="block-header">
                <div className="block-title-group">
                  <span className="block-accent" />
                  <span className="block-title">Person 프리셋 설정</span>
                </div>
                <div className="segmented">
                  <button
                    className={`segmented-btn ${inputMode === 'rule' ? 'active' : ''}`}
                    onClick={() => setInputMode('rule')}
                  >
                    규칙 · 범위
                  </button>
                  <button
                    className={`segmented-btn ${inputMode === 'paste' ? 'active' : ''}`}
                    onClick={() => setInputMode('paste')}
                  >
                    명단 붙여넣기
                  </button>
                </div>
              </div>

              {inputMode === 'rule' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 8 }}>
                    <div>
                      <label className="field-label">Employee ID 접두어</label>
                      <input className="input sm mono" value={prefix} onChange={(e) => setPrefix(e.target.value)} />
                    </div>
                    <div>
                      <label className="field-label">번호/범위 (예: 001~010)</label>
                      <input className="input sm mono" value={seqSpec} onChange={(e) => setSeqSpec(e.target.value)} />
                    </div>
                  </div>
                  <div
                    style={{
                      padding: 9,
                      borderRadius: 6,
                      background: 'var(--surface-alt)',
                      border: '1px solid var(--border)',
                      fontSize: 12,
                    }}
                  >
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', marginBottom: 4 }}>
                      <input type="radio" checked={sameAsEmp} onChange={() => setSameAsEmp(true)} />
                      User Name / First Name = Employee ID 동일
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                      <input type="radio" checked={!sameAsEmp} onChange={() => setSameAsEmp(false)} />
                      상담원 이름 직접 입력
                    </label>
                    {!sameAsEmp && (
                      <textarea
                        className="textarea"
                        style={{ marginTop: 6 }}
                        rows={3}
                        value={manualNames}
                        onChange={(e) => setManualNames(e.target.value)}
                        placeholder="줄바꿈/쉼표로 이름 구분"
                      />
                    )}
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                    <input type="checkbox" checked={isAgentRule} onChange={(e) => setIsAgentRule(e.target.checked)} />
                    Is Agent 체크 (상담원 계정)
                  </label>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                    엑셀 복붙(Tab/쉼표 구분): <span className="mono">사번 | 이름 | LoginID</span>
                  </div>
                  <textarea
                    className="textarea mono"
                    rows={8}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder={'PTEST001\t홍길동\t79950\nPTEST002\t김철수\t79951'}
                  />
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 10 }}>
                <button className="btn" onClick={() => buildItems(true)}>목록에 추가 →</button>
                <button className="btn primary" onClick={() => buildItems(false)}>미리보기 채우기 →</button>
              </div>
            </div>

            <div className="card">
              <div className="block-header">
                <div className="block-title-group">
                  <span className="block-accent" />
                  <span className="block-title">Config 생성 옵션 & 실행</span>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 12, marginBottom: 10, fontSize: 12 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input type="checkbox" checked={doGeneral} onChange={(e) => setDoGeneral(e.target.checked)} />
                  Person General 생성
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input type="checkbox" checked={doAgentLogin} onChange={(e) => setDoAgentLogin(e.target.checked)} />
                  AgentLogin 연결
                </label>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn" disabled={busy} onClick={handleCheckDuplicates}>
                  <CheckSquare size={13} /> 중복 점검
                </button>
                <button className="btn primary" disabled={busy} onClick={handleCreatePersons}>
                  <UserCheck size={13} /> Config Person 생성 ({staging.length}명)
                </button>
              </div>
            </div>
          </div>

          {/* RIGHT: Login Pool + Preview Table + Log */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0 }}>
            <div className="card">
              <div className="block-header">
                <div className="block-title-group">
                  <span className="block-accent" />
                  <span className="block-title">Agent Login 선택 · 분배</span>
                  <span className="chip">
                    전체 {loginPool.length} · 가용 {loginPool.filter((l) => l.isAvailable).length}
                  </span>
                  <button className="btn xs" disabled={busy} onClick={fetchLoginPool}>
                    <RefreshCw size={11} /> 사용 가능 Login 조회
                  </button>
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, cursor: 'pointer' }}>
                  <input type="checkbox" checked={hideInUse} onChange={(e) => setHideInUse(e.target.checked)} />
                  사용 가능만 보기
                </label>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
                <div className="segmented">
                  <button className={`segmented-btn ${distMode === 'auto' ? 'active' : ''}`} onClick={() => setDistMode('auto')}>
                    자동 분배 (다중 선택)
                  </button>
                  <button className={`segmented-btn ${distMode === 'manual' ? 'active' : ''}`} onClick={() => setDistMode('manual')}>
                    수동 분배 (1:1 지정)
                  </button>
                  <button className={`segmented-btn ${distMode === 'direct' ? 'active' : ''}`} onClick={() => setDistMode('direct')}>
                    직접 입력
                  </button>
                </div>
                {distMode === 'auto' && (
                  <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                    <span style={{ fontSize: 11.5, color: 'var(--primary)', fontWeight: 600 }}>선택 {pickedLogins.length}개</span>
                    <button
                      className="btn xs"
                      onClick={() => setPickedLogins(visibleLogins.filter((l) => l.isAvailable).map((l) => l.loginId))}
                    >
                      가능 전체 선택
                    </button>
                    <button className="btn xs" onClick={() => setPickedLogins([])}>해제</button>
                    <button className="btn xs primary" onClick={handleDistributeAuto}>자동 1:1 분배 ↓</button>
                  </div>
                )}
                {distMode === 'manual' && (
                  <span className="chip">
                    {manualSelectedLogin ? `선택 Login: ${manualSelectedLogin} (아래 행 클릭 시 적용)` : '위 칩에서 Login 선택 후 아래 행 클릭'}
                  </span>
                )}
              </div>

              {loginPool.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, maxHeight: 86, overflow: 'auto', paddingTop: 4 }}>
                  {visibleLogins.map((l) => {
                    const picked = distMode === 'auto' ? pickedLogins.includes(l.loginId) : manualSelectedLogin === l.loginId;
                    return (
                      <button
                        key={l.loginId}
                        disabled={!l.isAvailable}
                        onClick={() => {
                          if (distMode === 'auto') {
                            setPickedLogins((p) => (p.includes(l.loginId) ? p.filter((x) => x !== l.loginId) : [...p, l.loginId]));
                          } else {
                            setManualSelectedLogin(l.loginId);
                          }
                        }}
                        className={`btn xs mono ${picked ? 'primary' : ''}`}
                        title={l.isAvailable ? '사용 가능' : `사용 중: ${l.usedBy}`}
                      >
                        {l.loginId}
                        {!l.isAvailable ? ` (${l.usedBy})` : ''}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="card" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
              <div className="block-header">
                <span className="block-title">생성 대상 Person 목록 ({staging.length}건)</span>
                <button className="btn xs" onClick={() => setStaging([])}>목록 비우기</button>
              </div>
              <div className="table-wrap" style={{ flex: 1 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Employee ID</th>
                      <th>User Name</th>
                      <th>First Name</th>
                      <th>Last Name</th>
                      <th>Agent</th>
                      <th>Agent Login</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {staging.length === 0 ? (
                      <tr>
                        <td colSpan={8} style={{ textAlign: 'center', color: 'var(--muted)', padding: 24 }}>
                          좌측 규칙 또는 명단 붙여넣기로 대상을 채우세요.
                        </td>
                      </tr>
                    ) : (
                      staging.map((row, idx) => (
                        <tr
                          key={idx}
                          onClick={() => {
                            if (distMode === 'manual' && manualSelectedLogin) {
                              setStaging((p) => p.map((r, i) => (i === idx ? { ...r, agentLogin: manualSelectedLogin } : r)));
                            }
                          }}
                          style={{ cursor: distMode === 'manual' && manualSelectedLogin ? 'pointer' : 'default' }}
                        >
                          <td className="mono">{idx + 1}</td>
                          <td>
                            <input
                              className="input sm mono"
                              value={row.employeeId}
                              onChange={(e) => setStaging((p) => p.map((r, i) => (i === idx ? { ...r, employeeId: e.target.value } : r)))}
                            />
                          </td>
                          <td>
                            <input
                              className="input sm"
                              value={row.userName}
                              onChange={(e) => setStaging((p) => p.map((r, i) => (i === idx ? { ...r, userName: e.target.value, firstName: e.target.value } : r)))}
                            />
                          </td>
                          <td>
                            <input
                              className="input sm"
                              value={row.firstName}
                              onChange={(e) => setStaging((p) => p.map((r, i) => (i === idx ? { ...r, firstName: e.target.value } : r)))}
                            />
                          </td>
                          <td>
                            <input
                              className="input sm"
                              value={row.lastName}
                              onChange={(e) => setStaging((p) => p.map((r, i) => (i === idx ? { ...r, lastName: e.target.value } : r)))}
                            />
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              checked={row.isAgent}
                              onChange={(e) => setStaging((p) => p.map((r, i) => (i === idx ? { ...r, isAgent: e.target.checked } : r)))}
                            />
                          </td>
                          <td>
                            <input
                              className="input sm mono"
                              value={row.agentLogin}
                              onChange={(e) => setStaging((p) => p.map((r, i) => (i === idx ? { ...r, agentLogin: e.target.value } : r)))}
                              placeholder="미지정"
                            />
                          </td>
                          <td>
                            <button className="btn xs" onClick={() => setStaging((p) => p.filter((_, i) => i !== idx))}>
                              <Trash2 size={11} />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card" style={{ height: 150, display: 'flex', flexDirection: 'column' }}>
              <div className="console-box" style={{ flex: 1 }}>{logs.join('\n')}</div>
            </div>
          </div>
        </div>
      ) : (
        /* MANAGE EXISTING PERSONS */
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10, padding: 12 }}>
          <div className="card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button className="btn primary sm" disabled={busy} onClick={handleLoadExisting}>
                <Search size={12} /> 폴더 Person 불러오기
              </button>
              <input
                className="input sm"
                style={{ width: 220 }}
                value={manageFilter}
                onChange={(e) => setManageFilter(e.target.value)}
                placeholder="사번 / 이름 / Login 필터..."
              />
              <span className="chip">{filteredExisting.length}명</span>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="btn sm" onClick={() => {
                const allSel = filteredExisting.length > 0 && filteredExisting.every((p) => selectedExisting[p.userName]);
                const next: Record<string, boolean> = {};
                if (!allSel) filteredExisting.forEach((p) => { next[p.userName] = true; });
                setSelectedExisting(next);
              }}>
                <ListChecks size={12} /> 전체 선택 토글
              </button>
              <button className="btn sm primary" disabled={busy} onClick={handleUpdateExisting}>
                선택 항목 수정 반영
              </button>
              <button className="btn sm danger" disabled={busy} onClick={handleDeleteExisting}>
                <Trash2 size={12} /> 선택 항목 삭제
              </button>
            </div>
          </div>

          <div className="table-wrap" style={{ flex: 1 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: 34 }}>선택</th>
                  <th>Employee ID</th>
                  <th>User Name</th>
                  <th>First Name</th>
                  <th>Last Name</th>
                  <th>Agent</th>
                  <th>Agent Login</th>
                </tr>
              </thead>
              <tbody>
                {filteredExisting.map((p, idx) => (
                  <tr key={idx}>
                    <td style={{ textAlign: 'center' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(selectedExisting[p.userName])}
                        onChange={(e) => setSelectedExisting((prev) => ({ ...prev, [p.userName]: e.target.checked }))}
                      />
                    </td>
                    <td>
                      <input
                        className="input sm mono"
                        value={p.employeeId}
                        onChange={(e) => setExistingList((list) => list.map((x) => (x === p ? { ...x, employeeId: e.target.value } : x)))}
                      />
                    </td>
                    <td>
                      <input
                        className="input sm"
                        value={p.userName}
                        onChange={(e) => setExistingList((list) => list.map((x) => (x === p ? { ...x, userName: e.target.value } : x)))}
                      />
                    </td>
                    <td>
                      <input
                        className="input sm"
                        value={p.firstName}
                        onChange={(e) => setExistingList((list) => list.map((x) => (x === p ? { ...x, firstName: e.target.value } : x)))}
                      />
                    </td>
                    <td>
                      <input
                        className="input sm"
                        value={p.lastName}
                        onChange={(e) => setExistingList((list) => list.map((x) => (x === p ? { ...x, lastName: e.target.value } : x)))}
                      />
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <input
                        type="checkbox"
                        checked={p.isAgent}
                        onChange={(e) => setExistingList((list) => list.map((x) => (x === p ? { ...x, isAgent: e.target.checked } : x)))}
                      />
                    </td>
                    <td>
                      <input
                        className="input sm mono"
                        value={p.agentLogin}
                        onChange={(e) => setExistingList((list) => list.map((x) => (x === p ? { ...x, agentLogin: e.target.value } : x)))}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card" style={{ height: 150, display: 'flex', flexDirection: 'column' }}>
            <div className="console-box" style={{ flex: 1 }}>{logs.join('\n')}</div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { Building2, Lock, RefreshCw, ShieldCheck, UserPlus, Users, X } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { CustomerDto, RbacPermissionRowDto, UserInfo } from '../types/portal';

const DEFAULT_MATRIX: RbacPermissionRowDto[] = [
  { key: 'dashboard', label: '대시보드 (역할별 위젯)', group: '홈', admin: true, operator: true, staff: true, viewer: true },
  { key: 'ccp', label: '실시간 CCP · 미니 위젯', group: '홈', admin: true, operator: true, staff: true, viewer: true },
  { key: 'provision.read', label: '내선 · CTI 조회 / OXE 스크립트 생성', group: '프로비저닝', admin: true, operator: true, staff: false, viewer: false },
  { key: 'provision.write', label: '내선 · CTI Config 생성 / 삭제 실행', group: '프로비저닝', admin: true, operator: true, staff: false, viewer: false },
  { key: 'person.read', label: 'Person 조회 (소속 센터 확인)', group: '프로비저닝', admin: true, operator: true, staff: true, viewer: false },
  { key: 'person.manage', label: 'Person 등록 / 수정 / 삭제', group: '프로비저닝', admin: true, operator: true, staff: false, viewer: false },
  { key: 'agentgroup.manage', label: 'Agent Group 상담사 배정 (계정별 ON/OFF 가능)', group: '프로비저닝', admin: true, operator: true, staff: false, viewer: false },
  { key: 'dialplan.read', label: '선번장 조회 / Excel 내보내기', group: '센터 관리', admin: true, operator: true, staff: false, viewer: true },
  { key: 'dialplan.write', label: '선번장 편집 / 가져오기 / 백업 복원', group: '센터 관리', admin: true, operator: true, staff: false, viewer: false },
  { key: 'lookup', label: '통합 조회 · 센터 정합성 감사', group: '점검', admin: true, operator: true, staff: false, viewer: true },
  { key: 'snapshots.read', label: '스냅샷 조회 · Diff 비교', group: '점검', admin: true, operator: true, staff: false, viewer: false },
  { key: 'snapshots.restore', label: '스냅샷 캡처 · 삭제 · Config 실복원', group: '점검', admin: true, operator: false, staff: false, viewer: false },
  { key: 'person.temp_grant', label: '임시 수정 권한 부여 · 요청 관리 (Person First/User Name)', group: '관리', admin: true, operator: false, staff: false, viewer: false },
  { key: 'audit', label: '운영 감사 로그 열람', group: '관리', admin: true, operator: false, staff: false, viewer: false },
  { key: 'admin.users', label: '계정 · 권한 관리 (관리자 전용)', group: '관리', admin: true, operator: false, staff: false, viewer: false },
  { key: 'admin.infra', label: '인프라 · Config 연결 설정 (관리자 전용)', group: '관리', admin: true, operator: false, staff: false, viewer: false },
];

interface AdminUsersProps {
  onRbacChanged?: () => void;
}

export const AdminUsersPage: React.FC<AdminUsersProps> = ({ onRbacChanged }) => {
  const { user, refreshUser } = useAuth();
  const { notify } = useToast();

  const [subTab, setSubTab] = useState<'users' | 'matrix'>('users');
  const [users, setUsers] = useState<UserInfo[]>([]);
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [loading, setLoading] = useState(false);

  // Create user
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState('OPERATOR');
  const [newAssignedCustomers, setNewAssignedCustomers] = useState<string[]>([]);
  const [newRestrictToAssigned, setNewRestrictToAssigned] = useState(false);
  const [newAllowAgentGroup, setNewAllowAgentGroup] = useState(false);
  const [newCustFilter, setNewCustFilter] = useState('');

  // Assigned centers modal editor
  const [scopeModalUser, setScopeModalUser] = useState<UserInfo | null>(null);
  const [scopeCustomers, setScopeCustomers] = useState<string[]>([]);
  const [scopeRestrict, setScopeRestrict] = useState(false);
  const [scopeAllowAgentGroup, setScopeAllowAgentGroup] = useState(false);
  const [scopeFilter, setScopeFilter] = useState('');
  const [savingScope, setSavingScope] = useState(false);

  // Role matrix (PostgreSQL persisted)
  const [matrix, setMatrix] = useState<RbacPermissionRowDto[]>(DEFAULT_MATRIX);
  const [savingMatrix, setSavingMatrix] = useState(false);

  const loadUsers = async () => {
    setLoading(true);
    try {
      const [list, mat, custList] = await Promise.all([
        api.listUsers(),
        api.getRbacMatrix().catch(() => DEFAULT_MATRIX),
        api.listCustomers().catch(() => []),
      ]);
      setUsers(list);
      setCustomers(Array.isArray(custList) ? custList : []);
      if (Array.isArray(mat) && mat.length > 0) setMatrix(mat);
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.role === 'ADMIN') loadUsers();
  }, [user]);

  if (user?.role !== 'ADMIN') {
    return (
      <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>
        <Lock size={28} style={{ marginBottom: 8 }} />
        <div>관리자(ADMIN) 전용 페이지입니다.</div>
      </div>
    );
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUsername.trim() || !newPassword) {
      return notify('새 아이디와 초기 비밀번호를 입력하세요.', 'warn');
    }
    if (newRole === 'STAFF' && newAssignedCustomers.length === 0) {
      return notify('STAFF 계정은 소속 센터를 1개 이상 선택해야 합니다.', 'warn');
    }
    try {
      const created = await api.createUser({
        username: newUsername.trim(),
        password: newPassword,
        displayName: newDisplayName.trim() || newUsername.trim(),
        role: newRole,
        assignedCustomers: newAssignedCustomers,
        restrictToAssigned: newRole === 'STAFF' ? true : newRestrictToAssigned,
        allowAgentGroup: newRole === 'STAFF' ? newAllowAgentGroup : false,
      });
      setUsers((p) => [...p, created]);
      setNewUsername('');
      setNewDisplayName('');
      setNewPassword('');
      setNewAssignedCustomers([]);
      setNewRestrictToAssigned(false);
      setNewAllowAgentGroup(false);
      setNewCustFilter('');
      notify(`사용자 '${created.username}' 생성 완료`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    }
  };

  const handleChangeRole = async (u: UserInfo, role: string) => {
    try {
      const updated = await api.updateUser(u.id, { role });
      setUsers((p) => p.map((x) => (x.id === u.id ? updated : x)));
      notify(`'${u.username}' 권한 변경: ${role}`, 'ok');
      if (role === 'STAFF' && (!updated.assignedCustomers || updated.assignedCustomers.length === 0)) {
        openScopeModal(updated);
      }
    } catch (e: any) {
      notify(e.message, 'err');
    }
  };

  const handleToggleAllowAgentGroup = async (u: UserInfo) => {
    try {
      const next = !u.allowAgentGroup;
      const updated = await api.updateUser(u.id, { allowAgentGroup: next });
      setUsers((p) => p.map((x) => (x.id === u.id ? updated : x)));
      if (updated.username === user?.username) {
        await refreshUser();
      }
      notify(`'${u.username}' 소속 센터 Agent Group 배정 권한: ${updated.allowAgentGroup ? 'ON' : 'OFF'}`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    }
  };

  const handleToggleActive = async (u: UserInfo) => {
    try {
      const updated = await api.updateUser(u.id, { isActive: !u.isActive });
      setUsers((p) => p.map((x) => (x.id === u.id ? updated : x)));
      notify(`'${u.username}' 상태 변경: ${updated.isActive ? '활성' : '중지'}`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    }
  };

  const handleResetPw = async (u: UserInfo) => {
    const pw = window.prompt(`'${u.username}' 계정의 새 비밀번호 (4자 이상):`);
    if (!pw) return;
    try {
      await api.updateUser(u.id, { resetPassword: pw });
      notify(`'${u.username}' 비밀번호 초기화 완료`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    }
  };

  const toggleCustomerSelection = (list: string[], name: string): string[] =>
    list.includes(name) ? list.filter((c) => c !== name) : [...list, name];

  const openScopeModal = (u: UserInfo) => {
    setScopeModalUser(u);
    setScopeCustomers(Array.isArray(u.assignedCustomers) ? [...u.assignedCustomers] : []);
    setScopeRestrict(u.role === 'STAFF' ? true : Boolean(u.restrictToAssigned));
    setScopeAllowAgentGroup(Boolean(u.allowAgentGroup));
    setScopeFilter('');
  };

  const saveScopeModal = async () => {
    if (!scopeModalUser) return;
    setSavingScope(true);
    try {
      const payload: {
        assignedCustomers: string[];
        restrictToAssigned: boolean;
        allowAgentGroup?: boolean;
      } = {
        assignedCustomers: scopeCustomers,
        restrictToAssigned: scopeModalUser.role === 'STAFF' ? true : scopeRestrict,
      };
      if (scopeModalUser.role === 'STAFF') {
        payload.allowAgentGroup = scopeAllowAgentGroup;
      }
      const updated = await api.updateUser(scopeModalUser.id, payload);
      setUsers((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      if (updated.username === user?.username) {
        await refreshUser();
      }
      notify(`'${updated.username}' 담당 센터 설정 저장 완료`, 'ok');
      setScopeModalUser(null);
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setSavingScope(false);
    }
  };

  const renderCustomerPicker = (
    selected: string[],
    onToggle: (name: string) => void,
    filterText: string,
    onFilterChange: (v: string) => void,
    onClear: () => void,
    maxHeight = 110
  ) => {
    const q = filterText.trim().toLowerCase();
    const filtered = customers.filter((c) => !q || c.name.toLowerCase().includes(q));
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <input
            className="input sm"
            style={{ maxWidth: 240 }}
            value={filterText}
            onChange={(e) => onFilterChange(e.target.value)}
            placeholder="센터(고객사) 검색..."
          />
          <span className="chip">{selected.length}개 선택</span>
          {selected.length > 0 && (
            <button type="button" className="btn xs" onClick={onClear}>
              선택 해제
            </button>
          )}
        </div>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 5,
            maxHeight,
            overflow: 'auto',
            padding: 6,
            border: '1px solid var(--border)',
            borderRadius: 6,
            background: 'var(--surface-alt)',
          }}
        >
          {filtered.length === 0 ? (
            <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
              {customers.length === 0 ? '등록된 센터가 없습니다.' : '일치하는 센터가 없습니다.'}
            </span>
          ) : (
            filtered.map((c) => {
              const active = selected.includes(c.name);
              return (
                <button
                  key={c.name}
                  type="button"
                  className={`btn xs ${active ? 'primary' : ''}`}
                  onClick={() => onToggle(c.name)}
                >
                  {c.name}
                </button>
              );
            })
          )}
        </div>
      </div>
    );
  };

  const toggleMatrixCell = (key: string, roleCol: 'operator' | 'staff' | 'viewer') => {
    if (key.startsWith('admin.')) return;
    if (key === 'person.temp_grant' && roleCol !== 'operator') return;
    setMatrix((prev) =>
      prev.map((r) => (r.key === key ? { ...r, [roleCol]: !r[roleCol] } : r))
    );
  };

  const saveMatrixToDb = async () => {
    setSavingMatrix(true);
    try {
      const saved = await api.saveRbacMatrix(matrix);
      setMatrix(saved);
      onRbacChanged?.();
      notify('역할별 기능 공개 범위 정책이 DB에 저장되고 즉시 적용되었습니다.', 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setSavingMatrix(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div className="sub-header">
        <div className="block-title-group">
          <span className="block-accent" />
          <span className="block-title">계정 · 권한 관리</span>
          <span className="chip">ADMIN 전용</span>
          <span className="block-subtitle">포탈 사용자 계정 생성/관리 및 역할별 기능 공개 범위 설정</span>
        </div>

        <div className="segmented">
          <button
            className={`segmented-btn ${subTab === 'users' ? 'active' : ''}`}
            onClick={() => setSubTab('users')}
          >
            <Users size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
            계정 관리 ({users.length})
          </button>
          <button
            className={`segmented-btn ${subTab === 'matrix' ? 'active' : ''}`}
            onClick={() => setSubTab('matrix')}
          >
            <ShieldCheck size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
            권한별 기능 공개 범위
          </button>
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {subTab === 'users' ? (
          <>
            <form className="card" onSubmit={handleCreate}>
              <div className="block-header">
                <div className="block-title-group">
                  <span className="block-accent oxe" />
                  <span className="block-title">신규 운영자 계정 추가</span>
                </div>
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr 1fr 150px auto',
                  gap: 10,
                  alignItems: 'end',
                }}
              >
                <div>
                  <label className="field-label">아이디 *</label>
                  <input className="input" value={newUsername} onChange={(e) => setNewUsername(e.target.value)} placeholder="예: operator1" />
                </div>
                <div>
                  <label className="field-label">표시 이름</label>
                  <input className="input" value={newDisplayName} onChange={(e) => setNewDisplayName(e.target.value)} placeholder="예: 홍길동 (센터장)" />
                </div>
                <div>
                  <label className="field-label">초기 비밀번호 *</label>
                  <input type="password" className="input" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
                </div>
                <div>
                  <label className="field-label">권한 역할</label>
                  <select
                    className="select"
                    value={newRole}
                    onChange={(e) => {
                      const next = e.target.value;
                      setNewRole(next);
                      if (next === 'STAFF') {
                        setNewRestrictToAssigned(true);
                      } else if (next === 'ADMIN') {
                        setNewRestrictToAssigned(false);
                        setNewAllowAgentGroup(false);
                      }
                    }}
                  >
                    <option value="ADMIN">ADMIN (전체 관리)</option>
                    <option value="OPERATOR">OPERATOR (운영 작업)</option>
                    <option value="STAFF">STAFF (센터 매니저 · 간부)</option>
                    <option value="VIEWER">VIEWER (조회 · CCP)</option>
                  </select>
                </div>
                <button type="submit" className="btn primary">
                  <UserPlus size={13} /> 계정 생성
                </button>
              </div>

              <div
                style={{
                  marginTop: 10,
                  paddingTop: 10,
                  borderTop: '1px solid var(--border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
                  <span style={{ fontSize: 12, fontWeight: 600 }}>
                    {newRole === 'STAFF'
                      ? '소속 센터 지정 * (STAFF는 소속 센터의 CCP · Person 확인만 접근 가능)'
                      : '담당 센터 지정 (센터장 · 전담 운영자용, 미선택 시 전체 조회)'}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                    {newRole === 'STAFF' && (
                      <label
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          fontSize: 12,
                          fontWeight: 600,
                          color: newAllowAgentGroup ? 'var(--oxe)' : 'var(--text)',
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={newAllowAgentGroup}
                          onChange={(e) => setNewAllowAgentGroup(e.target.checked)}
                        />
                        Agent Group 배정 허용 (기본 OFF)
                      </label>
                    )}
                    <label
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 12,
                        cursor: newRole === 'STAFF' ? 'default' : 'pointer',
                        opacity: newRole === 'STAFF' ? 0.85 : 1,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={newRole === 'STAFF' ? true : newRestrictToAssigned}
                        disabled={newRole === 'STAFF'}
                        onChange={(e) => setNewRestrictToAssigned(e.target.checked)}
                      />
                      {newRole === 'STAFF'
                        ? '소속 센터 외 타 센터 접근 제한 (자동 적용)'
                        : '담당 센터 외 타 센터 CCP 모니터링 제한'}
                    </label>
                  </div>
                </div>
                {renderCustomerPicker(
                  newAssignedCustomers,
                  (name) => setNewAssignedCustomers((prev) => toggleCustomerSelection(prev, name)),
                  newCustFilter,
                  setNewCustFilter,
                  () => setNewAssignedCustomers([]),
                  86
                )}
              </div>
            </form>

            <div className="card" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 260 }}>
              <div className="block-header">
                <div className="block-title-group">
                  <span className="block-accent" />
                  <span className="block-title">등록된 사용자 목록</span>
                </div>
                <button className="btn sm" disabled={loading} onClick={loadUsers}>
                  <RefreshCw size={12} /> 새로고침
                </button>
              </div>
              <div className="table-wrap" style={{ flex: 1 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>아이디</th>
                      <th>표시 이름</th>
                      <th>권한</th>
                      <th>상태</th>
                      <th>소속 센터 · 접근 범위</th>
                      <th>Agent Group 배정 (STAFF)</th>
                      <th>생성 일시</th>
                      <th>최근 로그인</th>
                      <th>관리</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td className="mono">{u.id}</td>
                        <td className="mono" style={{ fontWeight: 700 }}>{u.username}</td>
                        <td>{u.displayName}</td>
                        <td>
                          <select
                            className="select sm"
                            style={{ width: 130 }}
                            disabled={u.username === 'admin'}
                            value={u.role}
                            onChange={(e) => handleChangeRole(u, e.target.value)}
                          >
                            <option value="ADMIN">ADMIN</option>
                            <option value="OPERATOR">OPERATOR</option>
                            <option value="STAFF">STAFF</option>
                            <option value="VIEWER">VIEWER</option>
                          </select>
                        </td>
                        <td>
                          <span className={`pill ${u.isActive ? 'ok' : 'err'}`}>
                            {u.isActive ? '활성' : '중지'}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4 }}>
                            {u.assignedCustomers && u.assignedCustomers.length > 0 ? (
                              u.assignedCustomers.slice(0, 2).map((c) => (
                                <span key={c} className="chip">{c}</span>
                              ))
                            ) : u.role === 'STAFF' ? (
                              <span className="pill warn" style={{ fontSize: 10.5 }}>소속 센터 미지정</span>
                            ) : (
                              <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>전체(미지정)</span>
                            )}
                            {u.assignedCustomers && u.assignedCustomers.length > 2 && (
                              <span className="chip">+{u.assignedCustomers.length - 2}</span>
                            )}
                            {(u.restrictToAssigned || u.role === 'STAFF') && (
                              <span className="pill neutral" style={{ fontSize: 10 }}>소속만</span>
                            )}
                          </div>
                        </td>
                        <td>
                          {u.role === 'STAFF' ? (
                            <button
                              type="button"
                              className={`btn xs ${u.allowAgentGroup ? 'oxe' : ''}`}
                              onClick={() => handleToggleAllowAgentGroup(u)}
                              title="클릭하여 소속 센터 Agent Group 배정 권한 ON/OFF 전환"
                            >
                              {u.allowAgentGroup ? 'ON (소속 센터 허용)' : 'OFF (기본)'}
                            </button>
                          ) : (
                            <span style={{ fontSize: 11, color: 'var(--muted)' }}>역할 권한 따름</span>
                          )}
                        </td>
                        <td className="mono" style={{ fontSize: 11.5 }}>{u.createdAt || '-'}</td>
                        <td className="mono" style={{ fontSize: 11.5 }}>{u.lastLoginAt || '-'}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 5 }}>
                            <button
                              className="btn xs"
                              onClick={() => openScopeModal(u)}
                              title="담당 센터 지정 및 타 센터 CCP 제한 설정"
                            >
                              <Building2 size={11} /> 담당 센터
                            </button>
                            <button className="btn xs" onClick={() => handleResetPw(u)}>PW 초기화</button>
                            {u.username !== 'admin' && (
                              <button
                                className={`btn xs ${u.isActive ? 'warn' : 'primary'}`}
                                onClick={() => handleToggleActive(u)}
                              >
                                {u.isActive ? '계정 중지' : '활성화'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        ) : (
          <div className="card" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <div className="block-header">
              <div className="block-title-group">
                <span className="block-accent" />
                <span className="block-title">역할(Role)별 메뉴 · 기능 공개 범위 매트릭스</span>
                <span className="pill ok">PostgreSQL 실시간 인가 연동됨</span>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn sm" onClick={() => setMatrix(DEFAULT_MATRIX)} disabled={savingMatrix}>
                  기본값 복원
                </button>
                <button className="btn sm primary" onClick={saveMatrixToDb} disabled={savingMatrix}>
                  {savingMatrix ? '저장 중...' : '권한 매트릭스 저장'}
                </button>
              </div>
            </div>

            <div className="table-wrap" style={{ flex: 1 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>분류</th>
                    <th>메뉴 / 기능</th>
                    <th style={{ textAlign: 'center', width: 105 }}>ADMIN</th>
                    <th style={{ textAlign: 'center', width: 105 }}>OPERATOR</th>
                    <th style={{ textAlign: 'center', width: 120 }}>STAFF (매니저)</th>
                    <th style={{ textAlign: 'center', width: 105 }}>VIEWER</th>
                  </tr>
                </thead>
                <tbody>
                  {matrix.map((row) => {
                    const isAdminOnlyKey = row.key.startsWith('admin.');
                    const isTempGrantKey = row.key === 'person.temp_grant';
                    return (
                      <tr key={row.key}>
                        <td><span className="chip">{row.group}</span></td>
                        <td style={{ fontWeight: 600 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span>{row.label}</span>
                            {isTempGrantKey && (
                              <span className="pill neutral" style={{ fontSize: 10 }}>OPERATOR 위임 가능</span>
                            )}
                          </div>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <input type="checkbox" checked={row.admin} disabled />
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <input
                            type="checkbox"
                            checked={isAdminOnlyKey ? false : row.operator}
                            disabled={isAdminOnlyKey}
                            onChange={() => toggleMatrixCell(row.key, 'operator')}
                          />
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <input
                              type="checkbox"
                              checked={isAdminOnlyKey || isTempGrantKey ? false : row.staff}
                              disabled={isAdminOnlyKey || isTempGrantKey}
                              onChange={() => toggleMatrixCell(row.key, 'staff')}
                            />
                            {row.key === 'agentgroup.manage' && (
                              <span style={{ fontSize: 10, color: 'var(--muted)' }}>(계정별)</span>
                            )}
                          </div>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <input
                            type="checkbox"
                            checked={isAdminOnlyKey || isTempGrantKey ? false : row.viewer}
                            disabled={isAdminOnlyKey || isTempGrantKey}
                            onChange={() => toggleMatrixCell(row.key, 'viewer')}
                          />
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

      {scopeModalUser && (
        <div className="modal-backdrop" onClick={() => setScopeModalUser(null)}>
          <div
            className="modal-card"
            style={{ width: 640, maxHeight: '84vh' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="chip">CENTER SCOPE</span>
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>
                  담당 센터 · 모니터링 제한 설정 ({scopeModalUser.displayName || scopeModalUser.username})
                </span>
              </div>
              <button className="btn xs" onClick={() => setScopeModalUser(null)}>
                <X size={14} />
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                {scopeModalUser.role === 'STAFF'
                  ? 'STAFF(센터 매니저·간부) 계정은 지정된 소속 센터의 CCP, Person 확인 및 허용 시 Agent Group 배정만 접근합니다.'
                  : '센터장·전담 운영자 계정에 담당 센터를 지정하면 대시보드 및 실시간 CCP 진입 시 해당 센터를 자동으로 선택합니다.'}
              </div>

              {scopeModalUser.role === 'STAFF' && (
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 10px',
                    borderRadius: 6,
                    border: '1px solid var(--border)',
                    background: scopeAllowAgentGroup ? 'var(--ok-bg, #ecfdf5)' : 'var(--surface-alt)',
                    cursor: 'pointer',
                    fontSize: 12.5,
                    fontWeight: 600,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={scopeAllowAgentGroup}
                    onChange={(e) => setScopeAllowAgentGroup(e.target.checked)}
                  />
                  본인 소속 센터 Agent Group 배정 접근 허용 (기본 OFF)
                </label>
              )}

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 10px',
                  borderRadius: 6,
                  border: '1px solid var(--border)',
                  background: 'var(--surface-alt)',
                  cursor: scopeModalUser.role === 'STAFF' ? 'default' : 'pointer',
                  fontSize: 12.5,
                  fontWeight: 600,
                  opacity: scopeModalUser.role === 'STAFF' ? 0.85 : 1,
                }}
              >
                <input
                  type="checkbox"
                  checked={scopeModalUser.role === 'STAFF' ? true : scopeRestrict}
                  disabled={scopeModalUser.role === 'STAFF'}
                  onChange={(e) => setScopeRestrict(e.target.checked)}
                />
                {scopeModalUser.role === 'STAFF'
                  ? '소속 센터 외 타 센터 접근 · API 호출 제한 (STAFF 필수 적용)'
                  : '담당 센터 외 타 센터 CCP 모니터링 · API 접근 제한'}
              </label>

              {(scopeRestrict || scopeModalUser.role === 'STAFF') && scopeCustomers.length === 0 && (
                <div style={{ fontSize: 11.5, color: 'var(--warn)' }}>
                  ※ 접근을 허용할 소속 센터를 아래에서 1개 이상 선택하세요.
                </div>
              )}

              {renderCustomerPicker(
                scopeCustomers,
                (name) => setScopeCustomers((prev) => toggleCustomerSelection(prev, name)),
                scopeFilter,
                setScopeFilter,
                () => setScopeCustomers([]),
                220
              )}
            </div>

            <div className="modal-footer">
              <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                저장 시 PostgreSQL `users` 테이블에 반영됩니다.
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn primary" onClick={saveScopeModal} disabled={savingScope}>
                  {savingScope ? '저장 중...' : '담당 센터 저장'}
                </button>
                <button className="btn" onClick={() => setScopeModalUser(null)} disabled={savingScope}>
                  닫기
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

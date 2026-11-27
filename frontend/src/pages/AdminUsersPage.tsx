import React, { useEffect, useState } from 'react';
import { Lock, RefreshCw, ShieldCheck, UserPlus, Users } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { RbacPermissionRowDto, UserInfo } from '../types/portal';

const DEFAULT_MATRIX: RbacPermissionRowDto[] = [
  { key: 'dashboard', label: '대시보드 (역할별 위젯)', group: '홈', admin: true, operator: true, viewer: true },
  { key: 'ccp', label: '실시간 CCP · 미니 위젯', group: '홈', admin: true, operator: true, viewer: true },
  { key: 'provision.read', label: '내선 · CTI 조회 / OXE 스크립트 생성', group: '프로비저닝', admin: true, operator: true, viewer: false },
  { key: 'provision.write', label: '내선 · CTI Config 생성 / 삭제 실행', group: '프로비저닝', admin: true, operator: true, viewer: false },
  { key: 'person.manage', label: 'Person 등록 / 수정 / 삭제', group: '프로비저닝', admin: true, operator: true, viewer: false },
  { key: 'dialplan.read', label: '선번장 조회 / Excel 내보내기', group: '센터 관리', admin: true, operator: true, viewer: true },
  { key: 'dialplan.write', label: '선번장 편집 / 가져오기 / 백업 복원', group: '센터 관리', admin: true, operator: true, viewer: false },
  { key: 'lookup', label: '통합 조회 · 센터 정합성 감사', group: '점검', admin: true, operator: true, viewer: true },
  { key: 'snapshots.read', label: '스냅샷 조회 · Diff 비교', group: '점검', admin: true, operator: true, viewer: false },
  { key: 'snapshots.restore', label: '스냅샷 캡처 · 삭제 · Config 실복원', group: '점검', admin: true, operator: false, viewer: false },
  { key: 'audit', label: '운영 감사 로그 열람', group: '관리', admin: true, operator: false, viewer: false },
  { key: 'admin.users', label: '계정 · 권한 관리 (관리자 전용)', group: '관리', admin: true, operator: false, viewer: false },
  { key: 'admin.infra', label: '인프라 · Config 연결 설정 (관리자 전용)', group: '관리', admin: true, operator: false, viewer: false },
];

interface AdminUsersProps {
  onRbacChanged?: () => void;
}

export const AdminUsersPage: React.FC<AdminUsersProps> = ({ onRbacChanged }) => {
  const { user } = useAuth();
  const { notify } = useToast();

  const [subTab, setSubTab] = useState<'users' | 'matrix'>('users');
  const [users, setUsers] = useState<UserInfo[]>([]);
  const [loading, setLoading] = useState(false);

  // Create user
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState('OPERATOR');

  // Role matrix (PostgreSQL persisted)
  const [matrix, setMatrix] = useState<RbacPermissionRowDto[]>(DEFAULT_MATRIX);
  const [savingMatrix, setSavingMatrix] = useState(false);

  const loadUsers = async () => {
    setLoading(true);
    try {
      const [list, mat] = await Promise.all([
        api.listUsers(),
        api.getRbacMatrix().catch(() => DEFAULT_MATRIX),
      ]);
      setUsers(list);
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
    try {
      const created = await api.createUser({
        username: newUsername.trim(),
        password: newPassword,
        displayName: newDisplayName.trim() || newUsername.trim(),
        role: newRole,
      });
      setUsers((p) => [...p, created]);
      setNewUsername('');
      setNewDisplayName('');
      setNewPassword('');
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

  const toggleMatrixCell = (key: string, roleCol: 'operator' | 'viewer') => {
    if (key.startsWith('admin.')) return;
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
                  <select className="select" value={newRole} onChange={(e) => setNewRole(e.target.value)}>
                    <option value="ADMIN">ADMIN (전체 관리)</option>
                    <option value="OPERATOR">OPERATOR (운영 작업)</option>
                    <option value="VIEWER">VIEWER (조회 · CCP)</option>
                  </select>
                </div>
                <button type="submit" className="btn primary">
                  <UserPlus size={13} /> 계정 생성
                </button>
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
                            <option value="VIEWER">VIEWER</option>
                          </select>
                        </td>
                        <td>
                          <span className={`pill ${u.isActive ? 'ok' : 'err'}`}>
                            {u.isActive ? '활성' : '중지'}
                          </span>
                        </td>
                        <td className="mono" style={{ fontSize: 11.5 }}>{u.createdAt || '-'}</td>
                        <td className="mono" style={{ fontSize: 11.5 }}>{u.lastLoginAt || '-'}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 5 }}>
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
                    <th style={{ textAlign: 'center', width: 120 }}>ADMIN</th>
                    <th style={{ textAlign: 'center', width: 120 }}>OPERATOR</th>
                    <th style={{ textAlign: 'center', width: 120 }}>VIEWER</th>
                  </tr>
                </thead>
                <tbody>
                  {matrix.map((row) => {
                    const isAdminOnlyKey = row.key.startsWith('admin.');
                    return (
                      <tr key={row.key}>
                        <td><span className="chip">{row.group}</span></td>
                        <td style={{ fontWeight: 600 }}>{row.label}</td>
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
                          <input
                            type="checkbox"
                            checked={isAdminOnlyKey ? false : row.viewer}
                            disabled={isAdminOnlyKey}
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
    </div>
  );
};

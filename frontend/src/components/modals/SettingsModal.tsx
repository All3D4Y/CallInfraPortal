import React, { useEffect, useState } from 'react';
import { Check, KeyRound, Palette, RefreshCw, Server, Shield, UserPlus, X } from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { PORTAL_THEMES, useTheme } from '../../context/ThemeContext';
import { useToast } from '../Toast';
import { PortalSettingsResponse, UserInfo } from '../../types/portal';

interface Props {
  open: boolean;
  onClose: () => void;
  onHealthChanged: () => void;
}

export const SettingsModal: React.FC<Props> = ({ open, onClose, onHealthChanged }) => {
  const { user } = useAuth();
  const { themeId, setThemeId } = useTheme();
  const { notify } = useToast();

  const [tab, setTab] = useState<'infra' | 'theme' | 'account'>('infra');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Infra settings state
  const [primaryHost, setPrimaryHost] = useState('10.62.130.67');
  const [primaryPort, setPrimaryPort] = useState('2020');
  const [backupHost, setBackupHost] = useState('10.62.130.68');
  const [backupPort, setBackupPort] = useState('2020');
  const [clientName, setClientName] = useState('default');
  const [cmUserName, setCmUserName] = useState('default');
  const [cmPassword, setCmPassword] = useState('');
  const [nodeNumber, setNodeNumber] = useState('1');
  const [profExt, setProfExt] = useState('31001');
  const [profLogin, setProfLogin] = useState('71001');
  const [warnThreshold, setWarnThreshold] = useState('50');

  // Password change
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');

  // Admin user mgmt
  const [users, setUsers] = useState<UserInfo[]>([]);
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newUserPw, setNewUserPw] = useState('');
  const [newUserRole, setNewUserRole] = useState('OPERATOR');

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    api
      .getSettings()
      .then((s: PortalSettingsResponse) => {
        if (s.genesys) {
          setPrimaryHost(s.genesys.primaryHost || '10.62.130.67');
          setPrimaryPort(String(s.genesys.primaryPort || 2020));
          setBackupHost(s.genesys.backupHost || '10.62.130.68');
          setBackupPort(String(s.genesys.backupPort || 2020));
          setClientName(s.genesys.clientName || 'default');
          setCmUserName(s.genesys.userName || 'default');
        }
        if (s.oxe) {
          setNodeNumber(String(s.oxe.defaultNode || 1));
          if (s.oxe.profExt) setProfExt(String(s.oxe.profExt));
          if (s.oxe.profLogin) setProfLogin(String(s.oxe.profLogin));
        }
        if (s.ui?.bulkWarnThreshold) {
          setWarnThreshold(String(s.ui.bulkWarnThreshold));
        }
      })
      .catch((e: any) => notify(e.message, 'err'))
      .finally(() => setLoading(false));

    if (user?.role === 'ADMIN') {
      api.listUsers().then(setUsers).catch(() => {});
    }
  }, [open, user, notify]);

  if (!open) return null;

  const handleSaveInfra = async (reconnectAfter: boolean) => {
    setSaving(true);
    try {
      const genesysPayload: Record<string, unknown> = {
        primaryHost: primaryHost.trim(),
        primaryPort: parseInt(primaryPort, 10) || 2020,
        backupHost: backupHost.trim(),
        backupPort: parseInt(backupPort, 10) || 2020,
        clientName: clientName.trim() || 'default',
        userName: cmUserName.trim() || 'default',
      };
      if (cmPassword) genesysPayload.password = cmPassword;

      await api.updateSettings({
        genesys: genesysPayload as any,
        oxe: {
          defaultNode: parseInt(nodeNumber, 10) || 1,
          profExt: profExt.trim(),
          profLogin: profLogin.trim(),
          sshHostA: '10.62.130.34',
          sshHostB: '10.62.130.36',
          sshEnabled: false,
        },
        ui: {
          defaultTheme: themeId,
          bulkWarnThreshold: parseInt(warnThreshold, 10) || 50,
        },
      });
      setCmPassword('');

      if (reconnectAfter) {
        const res = await api.connect(genesysPayload as any);
        notify(res.message || 'Config Server 재연결 완료', res.connected ? 'ok' : 'warn');
        onHealthChanged();
      } else {
        notify('시스템 설정이 저장되었습니다.', 'ok');
      }
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!curPw || !newPw) return notify('현재 비밀번호와 새 비밀번호를 입력하세요.', 'warn');
    if (newPw !== confirmPw) return notify('새 비밀번호 확인이 일치하지 않습니다.', 'warn');
    if (newPw.length < 4) return notify('비밀번호는 4자 이상이어야 합니다.', 'warn');
    try {
      await api.changePassword(curPw, newPw);
      setCurPw('');
      setNewPw('');
      setConfirmPw('');
      notify('비밀번호가 변경되었습니다.', 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUsername.trim() || !newUserPw) {
      return notify('새 계정 아이디와 초기 비밀번호를 입력하세요.', 'warn');
    }
    try {
      const created = await api.createUser({
        username: newUsername.trim(),
        password: newUserPw,
        displayName: newDisplayName.trim() || newUsername.trim(),
        role: newUserRole,
      });
      setUsers((prev) => [...prev, created]);
      setNewUsername('');
      setNewDisplayName('');
      setNewUserPw('');
      notify(`계정 '${created.username}' 생성 완료`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    }
  };

  const handleToggleUserActive = async (u: UserInfo) => {
    try {
      const updated = await api.updateUser(u.id, { isActive: !u.isActive });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? updated : x)));
      notify(`'${u.username}' 상태 변경: ${updated.isActive ? '활성' : '비활성'}`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    }
  };

  const handleResetUserPw = async (u: UserInfo) => {
    const pw = window.prompt(`'${u.username}' 계정의 새 비밀번호를 입력하세요 (4자 이상):`);
    if (!pw) return;
    try {
      await api.updateUser(u.id, { resetPassword: pw });
      notify(`'${u.username}' 비밀번호 초기화 완료`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 760 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="chip">SYSTEM</span>
            <span style={{ fontWeight: 700, fontSize: 13.5 }}>환경 설정 · 테마 · 계정 관리</span>
          </div>
          <button className="btn xs" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div
          style={{
            padding: '8px 14px',
            borderBottom: '1px solid var(--border)',
            background: 'var(--surface-alt)',
          }}
        >
          <div className="segmented">
            <button
              className={`segmented-btn ${tab === 'infra' ? 'active' : ''}`}
              onClick={() => setTab('infra')}
            >
              <Server size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              Config / OXE 기본값
            </button>
            <button
              className={`segmented-btn ${tab === 'theme' ? 'active' : ''}`}
              onClick={() => setTab('theme')}
            >
              <Palette size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              UI 테마 ({PORTAL_THEMES.length}종)
            </button>
            <button
              className={`segmented-btn ${tab === 'account' ? 'active' : ''}`}
              onClick={() => setTab('account')}
            >
              <Shield size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              보안 · 계정 관리
            </button>
          </div>
        </div>

        <div className="modal-body">
          {loading ? (
            <div style={{ padding: 30, textAlign: 'center', color: 'var(--muted)' }}>
              설정을 불러오는 중...
            </div>
          ) : tab === 'infra' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="card">
                <div className="block-header">
                  <div className="block-title-group">
                    <span className="block-accent" />
                    <span className="block-title">Genesys Config Server (Platform SDK Direct)</span>
                  </div>
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '2fr 84px 2fr 84px',
                    gap: 8,
                    marginBottom: 10,
                  }}
                >
                  <div>
                    <label className="field-label">Primary Host</label>
                    <input className="input mono" value={primaryHost} onChange={(e) => setPrimaryHost(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-label">Port</label>
                    <input className="input mono" value={primaryPort} onChange={(e) => setPrimaryPort(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-label">Backup Host</label>
                    <input className="input mono" value={backupHost} onChange={(e) => setBackupHost(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-label">Port</label>
                    <input className="input mono" value={backupPort} onChange={(e) => setBackupPort(e.target.value)} />
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                  <div>
                    <label className="field-label">Client Name</label>
                    <input className="input mono" value={clientName} onChange={(e) => setClientName(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-label">Config 아이디</label>
                    <input className="input" value={cmUserName} onChange={(e) => setCmUserName(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-label">Config 비밀번호 (변경 시만 입력)</label>
                    <input
                      type="password"
                      className="input"
                      value={cmPassword}
                      onChange={(e) => setCmPassword(e.target.value)}
                      placeholder="기존값 유지"
                    />
                  </div>
                </div>
              </div>

              <div className="card">
                <div className="block-header">
                  <div className="block-title-group">
                    <span className="block-accent oxe" />
                    <span className="block-title">Alcatel OXE · 기본값 및 경고 임계치</span>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 8, marginBottom: 10 }}>
                  <div>
                    <label className="field-label">OXE Node 번호</label>
                    <input className="input mono" value={nodeNumber} onChange={(e) => setNodeNumber(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-label">기본 내선 Profile</label>
                    <input className="input mono" value={profExt} onChange={(e) => setProfExt(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-label">기본 Login Profile</label>
                    <input className="input mono" value={profLogin} onChange={(e) => setProfLogin(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-label">대량 경고 기준(개)</label>
                    <input className="input mono" value={warnThreshold} onChange={(e) => setWarnThreshold(e.target.value)} />
                  </div>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                  • 1차 OXE 연동: <span className="mono">mgr -nodico -X/-x</span> 스크립트 검증 · 원클릭 복사 · .sh 다운로드 (향후 <span className="mono">10.62.130.34/.36:22</span> SSH 직접 실행 확장 준비됨)
                </div>
              </div>
            </div>
          ) : tab === 'theme' ? (
            <div className="card">
              <div className="block-header">
                <div className="block-title-group">
                  <span className="block-accent" />
                  <span className="block-title">UI 컬러 테마 선택 (선택 즉시 실시간 반영)</span>
                </div>
                <span className="chip">{themeId}</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
                {PORTAL_THEMES.map((t) => {
                  const active = t.id === themeId;
                  return (
                    <button
                      key={t.id}
                      onClick={() => setThemeId(t.id)}
                      className="btn"
                      style={{
                        height: 42,
                        justifyContent: 'space-between',
                        padding: '0 12px',
                        borderColor: active ? 'var(--primary)' : 'var(--border)',
                        background: active ? 'var(--chip-bg)' : 'var(--surface-alt)',
                        color: active ? 'var(--chip-fg)' : 'var(--text)',
                      }}
                    >
                      <span>{t.label}</span>
                      <span className={`pill ${t.isDark ? '' : 'ok'}`}>
                        {active && <Check size={12} />}
                        {t.isDark ? 'Dark' : 'Light'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <form className="card" onSubmit={handleChangePassword}>
                <div className="block-header">
                  <div className="block-title-group">
                    <span className="block-accent" />
                    <span className="block-title">내 비밀번호 변경 ({user?.username})</span>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: 8, alignItems: 'end' }}>
                  <div>
                    <label className="field-label">현재 비밀번호</label>
                    <input type="password" className="input" value={curPw} onChange={(e) => setCurPw(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-label">새 비밀번호</label>
                    <input type="password" className="input" value={newPw} onChange={(e) => setNewPw(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-label">비밀번호 확인</label>
                    <input type="password" className="input" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} />
                  </div>
                  <button type="submit" className="btn primary">
                    <KeyRound size={13} />
                    변경
                  </button>
                </div>
              </form>

              {user?.role === 'ADMIN' && (
                <div className="card">
                  <div className="block-header">
                    <div className="block-title-group">
                      <span className="block-accent oxe" />
                      <span className="block-title">운영자 계정 관리 (ADMIN 전용)</span>
                    </div>
                    <span className="chip">{users.length}명</span>
                  </div>

                  <form
                    onSubmit={handleCreateUser}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr 1fr 110px auto',
                      gap: 8,
                      alignItems: 'end',
                      marginBottom: 12,
                    }}
                  >
                    <div>
                      <label className="field-label">새 아이디</label>
                      <input className="input sm" value={newUsername} onChange={(e) => setNewUsername(e.target.value)} placeholder="operator1" />
                    </div>
                    <div>
                      <label className="field-label">표시 이름</label>
                      <input className="input sm" value={newDisplayName} onChange={(e) => setNewDisplayName(e.target.value)} placeholder="홍길동" />
                    </div>
                    <div>
                      <label className="field-label">초기 비밀번호</label>
                      <input type="password" className="input sm" value={newUserPw} onChange={(e) => setNewUserPw(e.target.value)} />
                    </div>
                    <div>
                      <label className="field-label">권한</label>
                      <select className="select sm" value={newUserRole} onChange={(e) => setNewUserRole(e.target.value)}>
                        <option value="ADMIN">ADMIN</option>
                        <option value="OPERATOR">OPERATOR</option>
                        <option value="VIEWER">VIEWER</option>
                      </select>
                    </div>
                    <button type="submit" className="btn sm primary">
                      <UserPlus size={13} />
                      추가
                    </button>
                  </form>

                  <div className="table-wrap" style={{ maxHeight: 210 }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>아이디</th>
                          <th>표시 이름</th>
                          <th>권한</th>
                          <th>상태</th>
                          <th>최근 로그인</th>
                          <th>관리</th>
                        </tr>
                      </thead>
                      <tbody>
                        {users.map((u) => (
                          <tr key={u.id}>
                            <td className="mono" style={{ fontWeight: 700 }}>{u.username}</td>
                            <td>{u.displayName}</td>
                            <td><span className="chip">{u.role}</span></td>
                            <td>
                              <span className={`pill ${u.isActive ? 'ok' : 'err'}`}>
                                {u.isActive ? '활성' : '중지'}
                              </span>
                            </td>
                            <td className="mono" style={{ fontSize: 11 }}>{u.lastLoginAt || '-'}</td>
                            <td style={{ display: 'flex', gap: 5 }}>
                              <button className="btn xs" onClick={() => handleResetUserPw(u)}>PW초기화</button>
                              {u.username !== 'admin' && (
                                <button
                                  className={`btn xs ${u.isActive ? 'warn' : 'primary'}`}
                                  onClick={() => handleToggleUserActive(u)}
                                >
                                  {u.isActive ? '중지' : '활성'}
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
            설정은 PostgreSQL <span className="mono">portal_settings</span> 에 저장되어 서버 재시작 후에도 유지됩니다.
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            {tab === 'infra' && (
              <>
                <button className="btn" disabled={saving} onClick={() => handleSaveInfra(false)}>
                  저장
                </button>
                <button className="btn primary" disabled={saving} onClick={() => handleSaveInfra(true)}>
                  <RefreshCw size={13} />
                  저장 후 Config 재연결
                </button>
              </>
            )}
            <button className="btn" onClick={onClose}>
              닫기
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

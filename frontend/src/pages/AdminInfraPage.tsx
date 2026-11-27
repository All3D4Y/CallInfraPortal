import React, { useEffect, useState } from 'react';
import { Lock, PlugZap, PowerOff, RefreshCw, Save, Server, Terminal } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { HealthResponse, PortalSettingsResponse } from '../types/portal';

export const AdminInfraPage: React.FC = () => {
  const { user } = useAuth();
  const { notify } = useToast();

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  // Genesys Config Server fields
  const [primaryHost, setPrimaryHost] = useState('10.62.130.67');
  const [primaryPort, setPrimaryPort] = useState('2020');
  const [backupHost, setBackupHost] = useState('10.62.130.68');
  const [backupPort, setBackupPort] = useState('2020');
  const [clientName, setClientName] = useState('default');
  const [cmUserName, setCmUserName] = useState('default');
  const [cmPassword, setCmPassword] = useState('');
  const [switchName, setSwitchName] = useState('TServerAlcatel');
  const [encoding, setEncoding] = useState('euc-kr');

  // OXE defaults
  const [nodeNumber, setNodeNumber] = useState('1');
  const [profExt, setProfExt] = useState('31001');
  const [profLogin, setProfLogin] = useState('71001');
  const [warnThreshold, setWarnThreshold] = useState('50');
  const [sshHostA, setSshHostA] = useState('10.62.130.34');
  const [sshHostB, setSshHostB] = useState('10.62.130.36');

  const loadAll = async () => {
    setLoading(true);
    try {
      const [h, s]: [HealthResponse, PortalSettingsResponse] = await Promise.all([
        api.health(),
        api.getSettings(),
      ]);
      setHealth(h);
      if (s.genesys) {
        setPrimaryHost(s.genesys.primaryHost || '10.62.130.67');
        setPrimaryPort(String(s.genesys.primaryPort || 2020));
        setBackupHost(s.genesys.backupHost || '10.62.130.68');
        setBackupPort(String(s.genesys.backupPort || 2020));
        setClientName(s.genesys.clientName || 'default');
        setCmUserName(s.genesys.userName || 'default');
        setSwitchName(s.genesys.switchName || 'TServerAlcatel');
        setEncoding(s.genesys.stringsEncoding || 'euc-kr');
      }
      if (s.oxe) {
        setNodeNumber(String(s.oxe.defaultNode || 1));
        if (s.oxe.profExt) setProfExt(String(s.oxe.profExt));
        if (s.oxe.profLogin) setProfLogin(String(s.oxe.profLogin));
        if (s.oxe.sshHostA) setSshHostA(s.oxe.sshHostA);
        if (s.oxe.sshHostB) setSshHostB(s.oxe.sshHostB);
      }
      if (s.ui?.bulkWarnThreshold) {
        setWarnThreshold(String(s.ui.bulkWarnThreshold));
      }
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.role === 'ADMIN') loadAll();
  }, [user]);

  if (user?.role !== 'ADMIN') {
    return (
      <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>
        <Lock size={28} style={{ marginBottom: 8 }} />
        <div>관리자(ADMIN) 전용 페이지입니다.</div>
      </div>
    );
  }

  const handleSave = async (reconnectAfter: boolean) => {
    setBusy(true);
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
          sshHostA: sshHostA.trim(),
          sshHostB: sshHostB.trim(),
          sshEnabled: false,
        },
        ui: {
          defaultTheme: 'antigravity-light',
          bulkWarnThreshold: parseInt(warnThreshold, 10) || 50,
        },
      });
      setCmPassword('');

      if (reconnectAfter) {
        const res = await api.connect(genesysPayload as any);
        notify(res.message || 'Config Server 재연결 완료', res.connected ? 'ok' : 'warn');
      } else {
        notify('인프라 설정이 PostgreSQL에 저장되었습니다.', 'ok');
      }
      const h = await api.health();
      setHealth(h);
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    try {
      const h = await api.disconnect();
      setHealth(h);
      notify('Config Server 연결을 해제했습니다. (다음 API 요청 시 자동 재연결됩니다.)', 'info');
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
          <span className="block-title">인프라 · Config 연결 설정</span>
          <span className="chip">ADMIN 전용</span>
          <span className="block-subtitle">
            Genesys Config Server 연결/재연결 제어 및 OXE 스크립트·SSH 기본 파라미터 관리
          </span>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn sm" disabled={loading || busy} onClick={loadAll}>
            <RefreshCw size={12} /> 상태 새로고침
          </button>
          <button className="btn sm" disabled={busy} onClick={() => handleSave(false)}>
            <Save size={12} /> 설정 저장
          </button>
          <button className="btn sm primary" disabled={busy} onClick={() => handleSave(true)}>
            <PlugZap size={12} /> 저장 후 재연결 테스트
          </button>
        </div>
      </div>

      <div style={{ flex: 1, overflow: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {/* Live Connection Diagnostic Card */}
        <div className="card">
          <div className="block-header">
            <div className="block-title-group">
              <Server size={15} />
              <span className="block-title">Genesys Config Server 연결 상태 (백엔드 자동 재연결 활성)</span>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span className={`pill ${health?.connected ? 'ok' : 'warn'}`}>
                <span className="dot" />
                {health?.connected
                  ? `연결됨 (${health.activeEndpoint || 'Primary'})`
                  : `대기/오프라인 (${health?.channelState || 'Closed'})`}
              </span>
              <button className="btn xs danger" disabled={busy || !health?.connected} onClick={handleDisconnect}>
                <PowerOff size={11} /> 수동 연결 해제
              </button>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              gap: 10,
              padding: 10,
              borderRadius: 7,
              background: 'var(--surface-alt)',
              border: '1px solid var(--border)',
              fontSize: 12,
              marginBottom: 12,
            }}
          >
            <div>
              <div className="field-label">Active Endpoint</div>
              <div className="mono" style={{ fontWeight: 700 }}>{health?.activeEndpoint || '-'}</div>
            </div>
            <div>
              <div className="field-label">Switch / DBID</div>
              <div className="mono">{switchName} (#{health?.switchDbid || 101})</div>
            </div>
            <div>
              <div className="field-label">Strings Encoding</div>
              <div className="mono">{encoding}</div>
            </div>
            <div>
              <div className="field-label">자동 복구 정책</div>
              <div>Config 작업 호출 시 자동 재연결</div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '2fr 90px 2fr 90px', gap: 10, marginBottom: 10 }}>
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

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            <div>
              <label className="field-label">Client Name</label>
              <input className="input mono" value={clientName} onChange={(e) => setClientName(e.target.value)} />
            </div>
            <div>
              <label className="field-label">Config 계정</label>
              <input className="input" value={cmUserName} onChange={(e) => setCmUserName(e.target.value)} />
            </div>
            <div>
              <label className="field-label">Config 비밀번호 (변경 시에만 입력)</label>
              <input
                type="password"
                className="input"
                value={cmPassword}
                onChange={(e) => setCmPassword(e.target.value)}
                placeholder="기존 비밀번호 유지"
              />
            </div>
          </div>
        </div>

        {/* OXE Server & Script Defaults */}
        <div className="card">
          <div className="block-header">
            <div className="block-title-group">
              <span className="block-accent oxe" />
              <Terminal size={15} />
              <span className="block-title">Alcatel OXE 기본 파라미터 & SSH 확장 설정</span>
            </div>
            <span className="chip">1차: 스크립트 검증/복사 · 2차: SSH 자동실행 준비됨</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginBottom: 10 }}>
            <div>
              <label className="field-label">OXE Node 번호</label>
              <input className="input mono" value={nodeNumber} onChange={(e) => setNodeNumber(e.target.value)} />
            </div>
            <div>
              <label className="field-label">기본 기준 Profile 내선</label>
              <input className="input mono" value={profExt} onChange={(e) => setProfExt(e.target.value)} />
            </div>
            <div>
              <label className="field-label">기본 기준 Profile Login</label>
              <input className="input mono" value={profLogin} onChange={(e) => setProfLogin(e.target.value)} />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
            <div>
              <label className="field-label">OXE Node A (SSH 예정)</label>
              <input className="input mono" value={sshHostA} onChange={(e) => setSshHostA(e.target.value)} />
            </div>
            <div>
              <label className="field-label">OXE Node B (SSH 예정)</label>
              <input className="input mono" value={sshHostB} onChange={(e) => setSshHostB(e.target.value)} />
            </div>
            <div>
              <label className="field-label">대량 생성 경고 임계치 (건)</label>
              <input className="input mono" value={warnThreshold} onChange={(e) => setWarnThreshold(e.target.value)} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

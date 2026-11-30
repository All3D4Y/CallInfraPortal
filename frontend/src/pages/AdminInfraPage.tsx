import React, { useEffect, useState } from 'react';
import { Activity, Database, Edit3, Lock, PlugZap, PowerOff, RefreshCw, Save, Server, Terminal } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { CenterMappingDto, ExternalResourceConnectorDto, HealthResponse, PortalSettingsResponse } from '../types/portal';

export const AdminInfraPage: React.FC = () => {
  const { user } = useAuth();
  const { notify } = useToast();

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [mappings, setMappings] = useState<CenterMappingDto[]>([]);
  const [connectors, setConnectors] = useState<ExternalResourceConnectorDto[]>([]);
  const [mapFilter, setMapFilter] = useState('');
  const [showMappings, setShowMappings] = useState(false);
  const [editMap, setEditMap] = useState<CenterMappingDto | null>(null);
  const [ovPrimaryAg, setOvPrimaryAg] = useState('');
  const [ovAgs, setOvAgs] = useState('');
  const [ovRps, setOvRps] = useState('');
  const [ovVqs, setOvVqs] = useState('');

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

  // Stat Server fields
  const [ssPrimaryHost, setSsPrimaryHost] = useState('10.62.130.67');
  const [ssPrimaryPort, setSsPrimaryPort] = useState('3390');
  const [ssBackupHost, setSsBackupHost] = useState('10.62.130.68');
  const [ssBackupPort, setSsBackupPort] = useState('3390');
  const [ssClientName, setSsClientName] = useState('CallInfraPortal');
  const [ssTenantName, setSsTenantName] = useState('Environment');
  const [ssTimeProfile, setSsTimeProfile] = useState('Default');
  const [ssSlaTimeRange, setSsSlaTimeRange] = useState('Range0-20');
  const [warnWaitingCalls, setWarnWaitingCalls] = useState('3');
  const [warnMaxWaitSeconds, setWarnMaxWaitSeconds] = useState('30');
  const [warnSlaPercent, setWarnSlaPercent] = useState('85');

  // OXE defaults & SSH automation
  const [nodeNumber, setNodeNumber] = useState('1');
  const [profExt, setProfExt] = useState('31090');
  const [profLogin, setProfLogin] = useState('71090');
  const [warnThreshold, setWarnThreshold] = useState('50');
  const [sshHostA, setSshHostA] = useState('10.62.130.34');
  const [sshHostB, setSshHostB] = useState('10.62.130.36');
  const [sshEnabled, setSshEnabled] = useState(false);
  const [activeNode, setActiveNode] = useState<'A' | 'B'>('A');
  const [sshPort, setSshPort] = useState('22');
  const [sshUsername, setSshUsername] = useState('');
  const [sshAuthMode, setSshAuthMode] = useState<'PASSWORD' | 'KEY'>('PASSWORD');
  const [sshPassword, setSshPassword] = useState('');
  const [sshPrivateKey, setSshPrivateKey] = useState('');
  const [hasSshPassword, setHasSshPassword] = useState(false);
  const [hasSshPrivateKey, setHasSshPrivateKey] = useState(false);
  const [sshTestBusy, setSshTestBusy] = useState(false);
  const [sshTestMsg, setSshTestMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [h, s, topo, rc]: [HealthResponse, PortalSettingsResponse, CenterMappingDto[], { connectors: ExternalResourceConnectorDto[] }] = await Promise.all([
        api.health(),
        api.getSettings(),
        api.getCcpTopology().catch(() => []),
        api.getResourceConnectors().catch(() => ({ connectors: [] })),
      ]);
      setHealth(h);
      setMappings(topo);
      setConnectors(rc.connectors || []);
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
      if (s.statServer) {
        setSsPrimaryHost(s.statServer.primaryHost || '10.62.130.67');
        setSsPrimaryPort(String(s.statServer.primaryPort || 3390));
        setSsBackupHost(s.statServer.backupHost || '10.62.130.68');
        setSsBackupPort(String(s.statServer.backupPort || 3390));
        setSsClientName(s.statServer.clientName || 'CallInfraPortal');
        setSsTenantName(s.statServer.tenantName || 'Environment');
        setSsTimeProfile(s.statServer.timeProfile || 'Default');
        setSsSlaTimeRange(s.statServer.slaTimeRange || 'Range0-20');
        setWarnWaitingCalls(String(s.statServer.warnWaitingCalls ?? 3));
        setWarnMaxWaitSeconds(String(s.statServer.warnMaxWaitSeconds ?? 30));
        setWarnSlaPercent(String(s.statServer.warnSlaPercent ?? 85));
      }
      if (s.oxe) {
        setNodeNumber(String(s.oxe.defaultNode || 1));
        if (s.oxe.profExt) setProfExt(String(s.oxe.profExt));
        if (s.oxe.profLogin) setProfLogin(String(s.oxe.profLogin));
        if (s.oxe.sshHostA) setSshHostA(s.oxe.sshHostA);
        if (s.oxe.sshHostB) setSshHostB(s.oxe.sshHostB);
        setSshEnabled(Boolean(s.oxe.sshEnabled));
        setActiveNode(s.oxe.activeNode === 'B' ? 'B' : 'A');
        setSshPort(String(s.oxe.sshPort || 22));
        setSshUsername(s.oxe.sshUsername || '');
        setSshAuthMode(s.oxe.sshAuthMode === 'KEY' ? 'KEY' : 'PASSWORD');
        setHasSshPassword(Boolean(s.oxe.hasSshPassword));
        setHasSshPrivateKey(Boolean(s.oxe.hasSshPrivateKey));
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

  const statServerPayload = () => ({
    primaryHost: ssPrimaryHost.trim(),
    primaryPort: parseInt(ssPrimaryPort, 10) || 3390,
    backupHost: ssBackupHost.trim(),
    backupPort: parseInt(ssBackupPort, 10) || 3390,
    clientName: ssClientName.trim() || 'CallInfraPortal',
    tenantName: ssTenantName.trim() || 'Environment',
    stringsEncoding: encoding.trim() || 'euc-kr',
    timeProfile: ssTimeProfile.trim() || 'Default',
    slaTimeRange: ssSlaTimeRange.trim() || 'Range0-20',
    warnWaitingCalls: parseInt(warnWaitingCalls, 10) || 3,
    warnMaxWaitSeconds: parseInt(warnMaxWaitSeconds, 10) || 30,
    warnSlaPercent: parseFloat(warnSlaPercent) || 85,
  });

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

      const ssPayload = statServerPayload();

      const oxePayload: Record<string, unknown> = {
        defaultNode: parseInt(nodeNumber, 10) || 1,
        profExt: profExt.trim(),
        profLogin: profLogin.trim(),
        sshHostA: sshHostA.trim(),
        sshHostB: sshHostB.trim(),
        sshEnabled,
        activeNode,
        sshPort: parseInt(sshPort, 10) || 22,
        sshUsername: sshUsername.trim(),
        sshAuthMode,
      };
      if (sshPassword) oxePayload.sshPassword = sshPassword;
      if (sshPrivateKey.trim()) oxePayload.sshPrivateKey = sshPrivateKey.trim();

      const saved = await api.updateSettings({
        genesys: genesysPayload as any,
        statServer: ssPayload as any,
        oxe: oxePayload as any,
        ui: {
          defaultTheme: 'antigravity-light',
          bulkWarnThreshold: parseInt(warnThreshold, 10) || 50,
        },
      });
      setCmPassword('');
      setSshPassword('');
      setSshPrivateKey('');
      if (saved.oxe) {
        setHasSshPassword(Boolean(saved.oxe.hasSshPassword));
        setHasSshPrivateKey(Boolean(saved.oxe.hasSshPrivateKey));
      }

      if (reconnectAfter) {
        const res = await api.connect(genesysPayload as any);
        notify(res.message || 'Config Server 재연결 완료', res.connected ? 'ok' : 'warn');
      } else {
        notify('인프라 설정(Config · Stat Server · OXE)이 DB에 저장되었습니다.', 'ok');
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

  const handleStatReconnect = async () => {
    setBusy(true);
    try {
      const ss = statServerPayload();
      await api.updateSettings({ statServer: ss });
      await api.connectStatServer(ss);
      const [h, topo] = await Promise.all([api.health(), api.getCcpTopology()]);
      setHealth(h);
      setMappings(topo);
      notify('Stat Server 연결 및 Tier 1 구독이 재동기화되었습니다.', 'ok');
    } catch (e: any) {
      notify(`Stat Server 연결 실패: ${e.message}`, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleStatDisconnect = async () => {
    setBusy(true);
    try {
      await api.disconnectStatServer();
      setHealth(await api.health());
      notify('Stat Server 연결을 해제했습니다.', 'info');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshTopology = async () => {
    setBusy(true);
    try {
      const topo = await api.refreshCcpTopology();
      setMappings(topo);
      setHealth(await api.health());
      notify(`CCP 센터 매핑 갱신 완료 (${topo.length}개 센터)`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const openEditMapping = (m: CenterMappingDto) => {
    setEditMap(m);
    setOvPrimaryAg(m.primaryAgentGroup || '');
    setOvAgs((m.agentGroups || []).join(', '));
    setOvRps((m.routePoints || []).join(', '));
    setOvVqs((m.virtQueues || []).join(', '));
  };

  const saveOverride = async () => {
    if (!editMap) return;
    setBusy(true);
    try {
      const splitCsv = (v: string) => v.split(',').map((x) => x.trim()).filter(Boolean);
      const updated = await api.saveCcpTopologyOverride({
        customerName: editMap.customerName,
        primaryAgentGroup: ovPrimaryAg.trim(),
        agentGroups: splitCsv(ovAgs),
        routePoints: splitCsv(ovRps),
        virtQueues: splitCsv(ovVqs),
      });
      setMappings(updated);
      setEditMap(null);
      setHealth(await api.health());
      notify(`'${editMap.customerName}' 감시 대상 매핑 오버라이드 저장됨`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const ssHealth = health?.statServer;
  const filteredMappings = mappings.filter((m) => {
    const q = mapFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      m.customerName.toLowerCase().includes(q) ||
      m.primaryAgentGroup.toLowerCase().includes(q) ||
      (m.routePoints || []).join(',').toLowerCase().includes(q)
    );
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div className="sub-header">
        <div className="block-title-group">
          <span className="block-accent" />
          <span className="block-title">인프라 · Config · Stat Server 설정</span>
          <span className="chip">ADMIN 전용</span>
          <span className="block-subtitle">
            Genesys Config Server / Stat Server(CCP) 연결 제어 및 OXE 기본 파라미터 관리
          </span>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn sm" disabled={loading || busy} onClick={loadAll}>
            <RefreshCw size={12} /> 상태 새로고침
          </button>
          <button className="btn sm" disabled={busy} onClick={() => handleSave(false)}>
            <Save size={12} /> 전체 설정 저장
          </button>
          <button className="btn sm primary" disabled={busy} onClick={() => handleSave(true)}>
            <PlugZap size={12} /> Config 저장 후 재연결
          </button>
        </div>
      </div>

      <div style={{ flex: 1, overflow: 'auto', padding: 12 }}>
        <div className="infra-grid-2">
          {/* Card 1: Live Config Connection */}
          <div className="card">
            <div className="block-header" style={{ flexWrap: 'wrap', gap: 6 }}>
              <div className="block-title-group">
                <Server size={15} />
                <span className="block-title">Genesys Config Server 설정</span>
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span className={`pill ${health?.connected ? 'ok' : 'warn'}`}>
                  <span className="dot" />
                  {health?.connected
                    ? `연결됨 (${health.activeEndpoint || 'Primary'})`
                    : `오프라인 (${health?.channelState || 'Closed'})`}
                </span>
                <button className="btn xs danger" disabled={busy || !health?.connected} onClick={handleDisconnect}>
                  <PowerOff size={11} /> 연결 해제
                </button>
              </div>
            </div>

            <div className="infra-summary-grid-2">
              <div>
                <div className="field-label">Active Endpoint</div>
                <div className="mono" style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {health?.activeEndpoint || '-'}
                </div>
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
                <div>API 호출 시 자동 재연결</div>
              </div>
            </div>

            <div className="infra-host-grid" style={{ marginBottom: 8 }}>
              <div>
                <label className="field-label">Primary Host</label>
                <input className="input mono" value={primaryHost} onChange={(e) => setPrimaryHost(e.target.value)} />
              </div>
              <div>
                <label className="field-label">Port</label>
                <input className="input mono" value={primaryPort} onChange={(e) => setPrimaryPort(e.target.value)} />
              </div>
            </div>

            <div className="infra-host-grid" style={{ marginBottom: 8 }}>
              <div>
                <label className="field-label">Backup Host</label>
                <input className="input mono" value={backupHost} onChange={(e) => setBackupHost(e.target.value)} />
              </div>
              <div>
                <label className="field-label">Port</label>
                <input className="input mono" value={backupPort} onChange={(e) => setBackupPort(e.target.value)} />
              </div>
            </div>

            <div className="infra-fields-3">
              <div>
                <label className="field-label">Client Name</label>
                <input className="input mono" value={clientName} onChange={(e) => setClientName(e.target.value)} />
              </div>
              <div>
                <label className="field-label">Config 계정</label>
                <input className="input" value={cmUserName} onChange={(e) => setCmUserName(e.target.value)} />
              </div>
              <div>
                <label className="field-label">Config 비밀번호</label>
                <input
                  type="password"
                  className="input"
                  value={cmPassword}
                  onChange={(e) => setCmPassword(e.target.value)}
                  placeholder="변경 시에만 입력"
                />
              </div>
            </div>
          </div>

          {/* Card 2: Stat Server & CCP Configuration */}
          <div className="card">
            <div className="block-header" style={{ flexWrap: 'wrap', gap: 6 }}>
              <div className="block-title-group">
                <span className="block-accent oxe" />
                <Activity size={15} />
                <span className="block-title">Genesys Stat Server (실시간 CCP)</span>
              </div>
              <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap' }}>
                <span className={`pill ${ssHealth?.connected ? 'ok' : 'warn'}`}>
                  <span className="dot" />
                  {ssHealth?.connected
                    ? `연결됨 (${ssHealth.activeEndpoint || 'Primary'})`
                    : `미연결 (${ssHealth?.channelState || 'Closed'})`}
                </span>
                <button className="btn xs" disabled={busy} onClick={handleRefreshTopology}>
                  <RefreshCw size={11} /> 재매핑
                </button>
                <button className="btn xs primary" disabled={busy} onClick={handleStatReconnect}>
                  <PlugZap size={11} /> 재동기화
                </button>
                <button className="btn xs danger" disabled={busy || !ssHealth?.connected} onClick={handleStatDisconnect}>
                  <PowerOff size={11} /> 해제
                </button>
              </div>
            </div>

            <div className="infra-summary-grid-2">
              <div>
                <div className="field-label">Active Stat Endpoint</div>
                <div className="mono" style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {ssHealth?.activeEndpoint || '-'}
                </div>
              </div>
              <div>
                <div className="field-label">감시 센터 · 활성 상담원</div>
                <div className="mono">
                  {ssHealth?.tier1CentersCount ?? 0}센터 · {ssHealth?.tier2ActiveAgentsCount ?? 0}명
                </div>
              </div>
              <div>
                <div className="field-label">구독 성공 / 오류</div>
                <div className="mono">{ssHealth?.openedMetricsCount ?? 0} / {ssHealth?.failedMetricsCount ?? 0}</div>
              </div>
              <div>
                <div className="field-label">Verify 독립 모듈</div>
                <div className="mono">{health?.ccpVerifyEnabled ? 'ENABLED' : 'OFF (비활성)'}</div>
              </div>
            </div>

            <div className="infra-host-grid" style={{ marginBottom: 8 }}>
              <div>
                <label className="field-label">StatServer Primary Host</label>
                <input className="input mono" value={ssPrimaryHost} onChange={(e) => setSsPrimaryHost(e.target.value)} />
              </div>
              <div>
                <label className="field-label">Port</label>
                <input className="input mono" value={ssPrimaryPort} onChange={(e) => setSsPrimaryPort(e.target.value)} />
              </div>
            </div>

            <div className="infra-host-grid" style={{ marginBottom: 8 }}>
              <div>
                <label className="field-label">StatServer Backup Host</label>
                <input className="input mono" value={ssBackupHost} onChange={(e) => setSsBackupHost(e.target.value)} />
              </div>
              <div>
                <label className="field-label">Port</label>
                <input className="input mono" value={ssBackupPort} onChange={(e) => setSsBackupPort(e.target.value)} />
              </div>
            </div>

            <div className="infra-fields-4" style={{ marginBottom: 8 }}>
              <div>
                <label className="field-label">Client Name</label>
                <input className="input sm mono" value={ssClientName} onChange={(e) => setSsClientName(e.target.value)} />
              </div>
              <div>
                <label className="field-label">Tenant Name</label>
                <input className="input sm mono" value={ssTenantName} onChange={(e) => setSsTenantName(e.target.value)} />
              </div>
              <div>
                <label className="field-label">TimeProfile</label>
                <input className="input sm mono" value={ssTimeProfile} onChange={(e) => setSsTimeProfile(e.target.value)} />
              </div>
              <div>
                <label className="field-label">SLA TimeRange</label>
                <input className="input sm mono" value={ssSlaTimeRange} onChange={(e) => setSsSlaTimeRange(e.target.value)} />
              </div>
            </div>

            <div className="infra-fields-3" style={{ marginBottom: 8 }}>
              <div>
                <label className="field-label">경보 대기호(&gt;=)</label>
                <input className="input sm mono" value={warnWaitingCalls} onChange={(e) => setWarnWaitingCalls(e.target.value)} />
              </div>
              <div>
                <label className="field-label">최장대기(초 &gt;=)</label>
                <input className="input sm mono" value={warnMaxWaitSeconds} onChange={(e) => setWarnMaxWaitSeconds(e.target.value)} />
              </div>
              <div>
                <label className="field-label">SLA 목표(% &lt;)</label>
                <input className="input sm mono" value={warnSlaPercent} onChange={(e) => setWarnSlaPercent(e.target.value)} />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn xs" onClick={() => setShowMappings((v) => !v)}>
                {showMappings ? '자동 매핑 목록 숨기기' : `센터별 StatServer 매핑 보기 (${mappings.length}개)`}
              </button>
              {ssHealth?.lastError && (
                <span style={{ fontSize: 11, color: 'var(--err-fg)' }}>{ssHealth.lastError}</span>
              )}
            </div>
          </div>

          {/* Expanded Full-Width StatServer Mapping Table */}
          {showMappings && (
            <div className="card infra-span-full">
              <div className="block-header">
                <div className="block-title-group">
                  <Activity size={15} />
                  <span className="block-title">센터별 StatServer 오브젝트 자동 매핑 ({filteredMappings.length}개)</span>
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input
                    className="input sm"
                    style={{ width: 240 }}
                    value={mapFilter}
                    onChange={(e) => setMapFilter(e.target.value)}
                    placeholder="센터명, AgentGroup, RSI 검색..."
                  />
                  <button className="btn xs" onClick={() => setShowMappings(false)}>접기</button>
                </div>
              </div>
              <div className="table-wrap" style={{ maxHeight: 280 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>센터명</th>
                      <th>위치</th>
                      <th>대표 AgentGroup</th>
                      <th>상담사수</th>
                      <th>RoutePoint (RSI)</th>
                      <th>Virtual Queue</th>
                      <th>상태</th>
                      <th>조정</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMappings.map((m) => (
                      <tr key={m.customerName}>
                        <td style={{ fontWeight: 700 }}>{m.customerName}</td>
                        <td>{m.location || '-'}</td>
                        <td className="mono">{m.primaryAgentGroup || '-'}</td>
                        <td className="mono">{m.configuredAgentCount}</td>
                        <td className="mono" style={{ fontSize: 11 }}>{(m.routePoints || []).join(', ') || '-'}</td>
                        <td className="mono" style={{ fontSize: 11 }}>{(m.virtQueues || []).join(', ') || '-'}</td>
                        <td>
                          <span className={`pill ${m.overridden ? 'warn' : m.autoMatched ? 'ok' : ''}`}>
                            {m.overridden ? '수동 지정' : m.autoMatched ? '자동 매핑' : '미매핑'}
                          </span>
                        </td>
                        <td>
                          <button className="btn xs" onClick={() => openEditMapping(m)}>
                            <Edit3 size={10} /> 수정
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Card 3: OXE Server & SSH Automation */}
          <div className="card">
            <div className="block-header" style={{ flexWrap: 'wrap', gap: 6 }}>
              <div className="block-title-group">
                <span className="block-accent oxe" />
                <Terminal size={15} />
                <span className="block-title">Alcatel OXE · SSH 직접 연동</span>
                <span className={`pill ${sshEnabled && (sshUsername.trim() && (sshAuthMode === 'KEY' ? (hasSshPrivateKey || !!sshPrivateKey.trim()) : (hasSshPassword || !!sshPassword))) ? 'ok' : 'neutral'}`}>
                  {sshEnabled ? `SSH 활성 (Node ${activeNode})` : '수동 모드'}
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={sshEnabled}
                className={`prov-switch ${sshEnabled ? 'is-on' : ''}`}
                onClick={() => setSshEnabled((v) => !v)}
              >
                <span className="prov-switch-track">
                  <span className="prov-switch-thumb" />
                </span>
                <span className="prov-switch-label">{sshEnabled ? 'SSH 연동 ON' : 'SSH 연동 OFF'}</span>
              </button>
            </div>

            <div className="infra-fields-4" style={{ marginBottom: 8 }}>
              <div>
                <label className="field-label">OXE Node 번호</label>
                <input className="input mono" value={nodeNumber} onChange={(e) => setNodeNumber(e.target.value)} />
              </div>
              <div>
                <label className="field-label">Profile 내선</label>
                <input className="input mono" value={profExt} onChange={(e) => setProfExt(e.target.value)} />
              </div>
              <div>
                <label className="field-label">Profile Login</label>
                <input className="input mono" value={profLogin} onChange={(e) => setProfLogin(e.target.value)} />
              </div>
              <div>
                <label className="field-label">대량 경고 임계</label>
                <input className="input mono" value={warnThreshold} onChange={(e) => setWarnThreshold(e.target.value)} />
              </div>
            </div>

            <div className="infra-fields-4" style={{ marginBottom: 8 }}>
              <div>
                <label className="field-label">OXE Node A Host</label>
                <input className="input mono" value={sshHostA} onChange={(e) => setSshHostA(e.target.value)} />
              </div>
              <div>
                <label className="field-label">OXE Node B Host</label>
                <input className="input mono" value={sshHostB} onChange={(e) => setSshHostB(e.target.value)} />
              </div>
              <div>
                <label className="field-label">기본 실행 노드</label>
                <select className="select" value={activeNode} onChange={(e) => setActiveNode(e.target.value === 'B' ? 'B' : 'A')}>
                  <option value="A">Node A ({sshHostA || '10.62.130.34'})</option>
                  <option value="B">Node B ({sshHostB || '10.62.130.36'})</option>
                </select>
              </div>
              <div>
                <label className="field-label">SSH Port</label>
                <input className="input mono" value={sshPort} onChange={(e) => setSshPort(e.target.value)} />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 0.9fr', gap: 8, marginBottom: 8 }}>
              <div>
                <label className="field-label">OXE SSH 계정</label>
                <input
                  className="input mono"
                  placeholder="예: mtcl"
                  value={sshUsername}
                  onChange={(e) => setSshUsername(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label">인증 방식</label>
                <select
                  className="select"
                  value={sshAuthMode}
                  onChange={(e) => setSshAuthMode(e.target.value === 'KEY' ? 'KEY' : 'PASSWORD')}
                >
                  <option value="PASSWORD">비밀번호</option>
                  <option value="KEY">SSH 개인 키</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 200 }}>
                {sshAuthMode === 'PASSWORD' ? (
                  <>
                    <label className="field-label">
                      SSH 비밀번호 {hasSshPassword && <span className="pill ok" style={{ marginLeft: 4 }}>저장됨</span>}
                    </label>
                    <input
                      type="password"
                      className="input"
                      placeholder={hasSshPassword ? '저장된 비밀번호 유지 (변경 시 입력)' : 'OXE SSH 비밀번호 입력'}
                      value={sshPassword}
                      onChange={(e) => setSshPassword(e.target.value)}
                    />
                  </>
                ) : (
                  <>
                    <label className="field-label">
                      SSH 개인 키 {hasSshPrivateKey && <span className="pill ok" style={{ marginLeft: 4 }}>저장됨</span>}
                    </label>
                    <textarea
                      className="textarea mono"
                      rows={2}
                      placeholder={hasSshPrivateKey ? '저장된 개인 키 유지 (교체 시 붙여넣기)' : '-----BEGIN OPENSSH PRIVATE KEY-----'}
                      value={sshPrivateKey}
                      onChange={(e) => setSshPrivateKey(e.target.value)}
                    />
                  </>
                )}
              </div>
              <button
                type="button"
                className="btn sm oxe"
                disabled={sshTestBusy || !sshUsername.trim()}
                onClick={async () => {
                  setSshTestBusy(true);
                  setSshTestMsg(null);
                  try {
                    const res = await api.testOxeSsh({
                      targetNode: activeNode,
                      host: activeNode === 'B' ? sshHostB.trim() : sshHostA.trim(),
                      sshPort: parseInt(sshPort, 10) || 22,
                      sshUsername: sshUsername.trim(),
                      sshAuthMode,
                      sshPassword: sshPassword || undefined,
                      sshPrivateKey: sshPrivateKey.trim() || undefined,
                    });
                    if (res.ok) {
                      setSshTestMsg({ ok: true, text: `Node ${activeNode} (${res.host}:${res.port}) 연결 성공 (${res.elapsedSeconds}초) · ${res.output}` });
                      notify('OXE SSH 연결 테스트 성공', 'ok');
                    } else {
                      setSshTestMsg({ ok: false, text: `연결 실패 (${res.host}:${res.port}): ${res.error || res.output}` });
                      notify('OXE SSH 연결 테스트 실패', 'err');
                    }
                  } catch (e: any) {
                    setSshTestMsg({ ok: false, text: e.message });
                    notify(e.message, 'err');
                  } finally {
                    setSshTestBusy(false);
                  }
                }}
              >
                <PlugZap size={13} /> {sshTestBusy ? '테스트 중...' : `Node ${activeNode} 연결 테스트`}
              </button>
            </div>

            {sshTestMsg && (
              <div
                className="console-box"
                style={{
                  marginTop: 10,
                  maxHeight: 90,
                  borderColor: sshTestMsg.ok ? 'var(--ok-border)' : 'var(--err-border)',
                  background: sshTestMsg.ok ? 'var(--ok-bg)' : 'var(--err-bg)',
                  color: sshTestMsg.ok ? 'var(--ok-fg)' : 'var(--err-fg)',
                }}
              >
                {sshTestMsg.text}
              </div>
            )}
          </div>

          {/* Card 4: Future External Connectors (AP / Recording DB) */}
          <div className="card">
            <div className="block-header">
              <div className="block-title-group">
                <Database size={15} />
                <span className="block-title">확장 인프라 · 외부 DB 커넥터 (AP · 녹취)</span>
                <span className="chip">{connectors.length}개 슬롯</span>
              </div>
            </div>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 10 }}>
              향후 AP DB 및 녹취 DB 등 추가 인프라 커넥터가 이 2열 영역에 순차 확장됩니다.
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {connectors.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>등록된 외부 커넥터 정보를 불러오는 중...</div>
              ) : (
                connectors.map((c) => (
                  <div
                    key={c.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                      padding: '10px 12px',
                      borderRadius: 7,
                      border: '1px solid var(--border)',
                      background: 'var(--surface-alt)',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 12.5 }}>{c.label}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>{c.detail}</div>
                    </div>
                    <span className={`pill ${c.status === 'CONNECTED' ? 'ok' : 'neutral'}`} style={{ flexShrink: 0 }}>
                      <span className="dot" />
                      {c.status === 'CONNECTED' ? '연결됨' : '연동 예정'}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Center Mapping Override Modal */}
      {editMap && (
        <div className="modal-backdrop" onClick={() => setEditMap(null)}>
          <div className="modal-card" style={{ width: 580 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span style={{ fontWeight: 700 }}>'{editMap.customerName}' 감시 대상 오버라이드</span>
              <button className="btn xs" onClick={() => setEditMap(null)}>닫기</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div>
                <label className="field-label">대표 AgentGroup (상태 · 인원 집계용)</label>
                <input className="input sm" value={ovPrimaryAg} onChange={(e) => setOvPrimaryAg(e.target.value)} />
              </div>
              <div>
                <label className="field-label">포함 AgentGroups (쉼표 구분, 상담원 Tier 2 목록용)</label>
                <input className="input sm" value={ovAgs} onChange={(e) => setOvAgs(e.target.value)} />
              </div>
              <div>
                <label className="field-label">RoutePoints (예: 60501@TServerAlcatel, 60502@TServerAlcatel)</label>
                <input className="input sm mono" value={ovRps} onChange={(e) => setOvRps(e.target.value)} />
              </div>
              <div>
                <label className="field-label">Virtual Queues (예: VQ-GS-상담연결-본부@TServerAlcatel)</label>
                <input className="input sm mono" value={ovVqs} onChange={(e) => setOvVqs(e.target.value)} />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn sm primary" disabled={busy} onClick={saveOverride}>저장 후 재구독</button>
              <button className="btn sm" onClick={() => setEditMap(null)}>취소</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

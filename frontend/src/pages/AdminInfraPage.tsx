import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ChevronRight,
  Database,
  Edit3,
  GitCompare,
  Lock,
  Mic,
  PlugZap,
  Plus,
  PowerOff,
  Radio,
  RefreshCw,
  Save,
  Search,
  Server,
  Terminal,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import {
  ApOverrideDto,
  CenterMappingDto,
  ExternalResourceConnectorDto,
  HealthResponse,
  PortalSettingsResponse,
} from '../types/portal';

type InfraModalType = 'genesys' | 'statserver' | 'topology' | 'oxe' | 'recsee' | 'recseeDb' | 'stt' | 'ap' | 'connector' | null;

interface AdminInfraProps {
  onBack?: () => void;
  onOpenApAdmin?: () => void;
}

export const AdminInfraPage: React.FC<AdminInfraProps> = ({ onBack, onOpenApAdmin }) => {
  const { user } = useAuth();
  const { notify } = useToast();

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [mappings, setMappings] = useState<CenterMappingDto[]>([]);
  const [connectors, setConnectors] = useState<ExternalResourceConnectorDto[]>([]);

  const [activeModal, setActiveModal] = useState<InfraModalType>(null);
  const [selectedConnector, setSelectedConnector] = useState<ExternalResourceConnectorDto | null>(null);

  // Topology modal search & sub-modal override
  const [mapFilter, setMapFilter] = useState('');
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

  // Recsee web connector
  const [recseeEnabled, setRecseeEnabled] = useState(true);
  const [recseeBaseUrl, setRecseeBaseUrl] = useState('https://10.62.130.219/recsee3p');
  const [recseeUsername, setRecseeUsername] = useState('');
  const [recseePassword, setRecseePassword] = useState('');
  const [hasRecseePassword, setHasRecseePassword] = useState(false);
  const [recseeTrustSsl, setRecseeTrustSsl] = useState(true);
  const [recseeTestBusy, setRecseeTestBusy] = useState(false);
  const [recseeTestMsg, setRecseeTestMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Recsee PostgreSQL Read-Only DB connector
  const [recseeDbEnabled, setRecseeDbEnabled] = useState(true);
  const [recseeDbHost, setRecseeDbHost] = useState('10.62.130.219');
  const [recseeDbPort, setRecseeDbPort] = useState('5432');
  const [recseeDbName, setRecseeDbName] = useState('recsee3p');
  const [recseeDbUsername, setRecseeDbUsername] = useState('postgres');
  const [recseeDbPassword, setRecseeDbPassword] = useState('');
  const [hasRecseeDbPassword, setHasRecseeDbPassword] = useState(false);
  const [recseeDbTimeoutMs, setRecseeDbTimeoutMs] = useState('15000');
  const [recseeDbTestBusy, setRecseeDbTestBusy] = useState(false);
  const [recseeDbTestMsg, setRecseeDbTestMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Voistore STT web connector
  const [sttEnabled, setSttEnabled] = useState(true);
  const [sttBaseUrl, setSttBaseUrl] = useState('https://voistore.lbucess.com:8443');
  const [sttUsername, setSttUsername] = useState('');
  const [sttPassword, setSttPassword] = useState('');
  const [hasSttPassword, setHasSttPassword] = useState(false);
  const [sttDefaultRecId, setSttDefaultRecId] = useState('210101');
  const [sttDefaultTrigger, setSttDefaultTrigger] = useState('265');
  const [sttDefaultExtIp, setSttDefaultExtIp] = useState('0.0.0.0');
  const [sttDefaultAuthType, setSttDefaultAuthType] = useState('1000');
  const [sttDefaultUserPw, setSttDefaultUserPw] = useState('ucess1!');
  const [sttForceDup, setSttForceDup] = useState(true);
  const [sttTrustSsl, setSttTrustSsl] = useState(true);
  const [sttTestBusy, setSttTestBusy] = useState(false);
  const [sttTestMsg, setSttTestMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // LBUcess Omni AP global + per-center override settings
  const [apEnabled, setApEnabled] = useState(true);
  const [apDefaultUsername, setApDefaultUsername] = useState('UP001');
  const [apDefaultPassword, setApDefaultPassword] = useState('');
  const [apSecondaryPassword, setApSecondaryPassword] = useState('');
  const [hasApDefaultPw, setHasApDefaultPw] = useState(false);
  const [hasApSecondaryPw, setHasApSecondaryPw] = useState(false);
  const [apAutoRotate, setApAutoRotate] = useState(true);
  const [apTrustSsl, setApTrustSsl] = useState(true);
  const [apDnFallback, setApDnFallback] = useState('00000');
  const [apRotatedCount, setApRotatedCount] = useState(0);
  const [apOverrides, setApOverrides] = useState<ApOverrideDto[]>([]);
  const [apTestUrl, setApTestUrl] = useState('https://gsnws-ap.lbucess.com');
  const [apTestCustomer, setApTestCustomer] = useState('');
  const [apTestBusy, setApTestBusy] = useState(false);
  const [apTestMsg, setApTestMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [h, s, topo, rc]: [
        HealthResponse,
        PortalSettingsResponse,
        CenterMappingDto[],
        { connectors: ExternalResourceConnectorDto[] },
      ] = await Promise.all([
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
      if (s.recsee) {
        setRecseeEnabled(s.recsee.enabled !== false);
        setRecseeBaseUrl(s.recsee.baseUrl || 'https://10.62.130.219/recsee3p');
        setRecseeUsername(s.recsee.username || '');
        setHasRecseePassword(Boolean(s.recsee.hasPassword));
        setRecseeTrustSsl(s.recsee.trustSelfSigned !== false);
      }
      if (s.recseeDb) {
        setRecseeDbEnabled(s.recseeDb.enabled !== false);
        setRecseeDbHost(s.recseeDb.host || '10.62.130.219');
        setRecseeDbPort(String(s.recseeDb.port || 5432));
        setRecseeDbName(s.recseeDb.database || 'recsee3p');
        setRecseeDbUsername(s.recseeDb.username || 'postgres');
        setHasRecseeDbPassword(Boolean(s.recseeDb.hasPassword));
        setRecseeDbTimeoutMs(String(s.recseeDb.statementTimeoutMs || 15000));
      }
      if (s.stt) {
        setSttEnabled(s.stt.enabled !== false);
        setSttBaseUrl(s.stt.baseUrl || 'https://voistore.lbucess.com:8443');
        setSttUsername(s.stt.username || '');
        setHasSttPassword(Boolean(s.stt.hasPassword));
        setSttDefaultRecId(s.stt.defaultRecId || '210101');
        setSttDefaultTrigger(s.stt.defaultTrigger || '265');
        setSttDefaultExtIp(s.stt.defaultExtIp || '0.0.0.0');
        setSttDefaultAuthType(s.stt.defaultAuthType || '1000');
        setSttDefaultUserPw(s.stt.defaultUserPw || 'ucess1!');
        setSttForceDup(s.stt.forceDuplicateLogin !== false);
        setSttTrustSsl(s.stt.trustSelfSigned !== false);
      }
      if (s.ap) {
        setApEnabled(s.ap.enabled !== false);
        setApDefaultUsername(s.ap.defaultUsername || 'UP001');
        setHasApDefaultPw(Boolean(s.ap.hasDefaultPassword));
        setHasApSecondaryPw(Boolean(s.ap.hasSecondaryPassword));
        setApAutoRotate(s.ap.autoRotatePassword !== false);
        setApTrustSsl(s.ap.trustSelfSigned !== false);
        setApDnFallback(s.ap.defaultDnFallback || '00000');
        setApRotatedCount(s.ap.rotatedCount || 0);
        setApOverrides(Array.isArray(s.ap.overrides) ? s.ap.overrides : []);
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

  const closeModal = () => {
    if (busy || sshTestBusy || recseeTestBusy || recseeDbTestBusy || sttTestBusy || apTestBusy) return;
    setActiveModal(null);
    setSelectedConnector(null);
    setSshTestMsg(null);
    setRecseeTestMsg(null);
    setRecseeDbTestMsg(null);
    setSttTestMsg(null);
    setApTestMsg(null);
  };

  const genesysPayload = () => {
    const p: Record<string, unknown> = {
      primaryHost: primaryHost.trim(),
      primaryPort: parseInt(primaryPort, 10) || 2020,
      backupHost: backupHost.trim(),
      backupPort: parseInt(backupPort, 10) || 2020,
      clientName: clientName.trim() || 'default',
      userName: cmUserName.trim() || 'default',
    };
    if (cmPassword) p.password = cmPassword;
    return p;
  };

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

  const handleSaveGenesys = async (reconnectAfter: boolean) => {
    setBusy(true);
    try {
      const payload = genesysPayload();
      await api.updateSettings({ genesys: payload as any });
      setCmPassword('');
      if (reconnectAfter) {
        const res = await api.connect(payload as any);
        notify(res.message || 'Config Server 재연결 완료', res.connected ? 'ok' : 'warn');
      } else {
        notify('Genesys Config Server 설정이 저장되었습니다.', 'ok');
      }
      setHealth(await api.health());
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnectConfig = async () => {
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

  const handleSaveStatServer = async (reconnectAfter: boolean) => {
    setBusy(true);
    try {
      const ss = statServerPayload();
      await api.updateSettings({ statServer: ss });
      if (reconnectAfter) {
        await api.connectStatServer(ss);
        const [h, topo] = await Promise.all([api.health(), api.getCcpTopology()]);
        setHealth(h);
        setMappings(topo);
        notify('Stat Server 연결 및 Tier 1 구독이 재동기화되었습니다.', 'ok');
      } else {
        setHealth(await api.health());
        notify('Stat Server 설정이 저장되었습니다.', 'ok');
      }
    } catch (e: any) {
      notify(`Stat Server 처리 실패: ${e.message}`, 'err');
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

  const handleSaveOxe = async () => {
    setBusy(true);
    try {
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
        oxe: oxePayload as any,
        ui: {
          defaultTheme: 'antigravity-light',
          bulkWarnThreshold: parseInt(warnThreshold, 10) || 50,
        },
      });
      setSshPassword('');
      setSshPrivateKey('');
      if (saved.oxe) {
        setHasSshPassword(Boolean(saved.oxe.hasSshPassword));
        setHasSshPrivateKey(Boolean(saved.oxe.hasSshPrivateKey));
      }
      notify('Alcatel OXE · SSH 설정이 저장되었습니다.', 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRecsee = async () => {
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        enabled: recseeEnabled,
        baseUrl: recseeBaseUrl.trim(),
        username: recseeUsername.trim(),
        trustSelfSigned: recseeTrustSsl,
      };
      if (recseePassword) payload.password = recseePassword;
      const saved = await api.updateSettings({ recsee: payload as any });
      setRecseePassword('');
      if (saved.recsee) {
        setHasRecseePassword(Boolean(saved.recsee.hasPassword));
      }
      await loadAll();
      notify('Recsee 녹취 서버 설정이 저장되었습니다.', 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRecseeDb = async () => {
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        enabled: recseeDbEnabled,
        host: recseeDbHost.trim(),
        port: parseInt(recseeDbPort, 10) || 5432,
        database: recseeDbName.trim() || 'recsee3p',
        username: recseeDbUsername.trim() || 'postgres',
        statementTimeoutMs: parseInt(recseeDbTimeoutMs, 10) || 15000,
      };
      if (recseeDbPassword) payload.password = recseeDbPassword;
      const saved = await api.updateSettings({ recseeDb: payload as any });
      setRecseeDbPassword('');
      if (saved.recseeDb) {
        setHasRecseeDbPassword(Boolean(saved.recseeDb.hasPassword));
      }
      await loadAll();
      notify('Recsee 녹취 DB 설정이 저장되었습니다.', 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleTestRecseeDb = async () => {
    setRecseeDbTestBusy(true);
    setRecseeDbTestMsg(null);
    try {
      const res = await api.testRecseeDb({
        host: recseeDbHost.trim(),
        port: parseInt(recseeDbPort, 10) || 5432,
        database: recseeDbName.trim() || 'recsee3p',
        username: recseeDbUsername.trim() || 'postgres',
        password: recseeDbPassword || undefined,
        statementTimeoutMs: parseInt(recseeDbTimeoutMs, 10) || 15000,
      });
      if (res.ok) {
        setRecseeDbTestMsg({ ok: true, text: `${res.summary} (${res.elapsedSeconds}s)` });
      } else {
        setRecseeDbTestMsg({ ok: false, text: res.error || 'Recsee DB 연결 실패' });
      }
    } catch (e: any) {
      setRecseeDbTestMsg({ ok: false, text: e.message });
    } finally {
      setRecseeDbTestBusy(false);
    }
  };

  const handleSaveStt = async () => {
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        enabled: sttEnabled,
        baseUrl: sttBaseUrl.trim(),
        username: sttUsername.trim(),
        defaultRecId: sttDefaultRecId.trim() || '210101',
        defaultTrigger: sttDefaultTrigger.trim() || '265',
        defaultExtIp: sttDefaultExtIp.trim() || '0.0.0.0',
        defaultAuthType: sttDefaultAuthType.trim() || '1000',
        defaultUserPw: sttDefaultUserPw.trim() || 'ucess1!',
        forceDuplicateLogin: sttForceDup,
        trustSelfSigned: sttTrustSsl,
      };
      if (sttPassword) payload.password = sttPassword;
      const saved = await api.updateSettings({ stt: payload as any });
      setSttPassword('');
      if (saved.stt) {
        setHasSttPassword(Boolean(saved.stt.hasPassword));
      }
      await loadAll();
      notify('Voistore STT 서버 설정이 저장되었습니다.', 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAp = async () => {
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        enabled: apEnabled,
        defaultUsername: apDefaultUsername.trim() || 'UP001',
        autoRotatePassword: apAutoRotate,
        trustSelfSigned: apTrustSsl,
        defaultDnFallback: apDnFallback.trim() || '00000',
        overrides: apOverrides.map((ov) => ({
          customerName: ov.customerName.trim(),
          enabled: ov.enabled !== false,
          overrideApUrl: ov.overrideApUrl.trim(),
          username: ov.username.trim(),
          ...(ov.password ? { password: ov.password } : {}),
          ...(ov.clearPassword ? { clearPassword: true } : {}),
          notes: ov.notes.trim(),
        })),
      };
      if (apDefaultPassword) payload.defaultPassword = apDefaultPassword;
      if (apSecondaryPassword) payload.secondaryPassword = apSecondaryPassword;
      const saved = await api.updateSettings({ ap: payload as any });
      setApDefaultPassword('');
      setApSecondaryPassword('');
      if (saved.ap) {
        setHasApDefaultPw(Boolean(saved.ap.hasDefaultPassword));
        setHasApSecondaryPw(Boolean(saved.ap.hasSecondaryPassword));
        setApRotatedCount(saved.ap.rotatedCount || 0);
        setApOverrides(Array.isArray(saved.ap.overrides) ? saved.ap.overrides : []);
      }
      await loadAll();
      notify('AP (LBUcess Omni) 연동 설정이 저장되었습니다.', 'ok');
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
  const sshConfigured = Boolean(
    sshEnabled &&
      sshUsername.trim() &&
      (sshAuthMode === 'KEY' ? hasSshPrivateKey || sshPrivateKey.trim() : hasSshPassword || sshPassword)
  );

  const topologyStats = useMemo(() => {
    let auto = 0;
    let overridden = 0;
    mappings.forEach((m) => {
      if (m.overridden) overridden++;
      else if (m.autoMatched) auto++;
    });
    return { total: mappings.length, auto, overridden };
  }, [mappings]);

  const filteredMappings = useMemo(() => {
    const q = mapFilter.trim().toLowerCase();
    if (!q) return mappings;
    return mappings.filter(
      (m) =>
        m.customerName.toLowerCase().includes(q) ||
        m.primaryAgentGroup.toLowerCase().includes(q) ||
        (m.routePoints || []).join(',').toLowerCase().includes(q)
    );
  }, [mappings, mapFilter]);

  if (user?.role !== 'ADMIN') {
    return (
      <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>
        <Lock size={28} style={{ marginBottom: 8 }} />
        <div>관리자(ADMIN) 전용 페이지입니다.</div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div className="sub-header">
        <div className="block-title-group">
          {onBack && (
            <button type="button" className="btn xs" onClick={onBack}>
              <ArrowLeft size={12} /> 포탈 관리
            </button>
          )}
          <span className="block-title">연결 관리</span>
          <span className="chip">ADMIN 전용</span>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn sm" disabled={loading || busy} onClick={loadAll}>
            <RefreshCw size={12} className={loading ? 'spin' : undefined} /> 상태 새로고침
          </button>
        </div>
      </div>

      {/* Card Gallery Overview (Click any item to configure in popup) */}
      <div className="portal-page-viewport is-scroll">
        <div className="infra-gallery-grid">
          {/* Card 1: Genesys Config Server */}
          <div
            role="button"
            tabIndex={0}
            className="infra-entity-card"
            onClick={() => setActiveModal('genesys')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setActiveModal('genesys');
              }
            }}
          >
            <div className="infra-card-head">
              <div className="infra-card-icon">
                <Server size={18} />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="infra-card-title">Genesys Config Server</div>
                <div className="infra-card-sub mono">{primaryHost}:{primaryPort}</div>
              </div>
              <span className={`pill ${health?.connected ? 'ok' : 'warn'}`}>
                <span className="dot" />
                {health?.connected ? '연결됨' : health?.channelState || '오프라인'}
              </span>
            </div>

            <div className="infra-card-specs">
              <div className="infra-spec-row">
                <span className="k">Active Endpoint</span>
                <span className="v mono">{health?.activeEndpoint || '-'}</span>
              </div>
              <div className="infra-spec-row">
                <span className="k">Switch / DBID</span>
                <span className="v mono">{switchName} (#{health?.switchDbid || 101})</span>
              </div>
              <div className="infra-spec-row">
                <span className="k">Backup · 인코딩</span>
                <span className="v mono">{backupHost}:{backupPort} · {encoding}</span>
              </div>
            </div>

            <div className="infra-card-foot">
              <span className="mono">계정: {cmUserName}</span>
              <span className="infra-card-action">
                설정 · 연결 관리 <ChevronRight size={13} />
              </span>
            </div>
          </div>

          {/* Card 2: Genesys Stat Server */}
          <div
            role="button"
            tabIndex={0}
            className="infra-entity-card"
            onClick={() => setActiveModal('statserver')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setActiveModal('statserver');
              }
            }}
          >
            <div className="infra-card-head">
              <div className="infra-card-icon is-oxe">
                <Activity size={18} />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="infra-card-title">Genesys Stat Server (실시간 모니터링)</div>
                <div className="infra-card-sub mono">{ssPrimaryHost}:{ssPrimaryPort}</div>
              </div>
              <span className={`pill ${ssHealth?.connected ? 'ok' : 'warn'}`}>
                <span className="dot" />
                {ssHealth?.connected ? '연결됨' : ssHealth?.channelState || '미연결'}
              </span>
            </div>

            <div className="infra-card-specs">
              <div className="infra-spec-row">
                <span className="k">Active Endpoint</span>
                <span className="v mono">{ssHealth?.activeEndpoint || '-'}</span>
              </div>
              <div className="infra-spec-row">
                <span className="k">감시 · 메트릭</span>
                <span className="v mono">
                  {ssHealth?.tier1CentersCount ?? 0}센터 · 성공 {ssHealth?.openedMetricsCount ?? 0}
                </span>
              </div>
              <div className="infra-spec-row">
                <span className="k">경보 임계값</span>
                <span className="v mono">
                  대기 {warnWaitingCalls} · {warnMaxWaitSeconds}s · SLA &lt; {warnSlaPercent}%
                </span>
              </div>
            </div>

            <div className="infra-card-foot">
              <span>Tenant: {ssTenantName}</span>
              <span className="infra-card-action is-oxe">
                설정 · 재동기화 <ChevronRight size={13} />
              </span>
            </div>
          </div>

          {/* Card 3: CCP 센터별 감시 매핑 */}
          <div
            role="button"
            tabIndex={0}
            className="infra-entity-card"
            onClick={() => setActiveModal('topology')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setActiveModal('topology');
              }
            }}
          >
            <div className="infra-card-head">
              <div className="infra-card-icon is-oxe">
                <GitCompare size={18} />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="infra-card-title">CCP 센터별 감시 매핑</div>
                <div className="infra-card-sub">StatServer 오브젝트 자동 · 수동 매핑</div>
              </div>
              <span className="pill neutral">{topologyStats.total}개 센터</span>
            </div>

            <div className="infra-card-specs">
              <div className="infra-spec-row">
                <span className="k">자동 매핑</span>
                <span className="v mono">{topologyStats.auto}개</span>
              </div>
              <div className="infra-spec-row">
                <span className="k">수동 오버라이드</span>
                <span className="v mono">{topologyStats.overridden}개</span>
              </div>
              <div className="infra-spec-row">
                <span className="k">비교 검증 모듈</span>
                <span className="v mono">{health?.ccpVerifyEnabled ? 'ENABLED' : 'OFF'}</span>
              </div>
            </div>

            <div className="infra-card-foot">
              <span>AgentGroup · RSI · VQ 매핑</span>
              <span className="infra-card-action is-oxe">
                매핑 조회 · 수정 <ChevronRight size={13} />
              </span>
            </div>
          </div>

          {/* Card 4: Alcatel OXE · SSH 직접 연동 */}
          <div
            role="button"
            tabIndex={0}
            className="infra-entity-card"
            onClick={() => setActiveModal('oxe')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setActiveModal('oxe');
              }
            }}
          >
            <div className="infra-card-head">
              <div className="infra-card-icon is-oxe">
                <Terminal size={18} />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="infra-card-title">Alcatel OXE · SSH 직접 연동</div>
                <div className="infra-card-sub mono">
                  Node A {sshHostA} / Node B {sshHostB}
                </div>
              </div>
              <span className={`pill ${sshConfigured ? 'ok' : 'neutral'}`}>
                <span className="dot" />
                {sshEnabled ? `SSH 활성 (Node ${activeNode})` : '수동 모드'}
              </span>
            </div>

            <div className="infra-card-specs">
              <div className="infra-spec-row">
                <span className="k">SSH 계정 · 포트</span>
                <span className="v mono">
                  {sshUsername || '(미설정)'} · :{sshPort} ({sshAuthMode})
                </span>
              </div>
              <div className="infra-spec-row">
                <span className="k">OXE Node · Profile</span>
                <span className="v mono">
                  Node {nodeNumber} · 내선 {profExt} · Login {profLogin}
                </span>
              </div>
              <div className="infra-spec-row">
                <span className="k">대량 경고 임계</span>
                <span className="v mono">{warnThreshold}건</span>
              </div>
            </div>

            <div className="infra-card-foot">
              <span>기본 실행: Node {activeNode}</span>
              <span className="infra-card-action is-oxe">
                설정 · 연결 테스트 <ChevronRight size={13} />
              </span>
            </div>
          </div>

          {/* Card 5: Recsee 녹취 서버 연동 */}
          <div
            role="button"
            tabIndex={0}
            className="infra-entity-card"
            onClick={() => setActiveModal('recsee')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setActiveModal('recsee');
              }
            }}
          >
            <div className="infra-card-head">
              <div className="infra-card-icon is-ok">
                <Mic size={18} />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="infra-card-title">녹취 · Recsee 3P</div>
                <div className="infra-card-sub mono">{recseeBaseUrl}</div>
              </div>
              <span className={`pill ${recseeEnabled && recseeUsername && (hasRecseePassword || recseePassword) ? 'ok' : 'warn'}`}>
                <span className="dot" />
                {recseeEnabled && recseeUsername && (hasRecseePassword || recseePassword) ? '연결 구성됨' : '계정 미설정'}
              </span>
            </div>

            <div className="infra-card-specs">
              <div className="infra-spec-row">
                <span className="k">관리 계정</span>
                <span className="v mono">
                  {recseeUsername || '(미설정)'} · {hasRecseePassword ? 'PW 저장됨' : 'PW 없음'}
                </span>
              </div>
              <div className="infra-spec-row">
                <span className="k">등록 방식</span>
                <span className="v mono">Web API (메인 + _dual 동시)</span>
              </div>
            </div>

            <div className="infra-card-foot">
              <span>{recseeEnabled ? '연동 활성' : '비활성'}</span>
              <span className="infra-card-action is-ok">
                설정 · 연결 테스트 <ChevronRight size={13} />
              </span>
            </div>
          </div>

          {/* Card 5B: Recsee DB (PostgreSQL 읽기 전용) */}
          <div
            role="button"
            tabIndex={0}
            className="infra-entity-card"
            onClick={() => setActiveModal('recseeDb')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setActiveModal('recseeDb');
              }
            }}
          >
            <div className="infra-card-head">
              <div className="infra-card-icon is-ok">
                <Database size={18} />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="infra-card-title">녹취 DB · Recsee PostgreSQL</div>
                <div className="infra-card-sub mono">{recseeDbHost}:{recseeDbPort}/{recseeDbName}</div>
              </div>
              <span className={`pill ${recseeDbEnabled && recseeDbUsername && (hasRecseeDbPassword || recseeDbPassword) ? 'ok' : 'warn'}`}>
                <span className="dot" />
                {recseeDbEnabled && recseeDbUsername && (hasRecseeDbPassword || recseeDbPassword) ? '연결 구성됨' : 'PW 미설정'}
              </span>
            </div>

            <div className="infra-card-specs">
              <div className="infra-spec-row">
                <span className="k">읽기 계정</span>
                <span className="v mono">
                  {recseeDbUsername || '(미설정)'} · {hasRecseeDbPassword ? 'PW 저장됨' : 'PW 없음'}
                </span>
              </div>
              <div className="infra-spec-row">
                <span className="k">용도 · 안전장치</span>
                <span className="v mono">미사용 일수 집계 (READ ONLY)</span>
              </div>
            </div>

            <div className="infra-card-foot">
              <span>{recseeDbEnabled ? '수집 활성' : '비활성'}</span>
              <span className="infra-card-action is-ok">
                설정 · 연결 테스트 <ChevronRight size={13} />
              </span>
            </div>
          </div>

          {/* Card 6: Voistore STT 서버 연동 */}
          <div
            role="button"
            tabIndex={0}
            className="infra-entity-card"
            onClick={() => setActiveModal('stt')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setActiveModal('stt');
              }
            }}
          >
            <div className="infra-card-head">
              <div className="infra-card-icon is-oxe">
                <Radio size={18} />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="infra-card-title">STT · Voistore Web</div>
                <div className="infra-card-sub mono">{sttBaseUrl}</div>
              </div>
              <span className={`pill ${sttEnabled && sttUsername && (hasSttPassword || sttPassword) ? 'ok' : 'warn'}`}>
                <span className="dot" />
                {sttEnabled && sttUsername && (hasSttPassword || sttPassword) ? '연결 구성됨' : '계정 미설정'}
              </span>
            </div>

            <div className="infra-card-specs">
              <div className="infra-spec-row">
                <span className="k">관리 계정</span>
                <span className="v mono">
                  {sttUsername || '(미설정)'} · {hasSttPassword ? 'PW 저장됨' : 'PW 없음'}
                </span>
              </div>
              <div className="infra-spec-row">
                <span className="k">기본 Recorder · Trigger</span>
                <span className="v mono">
                  {sttDefaultRecId} · Trigger {sttDefaultTrigger} · 권한 {sttDefaultAuthType}
                </span>
              </div>
            </div>

            <div className="infra-card-foot">
              <span>{sttEnabled ? '연동 활성' : '비활성'}</span>
              <span className="infra-card-action is-oxe">
                설정 · 연결 테스트 <ChevronRight size={13} />
              </span>
            </div>
          </div>

          {/* Card 7: LBUcess Omni AP 연동 */}
          <div
            role="button"
            tabIndex={0}
            className="infra-entity-card"
            onClick={() => (onOpenApAdmin ? onOpenApAdmin() : setActiveModal('ap'))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                if (onOpenApAdmin) onOpenApAdmin();
                else setActiveModal('ap');
              }
            }}
          >
            <div className="infra-card-head">
              <div className="infra-card-icon is-ok">
                <Users size={18} />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="infra-card-title">업무 AP · LBUcess Omni</div>
                <div className="infra-card-sub mono">AP 등록 · 다중 센터 매핑 · 공통 인증</div>
              </div>
              <span className={`pill ${apEnabled && apDefaultUsername && (hasApDefaultPw || apDefaultPassword) ? 'ok' : 'warn'}`}>
                <span className="dot" />
                {apEnabled && apDefaultUsername && (hasApDefaultPw || apDefaultPassword) ? '연결 구성됨' : '계정 미설정'}
              </span>
            </div>

            <div className="infra-card-specs">
              <div className="infra-spec-row">
                <span className="k">기본 계정</span>
                <span className="v mono">
                  {apDefaultUsername || 'UP001'} · {hasApDefaultPw ? 'PW 저장됨' : 'PW 없음'}
                  {apAutoRotate ? ' (만료 자동회전)' : ''}
                </span>
              </div>
              <div className="infra-spec-row">
                <span className="k">예외/회전 현황</span>
                <span className="v mono">
                  예외 {apOverrides.length}건 · 캐시 비번 {apRotatedCount}개 AP
                </span>
              </div>
            </div>

            <div className="infra-card-foot">
              <span>{apEnabled ? '연동 활성' : '비활성'}</span>
              <span className="infra-card-action is-ok">
                AP 등록 · 관리 열기 <ChevronRight size={13} />
              </span>
            </div>
          </div>

          {/* Card 8+: Other Resource Connectors */}
          {connectors
            .filter((c) => c.id !== 'rec-db')
            .map((c) => (
            <div
              key={c.id}
              role="button"
              tabIndex={0}
              className="infra-entity-card"
              onClick={() => {
                setSelectedConnector(c);
                setActiveModal('connector');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSelectedConnector(c);
                  setActiveModal('connector');
                }
              }}
            >
              <div className="infra-card-head">
                <div className="infra-card-icon is-muted">
                  <Database size={18} />
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="infra-card-title">{c.label}</div>
                  <div className="infra-card-sub mono">{c.id}</div>
                </div>
                <span className={`pill ${c.status === 'CONNECTED' ? 'ok' : 'neutral'}`}>
                  <span className="dot" />
                  {c.status === 'CONNECTED' ? '연결됨' : '연동 예정'}
                </span>
              </div>

              <div className="infra-card-specs">
                <div style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5 }}>{c.detail}</div>
              </div>

              <div className="infra-card-foot">
                <span>{c.configurable ? '외부 DB 연동 슬롯' : '로컬 PostgreSQL 기본'}</span>
                <span className="infra-card-action">
                  상세 · 설정 <ChevronRight size={13} />
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Modal 1: Genesys Config Server Settings */}
      {activeModal === 'genesys' && (
        <div className="modal-backdrop" onClick={closeModal}>
          <div className="modal-card" style={{ width: 620, maxWidth: 'calc(100vw - 32px)' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Server size={16} style={{ color: 'var(--primary)' }} />
                <span style={{ fontWeight: 700, fontSize: 14 }}>Genesys Config Server 설정</span>
                <span className={`pill ${health?.connected ? 'ok' : 'warn'}`}>
                  <span className="dot" />
                  {health?.connected
                    ? `연결됨 (${health.activeEndpoint || 'Primary'})`
                    : `오프라인 (${health?.channelState || 'Closed'})`}
                </span>
              </div>
              <button type="button" className="btn xs" disabled={busy} onClick={closeModal}>
                <X size={12} /> 닫기
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="infra-summary-grid-2" style={{ marginBottom: 0 }}>
                <div>
                  <div className="field-label">Active Endpoint</div>
                  <div className="mono" style={{ fontWeight: 700 }}>{health?.activeEndpoint || '-'}</div>
                </div>
                <div>
                  <div className="field-label">Switch / DBID · Encoding</div>
                  <div className="mono">{switchName} (#{health?.switchDbid || 101}) · {encoding}</div>
                </div>
              </div>

              <div className="infra-host-grid">
                <div>
                  <label className="field-label">Primary Host</label>
                  <input className="input mono" value={primaryHost} onChange={(e) => setPrimaryHost(e.target.value)} />
                </div>
                <div>
                  <label className="field-label">Port</label>
                  <input className="input mono" value={primaryPort} onChange={(e) => setPrimaryPort(e.target.value)} />
                </div>
              </div>

              <div className="infra-host-grid">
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

            <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
              <button
                type="button"
                className="btn sm danger"
                disabled={busy || !health?.connected}
                onClick={handleDisconnectConfig}
              >
                <PowerOff size={12} /> 연결 해제
              </button>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn sm" disabled={busy} onClick={() => handleSaveGenesys(false)}>
                  <Save size={12} /> 저장
                </button>
                <button type="button" className="btn sm primary" disabled={busy} onClick={() => handleSaveGenesys(true)}>
                  <PlugZap size={12} /> 저장 후 재연결
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal 2: Genesys Stat Server Settings */}
      {activeModal === 'statserver' && (
        <div className="modal-backdrop" onClick={closeModal}>
          <div className="modal-card" style={{ width: 680, maxWidth: 'calc(100vw - 32px)' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Activity size={16} style={{ color: 'var(--oxe)' }} />
                <span style={{ fontWeight: 700, fontSize: 14 }}>Genesys Stat Server (실시간 모니터링) 설정</span>
                <span className={`pill ${ssHealth?.connected ? 'ok' : 'warn'}`}>
                  <span className="dot" />
                  {ssHealth?.connected
                    ? `연결됨 (${ssHealth.activeEndpoint || 'Primary'})`
                    : `미연결 (${ssHealth?.channelState || 'Closed'})`}
                </span>
              </div>
              <button type="button" className="btn xs" disabled={busy} onClick={closeModal}>
                <X size={12} /> 닫기
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="infra-summary-grid-2" style={{ marginBottom: 0 }}>
                <div>
                  <div className="field-label">Active Endpoint</div>
                  <div className="mono" style={{ fontWeight: 700 }}>{ssHealth?.activeEndpoint || '-'}</div>
                </div>
                <div>
                  <div className="field-label">감시 센터 · 구독 메트릭</div>
                  <div className="mono">
                    {ssHealth?.tier1CentersCount ?? 0}센터 · 성공 {ssHealth?.openedMetricsCount ?? 0} / 오류 {ssHealth?.failedMetricsCount ?? 0}
                  </div>
                </div>
              </div>

              <div className="infra-host-grid">
                <div>
                  <label className="field-label">StatServer Primary Host</label>
                  <input className="input mono" value={ssPrimaryHost} onChange={(e) => setSsPrimaryHost(e.target.value)} />
                </div>
                <div>
                  <label className="field-label">Port</label>
                  <input className="input mono" value={ssPrimaryPort} onChange={(e) => setSsPrimaryPort(e.target.value)} />
                </div>
              </div>

              <div className="infra-host-grid">
                <div>
                  <label className="field-label">StatServer Backup Host</label>
                  <input className="input mono" value={ssBackupHost} onChange={(e) => setSsBackupHost(e.target.value)} />
                </div>
                <div>
                  <label className="field-label">Port</label>
                  <input className="input mono" value={ssBackupPort} onChange={(e) => setSsBackupPort(e.target.value)} />
                </div>
              </div>

              <div className="infra-fields-4">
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

              <div className="infra-fields-3">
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

              {ssHealth?.lastError && (
                <div style={{ fontSize: 11.5, color: 'var(--err-fg)', background: 'var(--err-bg)', padding: '6px 10px', borderRadius: 6 }}>
                  {ssHealth.lastError}
                </div>
              )}
            </div>

            <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
              <button
                type="button"
                className="btn sm danger"
                disabled={busy || !ssHealth?.connected}
                onClick={handleStatDisconnect}
              >
                <PowerOff size={12} /> 연결 해제
              </button>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn sm" disabled={busy} onClick={() => handleSaveStatServer(false)}>
                  <Save size={12} /> 설정 저장
                </button>
                <button type="button" className="btn sm oxe" disabled={busy} onClick={() => handleSaveStatServer(true)}>
                  <PlugZap size={12} /> 저장 후 재동기화
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal 3: CCP Center Topology Mapping */}
      {activeModal === 'topology' && (
        <div className="modal-backdrop" onClick={closeModal}>
          <div className="modal-card" style={{ width: 980, maxWidth: 'calc(100vw - 32px)' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <GitCompare size={16} style={{ color: 'var(--oxe)' }} />
                <span style={{ fontWeight: 700, fontSize: 14 }}>
                  센터별 StatServer 오브젝트 매핑 ({filteredMappings.length}개)
                </span>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn xs" disabled={busy} onClick={handleRefreshTopology}>
                  <RefreshCw size={11} /> 재매핑 갱신
                </button>
                <button type="button" className="btn xs" disabled={busy} onClick={closeModal}>
                  <X size={12} /> 닫기
                </button>
              </div>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ position: 'relative', maxWidth: 340 }}>
                <Search size={13} style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)' }} />
                <input
                  className="input sm"
                  style={{ paddingLeft: 28 }}
                  value={mapFilter}
                  onChange={(e) => setMapFilter(e.target.value)}
                  placeholder="센터명, AgentGroup, RSI 검색..."
                  autoFocus
                />
              </div>

              <div className="table-wrap is-fit" style={{ maxHeight: '55vh' }}>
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
                          <button type="button" className="btn xs" onClick={() => openEditMapping(m)}>
                            <Edit3 size={10} /> 수정
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal 4: Alcatel OXE · SSH Direct Automation */}
      {activeModal === 'oxe' && (
        <div className="modal-backdrop" onClick={closeModal}>
          <div className="modal-card" style={{ width: 690, maxWidth: 'calc(100vw - 32px)' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Terminal size={16} style={{ color: 'var(--oxe)' }} />
                <span style={{ fontWeight: 700, fontSize: 14 }}>Alcatel OXE · SSH 직접 연동 설정</span>
                <span className={`pill ${sshConfigured ? 'ok' : 'neutral'}`}>
                  {sshEnabled ? `SSH 활성 (Node ${activeNode})` : '수동 모드'}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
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
                <button type="button" className="btn xs" disabled={busy || sshTestBusy} onClick={closeModal}>
                  <X size={12} /> 닫기
                </button>
              </div>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="infra-fields-4">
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

              <div className="infra-fields-4">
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

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 0.9fr', gap: 10 }}>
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
                <div style={{ flex: 1, minWidth: 220 }}>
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
                        setSshTestMsg({
                          ok: true,
                          text: `Node ${activeNode} (${res.host}:${res.port}) 연결 성공 (${res.elapsedSeconds}초) · ${res.output}`,
                        });
                        notify('OXE SSH 연결 테스트 성공', 'ok');
                      } else {
                        setSshTestMsg({
                          ok: false,
                          text: `연결 실패 (${res.host}:${res.port}): ${res.error || res.output}`,
                        });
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
                    maxHeight: 96,
                    borderColor: sshTestMsg.ok ? 'var(--ok-border)' : 'var(--err-border)',
                    background: sshTestMsg.ok ? 'var(--ok-bg)' : 'var(--err-bg)',
                    color: sshTestMsg.ok ? 'var(--ok-fg)' : 'var(--err-fg)',
                  }}
                >
                  {sshTestMsg.text}
                </div>
              )}
            </div>

            <div className="modal-footer">
              <button type="button" className="btn sm" disabled={busy} onClick={closeModal}>
                닫기
              </button>
              <button type="button" className="btn sm primary" disabled={busy} onClick={handleSaveOxe}>
                <Save size={12} /> OXE · SSH 설정 저장
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 5: Recsee Connector Settings */}
      {activeModal === 'recsee' && (
        <div className="modal-backdrop" onClick={closeModal}>
          <div className="modal-card" style={{ width: 600, maxWidth: 'calc(100vw - 32px)' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Mic size={16} style={{ color: 'var(--ok)' }} />
                <span style={{ fontWeight: 700, fontSize: 14 }}>녹취 (Recsee 3P) 연동 설정</span>
              </div>
              <button type="button" className="btn xs" disabled={busy || recseeTestBusy} onClick={closeModal}>
                <X size={12} /> 닫기
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12 }}>
                <input
                  type="checkbox"
                  checked={recseeEnabled}
                  onChange={(e) => setRecseeEnabled(e.target.checked)}
                />
                <span>Recsee 녹취 연동 활성화</span>
              </label>
              <div>
                <label className="field-label">Recsee Web Base URL</label>
                <input
                  className="input mono"
                  value={recseeBaseUrl}
                  onChange={(e) => setRecseeBaseUrl(e.target.value)}
                  placeholder="https://10.62.130.219/recsee3p"
                />
              </div>
              <div className="infra-summary-grid-2" style={{ marginBottom: 0 }}>
                <div>
                  <label className="field-label">관리자 계정 ID</label>
                  <input
                    className="input mono"
                    value={recseeUsername}
                    onChange={(e) => setRecseeUsername(e.target.value)}
                    placeholder="admin"
                  />
                </div>
                <div>
                  <label className="field-label">
                    비밀번호 {hasRecseePassword && <span className="pill ok" style={{ marginLeft: 4 }}>저장됨</span>}
                  </label>
                  <input
                    type="password"
                    className="input"
                    value={recseePassword}
                    onChange={(e) => setRecseePassword(e.target.value)}
                    placeholder={hasRecseePassword ? '저장된 비밀번호 유지 (변경 시 입력)' : '비밀번호 입력'}
                  />
                </div>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12 }}>
                <input
                  type="checkbox"
                  checked={recseeTrustSsl}
                  onChange={(e) => setRecseeTrustSsl(e.target.checked)}
                />
                <span>내부 자체서명 HTTPS 인증서 허용 (Trust Self-Signed TLS)</span>
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="btn sm"
                  disabled={recseeTestBusy || !recseeBaseUrl.trim() || !recseeUsername.trim()}
                  onClick={async () => {
                    setRecseeTestBusy(true);
                    setRecseeTestMsg(null);
                    try {
                      const res = await api.testRecseeConnection({
                        baseUrl: recseeBaseUrl.trim(),
                        username: recseeUsername.trim(),
                        password: recseePassword || undefined,
                        trustSelfSigned: recseeTrustSsl,
                      });
                      if (res.ok) {
                        setRecseeTestMsg({ ok: true, text: `연결 성공 (${res.elapsedSeconds}s) — ${res.summary}` });
                        notify('Recsee 연결 테스트 성공', 'ok');
                      } else {
                        setRecseeTestMsg({ ok: false, text: res.error || '연결 실패' });
                        notify('Recsee 연결 테스트 실패', 'err');
                      }
                    } catch (e: any) {
                      setRecseeTestMsg({ ok: false, text: e.message });
                    } finally {
                      setRecseeTestBusy(false);
                    }
                  }}
                >
                  <PlugZap size={12} /> {recseeTestBusy ? '접속 테스트 중...' : '연결 테스트 (로그인·라이선스 확인)'}
                </button>
              </div>
              {recseeTestMsg && (
                <div
                  className="card"
                  style={{
                    padding: '8px 12px',
                    fontSize: 12,
                    borderColor: recseeTestMsg.ok ? 'var(--ok)' : 'var(--err)',
                    background: recseeTestMsg.ok ? 'rgba(16,185,129,0.08)' : 'rgba(239,68,68,0.08)',
                    color: recseeTestMsg.ok ? 'var(--ok)' : 'var(--err)',
                  }}
                >
                  <span>{recseeTestMsg.text}</span>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn sm" disabled={busy || recseeTestBusy} onClick={closeModal}>
                취소
              </button>
              <button type="button" className="btn sm primary" disabled={busy || recseeTestBusy} onClick={handleSaveRecsee}>
                <Save size={12} /> Recsee 설정 저장
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 6: Voistore STT Connector Settings */}
      {activeModal === 'stt' && (
        <div className="modal-backdrop" onClick={closeModal}>
          <div className="modal-card" style={{ width: 640, maxWidth: 'calc(100vw - 32px)' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Radio size={16} style={{ color: 'var(--oxe)' }} />
                <span style={{ fontWeight: 700, fontSize: 14 }}>STT (Voistore) 연동 설정</span>
              </div>
              <button type="button" className="btn xs" disabled={busy || sttTestBusy} onClick={closeModal}>
                <X size={12} /> 닫기
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12 }}>
                <input
                  type="checkbox"
                  checked={sttEnabled}
                  onChange={(e) => setSttEnabled(e.target.checked)}
                />
                <span>Voistore STT 연동 활성화</span>
              </label>
              <div>
                <label className="field-label">Voistore Web Base URL</label>
                <input
                  className="input mono"
                  value={sttBaseUrl}
                  onChange={(e) => setSttBaseUrl(e.target.value)}
                  placeholder="https://voistore.lbucess.com:8443"
                />
              </div>
              <div className="infra-summary-grid-2" style={{ marginBottom: 0 }}>
                <div>
                  <label className="field-label">관리자 계정 ID</label>
                  <input
                    className="input mono"
                    value={sttUsername}
                    onChange={(e) => setSttUsername(e.target.value)}
                    placeholder="admin"
                  />
                </div>
                <div>
                  <label className="field-label">
                    비밀번호 {hasSttPassword && <span className="pill ok" style={{ marginLeft: 4 }}>저장됨</span>}
                  </label>
                  <input
                    type="password"
                    className="input"
                    value={sttPassword}
                    onChange={(e) => setSttPassword(e.target.value)}
                    placeholder={hasSttPassword ? '저장된 비밀번호 유지 (변경 시 입력)' : '비밀번호 입력'}
                  />
                </div>
              </div>
              <div className="infra-fields-3">
                <div>
                  <label className="field-label">기본 Recorder ID</label>
                  <input className="input mono" value={sttDefaultRecId} onChange={(e) => setSttDefaultRecId(e.target.value)} />
                </div>
                <div>
                  <label className="field-label">기본 Trigger</label>
                  <input className="input mono" value={sttDefaultTrigger} onChange={(e) => setSttDefaultTrigger(e.target.value)} />
                </div>
                <div>
                  <label className="field-label">기본 Ext IP</label>
                  <input className="input mono" value={sttDefaultExtIp} onChange={(e) => setSttDefaultExtIp(e.target.value)} />
                </div>
              </div>
              <div className="infra-summary-grid-2" style={{ marginBottom: 0 }}>
                <div>
                  <label className="field-label">계정 기본 권한그룹</label>
                  <input className="input mono" value={sttDefaultAuthType} onChange={(e) => setSttDefaultAuthType(e.target.value)} />
                </div>
                <div>
                  <label className="field-label">신규 STT 상담사 초기 비밀번호</label>
                  <input className="input mono" value={sttDefaultUserPw} onChange={(e) => setSttDefaultUserPw(e.target.value)} />
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input type="checkbox" checked={sttForceDup} onChange={(e) => setSttForceDup(e.target.checked)} />
                  <span>기존 세션 충돌 시 자동 승계 로그인 (checkDuplication=Y)</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input type="checkbox" checked={sttTrustSsl} onChange={(e) => setSttTrustSsl(e.target.checked)} />
                  <span>내부 자체서명 HTTPS 인증서 허용 (Trust Self-Signed TLS)</span>
                </label>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="btn sm"
                  disabled={sttTestBusy || !sttBaseUrl.trim() || !sttUsername.trim()}
                  onClick={async () => {
                    setSttTestBusy(true);
                    setSttTestMsg(null);
                    try {
                      const res = await api.testSttConnection({
                        baseUrl: sttBaseUrl.trim(),
                        username: sttUsername.trim(),
                        password: sttPassword || undefined,
                        forceDuplicateLogin: sttForceDup,
                        trustSelfSigned: sttTrustSsl,
                      });
                      if (res.ok) {
                        setSttTestMsg({ ok: true, text: `연결 성공 (${res.elapsedSeconds}s) — ${res.summary}` });
                        notify('Voistore STT 연결 테스트 성공', 'ok');
                      } else {
                        setSttTestMsg({ ok: false, text: res.error || '연결 실패' });
                        notify('Voistore STT 연결 테스트 실패', 'err');
                      }
                    } catch (e: any) {
                      setSttTestMsg({ ok: false, text: e.message });
                    } finally {
                      setSttTestBusy(false);
                    }
                  }}
                >
                  <PlugZap size={12} /> {sttTestBusy ? '접속 테스트 중...' : '연결 테스트 (라이선스·그룹 확인)'}
                </button>
              </div>
              {sttTestMsg && (
                <div
                  className="card"
                  style={{
                    padding: '8px 12px',
                    fontSize: 12,
                    borderColor: sttTestMsg.ok ? 'var(--ok)' : 'var(--err)',
                    background: sttTestMsg.ok ? 'rgba(16,185,129,0.08)' : 'rgba(239,68,68,0.08)',
                    color: sttTestMsg.ok ? 'var(--ok)' : 'var(--err)',
                  }}
                >
                  <span>{sttTestMsg.text}</span>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn sm" disabled={busy || sttTestBusy} onClick={closeModal}>
                취소
              </button>
              <button type="button" className="btn sm primary" disabled={busy || sttTestBusy} onClick={handleSaveStt}>
                <Save size={12} /> STT 설정 저장
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 6B: LBUcess Omni AP Connector Settings */}
      {activeModal === 'ap' && (
        <div className="modal-backdrop" onClick={closeModal}>
          <div className="modal-card" style={{ width: 760, maxWidth: 'calc(100vw - 32px)', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Users size={16} style={{ color: 'var(--ok-fg)' }} />
                <span style={{ fontWeight: 700, fontSize: 14 }}>업무 AP (LBUcess Omni) 공통 연동 설정</span>
              </div>
              <button type="button" className="btn xs" disabled={busy || apTestBusy} onClick={closeModal}>
                <X size={12} /> 닫기
              </button>
            </div>

            <div className="modal-body" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12 }}>
                <input type="checkbox" checked={apEnabled} onChange={(e) => setApEnabled(e.target.checked)} />
                <span>선번장 AP URL 기반 업무 AP 자동 연동 활성화</span>
              </label>

              <div className="infra-fields-3">
                <div>
                  <label className="field-label">기본 관리자 ID</label>
                  <input
                    className="input mono"
                    value={apDefaultUsername}
                    onChange={(e) => setApDefaultUsername(e.target.value)}
                    placeholder="UP001"
                  />
                </div>
                <div>
                  <label className="field-label">
                    기본 비밀번호 {hasApDefaultPw && <span className="pill ok" style={{ marginLeft: 4 }}>저장됨</span>}
                  </label>
                  <input
                    type="password"
                    className="input"
                    value={apDefaultPassword}
                    onChange={(e) => setApDefaultPassword(e.target.value)}
                    placeholder={hasApDefaultPw ? '저장된 비밀번호 유지 (변경 시 입력)' : '예: Gdt3U7HY!'}
                  />
                </div>
                <div>
                  <label className="field-label">
                    순환 보조 비밀번호 {hasApSecondaryPw && <span className="pill ok" style={{ marginLeft: 4 }}>저장됨</span>}
                  </label>
                  <input
                    type="password"
                    className="input"
                    value={apSecondaryPassword}
                    onChange={(e) => setApSecondaryPassword(e.target.value)}
                    placeholder={hasApSecondaryPw ? '저장됨 (미입력 시 !↔!! 자동 스왑)' : '예: Gdt3U7HY!!'}
                  />
                </div>
              </div>

              <div className="infra-summary-grid-2" style={{ marginBottom: 0 }}>
                <div>
                  <label className="field-label">내선번호 미입력 시 기본 Fallback DN</label>
                  <input
                    className="input mono"
                    value={apDnFallback}
                    onChange={(e) => setApDnFallback(e.target.value)}
                    placeholder="00000"
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', gap: 6, fontSize: 12 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input type="checkbox" checked={apAutoRotate} onChange={(e) => setApAutoRotate(e.target.checked)} />
                    <span>비밀번호 만료 시 자동 회전 (! ↔ !! / 보조비번 저장)</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input type="checkbox" checked={apTrustSsl} onChange={(e) => setApTrustSsl(e.target.checked)} />
                    <span>내부 자체서명 HTTPS 인증서 허용 (Trust Self-Signed TLS)</span>
                  </label>
                </div>
              </div>

              {/* Per-center Overrides / Exclusions */}
              <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700 }}>
                    센터별 예외 · 계정 오버라이드 ({apOverrides.length}건)
                  </span>
                  <button
                    type="button"
                    className="btn xs"
                    onClick={() =>
                      setApOverrides((prev) => [
                        ...prev,
                        { customerName: '', enabled: true, overrideApUrl: '', username: '', password: '', notes: '' },
                      ])
                    }
                  >
                    <Plus size={12} /> 예외 행 추가
                  </button>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                  예: <strong>이랜드e몰</strong> 계정 <code>UP004</code> 지정, <strong>메가박스·삼정·하이프라자</strong> 비활성 제외, 또는 테스트용 <code>__TEST__</code> AP URL 매핑
                </div>
                {apOverrides.length > 0 && (
                  <div className="table-wrap" style={{ maxHeight: 200, overflowY: 'auto' }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th style={{ width: 44, textAlign: 'center' }}>사용</th>
                          <th>포털 센터명</th>
                          <th>오버라이드 AP URL</th>
                          <th style={{ width: 92 }}>계정 ID</th>
                          <th style={{ width: 110 }}>비밀번호</th>
                          <th>비고/제외 사유</th>
                          <th style={{ width: 42 }}></th>
                        </tr>
                      </thead>
                      <tbody>
                        {apOverrides.map((ov, idx) => (
                          <tr key={idx}>
                            <td style={{ textAlign: 'center' }}>
                              <input
                                type="checkbox"
                                checked={ov.enabled !== false}
                                onChange={(e) =>
                                  setApOverrides((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, enabled: e.target.checked } : x))
                                  )
                                }
                              />
                            </td>
                            <td>
                              <input
                                className="input sm"
                                value={ov.customerName}
                                onChange={(e) =>
                                  setApOverrides((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, customerName: e.target.value } : x))
                                  )
                                }
                                placeholder="예: 이랜드e몰"
                              />
                            </td>
                            <td>
                              <input
                                className="input sm mono"
                                value={ov.overrideApUrl}
                                onChange={(e) =>
                                  setApOverrides((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, overrideApUrl: e.target.value } : x))
                                  )
                                }
                                placeholder="미입력 시 선번장 사용"
                              />
                            </td>
                            <td>
                              <input
                                className="input sm mono"
                                value={ov.username}
                                onChange={(e) =>
                                  setApOverrides((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, username: e.target.value } : x))
                                  )
                                }
                                placeholder="UP001"
                              />
                            </td>
                            <td>
                              <input
                                type="password"
                                className="input sm"
                                value={ov.password || ''}
                                onChange={(e) =>
                                  setApOverrides((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, password: e.target.value } : x))
                                  )
                                }
                                placeholder={ov.hasPassword ? '저장됨' : '기본 사용'}
                              />
                            </td>
                            <td>
                              <input
                                className="input sm"
                                value={ov.notes}
                                onChange={(e) =>
                                  setApOverrides((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, notes: e.target.value } : x))
                                  )
                                }
                                placeholder="예외 사유"
                              />
                            </td>
                            <td>
                              <button
                                type="button"
                                className="btn xs danger"
                                onClick={() => setApOverrides((prev) => prev.filter((_, i) => i !== idx))}
                              >
                                <Trash2 size={11} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Connection test */}
              <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                  <div style={{ flex: 1 }}>
                    <label className="field-label">연결 테스트 AP Web URL (또는 센터명 지정)</label>
                    <input
                      className="input sm mono"
                      value={apTestUrl}
                      onChange={(e) => setApTestUrl(e.target.value)}
                      placeholder="https://gsnws-ap.lbucess.com 또는 http://10.62.130.220:12311"
                    />
                  </div>
                  <div style={{ width: 160 }}>
                    <label className="field-label">센터명 (선택)</label>
                    <input
                      className="input sm"
                      value={apTestCustomer}
                      onChange={(e) => setApTestCustomer(e.target.value)}
                      placeholder="선번장 센터명"
                    />
                  </div>
                  <button
                    type="button"
                    className="btn sm"
                    disabled={apTestBusy || (!apTestUrl.trim() && !apTestCustomer.trim())}
                    onClick={async () => {
                      setApTestBusy(true);
                      setApTestMsg(null);
                      try {
                        const res = await api.testApConnection({
                          customerName: apTestCustomer.trim() || undefined,
                          webUrl: apTestUrl.trim() || undefined,
                          username: apDefaultUsername.trim() || undefined,
                          password: apDefaultPassword || undefined,
                          secondaryPassword: apSecondaryPassword || undefined,
                          autoRotatePassword: apAutoRotate,
                          trustSelfSigned: apTrustSsl,
                        });
                        if (res.ok) {
                          setApTestMsg({
                            ok: true,
                            text: `[${res.elapsedSeconds}s] API=${res.apiBase} · ${res.summary}`,
                          });
                          notify('AP 연결 테스트 성공', 'ok');
                        } else {
                          setApTestMsg({ ok: false, text: res.error || '연결 실패' });
                          notify('AP 연결 테스트 실패', 'err');
                        }
                      } catch (e: any) {
                        setApTestMsg({ ok: false, text: e.message });
                      } finally {
                        setApTestBusy(false);
                      }
                    }}
                  >
                    <PlugZap size={12} /> {apTestBusy ? '점검 중...' : 'AP 연결 테스트'}
                  </button>
                </div>
                {apTestMsg && (
                  <div
                    className="card"
                    style={{
                      padding: '8px 12px',
                      fontSize: 12,
                      borderColor: apTestMsg.ok ? 'var(--ok)' : 'var(--err)',
                      background: apTestMsg.ok ? 'rgba(16,185,129,0.08)' : 'rgba(239,68,68,0.08)',
                      color: apTestMsg.ok ? 'var(--ok-fg)' : 'var(--err-fg)',
                    }}
                  >
                    <span>{apTestMsg.text}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="modal-footer">
              <button type="button" className="btn sm" disabled={busy || apTestBusy} onClick={closeModal}>
                취소
              </button>
              <button type="button" className="btn sm primary" disabled={busy || apTestBusy} onClick={handleSaveAp}>
                <Save size={12} /> AP 설정 저장
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 7: External DB / Resource Connector Detail */}
      {activeModal === 'connector' && selectedConnector && (
        <div className="modal-backdrop" onClick={closeModal}>
          <div className="modal-card" style={{ width: 520, maxWidth: 'calc(100vw - 32px)' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Database size={16} style={{ color: 'var(--muted)' }} />
                <span style={{ fontWeight: 700, fontSize: 14 }}>{selectedConnector.label}</span>
                <span className={`pill ${selectedConnector.status === 'CONNECTED' ? 'ok' : 'neutral'}`}>
                  <span className="dot" />
                  {selectedConnector.status === 'CONNECTED' ? '연결됨' : '연동 예정'}
                </span>
              </div>
              <button type="button" className="btn xs" onClick={closeModal}>
                <X size={12} /> 닫기
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface-alt)', fontSize: 12.5 }}>
                <div className="mono" style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>
                  Connector ID: {selectedConnector.id}
                </div>
                <div>{selectedConnector.detail}</div>
              </div>

              {selectedConnector.configurable ? (
                <div style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.6 }}>
                  추후 해당 외부 시스템(Host · Port · DB/API 계정 · 동기화 주기) 연동 모듈이 배포되면 이 설정 창에서 직접 연결 정보를 입력하고 테스트할 수 있습니다.
                </div>
              ) : (
                <div style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.6 }}>
                  포털 내부 PostgreSQL 데이터베이스와 기본 연동되어 별도 연결 설정이 필요하지 않습니다.
                </div>
              )}
            </div>

            <div className="modal-footer">
              <button type="button" className="btn sm primary" onClick={closeModal}>
                확인
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Recsee DB (PostgreSQL Read-Only) */}
      {activeModal === 'recseeDb' && (
        <div className="modal-backdrop" onClick={closeModal}>
          <div className="modal-card" style={{ width: 580, maxWidth: 'calc(100vw - 32px)' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span style={{ fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Database size={15} /> Recsee 녹취 DB 연동 설정 (읽기 전용)
              </span>
              <button type="button" className="btn xs" disabled={busy || recseeDbTestBusy} onClick={closeModal}>
                <X size={12} /> 닫기
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={recseeDbEnabled}
                  onChange={(e) => setRecseeDbEnabled(e.target.checked)}
                />
                Recsee DB 읽기 연동 활성화 (내선별 미사용 일수 집계용 · READ ONLY 강제)
              </label>

              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>
                <div>
                  <label className="field-label">호스트 IP</label>
                  <input className="input sm mono" value={recseeDbHost} onChange={(e) => setRecseeDbHost(e.target.value)} placeholder="10.62.130.219" />
                </div>
                <div>
                  <label className="field-label">포트</label>
                  <input className="input sm mono" value={recseeDbPort} onChange={(e) => setRecseeDbPort(e.target.value)} placeholder="5432" />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label className="field-label">데이터베이스명</label>
                  <input className="input sm mono" value={recseeDbName} onChange={(e) => setRecseeDbName(e.target.value)} placeholder="recsee3p" />
                </div>
                <div>
                  <label className="field-label">쿼리 타임아웃 (ms)</label>
                  <input className="input sm mono" value={recseeDbTimeoutMs} onChange={(e) => setRecseeDbTimeoutMs(e.target.value)} placeholder="15000" />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label className="field-label">DB 사용자</label>
                  <input className="input sm mono" value={recseeDbUsername} onChange={(e) => setRecseeDbUsername(e.target.value)} placeholder="postgres" />
                </div>
                <div>
                  <label className="field-label">
                    비밀번호 {hasRecseeDbPassword ? '(저장됨 — 변경 시에만 입력)' : '(미저장)'}
                  </label>
                  <input
                    type="password"
                    className="input sm mono"
                    value={recseeDbPassword}
                    onChange={(e) => setRecseeDbPassword(e.target.value)}
                    placeholder={hasRecseeDbPassword ? '••••••••' : '비밀번호 입력'}
                  />
                </div>
              </div>

              {recseeDbTestMsg && (
                <div
                  style={{
                    padding: '9px 12px',
                    borderRadius: 8,
                    fontSize: 12,
                    border: `1px solid ${recseeDbTestMsg.ok ? 'var(--ok-bd, #10b981)' : 'var(--err-bd, #ef4444)'}`,
                    background: recseeDbTestMsg.ok ? 'var(--ok-bg, rgba(16,185,129,0.1))' : 'var(--err-bg, rgba(239,68,68,0.1))',
                  }}
                >
                  {recseeDbTestMsg.text}
                </div>
              )}
            </div>

            <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
              <button type="button" className="btn sm" disabled={busy || recseeDbTestBusy} onClick={handleTestRecseeDb}>
                <PlugZap size={12} /> {recseeDbTestBusy ? '연결 테스트 중...' : '읽기 전용 연결 테스트'}
              </button>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn sm" disabled={busy || recseeDbTestBusy} onClick={closeModal}>
                  취소
                </button>
                <button type="button" className="btn sm primary" disabled={busy || recseeDbTestBusy} onClick={handleSaveRecseeDb}>
                  <Save size={12} /> 저장
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Nested Sub-Modal: Center Mapping Override */}
      {editMap && (
        <div className="modal-backdrop sub" onClick={() => !busy && setEditMap(null)}>
          <div className="modal-card" style={{ width: 580, maxWidth: 'calc(100vw - 32px)' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span style={{ fontWeight: 700 }}>'{editMap.customerName}' 감시 대상 오버라이드</span>
              <button type="button" className="btn xs" disabled={busy} onClick={() => setEditMap(null)}>
                <X size={12} /> 닫기
              </button>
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
              <button type="button" className="btn sm" disabled={busy} onClick={() => setEditMap(null)}>
                취소
              </button>
              <button type="button" className="btn sm primary" disabled={busy} onClick={saveOverride}>
                저장 후 재구독
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

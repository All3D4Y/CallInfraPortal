import React, { useCallback, useEffect, useState } from 'react';
import {
  Cpu,
  History,
  LogOut,
  LucideIcon,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  ScrollText,
  SearchCheck,
  Settings,
  Sun,
  Table2,
  Users,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from './Toast';
import {
  CustomerDto,
  DialPlanDatabaseDto,
  HealthResponse,
  NavTabId,
} from '../types/portal';
import { ProvisionPage, ProvisionPrefill } from '../pages/ProvisionPage';
import { PersonPage } from '../pages/PersonPage';
import { DialPlanPage } from '../pages/DialPlanPage';
import { LookupPage } from '../pages/LookupPage';
import { SnapshotsPage } from '../pages/SnapshotsPage';
import { AuditLogPage } from '../pages/AuditLogPage';
import { SettingsModal } from './modals/SettingsModal';
import { CenterAddModal } from './modals/CenterAddModal';
import { EmptyNumberModal } from './modals/EmptyNumberModal';
import { BackupRestoreModal } from './modals/BackupRestoreModal';

const NAV_ITEMS: { id: NavTabId; label: string; icon: LucideIcon }[] = [
  { id: 'provision', label: '내선 · CTI', icon: Cpu },
  { id: 'person', label: 'Person 관리', icon: Users },
  { id: 'dialplan', label: '선번장 · 센터', icon: Table2 },
  { id: 'lookup', label: '통합 조회 · 감사', icon: SearchCheck },
  { id: 'snapshots', label: '스냅샷 · 복구', icon: History },
  { id: 'audit', label: '감사 로그', icon: ScrollText },
];

export const PortalShell: React.FC = () => {
  const { user, logout } = useAuth();
  const { isDark, toggleLightDark } = useTheme();
  const { notify } = useToast();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTabId>('dialplan');
  const [visitedTabs, setVisitedTabs] = useState<Record<NavTabId, boolean>>({
    dialplan: true,
    provision: true,
    person: false,
    lookup: false,
    snapshots: false,
    audit: false,
  });

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [reconnecting, setReconnecting] = useState(false);

  // Modals
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [centerAddOpen, setCenterAddOpen] = useState(false);
  const [emptyNumOpen, setEmptyNumOpen] = useState(false);
  const [backupsOpen, setBackupsOpen] = useState(false);

  // Cross-tab bridges
  const [provisionPrefill, setProvisionPrefill] = useState<ProvisionPrefill | null>(null);
  const [dialPlanReloadNonce, setDialPlanReloadNonce] = useState(0);
  const [restoredDb, setRestoredDb] = useState<DialPlanDatabaseDto | null>(null);

  const loadHealth = useCallback(() => {
    api.health().then(setHealth).catch(() => {});
  }, []);

  const loadCustomers = useCallback(() => {
    api
      .listCustomers()
      .then(setCustomers)
      .catch((e) => notify(`고객사 목록 로드 실패: ${e.message}`, 'err'));
  }, [notify]);

  useEffect(() => {
    loadHealth();
    loadCustomers();
    const timer = setInterval(loadHealth, 25000);
    return () => clearInterval(timer);
  }, [loadHealth, loadCustomers]);

  const switchTab = (tab: NavTabId) => {
    setVisitedTabs((prev) => (prev[tab] ? prev : { ...prev, [tab]: true }));
    setActiveTab(tab);
  };

  const handleReconnect = async () => {
    setReconnecting(true);
    try {
      const res = await api.connect();
      loadHealth();
      notify(res.message || 'Config Server 연결 갱신됨', res.connected ? 'ok' : 'warn');
    } catch (e: any) {
      notify(e.message, 'err');
      loadHealth();
    } finally {
      setReconnecting(false);
    }
  };

  return (
    <div className="portal-shell">
      {/* TOP BAR */}
      <header className="portal-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            className="btn sm"
            style={{ width: 32, padding: 0 }}
            onClick={() => setSidebarCollapsed((v) => !v)}
            title="사이드바 접기/펼치기"
          >
            <Menu size={15} />
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div
              style={{
                width: 28,
                height: 28,
                borderRadius: 7,
                background: 'var(--primary)',
                color: 'var(--primary-fg)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                fontSize: 12.5,
              }}
            >
              CI
            </div>
            <span style={{ fontWeight: 800, fontSize: 14.5 }}>Call Infra Portal</span>
            <span className="chip">v1.0.0</span>
            <span className="pill">고객사 {customers.length}</span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            className={`pill ${health?.connected ? 'ok' : 'err'}`}
            style={{ cursor: 'pointer', height: 28 }}
            onClick={handleReconnect}
            disabled={reconnecting}
            title={
              health?.connected
                ? `클릭 시 재연결 (${health.activeEndpoint} / ${health.switchName})`
                : `연결 끊김 (${health?.lastError || '클릭하여 연결'})`
            }
          >
            <span className="dot" />
            <span>
              {reconnecting
                ? '연결 중...'
                : health?.connected
                ? `Config 연결됨 · ${health.activeEndpoint || 'Primary'}`
                : 'Config 연결 끊김'}
            </span>
            <RefreshCw size={11} />
          </button>

          <button className="btn sm" onClick={toggleLightDark} title="Light / Dark 테마 전환">
            {isDark ? <Sun size={13} /> : <Moon size={13} />}
            <span>{isDark ? 'Dark' : 'Light'}</span>
          </button>

          <button className="btn sm" onClick={() => setSettingsOpen(true)}>
            <Settings size={13} />
            <span>설정</span>
          </button>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '0 8px',
              height: 29,
              borderRadius: 6,
              background: 'var(--surface-alt)',
              border: '1px solid var(--border)',
              fontSize: 12,
            }}
          >
            <span style={{ fontWeight: 700 }}>{user?.displayName || user?.username}</span>
            <span className="chip">{user?.role}</span>
          </div>

          <button className="btn sm" onClick={logout} title="로그아웃">
            <LogOut size={13} />
            <span>로그아웃</span>
          </button>
        </div>
      </header>

      {/* BODY */}
      <div className="portal-main-row">
        <aside className={`portal-sidebar ${sidebarCollapsed ? 'collapsed' : ''}`}>
          <div>
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  className={`nav-item ${active ? 'active' : ''}`}
                  onClick={() => switchTab(item.id)}
                  title={item.label}
                >
                  <Icon size={16} />
                  {!sidebarCollapsed && <span>{item.label}</span>}
                </button>
              );
            })}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <button
              className="btn sm primary"
              style={{ width: '100%' }}
              onClick={() => setCenterAddOpen(true)}
              title="신규 센터 추가"
            >
              <Plus size={14} />
              {!sidebarCollapsed && <span>신규 센터 추가</span>}
            </button>
            <button
              className="btn sm"
              style={{ width: '100%' }}
              onClick={() => setSidebarCollapsed((v) => !v)}
            >
              {sidebarCollapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
              {!sidebarCollapsed && <span>메뉴 접기</span>}
            </button>
          </div>
        </aside>

        {/* Keep-alive Workspace Panels */}
        <main className="portal-workspace">
          {visitedTabs.provision && (
            <div style={{ display: activeTab === 'provision' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
              <ProvisionPage
                customers={customers}
                prefill={provisionPrefill}
                onOpenCenterAdd={() => setCenterAddOpen(true)}
              />
            </div>
          )}

          {visitedTabs.person && (
            <div style={{ display: activeTab === 'person' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
              <PersonPage customers={customers} />
            </div>
          )}

          {visitedTabs.dialplan && (
            <div style={{ display: activeTab === 'dialplan' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
              <DialPlanPage
                customers={customers}
                isVisible={activeTab === 'dialplan'}
                onOpenCenterAdd={() => setCenterAddOpen(true)}
                onOpenEmptyNumbers={() => setEmptyNumOpen(true)}
                onOpenBackups={() => setBackupsOpen(true)}
                restoredDb={restoredDb}
                reloadNonce={dialPlanReloadNonce}
                onJumpToProvision={(pf) => {
                  setProvisionPrefill(pf);
                  switchTab('provision');
                }}
              />
            </div>
          )}

          {visitedTabs.lookup && (
            <div style={{ display: activeTab === 'lookup' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
              <LookupPage customers={customers} />
            </div>
          )}

          {visitedTabs.snapshots && (
            <div style={{ display: activeTab === 'snapshots' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
              <SnapshotsPage customers={customers} />
            </div>
          )}

          {visitedTabs.audit && (
            <div style={{ display: activeTab === 'audit' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
              <AuditLogPage />
            </div>
          )}
        </main>
      </div>

      {/* Modals */}
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onHealthChanged={loadHealth}
      />

      <CenterAddModal
        open={centerAddOpen}
        onClose={() => setCenterAddOpen(false)}
        existingCustomers={customers}
        switchName={health?.switchName || 'TServerAlcatel'}
        onCreated={() => {
          loadCustomers();
          setDialPlanReloadNonce((n) => n + 1);
        }}
      />

      <EmptyNumberModal open={emptyNumOpen} onClose={() => setEmptyNumOpen(false)} />

      <BackupRestoreModal
        open={backupsOpen}
        onClose={() => setBackupsOpen(false)}
        onRestored={(db) => {
          setRestoredDb(db);
          loadCustomers();
        }}
      />
    </div>
  );
};

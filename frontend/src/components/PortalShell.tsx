import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Cpu,
  History,
  LayoutDashboard,
  LogOut,
  LucideIcon,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ScrollText,
  SearchCheck,
  ServerCog,
  Settings,
  ShieldCheck,
  Sun,
  Table2,
  Users,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from './Toast';
import { CustomerDto, DialPlanDatabaseDto, NavTabId } from '../types/portal';
import { loadUserPrefs, saveUserPrefs, UserPreferences } from '../utils/userPrefs';
import { DashboardPage, LookupSearchBridge } from '../pages/DashboardPage';
import { CcpPage } from '../pages/CcpPage';
import { ProvisionPage, ProvisionPrefill } from '../pages/ProvisionPage';
import { PersonPage } from '../pages/PersonPage';
import { DialPlanPage } from '../pages/DialPlanPage';
import { LookupPage } from '../pages/LookupPage';
import { SnapshotsPage } from '../pages/SnapshotsPage';
import { AuditLogPage } from '../pages/AuditLogPage';
import { AdminUsersPage } from '../pages/AdminUsersPage';
import { AdminInfraPage } from '../pages/AdminInfraPage';
import { SettingsModal } from './modals/SettingsModal';
import { CenterAddModal } from './modals/CenterAddModal';
import { EmptyNumberModal } from './modals/EmptyNumberModal';
import { BackupRestoreModal } from './modals/BackupRestoreModal';

interface NavItemDef {
  id: NavTabId;
  label: string;
  icon: LucideIcon;
  adminOnly?: boolean;
}

interface NavGroupDef {
  title: string;
  adminOnly?: boolean;
  items: NavItemDef[];
}

const NAV_GROUPS: NavGroupDef[] = [
  {
    title: '홈 · 모니터링',
    items: [
      { id: 'dashboard', label: '대시보드', icon: LayoutDashboard },
      { id: 'ccp', label: '실시간 CCP', icon: Activity },
    ],
  },
  {
    title: '인프라 프로비저닝',
    items: [
      { id: 'provision', label: '내선 · CTI', icon: Cpu },
      { id: 'person', label: 'Person 관리', icon: Users },
    ],
  },
  {
    title: '선번장 · 자원',
    items: [{ id: 'dialplan', label: '선번장 · 센터', icon: Table2 }],
  },
  {
    title: '점검 · 백업',
    items: [
      { id: 'lookup', label: '통합 조회 · 감사', icon: SearchCheck },
      { id: 'snapshots', label: '스냅샷 · 복구', icon: History },
    ],
  },
  {
    title: '시스템 · 관리자',
    items: [
      { id: 'audit', label: '감사 로그', icon: ScrollText },
      { id: 'admin-users', label: '계정 · 권한 관리', icon: ShieldCheck, adminOnly: true },
      { id: 'admin-infra', label: '인프라 · Config 설정', icon: ServerCog, adminOnly: true },
    ],
  },
];

export const PortalShell: React.FC = () => {
  const { user, logout } = useAuth();
  const { isDark, toggleLightDark } = useTheme();
  const { notify } = useToast();
  const isAdmin = user?.role === 'ADMIN';

  const [prefs, setPrefs] = useState<UserPreferences>(() => loadUserPrefs(user?.username));

  const visibleGroups = useMemo(() => {
    return NAV_GROUPS.filter((g) => !g.adminOnly || isAdmin)
      .map((g) => ({
        ...g,
        items: g.items.filter((it) => !it.adminOnly || isAdmin),
      }))
      .filter((g) => g.items.length > 0);
  }, [isAdmin]);

  const availableTabs = useMemo(
    () => visibleGroups.flatMap((g) => g.items),
    [visibleGroups]
  );

  const initialTab: NavTabId = useMemo(() => {
    const candidate = prefs.startPage || 'dashboard';
    return availableTabs.some((t) => t.id === candidate) ? candidate : 'dashboard';
  }, [prefs.startPage, availableTabs]);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => prefs.sidebarCollapsed);
  const [activeTab, setActiveTab] = useState<NavTabId>(initialTab);
  const [visitedTabs, setVisitedTabs] = useState<Record<NavTabId, boolean>>(() => ({
    dashboard: initialTab === 'dashboard',
    ccp: initialTab === 'ccp',
    provision: initialTab === 'provision',
    person: initialTab === 'person',
    dialplan: initialTab === 'dialplan',
    lookup: initialTab === 'lookup',
    snapshots: initialTab === 'snapshots',
    audit: initialTab === 'audit',
    'admin-users': initialTab === 'admin-users',
    'admin-infra': initialTab === 'admin-infra',
  }));

  const [customers, setCustomers] = useState<CustomerDto[]>([]);

  // Modals
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [centerAddOpen, setCenterAddOpen] = useState(false);
  const [emptyNumOpen, setEmptyNumOpen] = useState(false);
  const [backupsOpen, setBackupsOpen] = useState(false);

  // Cross-tab bridges
  const [provisionPrefill, setProvisionPrefill] = useState<ProvisionPrefill | null>(null);
  const [lookupBridge, setLookupBridge] = useState<LookupSearchBridge | null>(null);
  const [dialPlanReloadNonce, setDialPlanReloadNonce] = useState(0);
  const [restoredDb, setRestoredDb] = useState<DialPlanDatabaseDto | null>(null);

  const loadCustomers = useCallback(() => {
    api
      .listCustomers()
      .then(setCustomers)
      .catch((e) => notify(`고객사 목록 로드 실패: ${e.message}`, 'err'));
  }, [notify]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  const handleSavePrefs = (next: UserPreferences) => {
    setPrefs(next);
    saveUserPrefs(user?.username, next);
  };

  const switchTab = (tab: NavTabId) => {
    setVisitedTabs((prev) => (prev[tab] ? prev : { ...prev, [tab]: true }));
    setActiveTab(tab);
  };

  const activeNavMeta = availableTabs.find((t) => t.id === activeTab);

  return (
    <div className="portal-shell">
      {/* CLEAN TOP BAR */}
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

          <div
            style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
            onClick={() => switchTab('dashboard')}
          >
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
          </div>

          {activeNavMeta && (
            <span className="pill" style={{ marginLeft: 4 }}>
              {activeNavMeta.label}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn sm" onClick={toggleLightDark} title="Light / Dark 테마 전환">
            {isDark ? <Sun size={13} /> : <Moon size={13} />}
            <span>{isDark ? 'Dark' : 'Light'}</span>
          </button>

          <button className="btn sm" onClick={() => setSettingsOpen(true)} title="개인 설정 (시작화면 · 테마 · 내 기준)">
            <Settings size={13} />
            <span>개인 설정</span>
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
        <aside className={`portal-sidebar ${sidebarCollapsed ? 'collapsed' : ''}`} style={{ overflowY: 'auto' }}>
          <div>
            {visibleGroups.map((grp, gIdx) => (
              <div key={grp.title}>
                {!sidebarCollapsed ? (
                  <div className="sidebar-group-label">{grp.title}</div>
                ) : (
                  gIdx > 0 && <div className="sidebar-divider" />
                )}
                {grp.items.map((item) => {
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
            ))}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 8 }}>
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
          {visitedTabs.dashboard && (
            <div style={{ display: activeTab === 'dashboard' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
              <DashboardPage
                customers={customers}
                prefs={prefs}
                onNavigate={switchTab}
                onGlobalSearch={(req) => {
                  setLookupBridge(req);
                  switchTab('lookup');
                }}
              />
            </div>
          )}

          {visitedTabs.ccp && (
            <div style={{ display: activeTab === 'ccp' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
              <CcpPage prefs={prefs} onSavePrefs={handleSavePrefs} />
            </div>
          )}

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
              <LookupPage customers={customers} externalSearch={lookupBridge} />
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

          {isAdmin && visitedTabs['admin-users'] && (
            <div style={{ display: activeTab === 'admin-users' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
              <AdminUsersPage />
            </div>
          )}

          {isAdmin && visitedTabs['admin-infra'] && (
            <div style={{ display: activeTab === 'admin-infra' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
              <AdminInfraPage />
            </div>
          )}
        </main>
      </div>

      {/* Modals */}
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        customers={customers}
        prefs={prefs}
        availableStartPages={availableTabs.map((t) => ({ id: t.id, label: t.label }))}
        onSavePrefs={handleSavePrefs}
      />

      <CenterAddModal
        open={centerAddOpen}
        onClose={() => setCenterAddOpen(false)}
        existingCustomers={customers}
        switchName="TServerAlcatel"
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

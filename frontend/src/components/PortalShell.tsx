import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Cpu,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  LucideIcon,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  ScrollText,
  SearchCheck,
  ServerCog,
  Settings,
  ShieldCheck,
  Sun,
  Table2,
  User,
  UserCheck,
  Users,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from './Toast';
import { CustomerDto, DialPlanDatabaseDto, NavTabId } from '../types/portal';
import { loadUserPrefs, mergeUserPrefs, saveUserPrefs, UserPreferences } from '../utils/userPrefs';
import { DashboardPage, LookupSearchBridge } from '../pages/DashboardPage';
import { CcpPage } from '../pages/CcpPage';
import { ProvisionPage, ProvisionPrefill } from '../pages/ProvisionPage';
import { PersonPage } from '../pages/PersonPage';
import { AgentGroupPage } from '../pages/AgentGroupPage';
import { DialPlanPage } from '../pages/DialPlanPage';
import { LookupPage } from '../pages/LookupPage';
import { SnapshotsPage } from '../pages/SnapshotsPage';
import { AuditLogPage } from '../pages/AuditLogPage';
import { AdminRequestsPage } from '../pages/AdminRequestsPage';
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
  permKey: string;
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
      { id: 'dashboard', label: '대시보드', icon: LayoutDashboard, permKey: 'dashboard' },
      { id: 'ccp', label: '실시간 CCP', icon: Activity, permKey: 'ccp' },
    ],
  },
  {
    title: '인프라 프로비저닝',
    items: [
      { id: 'provision', label: '내선 · CTI', icon: Cpu, permKey: 'provision.read' },
      { id: 'person', label: '상담사 관리', icon: Users, permKey: 'person.read' },
      { id: 'agent-groups', label: 'Agent Group 배정', icon: UserCheck, permKey: 'agentgroup.manage' },
    ],
  },
  {
    title: '센터 관리',
    items: [{ id: 'dialplan', label: '선번장', icon: Table2, permKey: 'dialplan.read' }],
  },
  {
    title: '점검 · 백업',
    items: [
      { id: 'lookup', label: '통합 조회', icon: SearchCheck, permKey: 'lookup' },
      { id: 'snapshots', label: '스냅샷 · 복구', icon: History, permKey: 'snapshots.read' },
    ],
  },
  {
    title: '시스템 · 관리자',
    items: [
      { id: 'admin-requests', label: '임시 권한 요청', icon: KeyRound, permKey: 'person.temp_grant' },
      { id: 'audit', label: '감사 로그', icon: ScrollText, permKey: 'audit' },
      { id: 'admin-users', label: '계정 · 소속 관리', icon: ShieldCheck, permKey: 'admin.users', adminOnly: true },
      { id: 'admin-infra', label: '연결 관리', icon: ServerCog, permKey: 'admin.infra', adminOnly: true },
    ],
  },
];

function fallbackPermsForRole(role?: string, allowAgentGroup?: boolean): Record<string, boolean> {
  const r = (role || 'VIEWER').toUpperCase();
  const isAdmin = r === 'ADMIN';
  const isOp = r === 'OPERATOR' || isAdmin;
  const isStaff = r === 'STAFF';
  return {
    dashboard: true,
    ccp: true,
    'provision.read': isOp,
    'provision.write': isOp,
    'person.read': isOp || isStaff,
    'person.manage': isOp,
    'agentgroup.manage': isOp || (isStaff && Boolean(allowAgentGroup)),
    'dialplan.read': !isStaff,
    'dialplan.write': isOp,
    lookup: !isStaff,
    'snapshots.read': isOp,
    'snapshots.restore': isAdmin,
    'person.temp_grant': isAdmin,
    audit: isAdmin,
    'admin.users': isAdmin,
    'admin.infra': isAdmin,
  };
}

export const PortalShell: React.FC = () => {
  const { user, logout } = useAuth();
  const { isDark, toggleLightDark } = useTheme();
  const { notify } = useToast();
  const isAdmin = user?.role === 'ADMIN';

  const [prefs, setPrefs] = useState<UserPreferences>(() => loadUserPrefs(user?.username));
  const [permissions, setPermissions] = useState<Record<string, boolean>>(() =>
    fallbackPermsForRole(user?.role, user?.allowAgentGroup)
  );
  const [pendingTempCount, setPendingTempCount] = useState(0);
  const [ccpEntryNonce, setCcpEntryNonce] = useState(0);
  const [tabResetKeys, setTabResetKeys] = useState<Partial<Record<NavTabId, number>>>({});
  const userNavigatedRef = useRef(false);

  const hasPerm = useCallback(
    (key: string) => isAdmin || Boolean(permissions[key]),
    [isAdmin, permissions]
  );

  const visibleGroups = useMemo(() => {
    return NAV_GROUPS.filter((g) => !g.adminOnly || isAdmin)
      .map((g) => ({
        ...g,
        items: g.items
          .filter((it) => {
            if (it.adminOnly && !isAdmin) return false;
            if (it.id === 'person') {
              return hasPerm('person.read') || hasPerm('person.manage');
            }
            return hasPerm(it.permKey);
          })
          .map((it) =>
            it.id === 'person' && !hasPerm('person.manage')
              ? { ...it, label: '상담사 확인' }
              : it
          ),
      }))
      .filter((g) => g.items.length > 0);
  }, [isAdmin, hasPerm]);

  const availableTabs = useMemo(
    () => visibleGroups.flatMap((g) => g.items),
    [visibleGroups]
  );

  const initialTab: NavTabId = useMemo(() => {
    const candidate = prefs.startPage || 'dashboard';
    return availableTabs.some((t) => t.id === candidate)
      ? candidate
      : availableTabs[0]?.id || 'dashboard';
  }, [prefs.startPage, availableTabs]);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => prefs.sidebarCollapsed);
  const [activeTab, setActiveTab] = useState<NavTabId>(initialTab);
  const [visitedTabs, setVisitedTabs] = useState<Record<NavTabId, boolean>>(() => ({
    dashboard: initialTab === 'dashboard',
    ccp: initialTab === 'ccp',
    provision: initialTab === 'provision',
    person: initialTab === 'person',
    'agent-groups': initialTab === 'agent-groups',
    dialplan: initialTab === 'dialplan',
    lookup: initialTab === 'lookup',
    snapshots: initialTab === 'snapshots',
    audit: initialTab === 'audit',
    'admin-requests': initialTab === 'admin-requests',
    'admin-users': initialTab === 'admin-users',
    'admin-infra': initialTab === 'admin-infra',
  }));

  const [customers, setCustomers] = useState<CustomerDto[]>([]);

  // Modals & Account Menu
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const [centerAddOpen, setCenterAddOpen] = useState(false);
  const [emptyNumOpen, setEmptyNumOpen] = useState(false);
  const [backupsOpen, setBackupsOpen] = useState(false);

  // Cross-tab bridges
  const [provisionPrefill, setProvisionPrefill] = useState<ProvisionPrefill | null>(null);
  const [lookupBridge, setLookupBridge] = useState<LookupSearchBridge | null>(null);
  const [dialPlanReloadNonce, setDialPlanReloadNonce] = useState(0);
  const [restoredDb, setRestoredDb] = useState<DialPlanDatabaseDto | null>(null);

  const refreshMyPermissions = useCallback(() => {
    api
      .getMyPermissions()
      .then((res) => {
        if (res && res.permissions) setPermissions(res.permissions);
      })
      .catch(() => {});
  }, []);

  const refreshPendingTempCount = useCallback(() => {
    if (!hasPerm('person.temp_grant')) {
      setPendingTempCount(0);
      return;
    }
    api
      .getTempPermPendingCount()
      .then((res) => setPendingTempCount(res?.pendingCount || 0))
      .catch(() => {});
  }, [hasPerm]);

  useEffect(() => {
    if (!hasPerm('person.temp_grant')) {
      setPendingTempCount(0);
      return;
    }
    refreshPendingTempCount();
    const id = window.setInterval(refreshPendingTempCount, 25000);
    return () => window.clearInterval(id);
  }, [hasPerm, refreshPendingTempCount]);

  const loadCustomers = useCallback(() => {
    api
      .listCustomers()
      .then(setCustomers)
      .catch((e) => notify(`고객사 목록 로드 실패: ${e.message}`, 'err'));
  }, [notify]);

  useEffect(() => {
    refreshMyPermissions();
    loadCustomers();
    api
      .getMyPreferences()
      .then((remote) => {
        if (remote && Object.keys(remote).length > 0) {
          const merged = mergeUserPrefs(remote);
          setPrefs(merged);
          saveUserPrefs(user?.username, merged);
          setSidebarCollapsed(merged.sidebarCollapsed);
          if (!userNavigatedRef.current && merged.startPage) {
            setActiveTab(merged.startPage);
            setVisitedTabs((prev) => ({ ...prev, [merged.startPage]: true }));
          }
        }
      })
      .catch(() => {});

    const onStorage = (ev: StorageEvent) => {
      if (ev.key && ev.key.startsWith('call_infra_user_prefs_') && ev.newValue) {
        try {
          setPrefs(mergeUserPrefs(JSON.parse(ev.newValue)));
        } catch {}
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [refreshMyPermissions, loadCustomers, user?.username]);

  useEffect(() => {
    if (availableTabs.length > 0 && !availableTabs.some((t) => t.id === activeTab)) {
      const next = availableTabs[0].id;
      setActiveTab(next);
      setVisitedTabs((prev) => ({ ...prev, [next]: true }));
    }
  }, [availableTabs, activeTab]);

  const handleSavePrefs = (next: UserPreferences) => {
    setPrefs(next);
    saveUserPrefs(user?.username, next);
    api
      .saveMyPreferences(next as unknown as Record<string, unknown>)
      .catch((e) => notify(`DB 설정 동기화 실패: ${e.message}`, 'warn'));
  };

  const handleToggleSidebar = () => {
    const nextVal = !sidebarCollapsed;
    setSidebarCollapsed(nextVal);
    handleSavePrefs({ ...prefs, sidebarCollapsed: nextVal });
  };

  const resetTabToInitial = (tab: NavTabId) => {
    if (tab === 'ccp') {
      setCcpEntryNonce((n) => n + 1);
      return;
    }
    if (tab === 'provision') setProvisionPrefill(null);
    if (tab === 'lookup') setLookupBridge(null);
    if (tab === 'dialplan') setRestoredDb(null);
    setTabResetKeys((prev) => ({ ...prev, [tab]: (prev[tab] || 0) + 1 }));
  };

  const switchTab = (tab: NavTabId) => {
    userNavigatedRef.current = true;
    setVisitedTabs((prev) => (prev[tab] ? prev : { ...prev, [tab]: true }));
    setActiveTab(tab);
    if (tab === 'ccp') {
      setCcpEntryNonce((n) => n + 1);
    }
  };

  const handleSidebarClick = (tab: NavTabId) => {
    if (activeTab === tab) {
      resetTabToInitial(tab);
      return;
    }
    switchTab(tab);
  };

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onEsc);
    };
  }, [accountMenuOpen]);

  return (
    <div className="portal-shell">
      {/* COMPACT INTEGRATED TOP BAR */}
      <header className="portal-header">
        <div
          style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
          onClick={() => switchTab('dashboard')}
        >
          <div
            style={{
              width: 24,
              height: 24,
              borderRadius: 6,
              background: 'var(--primary)',
              color: 'var(--primary-fg)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 800,
              fontSize: 11,
            }}
          >
            CI
          </div>
          <span style={{ fontWeight: 800, fontSize: 13.5 }}>Call Infra Portal</span>
          <span style={{ fontSize: 11, color: 'var(--muted)' }}>v1.0.0</span>
        </div>
      </header>

      {/* BODY */}
      <div className="portal-main-row">
        <aside className={`portal-sidebar ${sidebarCollapsed ? 'collapsed' : ''}`}>
          <div className="portal-sidebar-nav">
            {visibleGroups.map((grp) => (
              <div className="sidebar-group" key={grp.title}>
                {!sidebarCollapsed && (
                  <div className="sidebar-group-label">{grp.title}</div>
                )}
                <div className="sidebar-group-items">
                  {grp.items.map((item) => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        className={`nav-item ${active ? 'active' : ''}`}
                        onClick={() => handleSidebarClick(item.id)}
                        title={item.label}
                      >
                        <Icon size={16} />
                        {!sidebarCollapsed && <span>{item.label}</span>}
                        {!sidebarCollapsed && item.id === 'admin-requests' && pendingTempCount > 0 && (
                          <span className="nav-pending-badge">{pendingTempCount}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="portal-sidebar-footer">
            <div className="portal-sidebar-utility-row">
              <div ref={accountMenuRef} style={{ position: 'relative', flex: sidebarCollapsed ? undefined : 1, minWidth: 0 }}>
                <button
                  type="button"
                  className="btn sm"
                  style={{
                    width: '100%',
                    height: 30,
                    padding: sidebarCollapsed ? 0 : '0 8px',
                    justifyContent: sidebarCollapsed ? 'center' : 'space-between',
                    gap: 6,
                    background: accountMenuOpen ? 'var(--chip-bg)' : 'var(--surface-alt)',
                    borderColor: accountMenuOpen ? 'var(--primary)' : 'var(--border)',
                  }}
                  onClick={() => setAccountMenuOpen((v) => !v)}
                  title={
                    sidebarCollapsed
                      ? `${user?.displayName || user?.username} · 계정 메뉴`
                      : '계정 · 개인 설정 메뉴'
                  }
                >
                  {sidebarCollapsed ? (
                    <User size={15} />
                  ) : (
                    <>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          minWidth: 0,
                          overflow: 'hidden',
                        }}
                      >
                        <User size={13} style={{ flexShrink: 0, color: 'var(--muted)' }} />
                        <span
                          style={{
                            fontWeight: 700,
                            fontSize: 12,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {user?.displayName || user?.username}
                        </span>
                      </span>
                      {accountMenuOpen ? (
                        <ChevronDown size={13} style={{ color: 'var(--muted)', flexShrink: 0 }} />
                      ) : (
                        <ChevronUp size={13} style={{ color: 'var(--muted)', flexShrink: 0 }} />
                      )}
                    </>
                  )}
                </button>

                {accountMenuOpen && (
                  <div
                    className="card"
                    style={{
                      position: 'absolute',
                      ...(sidebarCollapsed
                        ? { left: 'calc(100% + 10px)', bottom: 0 }
                        : { left: 0, bottom: 'calc(100% + 6px)' }),
                      width: 215,
                      zIndex: 120,
                      padding: 6,
                      boxShadow: '0 12px 28px rgba(0, 0, 0, 0.28)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 3,
                    }}
                  >
                    <div
                      style={{
                        padding: '6px 8px',
                        borderBottom: '1px solid var(--border)',
                        marginBottom: 3,
                        fontSize: 11.5,
                      }}
                    >
                      <div style={{ fontWeight: 700, color: 'var(--text)' }}>
                        {user?.displayName || user?.username} ({user?.username})
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                        {user?.username === 'admin' || user?.role === 'ADMIN'
                          ? '시스템 관리자 (슈퍼계정)'
                          : `소속: ${
                              user?.affiliationMajorName && user?.affiliationSubName
                                ? `${user.affiliationMajorName} · ${user.affiliationSubName}`
                                : user?.role || '미지정'
                            }${
                              user?.centerScoped && user?.assignedCustomers?.length
                                ? ` · 담당: ${user.assignedCustomers.join(', ')}`
                                : ''
                            }`}
                      </div>
                    </div>

                    <button
                      type="button"
                      className="btn sm"
                      style={{ justifyContent: 'flex-start', border: 'none', background: 'transparent' }}
                      onClick={() => {
                        setAccountMenuOpen(false);
                        setSettingsOpen(true);
                      }}
                    >
                      <Settings size={13} />
                      <span>개인 설정</span>
                    </button>

                    <button
                      type="button"
                      className="btn sm"
                      style={{
                        justifyContent: 'flex-start',
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--err-fg)',
                      }}
                      onClick={() => {
                        setAccountMenuOpen(false);
                        logout();
                      }}
                    >
                      <LogOut size={13} />
                      <span>로그아웃</span>
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                className="btn sm"
                style={{
                  width: sidebarCollapsed ? '100%' : 30,
                  height: 30,
                  padding: 0,
                  flexShrink: 0,
                }}
                onClick={toggleLightDark}
                title={isDark ? '라이트 테마로 전환' : '다크 테마로 전환'}
              >
                {isDark ? <Sun size={14} /> : <Moon size={14} />}
              </button>
            </div>

            <button
              className="btn sm"
              style={{ width: '100%' }}
              onClick={handleToggleSidebar}
              title={sidebarCollapsed ? '메뉴 펼치기' : '메뉴 접기'}
            >
              {sidebarCollapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
              {!sidebarCollapsed && <span>메뉴 접기</span>}
            </button>
          </div>
        </aside>

        {/* Keep-alive Workspace Panels */}
        <main className="portal-workspace">
          {visitedTabs.dashboard && hasPerm('dashboard') && (
            <div style={{ display: activeTab === 'dashboard' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
              <DashboardPage
                key={tabResetKeys.dashboard || 0}
                customers={customers}
                prefs={prefs}
                permissions={permissions}
                onSavePrefs={handleSavePrefs}
                onNavigate={switchTab}
                onGlobalSearch={(req) => {
                  setLookupBridge(req);
                  switchTab('lookup');
                }}
              />
            </div>
          )}

          {visitedTabs.ccp && hasPerm('ccp') && (
            <div style={{ display: activeTab === 'ccp' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
              <CcpPage prefs={prefs} onSavePrefs={handleSavePrefs} entryNonce={ccpEntryNonce} />
            </div>
          )}

          {visitedTabs.provision && hasPerm('provision.read') && (
            <div style={{ display: activeTab === 'provision' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
              <ProvisionPage
                key={tabResetKeys.provision || 0}
                customers={customers}
                prefill={provisionPrefill}
                canWrite={hasPerm('provision.write')}
                isVisible={activeTab === 'provision'}
                onOpenInfraSettings={isAdmin ? () => switchTab('admin-infra') : undefined}
              />
            </div>
          )}

          {visitedTabs.person && (hasPerm('person.read') || hasPerm('person.manage')) && (
            <div style={{ display: activeTab === 'person' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
              <PersonPage
                key={tabResetKeys.person || 0}
                customers={customers}
                canManage={hasPerm('person.manage')}
              />
            </div>
          )}

          {visitedTabs['agent-groups'] && hasPerm('agentgroup.manage') && (
            <div style={{ display: activeTab === 'agent-groups' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
              <AgentGroupPage key={tabResetKeys['agent-groups'] || 0} customers={customers} />
            </div>
          )}

          {visitedTabs.dialplan && hasPerm('dialplan.read') && (
            <div style={{ display: activeTab === 'dialplan' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
              <DialPlanPage
                key={tabResetKeys.dialplan || 0}
                customers={customers}
                isVisible={activeTab === 'dialplan'}
                canWrite={hasPerm('dialplan.write')}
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

          {visitedTabs.lookup && hasPerm('lookup') && (
            <div style={{ display: activeTab === 'lookup' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
              <LookupPage
                key={tabResetKeys.lookup || 0}
                customers={customers}
                externalSearch={lookupBridge}
                prefs={prefs}
              />
            </div>
          )}

          {visitedTabs.snapshots && hasPerm('snapshots.read') && (
            <div style={{ display: activeTab === 'snapshots' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
              <SnapshotsPage
                key={tabResetKeys.snapshots || 0}
                customers={customers}
                canRestore={hasPerm('snapshots.restore')}
              />
            </div>
          )}

          {hasPerm('person.temp_grant') && visitedTabs['admin-requests'] && (
            <div style={{ display: activeTab === 'admin-requests' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
              <AdminRequestsPage
                key={tabResetKeys['admin-requests'] || 0}
                onChanged={refreshPendingTempCount}
              />
            </div>
          )}

          {visitedTabs.audit && hasPerm('audit') && (
            <div style={{ display: activeTab === 'audit' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
              <AuditLogPage key={tabResetKeys.audit || 0} />
            </div>
          )}

          {isAdmin && visitedTabs['admin-users'] && (
            <div style={{ display: activeTab === 'admin-users' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
              <AdminUsersPage
                key={tabResetKeys['admin-users'] || 0}
                onRbacChanged={refreshMyPermissions}
              />
            </div>
          )}

          {isAdmin && visitedTabs['admin-infra'] && (
            <div style={{ display: activeTab === 'admin-infra' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
              <AdminInfraPage key={tabResetKeys['admin-infra'] || 0} />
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

      <EmptyNumberModal open={emptyNumOpen} onClose={() => setEmptyNumOpen(false)} prefs={prefs} />

      <BackupRestoreModal
        open={backupsOpen}
        canWrite={hasPerm('dialplan.write')}
        onClose={() => setBackupsOpen(false)}
        onRestored={(db) => {
          setRestoredDb(db);
          loadCustomers();
        }}
      />
    </div>
  );
};

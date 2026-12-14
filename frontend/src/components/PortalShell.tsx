import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronRight,
  Cpu,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  LucideIcon,
  Mic,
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
  Users,
  Workflow,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { TelOpsMark } from './TelOpsMark';
import { useToast } from './Toast';
import { CustomerDto, DialPlanDatabaseDto, NavTabId } from '../types/portal';
import { loadUserPrefs, mergeUserPrefs, saveUserPrefs, UserPreferences } from '../utils/userPrefs';
import { DashboardPage, LookupSearchBridge } from '../pages/DashboardPage';
import { CcpPage } from '../pages/CcpPage';
import { ProvisionPage, ProvisionPrefill } from '../pages/ProvisionPage';
import { PersonWorkspacePage, PersonWorkspaceTab } from '../pages/PersonWorkspacePage';
import { MediaProvisionPage } from '../pages/MediaProvisionPage';
import { UnifiedProvisionPage } from '../pages/UnifiedProvisionPage';
import { DialPlanPage } from '../pages/DialPlanPage';
import { LookupPage } from '../pages/LookupPage';
import { SnapshotsPage } from '../pages/SnapshotsPage';
import { AuditLogPage } from '../pages/AuditLogPage';
import { AdminRequestsPage } from '../pages/AdminRequestsPage';
import { AdminUsersPage } from '../pages/AdminUsersPage';
import { PortalAdminHubPage, PortalAdminSection } from '../pages/PortalAdminHubPage';
import { SettingsModal } from './modals/SettingsModal';
import { CenterAddModal } from './modals/CenterAddModal';
import { EmptyNumberModal } from './modals/EmptyNumberModal';
import { BackupRestoreModal } from './modals/BackupRestoreModal';
import { BackgroundTaskDock } from './BackgroundTaskDock';
import { trackUsageEvent, useUsageHeartbeat } from '../utils/usageTracker';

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
      { id: 'ccp', label: '실시간 모니터링', icon: Activity, permKey: 'ccp' },
    ],
  },
  {
    title: '인프라 프로비저닝',
    items: [
      { id: 'unified', label: '통합 생성 · 삭제', icon: Workflow, permKey: 'unified' },
      { id: 'provision', label: '내선 · CTI', icon: Cpu, permKey: 'provision.read' },
      { id: 'person', label: '상담사 관리/배정', icon: Users, permKey: 'person.read' },
      { id: 'media', label: '녹취 · STT', icon: Mic, permKey: 'media.read' },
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
      { id: 'admin-infra', label: '포탈 관리', icon: ServerCog, permKey: 'admin.infra', adminOnly: true },
    ],
  },
];

function fallbackPermsForRole(
  role?: string,
  allowAgentGroup?: boolean,
  allowApInfo?: boolean,
  allowUnusedRead?: boolean
): Record<string, boolean> {
  const r = (role || 'VIEWER').toUpperCase();
  const isAdmin = r === 'ADMIN';
  const isOp = r === 'OPERATOR' || isAdmin;
  const isStaff = r === 'STAFF';
  return {
    dashboard: true,
    ccp: true,
    unified: isOp,
    'provision.read': isOp,
    'provision.write': isOp,
    'person.read': isOp || isStaff,
    'person.manage': isOp,
    'agentgroup.manage': isOp || (isStaff && Boolean(allowAgentGroup)),
    'ap.read': isOp || (isStaff && Boolean(allowApInfo)),
    'media.read': isOp,
    'media.write': isOp,
    'dialplan.read': !isStaff,
    'dialplan.write': isOp,
    lookup: !isStaff,
    'unused.read': isOp || (isStaff && Boolean(allowUnusedRead)),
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
    fallbackPermsForRole(user?.role, user?.allowAgentGroup, user?.allowApInfo, user?.allowUnusedRead)
  );
  const [permissionsLoaded, setPermissionsLoaded] = useState(false);
  const [pendingTempCount, setPendingTempCount] = useState(0);
  const [ccpEntryNonce, setCcpEntryNonce] = useState(0);
  const [portalAdminEntryNonce, setPortalAdminEntryNonce] = useState(0);
  const [portalAdminSection, setPortalAdminSection] = useState<PortalAdminSection>('hub');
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
        items: g.items.filter((it) => {
          if (it.adminOnly && !isAdmin) return false;
          if (it.id === 'person') {
            return hasPerm('person.read') || hasPerm('person.manage') || hasPerm('agentgroup.manage');
          }
          return hasPerm(it.permKey);
        }),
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
  const [personDefaultSubTab, setPersonDefaultSubTab] = useState<PersonWorkspaceTab>('manage');
  const [activeTab, setActiveTab] = useState<NavTabId>(initialTab);
  const [visitedTabs, setVisitedTabs] = useState<Record<NavTabId, boolean>>(() => ({
    dashboard: initialTab === 'dashboard',
    ccp: initialTab === 'ccp',
    unified: initialTab === 'unified',
    provision: initialTab === 'provision',
    person: initialTab === 'person',
    media: initialTab === 'media',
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
        setPermissionsLoaded(true);
      })
      .catch(() => {
        setPermissionsLoaded(true);
      });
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
            if ((remote as { startPage?: string }).startPage === 'agent-groups') {
              setPersonDefaultSubTab('groups');
            }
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

  // Usage telemetry: record menu visits and active non-CCP portal time
  useEffect(() => {
    if (!user || !activeTab) return;
    trackUsageEvent({
      category: 'MENU',
      eventType: 'MENU_VISIT',
      targetKey: activeTab,
      dedupeMs: 2_000,
    });
  }, [user?.username, activeTab]);

  useUsageHeartbeat({
    active: Boolean(user && activeTab !== 'ccp'),
    mode: 'PORTAL_ACTIVE',
    requireVisible: true,
    shouldSend: () => {
      try {
        const last = Number(localStorage.getItem('call_infra_last_activity_ts') || '0');
        return last > 0 && Date.now() - last < 180_000;
      } catch {
        return true;
      }
    },
  });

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
    setAccountMenuOpen(false);
    handleSavePrefs({ ...prefs, sidebarCollapsed: nextVal });
  };

  const resetTabToInitial = (tab: NavTabId) => {
    if (tab === 'ccp') {
      setCcpEntryNonce((n) => n + 1);
      return;
    }
    if (tab === 'admin-infra') {
      setPortalAdminSection('hub');
      setPortalAdminEntryNonce((n) => n + 1);
      return;
    }
    if (tab === 'provision') setProvisionPrefill(null);
    if (tab === 'lookup') setLookupBridge(null);
    if (tab === 'dialplan') setRestoredDb(null);
    setTabResetKeys((prev) => ({ ...prev, [tab]: (prev[tab] || 0) + 1 }));
  };

  const openPortalAdminSection = (section: PortalAdminSection) => {
    setPortalAdminSection(section);
    setPortalAdminEntryNonce((n) => n + 1);
    userNavigatedRef.current = true;
    setVisitedTabs((prev) => (prev['admin-infra'] ? prev : { ...prev, 'admin-infra': true }));
    setActiveTab('admin-infra');
  };

  const switchTab = (tab: NavTabId) => {
    userNavigatedRef.current = true;
    setVisitedTabs((prev) => (prev[tab] ? prev : { ...prev, [tab]: true }));
    setActiveTab(tab);
    if (tab === 'person') {
      loadCustomers();
    }
    if (tab === 'ccp') {
      setCcpEntryNonce((n) => n + 1);
    }
    if (tab === 'admin-infra') {
      setPortalAdminSection('hub');
      setPortalAdminEntryNonce((n) => n + 1);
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

  const userInitial = (user?.displayName || user?.username || 'U').trim().charAt(0).toUpperCase();
  const navToneForGroup = (title: string) => {
    if (title.includes('홈')) return 'tone-indigo';
    if (title.includes('프로비저닝')) return 'tone-violet';
    if (title.includes('센터')) return 'tone-cyan';
    if (title.includes('점검')) return 'tone-amber';
    return 'tone-coral';
  };

  return (
    <div className="portal-shell">
      {/* WIDER SIDEBAR WITH INTEGRATED BRAND HEADER */}
      <aside className={`portal-sidebar ${sidebarCollapsed ? 'collapsed' : ''}`}>
        <div className="portal-sidebar-brand-row">
          <button
            type="button"
            className="portal-brand-btn"
            onClick={() => switchTab('dashboard')}
            title="TelOps 대시보드로 이동"
          >
            <span className="portal-brand-mark">
              <TelOpsMark />
            </span>
            {!sidebarCollapsed && (
              <span className="portal-brand-text">
                <span className="portal-brand-name" style={{ fontSize: 17, letterSpacing: '-0.03em' }}>
                  TelOps
                </span>
              </span>
            )}
          </button>
        </div>

        <div className="portal-sidebar-nav">
          {visibleGroups.map((grp) => {
            const tone = navToneForGroup(grp.title);
            return (
              <div className="sidebar-group" key={grp.title}>
                {!sidebarCollapsed && <div className="sidebar-group-label">{grp.title}</div>}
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
                        <span className={`nav-icon-badge ${tone}`}>
                          <Icon size={15} strokeWidth={2.1} />
                        </span>
                        {!sidebarCollapsed && <span className="nav-item-label">{item.label}</span>}
                        {!sidebarCollapsed && item.id === 'admin-requests' && pendingTempCount > 0 && (
                          <span className="nav-pending-badge">{pendingTempCount}</span>
                        )}
                        {!sidebarCollapsed && <ChevronRight size={13} className="nav-chevron" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <div className="portal-sidebar-footer">
          <div ref={accountMenuRef} className="portal-account-wrap">
            {sidebarCollapsed ? (
              <button
                type="button"
                className={`portal-user-card${accountMenuOpen ? ' is-open' : ''}`}
                onClick={() => setAccountMenuOpen((v) => !v)}
                title={`${user?.displayName || user?.username} · 계정 메뉴`}
              >
                <span className="portal-user-avatar">{userInitial}</span>
              </button>
            ) : (
              <div
                className="portal-user-card"
                title={`${user?.displayName || user?.username} (${user?.username})`}
              >
                <span className="portal-user-avatar">{userInitial}</span>
                <span className="portal-user-meta">
                  <span className="portal-user-name">{user?.displayName || user?.username}</span>
                  <span className="portal-user-role">
                    {user?.role === 'ADMIN'
                      ? '시스템 관리자'
                      : user?.centerScoped && user?.assignedCustomers?.length
                        ? user.assignedCustomers[0]
                        : user?.role || 'OPERATOR'}
                  </span>
                </span>
                <div className="portal-user-actions">
                  <button
                    type="button"
                    className="portal-user-icon-btn"
                    onClick={() => setSettingsOpen(true)}
                    title="개인 설정"
                    aria-label="개인 설정"
                  >
                    <Settings size={14} />
                  </button>
                  <button
                    type="button"
                    className="portal-user-icon-btn is-danger"
                    onClick={logout}
                    title="로그아웃"
                    aria-label="로그아웃"
                  >
                    <LogOut size={14} />
                  </button>
                </div>
              </div>
            )}

            {accountMenuOpen && sidebarCollapsed && (
              <div
                className="card portal-account-popover"
                style={{ left: 'calc(100% + 12px)', bottom: 0 }}
              >
                <div className="portal-account-popover-head">
                  <div style={{ fontWeight: 700, color: 'var(--text)' }}>
                    {user?.displayName || user?.username} ({user?.username})
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                    {user?.username === 'admin' || user?.role === 'ADMIN'
                      ? '시스템 관리자'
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
                  className="btn sm portal-popover-item"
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
                  className="btn sm portal-popover-item is-danger"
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

          <div className="portal-sidebar-utility-row">
            <button
              type="button"
              className={`btn ${sidebarCollapsed ? '' : 'sm'} portal-util-btn`}
              onClick={toggleLightDark}
              title={isDark ? '라이트 테마로 전환' : '다크 테마로 전환'}
            >
              {isDark ? (
                <Sun size={sidebarCollapsed ? 18 : 14} />
              ) : (
                <Moon size={sidebarCollapsed ? 18 : 14} />
              )}
              {!sidebarCollapsed && <span>{isDark ? '라이트' : '다크'}</span>}
            </button>
            <button
              type="button"
              className={`btn ${sidebarCollapsed ? '' : 'sm'} portal-util-btn`}
              onClick={handleToggleSidebar}
              title={sidebarCollapsed ? '사이드바 펼치기' : '사이드바 접기'}
            >
              {sidebarCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={14} />}
              {!sidebarCollapsed && <span>메뉴 접기</span>}
            </button>
          </div>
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
                permissionsLoaded={permissionsLoaded}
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
              <CcpPage
                prefs={prefs}
                onSavePrefs={handleSavePrefs}
                entryNonce={ccpEntryNonce}
                isVisible={activeTab === 'ccp'}
              />
            </div>
          )}

          {visitedTabs.unified && hasPerm('unified') && (
              <div style={{ display: activeTab === 'unified' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
                <UnifiedProvisionPage
                  key={tabResetKeys.unified || 0}
                  customers={customers}
                  canProvisionWrite={hasPerm('provision.write')}
                  canPersonManage={hasPerm('person.manage')}
                  canApRead={hasPerm('ap.read')}
                  canMediaRead={hasPerm('media.read')}
                  canMediaWrite={hasPerm('media.write')}
                  isVisible={activeTab === 'unified'}
                  onOpenInfraSettings={isAdmin ? () => openPortalAdminSection('infra') : undefined}
                />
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
                onOpenInfraSettings={isAdmin ? () => openPortalAdminSection('infra') : undefined}
              />
            </div>
          )}

          {visitedTabs.media && hasPerm('media.read') && (
            <div style={{ display: activeTab === 'media' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
              <MediaProvisionPage
                key={tabResetKeys.media || 0}
                customers={customers}
                canWrite={hasPerm('media.write')}
                canUnusedRead={hasPerm('unused.read')}
                isVisible={activeTab === 'media'}
                onOpenInfraSettings={isAdmin ? () => openPortalAdminSection('infra') : undefined}
              />
            </div>
          )}

          {visitedTabs.person &&
            (hasPerm('person.read') || hasPerm('person.manage') || hasPerm('agentgroup.manage')) && (
              <div style={{ display: activeTab === 'person' ? 'flex' : 'none', flexDirection: 'column', height: '100%' }}>
                <PersonWorkspacePage
                  key={tabResetKeys.person || 0}
                  customers={customers}
                  canReadPerson={hasPerm('person.read')}
                  canManagePerson={hasPerm('person.manage')}
                  canManageAgentGroup={hasPerm('agentgroup.manage')}
                  canReadAp={hasPerm('ap.read')}
                  canUnusedRead={hasPerm('unused.read')}
                  initialSubTab={personDefaultSubTab}
                />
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
                canLookup={hasPerm('lookup')}
                canUnusedRead={hasPerm('unused.read')}
                canUnifiedDelete={
                  hasPerm('unified') &&
                  (hasPerm('provision.write') || hasPerm('person.manage') || hasPerm('media.write'))
                }
                canProvisionWrite={hasPerm('provision.write')}
                canPersonManage={hasPerm('person.manage')}
                canApRead={hasPerm('ap.read')}
                canMediaWrite={hasPerm('media.write')}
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
              <PortalAdminHubPage
                entryNonce={portalAdminEntryNonce}
                initialSection={portalAdminSection}
              />
            </div>
          )}
        </main>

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

      <BackgroundTaskDock />
    </div>
  );
};

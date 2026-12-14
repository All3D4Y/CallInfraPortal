import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Cpu,
  Eye,
  EyeOff,
  History,
  LayoutDashboard,
  Maximize2,
  Minimize2,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Search,
  ServerCog,
  ShieldCheck,
  SlidersHorizontal,
  Table2,
  Users,
} from 'lucide-react';
import { api, subscribeCcpStream } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { ActiveSessionsModal } from '../components/modals/ActiveSessionsModal';
import {
  ActiveSessionsResponse,
  AuditLogRowDto,
  CcpSummaryResponse,
  CustomerDto,
  NavTabId,
  UnusedPreviewResponse,
} from '../types/portal';
import { UnusedIdleBadge } from '../components/UnusedIdleBadge';
import {
  DashboardWidgetId,
  DashboardWidgetPref,
  UserPreferences,
} from '../utils/userPrefs';

export interface LookupSearchBridge {
  query: string;
  customerName: string;
  sourceMode: 'ALL' | 'CONFIG' | 'DIALPLAN';
  nonce: number;
  targetMode?: 'search' | 'unused';
}

interface Props {
  customers: CustomerDto[];
  prefs: UserPreferences;
  permissions: Record<string, boolean>;
  permissionsLoaded?: boolean;
  onSavePrefs?: (next: UserPreferences) => void;
  onNavigate: (tab: NavTabId) => void;
  onGlobalSearch: (req: LookupSearchBridge) => void;
}

type RoleKind = 'ADMIN' | 'OPERATOR' | 'STAFF' | 'VIEWER';

const WIDGET_LABELS: Record<DashboardWidgetId, string> = {
  'kpi-overview': '실시간 운영 현황',
  'quick-actions': '주요 바로가기',
  'recent-audits': '최근 운영 이력',
  'ccp-global': '전체 센터 모니터링',
  'favorite-centers': '관심 고객사',
  'ccp-center': '소속 센터 모니터링',
  'dialplan-status': '선번장 현황',
  'unused-resources': '장기 미사용 자원',
};

function defaultDashboardWidgets(role: RoleKind): DashboardWidgetPref[] {
  if (role === 'ADMIN') {
    return [
      { id: 'kpi-overview', visible: true, span: 'half' },
      { id: 'quick-actions', visible: true, span: 'half' },
      { id: 'unused-resources', visible: true, span: 'half' },
      { id: 'recent-audits', visible: true, span: 'half' },
      { id: 'ccp-global', visible: true, span: 'half' },
      { id: 'favorite-centers', visible: false, span: 'half' },
      { id: 'dialplan-status', visible: false, span: 'half' },
      { id: 'ccp-center', visible: false, span: 'half' },
    ];
  }
  if (role === 'OPERATOR') {
    return [
      { id: 'kpi-overview', visible: true, span: 'half' },
      { id: 'quick-actions', visible: true, span: 'half' },
      { id: 'unused-resources', visible: true, span: 'half' },
      { id: 'favorite-centers', visible: true, span: 'half' },
      { id: 'ccp-global', visible: true, span: 'half' },
      { id: 'recent-audits', visible: false, span: 'half' },
      { id: 'dialplan-status', visible: false, span: 'half' },
      { id: 'ccp-center', visible: false, span: 'half' },
    ];
  }
  if (role === 'STAFF') {
    return [
      { id: 'ccp-center', visible: true, span: 'half' },
      { id: 'quick-actions', visible: true, span: 'half' },
      { id: 'unused-resources', visible: false, span: 'half' },
      { id: 'favorite-centers', visible: false, span: 'half' },
      { id: 'ccp-global', visible: false, span: 'half' },
    ];
  }
  return [
    { id: 'ccp-center', visible: true, span: 'half' },
    { id: 'dialplan-status', visible: true, span: 'half' },
    { id: 'quick-actions', visible: true, span: 'half' },
    { id: 'unused-resources', visible: false, span: 'half' },
    { id: 'favorite-centers', visible: false, span: 'half' },
    { id: 'ccp-global', visible: false, span: 'half' },
  ];
}

export const DashboardPage: React.FC<Props> = ({
  customers,
  prefs,
  permissions,
  permissionsLoaded = true,
  onSavePrefs,
  onNavigate,
  onGlobalSearch,
}) => {
  const { user } = useAuth();
  const realRole = (user?.role || 'VIEWER').toUpperCase();
  const isAdmin = realRole === 'ADMIN';
  const can = (perm: string) => isAdmin || Boolean(permissions[perm]);

  const [previewRole, setPreviewRole] = useState<RoleKind>(
    realRole === 'ADMIN'
      ? 'ADMIN'
      : realRole === 'OPERATOR'
        ? 'OPERATOR'
        : realRole === 'STAFF'
          ? 'STAFF'
          : 'VIEWER'
  );
  const [customizing, setCustomizing] = useState(false);
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});

  // Unified Search (Operator+ only)
  const [query, setQuery] = useState('');
  const [custFilter, setCustFilter] = useState('전체');
  const [sourceMode, setSourceMode] = useState<'ALL' | 'CONFIG' | 'DIALPLAN'>('ALL');
  const [filterOpen, setFilterOpen] = useState(false);

  // Live stats
  const [centerStats, setCenterStats] = useState({ active: 0, test: 0, closed: 0, lines: 0 });
  const [snapCount, setSnapCount] = useState<number>(0);
  const [freeEntitiesCount, setFreeEntitiesCount] = useState<number>(0);
  const [recentAudits, setRecentAudits] = useState<AuditLogRowDto[]>([]);
  const [ccpSummary, setCcpSummary] = useState<CcpSummaryResponse | null>(null);
  const [unusedPreview, setUnusedPreview] = useState<UnusedPreviewResponse | null>(null);
  const [unusedSyncing, setUnusedSyncing] = useState(false);
  const [activeSessions, setActiveSessions] = useState<ActiveSessionsResponse | null>(null);
  const [sessionsModalOpen, setSessionsModalOpen] = useState(false);

  const loadUnusedPreview = () => {
    api
      .getUnusedPreview(5)
      .then((res) => {
        setUnusedPreview(res);
        setUnusedSyncing(Boolean(res.syncRunning));
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (!permissionsLoaded) return;
    if (isAdmin || (permissions['lookup'] && permissions['unused.read'])) {
      loadUnusedPreview();
    } else {
      setUnusedPreview(null);
    }
    if (isAdmin || permissions['dialplan.read']) {
      api
        .loadDialPlan()
        .then((d) => {
          const cs = d.centers || [];
          setCenterStats({
            active: cs.filter((c) => c.status === 'active').length,
            test: cs.filter((c) => c.status === 'test').length,
            closed: cs.filter((c) => c.status === 'closed').length,
            lines: cs.reduce((acc, c) => acc + (c.lines?.length || 0), 0),
          });
        })
        .catch(() => {});

      api
        .emptyNumbers()
        .then((e) => setFreeEntitiesCount((e.freeEntityNumbers || []).length))
        .catch(() => {});
    }

    if (isAdmin || permissions['snapshots.read']) {
      api
        .listSnapshots()
        .then((s) => setSnapCount(s.totalCount || 0))
        .catch(() => {});
    }

    if (isAdmin || permissions['audit']) {
      api
        .queryAuditLogs({ page: 0, size: 5 })
        .then((a) => setRecentAudits(a.items || []))
        .catch(() => {});
    }
  }, [isAdmin, permissions, permissionsLoaded]);

  useEffect(() => {
    if (!isAdmin) return;
    const poll = () => {
      api
        .getActiveSessions()
        .then(setActiveSessions)
        .catch(() => {});
    };
    poll();
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') poll();
    }, 25_000);
    return () => window.clearInterval(id);
  }, [isAdmin]);

  useEffect(() => {
    if (!permissionsLoaded || !can('ccp')) {
      setCcpSummary(null);
      return;
    }
    api.getCcpSummary().then(setCcpSummary).catch(() => {});
    const stop = subscribeCcpStream('', (ev) => {
      if (ev.summary) setCcpSummary(ev.summary);
    });
    return stop;
  }, [isAdmin, permissions, permissionsLoaded]);

  useEffect(() => {
    if (!unusedSyncing) return;
    const id = window.setInterval(() => {
      api
        .getUnusedStatus()
        .then((st) => {
          if (!st.running) {
            setUnusedSyncing(false);
            loadUnusedPreview();
          }
        })
        .catch(() => {});
    }, 2200);
    return () => window.clearInterval(id);
  }, [unusedSyncing]);

  const handleRefreshUnused = () => {
    if (unusedSyncing) return;
    setUnusedSyncing(true);
    api
      .triggerUnusedSync({ mode: 'INCREMENTAL' })
      .then((st) => {
        if (!st.running) {
          setUnusedSyncing(false);
          loadUnusedPreview();
        }
      })
      .catch(() => setUnusedSyncing(false));
  };

  const showUnifiedSearch =
    (realRole === 'ADMIN' || realRole === 'OPERATOR') &&
    can('lookup') &&
    (previewRole === 'ADMIN' || previewRole === 'OPERATOR');

  const hasActiveSearchFilter = sourceMode !== 'ALL' || custFilter !== '전체';

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!showUnifiedSearch) return;
    onGlobalSearch({
      query: query.trim(),
      customerName: custFilter,
      sourceMode,
      nonce: Date.now(),
    });
  };

  const ccpByCustomer = useMemo(() => {
    const m = new Map<string, CcpSummaryResponse['centers'][number]>();
    (ccpSummary?.centers || []).forEach((c) => m.set(c.customerName, c));
    return m;
  }, [ccpSummary]);

  const managerCenter = useMemo(() => {
    const assigned = user?.centerScoped
      ? user?.assignedCustomers?.[0] || prefs.ccpSelectedCustomer
      : prefs.ccpSelectedCustomer;
    if (assigned && ccpByCustomer.has(assigned)) return ccpByCustomer.get(assigned)!;
    return ccpSummary?.centers?.[0] || null;
  }, [user, prefs.ccpSelectedCustomer, ccpByCustomer, ccpSummary]);

  const gt = ccpSummary?.globalTotals;

  const shortcutItems = useMemo(() => {
    const items: { tab: NavTabId; label: string; icon: React.ReactNode }[] = [];
    if (previewRole === 'ADMIN') {
      items.push(
        { tab: 'admin-users', label: '계정 · 권한 관리', icon: <Users size={14} /> },
        { tab: 'admin-infra', label: '포탈 관리', icon: <ServerCog size={14} /> },
        { tab: 'provision', label: '내선 · CTI', icon: <Cpu size={14} /> },
        { tab: 'person', label: '상담사 관리/배정', icon: <Users size={14} /> },
        { tab: 'snapshots', label: '스냅샷 · 복구', icon: <History size={14} /> },
        { tab: 'admin-requests', label: '임시 권한 요청', icon: <ShieldCheck size={14} /> }
      );
      return items;
    }
    if (previewRole === 'OPERATOR') {
      if (can('provision.read')) items.push({ tab: 'provision', label: '내선 · CTI', icon: <Cpu size={14} /> });
      if (can('person.manage') || can('person.read') || can('agentgroup.manage')) {
        items.push({ tab: 'person', label: '상담사 관리/배정', icon: <Users size={14} /> });
      }
      if (can('dialplan.read')) items.push({ tab: 'dialplan', label: '선번장', icon: <Table2 size={14} /> });
      if (can('lookup')) items.push({ tab: 'lookup', label: '통합 조회', icon: <Search size={14} /> });
      if (can('person.temp_grant')) items.push({ tab: 'admin-requests', label: '임시 권한 요청', icon: <ShieldCheck size={14} /> });
      if (can('audit')) items.push({ tab: 'audit', label: '감사 로그', icon: <ScrollText size={14} /> });
      return items;
    }
    if (can('person.read') || can('person.manage') || can('agentgroup.manage')) {
      items.push({ tab: 'person', label: '상담사 관리/배정', icon: <Users size={14} /> });
    }
    if (can('ccp')) {
      items.push({ tab: 'ccp', label: '실시간 모니터링', icon: <Activity size={14} /> });
    }
    if (can('dialplan.read')) {
      items.push({ tab: 'dialplan', label: '선번장 조회', icon: <Table2 size={14} /> });
    }
    return items;
  }, [previewRole, permissions, isAdmin]);

  const getWidgetLabel = (id: DashboardWidgetId): string => {
    if (id === 'kpi-overview' && !can('ccp')) return '인프라 운영 현황';
    return WIDGET_LABELS[id];
  };

  const isWidgetPermitted = (id: DashboardWidgetId): boolean => {
    if (previewRole !== realRole && isAdmin) {
      if (previewRole === 'OPERATOR') {
        return ['kpi-overview', 'quick-actions', 'unused-resources', 'favorite-centers', 'ccp-global', 'dialplan-status'].includes(id);
      }
      if (previewRole === 'STAFF') {
        return ['ccp-center', 'quick-actions'].includes(id);
      }
      if (previewRole === 'VIEWER') {
        return ['ccp-center', 'dialplan-status', 'quick-actions'].includes(id);
      }
    }
    switch (id) {
      case 'unused-resources':
        return can('lookup') && can('unused.read');
      case 'recent-audits':
        return can('audit');
      case 'dialplan-status':
        return can('dialplan.read');
      case 'ccp-global':
        return can('ccp') && !user?.centerScoped && !user?.restrictToAssigned && realRole !== 'STAFF';
      case 'ccp-center':
        return can('ccp');
      case 'kpi-overview':
        return (
          isAdmin ||
          (!user?.centerScoped &&
            !user?.restrictToAssigned &&
            realRole !== 'STAFF' &&
            (can('ccp') || can('dialplan.read') || can('snapshots.read')))
        );
      case 'favorite-centers':
        return can('ccp') && !user?.centerScoped && !user?.restrictToAssigned && realRole !== 'STAFF';
      case 'quick-actions':
        return shortcutItems.length > 0;
      default:
        return true;
    }
  };

  const baseDefaults = useMemo(() => defaultDashboardWidgets(previewRole), [previewRole]);

  const resolvedWidgets = useMemo(() => {
    const useCustomList = !isAdmin || previewRole === 'ADMIN';
    const saved =
      useCustomList && Array.isArray(prefs.dashboardWidgets) && prefs.dashboardWidgets.length > 0
        ? prefs.dashboardWidgets
        : baseDefaults;
    const seen = new Set<DashboardWidgetId>();
    const list: DashboardWidgetPref[] = [];
    for (const item of saved) {
      if (!item?.id || seen.has(item.id) || !WIDGET_LABELS[item.id]) continue;
      if (!isWidgetPermitted(item.id)) continue;
      seen.add(item.id);
      list.push({
        id: item.id,
        visible: item.visible !== false,
        span: item.span === 'full' ? 'full' : 'half',
      });
    }
    for (const def of baseDefaults) {
      if (!seen.has(def.id) && isWidgetPermitted(def.id)) {
        seen.add(def.id);
        list.push({ ...def });
      }
    }
    return list;
  }, [isAdmin, previewRole, prefs.dashboardWidgets, baseDefaults, permissions, shortcutItems]);

  const updateDashboardWidgets = (updater: (cur: DashboardWidgetPref[]) => DashboardWidgetPref[]) => {
    if (!onSavePrefs) return;
    onSavePrefs({ ...prefs, dashboardWidgets: updater(resolvedWidgets) });
  };

  const moveWidget = (id: DashboardWidgetId, delta: -1 | 1) => {
    updateDashboardWidgets((cur) => {
      const idx = cur.findIndex((w) => w.id === id);
      if (idx < 0) return cur;
      let target = idx + delta;
      while (target >= 0 && target < cur.length && !cur[target].visible) {
        target += delta;
      }
      if (target < 0 || target >= cur.length) return cur;
      const copy = [...cur];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  };

  const toggleWidgetVisible = (id: DashboardWidgetId) => {
    updateDashboardWidgets((cur) =>
      cur.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w))
    );
  };

  const toggleWidgetSpan = (id: DashboardWidgetId) => {
    updateDashboardWidgets((cur) =>
      cur.map((w) => (w.id === id ? { ...w, span: w.span === 'full' ? 'half' : 'full' } : w))
    );
  };

  const resetWidgets = () => {
    if (!onSavePrefs) return;
    onSavePrefs({ ...prefs, dashboardWidgets: defaultDashboardWidgets(previewRole) });
  };

  const toggleExpand = (id: DashboardWidgetId) => {
    setExpandedCards((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderWidgetBody = (id: DashboardWidgetId) => {
    const expanded = Boolean(expandedCards[id]);

    switch (id) {
      case 'kpi-overview': {
        const canCcp = can('ccp');
        const waitingText = ccpSummary?.statServerConnected ? `대기 ${gt?.totalWaitingCalls ?? 0}` : '오프라인';
        return (
          <>
            <div className="dash-card-head">
              <span className="dash-card-title">
                <span className="dash-card-icon is-indigo">
                  <LayoutDashboard size={14} />
                </span>
                {canCcp ? '실시간 운영 현황' : '인프라 운영 현황'}
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {isAdmin && previewRole === 'ADMIN' && (
                  <button
                    type="button"
                    className={`live-session-chip${(activeSessions?.totalCount ?? 0) === 0 ? ' is-empty' : ''}`}
                    style={{ height: 22, padding: '0 8px', fontSize: 11 }}
                    onClick={() => setSessionsModalOpen(true)}
                  >
                    <span className={`live-session-dot ${(activeSessions?.totalCount ?? 0) > 0 ? 'is-online' : ''}`} />
                    <span className="mono">접속 {activeSessions?.totalCount ?? 0}명</span>
                  </button>
                )}
                {canCcp && (
                  <span className={`pill ${ccpSummary?.statServerConnected ? 'ok' : 'neutral'}`}>
                    <span className="dot" />
                    {ccpSummary?.statServerConnected ? 'LIVE' : '대기'}
                  </span>
                )}
              </div>
            </div>

            <button type="button" className="dash-hero-stat" onClick={() => toggleExpand('kpi-overview')}>
              <span>
                {canCcp
                  ? `운영 중 센터 ${centerStats.active} · 실시간 모니터링 ${waitingText}`
                  : can('dialplan.read')
                    ? `운영 중 센터 ${centerStats.active} · 고객사 ${customers.length}개`
                    : `등록 고객사 ${customers.length}개`}
              </span>
              {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </button>

            {(can('snapshots.read') || can('dialplan.read')) && (
              <div className="dash-stat-pair">
                {can('snapshots.read') && (
                  <button
                    type="button"
                    className="dash-stat-box is-clickable"
                    onClick={() => onNavigate('snapshots')}
                  >
                    <span className="dash-stat-label">Config 스냅샷</span>
                    <span className="dash-stat-value mono">{snapCount}</span>
                  </button>
                )}
                {can('dialplan.read') && (
                  <button
                    type="button"
                    className="dash-stat-box is-clickable"
                    onClick={() => onNavigate('dialplan')}
                  >
                    <span className="dash-stat-label">미할당 Entity</span>
                    <span className="dash-stat-value mono">{freeEntitiesCount}</span>
                  </button>
                )}
              </div>
            )}

            {expanded && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  padding: '9px 11px',
                  borderRadius: 9,
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--border)',
                  fontSize: 12,
                  color: 'var(--muted)',
                }}
              >
                {can('dialplan.read') && (
                  <div>
                    • 선번장: 테스트 <strong>{centerStats.test}</strong> · 종료 <strong>{centerStats.closed}</strong> · 총 회선 <strong>{centerStats.lines}</strong>
                  </div>
                )}
                <div>
                  • Config 고객사 카탈로그: <strong>{customers.length}</strong>개
                </div>
                {canCcp && ccpSummary?.statServerConnected && gt && (
                  <div>
                    • CCP 로그인 <strong>{gt.totalLoggedInAgents}</strong>명 · 통화 <strong>{gt.totalOnCallAgents}</strong>명 · 경보 <strong>{gt.alertCentersCount}</strong>센터
                  </div>
                )}
              </div>
            )}

            <button type="button" className="dash-expand-btn" onClick={() => toggleExpand('kpi-overview')}>
              <span>{expanded ? '상세 지표 접기' : '상세 지표 보기'}</span>
              {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
          </>
        );
      }

      case 'quick-actions': {
        const primaryTwo = shortcutItems.slice(0, 2);
        const visibleList = expanded ? shortcutItems : primaryTwo;
        return (
          <>
            <div className="dash-card-head">
              <span className="dash-card-title">
                <span className="dash-card-icon is-violet">
                  <ShieldCheck size={14} />
                </span>
                주요 바로가기
              </span>
              <span className="chip">{shortcutItems.length}개 기능</span>
            </div>

            {shortcutItems.length > 0 && (
              <button type="button" className="dash-hero-stat" onClick={() => toggleExpand('quick-actions')}>
                <span>{shortcutItems[0].label} 등 {shortcutItems.length}개 기능</span>
                {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: visibleList.length > 1 ? '1fr 1fr' : '1fr', gap: 8 }}>
              {visibleList.map((it) => (
                <button
                  key={it.tab}
                  type="button"
                  className="dash-shortcut-pill"
                  onClick={() => onNavigate(it.tab)}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {it.icon}
                    <span>{it.label}</span>
                  </span>
                  <ChevronRight size={13} style={{ color: 'var(--muted)' }} />
                </button>
              ))}
            </div>

            {shortcutItems.length > 2 && (
              <button type="button" className="dash-expand-btn" onClick={() => toggleExpand('quick-actions')}>
                <span>{expanded ? '간략히 보기' : '전체 기능 보기'}</span>
                {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </button>
            )}
          </>
        );
      }

      case 'recent-audits': {
        const visibleAudits = expanded ? recentAudits : recentAudits.slice(0, 2);
        return (
          <>
            <div className="dash-card-head">
              <span className="dash-card-title">
                <span className="dash-card-icon is-amber">
                  <ScrollText size={14} />
                </span>
                최근 운영 이력
              </span>
              <button type="button" className="dash-expand-btn" onClick={() => onNavigate('audit')}>
                <span>전체 보기</span>
                <ChevronRight size={13} />
              </button>
            </div>

            {visibleAudits.length === 0 ? (
              <div className="dash-stat-box">
                <span className="dash-stat-label">최근 기록된 감사 이력이 없습니다.</span>
              </div>
            ) : (
              <div className="dash-audit-list">
                {visibleAudits.map((a) => (
                  <div key={a.id} className="dash-audit-row">
                    <div className="dash-audit-row-top">
                      <span className="dash-audit-icon">
                        <ScrollText size={12} />
                      </span>
                      <span className="dash-audit-title">
                        {a.action} {a.target} ({a.operatorUsername})
                      </span>
                      <span className="mono dash-audit-time">{a.createdAt}</span>
                    </div>
                    {expanded && a.detail && (
                      <div className="dash-audit-detail">{a.detail}</div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {recentAudits.length > 2 && (
              <button type="button" className="dash-expand-btn" onClick={() => toggleExpand('recent-audits')}>
                <span>{expanded ? '간략히 보기' : `최근 ${recentAudits.length}건 펼치기`}</span>
                {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </button>
            )}
          </>
        );
      }

      case 'ccp-global':
        return (
          <>
            <div className="dash-card-head">
              <span className="dash-card-title">
                <span className="dash-card-icon is-cyan">
                  <Activity size={14} />
                </span>
                전체 센터 실시간 모니터링
              </span>
              <button type="button" className="dash-expand-btn" onClick={() => onNavigate('ccp')}>
                <span>모니터링 열기</span>
                <ChevronRight size={13} />
              </button>
            </div>

            {!gt ? (
              <div className="dash-stat-box">
                <span className="dash-stat-label">Stat Server 데이터 수신 대기 중...</span>
              </div>
            ) : (
              <>
                <div className="dash-stat-pair">
                  <div className="dash-stat-box">
                    <span className="dash-stat-label">대기호 (최장 {gt.maxWaitTimeSec}s)</span>
                    <span className="dash-stat-value mono">{gt.totalWaitingCalls}</span>
                  </div>
                  <div className="dash-stat-box">
                    <span className="dash-stat-label">평균 SLA · 경보</span>
                    <span className="dash-stat-value mono">
                      {gt.avgSlaPercent}% <span style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>({gt.alertCentersCount})</span>
                    </span>
                  </div>
                </div>

                {expanded && (
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '8px 11px',
                      borderRadius: 9,
                      background: 'var(--surface-alt)',
                      border: '1px solid var(--border)',
                      fontSize: 12,
                      color: 'var(--muted)',
                    }}
                  >
                    <span>상담사 {gt.totalLoggedInAgents}명 (대기 {gt.totalWaitAgents} · 통화 {gt.totalOnCallAgents})</span>
                    <span>인입 {gt.totalEnteredCalls} / 응답 {gt.totalAnsweredCalls}</span>
                  </div>
                )}

                <button type="button" className="dash-expand-btn" onClick={() => toggleExpand('ccp-global')}>
                  <span>{expanded ? '상세 지표 접기' : '상세 지표 보기'}</span>
                  {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>
              </>
            )}
          </>
        );

      case 'favorite-centers':
        return (
          <>
            <div className="dash-card-head">
              <span className="dash-card-title">
                <span className="dash-card-icon is-coral">
                  <Search size={14} />
                </span>
                관심 고객사 실시간 현황
              </span>
              <span className="chip">{prefs.favoriteCustomers.length}개</span>
            </div>

            {prefs.favoriteCustomers.length === 0 ? (
              <div className="dash-stat-box">
                <span className="dash-stat-label">
                  개인 설정에서 관심 고객사를 등록하면 실시간 지표가 표시됩니다.
                </span>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {(expanded ? prefs.favoriteCustomers : prefs.favoriteCustomers.slice(0, 3)).map((fc) => {
                  const cs = ccpByCustomer.get(fc);
                  return (
                    <button
                      key={fc}
                      type="button"
                      className="dash-shortcut-pill"
                      onClick={() =>
                        showUnifiedSearch
                          ? onGlobalSearch({ query: '', customerName: fc, sourceMode: 'ALL', nonce: Date.now() })
                          : onNavigate('ccp')
                      }
                    >
                      <strong>{fc}</strong>
                      <span className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                        {cs ? `대기 ${cs.waitingCalls} · 통화 ${cs.onCallAgents} · SLA ${cs.slaPercent}%` : '보기'}
                      </span>
                    </button>
                  );
                })}
                {prefs.favoriteCustomers.length > 3 && (
                  <button type="button" className="dash-expand-btn" onClick={() => toggleExpand('favorite-centers')}>
                    <span>{expanded ? '접기' : `전체 ${prefs.favoriteCustomers.length}개 보기`}</span>
                    {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </button>
                )}
              </div>
            )}
          </>
        );

      case 'ccp-center':
        return (
          <>
            <div className="dash-card-head">
              <span className="dash-card-title">
                <span className="dash-card-icon is-cyan">
                  <Activity size={14} />
                </span>
                {managerCenter?.customerName || user?.assignedCustomers?.[0] || '센터'} 실시간 모니터링
              </span>
              {can('ccp') && (
                <button type="button" className="dash-expand-btn" onClick={() => onNavigate('ccp')}>
                  <span>모니터링 열기</span>
                  <ChevronRight size={13} />
                </button>
              )}
            </div>

            {managerCenter ? (
              <>
                <div className="dash-stat-pair">
                  <div className="dash-stat-box">
                    <span className="dash-stat-label">대기호</span>
                    <span className="dash-stat-value mono">{managerCenter.waitingCalls}</span>
                  </div>
                  <div className="dash-stat-box">
                    <span className="dash-stat-label">SLA</span>
                    <span className="dash-stat-value mono">{managerCenter.slaPercent}%</span>
                  </div>
                </div>
                {expanded && (
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '8px 11px',
                      borderRadius: 9,
                      background: 'var(--surface-alt)',
                      border: '1px solid var(--border)',
                      fontSize: 12,
                      color: 'var(--muted)',
                    }}
                  >
                    <span>대기 {managerCenter.waitAgents}명</span>
                    <span>통화 {managerCenter.onCallAgents} / 후처리 {managerCenter.acwAgents}</span>
                  </div>
                )}
                <button type="button" className="dash-expand-btn" onClick={() => toggleExpand('ccp-center')}>
                  <span>{expanded ? '상세 지표 접기' : '상세 지표 보기'}</span>
                  {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>
              </>
            ) : (
              <div className="dash-stat-box">
                <span className="dash-stat-label">센터 배정 정보 또는 Stat Server 연결 상태를 확인하세요.</span>
              </div>
            )}
          </>
        );

      case 'dialplan-status':
        return (
          <>
            <div className="dash-card-head">
              <span className="dash-card-title">
                <span className="dash-card-icon is-indigo">
                  <Table2 size={14} />
                </span>
                선번장 현황
              </span>
              {can('dialplan.read') && (
                <button type="button" className="dash-expand-btn" onClick={() => onNavigate('dialplan')}>
                  <span>조회</span>
                  <ChevronRight size={13} />
                </button>
              )}
            </div>
            <div className="dash-stat-pair">
              <div className="dash-stat-box">
                <span className="dash-stat-label">운영 중 센터</span>
                <span className="dash-stat-value mono">{centerStats.active}</span>
              </div>
              <div className="dash-stat-box">
                <span className="dash-stat-label">전체 회선</span>
                <span className="dash-stat-value mono">{centerStats.lines}</span>
              </div>
            </div>
          </>
        );

      case 'unused-resources': {
        const topItems = unusedPreview?.items || [];
        return (
          <>
            <div className="dash-card-head">
              <span className="dash-card-title">
                <span className="dash-card-icon is-amber">
                  <Clock size={14} />
                </span>
                장기 미사용 자원
              </span>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  className="btn xs"
                  disabled={unusedSyncing}
                  onClick={handleRefreshUnused}
                  title={unusedPreview?.lastSyncAt ? `마지막 동기화: ${unusedPreview.lastSyncAt}` : '미사용 자원 새로고침'}
                >
                  <RefreshCw size={11} className={unusedSyncing ? 'spin' : undefined} />
                </button>
                <button
                  type="button"
                  className="dash-expand-btn"
                  onClick={() =>
                    onGlobalSearch({
                      query: '',
                      customerName: '전체',
                      sourceMode: 'ALL',
                      nonce: Date.now(),
                      targetMode: 'unused',
                    })
                  }
                >
                  <span>전체 보기</span>
                  <ChevronRight size={13} />
                </button>
              </div>
            </div>

            {topItems.length === 0 ? (
              <div className="dash-stat-box">
                <span className="dash-stat-label">
                  {unusedSyncing ? '활동 이력 수집 중...' : '표시할 장기 미사용 자원이 없습니다.'}
                </span>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {topItems.slice(0, 4).map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    className="dash-shortcut-pill"
                    onClick={() =>
                      onGlobalSearch({
                        query: it.resourceKey,
                        customerName: it.customerName || '전체',
                        sourceMode: 'ALL',
                        nonce: Date.now(),
                        targetMode: 'search',
                      })
                    }
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0, overflow: 'hidden' }}>
                      <span className="mono" style={{ fontWeight: 700 }}>{it.resourceKey}</span>
                      {it.displayName && it.displayName !== it.resourceKey && (
                        <span style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {it.displayName}
                        </span>
                      )}
                      {it.customerName && (
                        <span style={{ fontSize: 11, color: 'var(--muted)', whiteSpace: 'nowrap' }}>
                          · {it.customerName}
                        </span>
                      )}
                    </span>
                    <UnusedIdleBadge item={it} compact />
                  </button>
                ))}
              </div>
            )}
          </>
        );
      }
    }
  };

  return (
    <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
      <div className="dash-home-wrap">
        {/* INDIGO-VIOLET HERO BANNER (Finti Aesthetic) */}
        <div className="dash-finti-hero">
          <div className="dash-finti-hero-top">
            <div className="dash-greeting">
              <div>안녕하세요, {user?.displayName || user?.username}님.</div>
              <div className="dash-greeting-sub">
                {showUnifiedSearch
                  ? '무엇을 조회하거나 관리할까요?'
                  : user?.centerScoped && user?.assignedCustomers?.length
                    ? `${user.assignedCustomers[0]} 운영 현황입니다.`
                    : '오늘의 운영 현황을 확인해 보세요.'}
              </div>
            </div>

            <div className="dash-topbar">
              {isAdmin && (
                <select
                  className="select sm dash-hero-select"
                  value={previewRole}
                  onChange={(e) => {
                    const next = e.target.value as RoleKind;
                    setPreviewRole(next);
                    if (next !== 'ADMIN') setCustomizing(false);
                  }}
                  title="대시보드 소속/역할 뷰 전환"
                >
                  <option value="ADMIN">관리자(슈퍼) 뷰</option>
                  <option value="OPERATOR">운영자(DS지원팀) 뷰</option>
                  <option value="STAFF">매니저(센터 담당) 뷰</option>
                  <option value="VIEWER">일반/협력사 뷰</option>
                </select>
              )}
              {onSavePrefs && (!isAdmin || previewRole === 'ADMIN') && (
                <button
                  type="button"
                  className={`btn sm dash-hero-btn ${customizing ? 'is-active' : ''}`}
                  onClick={() => setCustomizing((v) => !v)}
                >
                  {customizing ? <Check size={12} /> : <SlidersHorizontal size={12} />}
                  <span>{customizing ? '편집 완료' : '대시보드 커스텀'}</span>
                </button>
              )}
            </div>
          </div>

          {showUnifiedSearch && (
            <form onSubmit={submitSearch} style={{ display: 'flex', flexDirection: 'column' }}>
              <div className="dash-search-row">
                <div className="dash-search-pill">
                  <input
                    className="dash-search-input"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="번호, 이름, 센터명을 입력하세요... (예: 31001)"
                  />
                  <button
                    type="button"
                    className={`dash-inline-filter-btn${filterOpen || hasActiveSearchFilter ? ' is-active' : ''}`}
                    onClick={() => setFilterOpen((v) => !v)}
                  >
                    <span>상세 필터</span>
                    {hasActiveSearchFilter && <span className="dash-inline-dot" />}
                    {filterOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </button>
                  <button type="submit" className="dash-search-submit" title="통합 검색">
                    <Search size={18} strokeWidth={2.2} />
                  </button>
                </div>
              </div>

              <div className={`dash-hero-filter-collapse${filterOpen ? ' is-open' : ''}`}>
                <div className="dash-hero-filter-collapse-inner">
                  <div className="dash-filter-drawer">
                    <span className="dash-filter-label">검색 범위</span>
                    <SegmentedTabs
                      value={sourceMode}
                      onChange={setSourceMode}
                      ariaLabel="검색 범위"
                      items={[
                        { value: 'ALL', label: '전체' },
                        { value: 'CONFIG', label: 'Config' },
                        { value: 'DIALPLAN', label: '선번장' },
                      ]}
                    />

                    <span className="dash-filter-label" style={{ marginLeft: 4 }}>고객사</span>
                    <select
                      className="select sm"
                      style={{ width: 185 }}
                      value={custFilter}
                      onChange={(e) => setCustFilter(e.target.value)}
                    >
                      <option value="전체">전체 고객사</option>
                      {customers.map((c) => (
                        <option key={c.name} value={c.name}>{c.name}</option>
                      ))}
                    </select>

                    {hasActiveSearchFilter && (
                      <button
                        type="button"
                        className="btn xs dash-filter-reset-btn"
                        style={{ marginLeft: 'auto' }}
                        onClick={() => {
                          setSourceMode('ALL');
                          setCustFilter('전체');
                        }}
                      >
                        <RotateCcw size={11} /> 필터 초기화
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </form>
          )}
        </div>

        {/* CUSTOMIZE TRAY */}
        {customizing && (
          <div
            className="card"
            style={{
              padding: '10px 14px',
              borderColor: 'var(--primary)',
              background: 'var(--surface-alt)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 10,
              flexWrap: 'wrap',
              borderRadius: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, fontWeight: 700, marginRight: 4 }}>표시할 위젯:</span>
              {resolvedWidgets.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  className={`btn xs ${w.visible ? 'primary' : ''}`}
                  onClick={() => toggleWidgetVisible(w.id)}
                >
                  {w.visible ? <Eye size={11} /> : <EyeOff size={11} />}
                  {getWidgetLabel(w.id)}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="btn xs" onClick={resetWidgets}>
                <RotateCcw size={11} /> 기본 배치 초기화
              </button>
              <button type="button" className="btn xs primary" onClick={() => setCustomizing(false)}>
                <Check size={11} /> 편집 완료
              </button>
            </div>
          </div>
        )}

        {/* SIMPLIFIED CUSTOMIZABLE 2-COLUMN WIDGET GRID */}
        <div className="dash-widgets-grid">
          {resolvedWidgets
            .filter((w) => w.visible)
            .map((w, idx, visibleArr) => (
              <div
                key={w.id}
                className={`card dash-widget-card ${w.span === 'full' ? 'is-full' : ''} ${customizing ? 'is-editing' : ''}`}
              >
                {customizing && (
                  <div className="dash-widget-edit-bar">
                    <span style={{ fontWeight: 700 }}>{getWidgetLabel(w.id)}</span>
                    <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                      <button
                        type="button"
                        className="btn xs"
                        disabled={idx === 0}
                        onClick={() => moveWidget(w.id, -1)}
                        title="앞으로 이동"
                      >
                        <ArrowLeft size={10} />
                      </button>
                      <button
                        type="button"
                        className="btn xs"
                        disabled={idx === visibleArr.length - 1}
                        onClick={() => moveWidget(w.id, 1)}
                        title="뒤로 이동"
                      >
                        <ArrowRight size={10} />
                      </button>
                      <button
                        type="button"
                        className="btn xs"
                        onClick={() => toggleWidgetSpan(w.id)}
                        title="카드 너비 전환 (1칸 / 전체)"
                      >
                        {w.span === 'full' ? <Minimize2 size={10} /> : <Maximize2 size={10} />}
                        {w.span === 'full' ? '전체' : '1칸'}
                      </button>
                      <button
                        type="button"
                        className="btn xs danger"
                        onClick={() => toggleWidgetVisible(w.id)}
                        title="위젯 숨기기"
                      >
                        <EyeOff size={10} /> 숨김
                      </button>
                    </div>
                  </div>
                )}
                {renderWidgetBody(w.id)}
              </div>
            ))}
        </div>
      </div>

      {isAdmin && (
        <ActiveSessionsModal
          open={sessionsModalOpen}
          onClose={() => setSessionsModalOpen(false)}
          onSessionsUpdated={setActiveSessions}
        />
      )}
    </div>
  );
};

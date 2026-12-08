import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Clock,
  ExternalLink,
  Globe,
  Layers,
  Lock,
  RefreshCw,
  Sparkles,
  UserPlus,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { CenterSpotlightPicker } from '../components/CenterSpotlightPicker';
import { SegmentedTabs, SegmentedTabItem } from '../components/SegmentedTabs';
import { PersonPage } from './PersonPage';
import { AgentGroupPage } from './AgentGroupPage';
import { CustomerDto } from '../types/portal';
import { openExternalUrl } from '../utils/externalLinks';

export type PersonWorkspaceTab = 'manage' | 'groups';

interface Props {
  customers: CustomerDto[];
  canReadPerson: boolean;
  canManagePerson: boolean;
  canManageAgentGroup: boolean;
  canReadAp?: boolean;
  canUnusedRead?: boolean;
  initialSubTab?: PersonWorkspaceTab;
}

const formatCountdown = (totalSec: number) => {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
};

export const PersonWorkspacePage: React.FC<Props> = ({
  customers,
  canReadPerson,
  canManagePerson,
  canManageAgentGroup,
  canReadAp = false,
  canUnusedRead = false,
  initialSubTab,
}) => {
  const { user } = useAuth();

  const canShowManage = canReadPerson || canManagePerson;
  const canShowGroups = canManageAgentGroup;

  const allowedCustomers = useMemo(() => {
    if (user?.restrictToAssigned && user.role !== 'ADMIN') {
      const allowed = new Set((user.assignedCustomers || []).map((c) => c.trim().toLowerCase()));
      return customers.filter((c) => allowed.has(c.name.trim().toLowerCase()));
    }
    return customers;
  }, [customers, user]);

  const [selectedCenter, setSelectedCenter] = useState<string>('');
  const [activeTab, setActiveTab] = useState<PersonWorkspaceTab>(() => {
    if (initialSubTab === 'groups' && canShowGroups) return 'groups';
    if (canShowManage) return 'manage';
    return 'groups';
  });
  const [visitedTabs, setVisitedTabs] = useState<Record<PersonWorkspaceTab, boolean>>(() => ({
    manage: (initialSubTab !== 'groups' && canShowManage) || !canShowGroups,
    groups: initialSubTab === 'groups' ? canShowGroups : !canShowManage && canShowGroups,
  }));

  // Child coordination state
  const [personCreateNonce, setPersonCreateNonce] = useState(0);
  const [groupRefreshNonce, setGroupRefreshNonce] = useState(0);
  const [personMutatedNonce, setPersonMutatedNonce] = useState(0);
  const [personBusy, setPersonBusy] = useState(false);
  const [groupBusy, setGroupBusy] = useState(false);
  const [personDirtyCount, setPersonDirtyCount] = useState(0);
  const [groupDirtyCount, setGroupDirtyCount] = useState(0);
  const [groupSummary, setGroupSummary] = useState<{ groups: number; agents: number } | null>(null);
  const [tempGrantState, setTempGrantState] = useState<{ hasTempGrant: boolean; tempRemainingSec: number }>({
    hasTempGrant: false,
    tempRemainingSec: 0,
  });

  // Auto-select single allowed center or fall back when customer access changes
  useEffect(() => {
    if (!selectedCenter && allowedCustomers.length === 1) {
      setSelectedCenter(allowedCustomers[0].name);
    } else if (
      selectedCenter &&
      allowedCustomers.length > 0 &&
      !allowedCustomers.some((c) => c.name === selectedCenter)
    ) {
      setSelectedCenter(allowedCustomers[0].name);
    }
  }, [allowedCustomers, selectedCenter]);

  // Keep active sub-tab valid if permissions change dynamically
  useEffect(() => {
    if (activeTab === 'manage' && !canShowManage && canShowGroups) {
      setActiveTab('groups');
      setVisitedTabs((prev) => (prev.groups ? prev : { ...prev, groups: true }));
    } else if (activeTab === 'groups' && !canShowGroups && canShowManage) {
      setActiveTab('manage');
      setVisitedTabs((prev) => (prev.manage ? prev : { ...prev, manage: true }));
    }
  }, [activeTab, canShowManage, canShowGroups]);

  const selectedCustomer = useMemo(
    () => allowedCustomers.find((c) => c.name === selectedCenter) || null,
    [allowedCustomers, selectedCenter]
  );
  const selectedCenterApUrl = (selectedCustomer?.apUrl || '').trim();

  const tabItems = useMemo(() => {
    const items: SegmentedTabItem<PersonWorkspaceTab>[] = [];
    if (canShowManage) {
      items.push({
        value: 'manage',
        label: (
          <>
            <Users size={12} /> 상담사 관리
          </>
        ),
      });
    }
    if (canShowGroups) {
      items.push({
        value: 'groups',
        label: (
          <>
            <Layers size={12} /> Agent Group 배정
          </>
        ),
      });
    }
    return items;
  }, [canShowManage, canShowGroups]);

  const handleTabChange = (nextTab: PersonWorkspaceTab) => {
    setActiveTab(nextTab);
    setVisitedTabs((prev) => (prev[nextTab] ? prev : { ...prev, [nextTab]: true }));
  };

  const anyBusy = personBusy || groupBusy;

  const handleReturnToCenterPicker = useCallback(() => {
    if (allowedCustomers.length <= 1) return;
    if (
      (personDirtyCount > 0 || groupDirtyCount > 0) &&
      !window.confirm('저장하지 않은 변경사항이 있습니다. 센터 선택으로 이동하면 변경사항이 초기화됩니다. 계속할까요?')
    ) {
      return;
    }
    setSelectedCenter('');
  }, [allowedCustomers.length, personDirtyCount, groupDirtyCount]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Unified Sub-Header: Title Left | Tabs Center & Context Actions Right (after center picked) */}
      <div className={selectedCustomer ? 'sub-header person-sub-header' : 'sub-header'}>
        <div className="block-title-group" style={{ minWidth: 0 }}>
          <span className="block-title">상담사 관리/배정</span>

          {selectedCustomer && (
            <>
              <span className="person-center-pill">
                <Building2 size={13} style={{ color: 'var(--primary)' }} />
                <span>
                  {selectedCustomer.name}
                  {selectedCustomer.floor ? ` (${selectedCustomer.floor})` : ''}
                </span>
              </span>
              {allowedCustomers.length > 1 && (
                <button
                  type="button"
                  className="prov-center-back-btn"
                  disabled={anyBusy}
                  onClick={handleReturnToCenterPicker}
                  title="센터 선택 화면으로 돌아가기"
                >
                  <ArrowLeft size={13} /> 센터 선택으로
                </button>
              )}
            </>
          )}
        </div>

        {selectedCustomer && (
          <div className="person-sub-header-center">
            <SegmentedTabs
              value={activeTab}
              onChange={handleTabChange}
              ariaLabel="상담사 관리 및 배정 탭"
              items={tabItems}
            />
          </div>
        )}

        {selectedCustomer && (
          <div className="person-sub-header-right">
            <button
              type="button"
              className={`portal-link-cta is-ap${selectedCenterApUrl ? '' : ' is-disabled'}`}
              disabled={!selectedCenterApUrl}
              onClick={() => openExternalUrl(selectedCenterApUrl)}
              title={
                selectedCenterApUrl
                  ? `${selectedCustomer.name} AP 페이지 열기 (${selectedCenterApUrl})`
                  : '선번장 또는 연결 관리에 AP URL이 등록되지 않은 센터입니다.'
              }
            >
              <Globe size={14} />
              <span>{selectedCenterApUrl ? 'AP 바로가기' : 'AP 미등록'}</span>
              {selectedCenterApUrl && <ExternalLink size={12} />}
            </button>

            {activeTab === 'manage' && (
              canManagePerson ? (
                <button
                  type="button"
                  className="person-register-cta"
                  onClick={() => setPersonCreateNonce((n) => n + 1)}
                >
                  <UserPlus size={15} strokeWidth={2.3} />
                  <span>신규생성</span>
                  <Sparkles size={13} />
                </button>
              ) : tempGrantState.hasTempGrant ? (
                <span className="pill ok" style={{ fontSize: 11.5, gap: 5 }}>
                  <Clock size={12} />
                  임시 수정 가능 ({formatCountdown(tempGrantState.tempRemainingSec)})
                </span>
              ) : (
                <span className="pill neutral" style={{ fontSize: 11.5, gap: 5 }}>
                  <Lock size={12} />
                  확인 전용 (First / User Name 요청 가능)
                </span>
              )
            )}

            {activeTab === 'groups' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {groupSummary && (
                  <span className="chip">
                    그룹 {groupSummary.groups}개 · 상담사 {groupSummary.agents}명
                  </span>
                )}
                <button
                  type="button"
                  className="btn sm"
                  disabled={groupBusy}
                  onClick={() => setGroupRefreshNonce((n) => n + 1)}
                  title="Config Server 최신 정보 다시 불러오기"
                >
                  <RefreshCw size={12} className={groupBusy ? 'spin' : undefined} /> 새로고침
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Main Content Area */}
      {!selectedCustomer ? (
        <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 14 }}>
          {allowedCustomers.length === 0 ? (
            <div className="center-hero-wrap">
              <div className="card" style={{ padding: 28, textAlign: 'center', maxWidth: 460 }}>
                <Lock size={26} style={{ color: 'var(--warn)', marginBottom: 8 }} />
                <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>배정된 소속 센터가 없습니다</div>
                <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                  관리자(ADMIN)에게 계정 · 권한 관리에서 소속 센터 지정을 요청해 주세요.
                </div>
              </div>
            </div>
          ) : (
            <CenterSpotlightPicker customers={allowedCustomers} onSelect={setSelectedCenter} showApShortcuts />
          )}
        </div>
      ) : (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          {visitedTabs.manage && canShowManage && (
            <div
              className={activeTab === 'manage' ? 'tab-panel-enter' : undefined}
              style={{
                display: activeTab === 'manage' ? 'flex' : 'none',
                flexDirection: 'column',
                flex: 1,
                minHeight: 0,
                height: '100%',
              }}
            >
              <PersonPage
                customers={customers}
                canManage={canManagePerson}
                canReadAp={canReadAp}
                canUnusedRead={canUnusedRead}
                embedded
                controlledCenterName={selectedCenter}
                onCenterChange={setSelectedCenter}
                openCreateNonce={personCreateNonce}
                onBusyChange={setPersonBusy}
                onDirtyCountChange={setPersonDirtyCount}
                onTempGrantStateChange={setTempGrantState}
                onPersonsMutated={() => setPersonMutatedNonce((n) => n + 1)}
              />
            </div>
          )}

          {visitedTabs.groups && canShowGroups && (
            <div
              className={activeTab === 'groups' ? 'tab-panel-enter' : undefined}
              style={{
                display: activeTab === 'groups' ? 'flex' : 'none',
                flexDirection: 'column',
                flex: 1,
                minHeight: 0,
                height: '100%',
              }}
            >
              <AgentGroupPage
                customers={customers}
                embedded
                controlledCenterName={selectedCenter}
                refreshNonce={groupRefreshNonce}
                personMutatedNonce={personMutatedNonce}
                onReturnToCenter={handleReturnToCenterPicker}
                onSummaryChange={setGroupSummary}
                onBusyChange={setGroupBusy}
                onDirtyCountChange={setGroupDirtyCount}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};

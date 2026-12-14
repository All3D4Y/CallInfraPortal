import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Headphones,
  LayoutGrid,
  Loader2,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Table2,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { SegmentedTabs } from './SegmentedTabs';
import { useToast } from './Toast';
import {
  applySetSelectionChanges,
  useCheckboxRangeSelect,
} from '../hooks/useCheckboxRangeSelect';
import { ApContextResponse } from '../types/portal';
import { incrementIpv4, isValidIpv4 } from '../utils/mediaSpec';

export interface UnifiedPersonDraftItem {
  userName: string;
  firstName: string;
  lastName: string;
  employeeId: string;
  agentLogin: string;
}

export interface ApDraftRow {
  key: string;
  agentId: string;
  agentNm: string;
  centerId: string;
  orgId: string;
  agentPg: string;
  roleId: string;
  role: string;
  agentDN: string;
  agentCtiId: string;
  clientIpText: string;
  agentSkill: string[];
  miniDashboardViewList: string[];
  isDynamicOut: 'Y' | 'N';
  callNumber: string[];
  tenantCdList: string[];
  brandCdList: string[];
}

interface Props {
  customerName: string;
  personItems: UnifiedPersonDraftItem[];
  dnNumbers: string[];
  ctiNumbers?: string[];
  apContext: ApContextResponse | null;
  apLoading: boolean;
  apError: string;
  onReloadContext: () => void;
  canManage: boolean;
  completed: boolean;
  onCompleted: (summary: { createdCount: number; ctiCreatedCount: number }) => void;
  onSkipToStep3: () => void;
  onGoNextStep: () => void;
}

type ApViewMode = 'icon' | 'card' | 'excel';
const EMPTY_STRINGS: string[] = [];

function parseOrgMeta(extra: string): { centerId: string; pg: string } {
  const parts = (extra || '').split('|');
  return { centerId: (parts[0] || '').trim(), pg: (parts[1] || '').trim() };
}

function splitIps(raw: string): string[] {
  return raw
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export const UnifiedApCreateSection: React.FC<Props> = ({
  customerName,
  personItems,
  dnNumbers,
  ctiNumbers = EMPTY_STRINGS,
  apContext,
  apLoading,
  apError,
  onReloadContext,
  canManage,
  completed,
  onCompleted,
  onSkipToStep3,
  onGoNextStep,
}) => {
  const { notify } = useToast();

  const [viewMode, setViewMode] = useState<ApViewMode>('icon');
  const [apTouched, setApTouched] = useState(false);
  const [drafts, setDrafts] = useState<ApDraftRow[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());

  // Common top controls
  const [commonCenterId, setCommonCenterId] = useState('C0001');
  const [commonOrgId, setCommonOrgId] = useState('');
  const [commonRoleId, setCommonRoleId] = useState('R0003');
  const [commonPhoneOn, setCommonPhoneOn] = useState(true);
  const [commonWallboards, setCommonWallboards] = useState<string[]>([]);

  // Center-specific bottom controls
  const [startClientIp, setStartClientIp] = useState('');
  const [commonDynamicOut, setCommonDynamicOut] = useState<'Y' | 'N'>('N');
  const [commonCallNumbers, setCommonCallNumbers] = useState<string[]>([]);
  const [commonTenants, setCommonTenants] = useState<string[]>([]);
  const [commonBrands, setCommonBrands] = useState<string[]>([]);

  // Modals
  const [editModalRow, setEditModalRow] = useState<ApDraftRow | null>(null);
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchCenterId, setBatchCenterId] = useState('');
  const [batchOrgId, setBatchOrgId] = useState('');
  const [batchRoleId, setBatchRoleId] = useState('');
  const [batchApplyCenterTeam, setBatchApplyCenterTeam] = useState(true);
  const [batchApplyRole, setBatchApplyRole] = useState(true);
  const [batchApplyPhone, setBatchApplyPhone] = useState(false);
  const [batchPhoneOn, setBatchPhoneOn] = useState(true);
  const [batchApplyDynamicOut, setBatchApplyDynamicOut] = useState(false);
  const [batchDynamicOut, setBatchDynamicOut] = useState<'Y' | 'N'>('N');

  // Execution state
  const [busy, setBusy] = useState(false);
  const [execError, setExecError] = useState('');
  const [execLogs, setExecLogs] = useState<string[]>([]);
  const [completedSummary, setCompletedSummary] = useState<{ createdCount: number; skippedCount: number } | null>(null);

  const cap = apContext?.capabilities;
  const centers = apContext?.centers || [];
  const orgs = apContext?.orgs || [];
  const roles = apContext?.roles || [];
  const wallboards = apContext?.wallboards || [];
  const callNumbers = apContext?.callNumbers || [];
  const tenants = apContext?.tenants || [];
  const brands = apContext?.brands || [];

  const pickDefaultOrgForCenter = (centerId: string) => {
    const forCenter = orgs.filter((o) => {
      const m = parseOrgMeta(o.extra);
      return !m.centerId || m.centerId === centerId;
    });
    const nonTest = forCenter.find((o) => !o.name.includes('테스트'));
    return nonTest || forCenter[0] || orgs[0] || null;
  };

  const roleNameForId = (rid: string) => {
    const r = roles.find((x) => x.id === rid);
    if (r) return r.extra || r.name;
    if (rid === 'R0000') return 'sysadmin';
    if (rid === 'R0001') return 'admin';
    if (rid === 'R0002') return 'staff';
    return 'agent';
  };

  // Initialize common defaults & drafts when apContext / personItems change
  useEffect(() => {
    if (completed) return;
    if (!apContext || !apContext.supported) {
      setDrafts([]);
      return;
    }

    const defCenter = centers[0]?.id || 'C0001';
    const defOrgObj = pickDefaultOrgForCenter(defCenter);
    const defOrgId = defOrgObj?.id || '';
    const defPg = defOrgObj ? parseOrgMeta(defOrgObj.extra).pg : '';
    const defRoleObj = roles.find((r) => r.extra === 'agent' || r.id === 'R0003') || roles[0];
    const defRoleId = defRoleObj?.id || 'R0003';
    const defRole = defRoleObj ? defRoleObj.extra || defRoleObj.name : 'agent';
    const defWbs = cap?.supportsWallboard ? wallboards.map((w) => w.id) : [];

    setCommonCenterId(defCenter);
    setCommonOrgId(defOrgId);
    setCommonRoleId(defRoleId);
    setCommonPhoneOn(true);
    setCommonWallboards(defWbs);
    setCommonDynamicOut('N');
    setCommonCallNumbers([]);
    setCommonTenants([]);
    setCommonBrands([]);
    setSelectedKeys(new Set());
    setApTouched(false);
    setExecError('');
    setExecLogs([]);
    setCompletedSummary(null);

    const rows: ApDraftRow[] = personItems.map((p, idx) => {
      const agentId = (p.employeeId || p.userName || '').trim();
      const agentNm = (p.userName || p.firstName || agentId).trim();
      const carriedDn = (dnNumbers[idx] || '').trim();
      const fallbackDn = carriedDn || (cap?.dnRequired ? '00000' : '');
      const carriedCti = (p.agentLogin || ctiNumbers[idx] || '').trim();
      return {
        key: `${agentId || 'ap'}-${idx}`,
        agentId,
        agentNm,
        centerId: defCenter,
        orgId: defOrgId,
        agentPg: defPg,
        roleId: defRoleId,
        role: defRole,
        agentDN: fallbackDn,
        agentCtiId: carriedCti,
        clientIpText: '',
        agentSkill: ['p'],
        miniDashboardViewList: defWbs,
        isDynamicOut: 'N',
        callNumber: [],
        tenantCdList: [],
        brandCdList: [],
      };
    });
    setDrafts(rows);
  }, [apContext, personItems, dnNumbers, ctiNumbers]);

  const existingAgentIdSet = useMemo(
    () => new Set((apContext?.existingAgents || []).map((a) => a.agentId)),
    [apContext]
  );
  const existingCtiSet = useMemo(() => {
    const s = new Set<string>();
    (apContext?.existingCtis || []).forEach((c) => {
      s.add(`${c.centerId || 'C0001'}|${c.ctiId}`);
    });
    return s;
  }, [apContext]);
  const existingDnSet = useMemo(() => {
    const s = new Set<string>();
    (apContext?.existingAgents || []).forEach((a) => {
      if (a.agentDN) s.add(a.agentDN);
    });
    return s;
  }, [apContext]);

  const existingDupKeySet = useMemo(() => {
    const s = new Set<string>();
    drafts.forEach((d) => {
      const aid = d.agentId.trim();
      if (aid && existingAgentIdSet.has(aid)) s.add(d.key);
    });
    return s;
  }, [drafts, existingAgentIdSet]);

  const creatableDrafts = useMemo(
    () => drafts.filter((d) => !existingDupKeySet.has(d.key)),
    [drafts, existingDupKeySet]
  );

  const skippedExistingDrafts = useMemo(
    () => drafts.filter((d) => existingDupKeySet.has(d.key)),
    [drafts, existingDupKeySet]
  );

  const draftIdCounts = useMemo(() => {
    const m = new Map<string, number>();
    creatableDrafts.forEach((d) => {
      const k = d.agentId.trim();
      if (k) m.set(k, (m.get(k) || 0) + 1);
    });
    return m;
  }, [creatableDrafts]);

  const draftDnCounts = useMemo(() => {
    const m = new Map<string, number>();
    creatableDrafts.forEach((d) => {
      const k = d.agentDN.trim();
      if (k) m.set(k, (m.get(k) || 0) + 1);
    });
    return m;
  }, [creatableDrafts]);

  const { rowIssues, rowWarnings } = useMemo(() => {
    const errsMap = new Map<string, string[]>();
    const warnsMap = new Map<string, string[]>();
    drafts.forEach((d) => {
      const errs: string[] = [];
      const warns: string[] = [];
      if (existingDupKeySet.has(d.key)) {
        errsMap.set(d.key, errs);
        warnsMap.set(d.key, warns);
        return;
      }
      const aid = d.agentId.trim();
      const phoneOn = d.agentSkill.includes('p');
      const ips = splitIps(d.clientIpText);
      if (!aid) errs.push('사용자 ID 필수');
      else if ((draftIdCounts.get(aid) || 0) > 1) errs.push('목록 내 ID 중복');

      if (!d.agentNm.trim()) errs.push('사용자명 필수');
      if (!d.centerId) errs.push('센터 미선택');
      if (!d.orgId) errs.push('팀 미선택');
      if (!d.roleId) errs.push('등급 미선택');

      if (phoneOn) {
        if (!d.agentCtiId.trim()) errs.push('CTI ID 필수');
        if (!d.agentPg.trim()) errs.push('PG 필수');
      }
      if (cap?.dnRequired && !d.agentDN.trim()) {
        errs.push('내선번호 필수');
      } else if (d.agentDN.trim() && !/^\d+$/.test(d.agentDN.trim())) {
        errs.push('내선번호 숫자만 허용');
      } else if (
        cap?.dnDuplicateCheckUi &&
        d.agentDN.trim() &&
        (existingDnSet.has(d.agentDN.trim()) || (draftDnCounts.get(d.agentDN.trim()) || 0) > 1)
      ) {
        warns.push('기존 AP 내선 중복');
      }

      if (cap?.clientIpRequired && ips.length === 0) {
        errs.push('상담석 IP 필수');
      }
      if (ips.some((ip) => !isValidIpv4(ip))) {
        errs.push('상담석 IP 형식 오류');
      }
      errsMap.set(d.key, errs);
      warnsMap.set(d.key, warns);
    });
    return { rowIssues: errsMap, rowWarnings: warnsMap };
  }, [drafts, existingDupKeySet, draftIdCounts, existingDnSet, draftDnCounts, cap]);

  const allBlockingReasons = useMemo(() => {
    const out: string[] = [];
    if (drafts.length === 0) out.push('생성 대상 없음');
    drafts.forEach((d, idx) => {
      const errs = rowIssues.get(d.key) || [];
      if (errs.length > 0) {
        out.push(`${d.agentId || `#${idx + 1}`}: ${errs[0]}`);
      }
    });
    return out;
  }, [drafts, rowIssues]);

  const isFormValid = drafts.length > 0 && allBlockingReasons.length === 0;

  const missingCtiCount = useMemo(() => {
    const needed = new Set<string>();
    creatableDrafts.forEach((d) => {
      if (d.agentSkill.includes('p') && d.agentCtiId.trim()) {
        const k = `${d.centerId || 'C0001'}|${d.agentCtiId.trim()}`;
        if (!existingCtiSet.has(k)) needed.add(k);
      }
    });
    return needed.size;
  }, [creatableDrafts, existingCtiSet]);

  // Apply Common header updates to all rows cleanly
  const updateAllDrafts = (updater: (d: ApDraftRow, idx: number) => ApDraftRow) => {
    setApTouched(true);
    setExecError('');
    setDrafts((prev) => prev.map(updater));
  };

  const handleCommonCenterChange = (newCenterId: string) => {
    setCommonCenterId(newCenterId);
    const nextOrg = pickDefaultOrgForCenter(newCenterId);
    const nextOrgId = nextOrg?.id || '';
    const nextPg = nextOrg ? parseOrgMeta(nextOrg.extra).pg : '';
    setCommonOrgId(nextOrgId);
    updateAllDrafts((d) => ({ ...d, centerId: newCenterId, orgId: nextOrgId, agentPg: nextPg }));
  };

  const handleCommonOrgChange = (newOrgId: string) => {
    setCommonOrgId(newOrgId);
    const orgObj = orgs.find((o) => o.id === newOrgId);
    const nextPg = orgObj ? parseOrgMeta(orgObj.extra).pg : '';
    updateAllDrafts((d) => ({ ...d, orgId: newOrgId, agentPg: nextPg }));
  };

  const handleCommonRoleChange = (newRoleId: string) => {
    setCommonRoleId(newRoleId);
    const rName = roleNameForId(newRoleId);
    updateAllDrafts((d) => ({ ...d, roleId: newRoleId, role: rName }));
  };

  const handleCommonPhoneToggle = (checked: boolean) => {
    setCommonPhoneOn(checked);
    updateAllDrafts((d) => ({
      ...d,
      agentSkill: checked ? ['p'] : [],
    }));
  };

  const handleCommonWallboardToggle = (pkgId: string) => {
    const next = commonWallboards.includes(pkgId)
      ? commonWallboards.filter((x) => x !== pkgId)
      : [...commonWallboards, pkgId];
    setCommonWallboards(next);
    updateAllDrafts((d) => ({ ...d, miniDashboardViewList: next }));
  };

  const handleApplyClientIpSeries = () => {
    const base = startClientIp.trim();
    if (!isValidIpv4(base)) {
      notify('올바른 시작 상담석 IPv4 주소를 입력하세요.', 'warn');
      return;
    }
    updateAllDrafts((d, idx) => ({
      ...d,
      clientIpText: incrementIpv4(base, idx) || base,
    }));
  };

  const openBatchPopup = () => {
    setBatchCenterId(commonCenterId);
    setBatchOrgId(commonOrgId);
    setBatchRoleId(commonRoleId);
    setBatchApplyCenterTeam(true);
    setBatchApplyRole(true);
    setBatchApplyPhone(false);
    setBatchPhoneOn(commonPhoneOn);
    setBatchApplyDynamicOut(false);
    setBatchDynamicOut(commonDynamicOut);
    setBatchModalOpen(true);
  };

  const applyBatchPopup = () => {
    if (selectedKeys.size === 0) return;
    const orgObj = orgs.find((o) => o.id === batchOrgId);
    const nextPg = orgObj ? parseOrgMeta(orgObj.extra).pg : '';
    const rName = roleNameForId(batchRoleId);
    updateAllDrafts((d) => {
      if (!selectedKeys.has(d.key)) return d;
      const next = { ...d };
      if (batchApplyCenterTeam && batchCenterId) {
        next.centerId = batchCenterId;
        if (batchOrgId) {
          next.orgId = batchOrgId;
          next.agentPg = nextPg || next.agentPg;
        }
      }
      if (batchApplyRole && batchRoleId) {
        next.roleId = batchRoleId;
        next.role = rName;
      }
      if (batchApplyPhone) {
        next.agentSkill = batchPhoneOn ? ['p'] : [];
      }
      if (batchApplyDynamicOut && cap?.supportsDynamicOut) {
        next.isDynamicOut = batchDynamicOut;
      }
      return next;
    });
    setBatchModalOpen(false);
    notify(`선택한 ${selectedKeys.size}명에 일괄 설정을 적용했습니다.`, 'ok');
  };

  const handleExecuteCreate = async () => {
    if (!canManage || !apContext?.supported || !isFormValid) return;
    if (creatableDrafts.length === 0) {
      setCompletedSummary({ createdCount: 0, skippedCount: skippedExistingDrafts.length });
      notify(`AP 기존 계정 ${skippedExistingDrafts.length}명 중복으로 건너뛰었습니다.`, 'warn');
      onCompleted({ createdCount: 0, ctiCreatedCount: 0 });
      return;
    }
    setBusy(true);
    setExecError('');
    setExecLogs([]);
    try {
      const res = await api.batchCreateApAgents({
        customerName,
        registerMissingCti: true,
        items: creatableDrafts.map((d) => ({
          agentId: d.agentId.trim(),
          agentNm: d.agentNm.trim(),
          roleId: d.roleId,
          role: d.role,
          centerId: d.centerId || 'C0001',
          orgId: d.orgId,
          agentCtiId: d.agentCtiId.trim(),
          agentDN: d.agentDN.trim(),
          agentPg: d.agentPg.trim(),
          clientIps: splitIps(d.clientIpText),
          agentSkill: d.agentSkill,
          miniDashboardViewList: cap?.supportsWallboard ? d.miniDashboardViewList : [],
          isDynamicOut: cap?.supportsDynamicOut ? d.isDynamicOut : 'N',
          callNumber: cap?.supportsCallNumber ? d.callNumber : [],
          tenantCdList: cap?.supportsTenantList ? d.tenantCdList : [],
          brandCdList: cap?.supportsBrandList ? d.brandCdList : [],
        })),
      });
      setExecLogs(res.logs || []);
      if (res.failedCount > 0 || res.ctiFailedCount > 0 || !res.ok) {
        const failMsg =
          res.results.find((r) => !r.ok)?.message ||
          `CTI 실패 ${res.ctiFailedCount}건 / AP 계정 실패 ${res.failedCount}건`;
        setExecError(failMsg);
        notify(`AP 계정 일부 실패: ${failMsg}`, 'warn');
      } else {
        const totalSkipped = skippedExistingDrafts.length + (res.skippedCount || 0);
        setCompletedSummary({ createdCount: res.createdCount, skippedCount: totalSkipped });
        if (totalSkipped > 0) {
          notify(
            `AP CTI ${res.ctiCreatedCount}건 + 계정 ${res.createdCount}명 생성 완료 (중복 ${totalSkipped}명 건너뜀)`,
            'warn'
          );
        } else {
          notify(
            `AP CTI ${res.ctiCreatedCount}건 선행 등록 + 계정 ${res.createdCount}명 생성 완료`,
            'ok'
          );
        }
        onCompleted({ createdCount: res.createdCount, ctiCreatedCount: res.ctiCreatedCount });
        onReloadContext();
      }
    } catch (e: any) {
      setExecError(e.message);
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const draftKeys = useMemo(() => drafts.map((d) => d.key), [drafts]);
  const draftRangeSel = useCheckboxRangeSelect<string>({
    orderedKeys: draftKeys,
    isSelected: (k) => selectedKeys.has(k),
    applyChanges: (changes) => applySetSelectionChanges(setSelectedKeys, changes),
  });

  const hasSpecialSection =
    Boolean(cap?.supportsDynamicOut) ||
    Boolean(cap?.supportsCallNumber && callNumbers.length > 0) ||
    Boolean(cap?.supportsTenantList && tenants.length > 0) ||
    Boolean(cap?.supportsBrandList && brands.length > 0) ||
    Boolean(cap?.clientIpRequired) ||
    true; // Keep clientIp helper visible cleanly in bottom special band

  const orgNameForId = (oid: string) => orgs.find((o) => o.id === oid)?.name || oid || '-';
  const centerNameForId = (cid: string) => centers.find((c) => c.id === cid)?.name || cid || '-';

  // ==================== Render ====================
  if (apLoading && !apContext) {
    return (
      <>
        <div className="card prov-step-card prov-input-ready-reveal" style={{ maxWidth: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 28 }}>
          <Loader2 size={18} className="spin" style={{ color: 'var(--primary)' }} />
          <span style={{ fontSize: 13 }}>AP ({customerName}) 연결 및 센터·팀·CTI 정보 조회 중...</span>
        </div>
        <div className="unified-cta-row">
          <button type="button" className="btn unified-cta-btn" onClick={onSkipToStep3}>
            Step 3로 건너뛰기 <ArrowRight size={15} />
          </button>
        </div>
      </>
    );
  }

  if (apContext && !apContext.supported) {
    return (
      <div className="unified-cta-stack prov-input-ready-reveal">
        <div className="unified-ap-unavailable-notice">
          <AlertTriangle size={18} style={{ color: 'var(--warn-fg, #b45309)', flexShrink: 0, marginTop: 1 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text)' }}>
              해당 센터({customerName})는 AP가 없어 AP 계정 생성을 진행하지 않습니다.
            </div>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
              사유: {apContext.skipReason || apError || '선번장 AP URL 미등록 또는 자동 연동 제외 센터'} · 아래 버튼을 눌러 Step 3(녹취 · STT)로 이동해 주세요.
            </div>
          </div>
          <button type="button" className="btn xs" onClick={onReloadContext} disabled={apLoading} style={{ flexShrink: 0 }}>
            <RefreshCw size={12} className={apLoading ? 'spin' : ''} /> 다시 확인
          </button>
        </div>
        <div className="unified-cta-row">
          <button type="button" className="btn primary unified-cta-btn" onClick={onGoNextStep}>
            Step 3로 건너뛰기 (녹취 · STT) <ArrowRight size={15} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="card prov-step-card prov-input-ready-reveal" style={{ maxWidth: 'none', display: 'flex', flexDirection: 'column', gap: 12 }}>
        {/* Block Header */}
        <div className="block-header" style={{ marginBottom: 0 }}>
          <div className="block-title-group" style={{ flexWrap: 'wrap' }}>
            <span className="prov-step-badge is-active">Step 2-B</span>
            <span className="block-title">AP 사용자 계정 생성</span>
            {apContext?.webUrl && (
              <span className="pill neutral mono" style={{ fontSize: 11 }}>
                {apContext.webUrl}
              </span>
            )}
            {missingCtiCount > 0 ? (
              <span className="pill warn" style={{ fontSize: 11 }}>
                선행 CTI관리 등록 {missingCtiCount}건 자동 포함
              </span>
            ) : drafts.length > 0 ? (
              <span className="pill ok" style={{ fontSize: 11 }}>
                CTI 사전 존재 확인
              </span>
            ) : null}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {!completed && (
              !apTouched ? (
                <button
                  type="button"
                  className="btn xs primary"
                  onClick={() => setApTouched(true)}
                  title="자동 채움된 내용으로 AP 생성 버튼 활성화"
                >
                  <Play size={11} /> 자동입력으로 AP 생성 진행
                </button>
              ) : (
                <button
                  type="button"
                  className="btn xs"
                  onClick={() => setApTouched(false)}
                  title="AP 생성 생략하고 Step 3로 건너뛰기 상태로 전환"
                >
                  AP 생략 모드로
                </button>
              )
            )}
            <SegmentedTabs<ApViewMode>
              value={viewMode}
              onChange={setViewMode}
              ariaLabel="AP 생성 보기 방식"
              items={[
                { value: 'icon', label: <><LayoutGrid size={13} /> 아이콘</> },
                { value: 'card', label: <><CreditCard size={13} /> 프로필 카드</> },
                { value: 'excel', label: <><Table2 size={13} /> 엑셀</> },
              ]}
            />
          </div>
        </div>

        {/* 1. Top Band: Common Auto-filled Defaults */}
        <div style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px', background: 'var(--surface-alt)', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)' }}>
              공통 기본 설정 (자동 채움 · 변경 시 전체 행 즉시 반영)
            </span>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={commonPhoneOn}
                onChange={(e) => handleCommonPhoneToggle(e.target.checked)}
                disabled={busy || completed}
              />
              <span>전화상담 사용 (CTI · PG 연동)</span>
            </label>
          </div>

          <div className="infra-fields-3">
            <div>
              <label className="field-label">센터 (기본 첫 번째)</label>
              <select
                className="select sm"
                value={commonCenterId}
                disabled={busy || completed}
                onChange={(e) => handleCommonCenterChange(e.target.value)}
              >
                {centers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.id})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label">팀 · PG (테스트팀 제외 기본)</label>
              <select
                className="select sm"
                value={commonOrgId}
                disabled={busy || completed}
                onChange={(e) => handleCommonOrgChange(e.target.value)}
              >
                {orgs
                  .filter((o) => {
                    const m = parseOrgMeta(o.extra);
                    return !m.centerId || m.centerId === commonCenterId;
                  })
                  .map((o) => {
                    const m = parseOrgMeta(o.extra);
                    return (
                      <option key={o.id} value={o.id}>
                        {o.name} ({o.id} · PG {m.pg || '-'})
                      </option>
                    );
                  })}
              </select>
            </div>
            <div>
              <label className="field-label">사용자 등급 (기본 agent)</label>
              <select
                className="select sm"
                value={commonRoleId}
                disabled={busy || completed}
                onChange={(e) => handleCommonRoleChange(e.target.value)}
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.extra || r.id})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {cap?.supportsWallboard && wallboards.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 600, marginRight: 4 }}>
                미니전광판 ({commonWallboards.length}/{wallboards.length}):
              </span>
              {wallboards.map((w) => {
                const active = commonWallboards.includes(w.id);
                return (
                  <button
                    key={w.id}
                    type="button"
                    disabled={busy || completed}
                    className={`btn xs ${active ? 'primary' : ''}`}
                    style={{ fontSize: 11, padding: '2px 8px' }}
                    onClick={() => handleCommonWallboardToggle(w.id)}
                  >
                    {w.id}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* 2. Bottom Band: Center-Specific Extra Fields */}
        {hasSpecialSection && (
          <div style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)' }}>
                센터별 개별 · 추가 설정
                <span style={{ fontWeight: 500, color: 'var(--muted)', marginLeft: 6, fontSize: 11.5 }}>
                  ({cap?.clientIpArray ? 'IP 배열형 DTO' : 'IP 문자열형 DTO'}
                  {cap?.dnDuplicateCheckUi ? ' · 내선 중복체크 AP' : ''}
                  {!cap?.dnRequired ? ' · 내선 선택형 AP' : ''})
                </span>
              </span>
              {cap?.dnDuplicateCheckUi && (
                <span className="pill warn" style={{ fontSize: 11 }}>
                  내선 중복체크 AP (중복 00000 대신 고유 내선 권장)
                </span>
              )}
            </div>

            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <div style={{ minWidth: 230, flex: '1 1 230px' }}>
                <label className="field-label">
                  시작 상담석 IP (+1 일괄 채우기){' '}
                  {cap?.clientIpRequired ? (
                    <span className="pill warn" style={{ fontSize: 10, padding: '0 5px' }}>필수</span>
                  ) : (
                    <span style={{ color: 'var(--muted)', fontWeight: 400 }}>(선택)</span>
                  )}
                </label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="input sm mono"
                    value={startClientIp}
                    disabled={busy || completed}
                    onChange={(e) => {
                      setStartClientIp(e.target.value);
                      setApTouched(true);
                    }}
                    placeholder="예: 10.62.146.97"
                  />
                  <button
                    type="button"
                    className="btn sm"
                    disabled={busy || completed || !startClientIp.trim()}
                    onClick={handleApplyClientIpSeries}
                  >
                    전체 채우기
                  </button>
                </div>
              </div>

              {cap?.supportsDynamicOut && (
                <div>
                  <label className="field-label">동적 발신 (isDynamicOut)</label>
                  <select
                    className="select sm"
                    style={{ width: 120 }}
                    value={commonDynamicOut}
                    disabled={busy || completed}
                    onChange={(e) => {
                      const val = e.target.value === 'Y' ? 'Y' : 'N';
                      setCommonDynamicOut(val);
                      updateAllDrafts((d) => ({ ...d, isDynamicOut: val }));
                    }}
                  >
                    <option value="N">미사용 (N)</option>
                    <option value="Y">사용 (Y)</option>
                  </select>
                </div>
              )}
            </div>

            {cap?.supportsCallNumber && callNumbers.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 600 }}>발신번호 (callNumber):</span>
                {callNumbers.map((cn) => {
                  const active = commonCallNumbers.includes(cn.id);
                  return (
                    <button
                      key={cn.id}
                      type="button"
                      disabled={busy || completed}
                      className={`btn xs ${active ? 'primary' : ''}`}
                      onClick={() => {
                        const next = active ? commonCallNumbers.filter((x) => x !== cn.id) : [...commonCallNumbers, cn.id];
                        setCommonCallNumbers(next);
                        updateAllDrafts((d) => ({ ...d, callNumber: next }));
                      }}
                    >
                      {cn.id} ({cn.name})
                    </button>
                  );
                })}
              </div>
            )}

            {cap?.supportsTenantList && tenants.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 600 }}>테넌트 (tenantCdList):</span>
                {tenants.map((t) => {
                  const active = commonTenants.includes(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      disabled={busy || completed}
                      className={`btn xs ${active ? 'primary' : ''}`}
                      onClick={() => {
                        const next = active ? commonTenants.filter((x) => x !== t.id) : [...commonTenants, t.id];
                        setCommonTenants(next);
                        updateAllDrafts((d) => ({ ...d, tenantCdList: next }));
                      }}
                    >
                      {t.name}
                    </button>
                  );
                })}
              </div>
            )}

            {cap?.supportsBrandList && brands.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 600 }}>브랜드 (brandCdList):</span>
                {brands.map((b) => {
                  const active = commonBrands.includes(b.id);
                  return (
                    <button
                      key={b.id}
                      type="button"
                      disabled={busy || completed}
                      className={`btn xs ${active ? 'primary' : ''}`}
                      onClick={() => {
                        const next = active ? commonBrands.filter((x) => x !== b.id) : [...commonBrands, b.id];
                        setCommonBrands(next);
                        updateAllDrafts((d) => ({ ...d, brandCdList: next }));
                      }}
                    >
                      {b.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 3. View Selection + Multi-select Batch Action Bar */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={drafts.length > 0 && drafts.every((d) => selectedKeys.has(d.key))}
                onChange={(e) => {
                  if (e.target.checked) setSelectedKeys(new Set(drafts.map((d) => d.key)));
                  else setSelectedKeys(new Set());
                }}
              />
              <span>전체 선택 ({selectedKeys.size}/{drafts.length}명)</span>
            </label>
            {selectedKeys.size > 0 && (
              <button type="button" className="btn xs primary" disabled={busy || completed} onClick={openBatchPopup}>
                <SlidersHorizontal size={12} /> 선택 {selectedKeys.size}명 센터 · 팀 · 권한 일괄 설정
              </button>
            )}
          </div>
        </div>

        {/* 4. Draft Items View (Icon [Default] / Card / Excel) */}
        {drafts.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 24, color: 'var(--muted)', fontSize: 12.5, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <span>AP 계정을 생성할 대상이 없습니다. 상단 Step 2-A에 대상자를 입력하거나 직접 행을 추가하세요.</span>
            {canManage && !completed && (
              <button
                type="button"
                className="btn sm"
                onClick={() => {
                  const defOrg = pickDefaultOrgForCenter(commonCenterId);
                  setApTouched(true);
                  setDrafts([
                    {
                      key: `manual-${Date.now()}`,
                      agentId: '',
                      agentNm: '',
                      centerId: commonCenterId || 'C0001',
                      orgId: commonOrgId || defOrg?.id || '',
                      agentPg: defOrg ? parseOrgMeta(defOrg.extra).pg : '',
                      roleId: commonRoleId || 'R0003',
                      role: roleNameForId(commonRoleId || 'R0003'),
                      agentDN: (dnNumbers[0] || '').trim() || (cap?.dnRequired ? '00000' : ''),
                      agentCtiId: (ctiNumbers[0] || '').trim(),
                      clientIpText: startClientIp.trim(),
                      agentSkill: commonPhoneOn ? ['p'] : [],
                      miniDashboardViewList: commonWallboards,
                      isDynamicOut: commonDynamicOut,
                      callNumber: commonCallNumbers,
                      tenantCdList: commonTenants,
                      brandCdList: commonBrands,
                    },
                  ]);
                  setViewMode('excel');
                }}
              >
                + AP 계정 행 직접 추가
              </button>
            )}
          </div>
        ) : viewMode === 'icon' ? (
          <div className="person-icon-grid tab-panel-enter">
            {drafts.map((d) => {
              const isSel = selectedKeys.has(d.key);
              const isExistingDup = existingDupKeySet.has(d.key);
              const errs = rowIssues.get(d.key) || [];
              const warns = rowWarnings.get(d.key) || [];
              const phoneOn = d.agentSkill.includes('p');
              const isNewCti = !isExistingDup && phoneOn && d.agentCtiId.trim() && !existingCtiSet.has(`${d.centerId || 'C0001'}|${d.agentCtiId.trim()}`);
              return (
                <div
                  key={d.key}
                  role="button"
                  tabIndex={0}
                  className={`person-icon-tile${isSel ? ' is-selected' : ''}${errs.length > 0 ? ' is-dirty' : ''}`}
                  style={isExistingDup ? { opacity: 0.78 } : undefined}
                  onClick={() => setEditModalRow({ ...d })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setEditModalRow({ ...d });
                    }
                  }}
                >
                  <label
                    className="person-tile-check"
                    {...draftRangeSel.getShiftLabelProps(d.key)}
                  >
                    <input
                      type="checkbox"
                      checked={isSel}
                      {...draftRangeSel.getInputProps(d.key)}
                    />
                  </label>
                  {isExistingDup ? (
                    <span className="person-tile-dirty-pill" title="기존 AP 계정 존재 (생성 건너뜀)">
                      건너뜀
                    </span>
                  ) : errs.length > 0 ? (
                    <span className="person-tile-dirty-pill" title={errs.join(', ')}>
                      점검
                    </span>
                  ) : warns.length > 0 ? (
                    <span className="person-tile-dirty-pill" title={warns.join(', ')}>
                      중복DN
                    </span>
                  ) : null}
                  <div className={`person-cm-avatar is-lg ${phoneOn ? 'is-agent' : 'is-general'}`}>
                    {phoneOn ? <Headphones size={22} /> : <Users size={22} />}
                  </div>
                  <div className="person-icon-title mono">{d.agentId || '-'}</div>
                  <div className="person-icon-sub">
                    {d.agentNm || '-'} · {orgNameForId(d.orgId)}
                  </div>
                  <span className={`person-login-badge ${phoneOn ? 'has-login' : 'is-empty'}`}>
                    DN {d.agentDN || '-'} · CTI {d.agentCtiId || '-'}
                    {isNewCti ? ' (+)' : ''}
                  </span>
                  {d.clientIpText.trim() && (
                    <div className="mono" style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                      IP: {d.clientIpText}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : viewMode === 'card' ? (
          <div className="person-profile-grid tab-panel-enter">
            {drafts.map((d) => {
              const isSel = selectedKeys.has(d.key);
              const isExistingDup = existingDupKeySet.has(d.key);
              const errs = rowIssues.get(d.key) || [];
              const warns = rowWarnings.get(d.key) || [];
              const phoneOn = d.agentSkill.includes('p');
              const isNewCti = !isExistingDup && phoneOn && d.agentCtiId.trim() && !existingCtiSet.has(`${d.centerId || 'C0001'}|${d.agentCtiId.trim()}`);
              return (
                <div
                  key={d.key}
                  role="button"
                  tabIndex={0}
                  className={`person-profile-card${isSel ? ' is-selected' : ''}${errs.length > 0 ? ' is-dirty' : ''}`}
                  style={isExistingDup ? { opacity: 0.78 } : undefined}
                  onClick={() => setEditModalRow({ ...d })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setEditModalRow({ ...d });
                    }
                  }}
                >
                  <div className="person-profile-head">
                    <label
                      style={{ display: 'inline-flex', alignItems: 'center', cursor: 'pointer' }}
                      {...draftRangeSel.getShiftLabelProps(d.key)}
                    >
                      <input
                        type="checkbox"
                        checked={isSel}
                        {...draftRangeSel.getInputProps(d.key)}
                      />
                    </label>
                    <div className={`person-cm-avatar ${phoneOn ? 'is-agent' : 'is-general'}`}>
                      {phoneOn ? <Headphones size={19} /> : <Users size={19} />}
                    </div>
                    <div className="person-profile-meta">
                      <div className="person-profile-name">{d.agentNm || '-'}</div>
                      <div className="person-profile-eid mono">{d.agentId || '-'}</div>
                    </div>
                    <span className={`pill ${isExistingDup || errs.length > 0 || warns.length > 0 ? 'warn' : 'ok'}`} style={{ fontSize: 10.5 }}>
                      {isExistingDup ? '기존 존재 · 건너뜀' : errs.length > 0 ? errs[0] : warns.length > 0 ? warns[0] : d.role}
                    </span>
                  </div>

                  <div className="person-profile-specs">
                    <div className="person-profile-spec-item">
                      <span className="k">센터 · 팀</span>
                      <span className="v">{centerNameForId(d.centerId)} / {orgNameForId(d.orgId)}</span>
                    </div>
                    <div className="person-profile-spec-item">
                      <span className="k">PG</span>
                      <span className="v mono">{d.agentPg || '-'}</span>
                    </div>
                    <div className="person-profile-spec-item">
                      <span className="k">내선 · CTI ID</span>
                      <span className="v mono">
                        {d.agentDN || '-'} / {d.agentCtiId || '-'} {isNewCti ? '(신규CTI)' : ''}
                      </span>
                    </div>
                    <div className="person-profile-spec-item">
                      <span className="k">상담석 IP</span>
                      <span className="v mono">{d.clientIpText || '-'}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="table-wrap is-fit tab-panel-enter" style={{ maxHeight: 340, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: 34, textAlign: 'center' }}>
                    <input
                      type="checkbox"
                      checked={drafts.length > 0 && drafts.every((d) => selectedKeys.has(d.key))}
                      onChange={(e) => {
                        if (e.target.checked) setSelectedKeys(new Set(drafts.map((d) => d.key)));
                        else setSelectedKeys(new Set());
                      }}
                    />
                  </th>
                  <th>사용자 ID</th>
                  <th>사용자명</th>
                  <th>센터</th>
                  <th>팀 (PG)</th>
                  <th>등급</th>
                  <th>내선</th>
                  <th>CTI ID</th>
                  <th>상담석 IP</th>
                  <th>상태</th>
                </tr>
              </thead>
              <tbody>
                {drafts.map((d, idx) => {
                  const isExistingDup = existingDupKeySet.has(d.key);
                  const errs = rowIssues.get(d.key) || [];
                  const warns = rowWarnings.get(d.key) || [];
                  const phoneOn = d.agentSkill.includes('p');
                  const isNewCti = !isExistingDup && phoneOn && d.agentCtiId.trim() && !existingCtiSet.has(`${d.centerId || 'C0001'}|${d.agentCtiId.trim()}`);
                  const patchRow = (patch: Partial<ApDraftRow>) => {
                    updateAllDrafts((row, rIdx) => (rIdx === idx ? { ...row, ...patch } : row));
                  };
                  return (
                    <tr
                      key={d.key}
                      className={selectedKeys.has(d.key) ? 'is-selected-row' : undefined}
                      {...draftRangeSel.getRowProps(idx)}
                    >
                      <td
                        className="cb-select-cell"
                        {...draftRangeSel.getCellProps(d.key, idx)}
                      >
                        <input
                          type="checkbox"
                          checked={selectedKeys.has(d.key)}
                          {...draftRangeSel.getInputProps(d.key)}
                        />
                      </td>
                      <td>
                        <input
                          className="input sm mono"
                          value={d.agentId}
                          disabled={busy || completed}
                          onChange={(e) => patchRow({ agentId: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          className="input sm"
                          value={d.agentNm}
                          disabled={busy || completed}
                          onChange={(e) => patchRow({ agentNm: e.target.value })}
                        />
                      </td>
                      <td>
                        <select
                          className="select sm"
                          value={d.centerId}
                          disabled={busy || completed}
                          onChange={(e) => {
                            const nextCid = e.target.value;
                            const nextOrg = pickDefaultOrgForCenter(nextCid);
                            patchRow({
                              centerId: nextCid,
                              orgId: nextOrg?.id || '',
                              agentPg: nextOrg ? parseOrgMeta(nextOrg.extra).pg : '',
                            });
                          }}
                        >
                          {centers.map((c) => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <select
                          className="select sm"
                          value={d.orgId}
                          disabled={busy || completed}
                          onChange={(e) => {
                            const o = orgs.find((x) => x.id === e.target.value);
                            patchRow({ orgId: e.target.value, agentPg: o ? parseOrgMeta(o.extra).pg : '' });
                          }}
                        >
                          {orgs.map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.name} ({parseOrgMeta(o.extra).pg})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <select
                          className="select sm"
                          value={d.roleId}
                          disabled={busy || completed}
                          onChange={(e) => patchRow({ roleId: e.target.value, role: roleNameForId(e.target.value) })}
                        >
                          {roles.map((r) => (
                            <option key={r.id} value={r.id}>{r.extra || r.name}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input
                          className="input sm mono"
                          style={{ width: 80 }}
                          value={d.agentDN}
                          disabled={busy || completed}
                          onChange={(e) => patchRow({ agentDN: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          className="input sm mono"
                          style={{ width: 84 }}
                          value={d.agentCtiId}
                          disabled={busy || completed}
                          onChange={(e) => patchRow({ agentCtiId: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          className="input sm mono"
                          style={{ minWidth: 125 }}
                          value={d.clientIpText}
                          disabled={busy || completed}
                          onChange={(e) => patchRow({ clientIpText: e.target.value })}
                          placeholder={cap?.clientIpRequired ? '필수 IP' : '선택'}
                        />
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {isExistingDup ? (
                          <span className="pill warn">기존 존재 · 건너뜀</span>
                        ) : errs.length > 0 ? (
                          <span className="pill warn" title={errs.join(', ')}>{errs[0]}</span>
                        ) : warns.length > 0 ? (
                          <span className="pill warn" title={warns.join(', ')}>{warns[0]}</span>
                        ) : (
                          <span className="pill ok">{isNewCti ? '신규CTI+생성' : '준비완료'}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {skippedExistingDrafts.length > 0 && !completed && (
          <div className="prov-warn-banner">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <AlertTriangle size={14} style={{ flexShrink: 0 }} />
              <span>
                기존 AP 계정 {skippedExistingDrafts.length}명 중복으로 생성 건너뜀 (
                {skippedExistingDrafts.slice(0, 6).map((d) => d.agentId).join(', ')}
                {skippedExistingDrafts.length > 6 ? ` 외 ${skippedExistingDrafts.length - 6}명` : ''})
              </span>
            </div>
          </div>
        )}

        {apTouched && !completed && allBlockingReasons.length > 0 && (
          <div className="prov-error-banner">
            생성 전 필수 입력/확인 필요 ({allBlockingReasons.length}건): {allBlockingReasons.slice(0, 4).join(' / ')}
            {allBlockingReasons.length > 4 ? ` 외 ${allBlockingReasons.length - 4}건` : ''}
          </div>
        )}

        {execError && <div className="prov-error-banner">{execError}</div>}

        {execLogs.length > 0 && (
          <div style={{ maxHeight: 130, overflowY: 'auto', fontSize: 11.5, padding: '8px 10px', borderRadius: 8, background: 'var(--surface-alt)', border: '1px solid var(--border)' }} className="mono">
            {execLogs.map((l, i) => <div key={i}>{l}</div>)}
          </div>
        )}

        {completed && (
          <div>
            <span className="pill ok" style={{ fontWeight: 700 }}>
              <CheckCircle2 size={13} />{' '}
              {completedSummary && completedSummary.skippedCount > 0
                ? `2-B 단계 AP 완료 (생성 ${completedSummary.createdCount}명 · 중복 ${completedSummary.skippedCount}명 건너뜀)`
                : `2-B 단계 AP 계정 생성 완료 (${completedSummary?.createdCount ?? drafts.length}명)`}
            </span>
          </div>
        )}
      </div>

      {/* Outside Card CTA: Skip -> (Inactive/Active) Create -> Next Step */}
      <div className="unified-cta-row">
        {completed ? (
          <button type="button" className="btn primary unified-cta-btn" onClick={onGoNextStep}>
            다음: Step 3 (녹취 · STT) <ArrowRight size={15} />
          </button>
        ) : apTouched ? (
          <button
            type="button"
            className="btn primary unified-cta-btn"
            disabled={!canManage || busy || !isFormValid}
            onClick={handleExecuteCreate}
            title={!isFormValid ? allBlockingReasons.join(', ') : 'CTI관리 선행 등록 후 AP 사용자 생성'}
          >
            {busy ? <Loader2 size={15} className="spin" /> : <Play size={15} />}
            {creatableDrafts.length === 0 && skippedExistingDrafts.length > 0
              ? `AP 중복 ${skippedExistingDrafts.length}명 건너뛰고 완료`
              : skippedExistingDrafts.length > 0
              ? `AP 계정 생성 실행 (신규 ${creatableDrafts.length}명 · 중복 ${skippedExistingDrafts.length}명 건너뜀)`
              : `AP 계정 생성 실행 (${creatableDrafts.length}명)`}
          </button>
        ) : (
          <button type="button" className="btn unified-cta-btn" onClick={onSkipToStep3}>
            Step 3로 건너뛰기 <ArrowRight size={15} />
          </button>
        )}
      </div>

      {/* Individual Edit Modal (from Icon / Profile Card click) */}
      {editModalRow && (
        <div className="modal-backdrop" onClick={() => setEditModalRow(null)}>
          <div className="modal-card" style={{ width: 640, maxWidth: 'calc(100vw - 32px)' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span style={{ fontWeight: 700, fontSize: 14 }}>
                AP 계정 개별 수정 · {editModalRow.agentId || '(미지정)'}
              </span>
              <button type="button" className="btn xs" onClick={() => setEditModalRow(null)}>
                <X size={12} /> 닫기
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="infra-fields-3">
                <div>
                  <label className="field-label">사용자 ID</label>
                  <input
                    className="input sm mono"
                    value={editModalRow.agentId}
                    onChange={(e) => setEditModalRow({ ...editModalRow, agentId: e.target.value })}
                  />
                </div>
                <div>
                  <label className="field-label">사용자명</label>
                  <input
                    className="input sm"
                    value={editModalRow.agentNm}
                    onChange={(e) => setEditModalRow({ ...editModalRow, agentNm: e.target.value })}
                  />
                </div>
                <div>
                  <label className="field-label">등급</label>
                  <select
                    className="select sm"
                    value={editModalRow.roleId}
                    onChange={(e) =>
                      setEditModalRow({
                        ...editModalRow,
                        roleId: e.target.value,
                        role: roleNameForId(e.target.value),
                      })
                    }
                  >
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>{r.name} ({r.extra || r.id})</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="infra-fields-3">
                <div>
                  <label className="field-label">센터</label>
                  <select
                    className="select sm"
                    value={editModalRow.centerId}
                    onChange={(e) => {
                      const nextCid = e.target.value;
                      const nextOrg = pickDefaultOrgForCenter(nextCid);
                      setEditModalRow({
                        ...editModalRow,
                        centerId: nextCid,
                        orgId: nextOrg?.id || '',
                        agentPg: nextOrg ? parseOrgMeta(nextOrg.extra).pg : '',
                      });
                    }}
                  >
                    {centers.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">팀</label>
                  <select
                    className="select sm"
                    value={editModalRow.orgId}
                    onChange={(e) => {
                      const o = orgs.find((x) => x.id === e.target.value);
                      setEditModalRow({
                        ...editModalRow,
                        orgId: e.target.value,
                        agentPg: o ? parseOrgMeta(o.extra).pg : '',
                      });
                    }}
                  >
                    {orgs.map((o) => (
                      <option key={o.id} value={o.id}>{o.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">PG</label>
                  <input
                    className="input sm mono"
                    value={editModalRow.agentPg}
                    onChange={(e) => setEditModalRow({ ...editModalRow, agentPg: e.target.value })}
                  />
                </div>
              </div>

              <div className="infra-fields-3">
                <div>
                  <label className="field-label">내선번호 (agentDN)</label>
                  <input
                    className="input sm mono"
                    value={editModalRow.agentDN}
                    onChange={(e) => setEditModalRow({ ...editModalRow, agentDN: e.target.value })}
                  />
                </div>
                <div>
                  <label className="field-label">CTI ID (agentCtiId)</label>
                  <input
                    className="input sm mono"
                    value={editModalRow.agentCtiId}
                    onChange={(e) => setEditModalRow({ ...editModalRow, agentCtiId: e.target.value })}
                  />
                </div>
                <div>
                  <label className="field-label">상담석 IP (쉼표 구분 가능)</label>
                  <input
                    className="input sm mono"
                    value={editModalRow.clientIpText}
                    onChange={(e) => setEditModalRow({ ...editModalRow, clientIpText: e.target.value })}
                    placeholder="10.62.146.97"
                  />
                </div>
              </div>

              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 12 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={editModalRow.agentSkill.includes('p')}
                    onChange={(e) =>
                      setEditModalRow({ ...editModalRow, agentSkill: e.target.checked ? ['p'] : [] })
                    }
                  />
                  <span>전화상담 사용</span>
                </label>
                {cap?.supportsDynamicOut && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={editModalRow.isDynamicOut === 'Y'}
                      onChange={(e) =>
                        setEditModalRow({ ...editModalRow, isDynamicOut: e.target.checked ? 'Y' : 'N' })
                      }
                    />
                    <span>동적 발신 (isDynamicOut=Y)</span>
                  </label>
                )}
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn sm" onClick={() => setEditModalRow(null)}>취소</button>
              <button
                type="button"
                className="btn sm primary"
                disabled={busy || completed}
                onClick={() => {
                  updateAllDrafts((d) => (d.key === editModalRow.key ? editModalRow : d));
                  setEditModalRow(null);
                }}
              >
                개별 수정 반영
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Multi-Select Batch Edit Modal (Center / Team / Role) */}
      {batchModalOpen && (
        <div className="modal-backdrop" onClick={() => setBatchModalOpen(false)}>
          <div className="modal-card" style={{ width: 480, maxWidth: 'calc(100vw - 32px)' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span style={{ fontWeight: 700, fontSize: 14 }}>
                선택 {selectedKeys.size}명 일괄 설정 (센터 · 팀 · 권한)
              </span>
              <button type="button" className="btn xs" onClick={() => setBatchModalOpen(false)}>
                <X size={12} /> 닫기
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={batchApplyCenterTeam}
                    onChange={(e) => setBatchApplyCenterTeam(e.target.checked)}
                  />
                  <span>센터 및 팀 변경</span>
                </label>
                <div className="infra-summary-grid-2" style={{ marginBottom: 0 }}>
                  <div>
                    <label className="field-label">센터</label>
                    <select
                      className="select sm"
                      disabled={!batchApplyCenterTeam}
                      value={batchCenterId}
                      onChange={(e) => {
                        setBatchCenterId(e.target.value);
                        const o = pickDefaultOrgForCenter(e.target.value);
                        if (o) setBatchOrgId(o.id);
                      }}
                    >
                      {centers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="field-label">팀 (PG 자동 반영)</label>
                    <select
                      className="select sm"
                      disabled={!batchApplyCenterTeam}
                      value={batchOrgId}
                      onChange={(e) => setBatchOrgId(e.target.value)}
                    >
                      {orgs.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name} ({parseOrgMeta(o.extra).pg})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={batchApplyRole}
                    onChange={(e) => setBatchApplyRole(e.target.checked)}
                  />
                  <span>사용자 권한(등급) 변경</span>
                </label>
                <select
                  className="select sm"
                  disabled={!batchApplyRole}
                  value={batchRoleId}
                  onChange={(e) => setBatchRoleId(e.target.value)}
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>{r.name} ({r.extra || r.id})</option>
                  ))}
                </select>
              </div>

              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input type="checkbox" checked={batchApplyPhone} onChange={(e) => setBatchApplyPhone(e.target.checked)} />
                  <span>전화상담 변경 →</span>
                  <select
                    className="select sm"
                    style={{ width: 90 }}
                    disabled={!batchApplyPhone}
                    value={batchPhoneOn ? 'Y' : 'N'}
                    onChange={(e) => setBatchPhoneOn(e.target.value === 'Y')}
                  >
                    <option value="Y">사용</option>
                    <option value="N">미사용</option>
                  </select>
                </label>
                {cap?.supportsDynamicOut && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                    <input type="checkbox" checked={batchApplyDynamicOut} onChange={(e) => setBatchApplyDynamicOut(e.target.checked)} />
                    <span>동적발신 →</span>
                    <select
                      className="select sm"
                      style={{ width: 70 }}
                      disabled={!batchApplyDynamicOut}
                      value={batchDynamicOut}
                      onChange={(e) => setBatchDynamicOut(e.target.value === 'Y' ? 'Y' : 'N')}
                    >
                      <option value="N">N</option>
                      <option value="Y">Y</option>
                    </select>
                  </label>
                )}
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn sm" onClick={() => setBatchModalOpen(false)}>취소</button>
              <button type="button" className="btn sm primary" onClick={applyBatchPopup}>선택 대상에 적용</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

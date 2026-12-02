import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Copy,
  Layers,
  Loader2,
  Play,
  Search,
  ShieldAlert,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { CenterSpotlightPicker } from '../components/CenterSpotlightPicker';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { useToast } from '../components/Toast';
import {
  BatchActionResponse,
  CustomerDto,
  MediaBatchActionResponse,
  OxeCheckResponse,
  OxeExecuteResponse,
  OxeSshStatusResponse,
  PersonCreateSummary,
  RecseeOverviewResponse,
  SttOverviewResponse,
  UnifiedDeleteExecuteResponse,
  UnifiedDeleteScanResponse,
} from '../types/portal';
import { expandNumberSpec, incrementIpv4, isValidIpv4 } from '../utils/mediaSpec';

interface Props {
  customers: CustomerDto[];
  canProvisionWrite?: boolean;
  canPersonManage?: boolean;
  canMediaRead?: boolean;
  canMediaWrite?: boolean;
  isVisible?: boolean;
  onOpenInfraSettings?: () => void;
}

type UnifiedMode = 'create' | 'delete';
type CreateStep = 1 | 2 | 3;

interface Step3RowItem {
  ext: string;
  ctiId: string;
  voIP: string;
  userId: string;
  userName: string;
}

export const UnifiedProvisionPage: React.FC<Props> = ({
  customers,
  canProvisionWrite = false,
  canPersonManage = false,
  canMediaRead = false,
  canMediaWrite = false,
  isVisible = true,
  onOpenInfraSettings,
}) => {
  const { notify } = useToast();

  const [selectedCustomer, setSelectedCustomer] = useState('');
  const [mode, setMode] = useState<UnifiedMode>('create');
  const [activeStep, setActiveStep] = useState<CreateStep>(1);

  const custObj = useMemo(
    () => customers.find((c) => c.name === selectedCustomer) || null,
    [customers, selectedCustomer]
  );

  // ==================== Mode A: Create (1 -> 2 -> 3) ====================
  // Step 1 inputs
  const [dnSpec, setDnSpec] = useState('');
  const [ctiSpec, setCtiSpec] = useState('');
  const [voipStartIp, setVoipStartIp] = useState('');
  const [presetIdx, setPresetIdx] = useState(0);
  const [oxeSshStatus, setOxeSshStatus] = useState<OxeSshStatusResponse | null>(null);
  const [step1Checking, setStep1Checking] = useState(false);
  const [step1OxeCheck, setStep1OxeCheck] = useState<OxeCheckResponse | null>(null);
  const [step1CmCheckDone, setStep1CmCheckDone] = useState(false);
  const [step1CmFindCount, setStep1CmFindCount] = useState<number | null>(null);
  const [step1Executing, setStep1Executing] = useState(false);
  const [step1CmRes, setStep1CmRes] = useState<BatchActionResponse | null>(null);
  const [step1OxeRes, setStep1OxeRes] = useState<OxeExecuteResponse | null>(null);
  const [step1ManualScript, setStep1ManualScript] = useState('');

  // Step 2 inputs (Person + [AP future])
  const [personInputMode, setPersonInputMode] = useState<'rule' | 'paste'>('rule');
  const [empPrefix, setEmpPrefix] = useState('');
  const [empStart, setEmpStart] = useState('1');
  const [empPad, setEmpPad] = useState('3');
  const [userPrefix, setUserPrefix] = useState('');
  const [userStart, setUserStart] = useState('1');
  const [userPad, setUserPad] = useState('3');
  const [lastNameFixed, setLastNameFixed] = useState('');
  const [personPasteRaw, setPersonPasteRaw] = useState('');
  const [step2Busy, setStep2Busy] = useState(false);
  const [step2Res, setStep2Res] = useState<PersonCreateSummary | null>(null);

  // Step 3 inputs (Recsee + STT)
  const [recOverview, setRecOverview] = useState<RecseeOverviewResponse | null>(null);
  const [sttOverview, setSttOverview] = useState<SttOverviewResponse | null>(null);
  const [step3LoadingMedia, setStep3LoadingMedia] = useState(false);
  const [doRecseeCreate, setDoRecseeCreate] = useState(true);
  const [recSysCode, setRecSysCode] = useState('');
  const [recIncludeDual, setRecIncludeDual] = useState(true);
  const [doSttChCreate, setDoSttChCreate] = useState(true);
  const [doSttAccCreate, setDoSttAccCreate] = useState(true);
  const [sttGroupNum, setSttGroupNum] = useState('');
  const [sttAuthType, setSttAuthType] = useState('1000');
  const [step3Rows, setStep3Rows] = useState<Step3RowItem[]>([]);
  const [step3Busy, setStep3Busy] = useState(false);
  const [step3RecRes, setStep3RecRes] = useState<MediaBatchActionResponse | null>(null);
  const [step3SttChRes, setStep3SttChRes] = useState<MediaBatchActionResponse | null>(null);
  const [step3SttAccRes, setStep3SttAccRes] = useState<MediaBatchActionResponse | null>(null);

  // ==================== Mode B: Delete (3 -> 2 -> 1) ====================
  const [delDnSpec, setDelDnSpec] = useState('');
  const [delCtiSpec, setDelCtiSpec] = useState('');
  const [delEmpIds, setDelEmpIds] = useState('');
  const [delIncludeOxe, setDelIncludeOxe] = useState(true);
  const [delScanning, setDelScanning] = useState(false);
  const [delScan, setDelScan] = useState<UnifiedDeleteScanResponse | null>(null);
  const [selRecKeys, setSelRecKeys] = useState<Set<string>>(new Set());
  const [selSttChExts, setSelSttChExts] = useState<Set<string>>(new Set());
  const [selSttAccNums, setSelSttAccNums] = useState<Set<string>>(new Set());
  const [selPersonKeys, setSelPersonKeys] = useState<Set<string>>(new Set());
  const [delConfigFlags, setDelConfigFlags] = useState({
    dn: true,
    place: true,
    login: true,
    acd: true,
    oxe: true,
  });
  const [delConfirmOpen, setDelConfirmOpen] = useState(false);
  const [delExecuting, setDelExecuting] = useState(false);
  const [delExecRes, setDelExecRes] = useState<UnifiedDeleteExecuteResponse | null>(null);

  useEffect(() => {
    if (!isVisible) return;
    api.getOxeSshStatus().then(setOxeSshStatus).catch(() => {});
  }, [isVisible]);

  useEffect(() => {
    if (custObj) {
      setLastNameFixed(custObj.name);
      setPresetIdx(0);
    }
  }, [custObj]);

  const dnExpanded = useMemo(() => expandNumberSpec(dnSpec), [dnSpec]);
  const ctiExpanded = useMemo(() => expandNumberSpec(ctiSpec), [ctiSpec]);

  // Build Person draft list dynamically from Step 1 CTI IDs
  const step2PersonItems = useMemo(() => {
    if (personInputMode === 'paste') {
      const lines = personPasteRaw
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      return lines.map((line, idx) => {
        const cols = line.split(/[\t,\s]+/).filter(Boolean);
        const empId = cols[0] || '';
        const uId = cols[1] || empId;
        const ln = cols[2] || lastNameFixed || selectedCustomer;
        const login = cols[3] || ctiExpanded.numbers[idx] || '';
        return {
          userName: uId,
          firstName: uId,
          lastName: ln,
          employeeId: empId,
          isAgent: true,
          agentLogin: login,
        };
      });
    }
    const count = Math.max(ctiExpanded.numbers.length, dnExpanded.numbers.length);
    if (count === 0 || (!empPrefix.trim() && !userPrefix.trim())) return [];
    const eStart = Number(empStart) || 1;
    const ePad = Math.max(1, Number(empPad) || 1);
    const uStart = Number(userStart) || 1;
    const uPad = Math.max(1, Number(userPad) || 1);
    const out = [];
    for (let i = 0; i < count; i++) {
      const eNum = String(eStart + i).padStart(ePad, '0');
      const uNum = String(uStart + i).padStart(uPad, '0');
      const empId = empPrefix.trim() ? `${empPrefix.trim()}${eNum}` : `${userPrefix.trim()}${uNum}`;
      const uId = userPrefix.trim() ? `${userPrefix.trim()}${uNum}` : empId;
      out.push({
        userName: uId,
        firstName: uId,
        lastName: lastNameFixed || selectedCustomer,
        employeeId: empId,
        isAgent: true,
        agentLogin: ctiExpanded.numbers[i] || '',
      });
    }
    return out;
  }, [
    personInputMode,
    personPasteRaw,
    empPrefix,
    empStart,
    empPad,
    userPrefix,
    userStart,
    userPad,
    lastNameFixed,
    selectedCustomer,
    ctiExpanded.numbers,
    dnExpanded.numbers,
  ]);

  const loadMediaForStep3 = useCallback(async () => {
    if (!canMediaRead) return;
    setStep3LoadingMedia(true);
    try {
      const [rec, stt] = await Promise.all([
        api.getRecseeOverview().catch(() => null),
        api.getSttOverview().catch(() => null),
      ]);
      if (rec) {
        setRecOverview(rec);
        if (rec.systems?.length) {
          setRecSysCode((prev) => prev || (rec.systems.find((s) => s.recommended) || rec.systems[0]).mainCode);
        }
      }
      if (stt) {
        setSttOverview(stt);
        if (stt.defaultAuthType) setSttAuthType(stt.defaultAuthType);
        if (stt.groups?.length) {
          setSttGroupNum((prev) => prev || (stt.groups.find((g) => g.depth > 0) || stt.groups[0]).id);
        }
      }
    } finally {
      setStep3LoadingMedia(false);
    }
  }, [canMediaRead]);

  // Synchronize carried-over data whenever user enters Step 3
  const syncStep3RowsFromCarryOver = useCallback(() => {
    const dns = dnExpanded.numbers;
    const ctis = ctiExpanded.numbers;
    const persons = step2PersonItems;
    const count = Math.max(dns.length, ctis.length, persons.length, step3Rows.length || 0);
    if (count === 0) return;

    const next: Step3RowItem[] = [];
    for (let i = 0; i < count; i++) {
      const existing = step3Rows[i];
      const ext = dns[i] || existing?.ext || '';
      const ctiId = ctis[i] || persons[i]?.agentLogin || existing?.ctiId || '';
      const autoIp =
        voipStartIp.trim() && isValidIpv4(voipStartIp.trim())
          ? incrementIpv4(voipStartIp.trim(), i) || ''
          : '';
      next.push({
        ext,
        ctiId,
        voIP: autoIp || existing?.voIP || '',
        userId: persons[i]?.employeeId || existing?.userId || '',
        userName: persons[i]?.firstName || persons[i]?.userName || existing?.userName || '',
      });
    }
    setStep3Rows(next);
  }, [dnExpanded.numbers, ctiExpanded.numbers, step2PersonItems, voipStartIp, step3Rows]);

  const enterStep = (s: CreateStep) => {
    setActiveStep(s);
    if (s === 3) {
      syncStep3RowsFromCarryOver();
      if (!recOverview || !sttOverview) {
        loadMediaForStep3();
      }
    }
  };

  // ==================== Step 1 Handlers ====================
  const handleStep1Check = async () => {
    if (!selectedCustomer) return;
    if (dnExpanded.numbers.length === 0 && ctiExpanded.numbers.length === 0) {
      notify('내선(DN) 또는 CTI ID 번호를 입력하세요.', 'warn');
      return;
    }
    setStep1Checking(true);
    setStep1OxeCheck(null);
    setStep1CmCheckDone(false);
    try {
      const [cmRes, oxeRes] = await Promise.all([
        api.checkBatch({
          customerName: selectedCustomer,
          dnSpec: dnSpec.trim(),
          ctiSpec: ctiSpec.trim(),
          doAgentDn: dnExpanded.numbers.length > 0,
          doPlace: dnExpanded.numbers.length > 0,
          doAgentLogin: ctiExpanded.numbers.length > 0,
          doAcdPosition: ctiExpanded.numbers.length > 0,
          skipDuplicateCheck: false,
        }),
        oxeSshStatus?.sshEnabled && oxeSshStatus?.sshConfigured
          ? api.checkOxePbx({
              dnRaw: dnExpanded.numbers.join(' '),
              ctiRaw: ctiExpanded.numbers.join(' '),
            })
          : Promise.resolve(null),
      ]);
      const hits = (cmRes.findResults || []).filter((f) => f.count > 0).length;
      setStep1CmFindCount(hits);
      setStep1CmCheckDone(true);
      if (oxeRes) setStep1OxeCheck(oxeRes);
      if (hits === 0) notify('Config 중복 없음 (등록 가능)', 'ok');
      else notify(`Genesys Config에 이미 존재하는 항목 ${hits}건 발견`, 'warn');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setStep1Checking(false);
    }
  };

  const handleStep1Create = async () => {
    if (!canProvisionWrite || !selectedCustomer) return;
    const preset = custObj?.oxePresets?.[presetIdx];
    setStep1Executing(true);
    setStep1CmRes(null);
    setStep1OxeRes(null);
    setStep1ManualScript('');
    try {
      const cmRes = await api.createBatch({
        customerName: selectedCustomer,
        dnSpec: dnSpec.trim(),
        ctiSpec: ctiSpec.trim(),
        doAgentDn: dnExpanded.numbers.length > 0,
        doPlace: dnExpanded.numbers.length > 0,
        doAgentLogin: ctiExpanded.numbers.length > 0,
        doAcdPosition: ctiExpanded.numbers.length > 0,
        skipDuplicateCheck: false,
      });
      setStep1CmRes(cmRes);

      if (preset && (dnExpanded.numbers.length > 0 || ctiExpanded.numbers.length > 0)) {
        if (oxeSshStatus?.sshEnabled && oxeSshStatus?.sshConfigured) {
          const oxeRes = await api.executeOxePbx({
            mode: 'create',
            customerName: selectedCustomer,
            dnRaw: dnExpanded.numbers.join(' '),
            ctiRaw: ctiExpanded.numbers.join(' '),
            entityNo: preset.entityNo,
            agentPg: preset.agentPg,
          });
          setStep1OxeRes(oxeRes);
          if (!oxeRes.ok && oxeRes.script) setStep1ManualScript(oxeRes.script);
        } else {
          const scriptRes = await api.generateOxe({
            mode: 'create',
            customerName: selectedCustomer,
            dnRaw: dnExpanded.numbers.join(' '),
            ctiRaw: ctiExpanded.numbers.join(' '),
            entityNo: preset.entityNo,
            agentPg: preset.agentPg,
            profileExt: oxeSshStatus?.profExt || '31090',
            profileLogin: oxeSshStatus?.profLogin || '71090',
            nodeNumber: oxeSshStatus?.defaultNode || 1,
            deliveryMode: 'COPY',
          });
          setStep1ManualScript(scriptRes.script || '');
        }
      }
      notify(`1단계 Config 생성 완료: ${cmRes.createdCount}건`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setStep1Executing(false);
    }
  };

  // ==================== Step 2 Handlers ====================
  const handleStep2Create = async () => {
    if (!canPersonManage || !selectedCustomer || step2PersonItems.length === 0) return;
    setStep2Busy(true);
    setStep2Res(null);
    try {
      const check = await api.checkPersons(selectedCustomer, step2PersonItems);
      if ((check.dupEmpIds?.length || 0) > 0 || (check.dupUserNames?.length || 0) > 0) {
        notify(
          `중복 발견 (EmpID: ${check.dupEmpIds.join(', ') || '-'} / UserID: ${check.dupUserNames.join(', ') || '-'}) — 중복 건은 건너뛰고 진행합니다.`,
          'warn'
        );
      }
      const res = await api.createPersons(selectedCustomer, true, true, step2PersonItems);
      setStep2Res(res);
      notify(
        `2단계 Person 생성 완료: ${res.createdItems.length}명 / 건너뜀 ${res.skipped.length} / 실패 ${res.failed.length}`,
        res.failed.length === 0 ? 'ok' : 'warn'
      );
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setStep2Busy(false);
    }
  };

  // ==================== Step 3 Handlers ====================
  const handleStep3Execute = async () => {
    if (!canMediaWrite || step3Rows.length === 0) return;
    if (doRecseeCreate && !recSysCode) {
      notify('Recsee 메인 시스템을 선택하세요.', 'warn');
      return;
    }
    if (doSttAccCreate && !sttGroupNum) {
      notify('STT 상담사 계정 생성 시 소속그룹(t_group)을 반드시 선택하세요.', 'warn');
      return;
    }

    setStep3Busy(true);
    setStep3RecRes(null);
    setStep3SttChRes(null);
    setStep3SttAccRes(null);
    try {
      const recItems = step3Rows
        .filter((r) => r.ext.trim() && isValidIpv4(r.voIP))
        .map((r) => ({ extNum: r.ext.trim(), chIp: r.voIP.trim() }));
      const sttChItems = step3Rows
        .filter((r) => r.ext.trim() && isValidIpv4(r.voIP))
        .map((r) => ({ ext: r.ext.trim(), voIP: r.voIP.trim() }));
      const sttAccItems = step3Rows
        .filter((r) => r.userId.trim() && r.userName.trim())
        .map((r) => ({
          userId: r.userId.trim(),
          userName: r.userName.trim(),
          ext: r.ext.trim(),
          ctiId: r.ctiId.trim(),
          voIP: r.voIP.trim(),
          groupNum: sttGroupNum,
          authType: sttAuthType || '1000',
        }));

      if (doRecseeCreate && recItems.length > 0) {
        const r = await api.createRecseeChannels({
          systemCode: recSysCode,
          includeDual: recIncludeDual,
          items: recItems,
        });
        setStep3RecRes(r);
      }
      if (doSttChCreate && sttChItems.length > 0) {
        const sc = await api.createSttChannels({
          recId: sttOverview?.defaultRecId || '210101',
          trigger: sttOverview?.defaultTrigger || '265',
          extIp: sttOverview?.defaultExtIp || '0.0.0.0',
          items: sttChItems,
        });
        setStep3SttChRes(sc);
      }
      if (doSttAccCreate && sttAccItems.length > 0) {
        const sa = await api.createSttAccounts({
          defaultGroupNum: sttGroupNum,
          defaultAuthType: sttAuthType || '1000',
          defaultPassword: sttOverview?.defaultUserPw || 'ucess1!',
          items: sttAccItems,
        });
        setStep3SttAccRes(sa);
      }
      notify('3단계 녹취 · STT 통합 등록 작업이 완료되었습니다.', 'ok');
      await loadMediaForStep3();
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setStep3Busy(false);
    }
  };

  // ==================== Mode B: Reverse Delete (3 -> 2 -> 1) ====================
  const handleScanDelete = async () => {
    if (!delDnSpec.trim() && !delCtiSpec.trim() && !delEmpIds.trim()) {
      notify('조회할 내선, CTI ID 또는 사번(Employee ID)을 입력하세요.', 'warn');
      return;
    }
    setDelScanning(true);
    setDelScan(null);
    setDelExecRes(null);
    try {
      const res = await api.scanUnifiedDelete({
        customerName: selectedCustomer || undefined,
        dnSpec: delDnSpec.trim() || undefined,
        ctiSpec: delCtiSpec.trim() || undefined,
        employeeIdsRaw: delEmpIds.trim() || undefined,
        includeOxeCheck: delIncludeOxe,
      });
      setDelScan(res);
      setSelRecKeys(new Set(res.recseeChannels.map((c) => `${c.sysName}|${c.chNum}`)));
      setSelSttChExts(new Set(res.sttChannels.map((c) => c.ext)));
      setSelSttAccNums(new Set(res.sttAccounts.map((a) => a.userNum)));
      setSelPersonKeys(new Set(res.persons.map((p) => p.userName)));
      setDelConfigFlags({
        dn: res.genesysConfig.agentDnCount > 0,
        place: res.genesysConfig.placeCount > 0,
        login: res.genesysConfig.agentLoginCount > 0,
        acd: res.genesysConfig.acdPositionCount > 0,
        oxe: res.oxeItems.some((o) => o.exists),
      });
      notify('3계층 통합 삭제 대상 스캔 완료', 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setDelScanning(false);
    }
  };

  const handleExecuteDelete = async () => {
    if (!delScan) return;
    setDelExecuting(true);
    setDelExecRes(null);
    try {
      const recTargets = delScan.recseeChannels
        .filter((c) => selRecKeys.has(`${c.sysName}|${c.chNum}`))
        .map((c) => ({
          sysCode: c.sysCode,
          sysName: c.sysName,
          chNum: c.chNum,
          extNum: c.extNum,
          includeDual: false,
        }));
      const sttExts = delScan.sttChannels
        .filter((c) => selSttChExts.has(c.ext))
        .map((c) => c.ext);
      const sttAccNums = delScan.sttAccounts
        .filter((a) => selSttAccNums.has(a.userNum))
        .map((a) => a.userNum);
      const personTargets = delScan.persons
        .filter((p) => selPersonKeys.has(p.userName))
        .map((p) => ({
          originalUserName: p.userName,
          originalEmployeeId: p.employeeId,
          userName: p.userName,
          employeeId: p.employeeId,
        }));

      const res = await api.executeUnifiedDelete({
        customerName: selectedCustomer || undefined,
        continueOnLayerError: false,
        doRecsee: recTargets.length > 0,
        recseeItems: recTargets,
        doSttChannel: sttExts.length > 0,
        sttChannelExts: sttExts,
        doSttAccount: sttAccNums.length > 0,
        sttAccountUserNums: sttAccNums,
        doPerson: personTargets.length > 0,
        personTargets,
        doGenesysConfig:
          delConfigFlags.dn || delConfigFlags.place || delConfigFlags.login || delConfigFlags.acd,
        dnSpec: delScan.dnList.join(' '),
        ctiSpec: delScan.ctiList.join(' '),
        doAgentDn: delConfigFlags.dn,
        doPlace: delConfigFlags.place,
        doAgentLogin: delConfigFlags.login,
        doAcdPosition: delConfigFlags.acd,
        doOxe: delConfigFlags.oxe && delScan.oxeSshEnabled,
      });
      setDelExecRes(res);
      setDelConfirmOpen(false);
      if (res.ok) notify('3 → 2 → 1 통합 역순 삭제 완료', 'ok');
      else notify('일부 단계 실패 또는 안전 중단되었습니다.', 'warn');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setDelExecuting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Unified Top Sub-Header matching other menus */}
      <div className={selectedCustomer ? 'sub-header person-sub-header' : 'sub-header'}>
        <div className="block-title-group" style={{ minWidth: 0 }}>
          <span className="block-title">통합 생성 · 삭제</span>
          {selectedCustomer && (
            <>
              <span className="person-center-pill">
                <Building2 size={13} style={{ color: 'var(--primary)' }} />
                <span>{selectedCustomer}</span>
              </span>
              <button
                type="button"
                className="prov-center-back-btn"
                onClick={() => setSelectedCustomer('')}
                title="센터 선택 화면으로 돌아가기"
              >
                <ArrowLeft size={13} /> 센터 선택으로
              </button>
            </>
          )}
        </div>

        {selectedCustomer && (
          <div className="person-sub-header-center">
            <SegmentedTabs<UnifiedMode>
              variant="mode"
              value={mode}
              onChange={(m) => {
                setMode(m);
                if (m === 'create' && activeStep === 3 && (!recOverview || !sttOverview)) {
                  loadMediaForStep3();
                }
              }}
              items={[
                { value: 'create', label: '신규 통합 생성 (1 → 2 → 3)' },
                { value: 'delete', label: '통합 안전 삭제 (3 → 2 → 1)' },
              ]}
            />
          </div>
        )}

        {selectedCustomer && (
          <div className="person-sub-header-right">
            <span className="pill neutral">
              {mode === 'create'
                ? '1. 내선·CTI → 2. 상담사 → 3. 녹취·STT'
                : '3. 녹취·STT → 2. 상담사 → 1. Config·OXE'}
            </span>
          </div>
        )}
      </div>

      {/* Main Content */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 14 }}>
        {!selectedCustomer ? (
          <CenterSpotlightPicker
            customers={customers}
            onSelect={setSelectedCustomer}
            title="통합 생성 · 삭제 — 센터 선택"
            placeholder="작업할 고객사/센터 이름을 입력하세요..."
          />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingBottom: 24 }}>

      {/* ==================== MODE A: CREATE WIZARD (1 -> 2 -> 3) ==================== */}
      {mode === 'create' && (
        <>
          {/* Progressive Disclosure Stepper */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
            {[
              { step: 1 as CreateStep, title: '1단계 · 내선 · CTI', sub: 'OXE Script/SSH + Genesys Config', done: Boolean(step1CmRes?.ok) },
              { step: 2 as CreateStep, title: '2단계 · 상담사 · AP(추후)', sub: 'Person 생성 + Agent Login 매핑', done: Boolean(step2Res && step2Res.createdItems.length > 0) },
              { step: 3 as CreateStep, title: '3단계 · 녹취 · STT', sub: 'Recsee(메인+_dual) + STT 채널·계정', done: Boolean(step3RecRes || step3SttChRes || step3SttAccRes) },
            ].map((s) => {
              const active = activeStep === s.step;
              return (
                <button
                  key={s.step}
                  type="button"
                  onClick={() => enterStep(s.step)}
                  className="card"
                  style={{
                    textAlign: 'left',
                    cursor: 'pointer',
                    borderColor: active ? 'var(--primary)' : s.done ? 'var(--ok)' : undefined,
                    boxShadow: active ? '0 0 0 2px rgba(59,130,246,0.18)' : undefined,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontWeight: 700, fontSize: 13 }}>{s.title}</span>
                    {s.done ? (
                      <span className="pill ok"><CheckCircle2 size={11} /> 완료</span>
                    ) : active ? (
                      <span className="pill">진행 중</span>
                    ) : (
                      <span className="pill neutral">선택 이동</span>
                    )}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4 }}>{s.sub}</div>
                </button>
              );
            })}
          </div>

          {/* ---------- STEP 1: DN / CTI ---------- */}
          {activeStep === 1 && (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <span style={{ fontWeight: 700, fontSize: 14 }}>1단계 · 내선(DN) · CTI · 전화기 VOIP IP 입력</span>
                {custObj && custObj.oxePresets?.length > 0 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                    <span>OXE 프리셋:</span>
                    <select
                      className="input"
                      style={{ width: 220 }}
                      value={presetIdx}
                      onChange={(e) => setPresetIdx(Number(e.target.value))}
                    >
                      {custObj.oxePresets.map((p, idx) => (
                        <option key={idx} value={idx}>
                          {p.label || `Entity ${p.entityNo} / PG ${p.agentPg}`}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="infra-fields-3">
                <div>
                  <label className="field-label">내선번호 (3XXXX, 예: 35018~35020)</label>
                  <input className="input mono" value={dnSpec} onChange={(e) => setDnSpec(e.target.value)} placeholder="35018~35020" />
                  <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 3 }}>
                    파싱: {dnExpanded.numbers.length}건
                  </div>
                </div>
                <div>
                  <label className="field-label">CTI ID (7XXXX, 예: 75018~75020)</label>
                  <input className="input mono" value={ctiSpec} onChange={(e) => setCtiSpec(e.target.value)} placeholder="75018~75020" />
                  <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 3 }}>
                    파싱: {ctiExpanded.numbers.length}건
                  </div>
                </div>
                <div>
                  <label className="field-label">전화기 시작 VOIP IP (3단계 녹취·STT 자동 전달용)</label>
                  <input className="input mono" value={voipStartIp} onChange={(e) => setVoipStartIp(e.target.value)} placeholder="10.62.146.148" />
                  <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 3 }}>
                    입력 시 3단계 VOIP IP가 자동 생성됩니다
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="btn sm" disabled={step1Checking} onClick={handleStep1Check}>
                    {step1Checking ? <Loader2 size={12} className="spin" /> : <Search size={12} />} 사전 중복 확인 (OXE + Config)
                  </button>
                  <button type="button" className="btn sm primary" disabled={!canProvisionWrite || step1Executing} onClick={handleStep1Create}>
                    {step1Executing ? <Loader2 size={12} className="spin" /> : <Play size={12} />} 1단계 Config · OXE 생성 실행
                  </button>
                </div>
                <button type="button" className="btn sm primary" onClick={() => enterStep(2)}>
                  다음: 2단계(상담사)로 이동 <ArrowRight size={13} />
                </button>
              </div>

              {step1CmCheckDone && (
                <div style={{ fontSize: 12, padding: 8, borderRadius: 6, background: 'var(--surface-alt)' }}>
                  Genesys Config 중복: <strong>{step1CmFindCount}</strong>건
                  {step1OxeCheck && (
                    <> · OXE 기존 존재: <strong>{step1OxeCheck.items.filter((i) => i.exists).length}</strong>건 ({step1OxeCheck.nodeLabel})</>
                  )}
                </div>
              )}

              {step1CmRes && (
                <div style={{ fontSize: 12, padding: 10, borderRadius: 6, background: 'var(--surface-alt)' }}>
                  <div>Config 생성: 성공 {step1CmRes.createdCount} · 건너뜀 {step1CmRes.skippedCount} · 실패 {step1CmRes.failedCount}</div>
                  {step1OxeRes && (
                    <div style={{ marginTop: 4 }}>
                      OXE 실행({step1OxeRes.nodeLabel}): {step1OxeRes.ok ? '성공' : '수동/확인필요'} — {step1OxeRes.message}
                    </div>
                  )}
                </div>
              )}

              {step1ManualScript && (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <span style={{ fontSize: 12, fontWeight: 600 }}>OXE 수동 적용 스크립트 (복사 후 OXE 터미널 실행)</span>
                    <button
                      type="button"
                      className="btn xs"
                      onClick={() => {
                        navigator.clipboard.writeText(step1ManualScript);
                        notify('OXE 스크립트를 복사했습니다.', 'ok');
                      }}
                    >
                      <Copy size={11} /> 복사
                    </button>
                  </div>
                  <pre className="mono" style={{ fontSize: 11, padding: 10, borderRadius: 6, background: 'var(--surface-alt)', maxHeight: 160, overflow: 'auto' }}>
                    {step1ManualScript}
                  </pre>
                </div>
              )}
            </div>
          )}

          {/* ---------- STEP 2: PERSON (+ AP FUTURE) ---------- */}
          {activeStep === 2 && (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Users size={16} style={{ color: 'var(--primary)' }} />
                  <span style={{ fontWeight: 700, fontSize: 14 }}>2단계 · Genesys Person 등록 (1단계 CTI ID 자동 매핑)</span>
                </div>
                <SegmentedTabs<'rule' | 'paste'>
                  value={personInputMode}
                  onChange={setPersonInputMode}
                  items={[
                    { value: 'rule', label: '규칙 생성' },
                    { value: 'paste', label: '엑셀 붙여넣기' },
                  ]}
                />
              </div>

              <div className="card" style={{ padding: '8px 12px', background: 'var(--surface-alt)', fontSize: 12, color: 'var(--muted)' }}>
                <strong>업무 AP 계정 연동 (추후 예정):</strong> Person의 <span className="mono">Employee ID</span>가 AP 계정 ID와 STT 상담사 ID로 사용됩니다. 현재 단계는 Genesys Person만 생성 후 3단계 STT로 자동 전달됩니다.
              </div>

              {personInputMode === 'rule' ? (
                <div className="infra-fields-4">
                  <div>
                    <label className="field-label">상담사 ID (Employee ID 접두어)</label>
                    <input className="input mono" value={empPrefix} onChange={(e) => setEmpPrefix(e.target.value)} placeholder="예: 20260" />
                  </div>
                  <div>
                    <label className="field-label">Emp 시작번호 / 자릿수</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input className="input mono" value={empStart} onChange={(e) => setEmpStart(e.target.value)} placeholder="1" />
                      <input className="input mono" style={{ width: 64 }} value={empPad} onChange={(e) => setEmpPad(e.target.value)} placeholder="3" />
                    </div>
                  </div>
                  <div>
                    <label className="field-label">상담사명 (User ID = First Name 접두어)</label>
                    <input className="input mono" value={userPrefix} onChange={(e) => setUserPrefix(e.target.value)} placeholder="예: lbu_ag" />
                  </div>
                  <div>
                    <label className="field-label">User 시작 / Last Name</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input className="input mono" style={{ width: 70 }} value={userStart} onChange={(e) => setUserStart(e.target.value)} />
                      <input className="input" value={lastNameFixed} onChange={(e) => setLastNameFixed(e.target.value)} placeholder={selectedCustomer} />
                    </div>
                  </div>
                </div>
              ) : (
                <div>
                  <label className="field-label">줄별 붙여넣기: EmployeeID [탭/공백] UserID(FirstName) [탭/공백 LastName] [탭/공백 AgentLogin]</label>
                  <textarea
                    className="input mono"
                    rows={4}
                    value={personPasteRaw}
                    onChange={(e) => setPersonPasteRaw(e.target.value)}
                    placeholder={'20260001\tlbu_ag01\n20260002\tlbu_ag02'}
                  />
                </div>
              )}

              {step2PersonItems.length > 0 && (
                <div style={{ maxHeight: 220, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>상담사 ID (Employee ID)</th>
                        <th>상담사명 (User ID / First)</th>
                        <th>Last Name</th>
                        <th>Agent Login (CTI ID)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {step2PersonItems.map((it, i) => (
                        <tr key={`${it.employeeId}-${i}`}>
                          <td>{i + 1}</td>
                          <td className="mono">{it.employeeId}</td>
                          <td className="mono">{it.firstName}</td>
                          <td>{it.lastName}</td>
                          <td className="mono">{it.agentLogin || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <button
                  type="button"
                  className="btn sm primary"
                  disabled={!canPersonManage || step2Busy || step2PersonItems.length === 0}
                  onClick={handleStep2Create}
                >
                  {step2Busy ? <Loader2 size={12} className="spin" /> : <Play size={12} />}
                  2단계 Person 일괄 생성 ({step2PersonItems.length}명)
                </button>
                <button type="button" className="btn sm primary" onClick={() => enterStep(3)}>
                  다음: 3단계(녹취 · STT)로 이동 <ArrowRight size={13} />
                </button>
              </div>

              {step2Res && (
                <div style={{ fontSize: 12, padding: 10, borderRadius: 6, background: 'var(--surface-alt)' }}>
                  생성: {step2Res.createdItems.length}명 · 건너뜀: {step2Res.skipped.length} · 실패: {step2Res.failed.length}
                </div>
              )}
            </div>
          )}

          {/* ---------- STEP 3: RECSEE + STT ---------- */}
          {activeStep === 3 && (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <span style={{ fontWeight: 700, fontSize: 14 }}>3단계 · 녹취(Recsee) 및 STT(채널 · 상담사 계정) 일괄 등록</span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="btn xs" onClick={syncStep3RowsFromCarryOver}>
                    1·2단계 입력 다시 가져오기
                  </button>
                  <button type="button" className="btn xs" disabled={step3LoadingMedia} onClick={loadMediaForStep3}>
                    {step3LoadingMedia ? '서버 정보 조회 중...' : '서버 상태 새로고침'}
                  </button>
                </div>
              </div>

              {/* Targets toggles & selectors */}
              <div className="infra-fields-3">
                <div className="card" style={{ padding: 10 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
                    <input type="checkbox" checked={doRecseeCreate} onChange={(e) => setDoRecseeCreate(e.target.checked)} />
                    <span>Recsee 녹취 채널 등록</span>
                  </label>
                  {doRecseeCreate && (
                    <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <select className="input" value={recSysCode} onChange={(e) => setRecSysCode(e.target.value)}>
                        <option value="">-- Recsee 서버 선택 --</option>
                        {(recOverview?.systems || []).map((s) => (
                          <option key={s.mainCode} value={s.mainCode}>
                            {s.mainName} (여유 {s.minAvailable}){s.recommended ? ' [추천]' : ''}
                          </option>
                        ))}
                      </select>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                        <input type="checkbox" checked={recIncludeDual} onChange={(e) => setRecIncludeDual(e.target.checked)} />
                        <span>메인 + _dual 이중화 1:1 동시 등록</span>
                      </label>
                    </div>
                  )}
                </div>

                <div className="card" style={{ padding: 10 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
                    <input type="checkbox" checked={doSttChCreate} onChange={(e) => setDoSttChCreate(e.target.checked)} />
                    <span>Voistore STT 채널 등록</span>
                  </label>
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8 }}>
                    {sttOverview ? (
                      <>
                        잔여 라이선스 <strong>{sttOverview.availableCount}</strong> / {sttOverview.normalLimit}
                        <br />
                        자동 배정 시작 슬롯: <strong className="mono">#{sttOverview.freeSlots[0] ?? '-'}</strong>
                      </>
                    ) : (
                      'STT 서버 정보 대기 중'
                    )}
                  </div>
                </div>

                <div className="card" style={{ padding: 10 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
                    <input type="checkbox" checked={doSttAccCreate} onChange={(e) => setDoSttAccCreate(e.target.checked)} />
                    <span>STT 상담사 계정 (t_account)</span>
                  </label>
                  {doSttAccCreate && (
                    <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <select className="input" value={sttGroupNum} onChange={(e) => setSttGroupNum(e.target.value)}>
                        <option value="">-- t_group 소속그룹 (필수) --</option>
                        {(sttOverview?.groups || []).map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.pathLabel}
                          </option>
                        ))}
                      </select>
                      <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                        권한: {sttAuthType} Default Users · 초기 PW: {sttOverview?.defaultUserPw || 'ucess1!'}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Editable Mapped Table */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 600 }}>
                    최종 등록 대상 행 ({step3Rows.length}건 — 직접 수정 가능)
                  </span>
                  <button
                    type="button"
                    className="btn xs"
                    onClick={() =>
                      setStep3Rows((r) => [...r, { ext: '', ctiId: '', voIP: '', userId: '', userName: '' }])
                    }
                  >
                    + 행 추가
                  </button>
                </div>
                <div style={{ maxHeight: 260, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>내선번호 (Recsee·STT)</th>
                        <th>VOIP IP (Recsee·STT·userFax)</th>
                        <th>CTI ID (Agent Login)</th>
                        <th>상담사 ID (EmpID)</th>
                        <th>상담사명 (First/UserID)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {step3Rows.map((row, idx) => (
                        <tr key={idx}>
                          <td>{idx + 1}</td>
                          <td>
                            <input
                              className="input mono"
                              value={row.ext}
                              onChange={(e) =>
                                setStep3Rows((prev) => prev.map((x, i) => (i === idx ? { ...x, ext: e.target.value } : x)))
                              }
                            />
                          </td>
                          <td>
                            <input
                              className="input mono"
                              value={row.voIP}
                              onChange={(e) =>
                                setStep3Rows((prev) => prev.map((x, i) => (i === idx ? { ...x, voIP: e.target.value } : x)))
                              }
                              placeholder="10.62.146.148"
                            />
                          </td>
                          <td>
                            <input
                              className="input mono"
                              value={row.ctiId}
                              onChange={(e) =>
                                setStep3Rows((prev) => prev.map((x, i) => (i === idx ? { ...x, ctiId: e.target.value } : x)))
                              }
                            />
                          </td>
                          <td>
                            <input
                              className="input mono"
                              value={row.userId}
                              onChange={(e) =>
                                setStep3Rows((prev) => prev.map((x, i) => (i === idx ? { ...x, userId: e.target.value } : x)))
                              }
                            />
                          </td>
                          <td>
                            <input
                              className="input mono"
                              value={row.userName}
                              onChange={(e) =>
                                setStep3Rows((prev) => prev.map((x, i) => (i === idx ? { ...x, userName: e.target.value } : x)))
                              }
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {(recOverview?.error || sttOverview?.error) && onOpenInfraSettings && (
                <div style={{ fontSize: 12, color: 'var(--warn)', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <AlertTriangle size={14} />
                  <span>{recOverview?.error || sttOverview?.error}</span>
                  <button type="button" className="btn xs" onClick={onOpenInfraSettings}>연결 관리</button>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn sm primary"
                  disabled={!canMediaWrite || step3Busy || step3Rows.length === 0}
                  onClick={handleStep3Execute}
                >
                  {step3Busy ? <Loader2 size={12} className="spin" /> : <Layers size={12} />}
                  3단계 녹취 · STT 일괄 등록 실행
                </button>
              </div>

              {(step3RecRes || step3SttChRes || step3SttAccRes) && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8 }}>
                  {step3RecRes && (
                    <div className="card" style={{ padding: 10, fontSize: 12 }}>
                      <strong>Recsee 채널:</strong> 성공 {step3RecRes.successCount} · 건너뜀 {step3RecRes.skippedCount} · 실패 {step3RecRes.failedCount}
                    </div>
                  )}
                  {step3SttChRes && (
                    <div className="card" style={{ padding: 10, fontSize: 12 }}>
                      <strong>STT 채널:</strong> 성공 {step3SttChRes.successCount} · 건너뜀 {step3SttChRes.skippedCount} · 실패 {step3SttChRes.failedCount}
                    </div>
                  )}
                  {step3SttAccRes && (
                    <div className="card" style={{ padding: 10, fontSize: 12 }}>
                      <strong>STT 계정:</strong> 성공 {step3SttAccRes.successCount} · 건너뜀 {step3SttAccRes.skippedCount} · 실패 {step3SttAccRes.failedCount}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* ==================== MODE B: SAFE REVERSE DELETE (3 -> 2 -> 1) ==================== */}
      {mode === 'delete' && (
        <>
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldAlert size={16} style={{ color: 'var(--err)' }} />
              <span style={{ fontWeight: 700, fontSize: 14 }}>
                통합 안전 삭제 — 3단계(녹취·STT) → 2단계(Person·AP[추후]) → 1단계(Config·OXE)
              </span>
            </div>
            <div className="infra-fields-3">
              <div>
                <label className="field-label">삭제할 내선번호 (DN, 예: 35018~35020)</label>
                <input className="input mono" value={delDnSpec} onChange={(e) => setDelDnSpec(e.target.value)} placeholder="35018~35020" />
              </div>
              <div>
                <label className="field-label">삭제할 CTI ID (7XXXX, 예: 75018~75020)</label>
                <input className="input mono" value={delCtiSpec} onChange={(e) => setDelCtiSpec(e.target.value)} placeholder="75018~75020" />
              </div>
              <div>
                <label className="field-label">추가 사번(EmpID) 필터 (선택)</label>
                <input className="input mono" value={delEmpIds} onChange={(e) => setDelEmpIds(e.target.value)} placeholder="예: 20260001" />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                <input type="checkbox" checked={delIncludeOxe} onChange={(e) => setDelIncludeOxe(e.target.checked)} />
                <span>OXE 교환기 실시간 존재 확인 포함</span>
              </label>
              <button type="button" className="btn sm primary" disabled={delScanning} onClick={handleScanDelete}>
                {delScanning ? <Loader2 size={12} className="spin" /> : <Search size={12} />} 3계층 삭제 대상 사전 스캔
              </button>
            </div>
          </div>

          {delScan && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {delScan.warnings?.length > 0 && (
                <div className="card" style={{ borderColor: 'var(--warn)', background: 'rgba(245,158,11,0.08)', fontSize: 12 }}>
                  {delScan.warnings.map((w, i) => <div key={i}>• {w}</div>)}
                </div>
              )}

              {/* Layer 3 Preview */}
              <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontWeight: 700, fontSize: 13 }}>
                  1순서 삭제 · 3단계 녹취(Recsee) 및 STT (총{' '}
                  {delScan.recseeChannels.length + delScan.sttChannels.length + delScan.sttAccounts.length}건 탐지)
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 8, fontSize: 12 }}>
                  <div className="card" style={{ padding: 8 }}>
                    <strong>Recsee 채널 ({delScan.recseeChannels.length}건)</strong>
                    {delScan.recseeChannels.map((c) => {
                      const k = `${c.sysName}|${c.chNum}`;
                      return (
                        <label key={k} style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                          <input
                            type="checkbox"
                            checked={selRecKeys.has(k)}
                            onChange={(e) => {
                              const next = new Set(selRecKeys);
                              if (e.target.checked) next.add(k);
                              else next.delete(k);
                              setSelRecKeys(next);
                            }}
                          />
                          <span className="mono">{c.extNum} · {c.sysName} #{c.chNum} ({c.chIp})</span>
                        </label>
                      );
                    })}
                  </div>
                  <div className="card" style={{ padding: 8 }}>
                    <strong>STT 채널 ({delScan.sttChannels.length}건)</strong>
                    {delScan.sttChannels.map((c) => (
                      <label key={c.ext} style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                        <input
                          type="checkbox"
                          checked={selSttChExts.has(c.ext)}
                          onChange={(e) => {
                            const next = new Set(selSttChExts);
                            if (e.target.checked) next.add(c.ext);
                            else next.delete(c.ext);
                            setSelSttChExts(next);
                          }}
                        />
                        <span className="mono">{c.ext} · CH#{c.chNum} ({c.voIP})</span>
                      </label>
                    ))}
                  </div>
                  <div className="card" style={{ padding: 8 }}>
                    <strong>STT 상담사 계정 ({delScan.sttAccounts.length}명)</strong>
                    {delScan.sttAccounts.map((a) => (
                      <label key={a.userNum} style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                        <input
                          type="checkbox"
                          checked={selSttAccNums.has(a.userNum)}
                          onChange={(e) => {
                            const next = new Set(selSttAccNums);
                            if (e.target.checked) next.add(a.userNum);
                            else next.delete(a.userNum);
                            setSelSttAccNums(next);
                          }}
                        />
                        <span className="mono">{a.userId} ({a.userName}) · 내선 {a.ext}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              {/* Layer 2 Preview */}
              <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontWeight: 700, fontSize: 13 }}>
                  2순서 삭제 · 2단계 Genesys Person ({delScan.persons.length}명 탐지) · <span style={{ color: 'var(--muted)', fontWeight: 400 }}>{delScan.apNote}</span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 12 }}>
                  {delScan.persons.map((p) => (
                    <label key={p.userName} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <input
                        type="checkbox"
                        checked={selPersonKeys.has(p.userName)}
                        onChange={(e) => {
                          const next = new Set(selPersonKeys);
                          if (e.target.checked) next.add(p.userName);
                          else next.delete(p.userName);
                          setSelPersonKeys(next);
                        }}
                      />
                      <span className="mono">{p.userName} ({p.employeeId}) [Login: {p.agentLogin || '-'}]</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Layer 1 Preview */}
              <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontWeight: 700, fontSize: 13 }}>
                  3순서 삭제 · 1단계 Genesys Config 및 교환기 OXE
                </div>
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 12 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <input type="checkbox" checked={delConfigFlags.place} onChange={(e) => setDelConfigFlags((f) => ({ ...f, place: e.target.checked }))} />
                    <span>Place ({delScan.genesysConfig.placeCount}건)</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <input type="checkbox" checked={delConfigFlags.dn} onChange={(e) => setDelConfigFlags((f) => ({ ...f, dn: e.target.checked }))} />
                    <span>Agent DN ({delScan.genesysConfig.agentDnCount}건)</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <input type="checkbox" checked={delConfigFlags.acd} onChange={(e) => setDelConfigFlags((f) => ({ ...f, acd: e.target.checked }))} />
                    <span>ACD Position ({delScan.genesysConfig.acdPositionCount}건)</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <input type="checkbox" checked={delConfigFlags.login} onChange={(e) => setDelConfigFlags((f) => ({ ...f, login: e.target.checked }))} />
                    <span>Agent Login ({delScan.genesysConfig.agentLoginCount}건)</span>
                  </label>
                  {delScan.oxeSshEnabled && (
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <input type="checkbox" checked={delConfigFlags.oxe} onChange={(e) => setDelConfigFlags((f) => ({ ...f, oxe: e.target.checked }))} />
                      <span>OXE 교환기 실객체 ({delScan.oxeItems.filter((o) => o.exists).length}건)</span>
                    </label>
                  )}
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="btn sm danger"
                    disabled={delExecuting}
                    onClick={() => setDelConfirmOpen(true)}
                  >
                    <Trash2 size={12} /> 선택 항목 역순(3→2→1) 삭제 실행
                  </button>
                </div>
              </div>
            </div>
          )}

          {delExecRes && (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontWeight: 700, fontSize: 13 }}>
                역순 삭제 실행 결과 ({delExecRes.elapsedSeconds}s)
                {delExecRes.haltedAtLayer && (
                  <span style={{ color: 'var(--err)', marginLeft: 8 }}>
                    — {delExecRes.haltedAtLayer}단계 오류로 하위 삭제 안전 중단됨
                  </span>
                )}
              </div>
              {delExecRes.layers.map((l) => (
                <div key={l.layer} style={{ padding: 8, borderRadius: 6, background: 'var(--surface-alt)', fontSize: 12 }}>
                  <strong>{l.stepName}</strong> [{l.status}] — 삭제 {l.deletedCount} / 건너뜀 {l.skippedCount} / 실패 {l.failedCount}
                </div>
              ))}
              <pre className="mono" style={{ fontSize: 11.5, margin: 0, padding: 10, borderRadius: 6, background: 'var(--surface-alt)', maxHeight: 200, overflow: 'auto', whiteSpace: 'pre-wrap' }}>
                {delExecRes.logs.join('\n')}
              </pre>
            </div>
          )}
        </>
      )}

          </div>
        )}
      </div>

      {/* Confirmation Modal for Reverse Delete */}
      {delConfirmOpen && delScan && (
        <div className="modal-backdrop" onClick={() => !delExecuting && setDelConfirmOpen(false)}>
          <div className="modal-card" style={{ width: 520 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span style={{ fontWeight: 700, color: 'var(--err)' }}>통합 역순(3→2→1) 삭제 최종 확인</span>
              <button type="button" className="btn xs" disabled={delExecuting} onClick={() => setDelConfirmOpen(false)}>
                <X size={12} />
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
              <p style={{ margin: 0 }}>아래 순서대로 선택된 자원을 영구 삭제합니다. 상위 단계 실패 시 하위 단계 삭제는 자동으로 중단됩니다.</p>
              <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
                <li><strong>3단계 녹취·STT:</strong> Recsee {selRecKeys.size}건, STT 채널 {selSttChExts.size}건, STT 계정 {selSttAccNums.size}명</li>
                <li><strong>2단계 Person:</strong> Genesys Person {selPersonKeys.size}명 (AP 연동 추후)</li>
                <li>
                  <strong>1단계 Config·OXE:</strong> Place({delConfigFlags.place ? delScan.genesysConfig.placeCount : 0}), DN({delConfigFlags.dn ? delScan.genesysConfig.agentDnCount : 0}), ACD({delConfigFlags.acd ? delScan.genesysConfig.acdPositionCount : 0}), Login({delConfigFlags.login ? delScan.genesysConfig.agentLoginCount : 0})
                  {delConfigFlags.oxe && delScan.oxeSshEnabled ? `, OXE(${delScan.oxeItems.filter((o) => o.exists).length})` : ''}
                </li>
              </ul>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn sm" disabled={delExecuting} onClick={() => setDelConfirmOpen(false)}>취소</button>
              <button type="button" className="btn sm danger" disabled={delExecuting} onClick={handleExecuteDelete}>
                {delExecuting ? <Loader2 size={12} className="spin" /> : <Trash2 size={12} />} 확인 및 역순 삭제 시작
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Edit3,
  Layers,
  Loader2,
  Lock,
  Play,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { CenterSpotlightPicker } from '../components/CenterSpotlightPicker';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { UnifiedApCreateSection } from '../components/UnifiedApCreateSection';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import {
  applySetSelectionChanges,
  useCheckboxRangeSelect,
} from '../hooks/useCheckboxRangeSelect';
import {
  ApContextResponse,
  CustomerDto,
  OxeExecuteResponse,
  OxeSshStatusResponse,
  RecseeOverviewResponse,
  SttOverviewResponse,
  UnifiedDeleteScanResponse,
} from '../types/portal';
import { expandNumberSpec, incrementIpv4, isValidIpv4 } from '../utils/mediaSpec';

interface Props {
  customers: CustomerDto[];
  canProvisionWrite?: boolean;
  canPersonManage?: boolean;
  canApRead?: boolean;
  canMediaRead?: boolean;
  canMediaWrite?: boolean;
  isVisible?: boolean;
  onOpenInfraSettings?: () => void;
}

type UnifiedMode = 'create' | 'delete';
type CreateStep = 1 | 2 | 3;
type LayerExecStatus = 'idle' | 'running' | 'success' | 'skipped' | 'error' | 'halted';

interface Step3RowItem {
  ext: string;
  ctiId: string;
  voIP: string;
  userId: string;
  userName: string;
}

function parseSeqStartAndPad(raw: string): { startNum: number; pad: number } {
  const s = raw.trim();
  if (!/^\d+$/.test(s)) return { startNum: 1, pad: 3 };
  const parsed = parseInt(s, 10);
  const startNum = Number.isNaN(parsed) ? 1 : parsed;
  const explicitZeroPad = s.length > 1 && s.startsWith('0');
  const pad = explicitZeroPad ? s.length : Math.max(3, s.length);
  return { startNum, pad };
}

export const UnifiedProvisionPage: React.FC<Props> = ({
  customers,
  canProvisionWrite = false,
  canPersonManage = false,
  canApRead = true,
  canMediaRead = false,
  canMediaWrite = false,
  isVisible = true,
  onOpenInfraSettings,
}) => {
  const { user } = useAuth();
  const { notify } = useToast();

  const allowedCustomers = useMemo(() => {
    if (user?.restrictToAssigned && user.role !== 'ADMIN') {
      const allowed = new Set((user.assignedCustomers || []).map((c) => c.trim().toLowerCase()));
      return customers.filter((c) => allowed.has(c.name.trim().toLowerCase()));
    }
    return customers;
  }, [customers, user]);

  const [selectedCustomer, setSelectedCustomer] = useState('');
  const [mode, setMode] = useState<UnifiedMode>('create');
  const [activeStep, setActiveStep] = useState<CreateStep>(1);

  useEffect(() => {
    if (!selectedCustomer && allowedCustomers.length === 1) {
      setSelectedCustomer(allowedCustomers[0].name);
    }
  }, [allowedCustomers, selectedCustomer]);

  const custObj = useMemo(
    () => allowedCustomers.find((c) => c.name === selectedCustomer) || null,
    [allowedCustomers, selectedCustomer]
  );

  // ==================== Mode A: Create (1 -> 2 -> 3) ====================
  const [dnSpec, setDnSpec] = useState('');
  const [ctiSpec, setCtiSpec] = useState('');
  const [voipStartIp, setVoipStartIp] = useState('');
  const [presetIdx, setPresetIdx] = useState(0);
  const [oxeSshStatus, setOxeSshStatus] = useState<OxeSshStatusResponse | null>(null);
  const [step1Executing, setStep1Executing] = useState(false);
  const [step1ErrorMsg, setStep1ErrorMsg] = useState('');
  const [step1SkipNotice, setStep1SkipNotice] = useState('');
  const [step1Completed, setStep1Completed] = useState(false);
  const [step1ManualScript, setStep1ManualScript] = useState('');

  // Step 2 inputs (Person + AP)
  const [personInputMode, setPersonInputMode] = useState<'rule' | 'paste'>('rule');
  const [empPrefix, setEmpPrefix] = useState('');
  const [empStart, setEmpStart] = useState('1');
  const [userPrefix, setUserPrefix] = useState('');
  const [lastNameFixed, setLastNameFixed] = useState('');
  const [step2RuleCount, setStep2RuleCount] = useState('1');
  const [personPasteRaw, setPersonPasteRaw] = useState('');
  const [step2Busy, setStep2Busy] = useState(false);
  const [step2ErrorMsg, setStep2ErrorMsg] = useState('');
  const [step2SkipNotice, setStep2SkipNotice] = useState('');
  const [step2Completed, setStep2Completed] = useState(false);
  const [step2PersonCollapsed, setStep2PersonCollapsed] = useState(false);
  const [step2ApOnlyMode, setStep2ApOnlyMode] = useState(false);

  // Step 2-B inputs (AP Account Creation)
  const [apContext, setApContext] = useState<ApContextResponse | null>(null);
  const [apLoading, setApLoading] = useState(false);
  const [apError, setApError] = useState('');
  const [apCompleted, setApCompleted] = useState(false);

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
  const [step3ErrorMsg, setStep3ErrorMsg] = useState('');
  const [step3SkipNotice, setStep3SkipNotice] = useState('');
  const [step3Completed, setStep3Completed] = useState(false);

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
  const [selApAgentIds, setSelApAgentIds] = useState<Set<string>>(new Set());
  const [selApCtis, setSelApCtis] = useState<Set<string>>(new Set());
  const [delConfigFlags, setDelConfigFlags] = useState({
    dn: true,
    place: true,
    login: true,
    acd: true,
    oxe: true,
  });
  const [delConfirmOpen, setDelConfirmOpen] = useState(false);
  const [delConfirmText, setDelConfirmText] = useState('');
  const [delExecuting, setDelExecuting] = useState(false);
  const [layerStatuses, setLayerStatuses] = useState<{ 3: LayerExecStatus; 2: LayerExecStatus; 1: LayerExecStatus }>({
    3: 'idle',
    2: 'idle',
    1: 'idle',
  });
  const [layerErrors, setLayerErrors] = useState<{ 3?: string; 2?: string; 1?: string }>({});
  const [delFlowDone, setDelFlowDone] = useState(false);

  const delListsDisabled = delExecuting || delFlowDone;
  const delRecOrderedKeys = useMemo(
    () => (delScan?.recseeChannels || []).map((c) => `${c.sysName}|${c.chNum}`),
    [delScan]
  );
  const delRecRangeSel = useCheckboxRangeSelect<string>({
    orderedKeys: delRecOrderedKeys,
    isSelected: (k) => selRecKeys.has(k),
    applyChanges: (changes) => applySetSelectionChanges(setSelRecKeys, changes),
    disabled: delListsDisabled,
  });
  const delSttChOrderedKeys = useMemo(
    () => (delScan?.sttChannels || []).map((c) => c.ext),
    [delScan]
  );
  const delSttChRangeSel = useCheckboxRangeSelect<string>({
    orderedKeys: delSttChOrderedKeys,
    isSelected: (k) => selSttChExts.has(k),
    applyChanges: (changes) => applySetSelectionChanges(setSelSttChExts, changes),
    disabled: delListsDisabled,
  });
  const delSttAccOrderedKeys = useMemo(
    () => (delScan?.sttAccounts || []).map((a) => a.userNum),
    [delScan]
  );
  const delSttAccRangeSel = useCheckboxRangeSelect<string>({
    orderedKeys: delSttAccOrderedKeys,
    isSelected: (k) => selSttAccNums.has(k),
    applyChanges: (changes) => applySetSelectionChanges(setSelSttAccNums, changes),
    disabled: delListsDisabled,
  });
  const delApAgentOrderedKeys = useMemo(
    () => (delScan?.apAgents || []).map((a) => a.agentId),
    [delScan]
  );
  const delApAgentRangeSel = useCheckboxRangeSelect<string>({
    orderedKeys: delApAgentOrderedKeys,
    isSelected: (k) => selApAgentIds.has(k),
    applyChanges: (changes) => applySetSelectionChanges(setSelApAgentIds, changes),
    disabled: delListsDisabled,
  });
  const delPersonOrderedKeys = useMemo(
    () => (delScan?.persons || []).map((p) => p.userName),
    [delScan]
  );
  const delPersonRangeSel = useCheckboxRangeSelect<string>({
    orderedKeys: delPersonOrderedKeys,
    isSelected: (k) => selPersonKeys.has(k),
    applyChanges: (changes) => applySetSelectionChanges(setSelPersonKeys, changes),
    disabled: delListsDisabled,
  });
  const delApCtiOrderedKeys = useMemo(
    () => (delScan?.apCtis || []).map((c) => `${c.centerId || 'C0001'}|${c.ctiId}`),
    [delScan]
  );
  const delApCtiRangeSel = useCheckboxRangeSelect<string>({
    orderedKeys: delApCtiOrderedKeys,
    isSelected: (k) => selApCtis.has(k),
    applyChanges: (changes) => applySetSelectionChanges(setSelApCtis, changes),
    disabled: delListsDisabled,
  });

  useEffect(() => {
    if (!isVisible) return;
    api.getOxeSshStatus().then(setOxeSshStatus).catch(() => {});
  }, [isVisible]);

  useEffect(() => {
    if (custObj) {
      setLastNameFixed(custObj.name);
      const validIdx = (custObj.oxePresets || []).findIndex(
        (p) => /^\d+$/.test((p.entityNo || '').trim()) && /^\d+$/.test((p.agentPg || '').trim())
      );
      setPresetIdx(validIdx >= 0 ? validIdx : 0);
    }
  }, [custObj]);

  const dnExpanded = useMemo(() => expandNumberSpec(dnSpec), [dnSpec]);
  const ctiExpanded = useMemo(() => expandNumberSpec(ctiSpec), [ctiSpec]);
  const step1HasNumberInput = Boolean(dnSpec.trim() || ctiSpec.trim());
  const step1Ready =
    dnExpanded.errors.length === 0 &&
    ctiExpanded.errors.length === 0 &&
    (dnExpanded.numbers.length > 0 || ctiExpanded.numbers.length > 0);

  const step1CarryCount = Math.max(ctiExpanded.numbers.length, dnExpanded.numbers.length);
  const step2HasAnyInput =
    personInputMode === 'paste'
      ? Boolean(personPasteRaw.trim())
      : Boolean(empPrefix.trim() || userPrefix.trim());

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
    const manualCount = Math.min(500, Math.max(0, parseInt(step2RuleCount, 10) || 0));
    const count = step1CarryCount > 0 ? step1CarryCount : manualCount;
    if (count === 0 || (!empPrefix.trim() && !userPrefix.trim())) return [];
    const { startNum: eStart, pad: ePad } = parseSeqStartAndPad(empStart);
    const customNames = userPrefix
      .split(/[\r\n,\s\t]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const out = [];
    for (let i = 0; i < count; i++) {
      const eNum = String(eStart + i).padStart(ePad, '0');
      const empId = empPrefix.trim() ? `${empPrefix.trim()}${eNum}` : (customNames[i] || '');
      if (!empId) continue;
      // 사용자명 미입력 시 기본 Employee ID 동일, 지정 시 넘버링 없이 지정 이름 그대로 사용
      const uId = customNames[i] || empId;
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
    userPrefix,
    lastNameFixed,
    step2RuleCount,
    step1CarryCount,
    selectedCustomer,
    ctiExpanded.numbers,
  ]);

  const existingRecPairByExt = useMemo(() => {
    const map = new Map<string, { hasMain: boolean; hasDual: boolean; chIp: string }>();
    if (recOverview?.pairedChannels?.length) {
      recOverview.pairedChannels.forEach((p) => {
        const ext = (p.extNum || '').trim();
        if (!ext) return;
        map.set(ext, {
          hasMain: Boolean(p.main),
          hasDual: Boolean(p.dual),
          chIp: (p.chIp || p.main?.chIp || p.dual?.chIp || '').trim(),
        });
      });
    } else if (recOverview?.channels?.length) {
      recOverview.channels.forEach((c) => {
        const ext = (c.extNum || '').trim();
        if (!ext) return;
        const cur = map.get(ext) || { hasMain: false, hasDual: false, chIp: '' };
        if (c.isDual) cur.hasDual = true;
        else cur.hasMain = true;
        if (!cur.chIp && c.chIp) cur.chIp = c.chIp.trim();
        map.set(ext, cur);
      });
    }
    return map;
  }, [recOverview]);

  const existingSttChByExt = useMemo(() => {
    const map = new Map<string, { chNum: number; voIP: string }>();
    (sttOverview?.channels || []).forEach((c) => {
      const ext = (c.ext || '').trim();
      if (ext) map.set(ext, { chNum: c.chNum, voIP: (c.voIP || '').trim() });
    });
    return map;
  }, [sttOverview]);

  const existingSttAccByUserId = useMemo(() => {
    const set = new Set<string>();
    (sttOverview?.accounts || []).forEach((a) => {
      const uid = (a.userId || '').trim().toLowerCase();
      if (uid) set.add(uid);
    });
    return set;
  }, [sttOverview]);

  const isRecseeFullyRegistered = useCallback(
    (ext: string) => {
      const info = existingRecPairByExt.get(ext.trim());
      if (!info) return false;
      return recIncludeDual ? info.hasMain && info.hasDual : info.hasMain || info.hasDual;
    },
    [existingRecPairByExt, recIncludeDual]
  );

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
      // Auto-fill missing VOIP IP from existing STT/Recsee channels for carried-over duplicate extensions
      if (rec || stt) {
        const ipByExt = new Map<string, string>();
        (rec?.channels || []).forEach((c) => {
          const ext = (c.extNum || '').trim();
          const ip = (c.chIp || '').trim();
          if (ext && isValidIpv4(ip) && !ipByExt.has(ext)) ipByExt.set(ext, ip);
        });
        (stt?.channels || []).forEach((c) => {
          const ext = (c.ext || '').trim();
          const ip = (c.voIP || '').trim();
          if (ext && isValidIpv4(ip)) ipByExt.set(ext, ip);
        });
        if (ipByExt.size > 0) {
          setStep3Rows((prev) =>
            prev.map((row) => {
              if (row.voIP.trim() || !row.ext.trim()) return row;
              const knownIp = ipByExt.get(row.ext.trim());
              return knownIp ? { ...row, voIP: knownIp } : row;
            })
          );
        }
      }
    } finally {
      setStep3LoadingMedia(false);
    }
  }, [canMediaRead]);

  const syncStep3RowsFromCarryOver = useCallback(() => {
    const dns = dnExpanded.numbers;
    const ctis = ctiExpanded.numbers;
    const persons = step2PersonItems;
    setStep3Rows((prev) => {
      const count = Math.max(dns.length, ctis.length, persons.length, prev.length || 0);
      if (count === 0) return prev;

      const next: Step3RowItem[] = [];
      for (let i = 0; i < count; i++) {
        const existing = prev[i];
        const ext = dns[i] || existing?.ext || '';
        const ctiId = ctis[i] || persons[i]?.agentLogin || existing?.ctiId || '';
        const autoIp =
          voipStartIp.trim() && isValidIpv4(voipStartIp.trim())
            ? incrementIpv4(voipStartIp.trim(), i) || ''
            : '';
        const knownExistingIp = ext
          ? existingSttChByExt.get(ext)?.voIP || existingRecPairByExt.get(ext)?.chIp || ''
          : '';
        const extChanged = Boolean(existing?.ext && ext && existing.ext !== ext);
        const keptVoip = extChanged ? '' : (existing?.voIP || '');
        next.push({
          ext,
          ctiId,
          voIP: autoIp || keptVoip || (isValidIpv4(knownExistingIp) ? knownExistingIp : ''),
          userId: persons[i]?.employeeId || existing?.userId || '',
          userName: persons[i]?.firstName || persons[i]?.userName || existing?.userName || '',
        });
      }
      return next;
    });
  }, [dnExpanded.numbers, ctiExpanded.numbers, step2PersonItems, voipStartIp, existingSttChByExt, existingRecPairByExt]);

  const enterStep = (s: CreateStep) => {
    setActiveStep(s);
    if (s === 3) {
      syncStep3RowsFromCarryOver();
      if (!recOverview || !sttOverview) {
        loadMediaForStep3();
      }
    }
  };

  const resetCreateState = useCallback(() => {
    setDnSpec('');
    setCtiSpec('');
    setVoipStartIp('');
    setStep1ErrorMsg('');
    setStep1SkipNotice('');
    setStep1Completed(false);
    setStep1ManualScript('');
    setEmpPrefix('');
    setEmpStart('1');
    setUserPrefix('');
    setStep2RuleCount('1');
    setPersonPasteRaw('');
    setStep2ErrorMsg('');
    setStep2SkipNotice('');
    setStep2Completed(false);
    setStep2PersonCollapsed(false);
    setStep2ApOnlyMode(false);
    setApContext(null);
    setApLoading(false);
    setApError('');
    setApCompleted(false);
    setStep3Rows([]);
    setStep3ErrorMsg('');
    setStep3SkipNotice('');
    setStep3Completed(false);
    setActiveStep(1);
  }, []);

  const resetDeleteState = useCallback(() => {
    setDelDnSpec('');
    setDelCtiSpec('');
    setDelEmpIds('');
    setDelScan(null);
    setSelRecKeys(new Set());
    setSelSttChExts(new Set());
    setSelSttAccNums(new Set());
    setSelPersonKeys(new Set());
    setSelApAgentIds(new Set());
    setSelApCtis(new Set());
    setLayerStatuses({ 3: 'idle', 2: 'idle', 1: 'idle' });
    setLayerErrors({});
    setDelFlowDone(false);
  }, []);

  const handleContinueCreate = () => {
    resetCreateState();
  };

  const handleContinueDelete = () => {
    resetDeleteState();
  };

  const handleGoHome = () => {
    resetCreateState();
    resetDeleteState();
    setMode('create');
    if (allowedCustomers.length !== 1) {
      setSelectedCustomer('');
    }
  };

  // ==================== Step 1 Handlers (Auto pre-check -> Skip duplicates -> Create remaining) ====================
  const handleStep1Create = async () => {
    if (!canProvisionWrite || !selectedCustomer || !step1Ready) return;
    const preset = custObj?.oxePresets?.[presetIdx];

    setStep1ErrorMsg('');
    setStep1SkipNotice('');
    setStep1Completed(false);
    setStep1ManualScript('');

    setStep1Executing(true);
    try {
      // 1) Automatic duplicate pre-check (Genesys Config + OXE Live PBX)
      const [cmCheck, oxeCheck] = await Promise.all([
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

      if (oxeCheck && !oxeCheck.ok) {
        const msg = `OXE 사전 중복 확인 실패로 생성을 중단했습니다: ${oxeCheck.error || '알 수 없는 오류'}`;
        setStep1ErrorMsg(msg);
        notify(msg, 'err');
        return;
      }

      const cmDups = (cmCheck.findResults || []).filter((f) => f.count > 0);
      const oxeDups = oxeCheck?.ok ? (oxeCheck.items || []).filter((i) => i.exists) : [];

      const dupCmDnSet = new Set<string>();
      const dupCmPlaceSet = new Set<string>();
      const dupCmLoginSet = new Set<string>();
      const dupCmAcdSet = new Set<string>();
      cmDups.forEach((d) => {
        const cat = (d.category || '').trim();
        const name = (d.name || '').trim();
        if (!name) return;
        if (cat === 'Agent DN') dupCmDnSet.add(name);
        else if (cat === 'Place') dupCmPlaceSet.add(name.replace(/^P/i, ''));
        else if (cat === 'Agent Login') dupCmLoginSet.add(name);
        else if (cat === 'ACD Position (DN)' || cat === 'ACD Position') dupCmAcdSet.add(name);
      });

      const newCmDn = dnExpanded.numbers.filter((n) => !dupCmDnSet.has(n));
      const newCmPlace = dnExpanded.numbers.filter((n) => !dupCmPlaceSet.has(n));
      const newCmLogin = ctiExpanded.numbers.filter((n) => !dupCmLoginSet.has(n));
      const newCmAcd = ctiExpanded.numbers.filter((n) => !dupCmAcdSet.has(n));

      const oxeDupDnSet = new Set<string>();
      const oxeDupCtiSet = new Set<string>();
      oxeDups.forEach((d) => {
        if (d.kind === 'E') oxeDupDnSet.add(d.number);
        else if (d.kind === 'C') oxeDupCtiSet.add(d.number);
      });

      const newOxeDn = oxeCheck?.ok
        ? dnExpanded.numbers.filter((n) => !oxeDupDnSet.has(n))
        : newCmDn;
      const newOxeCti = oxeCheck?.ok
        ? ctiExpanded.numbers.filter((n) => !oxeDupCtiSet.has(n))
        : newCmLogin;

      const presetValid =
        Boolean(preset) &&
        (newOxeCti.length === 0 ||
          (/^\d+$/.test((preset?.entityNo || '').trim()) && /^\d+$/.test((preset?.agentPg || '').trim())));

      if (newOxeCti.length > 0 && custObj?.oxePresets?.length && !presetValid) {
        const msg =
          '선택한 OXE 프리셋에 Entity NO 또는 Agent PG 값이 누락되어 생성할 수 없습니다. 우측 상단 프리셋에서 Entity가 있는 항목을 선택하세요.';
        setStep1ErrorMsg(msg);
        notify(msg, 'err');
        return;
      }

      // Build duplicate-skip notice (all original inputs remain intact for downstream steps)
      const skipParts: string[] = [];
      if (cmDups.length > 0) {
        skipParts.push(
          `Config 중복 ${cmDups.length}건 (${cmDups
            .slice(0, 6)
            .map((d) => `${d.category}:${d.name}`)
            .join(', ')}${cmDups.length > 6 ? ` 외 ${cmDups.length - 6}건` : ''})`
        );
      }
      if (oxeDups.length > 0) {
        skipParts.push(
          `OXE 사용중 ${oxeDups.length}건 (${oxeDups
            .slice(0, 6)
            .map((d) => `${d.number}${d.customerName ? `[${d.customerName}]` : ''}`)
            .join(', ')}${oxeDups.length > 6 ? ` 외 ${oxeDups.length - 6}건` : ''})`
        );
      }
      if (skipParts.length > 0) {
        setStep1SkipNotice(
          `중복으로 생성 건너뜀 — ${skipParts.join(' / ')} · 입력값은 AP · 녹취 · STT에 자동 입력됩니다.`
        );
      }

      // 2) Execute Config creation ONLY for non-duplicate objects
      const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);
      let cmCreatedCount = 0;
      let cmFailedCount = 0;
      let cmOk = true;

      const runCmBatch = async (payload: {
        dnSpec: string;
        ctiSpec: string;
        doAgentDn: boolean;
        doPlace: boolean;
        doAgentLogin: boolean;
        doAcdPosition: boolean;
      }) => {
        const r = await api.createBatch({
          customerName: selectedCustomer,
          ...payload,
          skipDuplicateCheck: true,
        });
        cmCreatedCount += r.createdCount || 0;
        cmFailedCount += r.failedCount || 0;
        if (!r.ok) cmOk = false;
      };

      const hasAnyNewCm =
        newCmDn.length > 0 || newCmPlace.length > 0 || newCmLogin.length > 0 || newCmAcd.length > 0;
      if (hasAnyNewCm) {
        if (sameList(newCmDn, newCmPlace) && sameList(newCmLogin, newCmAcd)) {
          await runCmBatch({
            dnSpec: newCmDn.join(' '),
            ctiSpec: newCmLogin.join(' '),
            doAgentDn: newCmDn.length > 0,
            doPlace: newCmPlace.length > 0,
            doAgentLogin: newCmLogin.length > 0,
            doAcdPosition: newCmAcd.length > 0,
          });
        } else {
          if (newCmLogin.length > 0 && sameList(newCmLogin, newCmAcd)) {
            await runCmBatch({
              dnSpec: '',
              ctiSpec: newCmLogin.join(' '),
              doAgentDn: false,
              doPlace: false,
              doAgentLogin: true,
              doAcdPosition: true,
            });
          } else {
            if (newCmLogin.length > 0) {
              await runCmBatch({
                dnSpec: '',
                ctiSpec: newCmLogin.join(' '),
                doAgentDn: false,
                doPlace: false,
                doAgentLogin: true,
                doAcdPosition: false,
              });
            }
            if (newCmAcd.length > 0) {
              await runCmBatch({
                dnSpec: '',
                ctiSpec: newCmAcd.join(' '),
                doAgentDn: false,
                doPlace: false,
                doAgentLogin: false,
                doAcdPosition: true,
              });
            }
          }
          if (newCmDn.length > 0 && sameList(newCmDn, newCmPlace)) {
            await runCmBatch({
              dnSpec: newCmDn.join(' '),
              ctiSpec: '',
              doAgentDn: true,
              doPlace: true,
              doAgentLogin: false,
              doAcdPosition: false,
            });
          } else {
            // Create Agent DN before Place so Place links to the DN shortcut
            if (newCmDn.length > 0) {
              await runCmBatch({
                dnSpec: newCmDn.join(' '),
                ctiSpec: '',
                doAgentDn: true,
                doPlace: false,
                doAgentLogin: false,
                doAcdPosition: false,
              });
            }
            if (newCmPlace.length > 0) {
              await runCmBatch({
                dnSpec: newCmPlace.join(' '),
                ctiSpec: '',
                doAgentDn: false,
                doPlace: true,
                doAgentLogin: false,
                doAcdPosition: false,
              });
            }
          }
        }
      }

      // 3) Execute OXE creation ONLY for non-duplicate numbers
      let oxeFailed = false;
      let oxeCreatedCount = 0;
      const effectiveProfExt = (preset?.sampleExt || '').trim() || oxeSshStatus?.profExt || '31090';
      const effectiveProfLogin = (preset?.sampleLoginId || '').trim() || oxeSshStatus?.profLogin || '71090';
      if ((preset || newOxeCti.length === 0) && (newOxeDn.length > 0 || newOxeCti.length > 0)) {
        if (oxeSshStatus?.sshEnabled && oxeSshStatus?.sshConfigured) {
          const oxeRes: OxeExecuteResponse = await api.executeOxePbx({
            mode: 'create',
            customerName: selectedCustomer,
            dnRaw: newOxeDn.join(' '),
            ctiRaw: newOxeCti.join(' '),
            entityNo: preset?.entityNo || '',
            agentPg: preset?.agentPg || '',
            profileExt: effectiveProfExt,
            profileLogin: effectiveProfLogin,
          });
          if (!oxeRes.ok) {
            oxeFailed = true;
            if (oxeRes.script) setStep1ManualScript(oxeRes.script);
            setStep1ErrorMsg(`Genesys Config는 처리되었으나 OXE 교환기 생성이 실패했습니다: ${oxeRes.message}`);
            notify(`OXE 교환기 생성 실패: ${oxeRes.message}`, 'err');
          } else {
            oxeCreatedCount = newOxeDn.length + newOxeCti.length;
          }
        } else {
          const scriptRes = await api.generateOxe({
            mode: 'create',
            customerName: selectedCustomer,
            dnRaw: newOxeDn.join(' '),
            ctiRaw: newOxeCti.join(' '),
            entityNo: preset?.entityNo || '',
            agentPg: preset?.agentPg || '',
            profileExt: effectiveProfExt,
            profileLogin: effectiveProfLogin,
            nodeNumber: oxeSshStatus?.defaultNode || 1,
            deliveryMode: 'COPY',
          });
          setStep1ManualScript(scriptRes.script || '');
        }
      }

      if (!oxeFailed) {
        if (!cmOk || cmFailedCount > 0) {
          setStep1ErrorMsg(`Config 생성 중 일부 실패: 실패 ${cmFailedCount}건`);
          notify(`1단계 Config 일부 실패 (${cmFailedCount}건)`, 'warn');
        } else {
          setStep1Completed(true);
          if (skipParts.length > 0) {
            if (cmCreatedCount === 0 && oxeCreatedCount === 0) {
              notify(`1단계 중복 건너뜀 (${skipParts.join(' / ')}) — 입력값 유지 상태로 다음 단계 진행`, 'warn');
            } else {
              notify(
                `1단계 완료 — 생성(Config ${cmCreatedCount}건${oxeCreatedCount > 0 ? ` · OXE ${oxeCreatedCount}건` : ''}) / 중복 건너뜀(${skipParts.join(' / ')})`,
                'warn'
              );
            }
          } else {
            notify(`1단계 Config · OXE 생성 완료 (Config ${cmCreatedCount}건)`, 'ok');
          }
        }
      }
    } catch (e: any) {
      setStep1ErrorMsg(e.message);
      notify(e.message, 'err');
    } finally {
      setStep1Executing(false);
    }
  };

  // ==================== Step 2 Handlers (Auto dup check -> Stop on dup -> Create + Parallel AP Preload) ====================
  const fetchApContextForStep2 = useCallback(async () => {
    if (!selectedCustomer || !canApRead) return;
    setApLoading(true);
    setApError('');
    try {
      const ctx = await api.getApContext(selectedCustomer);
      setApContext(ctx);
      if (!ctx.ok && ctx.error) setApError(ctx.error);
    } catch (e: any) {
      setApError(e.message || 'AP 정보 조회 실패');
      setApContext({
        ok: false,
        configured: false,
        enabled: true,
        supported: false,
        skipReason: e.message || 'AP 조회 중 오류 발생',
        customerName: selectedCustomer,
        webUrl: '',
        apiBase: '',
        authUsername: '',
        passwordRotated: false,
        twoFaEnabled: false,
        capabilities: {
          clientIpArray: false,
          clientIpRequired: false,
          dnRequired: true,
          dnDuplicateCheckUi: false,
          supportsWallboard: true,
          supportsDynamicOut: false,
          supportsCallNumber: false,
          supportsTenantList: false,
          supportsBrandList: false,
          supportsCreatorId: false,
          hasCtiPersonCheck: true,
          requiresIsActive: false,
          twoFaEnabled: false,
        },
        centers: [],
        orgs: [],
        roles: [],
        wallboards: [],
        callNumbers: [],
        tenants: [],
        brands: [],
        existingCtis: [],
        existingAgents: [],
        error: e.message || 'AP 조회 실패',
        elapsedSeconds: 0,
      });
    } finally {
      setApLoading(false);
    }
  }, [selectedCustomer]);

  const handleStep2Create = async () => {
    if (!canPersonManage || !selectedCustomer || step2PersonItems.length === 0) return;
    setStep2Busy(true);
    setStep2ErrorMsg('');
    setStep2SkipNotice('');
    setStep2Completed(false);
    setApCompleted(false);
    // Start AP context retrieval concurrently with Person creation!
    if (canApRead) void fetchApContextForStep2();
    try {
      const check = await api.checkPersons(selectedCustomer, step2PersonItems);
      const dupEmpSet = new Set((check.dupEmpIds || []).map((s) => s.trim().toLowerCase()));
      const dupUserSet = new Set((check.dupUserNames || []).map((s) => s.trim().toLowerCase()));

      const seenEmp = new Set<string>();
      const seenUser = new Set<string>();
      const newPersons: typeof step2PersonItems = [];
      const skippedPersons: typeof step2PersonItems = [];

      step2PersonItems.forEach((it) => {
        const ek = it.employeeId.trim().toLowerCase();
        const uk = it.userName.trim().toLowerCase();
        const isDup =
          (ek && (dupEmpSet.has(ek) || seenEmp.has(ek))) ||
          (uk && (dupUserSet.has(uk) || seenUser.has(uk)));
        if (isDup) {
          skippedPersons.push(it);
        } else {
          if (ek) seenEmp.add(ek);
          if (uk) seenUser.add(uk);
          newPersons.push(it);
        }
      });

      if (skippedPersons.length > 0) {
        const preview = skippedPersons
          .slice(0, 6)
          .map((p) => (p.employeeId && p.userName && p.employeeId !== p.userName ? `${p.employeeId}(${p.userName})` : p.employeeId || p.userName))
          .join(', ');
        setStep2SkipNotice(
          `중복 Person ${skippedPersons.length}명 생성 건너뜀 (${preview}${skippedPersons.length > 6 ? ` 외 ${skippedPersons.length - 6}명` : ''}) · 입력값은 AP · STT에 자동 입력됩니다.`
        );
      }

      if (newPersons.length === 0) {
        setStep2Completed(true);
        setStep2PersonCollapsed(true);
        notify(`2-A Person 중복 ${skippedPersons.length}명 건너뜀 — AP · STT 단계로 진행`, 'warn');
        return;
      }

      const res = await api.createPersons(selectedCustomer, true, true, newPersons);
      if (res.failed.length > 0) {
        setStep2ErrorMsg(`일부 Person 생성 실패: ${res.failed.slice(0, 5).map((f) => `${f.userName}(${f.reason})`).join(', ')}`);
        notify(`2단계 Person 일부 실패: ${res.failed.length}건`, 'warn');
      } else {
        const ok = res.createdItems.length > 0 || skippedPersons.length > 0;
        setStep2Completed(ok);
        if (ok) setStep2PersonCollapsed(true);
        if (skippedPersons.length > 0) {
          notify(`2-A Person ${res.createdItems.length}명 생성 · 중복 ${skippedPersons.length}명 건너뜀`, 'warn');
        } else {
          notify(`2단계 Person 생성 완료: ${res.createdItems.length}명`, 'ok');
        }
      }
    } catch (e: any) {
      setStep2ErrorMsg(e.message);
      notify(e.message, 'err');
    } finally {
      setStep2Busy(false);
    }
  };

  // ==================== Step 3 Handlers ====================
  const handleStep3Execute = async () => {
    if (!canMediaWrite || step3Rows.length === 0) return;

    const recItemsAll = step3Rows
      .filter((r) => r.ext.trim() && isValidIpv4(r.voIP))
      .map((r) => ({ extNum: r.ext.trim(), chIp: r.voIP.trim() }));
    const recSkippedExts: string[] = [];
    const recItems: typeof recItemsAll = [];
    const seenRecExt = new Set<string>();
    recItemsAll.forEach((it) => {
      if (seenRecExt.has(it.extNum) || isRecseeFullyRegistered(it.extNum)) {
        if (!recSkippedExts.includes(it.extNum)) recSkippedExts.push(it.extNum);
      } else {
        seenRecExt.add(it.extNum);
        recItems.push(it);
      }
    });

    const sttChItemsAll = step3Rows
      .filter((r) => r.ext.trim() && isValidIpv4(r.voIP))
      .map((r) => ({ ext: r.ext.trim(), voIP: r.voIP.trim() }));
    const sttChSkippedExts: string[] = [];
    const sttChItems: typeof sttChItemsAll = [];
    const seenSttExt = new Set<string>();
    sttChItemsAll.forEach((it) => {
      if (seenSttExt.has(it.ext) || existingSttChByExt.has(it.ext)) {
        if (!sttChSkippedExts.includes(it.ext)) sttChSkippedExts.push(it.ext);
      } else {
        seenSttExt.add(it.ext);
        sttChItems.push(it);
      }
    });

    const sttAccItemsAll = step3Rows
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
    const sttAccSkippedIds: string[] = [];
    const sttAccItems: typeof sttAccItemsAll = [];
    const seenSttAcc = new Set<string>();
    sttAccItemsAll.forEach((it) => {
      const key = it.userId.toLowerCase();
      if (seenSttAcc.has(key) || existingSttAccByUserId.has(key)) {
        if (!sttAccSkippedIds.includes(it.userId)) sttAccSkippedIds.push(it.userId);
      } else {
        seenSttAcc.add(key);
        sttAccItems.push(it);
      }
    });

    if (doRecseeCreate && recItems.length > 0 && !recSysCode) {
      notify('Recsee 메인 시스템을 선택하세요.', 'warn');
      return;
    }
    if (doSttAccCreate && sttAccItems.length > 0 && !sttGroupNum) {
      notify('STT 상담사 계정 생성 시 소속 그룹을 반드시 선택하세요.', 'warn');
      return;
    }

    setStep3Busy(true);
    setStep3ErrorMsg('');
    setStep3SkipNotice('');
    setStep3Completed(false);
    try {
      const errs: string[] = [];
      const createdParts: string[] = [];
      const skippedParts: string[] = [];

      let recSkippedCount = doRecseeCreate ? recSkippedExts.length : 0;
      const recSkippedPreview = doRecseeCreate ? [...recSkippedExts] : [];
      if (doRecseeCreate && recItems.length > 0) {
        const r = await api.createRecseeChannels({
          systemCode: recSysCode,
          includeDual: recIncludeDual,
          items: recItems,
        });
        if (r.successCount > 0) createdParts.push(`Recsee ${r.successCount}건`);
        if (r.skippedCount > 0) {
          recSkippedCount += r.skippedCount;
          (r.results || [])
            .filter((x) => x.status === 'SKIPPED')
            .forEach((x) => {
              if (x.target && !recSkippedPreview.includes(x.target)) recSkippedPreview.push(x.target);
            });
        }
        if (r.failedCount > 0) errs.push(`Recsee 실패 ${r.failedCount}건`);
      }
      if (doRecseeCreate && recSkippedCount > 0) {
        skippedParts.push(
          `Recsee 중복 ${recSkippedCount}건 (${recSkippedPreview.slice(0, 5).join(', ')}${recSkippedPreview.length > 5 ? ` 외 ${recSkippedPreview.length - 5}` : ''})`
        );
      }

      let sttChSkippedCount = doSttChCreate ? sttChSkippedExts.length : 0;
      const sttChSkippedPreview = doSttChCreate ? [...sttChSkippedExts] : [];
      if (doSttChCreate && sttChItems.length > 0) {
        const sc = await api.createSttChannels({
          recId: sttOverview?.defaultRecId || '210101',
          trigger: sttOverview?.defaultTrigger || '265',
          extIp: sttOverview?.defaultExtIp || '0.0.0.0',
          items: sttChItems,
        });
        if (sc.successCount > 0) createdParts.push(`STT 채널 ${sc.successCount}건`);
        if (sc.skippedCount > 0) {
          sttChSkippedCount += sc.skippedCount;
          (sc.results || [])
            .filter((x) => x.status === 'SKIPPED')
            .forEach((x) => {
              if (x.target && !sttChSkippedPreview.includes(x.target)) sttChSkippedPreview.push(x.target);
            });
        }
        if (sc.failedCount > 0) errs.push(`STT 채널 실패 ${sc.failedCount}건`);
      }
      if (doSttChCreate && sttChSkippedCount > 0) {
        skippedParts.push(
          `STT 채널 중복 ${sttChSkippedCount}건 (${sttChSkippedPreview.slice(0, 5).join(', ')}${sttChSkippedPreview.length > 5 ? ` 외 ${sttChSkippedPreview.length - 5}` : ''})`
        );
      }

      let sttAccSkippedCount = doSttAccCreate ? sttAccSkippedIds.length : 0;
      const sttAccSkippedPreview = doSttAccCreate ? [...sttAccSkippedIds] : [];
      if (doSttAccCreate && sttAccItems.length > 0) {
        const sa = await api.createSttAccounts({
          defaultGroupNum: sttGroupNum,
          defaultAuthType: sttAuthType || '1000',
          defaultPassword: sttOverview?.defaultUserPw || 'ucess1!',
          items: sttAccItems,
        });
        if (sa.successCount > 0) createdParts.push(`STT 계정 ${sa.successCount}건`);
        if (sa.skippedCount > 0) {
          sttAccSkippedCount += sa.skippedCount;
          (sa.results || [])
            .filter((x) => x.status === 'SKIPPED')
            .forEach((x) => {
              if (x.target && !sttAccSkippedPreview.includes(x.target)) sttAccSkippedPreview.push(x.target);
            });
        }
        if (sa.failedCount > 0) errs.push(`STT 계정 실패 ${sa.failedCount}건`);
      }
      if (doSttAccCreate && sttAccSkippedCount > 0) {
        skippedParts.push(
          `STT 계정 중복 ${sttAccSkippedCount}건 (${sttAccSkippedPreview.slice(0, 5).join(', ')}${sttAccSkippedPreview.length > 5 ? ` 외 ${sttAccSkippedPreview.length - 5}` : ''})`
        );
      }

      if (skippedParts.length > 0) {
        setStep3SkipNotice(`중복으로 등록 건너뜀 — ${skippedParts.join(' / ')}`);
      }

      if (errs.length > 0) {
        setStep3ErrorMsg(`일부 항목 실패: ${errs.join(', ')}`);
        notify(`3단계 일부 실패 (${errs.join(', ')})`, 'warn');
      } else if (createdParts.length === 0 && skippedParts.length === 0) {
        notify('등록 가능한 항목이 없습니다. 내선·VOIP IP 또는 상담사 정보를 확인하세요.', 'warn');
      } else {
        setStep3Completed(true);
        if (skippedParts.length > 0 && createdParts.length > 0) {
          notify(`3단계 완료 — 생성(${createdParts.join(', ')}) / 중복 건너뜀(${skippedParts.join(', ')})`, 'warn');
        } else if (skippedParts.length > 0) {
          notify(`3단계 중복 건너뜀 — ${skippedParts.join(' / ')}`, 'warn');
        } else {
          notify(`3단계 녹취 · STT 등록 완료 (${createdParts.join(', ')})`, 'ok');
        }
      }
      await loadMediaForStep3();
    } catch (e: any) {
      setStep3ErrorMsg(e.message);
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
    setLayerStatuses({ 3: 'idle', 2: 'idle', 1: 'idle' });
    setLayerErrors({});
    setDelFlowDone(false);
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
      setSelApAgentIds(new Set((res.apAgents || []).map((a) => a.agentId)));
      setSelApCtis(new Set((res.apCtis || []).map((c) => `${c.centerId || 'C0001'}|${c.ctiId}`)));
      setDelConfigFlags({
        dn: res.genesysConfig.agentDnCount > 0,
        place: res.genesysConfig.placeCount > 0,
        login: res.genesysConfig.agentLoginCount > 0,
        acd: res.genesysConfig.acdPositionCount > 0,
        oxe: res.oxeItems.some((o) => o.exists),
      });
      notify('삭제 대상 조회 완료', 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setDelScanning(false);
    }
  };

  const handleExecuteDelete = async () => {
    if (!delScan || delConfirmText.trim() !== '삭제한다') return;
    setDelConfirmOpen(false);
    setDelConfirmText('');
    setDelExecuting(true);
    setLayerStatuses({ 3: 'idle', 2: 'idle', 1: 'idle' });
    setLayerErrors({});
    setDelFlowDone(false);

    const recTargets = delScan.recseeChannels
      .filter((c) => selRecKeys.has(`${c.sysName}|${c.chNum}`))
      .map((c) => ({
        sysCode: c.sysCode,
        sysName: c.sysName,
        chNum: c.chNum,
        extNum: c.extNum,
        includeDual: false,
      }));
    const sttExts = delScan.sttChannels.filter((c) => selSttChExts.has(c.ext)).map((c) => c.ext);
    const sttAccNums = delScan.sttAccounts.filter((a) => selSttAccNums.has(a.userNum)).map((a) => a.userNum);
    const personTargets = delScan.persons
      .filter((p) => selPersonKeys.has(p.userName))
      .map((p) => ({
        originalUserName: p.userName,
        originalEmployeeId: p.employeeId,
        userName: p.userName,
        employeeId: p.employeeId,
      }));
    const apAgentIds = (delScan.apAgents || [])
      .filter((a) => selApAgentIds.has(a.agentId))
      .map((a) => a.agentId);
    const apCtiTargets = (delScan.apCtis || []).filter((c) =>
      selApCtis.has(`${c.centerId || 'C0001'}|${c.ctiId}`)
    );
    const hasL1Cfg = delConfigFlags.dn || delConfigFlags.place || delConfigFlags.login || delConfigFlags.acd;
    const hasL1Oxe = delConfigFlags.oxe && delScan.oxeSshEnabled;

    const basePayload = {
      customerName: selectedCustomer || undefined,
      continueOnLayerError: false,
      dnSpec: delScan.dnList.join(' '),
      ctiSpec: delScan.ctiList.join(' '),
    };

    try {
      // 1순서: 3단계 녹취(Recsee) 및 STT
      const hasL3 = recTargets.length > 0 || sttExts.length > 0 || sttAccNums.length > 0;
      if (hasL3) {
        setLayerStatuses((s) => ({ ...s, 3: 'running' }));
        const r3 = await api.executeUnifiedDelete({
          ...basePayload,
          doRecsee: recTargets.length > 0,
          recseeItems: recTargets,
          doSttChannel: sttExts.length > 0,
          sttChannelExts: sttExts,
          doSttAccount: sttAccNums.length > 0,
          sttAccountUserNums: sttAccNums,
          doPerson: false,
          personTargets: [],
          doGenesysConfig: false,
          doAgentDn: false,
          doPlace: false,
          doAgentLogin: false,
          doAcdPosition: false,
          doOxe: false,
        });
        const l3 = r3.layers.find((l) => l.layer === 3);
        if (!r3.ok || l3?.status === 'FAILED' || (l3 && l3.failedCount > 0)) {
          const msg = l3?.error || '3단계 녹취·STT 삭제 중 오류가 발생해 하위 삭제를 중단했습니다.';
          setLayerStatuses({ 3: 'error', 2: 'halted', 1: 'halted' });
          setLayerErrors({ 3: msg });
          notify(msg, 'err');
          setDelFlowDone(true);
          return;
        }
        setLayerStatuses((s) => ({ ...s, 3: 'success' }));
      } else {
        setLayerStatuses((s) => ({ ...s, 3: 'skipped' }));
      }

      // 2순서: 2단계 AP 계정 · Genesys Person · AP CTI
      const hasL2 = apAgentIds.length > 0 || personTargets.length > 0 || apCtiTargets.length > 0;
      if (hasL2) {
        setLayerStatuses((s) => ({ ...s, 2: 'running' }));
        const r2 = await api.executeUnifiedDelete({
          ...basePayload,
          doRecsee: false,
          recseeItems: [],
          doSttChannel: false,
          sttChannelExts: [],
          doSttAccount: false,
          sttAccountUserNums: [],
          doApAgents: apAgentIds.length > 0,
          apAgentIds,
          doApCtis: apCtiTargets.length > 0,
          apCtiTargets,
          doPerson: personTargets.length > 0,
          personTargets,
          doGenesysConfig: false,
          doAgentDn: false,
          doPlace: false,
          doAgentLogin: false,
          doAcdPosition: false,
          doOxe: false,
        });
        const l2 = r2.layers.find((l) => l.layer === 2);
        if (!r2.ok || l2?.status === 'FAILED' || (l2 && l2.failedCount > 0)) {
          const msg = l2?.error || '2단계 AP · Genesys Person 삭제 중 오류가 발생해 하위 삭제를 중단했습니다.';
          setLayerStatuses((s) => ({ ...s, 2: 'error', 1: 'halted' }));
          setLayerErrors((e) => ({ ...e, 2: msg }));
          notify(msg, 'err');
          setDelFlowDone(true);
          return;
        }
        setLayerStatuses((s) => ({ ...s, 2: 'success' }));
      } else {
        setLayerStatuses((s) => ({ ...s, 2: 'skipped' }));
      }

      // 3순서: 1단계 Genesys Config 및 교환기 OXE
      if (hasL1Cfg || hasL1Oxe) {
        setLayerStatuses((s) => ({ ...s, 1: 'running' }));
        const r1 = await api.executeUnifiedDelete({
          ...basePayload,
          doRecsee: false,
          recseeItems: [],
          doSttChannel: false,
          sttChannelExts: [],
          doSttAccount: false,
          sttAccountUserNums: [],
          doPerson: false,
          personTargets: [],
          doGenesysConfig: hasL1Cfg,
          doAgentDn: delConfigFlags.dn,
          doPlace: delConfigFlags.place,
          doAgentLogin: delConfigFlags.login,
          doAcdPosition: delConfigFlags.acd,
          doOxe: hasL1Oxe,
        });
        const l1 = r1.layers.find((l) => l.layer === 1);
        if (!r1.ok || l1?.status === 'FAILED' || (l1 && l1.failedCount > 0)) {
          const msg = l1?.error || '1단계 Genesys Config · OXE 삭제 중 오류가 발생했습니다.';
          setLayerStatuses((s) => ({ ...s, 1: 'error' }));
          setLayerErrors((e) => ({ ...e, 1: msg }));
          notify(msg, 'err');
          setDelFlowDone(true);
          return;
        }
        setLayerStatuses((s) => ({ ...s, 1: 'success' }));
      } else {
        setLayerStatuses((s) => ({ ...s, 1: 'skipped' }));
      }

      notify('통합 역순 삭제가 완료되었습니다.', 'ok');
      setDelFlowDone(true);
    } catch (e: any) {
      const msg = e.message || '통합 삭제 중 오류가 발생했습니다.';
      setLayerStatuses((s) => ({
        3: s[3] === 'running' ? 'error' : s[3],
        2: s[2] === 'running' ? 'error' : s[2] === 'idle' ? 'halted' : s[2],
        1: s[1] === 'running' ? 'error' : s[1] === 'idle' ? 'halted' : s[1],
      }));
      notify(msg, 'err');
      setDelFlowDone(true);
    } finally {
      setDelExecuting(false);
    }
  };

  const selectedPreset = custObj?.oxePresets?.[presetIdx];
  const step1Done = step1Completed;
  const step2PersonDone = step2Completed;
  const step2Done =
    step2Completed && (!canApRead || apCompleted || (apContext !== null && !apContext.supported));
  const step3Done = step3Completed;

  const hasDelQuery = Boolean(delDnSpec.trim() || delCtiSpec.trim() || delEmpIds.trim());
  const delSelectedCount =
    selRecKeys.size +
    selSttChExts.size +
    selSttAccNums.size +
    selPersonKeys.size +
    selApAgentIds.size +
    selApCtis.size +
    (delConfigFlags.place && (delScan?.genesysConfig.placeCount || 0) > 0 ? 1 : 0) +
    (delConfigFlags.dn && (delScan?.genesysConfig.agentDnCount || 0) > 0 ? 1 : 0) +
    (delConfigFlags.acd && (delScan?.genesysConfig.acdPositionCount || 0) > 0 ? 1 : 0) +
    (delConfigFlags.login && (delScan?.genesysConfig.agentLoginCount || 0) > 0 ? 1 : 0) +
    (delConfigFlags.oxe && delScan?.oxeSshEnabled && delScan.oxeItems.some((o) => o.exists) ? 1 : 0);

  const renderLayerStatusBadge = (st: LayerExecStatus) => {
    if (st === 'running') {
      return (
        <span className="pill neutral">
          <Loader2 size={12} className="spin" /> 삭제 진행 중...
        </span>
      );
    }
    if (st === 'success') {
      return (
        <span className="pill ok" style={{ fontWeight: 700 }}>
          <CheckCircle2 size={13} /> 삭제 완료
        </span>
      );
    }
    if (st === 'skipped') {
      return (
        <span className="pill ok">
          <Check size={12} /> 대상 없음 (통과)
        </span>
      );
    }
    if (st === 'error') {
      return (
        <span className="pill err" style={{ fontWeight: 700 }}>
          <X size={12} /> 삭제 실패
        </span>
      );
    }
    if (st === 'halted') {
      return <span className="pill warn">상위 실패로 안전 중단</span>;
    }
    return null;
  };

  const renderCarryOverBar = () => {
    if (!step1Ready && !voipStartIp.trim() && step2PersonItems.length === 0) return null;
    return (
      <div className="prov-frozen-bar" style={{ maxWidth: 'none' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className="prov-step-badge is-done">전달 데이터</span>
          {dnExpanded.numbers.length > 0 && (
            <span className="mono" style={{ fontSize: 12.5 }}>
              <strong>내선({dnExpanded.numbers.length}):</strong> {dnExpanded.numbers.slice(0, 4).join(', ')}
              {dnExpanded.numbers.length > 4 ? ` 외 ${dnExpanded.numbers.length - 4}` : ''}
            </span>
          )}
          {ctiExpanded.numbers.length > 0 && (
            <span className="mono" style={{ fontSize: 12.5 }}>
              <strong>CTI({ctiExpanded.numbers.length}):</strong> {ctiExpanded.numbers.slice(0, 4).join(', ')}
              {ctiExpanded.numbers.length > 4 ? ` 외 ${ctiExpanded.numbers.length - 4}` : ''}
            </span>
          )}
          {voipStartIp.trim() && (
            <span className="mono" style={{ fontSize: 12.5 }}>
              <strong>시작 VOIP:</strong> {voipStartIp.trim()}
            </span>
          )}
          {step2PersonItems.length > 0 && (
            <span className="mono" style={{ fontSize: 12.5 }}>
              <strong>Person({step2PersonItems.length}):</strong> {step2PersonItems.slice(0, 3).map((p) => p.employeeId).join(', ')}
              {step2PersonItems.length > 3 ? ` 외 ${step2PersonItems.length - 3}` : ''}
            </span>
          )}
        </div>
        <button type="button" className="prov-edit-num-btn" onClick={() => enterStep(1)}>
          <Edit3 size={11} /> 1단계 입력 수정
        </button>
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Unified Sub-Header matching other menus */}
      <div className="sub-header person-sub-header">
        <div className="block-title-group" style={{ minWidth: 0 }}>
          <span className="block-title">통합 생성 · 삭제</span>
          {custObj && (
            <>
              <span className="person-center-pill">
                <Building2 size={13} style={{ color: 'var(--primary)' }} />
                <span>
                  {custObj.name}
                  {custObj.floor ? ` (${custObj.floor})` : ''}
                </span>
              </span>
              {allowedCustomers.length > 1 && (
                <button
                  type="button"
                  className="prov-center-back-btn"
                  onClick={handleGoHome}
                  title="센터 선택 화면으로 돌아가기"
                >
                  <ArrowLeft size={13} /> 센터 선택으로
                </button>
              )}
            </>
          )}
        </div>

        <div className="person-sub-header-center">
          {selectedCustomer && (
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
                { value: 'create', label: '통합 생성' },
                { value: 'delete', label: '통합 삭제' },
              ]}
            />
          )}
        </div>

        <div className="person-sub-header-right">
          {selectedCustomer && (
            <span className="pill neutral">
              {mode === 'create'
                ? '1. 내선·CTI → 2. 상담사 → 3. 녹취·STT'
                : '3. 녹취·STT → 2. 상담사 → 1. Config·OXE'}
            </span>
          )}
        </div>
      </div>

      {/* Main Content */}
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
            <CenterSpotlightPicker customers={allowedCustomers} onSelect={setSelectedCustomer} />
          )}
        </div>
      ) : (
        <div className="portal-page-viewport is-scroll">
          <div className="portal-page-shell" style={{ maxWidth: 1080 }}>
            {/* ==================== MODE A: CREATE WIZARD (1 -> 2 -> 3) ==================== */}
            {mode === 'create' && (
              <>
                {/* Native Stepper matching ProvisionPage */}
                <div className="prov-stepper" style={{ maxWidth: 'none' }} role="navigation" aria-label="통합 생성 단계">
                  {[
                    { step: 1 as CreateStep, label: '내선 · CTI', done: step1Done },
                    { step: 2 as CreateStep, label: '상담사 · AP', done: step2Done },
                    { step: 3 as CreateStep, label: '녹취 · STT', done: step3Done },
                  ].map((s, idx) => {
                    const cls = [
                      'prov-stepper-item',
                      'is-clickable',
                      s.done ? 'is-done' : activeStep === s.step ? 'is-active' : '',
                    ]
                      .filter(Boolean)
                      .join(' ');
                    return (
                      <React.Fragment key={s.step}>
                        {idx > 0 && (
                          <span className="prov-stepper-sep" aria-hidden="true">
                            <ChevronRight size={13} />
                          </span>
                        )}
                        <button type="button" className={cls} onClick={() => enterStep(s.step)}>
                          <span className="prov-stepper-num">
                            {s.done && <Check size={11} strokeWidth={3} />}
                            <span>Step {s.step}</span>
                          </span>
                          <span className="prov-stepper-label">{s.label}</span>
                        </button>
                      </React.Fragment>
                    );
                  })}
                </div>

                {/* ---------- STEP 1: DN / CTI ---------- */}
                {activeStep === 1 && (
                  <>
                    <div className="card prov-step-card" style={{ maxWidth: 'none', display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div className="block-header" style={{ marginBottom: 0 }}>
                        <div className="block-title-group">
                          <span className="prov-step-badge is-active">Step 1</span>
                          <span className="block-title">내선(DN) · CTI · 시작 VOIP IP 입력</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          {custObj && custObj.oxePresets?.length > 0 && (
                            <select
                              className="select sm"
                              style={{ width: 250 }}
                              value={presetIdx}
                              onChange={(e) => {
                                setPresetIdx(Number(e.target.value));
                                setStep1Completed(false);
                                setStep1ErrorMsg('');
                                setStep1SkipNotice('');
                                setStep1ManualScript('');
                              }}
                            >
                              {custObj.oxePresets.map((p, idx) => (
                                <option key={idx} value={idx}>
                                  {p.label || `Entity ${p.entityNo} / PG ${p.agentPg}`}
                                </option>
                              ))}
                            </select>
                          )}
                          {custObj && (
                            <span
                              className="pill neutral mono"
                              style={{ fontSize: 11.5 }}
                              title={
                                (selectedPreset?.sampleExt || '').trim() || (selectedPreset?.sampleLoginId || '').trim()
                                  ? '센터 프리셋 기준 Profile 내선/CTI 적용 (미지정 항목은 연결관리 기본값)'
                                  : '센터 프리셋 기본값 없음 → 연결관리 OXE 기본값 적용'
                              }
                            >
                              Profile {(selectedPreset?.sampleExt || '').trim() || oxeSshStatus?.profExt || '31090'} / {(selectedPreset?.sampleLoginId || '').trim() || oxeSshStatus?.profLogin || '71090'}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="infra-fields-3">
                        <div>
                          <label className="field-label">내선번호 (3XXXX, 예: 35018~35020)</label>
                          <input
                            className="input mono"
                            value={dnSpec}
                            onChange={(e) => {
                              setDnSpec(e.target.value);
                              setStep1Completed(false);
                              setStep1ErrorMsg('');
                              setStep1SkipNotice('');
                              setStep1ManualScript('');
                            }}
                            placeholder="35018~35020"
                          />
                        </div>
                        <div>
                          <label className="field-label">CTI ID (7XXXX, 예: 75018~75020)</label>
                          <input
                            className="input mono"
                            value={ctiSpec}
                            onChange={(e) => {
                              setCtiSpec(e.target.value);
                              setStep1Completed(false);
                              setStep1ErrorMsg('');
                              setStep1SkipNotice('');
                              setStep1ManualScript('');
                            }}
                            placeholder="75018~75020"
                          />
                        </div>
                        <div>
                          <label className="field-label">시작 VOIP IP (3단계 자동 전달)</label>
                          <input
                            className="input mono"
                            value={voipStartIp}
                            onChange={(e) => {
                              setVoipStartIp(e.target.value);
                              setStep1Completed(false);
                              setStep1ErrorMsg('');
                              setStep1SkipNotice('');
                            }}
                            placeholder="10.62.146.148"
                          />
                        </div>
                      </div>

                      {(dnExpanded.errors.length > 0 || ctiExpanded.errors.length > 0) && (
                        <div className="prov-error-banner">
                          {[...dnExpanded.errors, ...ctiExpanded.errors].map((e, i) => (
                            <div key={i}>• {e}</div>
                          ))}
                        </div>
                      )}

                      {ctiExpanded.numbers.length > 0 &&
                        selectedPreset &&
                        (!/^\d+$/.test((selectedPreset.entityNo || '').trim()) ||
                          !/^\d+$/.test((selectedPreset.agentPg || '').trim())) && (
                          <div className="prov-warn-banner">
                            선택한 OXE 프리셋({selectedPreset.label})에 Entity NO 또는 Agent PG 값이 비어 있어 신규 CTI OXE 생성이 불가합니다.
                          </div>
                        )}

                      {step1Ready && (
                        <div className="prov-input-ready-reveal" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', flexDirection: 'row' }}>
                          {dnExpanded.numbers.length > 0 && (
                            <span className="pill ok">내선 <strong>{dnExpanded.numbers.length}건</strong></span>
                          )}
                          {ctiExpanded.numbers.length > 0 && (
                            <span className="pill oxe">CTI ID <strong>{ctiExpanded.numbers.length}건</strong></span>
                          )}
                          {voipStartIp.trim() && isValidIpv4(voipStartIp.trim()) && (
                            <span className="pill neutral">VOIP 시작 {voipStartIp.trim()}</span>
                          )}
                          {step1Done ? (
                            <span className="pill ok" style={{ fontWeight: 700 }}>
                              <CheckCircle2 size={13} /> {step1SkipNotice ? '1단계 완료 (중복 건너뜀)' : '1단계 생성 완료'}
                            </span>
                          ) : (
                            <span className="pill neutral">중복 항목 자동 건너뜀</span>
                          )}
                        </div>
                      )}

                      {step1SkipNotice && (
                        <div className="prov-warn-banner">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                            <span>{step1SkipNotice}</span>
                          </div>
                        </div>
                      )}

                      {step1ErrorMsg && (
                        <div className="prov-error-banner">
                          {step1ErrorMsg}
                        </div>
                      )}

                      {step1ManualScript && (
                        <div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                            <span style={{ fontSize: 12, fontWeight: 600 }}>OXE 수동 적용 스크립트</span>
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

                    {/* Outside Card CTA: Skip -> Create -> Next Step */}
                    <div className="unified-cta-row">
                      {step1Done ? (
                        <button
                          type="button"
                          className="btn primary unified-cta-btn"
                          onClick={() => enterStep(2)}
                        >
                          다음: Step 2 (상담사 · AP) <ArrowRight size={15} />
                        </button>
                      ) : step1HasNumberInput ? (
                        <button
                          type="button"
                          className="btn primary unified-cta-btn"
                          disabled={!canProvisionWrite || step1Executing || !step1Ready}
                          onClick={handleStep1Create}
                        >
                          {step1Executing ? <Loader2 size={15} className="spin" /> : <Play size={15} />}
                          Config · OXE 생성 실행
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn unified-cta-btn"
                          onClick={() => enterStep(2)}
                        >
                          Step 2로 건너뛰기 <ArrowRight size={15} />
                        </button>
                      )}
                    </div>
                  </>
                )}

                {/* ---------- STEP 2: PERSON (2-A) + AP ACCOUNT (2-B) ---------- */}
                {activeStep === 2 && (
                  <>
                    {renderCarryOverBar()}
                    {step2PersonDone && step2PersonCollapsed ? (
                      <>
                        <div className="prov-frozen-bar" style={{ maxWidth: 'none' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                            <span className="prov-step-badge is-done">
                              <Check size={11} strokeWidth={3} /> Step 2-A 완료
                            </span>
                            <span style={{ fontWeight: 700, fontSize: 13 }}>
                              {step2SkipNotice ? `Genesys Person 처리 완료 (${step2PersonItems.length}명 · 중복 건너뜀 포함)` : `Genesys Person 등록 완료 (${step2PersonItems.length}명)`}
                            </span>
                            {step2PersonItems.length > 0 && (
                              <span className="mono" style={{ fontSize: 12, color: 'var(--muted)' }}>
                                {step2PersonItems.slice(0, 3).map((p) => `${p.employeeId}(${p.userName})`).join(', ')}
                                {step2PersonItems.length > 3 ? ` 외 ${step2PersonItems.length - 3}명` : ''}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            className="prov-edit-num-btn"
                            onClick={() => setStep2PersonCollapsed(false)}
                          >
                            <Edit3 size={11} /> Person 상세 보기
                          </button>
                        </div>
                        {step2SkipNotice && (
                          <div className="prov-warn-banner">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                              <span>{step2SkipNotice}</span>
                            </div>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="card prov-step-card" style={{ maxWidth: 'none', display: 'flex', flexDirection: 'column', gap: 12 }}>
                        <div className="block-header" style={{ marginBottom: 0 }}>
                          <div className="block-title-group">
                            <span className={`prov-step-badge ${step2PersonDone ? 'is-done' : 'is-active'}`}>
                              {step2PersonDone ? 'Step 2-A 완료' : 'Step 2-A'}
                            </span>
                            <span className="block-title">Genesys Person 등록</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            {canApRead && !step2PersonDone && !step2ApOnlyMode && (
                              <button
                                type="button"
                                className="btn xs"
                                onClick={() => {
                                  setStep2ApOnlyMode(true);
                                  if (!apContext && !apLoading) void fetchApContextForStep2();
                                }}
                                title="이미 Person이 있는 경우 바로 아래 AP 계정 생성 블록만 열기"
                              >
                                기존 Person · AP만 생성
                              </button>
                            )}
                            {canApRead && step2ApOnlyMode && !step2PersonDone && (
                              <button
                                type="button"
                                className="btn xs"
                                onClick={() => setStep2ApOnlyMode(false)}
                              >
                                AP만 생성 닫기
                              </button>
                            )}
                            {step2PersonDone && (
                              <button
                                type="button"
                                className="btn xs"
                                onClick={() => setStep2PersonCollapsed(true)}
                              >
                                요약으로 접기
                              </button>
                            )}
                            <SegmentedTabs<'rule' | 'paste'>
                              value={personInputMode}
                              onChange={(v) => {
                                setPersonInputMode(v);
                                setStep2Completed(false);
                                setStep2ErrorMsg('');
                                setStep2SkipNotice('');
                              }}
                              items={[
                                { value: 'rule', label: '규칙 생성' },
                                { value: 'paste', label: '엑셀 붙여넣기' },
                              ]}
                            />
                          </div>
                        </div>

                        {personInputMode === 'rule' ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                            <div className="infra-fields-3">
                              <div>
                                <label className="field-label">Employee ID 접두어</label>
                                <input
                                  className="input mono"
                                  value={empPrefix}
                                  onChange={(e) => {
                                    setEmpPrefix(e.target.value);
                                    setStep2Completed(false);
                                    setStep2ErrorMsg('');
                                    setStep2SkipNotice('');
                                  }}
                                  placeholder="예: 20260 또는 sequence"
                                />
                              </div>
                              <div>
                                <label className="field-label">Employee ID 시작번호 (기본 3자리: 1 → 001)</label>
                                <input
                                  className="input mono"
                                  value={empStart}
                                  onChange={(e) => {
                                    setEmpStart(e.target.value);
                                    setStep2Completed(false);
                                    setStep2ErrorMsg('');
                                    setStep2SkipNotice('');
                                  }}
                                  placeholder="1 (→001) 또는 01, 0001"
                                />
                              </div>
                              <div>
                                <label className="field-label">Last Name (센터/소속명)</label>
                                <input
                                  className="input"
                                  value={lastNameFixed}
                                  onChange={(e) => {
                                    setLastNameFixed(e.target.value);
                                    setStep2Completed(false);
                                    setStep2ErrorMsg('');
                                    setStep2SkipNotice('');
                                  }}
                                  placeholder={selectedCustomer}
                                />
                              </div>
                            </div>

                            <div
                              style={{
                                display: 'grid',
                                gridTemplateColumns: step1CarryCount === 0 ? 'minmax(0, 1fr) 220px' : '1fr',
                                gap: 10,
                              }}
                            >
                              <div>
                                <label className="field-label">
                                  사용자명 / First Name <span style={{ fontWeight: 400, color: 'var(--muted)' }}>(선택 · 미입력 시 Employee ID 동일, 쉼표·줄바꿈·공백 구분)</span>
                                </label>
                                <input
                                  className="input"
                                  value={userPrefix}
                                  onChange={(e) => {
                                    setUserPrefix(e.target.value);
                                    setStep2Completed(false);
                                    setStep2ErrorMsg('');
                                    setStep2SkipNotice('');
                                  }}
                                  placeholder="미입력 시 Employee ID 자동 사용 (예: 홍길동, 김철수)"
                                />
                              </div>
                              {step1CarryCount === 0 && (
                                <div>
                                  <label className="field-label">생성 인원 수 (Step 1 미입력 시)</label>
                                  <input
                                    className="input mono"
                                    type="number"
                                    min={1}
                                    max={500}
                                    value={step2RuleCount}
                                    onChange={(e) => {
                                      setStep2RuleCount(e.target.value);
                                      setStep2Completed(false);
                                      setStep2ErrorMsg('');
                                      setStep2SkipNotice('');
                                    }}
                                  />
                                </div>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div>
                            <label className="field-label">줄별 붙여넣기: EmployeeID [탭/공백] UserID(FirstName) [탭/공백 LastName] [탭/공백 AgentLogin]</label>
                            <textarea
                              className="textarea mono"
                              rows={4}
                              value={personPasteRaw}
                              onChange={(e) => {
                                setPersonPasteRaw(e.target.value);
                                setStep2Completed(false);
                                setStep2ErrorMsg('');
                                setStep2SkipNotice('');
                              }}
                              placeholder={'20260001\tlbu_ag001\n20260002\tlbu_ag002'}
                            />
                          </div>
                        )}

                        {step2PersonItems.length > 0 && (
                          <div className="prov-input-ready-reveal" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                            <div style={{ maxHeight: 220, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                              <table className="data-table">
                                <thead>
                                  <tr>
                                    <th>#</th>
                                    <th>Employee ID</th>
                                    <th>User Name / First Name</th>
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
                          </div>
                        )}

                        {step2SkipNotice && (
                          <div className="prov-warn-banner">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                              <span>{step2SkipNotice}</span>
                            </div>
                          </div>
                        )}

                        {step2ErrorMsg && (
                          <div className="prov-error-banner">
                            {step2ErrorMsg}
                          </div>
                        )}

                        {step2PersonDone && (
                          <div>
                            <span className="pill ok" style={{ fontWeight: 700 }}>
                              <CheckCircle2 size={13} /> {step2SkipNotice ? `2-A 단계 Person 완료 (${step2PersonItems.length}명 · 중복 건너뜀 포함)` : `2-A 단계 Person 등록 완료 (${step2PersonItems.length}명)`}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {canApRead && (step2PersonDone || step2ApOnlyMode) ? (
                      <UnifiedApCreateSection
                        customerName={selectedCustomer}
                        personItems={step2PersonItems}
                        dnNumbers={dnExpanded.numbers}
                        ctiNumbers={ctiExpanded.numbers}
                        apContext={apContext}
                        apLoading={apLoading}
                        apError={apError}
                        onReloadContext={fetchApContextForStep2}
                        canManage={canPersonManage}
                        completed={apCompleted}
                        onCompleted={() => setApCompleted(true)}
                        onSkipToStep3={() => enterStep(3)}
                        onGoNextStep={() => enterStep(3)}
                      />
                    ) : step2PersonDone && !canApRead ? (
                      <div className="unified-cta-row">
                        <span className="pill neutral">AP 정보 접근 권한이 없어 Step 2-B AP 생성은 생략됩니다.</span>
                        <button
                          type="button"
                          className="btn primary unified-cta-btn"
                          onClick={() => enterStep(3)}
                        >
                          Step 3로 이동 <ArrowRight size={15} />
                        </button>
                      </div>
                    ) : (
                      /* Outside Card CTA before Person Creation: Skip -> Create */
                      <div className="unified-cta-row">
                        {step2HasAnyInput ? (
                          <button
                            type="button"
                            className="btn primary unified-cta-btn"
                            disabled={!canPersonManage || step2Busy || step2PersonItems.length === 0}
                            onClick={handleStep2Create}
                          >
                            {step2Busy ? <Loader2 size={15} className="spin" /> : <Play size={15} />}
                            Person 일괄 생성 실행 ({step2PersonItems.length}명)
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn unified-cta-btn"
                            onClick={() => enterStep(3)}
                          >
                            Step 3로 건너뛰기 <ArrowRight size={15} />
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}

                {/* ---------- STEP 3: RECSEE + STT ---------- */}
                {activeStep === 3 && (
                  <>
                    {renderCarryOverBar()}
                    <div className="card prov-step-card" style={{ maxWidth: 'none', display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div className="block-header" style={{ marginBottom: 0 }}>
                        <div className="block-title-group">
                          <span className="prov-step-badge is-active">Step 3</span>
                          <span className="block-title">녹취(Recsee) · STT 채널 및 상담사 계정</span>
                        </div>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button type="button" className="btn xs" onClick={syncStep3RowsFromCarryOver}>
                            이전 입력 반영
                          </button>
                          <button type="button" className="btn xs" disabled={step3LoadingMedia} onClick={loadMediaForStep3}>
                            {step3LoadingMedia ? '조회 중...' : '서버 상태 새로고침'}
                          </button>
                        </div>
                      </div>

                      {/* Progressive Disclosure Cards: reveal system/group selectors only when target enabled */}
                      <div className="infra-fields-3">
                        <div className="card" style={{ padding: 10 }}>
                          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
                            <input type="checkbox" checked={doRecseeCreate} onChange={(e) => setDoRecseeCreate(e.target.checked)} />
                            <span>Recsee 녹취 채널</span>
                          </label>
                          {doRecseeCreate && (
                            <div className="prov-input-ready-reveal" style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                              <select className="select sm" value={recSysCode} onChange={(e) => setRecSysCode(e.target.value)}>
                                <option value="">-- Recsee 서버 선택 --</option>
                                {(recOverview?.systems || []).map((s) => (
                                  <option key={s.mainCode} value={s.mainCode}>
                                    {s.mainName} (여유 {s.minAvailable}){s.recommended ? ' [추천]' : ''}
                                  </option>
                                ))}
                              </select>
                              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                                <input type="checkbox" checked={recIncludeDual} onChange={(e) => setRecIncludeDual(e.target.checked)} />
                                <span>메인 + _dual 동시 등록</span>
                              </label>
                            </div>
                          )}
                        </div>

                        <div className="card" style={{ padding: 10 }}>
                          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
                            <input type="checkbox" checked={doSttChCreate} onChange={(e) => setDoSttChCreate(e.target.checked)} />
                            <span>Voistore STT 채널</span>
                          </label>
                          {doSttChCreate && (
                            <div className="prov-input-ready-reveal" style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8 }}>
                              {sttOverview ? (
                                <>
                                  잔여 <strong>{sttOverview.availableCount}</strong> / {sttOverview.normalLimit} · 자동 배정{' '}
                                  <strong className="mono">#{sttOverview.freeSlots[0] ?? '-'}</strong>
                                </>
                              ) : (
                                'STT 서버 정보 대기 중'
                              )}
                            </div>
                          )}
                        </div>

                        <div className="card" style={{ padding: 10 }}>
                          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
                            <input type="checkbox" checked={doSttAccCreate} onChange={(e) => setDoSttAccCreate(e.target.checked)} />
                            <span>STT 상담사 계정</span>
                          </label>
                          {doSttAccCreate && (
                            <div className="prov-input-ready-reveal" style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                              <select className="select sm" value={sttGroupNum} onChange={(e) => setSttGroupNum(e.target.value)}>
                                <option value="">-- 소속 그룹 선택 (필수) --</option>
                                {(sttOverview?.groups || []).map((g) => (
                                  <option key={g.id} value={g.id}>
                                    {g.pathLabel}
                                  </option>
                                ))}
                              </select>
                              <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                                권한: {sttOverview?.authGroups?.find((a) => a.authType === sttAuthType)?.authTypeName || 'Default Users'} · 초기 PW: {sttOverview?.defaultUserPw || 'ucess1!'}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                          <span style={{ fontSize: 12, fontWeight: 600 }}>등록 대상 ({step3Rows.length}건)</span>
                          <button
                            type="button"
                            className="btn xs"
                            onClick={() =>
                              setStep3Rows((r) => [...r, { ext: '', ctiId: '', voIP: '', userId: '', userName: '' }])
                            }
                          >
                            <Plus size={11} /> 행 추가
                          </button>
                        </div>
                        {step3Rows.length > 0 && (
                          <div style={{ maxHeight: 260, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                            <table className="data-table">
                              <thead>
                                <tr>
                                  <th>#</th>
                                  <th>내선번호</th>
                                  <th>VOIP IP</th>
                                  <th>CTI ID</th>
                                  <th>상담사 ID (EmpID)</th>
                                  <th>상담사명 (First/UserID)</th>
                                  <th>상태</th>
                                </tr>
                              </thead>
                              <tbody>
                                {step3Rows.map((row, idx) => {
                                  const extTrim = row.ext.trim();
                                  const uidTrim = row.userId.trim().toLowerCase();
                                  const dupBadges: string[] = [];
                                  if (doRecseeCreate && extTrim && isRecseeFullyRegistered(extTrim)) dupBadges.push('녹취 기등록');
                                  if (doSttChCreate && extTrim && existingSttChByExt.has(extTrim)) dupBadges.push('STT채널 기등록');
                                  if (doSttAccCreate && uidTrim && existingSttAccByUserId.has(uidTrim)) dupBadges.push('STT계정 기등록');
                                  return (
                                    <tr key={idx}>
                                      <td>{idx + 1}</td>
                                      <td>
                                        <input
                                          className="input sm mono"
                                          value={row.ext}
                                          onChange={(e) => {
                                            setStep3SkipNotice('');
                                            setStep3Rows((prev) => prev.map((x, i) => (i === idx ? { ...x, ext: e.target.value } : x)));
                                          }}
                                        />
                                      </td>
                                      <td>
                                        <input
                                          className="input sm mono"
                                          value={row.voIP}
                                          onChange={(e) => {
                                            setStep3SkipNotice('');
                                            setStep3Rows((prev) => prev.map((x, i) => (i === idx ? { ...x, voIP: e.target.value } : x)));
                                          }}
                                          placeholder="10.62.146.148"
                                        />
                                      </td>
                                      <td>
                                        <input
                                          className="input sm mono"
                                          value={row.ctiId}
                                          onChange={(e) => {
                                            setStep3SkipNotice('');
                                            setStep3Rows((prev) => prev.map((x, i) => (i === idx ? { ...x, ctiId: e.target.value } : x)));
                                          }}
                                        />
                                      </td>
                                      <td>
                                        <input
                                          className="input sm mono"
                                          value={row.userId}
                                          onChange={(e) => {
                                            setStep3SkipNotice('');
                                            setStep3Rows((prev) => prev.map((x, i) => (i === idx ? { ...x, userId: e.target.value } : x)));
                                          }}
                                        />
                                      </td>
                                      <td>
                                        <input
                                          className="input sm mono"
                                          value={row.userName}
                                          onChange={(e) => {
                                            setStep3SkipNotice('');
                                            setStep3Rows((prev) => prev.map((x, i) => (i === idx ? { ...x, userName: e.target.value } : x)));
                                          }}
                                        />
                                      </td>
                                      <td style={{ whiteSpace: 'nowrap' }}>
                                        {dupBadges.length > 0 ? (
                                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                                            {dupBadges.map((b) => (
                                              <span key={b} className="pill warn" style={{ fontSize: 10.5 }}>
                                                {b}
                                              </span>
                                            ))}
                                          </div>
                                        ) : (
                                          <span className="pill ok" style={{ fontSize: 10.5 }}>신규</span>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>

                      {(recOverview?.error || sttOverview?.error) && onOpenInfraSettings && (
                        <div style={{ fontSize: 12, color: 'var(--warn)', display: 'flex', alignItems: 'center', gap: 8 }}>
                          <AlertTriangle size={14} />
                          <span>{recOverview?.error || sttOverview?.error}</span>
                          <button type="button" className="btn xs" onClick={onOpenInfraSettings}>연결 관리</button>
                        </div>
                      )}

                      {step3SkipNotice && (
                        <div className="prov-warn-banner">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                            <span>{step3SkipNotice}</span>
                          </div>
                        </div>
                      )}

                      {step3ErrorMsg && (
                        <div className="prov-error-banner">
                          {step3ErrorMsg}
                        </div>
                      )}

                      {step3Done && (
                        <div>
                          <span className="pill ok" style={{ fontWeight: 700 }}>
                            <CheckCircle2 size={13} /> {step3SkipNotice ? '3단계 녹취 · STT 처리 완료 (중복 건너뜀 포함)' : '3단계 녹취 · STT 통합 등록 완료'}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Outside Card CTA for Step 3 */}
                    <div className="unified-cta-row">
                      {step3Done ? (
                        <>
                          <button type="button" className="btn primary unified-cta-btn" onClick={handleContinueCreate}>
                            <Play size={15} /> 계속하기
                          </button>
                          <button type="button" className="btn unified-cta-btn" onClick={handleGoHome}>
                            <RotateCcw size={15} /> 처음으로
                          </button>
                        </>
                      ) : (
                        canMediaWrite &&
                        step3Rows.length > 0 && (
                          <button
                            type="button"
                            className="btn primary unified-cta-btn"
                            disabled={step3Busy}
                            onClick={handleStep3Execute}
                          >
                            {step3Busy ? <Loader2 size={15} className="spin" /> : <Layers size={15} />}
                            3단계 녹취 · STT 일괄 등록 실행
                          </button>
                        )
                      )}
                    </div>
                  </>
                )}
              </>
            )}

            {/* ==================== MODE B: SAFE REVERSE DELETE (3 -> 2 -> 1) ==================== */}
            {mode === 'delete' && (
              <>
                {!delScan ? (
                  <>
                    <div className="card prov-step-card" style={{ maxWidth: 'none', width: '100%', display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div className="block-header" style={{ marginBottom: 0 }}>
                        <div className="block-title-group">
                          <ShieldAlert size={16} style={{ color: 'var(--err)' }} />
                          <span className="block-title">삭제 대상 조회 (녹취·STT → 상담사 → Config·OXE)</span>
                        </div>
                      </div>
                      <div className="infra-fields-3">
                        <div>
                          <label className="field-label">내선번호 (DN, 예: 35018~35020)</label>
                          <input className="input mono" value={delDnSpec} onChange={(e) => setDelDnSpec(e.target.value)} placeholder="35018~35020" />
                        </div>
                        <div>
                          <label className="field-label">CTI ID (7XXXX, 예: 75018~75020)</label>
                          <input className="input mono" value={delCtiSpec} onChange={(e) => setDelCtiSpec(e.target.value)} placeholder="75018~75020" />
                        </div>
                        <div>
                          <label className="field-label">사번(EmpID) 추가 필터 (선택)</label>
                          <input className="input mono" value={delEmpIds} onChange={(e) => setDelEmpIds(e.target.value)} placeholder="예: 20260001" />
                        </div>
                      </div>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer', width: 'fit-content' }}>
                        <input type="checkbox" checked={delIncludeOxe} onChange={(e) => setDelIncludeOxe(e.target.checked)} />
                        <span>OXE 교환기 실시간 존재 확인 포함</span>
                      </label>
                    </div>

                    {/* Outside Card Big Centered Lookup Button */}
                    <div className="unified-cta-row">
                      <button
                        type="button"
                        className="btn primary unified-cta-btn"
                        disabled={!hasDelQuery || delScanning}
                        onClick={handleScanDelete}
                      >
                        {delScanning ? <Loader2 size={15} className="spin" /> : <Search size={15} />}
                        삭제 대상 조회
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="prov-input-ready-reveal" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {/* Frozen condition strip */}
                    <div className="prov-frozen-bar" style={{ maxWidth: 'none' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <span className="prov-step-badge is-done">조회 완료</span>
                        {delScan.dnList.length > 0 && <span className="mono pill neutral">내선: {delScan.dnList.join(', ')}</span>}
                        {delScan.ctiList.length > 0 && <span className="mono pill neutral">CTI: {delScan.ctiList.join(', ')}</span>}
                      </div>
                      <button
                        type="button"
                        className="prov-edit-num-btn"
                        disabled={delExecuting}
                        onClick={() => {
                          setDelScan(null);
                          setLayerStatuses({ 3: 'idle', 2: 'idle', 1: 'idle' });
                          setLayerErrors({});
                          setDelFlowDone(false);
                        }}
                      >
                        <Edit3 size={11} /> 조건 다시 입력
                      </button>
                    </div>

                    {/* Visual Reverse-Delete Order Pipeline Banner */}
                    <div className="unified-del-pipeline">
                      {[
                        {
                          order: '1순서',
                          title: '녹취 · STT',
                          count: delScan.recseeChannels.length + delScan.sttChannels.length + delScan.sttAccounts.length,
                          status: layerStatuses[3],
                        },
                        {
                          order: '2순서',
                          title: 'AP · Person · CTI',
                          count: delScan.persons.length + (delScan.apAgents?.length || 0) + (delScan.apCtis?.length || 0),
                          status: layerStatuses[2],
                        },
                        {
                          order: '3순서',
                          title: 'Config · OXE',
                          count:
                            delScan.genesysConfig.placeCount +
                            delScan.genesysConfig.agentDnCount +
                            delScan.genesysConfig.acdPositionCount +
                            delScan.genesysConfig.agentLoginCount +
                            (delScan.oxeSshEnabled ? delScan.oxeItems.filter((o) => o.exists).length : 0),
                          status: layerStatuses[1],
                        },
                      ].map((step, idx, arr) => (
                        <React.Fragment key={step.order}>
                          <div className={`unified-del-pipe-step is-${step.status}`}>
                            <span className="unified-del-pipe-order">{step.order}</span>
                            <span className="unified-del-pipe-title">{step.title}</span>
                            <span className="unified-del-pipe-cnt mono">{step.count}건</span>
                          </div>
                          {idx < arr.length - 1 && <ArrowRight size={14} className="unified-del-pipe-arrow" />}
                        </React.Fragment>
                      ))}
                    </div>

                    {delScan.warnings?.length > 0 && (
                      <div className="unified-ap-unavailable-notice" style={{ padding: '10px 14px' }}>
                        <AlertTriangle size={16} style={{ color: 'var(--warn-fg)', flexShrink: 0, marginTop: 1 }} />
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 12 }}>
                          {delScan.warnings.map((w, i) => <div key={i}>• {w}</div>)}
                        </div>
                      </div>
                    )}

                    {/* Layer 3 Card (1순서) */}
                    <div className={`card unified-layer-card is-${layerStatuses[3]}`}>
                      <div className="unified-layer-head">
                        <div className="unified-layer-title-group">
                          <span className={`unified-layer-order is-${layerStatuses[3]}`}>1순서</span>
                          {layerStatuses[3] === 'success' && <CheckCircle2 size={16} style={{ color: 'var(--ok-fg)' }} />}
                          {layerStatuses[3] === 'running' && <Loader2 size={16} className="spin" style={{ color: 'var(--primary)' }} />}
                          <div>
                            <div className="unified-layer-title">3단계 · 녹취(Recsee) 및 STT 삭제</div>
                            <div className="unified-layer-sub">
                              탐지 {delScan.recseeChannels.length + delScan.sttChannels.length + delScan.sttAccounts.length}건 · 상위 미디어 채널 우선 해제
                            </div>
                          </div>
                        </div>
                        {renderLayerStatusBadge(layerStatuses[3])}
                      </div>

                      <div className="unified-del-subgrid">
                        <div className="unified-del-panel">
                          <div className="unified-del-panel-head">
                            <span>Recsee 채널</span>
                            <span className={`pill ${delScan.recseeChannels.length > 0 ? 'warn' : 'neutral'} mono`}>
                              {delScan.recseeChannels.length}건
                            </span>
                          </div>
                          {delScan.recseeChannels.length === 0 ? (
                            <div className="unified-del-empty">탐지된 Recsee 채널 없음</div>
                          ) : (
                            <div className="unified-del-list">
                              {delScan.recseeChannels.map((c, idx) => {
                                const k = `${c.sysName}|${c.chNum}`;
                                const checked = selRecKeys.has(k);
                                return (
                                  <label
                                    key={k}
                                    className={`unified-del-item${checked ? ' is-checked' : ''}`}
                                    {...delRecRangeSel.getCellProps(k, idx)}
                                  >
                                    <input
                                      type="checkbox"
                                      disabled={delExecuting || delFlowDone}
                                      checked={checked}
                                      {...delRecRangeSel.getInputProps(k)}
                                    />
                                    <span className="unified-del-main mono">{c.extNum}</span>
                                    <span className="unified-del-meta mono">{c.sysName} #{c.chNum} · {c.chIp}</span>
                                  </label>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        <div className="unified-del-panel">
                          <div className="unified-del-panel-head">
                            <span>STT 채널</span>
                            <span className={`pill ${delScan.sttChannels.length > 0 ? 'warn' : 'neutral'} mono`}>
                              {delScan.sttChannels.length}건
                            </span>
                          </div>
                          {delScan.sttChannels.length === 0 ? (
                            <div className="unified-del-empty">탐지된 STT 채널 없음</div>
                          ) : (
                            <div className="unified-del-list">
                              {delScan.sttChannels.map((c, idx) => {
                                const checked = selSttChExts.has(c.ext);
                                return (
                                  <label
                                    key={c.ext}
                                    className={`unified-del-item${checked ? ' is-checked' : ''}`}
                                    {...delSttChRangeSel.getCellProps(c.ext, idx)}
                                  >
                                    <input
                                      type="checkbox"
                                      disabled={delExecuting || delFlowDone}
                                      checked={checked}
                                      {...delSttChRangeSel.getInputProps(c.ext)}
                                    />
                                    <span className="unified-del-main mono">{c.ext}</span>
                                    <span className="unified-del-meta mono">CH#{c.chNum} · {c.voIP}</span>
                                  </label>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        <div className="unified-del-panel">
                          <div className="unified-del-panel-head">
                            <span>STT 상담사 계정</span>
                            <span className={`pill ${delScan.sttAccounts.length > 0 ? 'warn' : 'neutral'} mono`}>
                              {delScan.sttAccounts.length}명
                            </span>
                          </div>
                          {delScan.sttAccounts.length === 0 ? (
                            <div className="unified-del-empty">탐지된 STT 계정 없음</div>
                          ) : (
                            <div className="unified-del-list">
                              {delScan.sttAccounts.map((a, idx) => {
                                const checked = selSttAccNums.has(a.userNum);
                                return (
                                  <label
                                    key={a.userNum}
                                    className={`unified-del-item${checked ? ' is-checked' : ''}`}
                                    {...delSttAccRangeSel.getCellProps(a.userNum, idx)}
                                  >
                                    <input
                                      type="checkbox"
                                      disabled={delExecuting || delFlowDone}
                                      checked={checked}
                                      {...delSttAccRangeSel.getInputProps(a.userNum)}
                                    />
                                    <span className="unified-del-main mono">{a.userId}</span>
                                    <span className="unified-del-meta">{a.userName} · 내선 {a.ext}</span>
                                  </label>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                      {layerErrors[3] && <div className="prov-error-banner">{layerErrors[3]}</div>}
                    </div>

                    {/* Layer 2 Card (2순서: AP 계정 + Genesys Person + AP CTI) */}
                    <div className={`card unified-layer-card is-${layerStatuses[2]}`}>
                      <div className="unified-layer-head">
                        <div className="unified-layer-title-group">
                          <span className={`unified-layer-order is-${layerStatuses[2]}`}>2순서</span>
                          {layerStatuses[2] === 'success' && <CheckCircle2 size={16} style={{ color: 'var(--ok-fg)' }} />}
                          {layerStatuses[2] === 'running' && <Loader2 size={16} className="spin" style={{ color: 'var(--primary)' }} />}
                          <div>
                            <div className="unified-layer-title">2단계 · AP 계정 · Genesys Person · AP CTI 삭제</div>
                            <div className="unified-layer-sub">
                              탐지 {delScan.persons.length + (delScan.apAgents?.length || 0) + (delScan.apCtis?.length || 0)}건
                              {delScan.apNote ? ` · ${delScan.apNote}` : ''}
                            </div>
                          </div>
                        </div>
                        {renderLayerStatusBadge(layerStatuses[2])}
                      </div>

                      <div className="unified-del-subgrid">
                        <div className="unified-del-panel">
                          <div className="unified-del-panel-head">
                            <span>AP 사용자 계정</span>
                            <span className={`pill ${(delScan.apAgents?.length || 0) > 0 ? 'ap-only-pill' : 'neutral'} mono`}>
                              {delScan.apAgents?.length || 0}명
                            </span>
                          </div>
                          {(delScan.apAgents || []).length === 0 ? (
                            <div className="unified-del-empty">
                              {delScan.apSupported ? '매칭된 AP 계정 없음' : (delScan.apNote || 'AP 미연동 센터')}
                            </div>
                          ) : (
                            <div className="unified-del-list">
                              {(delScan.apAgents || []).map((a, idx) => {
                                const checked = selApAgentIds.has(a.agentId);
                                return (
                                  <label
                                    key={a.agentId}
                                    className={`unified-del-item${checked ? ' is-checked' : ''}`}
                                    {...delApAgentRangeSel.getCellProps(a.agentId, idx)}
                                  >
                                    <input
                                      type="checkbox"
                                      disabled={delExecuting || delFlowDone}
                                      checked={checked}
                                      {...delApAgentRangeSel.getInputProps(a.agentId)}
                                    />
                                    <span className="unified-del-main mono">{a.agentId}</span>
                                    <span className="unified-del-meta">{a.agentNm} · DN {a.agentDN || '-'} · CTI {a.agentCtiId || '-'}</span>
                                  </label>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        <div className="unified-del-panel">
                          <div className="unified-del-panel-head">
                            <span>Genesys Person</span>
                            <span className={`pill ${delScan.persons.length > 0 ? 'warn' : 'neutral'} mono`}>
                              {delScan.persons.length}명
                            </span>
                          </div>
                          {delScan.persons.length === 0 ? (
                            <div className="unified-del-empty">탐지된 Person 없음</div>
                          ) : (
                            <div className="unified-del-list">
                              {delScan.persons.map((p, idx) => {
                                const checked = selPersonKeys.has(p.userName);
                                return (
                                  <label
                                    key={p.userName}
                                    className={`unified-del-item${checked ? ' is-checked' : ''}`}
                                    {...delPersonRangeSel.getCellProps(p.userName, idx)}
                                  >
                                    <input
                                      type="checkbox"
                                      disabled={delExecuting || delFlowDone}
                                      checked={checked}
                                      {...delPersonRangeSel.getInputProps(p.userName)}
                                    />
                                    <span className="unified-del-main mono">{p.userName}</span>
                                    <span className="unified-del-meta mono">{p.employeeId} · Login {p.agentLogin || '-'}</span>
                                  </label>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        <div className="unified-del-panel">
                          <div className="unified-del-panel-head">
                            <span>AP CTI 관리</span>
                            <span className={`pill ${(delScan.apCtis?.length || 0) > 0 ? 'ap-only-pill' : 'neutral'} mono`}>
                              {delScan.apCtis?.length || 0}건
                            </span>
                          </div>
                          {(delScan.apCtis || []).length === 0 ? (
                            <div className="unified-del-empty">탐지된 AP CTI 없음</div>
                          ) : (
                            <div className="unified-del-list">
                              {(delScan.apCtis || []).map((c, idx) => {
                                const key = `${c.centerId || 'C0001'}|${c.ctiId}`;
                                const checked = selApCtis.has(key);
                                return (
                                  <label
                                    key={key}
                                    className={`unified-del-item${checked ? ' is-checked' : ''}`}
                                    {...delApCtiRangeSel.getCellProps(key, idx)}
                                  >
                                    <input
                                      type="checkbox"
                                      disabled={delExecuting || delFlowDone}
                                      checked={checked}
                                      {...delApCtiRangeSel.getInputProps(key)}
                                    />
                                    <span className="unified-del-main mono">CTI {c.ctiId}</span>
                                    <span className="unified-del-meta mono">{c.centerId || 'C0001'}</span>
                                  </label>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                      {layerErrors[2] && <div className="prov-error-banner">{layerErrors[2]}</div>}
                    </div>

                    {/* Layer 1 Card (3순서) */}
                    <div className={`card unified-layer-card is-${layerStatuses[1]}`}>
                      <div className="unified-layer-head">
                        <div className="unified-layer-title-group">
                          <span className={`unified-layer-order is-${layerStatuses[1]}`}>3순서</span>
                          {layerStatuses[1] === 'success' && <CheckCircle2 size={16} style={{ color: 'var(--ok-fg)' }} />}
                          {layerStatuses[1] === 'running' && <Loader2 size={16} className="spin" style={{ color: 'var(--primary)' }} />}
                          <div>
                            <div className="unified-layer-title">1단계 · Genesys Config 및 교환기 OXE 삭제</div>
                            <div className="unified-layer-sub">상위 연결 해제 후 마지막 단계에서 기반 인프라 회수</div>
                          </div>
                        </div>
                        {renderLayerStatusBadge(layerStatuses[1])}
                      </div>
                      <div className="unified-del-cfg-grid">
                        {[
                          { key: 'place' as const, label: 'Place', count: delScan.genesysConfig.placeCount },
                          { key: 'dn' as const, label: 'Agent DN', count: delScan.genesysConfig.agentDnCount },
                          { key: 'acd' as const, label: 'ACD Position', count: delScan.genesysConfig.acdPositionCount },
                          { key: 'login' as const, label: 'Agent Login', count: delScan.genesysConfig.agentLoginCount },
                          ...(delScan.oxeSshEnabled
                            ? [{ key: 'oxe' as const, label: 'OXE 교환기 실객체', count: delScan.oxeItems.filter((o) => o.exists).length }]
                            : []),
                        ].map((cfg) => {
                          const checked = delConfigFlags[cfg.key];
                          return (
                            <label
                              key={cfg.key}
                              className={`unified-del-cfg-chip${checked ? ' is-checked' : ''}${cfg.count === 0 ? ' is-empty' : ''}`}
                            >
                              <input
                                type="checkbox"
                                disabled={delExecuting || delFlowDone}
                                checked={checked}
                                onChange={(e) => setDelConfigFlags((f) => ({ ...f, [cfg.key]: e.target.checked }))}
                              />
                              <span style={{ fontWeight: 600 }}>{cfg.label}</span>
                              <span className={`pill ${cfg.count > 0 ? 'warn' : 'neutral'} mono`} style={{ marginLeft: 'auto', fontSize: 11 }}>
                                {cfg.count}건
                              </span>
                            </label>
                          );
                        })}
                      </div>
                      {layerErrors[1] && <div className="prov-error-banner">{layerErrors[1]}</div>}
                    </div>

                    {/* Outside Layer Cards Big Centered Delete CTA / Continue + Home CTA */}
                    <div className="unified-cta-row">
                      {delFlowDone ? (
                        <>
                          <button type="button" className="btn primary unified-cta-btn" onClick={handleContinueDelete}>
                            <Play size={15} /> 계속하기
                          </button>
                          <button type="button" className="btn unified-cta-btn" onClick={handleGoHome}>
                            <RotateCcw size={15} /> 처음으로
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="btn danger unified-cta-btn"
                          disabled={delExecuting || delSelectedCount === 0}
                          onClick={() => {
                            setDelConfirmText('');
                            setDelConfirmOpen(true);
                          }}
                        >
                          {delExecuting ? <Loader2 size={15} className="spin" /> : <Trash2 size={15} />}
                          {delExecuting ? '단계별 통합 삭제 진행 중...' : '선택 항목 통합 삭제 실행'}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Confirmation Modal for Reverse Delete ('삭제한다') */}
      {delConfirmOpen && delScan && (
        <div
          className="modal-backdrop"
          onClick={() => {
            if (!delExecuting) {
              setDelConfirmOpen(false);
              setDelConfirmText('');
            }
          }}
        >
          <div className="modal-card" style={{ width: 520 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--err-fg)' }}>
                <AlertTriangle size={17} />
                <span style={{ fontWeight: 700 }}>통합 역순(3→2→1) 삭제 최종 확인</span>
              </div>
              <button
                type="button"
                className="btn xs"
                disabled={delExecuting}
                onClick={() => {
                  setDelConfirmOpen(false);
                  setDelConfirmText('');
                }}
              >
                <X size={12} />
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
              <div className="prov-error-banner">
                <strong>주의:</strong> 아래 순서대로 선택된 자원을 영구 삭제합니다. 상위 단계 실패 시 하위 단계 삭제는 자동으로 중단됩니다.
              </div>
              <ul style={{ margin: '2px 0', paddingLeft: 18 }}>
                <li><strong>3단계 녹취·STT:</strong> Recsee {selRecKeys.size}건, STT 채널 {selSttChExts.size}건, STT 계정 {selSttAccNums.size}명</li>
                <li><strong>2단계 AP·Person:</strong> AP 계정 {selApAgentIds.size}명, Genesys Person {selPersonKeys.size}명, AP CTI {selApCtis.size}건</li>
                <li>
                  <strong>1단계 Config·OXE:</strong> Place({delConfigFlags.place ? delScan.genesysConfig.placeCount : 0}), DN({delConfigFlags.dn ? delScan.genesysConfig.agentDnCount : 0}), ACD({delConfigFlags.acd ? delScan.genesysConfig.acdPositionCount : 0}), Login({delConfigFlags.login ? delScan.genesysConfig.agentLoginCount : 0})
                  {delConfigFlags.oxe && delScan.oxeSshEnabled ? `, OXE(${delScan.oxeItems.filter((o) => o.exists).length})` : ''}
                </li>
              </ul>
              <div>
                <label className="field-label" style={{ color: 'var(--err-fg)' }}>
                  확인을 위해 아래 입력창에 <strong>삭제한다</strong> 를 입력하세요.
                </label>
                <input
                  className="input"
                  value={delConfirmText}
                  onChange={(e) => setDelConfirmText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && delConfirmText.trim() === '삭제한다' && !delExecuting) {
                      handleExecuteDelete();
                    }
                  }}
                  placeholder="삭제한다"
                  autoFocus
                />
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn sm"
                disabled={delExecuting}
                onClick={() => {
                  setDelConfirmOpen(false);
                  setDelConfirmText('');
                }}
              >
                취소
              </button>
              <button
                type="button"
                className="btn sm danger"
                disabled={delExecuting || delConfirmText.trim() !== '삭제한다'}
                onClick={handleExecuteDelete}
              >
                {delExecuting ? <Loader2 size={12} className="spin" /> : <Trash2 size={12} />} 확인 및 역순 삭제 시작
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

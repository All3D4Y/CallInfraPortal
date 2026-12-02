import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronsLeft,
  ChevronsRight,
  Edit3,
  Loader2,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Server,
  SlidersHorizontal,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { useToast } from '../components/Toast';
import {
  CustomerDto,
  MediaBatchActionResponse,
  PersonManageItem,
  RecseeChannelDto,
  RecseeOverlapResponse,
  RecseeOverviewResponse,
  SttAccountDto,
  SttChannelDto,
  SttOverviewResponse,
} from '../types/portal';
import {
  buildExtIpPairsFromSpec,
  ExtIpPair,
  isValidIpv4,
  parsePastedExtIpLines,
} from '../utils/mediaSpec';

interface Props {
  customers: CustomerDto[];
  canWrite?: boolean;
  isVisible?: boolean;
  onOpenInfraSettings?: () => void;
}

type MediaTopTab = 'recsee' | 'stt';
type RecseeSubMode = 'create' | 'list';
type SttSubMode = 'channels' | 'accounts';
type PageSizeOption = 10 | 50 | 100 | 0; // 0 = 전체

export const MediaProvisionPage: React.FC<Props> = ({
  customers,
  canWrite = false,
  isVisible = true,
  onOpenInfraSettings,
}) => {
  const { notify } = useToast();
  const [topTab, setTopTab] = useState<MediaTopTab>('recsee');

  // ==================== Recsee State ====================
  const [recOverview, setRecOverview] = useState<RecseeOverviewResponse | null>(null);
  const [recLoading, setRecLoading] = useState(false);
  const [recSubMode, setRecSubMode] = useState<RecseeSubMode>('create');
  const [selectedSysCode, setSelectedSysCode] = useState('');
  const [includeDual, setIncludeDual] = useState(true);
  const [showRecOptions, setShowRecOptions] = useState(false);
  const [recUse, setRecUse] = useState('Y');
  const [recType, setRecType] = useState('I');
  const [recMethod, setRecMethod] = useState('T');
  const [screenYn, setScreenYn] = useState('N');

  const [recInputMode, setRecInputMode] = useState<'range' | 'paste'>('range');
  const [recExtSpec, setRecExtSpec] = useState('');
  const [recStartIp, setRecStartIp] = useState('');
  const [recPasteRaw, setRecPasteRaw] = useState('');
  const [recOverlap, setRecOverlap] = useState<RecseeOverlapResponse | null>(null);
  const [recActionRes, setRecActionRes] = useState<MediaBatchActionResponse | null>(null);
  const [recBusy, setRecBusy] = useState(false);

  // Recsee list / edit / delete + pagination
  const [recFilterSys, setRecFilterSys] = useState('ALL');
  const [recSearch, setRecSearch] = useState('');
  const [recPairedView, setRecPairedView] = useState(true);
  const [recListDetailOpen, setRecListDetailOpen] = useState(false);
  const [recPageSize, setRecPageSize] = useState<PageSizeOption>(50);
  const [recPage, setRecPage] = useState(0);
  const [recSelectedExts, setRecSelectedExts] = useState<Set<string>>(new Set());
  const [recDeleteConfirmOpen, setRecDeleteConfirmOpen] = useState(false);
  const [recDeleteWithDual, setRecDeleteWithDual] = useState(true);
  const [recEditTarget, setRecEditTarget] = useState<RecseeChannelDto | null>(null);
  const [recEditIp, setRecEditIp] = useState('');
  const [recEditSyncDual, setRecEditSyncDual] = useState(true);

  // ==================== STT State ====================
  const [sttOverview, setSttOverview] = useState<SttOverviewResponse | null>(null);
  const [sttLoading, setSttLoading] = useState(false);
  const [sttSubMode, setSttSubMode] = useState<SttSubMode>('channels');
  const [sttBusy, setSttBusy] = useState(false);
  const [sttActionRes, setSttActionRes] = useState<MediaBatchActionResponse | null>(null);
  const [sttSlotsOpen, setSttSlotsOpen] = useState(false);

  // STT channels create/list/edit/delete + pagination
  const [sttChView, setSttChView] = useState<'create' | 'list'>('list');
  const [sttChInputMode, setSttChInputMode] = useState<'range' | 'paste'>('range');
  const [sttChOptionsOpen, setSttChOptionsOpen] = useState(false);
  const [sttExtSpec, setSttExtSpec] = useState('');
  const [sttStartIp, setSttStartIp] = useState('');
  const [sttCustomSlot, setSttCustomSlot] = useState('');
  const [sttPasteRaw, setSttPasteRaw] = useState('');
  const [sttChSearch, setSttChSearch] = useState('');
  const [sttChPageSize, setSttChPageSize] = useState<PageSizeOption>(50);
  const [sttChPage, setSttChPage] = useState(0);
  const [sttSelectedChExts, setSttSelectedChExts] = useState<Set<string>>(new Set());
  const [sttChDeleteConfirmOpen, setSttChDeleteConfirmOpen] = useState(false);
  const [sttEditChTarget, setSttEditChTarget] = useState<SttChannelDto | null>(null);
  const [sttEditChVoip, setSttEditChVoip] = useState('');

  // STT accounts create/list/edit/delete + pagination
  const [sttAccView, setSttAccView] = useState<'create' | 'list'>('create');
  const [sttAccSource, setSttAccSource] = useState<'genesys' | 'manual'>('genesys');
  const [sttAccDetailOpen, setSttAccDetailOpen] = useState(false);
  const [sttSelectedGroup, setSttSelectedGroup] = useState('');
  const [sttSelectedAuth, setSttSelectedAuth] = useState('1000');
  const [sttAccCustomer, setSttAccCustomer] = useState('');
  const [genesysPersons, setGenesysPersons] = useState<PersonManageItem[]>([]);
  const [genesysLoading, setGenesysLoading] = useState(false);
  const [selectedPersonKeys, setSelectedPersonKeys] = useState<Set<string>>(new Set());
  const [personExtMap, setPersonExtMap] = useState<Record<string, string>>({});
  const [personIpMap, setPersonIpMap] = useState<Record<string, string>>({});
  const [sttManualRows, setSttManualRows] = useState<
    { userName: string; userId: string; ext: string; ctiId: string; voIP: string }[]
  >([{ userName: '', userId: '', ext: '', ctiId: '', voIP: '' }]);
  const [sttAccSearch, setSttAccSearch] = useState('');
  const [sttAccPageSize, setSttAccPageSize] = useState<PageSizeOption>(50);
  const [sttAccPage, setSttAccPage] = useState(0);
  const [sttSelectedUserNums, setSttSelectedUserNums] = useState<Set<string>>(new Set());
  const [sttAccDeleteConfirmOpen, setSttAccDeleteConfirmOpen] = useState(false);
  const [sttEditAccTarget, setSttEditAccTarget] = useState<SttAccountDto | null>(null);
  const [sttEditAccName, setSttEditAccName] = useState('');
  const [sttEditAccExt, setSttEditAccExt] = useState('');
  const [sttEditAccCti, setSttEditAccCti] = useState('');
  const [sttEditAccVoip, setSttEditAccVoip] = useState('');
  const [sttEditAccPw, setSttEditAccPw] = useState('');

  const loadRecsee = useCallback(async () => {
    setRecLoading(true);
    try {
      const res = await api.getRecseeOverview();
      setRecOverview(res);
      if (res.systems?.length) {
        setSelectedSysCode((prev) => {
          if (prev && res.systems.some((s) => s.mainCode === prev)) return prev;
          const rec = res.systems.find((s) => s.recommended) || res.systems[0];
          return rec.mainCode;
        });
      }
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setRecLoading(false);
    }
  }, [notify]);

  const loadStt = useCallback(async () => {
    setSttLoading(true);
    try {
      const res = await api.getSttOverview();
      setSttOverview(res);
      if (res.defaultAuthType) setSttSelectedAuth(res.defaultAuthType);
      if (res.groups?.length && !sttSelectedGroup) {
        const firstNonRoot = res.groups.find((g) => g.depth > 0) || res.groups[0];
        if (firstNonRoot) setSttSelectedGroup(firstNonRoot.id);
      }
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setSttLoading(false);
    }
  }, [notify, sttSelectedGroup]);

  useEffect(() => {
    if (!isVisible) return;
    if (topTab === 'recsee' && !recOverview && !recLoading) {
      loadRecsee();
    } else if (topTab === 'stt' && !sttOverview && !sttLoading) {
      loadStt();
    }
  }, [isVisible, topTab, recOverview, sttOverview, recLoading, sttLoading, loadRecsee, loadStt]);

  // ==================== Recsee Computations ====================
  const recParsed = useMemo<{ pairs: ExtIpPair[]; errors: string[] }>(() => {
    if (recInputMode === 'paste') {
      return recPasteRaw.trim() ? parsePastedExtIpLines(recPasteRaw) : { pairs: [], errors: [] };
    }
    return recExtSpec.trim() || recStartIp.trim()
      ? buildExtIpPairsFromSpec(recExtSpec, recStartIp)
      : { pairs: [], errors: [] };
  }, [recInputMode, recExtSpec, recStartIp, recPasteRaw]);

  const recFilteredPairs = useMemo(() => {
    const list = recOverview?.pairedChannels || [];
    const q = recSearch.trim().toLowerCase();
    return list.filter((p) => {
      if (recFilterSys !== 'ALL') {
        const mCode = p.main?.sysCode || '';
        const dCode = p.dual?.sysCode || '';
        const matchSys = mCode === recFilterSys || dCode === recFilterSys.replace(/^A/i, 'B');
        if (!matchSys) return false;
      }
      if (!q) return true;
      return (
        p.extNum.toLowerCase().includes(q) ||
        p.chIp.toLowerCase().includes(q) ||
        (p.main?.sysName || '').toLowerCase().includes(q) ||
        (p.main?.chNum || '').toLowerCase().includes(q)
      );
    });
  }, [recOverview, recFilterSys, recSearch]);

  const recFilteredFlat = useMemo(() => {
    const list = recOverview?.channels || [];
    const q = recSearch.trim().toLowerCase();
    return list.filter((c) => {
      if (recFilterSys !== 'ALL') {
        const matchSys = c.sysCode === recFilterSys || c.sysCode === recFilterSys.replace(/^A/i, 'B');
        if (!matchSys) return false;
      }
      if (!q) return true;
      return (
        c.extNum.toLowerCase().includes(q) ||
        c.chIp.toLowerCase().includes(q) ||
        c.sysName.toLowerCase().includes(q) ||
        c.chNum.toLowerCase().includes(q)
      );
    });
  }, [recOverview, recFilterSys, recSearch]);

  const recListTotalCount = recPairedView ? recFilteredPairs.length : recFilteredFlat.length;
  const recTotalPages = recPageSize === 0 ? 1 : Math.max(1, Math.ceil(recListTotalCount / recPageSize));
  const recSafePage = Math.min(recPage, recTotalPages - 1);

  const recVisiblePairs = useMemo(() => {
    if (recPageSize === 0) return recFilteredPairs;
    const start = recSafePage * recPageSize;
    return recFilteredPairs.slice(start, start + recPageSize);
  }, [recFilteredPairs, recPageSize, recSafePage]);

  const recVisibleFlat = useMemo(() => {
    if (recPageSize === 0) return recFilteredFlat;
    const start = recSafePage * recPageSize;
    return recFilteredFlat.slice(start, start + recPageSize);
  }, [recFilteredFlat, recPageSize, recSafePage]);

  useEffect(() => {
    setRecPage(0);
  }, [recFilterSys, recSearch, recPairedView, recPageSize]);

  const handleRecOverlapCheck = async () => {
    if (!selectedSysCode || recParsed.pairs.length === 0) return;
    setRecBusy(true);
    setRecOverlap(null);
    try {
      const res = await api.checkRecseeOverlap({
        systemCode: selectedSysCode,
        includeDual,
        items: recParsed.pairs.map((p) => ({ extNum: p.ext, chIp: p.ip })),
      });
      setRecOverlap(res);
      if (res.ok) notify('Recsee 중복 검증 통과 (전 건 등록 가능)', 'ok');
      else notify('일부 항목이 중복 또는 라이선스 초과입니다.', 'warn');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setRecBusy(false);
    }
  };

  const handleRecCreate = async () => {
    if (!canWrite) return;
    if (!selectedSysCode || recParsed.pairs.length === 0) return;
    setRecBusy(true);
    setRecActionRes(null);
    try {
      const res = await api.createRecseeChannels({
        systemCode: selectedSysCode,
        includeDual,
        recordingUse: recUse,
        recordingType: recType,
        recordingMethod: recMethod,
        screenYn,
        items: recParsed.pairs.map((p) => ({ extNum: p.ext, chIp: p.ip })),
      });
      setRecActionRes(res);
      notify(
        `Recsee 등록 완료: 성공 ${res.successCount}건 / 건너뜀 ${res.skippedCount}건 / 실패 ${res.failedCount}건`,
        res.failedCount === 0 ? 'ok' : 'warn'
      );
      await loadRecsee();
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setRecBusy(false);
    }
  };

  const handleRecDeleteConfirmed = async () => {
    if (!canWrite || recSelectedExts.size === 0) return;
    setRecBusy(true);
    try {
      const items = Array.from(recSelectedExts).map((selKey) => {
        const pair = recOverview?.pairedChannels?.find(
          (p) => `${p.extNum}|${p.main?.sysCode || p.dual?.sysCode || ''}` === selKey
        );
        const primary = pair?.main || pair?.dual;
        return {
          extNum: pair?.extNum || selKey.split('|')[0],
          sysCode: primary?.sysCode,
          sysName: primary?.sysName,
          chNum: primary?.chNum,
          includeDual: recDeleteWithDual,
        };
      });
      const res = await api.deleteRecseeChannels({ items });
      setRecActionRes(res);
      setRecDeleteConfirmOpen(false);
      setRecSelectedExts(new Set());
      notify(`Recsee 삭제 완료: ${res.successCount}건`, res.failedCount === 0 ? 'ok' : 'warn');
      await loadRecsee();
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setRecBusy(false);
    }
  };

  const handleRecRepairDual = async (extNum: string, chIp: string, sysCode: string) => {
    if (!canWrite || !sysCode) return;
    setRecBusy(true);
    setRecActionRes(null);
    try {
      const res = await api.createRecseeChannels({
        systemCode: sysCode,
        includeDual: true,
        recordingUse: recUse,
        recordingType: recType,
        recordingMethod: recMethod,
        screenYn,
        items: [{ extNum, chIp }],
      });
      setRecActionRes(res);
      notify(
        `${extNum} (${sysCode}) _dual 보완: 성공 ${res.successCount} / 건너뜀 ${res.skippedCount} / 실패 ${res.failedCount}`,
        res.failedCount === 0 ? 'ok' : 'warn'
      );
      await loadRecsee();
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setRecBusy(false);
    }
  };

  const handleRecEditSave = async () => {
    if (!canWrite || !recEditTarget || !isValidIpv4(recEditIp)) {
      notify('올바른 IPv4 주소를 입력하세요.', 'err');
      return;
    }
    setRecBusy(true);
    try {
      const res = await api.modifyRecseeChannel({
        systemCode: recEditTarget.sysCode,
        oldSysCode: recEditTarget.sysCode,
        chNum: recEditTarget.chNum,
        extNum: recEditTarget.extNum,
        chIp: recEditIp.trim(),
        recYn: recEditTarget.recYn,
        recType: recEditTarget.recType,
        recKind: recEditTarget.recKind,
        screenYn: recEditTarget.screenYn,
        syncDual: recEditSyncDual,
      });
      setRecActionRes(res);
      setRecEditTarget(null);
      notify(`Recsee 내선 ${recEditTarget.extNum} 수정 완료`, 'ok');
      await loadRecsee();
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setRecBusy(false);
    }
  };

  // ==================== STT Computations ====================
  const sttChParsed = useMemo<{ pairs: ExtIpPair[]; errors: string[] }>(() => {
    if (sttChInputMode === 'paste') {
      return sttPasteRaw.trim() ? parsePastedExtIpLines(sttPasteRaw) : { pairs: [], errors: [] };
    }
    return sttExtSpec.trim() || sttStartIp.trim()
      ? buildExtIpPairsFromSpec(sttExtSpec, sttStartIp)
      : { pairs: [], errors: [] };
  }, [sttChInputMode, sttExtSpec, sttStartIp, sttPasteRaw]);

  const sttChReady = sttChParsed.pairs.length > 0 && sttChParsed.errors.length === 0;

  const sttChPreviewSlots = useMemo(() => {
    const free = sttOverview?.freeSlots || [];
    const custom = Number(sttCustomSlot);
    const hasCustom = !Number.isNaN(custom) && sttCustomSlot.trim() !== '' && sttChParsed.pairs.length === 1;
    return sttChParsed.pairs.map((p, i) => ({
      ...p,
      assignedSlot: hasCustom ? custom : free[i] ?? null,
    }));
  }, [sttChParsed, sttOverview, sttCustomSlot]);

  const sttFilteredChannels = useMemo(() => {
    const q = sttChSearch.trim().toLowerCase();
    return (sttOverview?.channels || []).filter((c) => {
      if (!q) return true;
      return (
        c.ext.toLowerCase().includes(q) ||
        c.voIP.toLowerCase().includes(q) ||
        String(c.chNum).includes(q)
      );
    });
  }, [sttOverview, sttChSearch]);

  const sttChTotalPages =
    sttChPageSize === 0 ? 1 : Math.max(1, Math.ceil(sttFilteredChannels.length / sttChPageSize));
  const sttChSafePage = Math.min(sttChPage, sttChTotalPages - 1);

  const sttVisibleChannels = useMemo(() => {
    if (sttChPageSize === 0) return sttFilteredChannels;
    const start = sttChSafePage * sttChPageSize;
    return sttFilteredChannels.slice(start, start + sttChPageSize);
  }, [sttFilteredChannels, sttChPageSize, sttChSafePage]);

  useEffect(() => {
    setSttChPage(0);
  }, [sttChSearch, sttChPageSize]);

  const sttFilteredAccounts = useMemo(() => {
    const q = sttAccSearch.trim().toLowerCase();
    return (sttOverview?.accounts || []).filter((a) => {
      if (!q) return true;
      return (
        a.userId.toLowerCase().includes(q) ||
        a.userName.toLowerCase().includes(q) ||
        a.ext.toLowerCase().includes(q) ||
        a.ctiId.toLowerCase().includes(q) ||
        a.groupName.toLowerCase().includes(q) ||
        a.userFax.toLowerCase().includes(q)
      );
    });
  }, [sttOverview, sttAccSearch]);

  const sttAccTotalPages =
    sttAccPageSize === 0 ? 1 : Math.max(1, Math.ceil(sttFilteredAccounts.length / sttAccPageSize));
  const sttAccSafePage = Math.min(sttAccPage, sttAccTotalPages - 1);

  const sttVisibleAccounts = useMemo(() => {
    if (sttAccPageSize === 0) return sttFilteredAccounts;
    const start = sttAccSafePage * sttAccPageSize;
    return sttFilteredAccounts.slice(start, start + sttAccPageSize);
  }, [sttFilteredAccounts, sttAccPageSize, sttAccSafePage]);

  useEffect(() => {
    setSttAccPage(0);
  }, [sttAccSearch, sttAccPageSize]);

  const handleSttCreateChannels = async () => {
    if (!canWrite || !sttChReady) return;
    setSttBusy(true);
    setSttActionRes(null);
    try {
      const res = await api.createSttChannels({
        recId: sttOverview?.defaultRecId || '210101',
        trigger: sttOverview?.defaultTrigger || '265',
        extIp: sttOverview?.defaultExtIp || '0.0.0.0',
        items: sttChPreviewSlots.map((p) => ({
          ext: p.ext,
          voIP: p.ip,
          chNum:
            sttChParsed.pairs.length === 1 && sttCustomSlot.trim() && p.assignedSlot != null
              ? p.assignedSlot
              : undefined,
        })),
      });
      setSttActionRes(res);
      notify(
        `STT 채널 등록: 성공 ${res.successCount}건 / 건너뜀 ${res.skippedCount}건 / 실패 ${res.failedCount}건`,
        res.failedCount === 0 ? 'ok' : 'warn'
      );
      await loadStt();
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setSttBusy(false);
    }
  };

  const handleSttDeleteChannels = async () => {
    if (!canWrite || sttSelectedChExts.size === 0) return;
    setSttBusy(true);
    try {
      const res = await api.deleteSttChannels({
        recId: sttOverview?.defaultRecId || '210101',
        exts: Array.from(sttSelectedChExts),
      });
      setSttActionRes(res);
      setSttChDeleteConfirmOpen(false);
      setSttSelectedChExts(new Set());
      notify(`STT 채널 삭제 완료: ${res.successCount}건`, res.failedCount === 0 ? 'ok' : 'warn');
      await loadStt();
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setSttBusy(false);
    }
  };

  const handleSttEditChannelSave = async () => {
    if (!canWrite || !sttEditChTarget || !isValidIpv4(sttEditChVoip)) {
      notify('올바른 VOIP IPv4 주소를 입력하세요.', 'err');
      return;
    }
    setSttBusy(true);
    try {
      const res = await api.modifySttChannel({
        recId: sttEditChTarget.recId,
        ext: sttEditChTarget.ext,
        chNum: sttEditChTarget.chNum,
        extIp: sttEditChTarget.extIp,
        voIP: sttEditChVoip.trim(),
        trigger: sttEditChTarget.trigger,
        sharedExt: sttEditChTarget.sharedExt,
        deviceName: sttEditChTarget.deviceName,
      });
      setSttActionRes(res);
      setSttEditChTarget(null);
      notify(`STT 채널 #${sttEditChTarget.chNum} (${sttEditChTarget.ext}) 수정 완료`, 'ok');
      await loadStt();
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setSttBusy(false);
    }
  };

  const handleFetchGenesysPersons = async () => {
    if (!sttAccCustomer) return;
    setGenesysLoading(true);
    try {
      const res = await api.listPersons(sttAccCustomer);
      setGenesysPersons(res.items || []);
      setSelectedPersonKeys(new Set());
      notify(`${sttAccCustomer} 상담사 ${res.items?.length || 0}명 로드됨`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setGenesysLoading(false);
    }
  };

  const manualValidCount = useMemo(
    () => sttManualRows.filter((r) => r.userId.trim() || r.userName.trim()).length,
    [sttManualRows]
  );

  const accReadyCount = sttAccSource === 'genesys' ? selectedPersonKeys.size : manualValidCount;

  const handleCreateSttAccounts = async () => {
    if (!canWrite) return;
    if (!sttSelectedGroup) {
      notify('STT 소속그룹(t_group)을 선택하세요.', 'warn');
      return;
    }
    const items: {
      userName: string;
      userId: string;
      ext: string;
      ctiId: string;
      voIP: string;
      groupNum: string;
      authType: string;
    }[] = [];

    if (sttAccSource === 'genesys') {
      for (const p of genesysPersons) {
        const key = p.employeeId || p.userName;
        if (!selectedPersonKeys.has(key)) continue;
        items.push({
          userName: p.firstName || p.userName,
          userId: p.employeeId || p.userName,
          ext: personExtMap[key] || '',
          ctiId: p.agentLogins?.[0] || p.agentLogin || '',
          voIP: personIpMap[key] || '',
          groupNum: sttSelectedGroup,
          authType: sttSelectedAuth || '1000',
        });
      }
    } else {
      for (const r of sttManualRows) {
        if (!r.userId.trim() && !r.userName.trim()) continue;
        items.push({
          userName: r.userName.trim() || r.userId.trim(),
          userId: r.userId.trim() || r.userName.trim(),
          ext: r.ext.trim(),
          ctiId: r.ctiId.trim(),
          voIP: r.voIP.trim(),
          groupNum: sttSelectedGroup,
          authType: sttSelectedAuth || '1000',
        });
      }
    }

    if (items.length === 0) {
      notify('생성할 STT 상담사 항목이 없습니다.', 'warn');
      return;
    }
    setSttBusy(true);
    setSttActionRes(null);
    try {
      const res = await api.createSttAccounts({
        defaultGroupNum: sttSelectedGroup,
        defaultAuthType: sttSelectedAuth || '1000',
        defaultPassword: sttOverview?.defaultUserPw || 'ucess1!',
        items,
      });
      setSttActionRes(res);
      notify(
        `STT 계정 생성: 성공 ${res.successCount}건 / 건너뜀 ${res.skippedCount}건 / 실패 ${res.failedCount}건`,
        res.failedCount === 0 ? 'ok' : 'warn'
      );
      await loadStt();
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setSttBusy(false);
    }
  };

  const handleSttDeleteAccounts = async () => {
    if (!canWrite || sttSelectedUserNums.size === 0) return;
    setSttBusy(true);
    try {
      const res = await api.deleteSttAccounts({
        userNums: Array.from(sttSelectedUserNums),
      });
      setSttActionRes(res);
      setSttAccDeleteConfirmOpen(false);
      setSttSelectedUserNums(new Set());
      notify(`STT 계정 삭제 완료: ${res.successCount}건`, res.failedCount === 0 ? 'ok' : 'warn');
      await loadStt();
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setSttBusy(false);
    }
  };

  const handleSttEditAccountSave = async () => {
    if (!canWrite || !sttEditAccTarget) return;
    setSttBusy(true);
    try {
      const res = await api.modifySttAccount({
        userNum: sttEditAccTarget.userNum,
        userId: sttEditAccTarget.userId,
        userName: sttEditAccName.trim(),
        ext: sttEditAccExt.trim(),
        ctiId: sttEditAccCti.trim(),
        voIP: sttEditAccVoip.trim(),
        authType: sttEditAccTarget.authType || '1000',
        userPw: sttEditAccPw.trim() || undefined,
      });
      setSttActionRes(res);
      setSttEditAccTarget(null);
      setSttEditAccPw('');
      notify(`STT 계정 ${sttEditAccTarget.userId} 수정 완료`, 'ok');
      await loadStt();
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setSttBusy(false);
    }
  };

  const recReady = recParsed.pairs.length > 0 && recParsed.errors.length === 0;

  // ==================== Render ====================
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Unified Sub-Header: Title Left | Mode Switch Center | Refresh Right */}
      <div className="sub-header person-sub-header">
        <div className="block-title-group">
          <span className="block-title">녹취 · STT</span>
        </div>

        <div className="person-sub-header-center">
          <SegmentedTabs<MediaTopTab>
            value={topTab}
            onChange={setTopTab}
            ariaLabel="녹취 및 STT 전환"
            items={[
              { value: 'recsee', label: '녹취 (Recsee)' },
              { value: 'stt', label: 'STT 채널 · 계정 (Voistore)' },
            ]}
          />
        </div>

        <div className="person-sub-header-right">
          <button
            type="button"
            className="btn sm"
            disabled={topTab === 'recsee' ? recLoading : sttLoading}
            onClick={() => (topTab === 'recsee' ? loadRecsee() : loadStt())}
          >
            <RefreshCw size={12} className={(topTab === 'recsee' ? recLoading : sttLoading) ? 'spin' : ''} /> 새로고침
          </button>
        </div>
      </div>

      {/* Unified Horizontal Container matching all other menus (max-width: 1380px) */}
      <div className="portal-page-viewport is-scroll">
        <div className="portal-page-shell">
          {/* ==================== TAB 1: RECSEE ==================== */}
          {topTab === 'recsee' && (
            <>
              {recLoading && !recOverview && (
                <div className="card" style={{ padding: 24, display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Loader2 size={16} className="spin" /> <span>Recsee 녹취 서버 상태 및 채널 목록 조회 중...</span>
                </div>
              )}

              {recOverview?.error && (
                <div className="card" style={{ borderColor: 'var(--warn)', background: 'rgba(245,158,11,0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                    <AlertTriangle size={15} style={{ color: 'var(--warn)' }} />
                    <span>{recOverview.error}</span>
                  </div>
                  {onOpenInfraSettings && (
                    <button type="button" className="btn sm" onClick={onOpenInfraSettings}>연결 관리 열기</button>
                  )}
                </div>
              )}

              {recOverview && !recOverview.error && (
                <>
                  {/* 5 Recsee Server Pair Cards */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                    {recOverview.systems.map((sys) => {
                      const active = selectedSysCode === sys.mainCode;
                      const pct = sys.mainLicense > 0 ? Math.min(100, Math.round((sys.mainUsed / sys.mainLicense) * 100)) : 0;
                      return (
                        <button
                          key={sys.mainCode}
                          type="button"
                          onClick={() => setSelectedSysCode(sys.mainCode)}
                          className="card"
                          style={{
                            textAlign: 'left',
                            cursor: 'pointer',
                            borderColor: active ? 'var(--primary)' : undefined,
                            boxShadow: active ? '0 0 0 2px rgba(59,130,246,0.18)' : undefined,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 6,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <Server size={14} style={{ color: active ? 'var(--primary)' : 'var(--muted)' }} />
                              <span style={{ fontWeight: 700, fontSize: 13 }}>{sys.mainName}</span>
                              <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>({sys.mainCode})</span>
                            </div>
                            {sys.recommended && <span className="pill ok">추천 · 여유 최다</span>}
                          </div>
                          <div style={{ fontSize: 12, display: 'flex', justifyContent: 'space-between' }}>
                            <span>사용 <strong>{sys.mainUsed}</strong> / {sys.mainLicense}</span>
                            <span style={{ color: sys.minAvailable > 50 ? 'var(--ok)' : 'var(--warn)', fontWeight: 700 }}>
                              잔여 {sys.minAvailable}
                            </span>
                          </div>
                          <div style={{ height: 5, borderRadius: 3, background: 'var(--border)', overflow: 'hidden' }}>
                            <div style={{ width: `${pct}%`, height: '100%', background: active ? 'var(--primary)' : 'var(--muted)' }} />
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                            이중화: {sys.dualName || '-'} ({sys.dualUsed}/{sys.dualLicense})
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Submode Switcher */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <SegmentedTabs<RecseeSubMode>
                      variant="mode"
                      value={recSubMode}
                      onChange={setRecSubMode}
                      items={[
                        { value: 'create', label: '신규 녹취 채널 등록 (메인+_dual)' },
                        { value: 'list', label: `전체 채널 조회 · 수정 · 삭제 (${recOverview.pairedChannels.length}쌍)` },
                      ]}
                    />
                    <span className="chip">
                      총 {recOverview.totalChannels}채널 · {recOverview.pairedChannels.length}쌍 ({recOverview.elapsedSeconds}s)
                    </span>
                  </div>

                  {/* Recsee Create (Balanced full-width 2-column workspace + Progressive Disclosure) */}
                  {recSubMode === 'create' && (
                    <div className="card prov-step-card" style={{ maxWidth: 'none', display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div className="block-header" style={{ marginBottom: 0 }}>
                        <div className="block-title-group">
                          <span className="prov-step-badge is-active">Step 1</span>
                          <span className="block-title">
                            대상 입력 · <span className="mono">{selectedSysCode}</span>
                            {includeDual ? ` + ${selectedSysCode.replace(/^A/i, 'B')}` : ' (단독)'}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className={`btn xs person-detail-btn${showRecOptions ? ' is-active' : ''}`}
                            onClick={() => setShowRecOptions((v) => !v)}
                          >
                            <SlidersHorizontal size={12} />
                            <span>옵션</span>
                            {showRecOptions ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                          </button>
                          <SegmentedTabs<'range' | 'paste'>
                            value={recInputMode}
                            onChange={setRecInputMode}
                            items={[
                              { value: 'range', label: '내선 범위 + 시작 IP' },
                              { value: 'paste', label: '엑셀 붙여넣기' },
                            ]}
                          />
                        </div>
                      </div>

                      {showRecOptions && (
                        <div style={{ padding: 10, borderRadius: 8, background: 'var(--surface-alt)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                            <input type="checkbox" checked={includeDual} onChange={(e) => setIncludeDual(e.target.checked)} />
                            <span>메인 + _dual 이중화 1:1 동시 등록</span>
                          </label>
                          <div className="infra-fields-4">
                            <div>
                              <label className="field-label">녹취 사용</label>
                              <select className="select sm" value={recUse} onChange={(e) => setRecUse(e.target.value)}>
                                <option value="Y">Y (사용)</option>
                                <option value="N">N (미사용)</option>
                              </select>
                            </div>
                            <div>
                              <label className="field-label">녹취 유형</label>
                              <select className="select sm" value={recType} onChange={(e) => setRecType(e.target.value)}>
                                <option value="I">I (전수)</option>
                                <option value="R">R (선택)</option>
                              </select>
                            </div>
                            <div>
                              <label className="field-label">녹취 방식</label>
                              <select className="select sm" value={recMethod} onChange={(e) => setRecMethod(e.target.value)}>
                                <option value="T">T (RTP/IP)</option>
                                <option value="R">R</option>
                              </select>
                            </div>
                            <div>
                              <label className="field-label">화면 녹화</label>
                              <select className="select sm" value={screenYn} onChange={(e) => setScreenYn(e.target.value)}>
                                <option value="N">N (미사용)</option>
                                <option value="Y">Y (사용)</option>
                              </select>
                            </div>
                          </div>
                        </div>
                      )}

                      <div className="media-create-grid">
                        <div className="media-create-pane">
                          {recInputMode === 'range' ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                              <div>
                                <label className="field-label">내선번호 목록 또는 범위 (예: 35018~35022)</label>
                                <input
                                  className="input mono"
                                  value={recExtSpec}
                                  onChange={(e) => {
                                    setRecExtSpec(e.target.value);
                                    setRecOverlap(null);
                                  }}
                                  placeholder="35018~35022 또는 35018 35019"
                                />
                              </div>
                              <div>
                                <label className="field-label">시작 VOIP IP (내선 순서대로 +1 자동 매칭)</label>
                                <input
                                  className="input mono"
                                  value={recStartIp}
                                  onChange={(e) => {
                                    setRecStartIp(e.target.value);
                                    setRecOverlap(null);
                                  }}
                                  placeholder="10.62.146.148"
                                />
                              </div>
                            </div>
                          ) : (
                            <div>
                              <label className="field-label">한 줄에 하나씩 "내선번호 [탭/공백/쉼표] VOIP IP" 붙여넣기</label>
                              <textarea
                                className="textarea mono"
                                rows={5}
                                value={recPasteRaw}
                                onChange={(e) => {
                                  setRecPasteRaw(e.target.value);
                                  setRecOverlap(null);
                                }}
                                placeholder={'35018\t10.62.146.148\n35019\t10.62.146.149'}
                              />
                            </div>
                          )}

                          <div className="media-target-strip">
                            <span style={{ color: 'var(--muted)' }}>
                              등록 대상: <strong className="mono" style={{ color: 'var(--text)' }}>{selectedSysCode}{includeDual ? ` + ${selectedSysCode.replace(/^A/i, 'B')}` : ''}</strong>
                            </span>
                            {(() => {
                              const curSys = recOverview.systems.find((s) => s.mainCode === selectedSysCode);
                              return curSys ? (
                                <span className={`pill ${curSys.minAvailable > 50 ? 'ok' : 'warn'}`}>
                                  잔여 {curSys.minAvailable}
                                </span>
                              ) : null;
                            })()}
                          </div>

                          {recParsed.errors.length > 0 && (
                            <div className="prov-error-banner">
                              {recParsed.errors.map((err, idx) => <div key={idx}>• {err}</div>)}
                            </div>
                          )}
                        </div>

                        <div className="media-create-preview-pane">
                          {!recReady ? (
                            <div className="media-preview-placeholder">
                              <strong>매핑 미리보기 · 등록 실행</strong>
                              <span>내선번호와 시작 VOIP IP를 입력하면 매핑 목록, 중복 검증 및 등록 실행 버튼이 표시됩니다.</span>
                            </div>
                          ) : (
                            <div className="prov-input-ready-reveal" style={{ display: 'flex', flexDirection: 'column', gap: 10, height: '100%', justifyContent: 'space-between' }}>
                              <div style={{ maxHeight: 240, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                                <table className="data-table">
                                  <thead>
                                    <tr>
                                      <th>#</th>
                                      <th>내선번호</th>
                                      <th>전화기 VOIP IP</th>
                                      <th>등록 대상</th>
                                      <th>사전 검증 결과</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {recParsed.pairs.map((p, idx) => {
                                      const ov = recOverlap?.items?.find((it) => it.extNum === p.ext);
                                      return (
                                        <tr key={p.ext}>
                                          <td>{idx + 1}</td>
                                          <td className="mono">{p.ext}</td>
                                          <td className="mono">{p.ip}</td>
                                          <td className="mono">
                                            {selectedSysCode}{includeDual ? ` + ${selectedSysCode.replace(/^A/i, 'B')}` : ''}
                                          </td>
                                          <td>
                                            {ov ? (
                                              <span className={`pill ${ov.ok ? 'ok' : 'err'}`}>
                                                <span className="dot" />
                                                {ov.message}
                                              </span>
                                            ) : (
                                              <span style={{ fontSize: 11, color: 'var(--muted)' }}>미검증</span>
                                            )}
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>

                              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                                <button
                                  type="button"
                                  className="btn sm"
                                  disabled={recBusy}
                                  onClick={handleRecOverlapCheck}
                                >
                                  <Search size={12} /> 중복 · 라이선스 사전 검증 ({recParsed.pairs.length}건)
                                </button>
                                {canWrite && (
                                  <button
                                    type="button"
                                    className="btn sm primary"
                                    disabled={recBusy}
                                    onClick={handleRecCreate}
                                  >
                                    {recBusy ? <Loader2 size={12} className="spin" /> : <Plus size={12} />}
                                    Recsee 채널 등록 실행 ({recParsed.pairs.length}쌍)
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Recsee Channel List + Pagination */}
                  {recSubMode === 'list' && (
                    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <select
                            className="select sm"
                            style={{ width: 170 }}
                            value={recFilterSys}
                            onChange={(e) => setRecFilterSys(e.target.value)}
                          >
                            <option value="ALL">전체 시스템 ({recOverview.systems.length}쌍)</option>
                            {recOverview.systems.map((s) => (
                              <option key={s.mainCode} value={s.mainCode}>{s.mainName} ({s.mainCode})</option>
                            ))}
                          </select>
                          <input
                            className="input sm"
                            style={{ width: 220 }}
                            value={recSearch}
                            onChange={(e) => setRecSearch(e.target.value)}
                            placeholder="내선 / VOIP IP / CH 검색..."
                          />
                          <button
                            type="button"
                            className={`btn sm person-detail-btn${recListDetailOpen ? ' is-active' : ''}`}
                            onClick={() => setRecListDetailOpen((v) => !v)}
                          >
                            <SlidersHorizontal size={12} />
                            <span>보기 옵션</span>
                            {recListDetailOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                          </button>
                        </div>

                        {canWrite && recSelectedExts.size > 0 && (
                          <SelectionActionBar
                            count={recSelectedExts.size}
                            label="선택 채널 삭제"
                            busy={recBusy}
                            onClear={() => setRecSelectedExts(new Set())}
                            onDelete={() => setRecDeleteConfirmOpen(true)}
                          />
                        )}
                      </div>

                      {recListDetailOpen && (
                        <div style={{ padding: '8px 10px', borderRadius: 8, background: 'var(--surface-alt)', display: 'flex', alignItems: 'center', gap: 16 }}>
                          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                            <input type="checkbox" checked={recPairedView} onChange={(e) => setRecPairedView(e.target.checked)} />
                            <span>메인 + _dual 페어 묶어 보기</span>
                          </label>
                        </div>
                      )}

                      <div style={{ maxHeight: 480, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                        {recPairedView ? (
                          <table className="data-table">
                            <thead>
                              <tr>
                                <th style={{ width: 34 }}>
                                  <input
                                    type="checkbox"
                                    checked={
                                      recVisiblePairs.length > 0 &&
                                      recVisiblePairs.every((p) =>
                                        recSelectedExts.has(`${p.extNum}|${p.main?.sysCode || p.dual?.sysCode || ''}`)
                                      )
                                    }
                                    onChange={(e) => {
                                      const next = new Set(recSelectedExts);
                                      recVisiblePairs.forEach((p) => {
                                        const k = `${p.extNum}|${p.main?.sysCode || p.dual?.sysCode || ''}`;
                                        if (e.target.checked) next.add(k);
                                        else next.delete(k);
                                      });
                                      setRecSelectedExts(next);
                                    }}
                                  />
                                </th>
                                <th>내선번호</th>
                                <th>VOIP IP</th>
                                <th>메인 채널</th>
                                <th>이중화 (_dual) 채널</th>
                                <th>페어 상태</th>
                                <th>작업</th>
                              </tr>
                            </thead>
                            <tbody>
                              {recVisiblePairs.map((p) => {
                                const rowKey = `${p.extNum}|${p.main?.sysCode || p.dual?.sysCode || ''}`;
                                return (
                                  <tr key={rowKey}>
                                    <td>
                                      <input
                                        type="checkbox"
                                        checked={recSelectedExts.has(rowKey)}
                                        onChange={(e) => {
                                          const next = new Set(recSelectedExts);
                                          if (e.target.checked) next.add(rowKey);
                                          else next.delete(rowKey);
                                          setRecSelectedExts(next);
                                        }}
                                      />
                                    </td>
                                    <td className="mono" style={{ fontWeight: 700 }}>{p.extNum}</td>
                                    <td className="mono">{p.chIp}</td>
                                    <td className="mono">{p.main ? `${p.main.sysName} (#${p.main.chNum})` : '-'}</td>
                                    <td className="mono">{p.dual ? `${p.dual.sysName} (#${p.dual.chNum})` : '-'}</td>
                                    <td>
                                      <span className={`pill ${p.paired ? 'ok' : 'warn'}`}>
                                        <span className="dot" />
                                        {p.paired ? '페어 정상' : '단독'}
                                      </span>
                                    </td>
                                    <td>
                                      <div style={{ display: 'flex', gap: 4 }}>
                                        {canWrite && !p.paired && p.main && (
                                          <button
                                            type="button"
                                            className="btn xs primary"
                                            disabled={recBusy}
                                            onClick={() => handleRecRepairDual(p.extNum, p.chIp, p.main!.sysCode)}
                                          >
                                            <Plus size={11} /> _dual 보완
                                          </button>
                                        )}
                                        {canWrite && p.main && (
                                          <button
                                            type="button"
                                            className="btn xs"
                                            onClick={() => {
                                              setRecEditTarget(p.main!);
                                              setRecEditIp(p.main!.chIp);
                                              setRecEditSyncDual(true);
                                            }}
                                          >
                                            <Edit3 size={11} /> 수정
                                          </button>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        ) : (
                          <table className="data-table">
                            <thead>
                              <tr>
                                <th>시스템</th>
                                <th>CH#</th>
                                <th>내선</th>
                                <th>VOIP IP</th>
                                <th>녹취/유형/방식/화면</th>
                              </tr>
                            </thead>
                            <tbody>
                              {recVisibleFlat.map((c) => (
                                <tr key={`${c.sysName}-${c.chNum}`}>
                                  <td className="mono">{c.sysName}</td>
                                  <td className="mono">{c.chNum}</td>
                                  <td className="mono">{c.extNum}</td>
                                  <td className="mono">{c.chIp}</td>
                                  <td className="mono">{`${c.recYn} / ${c.recType} / ${c.recKind} / ${c.screenYn}`}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>

                      <PaginationBar
                        totalCount={recListTotalCount}
                        page={recSafePage}
                        totalPages={recTotalPages}
                        pageSize={recPageSize}
                        onPageChange={setRecPage}
                        onPageSizeChange={setRecPageSize}
                      />
                    </div>
                  )}

                  {recActionRes && <ActionLogCard res={recActionRes} />}
                </>
              )}
            </>
          )}

          {/* ==================== TAB 2: VOISTORE STT ==================== */}
          {topTab === 'stt' && (
            <>
              {sttLoading && !sttOverview && (
                <div className="card" style={{ padding: 24, display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Loader2 size={16} className="spin" /> <span>Voistore STT 서버 라이선스 · 채널 · 계정 조회 중...</span>
                </div>
              )}

              {sttOverview?.error && (
                <div className="card" style={{ borderColor: 'var(--warn)', background: 'rgba(245,158,11,0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                    <AlertTriangle size={15} style={{ color: 'var(--warn)' }} />
                    <span>{sttOverview.error}</span>
                  </div>
                  {onOpenInfraSettings && (
                    <button type="button" className="btn sm" onClick={onOpenInfraSettings}>연결 관리 열기</button>
                  )}
                </div>
              )}

              {sttOverview && !sttOverview.error && (
                <>
                  {/* License & Mode Header */}
                  <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <Radio size={15} style={{ color: 'var(--oxe)' }} />
                        <span style={{ fontWeight: 700, fontSize: 13 }}>
                          Recorder {sttOverview.defaultRecId} 라이선스:{' '}
                          <strong>{sttOverview.licenses[0]?.usedCount ?? sttOverview.channels.length}</strong> / {sttOverview.normalLimit}
                        </span>
                        <span className={`pill ${sttOverview.availableCount > 0 ? 'ok' : 'err'}`}>
                          <span className="dot" />
                          잔여 {sttOverview.availableCount}
                        </span>
                        <button
                          type="button"
                          className={`btn xs person-detail-btn${sttSlotsOpen ? ' is-active' : ''}`}
                          onClick={() => setSttSlotsOpen((v) => !v)}
                        >
                          <span>빈 슬롯 ({sttOverview.freeSlots.length}개)</span>
                          {sttSlotsOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                        </button>
                      </div>
                      <SegmentedTabs<SttSubMode>
                        variant="mode"
                        tone="oxe"
                        value={sttSubMode}
                        onChange={setSttSubMode}
                        items={[
                          { value: 'channels', label: `STT 채널 관리 (${sttOverview.channels.length})` },
                          { value: 'accounts', label: `STT 상담사 계정 t_account (${sttOverview.accounts.length})` },
                        ]}
                      />
                    </div>

                    {sttSlotsOpen && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 11.5, paddingTop: 4, borderTop: '1px solid var(--border)' }}>
                        <span style={{ color: 'var(--muted)' }}>1~{sttOverview.normalLimit} 사용 가능 슬롯 (클릭 시 신규 등록 슬롯 지정):</span>
                        {sttOverview.freeSlots.length === 0 ? (
                          <span style={{ color: 'var(--err)' }}>빈 슬롯 없음</span>
                        ) : (
                          sttOverview.freeSlots.slice(0, 25).map((slot) => (
                            <button
                              key={slot}
                              type="button"
                              className="btn xs"
                              onClick={() => {
                                setSttSubMode('channels');
                                setSttChView('create');
                                setSttChOptionsOpen(true);
                                setSttCustomSlot(String(slot));
                              }}
                              title={`슬롯 #${slot} 선택`}
                            >
                              #{slot}
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  {/* ---------- STT SUBMODE 1: CHANNELS ---------- */}
                  {sttSubMode === 'channels' && (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                        <SegmentedTabs<'list' | 'create'>
                          value={sttChView}
                          onChange={setSttChView}
                          items={[
                            { value: 'list', label: `등록된 STT 채널 목록 (${sttOverview.channels.length})` },
                            { value: 'create', label: 'STT 채널 등록 (빈 슬롯 자동 배정)' },
                          ]}
                        />
                      </div>

                      {sttChView === 'create' ? (
                        <div className="card prov-step-card" style={{ maxWidth: 'none', display: 'flex', flexDirection: 'column', gap: 12 }}>
                          <div className="block-header" style={{ marginBottom: 0 }}>
                            <div className="block-title-group">
                              <span className="prov-step-badge is-active">Step 1</span>
                              <span className="block-title">STT 채널 내선 · VOIP IP 입력</span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                className={`btn xs person-detail-btn${sttChOptionsOpen ? ' is-active' : ''}`}
                                onClick={() => setSttChOptionsOpen((v) => !v)}
                              >
                                <SlidersHorizontal size={12} />
                                <span>상세 옵션</span>
                                {sttChOptionsOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                              </button>
                              <SegmentedTabs<'range' | 'paste'>
                                value={sttChInputMode}
                                onChange={setSttChInputMode}
                                items={[
                                  { value: 'range', label: '내선 범위 + 시작 IP' },
                                  { value: 'paste', label: '엑셀 붙여넣기' },
                                ]}
                              />
                            </div>
                          </div>

                          {sttChOptionsOpen && (
                            <div className="infra-summary-grid-2" style={{ marginBottom: 0, padding: 10, borderRadius: 8, background: 'var(--surface-alt)' }}>
                              <div style={{ fontSize: 12, color: 'var(--muted)', display: 'flex', alignItems: 'center' }}>
                                Recorder={sttOverview.defaultRecId} · Trigger={sttOverview.defaultTrigger} · ExtIP={sttOverview.defaultExtIp}
                              </div>
                              <div>
                                <label className="field-label">지정 채널 번호 (단건일 때만, 비우면 빈 슬롯 최솟값)</label>
                                <input
                                  className="input sm mono"
                                  value={sttCustomSlot}
                                  onChange={(e) => setSttCustomSlot(e.target.value)}
                                  placeholder={sttOverview.freeSlots[0] ? `자동 (#${sttOverview.freeSlots[0]})` : '자동'}
                                />
                              </div>
                            </div>
                          )}

                          <div className="media-create-grid">
                            <div className="media-create-pane">
                              {sttChInputMode === 'range' ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                                  <div>
                                    <label className="field-label">내선번호 (예: 35018~35020)</label>
                                    <input className="input mono" value={sttExtSpec} onChange={(e) => setSttExtSpec(e.target.value)} placeholder="35018" />
                                  </div>
                                  <div>
                                    <label className="field-label">시작 VOIP IP</label>
                                    <input className="input mono" value={sttStartIp} onChange={(e) => setSttStartIp(e.target.value)} placeholder="10.62.146.148" />
                                  </div>
                                </div>
                              ) : (
                                <div>
                                  <label className="field-label">한 줄에 하나씩 "내선번호 [탭/공백/쉼표] VOIP IP" 붙여넣기</label>
                                  <textarea
                                    className="textarea mono"
                                    rows={5}
                                    value={sttPasteRaw}
                                    onChange={(e) => setSttPasteRaw(e.target.value)}
                                    placeholder={'35018\t10.62.146.148'}
                                  />
                                </div>
                              )}

                              <div className="media-target-strip">
                                <span style={{ color: 'var(--muted)' }}>
                                  Recorder <strong className="mono" style={{ color: 'var(--text)' }}>{sttOverview.defaultRecId}</strong>
                                  {sttOverview.freeSlots[0] != null && (
                                    <> · 다음 빈 슬롯 <strong className="mono" style={{ color: 'var(--oxe)' }}>#{sttOverview.freeSlots[0]}</strong></>
                                  )}
                                </span>
                                <span className={`pill ${sttOverview.availableCount > 0 ? 'ok' : 'err'}`}>
                                  잔여 {sttOverview.availableCount}
                                </span>
                              </div>

                              {sttChParsed.errors.length > 0 && (
                                <div className="prov-error-banner">
                                  {sttChParsed.errors.map((e, i) => <div key={i}>• {e}</div>)}
                                </div>
                              )}
                            </div>

                            <div className="media-create-preview-pane">
                              {!sttChReady ? (
                                <div className="media-preview-placeholder">
                                  <strong>배정 예정 슬롯 · 등록 실행</strong>
                                  <span>내선번호와 VOIP IP를 입력하면 자동 배정될 CH# 번호와 등록 실행 버튼이 표시됩니다.</span>
                                </div>
                              ) : (
                                <div className="prov-input-ready-reveal" style={{ display: 'flex', flexDirection: 'column', gap: 10, height: '100%', justifyContent: 'space-between' }}>
                                  <div style={{ maxHeight: 240, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                                    <table className="data-table">
                                      <thead>
                                        <tr>
                                          <th>#</th>
                                          <th>내선번호</th>
                                          <th>VOIP IP</th>
                                          <th>배정 예정 채널 번호</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {sttChPreviewSlots.map((p, idx) => (
                                          <tr key={p.ext}>
                                            <td>{idx + 1}</td>
                                            <td className="mono">{p.ext}</td>
                                            <td className="mono">{p.ip}</td>
                                            <td className="mono">
                                              {p.assignedSlot != null ? (
                                                <span className="pill ok"><span className="dot" /> CH#{p.assignedSlot}</span>
                                              ) : (
                                                <span className="pill err"><span className="dot" /> 가용 슬롯 없음</span>
                                              )}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>

                                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                                    <button
                                      type="button"
                                      className="btn sm primary"
                                      disabled={!canWrite || sttBusy}
                                      onClick={handleSttCreateChannels}
                                    >
                                      {sttBusy ? <Loader2 size={12} className="spin" /> : <Plus size={12} />}
                                      STT 채널 등록 실행 ({sttChParsed.pairs.length}건)
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                            <input
                              className="input sm"
                              style={{ width: 240 }}
                              value={sttChSearch}
                              onChange={(e) => setSttChSearch(e.target.value)}
                              placeholder="내선 / IP / 채널번호 검색..."
                            />
                            {canWrite && sttSelectedChExts.size > 0 && (
                              <SelectionActionBar
                                count={sttSelectedChExts.size}
                                label="선택 채널 삭제"
                                busy={sttBusy}
                                onClear={() => setSttSelectedChExts(new Set())}
                                onDelete={() => setSttChDeleteConfirmOpen(true)}
                              />
                            )}
                          </div>
                          <div style={{ maxHeight: 460, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                            <table className="data-table">
                              <thead>
                                <tr>
                                  <th style={{ width: 34 }}>
                                    <input
                                      type="checkbox"
                                      checked={
                                        sttVisibleChannels.length > 0 &&
                                        sttVisibleChannels.every((c) => sttSelectedChExts.has(c.ext))
                                      }
                                      onChange={(e) => {
                                        const next = new Set(sttSelectedChExts);
                                        sttVisibleChannels.forEach((c) => {
                                          if (e.target.checked) next.add(c.ext);
                                          else next.delete(c.ext);
                                        });
                                        setSttSelectedChExts(next);
                                      }}
                                    />
                                  </th>
                                  <th>CH#</th>
                                  <th>내선</th>
                                  <th>VOIP IP</th>
                                  <th>Trigger</th>
                                  <th>Recorder</th>
                                  <th>수정일</th>
                                  <th>작업</th>
                                </tr>
                              </thead>
                              <tbody>
                                {sttVisibleChannels.map((c) => (
                                  <tr key={`${c.chNum}-${c.ext}`}>
                                    <td>
                                      <input
                                        type="checkbox"
                                        checked={sttSelectedChExts.has(c.ext)}
                                        onChange={(e) => {
                                          const next = new Set(sttSelectedChExts);
                                          if (e.target.checked) next.add(c.ext);
                                          else next.delete(c.ext);
                                          setSttSelectedChExts(next);
                                        }}
                                      />
                                    </td>
                                    <td className="mono" style={{ fontWeight: 700 }}>#{c.chNum}</td>
                                    <td className="mono">{c.ext}</td>
                                    <td className="mono">{c.voIP}</td>
                                    <td className="mono">{c.trigger}</td>
                                    <td className="mono">{c.recId}</td>
                                    <td className="mono" style={{ fontSize: 11 }}>{c.modifyTime || c.createTime}</td>
                                    <td>
                                      {canWrite && (
                                        <button
                                          type="button"
                                          className="btn xs"
                                          onClick={() => {
                                            setSttEditChTarget(c);
                                            setSttEditChVoip(c.voIP);
                                          }}
                                        >
                                          <Edit3 size={11} /> 수정
                                        </button>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>

                          <PaginationBar
                            totalCount={sttFilteredChannels.length}
                            page={sttChSafePage}
                            totalPages={sttChTotalPages}
                            pageSize={sttChPageSize}
                            onPageChange={setSttChPage}
                            onPageSizeChange={setSttChPageSize}
                          />
                        </div>
                      )}
                    </>
                  )}

                  {/* ---------- STT SUBMODE 2: ACCOUNTS ---------- */}
                  {sttSubMode === 'accounts' && (
                    <>
                      <SegmentedTabs<'create' | 'list'>
                        value={sttAccView}
                        onChange={setSttAccView}
                        items={[
                          { value: 'create', label: 'STT 상담사 계정 생성 (t_account)' },
                          { value: 'list', label: `등록된 STT 계정 목록 (${sttOverview.accounts.length})` },
                        ]}
                      />

                      {sttAccView === 'create' ? (
                        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 12 }}>
                          {/* Step 1: Select t_group */}
                          <div className="card prov-step-card" style={{ maxWidth: 'none', display: 'flex', flexDirection: 'column', gap: 10 }}>
                            <div className="block-header" style={{ marginBottom: 0 }}>
                              <div className="block-title-group">
                                <span className={`prov-step-badge ${sttSelectedGroup ? 'is-done' : 'is-active'}`}>
                                  {sttSelectedGroup ? <Check size={11} /> : 'Step 1'}
                                </span>
                                <span className="block-title">소속 그룹 선택 (t_group)</span>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <span className="chip">권한 {sttSelectedAuth} · PW {sttOverview.defaultUserPw || 'ucess1!'}</span>
                                <button
                                  type="button"
                                  className={`btn xs person-detail-btn${sttAccDetailOpen ? ' is-active' : ''}`}
                                  onClick={() => setSttAccDetailOpen((v) => !v)}
                                >
                                  <SlidersHorizontal size={12} />
                                  <span>권한/초기PW</span>
                                  {sttAccDetailOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                                </button>
                              </div>
                            </div>

                            <select
                              className="select"
                              value={sttSelectedGroup}
                              onChange={(e) => setSttSelectedGroup(e.target.value)}
                            >
                              <option value="">-- 소속 그룹 선택 (그룹별 STT 엔진 서버 라우팅) --</option>
                              {sttOverview.groups.map((g) => (
                                <option key={g.id} value={g.id}>
                                  {g.pathLabel} (ID: {g.id})
                                </option>
                              ))}
                            </select>

                            {sttAccDetailOpen && (
                              <div className="infra-summary-grid-2" style={{ marginBottom: 0, padding: 10, borderRadius: 8, background: 'var(--surface-alt)' }}>
                                <div>
                                  <label className="field-label">권한 그룹 (authType)</label>
                                  <select
                                    className="select sm"
                                    value={sttSelectedAuth}
                                    onChange={(e) => setSttSelectedAuth(e.target.value)}
                                  >
                                    {sttOverview.authGroups.length === 0 ? (
                                      <option value="1000">Default Users (1000)</option>
                                    ) : (
                                      sttOverview.authGroups.map((a) => (
                                        <option key={a.authType} value={a.authType}>
                                          {a.authTypeName} ({a.authType})
                                        </option>
                                      ))
                                    )}
                                  </select>
                                </div>
                                <div>
                                  <label className="field-label">초기 비밀번호</label>
                                  <input className="input sm mono" readOnly value={sttOverview.defaultUserPw || 'ucess1!'} />
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Step 2 (Progressive Disclosure: revealed cleanly once t_group chosen) */}
                          {sttSelectedGroup && (
                            <div className="card prov-step-card prov-input-ready-reveal" style={{ maxWidth: 'none', display: 'flex', flexDirection: 'column', gap: 12 }}>
                              <div className="block-header" style={{ marginBottom: 0 }}>
                                <div className="block-title-group">
                                  <span className="prov-step-badge is-active">Step 2</span>
                                  <span className="block-title">등록할 상담사 지정</span>
                                </div>
                                <SegmentedTabs<'genesys' | 'manual'>
                                  value={sttAccSource}
                                  onChange={setSttAccSource}
                                  items={[
                                    { value: 'genesys', label: 'Genesys 센터 불러오기' },
                                    { value: 'manual', label: '직접 입력' },
                                  ]}
                                />
                              </div>

                              {sttAccSource === 'genesys' ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                    <Users size={14} style={{ color: 'var(--primary)' }} />
                                    <select
                                      className="select sm"
                                      style={{ width: 240 }}
                                      value={sttAccCustomer}
                                      onChange={(e) => setSttAccCustomer(e.target.value)}
                                    >
                                      <option value="">-- 센터 선택 --</option>
                                      {customers.map((c) => (
                                        <option key={c.name} value={c.name}>{c.name}</option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      className="btn sm"
                                      disabled={!sttAccCustomer || genesysLoading}
                                      onClick={handleFetchGenesysPersons}
                                    >
                                      {genesysLoading ? <Loader2 size={12} className="spin" /> : <Search size={12} />} 상담사 불러오기
                                    </button>
                                  </div>

                                  {genesysPersons.length > 0 && (
                                    <div style={{ maxHeight: 280, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 6 }}>
                                      <table className="data-table">
                                        <thead>
                                          <tr>
                                            <th style={{ width: 32 }}>선택</th>
                                            <th>상담사명 (First/User)</th>
                                            <th>상담사 ID (EmpID)</th>
                                            <th>CTI ID (Agent Login)</th>
                                            <th>내선번호 (ext)</th>
                                            <th>VOIP IP (userFax)</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {genesysPersons.map((p) => {
                                            const key = p.employeeId || p.userName;
                                            const checked = selectedPersonKeys.has(key);
                                            return (
                                              <tr key={key}>
                                                <td>
                                                  <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    onChange={(e) => {
                                                      const next = new Set(selectedPersonKeys);
                                                      if (e.target.checked) next.add(key);
                                                      else next.delete(key);
                                                      setSelectedPersonKeys(next);
                                                    }}
                                                  />
                                                </td>
                                                <td className="mono">{p.firstName || p.userName}</td>
                                                <td className="mono">{p.employeeId}</td>
                                                <td className="mono">{p.agentLogins?.[0] || p.agentLogin || '-'}</td>
                                                <td>
                                                  <input
                                                    className="input sm mono"
                                                    value={personExtMap[key] || ''}
                                                    onChange={(e) => setPersonExtMap((m) => ({ ...m, [key]: e.target.value }))}
                                                    placeholder="예: 35018"
                                                  />
                                                </td>
                                                <td>
                                                  <input
                                                    className="input sm mono"
                                                    value={personIpMap[key] || ''}
                                                    onChange={(e) => setPersonIpMap((m) => ({ ...m, [key]: e.target.value }))}
                                                    placeholder="예: 10.62.146.148"
                                                  />
                                                </td>
                                              </tr>
                                            );
                                          })}
                                        </tbody>
                                      </table>
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                                    <button
                                      type="button"
                                      className="btn xs"
                                      onClick={() =>
                                        setSttManualRows((r) => [...r, { userName: '', userId: '', ext: '', ctiId: '', voIP: '' }])
                                      }
                                    >
                                      <Plus size={11} /> 행 추가
                                    </button>
                                  </div>
                                  <table className="data-table">
                                    <thead>
                                      <tr>
                                        <th>상담사명 (User ID)</th>
                                        <th>상담사 ID (EmpID)</th>
                                        <th>내선번호</th>
                                        <th>CTI ID</th>
                                        <th>VOIP IP</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {sttManualRows.map((row, idx) => (
                                        <tr key={idx}>
                                          <td>
                                            <input
                                              className="input sm mono"
                                              value={row.userName}
                                              onChange={(e) =>
                                                setSttManualRows((prev) => prev.map((x, i) => (i === idx ? { ...x, userName: e.target.value } : x)))
                                              }
                                              placeholder="First Name / User ID"
                                            />
                                          </td>
                                          <td>
                                            <input
                                              className="input sm mono"
                                              value={row.userId}
                                              onChange={(e) =>
                                                setSttManualRows((prev) => prev.map((x, i) => (i === idx ? { ...x, userId: e.target.value } : x)))
                                              }
                                              placeholder="Employee ID"
                                            />
                                          </td>
                                          <td>
                                            <input
                                              className="input sm mono"
                                              value={row.ext}
                                              onChange={(e) =>
                                                setSttManualRows((prev) => prev.map((x, i) => (i === idx ? { ...x, ext: e.target.value } : x)))
                                              }
                                              placeholder="35018"
                                            />
                                          </td>
                                          <td>
                                            <input
                                              className="input sm mono"
                                              value={row.ctiId}
                                              onChange={(e) =>
                                                setSttManualRows((prev) => prev.map((x, i) => (i === idx ? { ...x, ctiId: e.target.value } : x)))
                                              }
                                              placeholder="75018"
                                            />
                                          </td>
                                          <td>
                                            <input
                                              className="input sm mono"
                                              value={row.voIP}
                                              onChange={(e) =>
                                                setSttManualRows((prev) => prev.map((x, i) => (i === idx ? { ...x, voIP: e.target.value } : x)))
                                              }
                                              placeholder="10.62.146.148"
                                            />
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              )}

                              {canWrite && accReadyCount > 0 && (
                                <div className="prov-input-ready-reveal" style={{ display: 'flex', justifyContent: 'flex-end' }}>
                                  <button
                                    type="button"
                                    className="btn sm primary"
                                    disabled={sttBusy}
                                    onClick={handleCreateSttAccounts}
                                  >
                                    {sttBusy ? <Loader2 size={12} className="spin" /> : <Plus size={12} />}
                                    STT 상담사 계정 생성 ({accReadyCount}명)
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                            <input
                              className="input sm"
                              style={{ width: 250 }}
                              value={sttAccSearch}
                              onChange={(e) => setSttAccSearch(e.target.value)}
                              placeholder="ID / 이름 / 내선 / CTI / 그룹 검색..."
                            />
                            {canWrite && sttSelectedUserNums.size > 0 && (
                              <SelectionActionBar
                                count={sttSelectedUserNums.size}
                                label="선택 계정 삭제"
                                busy={sttBusy}
                                onClear={() => setSttSelectedUserNums(new Set())}
                                onDelete={() => setSttAccDeleteConfirmOpen(true)}
                              />
                            )}
                          </div>
                          <div style={{ maxHeight: 460, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                            <table className="data-table">
                              <thead>
                                <tr>
                                  <th style={{ width: 34 }}>
                                    <input
                                      type="checkbox"
                                      checked={
                                        sttVisibleAccounts.length > 0 &&
                                        sttVisibleAccounts.every((a) => sttSelectedUserNums.has(a.userNum))
                                      }
                                      onChange={(e) => {
                                        const next = new Set(sttSelectedUserNums);
                                        sttVisibleAccounts.forEach((a) => {
                                          if (e.target.checked) next.add(a.userNum);
                                          else next.delete(a.userNum);
                                        });
                                        setSttSelectedUserNums(next);
                                      }}
                                    />
                                  </th>
                                  <th>상담사 ID</th>
                                  <th>상담사명</th>
                                  <th>소속 그룹</th>
                                  <th>내선</th>
                                  <th>CTI ID</th>
                                  <th>IP (userFax)</th>
                                  <th>권한</th>
                                  <th>작업</th>
                                </tr>
                              </thead>
                              <tbody>
                                {sttVisibleAccounts.map((a) => (
                                  <tr key={a.userNum}>
                                    <td>
                                      <input
                                        type="checkbox"
                                        checked={sttSelectedUserNums.has(a.userNum)}
                                        onChange={(e) => {
                                          const next = new Set(sttSelectedUserNums);
                                          if (e.target.checked) next.add(a.userNum);
                                          else next.delete(a.userNum);
                                          setSttSelectedUserNums(next);
                                        }}
                                      />
                                    </td>
                                    <td className="mono" style={{ fontWeight: 700 }}>{a.userId}</td>
                                    <td>{a.userName}</td>
                                    <td>{a.groupName || a.groupNum}</td>
                                    <td className="mono">{a.ext}</td>
                                    <td className="mono">{a.ctiId}</td>
                                    <td className="mono">{a.userFax}</td>
                                    <td style={{ fontSize: 11 }}>{a.authTypeName || a.authType}</td>
                                    <td>
                                      {canWrite && (
                                        <button
                                          type="button"
                                          className="btn xs"
                                          onClick={() => {
                                            setSttEditAccTarget(a);
                                            setSttEditAccName(a.userName);
                                            setSttEditAccExt(a.ext);
                                            setSttEditAccCti(a.ctiId);
                                            setSttEditAccVoip(a.userFax);
                                            setSttEditAccPw('');
                                          }}
                                        >
                                          <Edit3 size={11} /> 수정
                                        </button>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>

                          <PaginationBar
                            totalCount={sttFilteredAccounts.length}
                            page={sttAccSafePage}
                            totalPages={sttAccTotalPages}
                            pageSize={sttAccPageSize}
                            onPageChange={setSttAccPage}
                            onPageSizeChange={setSttAccPageSize}
                          />
                        </div>
                      )}
                    </>
                  )}

                  {sttActionRes && <ActionLogCard res={sttActionRes} />}
                </>
              )}
            </>
          )}
        </div>
      </div>

      {/* ==================== Modals ==================== */}
      {recDeleteConfirmOpen && (
        <ConfirmDeleteModal
          title="Recsee 녹취 채널 삭제 확인"
          message={`선택한 ${recSelectedExts.size}건(${Array.from(recSelectedExts)
            .map((k) => {
              const [ext, code] = k.split('|');
              return code ? `${ext}(${code})` : ext;
            })
            .join(', ')})을 삭제합니다.`}
          extra={
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, marginTop: 8, cursor: 'pointer' }}>
              <input type="checkbox" checked={recDeleteWithDual} onChange={(e) => setRecDeleteWithDual(e.target.checked)} />
              <span>이중화(_dual) 채널도 함께 삭제</span>
            </label>
          }
          busy={recBusy}
          onCancel={() => setRecDeleteConfirmOpen(false)}
          onConfirm={handleRecDeleteConfirmed}
        />
      )}

      {recEditTarget && (
        <div className="modal-backdrop" onClick={() => !recBusy && setRecEditTarget(null)}>
          <div className="modal-card" style={{ width: 460 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span style={{ fontWeight: 700 }}>Recsee 채널 수정 ({recEditTarget.extNum})</span>
              <button type="button" className="btn xs" onClick={() => setRecEditTarget(null)}><X size={12} /></button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div>
                <label className="field-label">VOIP IP</label>
                <input className="input mono" value={recEditIp} onChange={(e) => setRecEditIp(e.target.value)} />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                <input type="checkbox" checked={recEditSyncDual} onChange={(e) => setRecEditSyncDual(e.target.checked)} />
                <span>이중화(_dual) 채널도 동일 IP로 동시 수정</span>
              </label>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn sm" onClick={() => setRecEditTarget(null)}>취소</button>
              <button type="button" className="btn sm primary" disabled={recBusy} onClick={handleRecEditSave}>저장</button>
            </div>
          </div>
        </div>
      )}

      {sttChDeleteConfirmOpen && (
        <ConfirmDeleteModal
          title="Voistore STT 채널 삭제 확인"
          message={`선택한 ${sttSelectedChExts.size}개 내선(${Array.from(sttSelectedChExts).join(', ')})의 STT 채널을 삭제합니다.`}
          busy={sttBusy}
          onCancel={() => setSttChDeleteConfirmOpen(false)}
          onConfirm={handleSttDeleteChannels}
        />
      )}

      {sttEditChTarget && (
        <div className="modal-backdrop" onClick={() => !sttBusy && setSttEditChTarget(null)}>
          <div className="modal-card" style={{ width: 440 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span style={{ fontWeight: 700 }}>STT 채널 수정 (CH#{sttEditChTarget.chNum} · {sttEditChTarget.ext})</span>
              <button type="button" className="btn xs" onClick={() => setSttEditChTarget(null)}><X size={12} /></button>
            </div>
            <div className="modal-body">
              <label className="field-label">VOIP IP</label>
              <input className="input mono" value={sttEditChVoip} onChange={(e) => setSttEditChVoip(e.target.value)} />
            </div>
            <div className="modal-footer">
              <button type="button" className="btn sm" onClick={() => setSttEditChTarget(null)}>취소</button>
              <button type="button" className="btn sm primary" disabled={sttBusy} onClick={handleSttEditChannelSave}>저장</button>
            </div>
          </div>
        </div>
      )}

      {sttAccDeleteConfirmOpen && (
        <ConfirmDeleteModal
          title="Voistore STT 상담사 계정 삭제 확인"
          message={`선택한 ${sttSelectedUserNums.size}개 STT 계정을 삭제합니다.`}
          busy={sttBusy}
          onCancel={() => setSttAccDeleteConfirmOpen(false)}
          onConfirm={handleSttDeleteAccounts}
        />
      )}

      {sttEditAccTarget && (
        <div className="modal-backdrop" onClick={() => !sttBusy && setSttEditAccTarget(null)}>
          <div className="modal-card" style={{ width: 500 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span style={{ fontWeight: 700 }}>STT 계정 수정 ({sttEditAccTarget.userId})</span>
              <button type="button" className="btn xs" onClick={() => setSttEditAccTarget(null)}><X size={12} /></button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="infra-summary-grid-2" style={{ marginBottom: 0 }}>
                <div>
                  <label className="field-label">상담사명</label>
                  <input className="input" value={sttEditAccName} onChange={(e) => setSttEditAccName(e.target.value)} />
                </div>
                <div>
                  <label className="field-label">비밀번호 변경 (선택)</label>
                  <input type="password" className="input" value={sttEditAccPw} onChange={(e) => setSttEditAccPw(e.target.value)} placeholder="변경 시에만 입력" />
                </div>
              </div>
              <div className="infra-fields-3">
                <div>
                  <label className="field-label">내선번호</label>
                  <input className="input mono" value={sttEditAccExt} onChange={(e) => setSttEditAccExt(e.target.value)} />
                </div>
                <div>
                  <label className="field-label">CTI ID</label>
                  <input className="input mono" value={sttEditAccCti} onChange={(e) => setSttEditAccCti(e.target.value)} />
                </div>
                <div>
                  <label className="field-label">VOIP IP (userFax)</label>
                  <input className="input mono" value={sttEditAccVoip} onChange={(e) => setSttEditAccVoip(e.target.value)} />
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn sm" onClick={() => setSttEditAccTarget(null)}>취소</button>
              <button type="button" className="btn sm primary" disabled={sttBusy} onClick={handleSttEditAccountSave}>저장</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const SelectionActionBar: React.FC<{
  count: number;
  label: string;
  busy: boolean;
  onClear: () => void;
  onDelete: () => void;
}> = ({ count, label, busy, onClear, onDelete }) => (
  <div className="media-sel-bar">
    <span className="media-sel-count">{count}건 선택됨</span>
    <button
      type="button"
      className="media-sel-clear"
      disabled={busy}
      onClick={onClear}
      title="선택 해제"
    >
      <X size={11} /> 해제
    </button>
    <button
      type="button"
      className="media-sel-delete"
      disabled={busy}
      onClick={onDelete}
    >
      <Trash2 size={12} />
      <span>{label}</span>
    </button>
  </div>
);

const PaginationBar: React.FC<{
  totalCount: number;
  page: number;
  totalPages: number;
  pageSize: PageSizeOption;
  onPageChange: (p: number) => void;
  onPageSizeChange: (size: PageSizeOption) => void;
}> = ({ totalCount, page, totalPages, pageSize, onPageChange, onPageSizeChange }) => {
  const visiblePageNumbers = useMemo(() => {
    const start = Math.max(0, page - 2);
    const end = Math.min(totalPages - 1, start + 4);
    const adjStart = Math.max(0, end - 4);
    const nums: number[] = [];
    for (let i = adjStart; i <= end; i++) nums.push(i);
    return nums;
  }, [page, totalPages]);

  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span className="chip">
          총 {totalCount}건 {pageSize === 0 ? '(전체 보기)' : `· 페이지 ${page + 1} / ${totalPages}`}
        </span>
        <select
          className="select sm"
          style={{ width: 96 }}
          value={pageSize}
          onChange={(e) => onPageSizeChange(Number(e.target.value) as PageSizeOption)}
          aria-label="페이지당 표시 개수"
        >
          <option value={10}>10개씩</option>
          <option value={50}>50개씩</option>
          <option value={100}>100개씩</option>
          <option value={0}>전체</option>
        </select>
      </div>

      {pageSize !== 0 && totalPages > 1 && (
        <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <button type="button" className="btn sm" disabled={page <= 0} onClick={() => onPageChange(0)} title="첫 페이지">
            <ChevronsLeft size={13} />
          </button>
          <button type="button" className="btn sm" disabled={page <= 0} onClick={() => onPageChange(page - 1)}>
            <ChevronLeft size={13} /> 이전
          </button>
          {visiblePageNumbers.map((pNum) => (
            <button
              key={pNum}
              type="button"
              className={`btn sm ${pNum === page ? 'primary' : ''}`}
              onClick={() => onPageChange(pNum)}
              style={{ minWidth: 32 }}
            >
              {pNum + 1}
            </button>
          ))}
          <button type="button" className="btn sm" disabled={page + 1 >= totalPages} onClick={() => onPageChange(page + 1)}>
            다음 <ChevronRight size={13} />
          </button>
          <button type="button" className="btn sm" disabled={page + 1 >= totalPages} onClick={() => onPageChange(totalPages - 1)} title="마지막 페이지">
            <ChevronsRight size={13} />
          </button>
        </div>
      )}
    </div>
  );
};

const ActionLogCard: React.FC<{ res: MediaBatchActionResponse }> = ({ res }) => (
  <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <CheckCircle2 size={14} style={{ color: res.failedCount === 0 ? 'var(--ok)' : 'var(--warn)' }} />
      <span style={{ fontWeight: 700, fontSize: 13 }}>
        실행 결과: 성공 {res.successCount} · 건너뜀 {res.skippedCount} · 실패 {res.failedCount} ({res.elapsedSeconds}s)
      </span>
    </div>
    {res.logs?.length > 0 && (
      <pre className="mono" style={{ fontSize: 11.5, margin: 0, padding: 10, borderRadius: 6, background: 'var(--surface-alt)', maxHeight: 180, overflow: 'auto', whiteSpace: 'pre-wrap' }}>
        {res.logs.join('\n')}
      </pre>
    )}
  </div>
);

const ConfirmDeleteModal: React.FC<{
  title: string;
  message: string;
  extra?: React.ReactNode;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ title, message, extra, busy, onCancel, onConfirm }) => (
  <div className="modal-backdrop" onClick={() => !busy && onCancel()}>
    <div className="modal-card" style={{ width: 460 }} onClick={(e) => e.stopPropagation()}>
      <div className="modal-header">
        <span style={{ fontWeight: 700, color: 'var(--err)' }}>{title}</span>
        <button type="button" className="btn xs" disabled={busy} onClick={onCancel}><X size={12} /></button>
      </div>
      <div className="modal-body" style={{ fontSize: 13 }}>
        <p style={{ margin: 0 }}>{message}</p>
        {extra}
      </div>
      <div className="modal-footer">
        <button type="button" className="btn sm" disabled={busy} onClick={onCancel}>취소</button>
        <button type="button" className="btn sm danger" disabled={busy} onClick={onConfirm}>
          {busy ? <Loader2 size={12} className="spin" /> : <Trash2 size={12} />} 삭제 실행
        </button>
      </div>
    </div>
  </div>
);

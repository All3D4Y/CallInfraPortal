import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Loader2,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Server,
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
  const [showRecAdvanced, setShowRecAdvanced] = useState(false);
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

  // Recsee list / edit / delete
  const [recFilterSys, setRecFilterSys] = useState('ALL');
  const [recSearch, setRecSearch] = useState('');
  const [recPairedView, setRecPairedView] = useState(true);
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

  // STT channels create/list/edit/delete
  const [sttChView, setSttChView] = useState<'create' | 'list'>('create');
  const [sttChInputMode, setSttChInputMode] = useState<'range' | 'paste'>('range');
  const [sttExtSpec, setSttExtSpec] = useState('');
  const [sttStartIp, setSttStartIp] = useState('');
  const [sttCustomSlot, setSttCustomSlot] = useState('');
  const [sttPasteRaw, setSttPasteRaw] = useState('');
  const [sttChSearch, setSttChSearch] = useState('');
  const [sttSelectedChExts, setSttSelectedChExts] = useState<Set<string>>(new Set());
  const [sttChDeleteConfirmOpen, setSttChDeleteConfirmOpen] = useState(false);
  const [sttEditChTarget, setSttEditChTarget] = useState<SttChannelDto | null>(null);
  const [sttEditChVoip, setSttEditChVoip] = useState('');

  // STT accounts create/list/edit/delete
  const [sttAccView, setSttAccView] = useState<'create' | 'list'>('create');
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

  const handleSttCreateChannels = async () => {
    if (!canWrite || sttChParsed.pairs.length === 0) return;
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

  const handleCreateSttAccounts = async () => {
    if (!canWrite) return;
    if (!sttSelectedGroup) {
      notify('STT 소속그룹(t_group)을 선택하세요.', 'err');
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

    if (selectedPersonKeys.size > 0) {
      for (const p of genesysPersons) {
        if (!selectedPersonKeys.has(p.employeeId || p.userName)) continue;
        const key = p.employeeId || p.userName;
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

      {/* Scrollable Body */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 14 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingBottom: 24 }}>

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
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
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
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                  총 {recOverview.totalChannels}개 채널 ({recOverview.elapsedSeconds}s)
                </span>
              </div>

              {recSubMode === 'create' && (
                <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span style={{ fontWeight: 700, fontSize: 14 }}>
                        선택 시스템: <span className="mono">{selectedSysCode}</span>
                        {includeDual ? ` + ${selectedSysCode.replace(/^A/i, 'B')} (_dual 동시 등록)` : ' (메인 단독)'}
                      </span>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                        <input type="checkbox" checked={includeDual} onChange={(e) => setIncludeDual(e.target.checked)} />
                        <span>메인 + _dual 이중화 1:1 동시 등록</span>
                      </label>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <SegmentedTabs<'range' | 'paste'>
                        value={recInputMode}
                        onChange={setRecInputMode}
                        items={[
                          { value: 'range', label: '내선 범위 + 시작 IP 자동 매칭' },
                          { value: 'paste', label: '엑셀 붙여넣기 (내선 / IP)' },
                        ]}
                      />
                      <button type="button" className="btn xs" onClick={() => setShowRecAdvanced((v) => !v)}>
                        고급 옵션 {showRecAdvanced ? '접기' : '펼치기'}
                      </button>
                    </div>
                  </div>

                  {showRecAdvanced && (
                    <div className="infra-fields-4" style={{ padding: 10, borderRadius: 8, background: 'var(--surface-alt)' }}>
                      <div>
                        <label className="field-label">녹취 사용 (recordingUse)</label>
                        <select className="input" value={recUse} onChange={(e) => setRecUse(e.target.value)}>
                          <option value="Y">Y (사용)</option>
                          <option value="N">N (미사용)</option>
                        </select>
                      </div>
                      <div>
                        <label className="field-label">녹취 유형 (recordingType)</label>
                        <select className="input" value={recType} onChange={(e) => setRecType(e.target.value)}>
                          <option value="I">I (전수)</option>
                          <option value="R">R (부분/선택)</option>
                        </select>
                      </div>
                      <div>
                        <label className="field-label">녹취 방식 (recordingMethod)</label>
                        <select className="input" value={recMethod} onChange={(e) => setRecMethod(e.target.value)}>
                          <option value="T">T (RTP/IP)</option>
                          <option value="R">R</option>
                        </select>
                      </div>
                      <div>
                        <label className="field-label">화면 녹화 (screenYn)</label>
                        <select className="input" value={screenYn} onChange={(e) => setScreenYn(e.target.value)}>
                          <option value="N">N (미사용)</option>
                          <option value="Y">Y (사용)</option>
                        </select>
                      </div>
                    </div>
                  )}

                  {recInputMode === 'range' ? (
                    <div className="infra-summary-grid-2" style={{ marginBottom: 0 }}>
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
                        <label className="field-label">전화기 시작 VOIP IP (내선 순서대로 +1 자동 할당)</label>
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
                        className="input mono"
                        rows={4}
                        value={recPasteRaw}
                        onChange={(e) => {
                          setRecPasteRaw(e.target.value);
                          setRecOverlap(null);
                        }}
                        placeholder={'35018\t10.62.146.148\n35019\t10.62.146.149'}
                      />
                    </div>
                  )}

                  {recParsed.errors.length > 0 && (
                    <div style={{ color: 'var(--err)', fontSize: 12 }}>
                      {recParsed.errors.map((err, idx) => <div key={idx}>• {err}</div>)}
                    </div>
                  )}

                  {recParsed.pairs.length > 0 && (
                    <div style={{ maxHeight: 220, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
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
                                <td className="mono">{selectedSysCode}{includeDual ? ` + ${selectedSysCode.replace(/^A/i, 'B')}` : ''}</td>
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
                  )}

                  <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="btn sm"
                      disabled={recBusy || recParsed.pairs.length === 0 || recParsed.errors.length > 0}
                      onClick={handleRecOverlapCheck}
                    >
                      <Search size={12} /> 중복 · 라이선스 사전 검증 ({recParsed.pairs.length}건)
                    </button>
                    <button
                      type="button"
                      className="btn sm primary"
                      disabled={!canWrite || recBusy || recParsed.pairs.length === 0 || recParsed.errors.length > 0}
                      onClick={handleRecCreate}
                    >
                      {recBusy ? <Loader2 size={12} className="spin" /> : <Plus size={12} />}
                      Recsee 채널 등록 실행 ({recParsed.pairs.length}쌍)
                    </button>
                  </div>
                </div>
              )}

              {recSubMode === 'list' && (
                <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <select
                        className="input"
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
                        className="input"
                        style={{ width: 220 }}
                        value={recSearch}
                        onChange={(e) => setRecSearch(e.target.value)}
                        placeholder="내선 / VOIP IP / CH 검색..."
                      />
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={recPairedView}
                          onChange={(e) => setRecPairedView(e.target.checked)}
                        />
                        <span>메인 + _dual 페어 묶어 보기</span>
                      </label>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      {canWrite && (
                        <button
                          type="button"
                          className="btn sm danger"
                          disabled={recSelectedExts.size === 0 || recBusy}
                          onClick={() => setRecDeleteConfirmOpen(true)}
                        >
                          <Trash2 size={12} /> 선택 채널 삭제 ({recSelectedExts.size})
                        </button>
                      )}
                    </div>
                  </div>

                  <div style={{ maxHeight: 460, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                    {recPairedView ? (
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th style={{ width: 34 }}>
                              <input
                                type="checkbox"
                                checked={
                                  recFilteredPairs.length > 0 &&
                                  recFilteredPairs.every((p) =>
                                    recSelectedExts.has(`${p.extNum}|${p.main?.sysCode || p.dual?.sysCode || ''}`)
                                  )
                                }
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setRecSelectedExts(
                                      new Set(
                                        recFilteredPairs.map(
                                          (p) => `${p.extNum}|${p.main?.sysCode || p.dual?.sysCode || ''}`
                                        )
                                      )
                                    );
                                  } else {
                                    setRecSelectedExts(new Set());
                                  }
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
                          {recFilteredPairs.slice(0, 300).map((p) => {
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
                          {recFilteredFlat.slice(0, 400).map((c) => (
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
              {/* License & Free Slot Banner */}
              <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Radio size={15} style={{ color: 'var(--oxe)' }} />
                    <span style={{ fontWeight: 700, fontSize: 13 }}>
                      Recorder {sttOverview.defaultRecId} 채널 라이선스: 사용{' '}
                      <strong>{sttOverview.licenses[0]?.usedCount ?? sttOverview.channels.length}</strong> / {sttOverview.normalLimit}
                    </span>
                    <span className={`pill ${sttOverview.availableCount > 0 ? 'ok' : 'err'}`}>
                      <span className="dot" />
                      잔여 {sttOverview.availableCount} 채널
                    </span>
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
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 11.5 }}>
                  <span style={{ color: 'var(--muted)' }}>1~{sttOverview.normalLimit} 빈 채널 슬롯:</span>
                  {sttOverview.freeSlots.length === 0 ? (
                    <span style={{ color: 'var(--err)' }}>빈 슬롯 없음</span>
                  ) : (
                    sttOverview.freeSlots.slice(0, 15).map((slot) => (
                      <button
                        key={slot}
                        type="button"
                        className="btn xs"
                        onClick={() => {
                          setSttSubMode('channels');
                          setSttChView('create');
                          setSttCustomSlot(String(slot));
                        }}
                        title={`슬롯 #${slot} 선택`}
                      >
                        #{slot}
                      </button>
                    ))
                  )}
                </div>
              </div>

              {/* ---------- STT SUBMODE 1: CHANNELS ---------- */}
              {sttSubMode === 'channels' && (
                <>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <SegmentedTabs<'create' | 'list'>
                      value={sttChView}
                      onChange={setSttChView}
                      items={[
                        { value: 'create', label: 'STT 채널 등록 (빈 슬롯 자동 배정)' },
                        { value: 'list', label: `등록된 STT 채널 목록 (${sttOverview.channels.length})` },
                      ]}
                    />
                  </div>

                  {sttChView === 'create' ? (
                    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                        <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                          Recorder={sttOverview.defaultRecId}, Trigger={sttOverview.defaultTrigger}, ExtIP={sttOverview.defaultExtIp} 기본 적용
                        </span>
                        <SegmentedTabs<'range' | 'paste'>
                          value={sttChInputMode}
                          onChange={setSttChInputMode}
                          items={[
                            { value: 'range', label: '내선 범위 + 시작 IP' },
                            { value: 'paste', label: '엑셀 붙여넣기' },
                          ]}
                        />
                      </div>

                      {sttChInputMode === 'range' ? (
                        <div className="infra-fields-3">
                          <div>
                            <label className="field-label">내선번호 (예: 35018~35020)</label>
                            <input className="input mono" value={sttExtSpec} onChange={(e) => setSttExtSpec(e.target.value)} placeholder="35018" />
                          </div>
                          <div>
                            <label className="field-label">시작 VOIP IP</label>
                            <input className="input mono" value={sttStartIp} onChange={(e) => setSttStartIp(e.target.value)} placeholder="10.62.146.148" />
                          </div>
                          <div>
                            <label className="field-label">지정 채널 번호 (단건일 때만, 비우면 자동 배정)</label>
                            <input
                              className="input mono"
                              value={sttCustomSlot}
                              onChange={(e) => setSttCustomSlot(e.target.value)}
                              placeholder={sttOverview.freeSlots[0] ? `자동 (#${sttOverview.freeSlots[0]})` : '자동'}
                            />
                          </div>
                        </div>
                      ) : (
                        <textarea
                          className="input mono"
                          rows={4}
                          value={sttPasteRaw}
                          onChange={(e) => setSttPasteRaw(e.target.value)}
                          placeholder={'35018\t10.62.146.148'}
                        />
                      )}

                      {sttChParsed.errors.length > 0 && (
                        <div style={{ color: 'var(--err)', fontSize: 12 }}>
                          {sttChParsed.errors.map((e, i) => <div key={i}>• {e}</div>)}
                        </div>
                      )}

                      {sttChPreviewSlots.length > 0 && (
                        <div style={{ maxHeight: 200, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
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
                      )}

                      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className="btn sm primary"
                          disabled={!canWrite || sttBusy || sttChParsed.pairs.length === 0 || sttChParsed.errors.length > 0}
                          onClick={handleSttCreateChannels}
                        >
                          {sttBusy ? <Loader2 size={12} className="spin" /> : <Plus size={12} />}
                          STT 채널 등록 실행 ({sttChParsed.pairs.length}건)
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <input
                          className="input"
                          style={{ width: 240 }}
                          value={sttChSearch}
                          onChange={(e) => setSttChSearch(e.target.value)}
                          placeholder="내선 / IP / 채널번호 검색..."
                        />
                        {canWrite && (
                          <button
                            type="button"
                            className="btn sm danger"
                            disabled={sttSelectedChExts.size === 0 || sttBusy}
                            onClick={() => setSttChDeleteConfirmOpen(true)}
                          >
                            <Trash2 size={12} /> 선택 채널 삭제 ({sttSelectedChExts.size})
                          </button>
                        )}
                      </div>
                      <div style={{ maxHeight: 420, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th style={{ width: 34 }}>
                                <input
                                  type="checkbox"
                                  checked={sttFilteredChannels.length > 0 && sttFilteredChannels.every((c) => sttSelectedChExts.has(c.ext))}
                                  onChange={(e) => {
                                    if (e.target.checked) setSttSelectedChExts(new Set(sttFilteredChannels.map((c) => c.ext)));
                                    else setSttSelectedChExts(new Set());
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
                            {sttFilteredChannels.map((c) => (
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
                    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div className="infra-fields-3">
                        <div>
                          <label className="field-label">
                            소속 그룹 (t_group · 필수) <span style={{ color: 'var(--warn)' }}>*STT 엔진 라우팅 결정</span>
                          </label>
                          <select
                            className="input"
                            value={sttSelectedGroup}
                            onChange={(e) => setSttSelectedGroup(e.target.value)}
                          >
                            <option value="">-- 소속 그룹 선택 --</option>
                            {sttOverview.groups.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.pathLabel} (ID: {g.id})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="field-label">권한 그룹 (authType)</label>
                          <select
                            className="input"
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
                          <input className="input mono" readOnly value={sttOverview.defaultUserPw || 'ucess1!'} />
                        </div>
                      </div>

                      {/* Optional Import from Genesys Person */}
                      <div style={{ padding: 10, borderRadius: 8, background: 'var(--surface-alt)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <Users size={14} style={{ color: 'var(--primary)' }} />
                          <span style={{ fontWeight: 700, fontSize: 12.5 }}>Genesys 센터 상담사 정보에서 자동 불러오기</span>
                          <select
                            className="input"
                            style={{ width: 220 }}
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
                          {genesysPersons.length > 0 && (
                            <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                              체크 시 User ID=상담사명, EmpID=상담사ID, AgentLogin=CTI ID 자동 매핑됨
                            </span>
                          )}
                        </div>

                        {genesysPersons.length > 0 && (
                          <div style={{ maxHeight: 240, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--surface)' }}>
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
                                          className="input mono"
                                          style={{ height: 26, fontSize: 11.5 }}
                                          value={personExtMap[key] || ''}
                                          onChange={(e) => setPersonExtMap((m) => ({ ...m, [key]: e.target.value }))}
                                          placeholder="예: 35018"
                                        />
                                      </td>
                                      <td>
                                        <input
                                          className="input mono"
                                          style={{ height: 26, fontSize: 11.5 }}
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

                      {/* Manual direct rows when no Genesys checkboxes selected */}
                      {selectedPersonKeys.size === 0 && (
                        <div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                            <span style={{ fontSize: 12, fontWeight: 600 }}>직접 입력 (Genesys 미선택 시)</span>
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
                                      className="input mono"
                                      value={row.userName}
                                      onChange={(e) =>
                                        setSttManualRows((prev) => prev.map((x, i) => (i === idx ? { ...x, userName: e.target.value } : x)))
                                      }
                                      placeholder="First Name / User ID"
                                    />
                                  </td>
                                  <td>
                                    <input
                                      className="input mono"
                                      value={row.userId}
                                      onChange={(e) =>
                                        setSttManualRows((prev) => prev.map((x, i) => (i === idx ? { ...x, userId: e.target.value } : x)))
                                      }
                                      placeholder="Employee ID"
                                    />
                                  </td>
                                  <td>
                                    <input
                                      className="input mono"
                                      value={row.ext}
                                      onChange={(e) =>
                                        setSttManualRows((prev) => prev.map((x, i) => (i === idx ? { ...x, ext: e.target.value } : x)))
                                      }
                                      placeholder="35018"
                                    />
                                  </td>
                                  <td>
                                    <input
                                      className="input mono"
                                      value={row.ctiId}
                                      onChange={(e) =>
                                        setSttManualRows((prev) => prev.map((x, i) => (i === idx ? { ...x, ctiId: e.target.value } : x)))
                                      }
                                      placeholder="75018"
                                    />
                                  </td>
                                  <td>
                                    <input
                                      className="input mono"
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

                      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className="btn sm primary"
                          disabled={!canWrite || sttBusy || !sttSelectedGroup}
                          onClick={handleCreateSttAccounts}
                        >
                          {sttBusy ? <Loader2 size={12} className="spin" /> : <Plus size={12} />}
                          STT 상담사 계정 생성 ({selectedPersonKeys.size > 0 ? `${selectedPersonKeys.size}명 선택` : '입력 행'})
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <input
                          className="input"
                          style={{ width: 250 }}
                          value={sttAccSearch}
                          onChange={(e) => setSttAccSearch(e.target.value)}
                          placeholder="ID / 이름 / 내선 / CTI / 그룹 검색..."
                        />
                        {canWrite && (
                          <button
                            type="button"
                            className="btn sm danger"
                            disabled={sttSelectedUserNums.size === 0 || sttBusy}
                            onClick={() => setSttAccDeleteConfirmOpen(true)}
                          >
                            <Trash2 size={12} /> 선택 계정 삭제 ({sttSelectedUserNums.size})
                          </button>
                        )}
                      </div>
                      <div style={{ maxHeight: 420, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th style={{ width: 34 }}>
                                <input
                                  type="checkbox"
                                  checked={sttFilteredAccounts.length > 0 && sttFilteredAccounts.every((a) => sttSelectedUserNums.has(a.userNum))}
                                  onChange={(e) => {
                                    if (e.target.checked) setSttSelectedUserNums(new Set(sttFilteredAccounts.map((a) => a.userNum)));
                                    else setSttSelectedUserNums(new Set());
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
                            {sttFilteredAccounts.slice(0, 300).map((a) => (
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

const ActionLogCard: React.FC<{ res: MediaBatchActionResponse }> = ({ res }) => (
  <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <CheckCircle2 size={14} style={{ color: res.failedCount === 0 ? 'var(--ok)' : 'var(--warn)' }} />
        <span style={{ fontWeight: 700, fontSize: 13 }}>
          실행 결과: 성공 {res.successCount} · 건너뜀 {res.skippedCount} · 실패 {res.failedCount} ({res.elapsedSeconds}s)
        </span>
      </div>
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

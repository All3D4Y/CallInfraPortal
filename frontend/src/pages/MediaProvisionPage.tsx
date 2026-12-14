import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronsLeft,
  ChevronsRight,
  Edit3,
  ExternalLink,
  Headphones,
  Loader2,
  Plus,
  Radio,
  RefreshCw,
  Server,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useBackgroundTasks } from '../context/BackgroundTaskContext';
import {
  RecseeCreateModal,
  SttAccountCreateModal,
  SttChannelCreateModal,
} from '../components/media/MediaCreateModals';
import {
  ActiveFilterChip,
  ActiveFilterChipsBar,
  buildSttGroupHierarchy,
  pickSingleCreateGroupFromFilter,
  RecseeChannelFilterPopover,
  SttGroupFilterPopover,
  summarizeSelectedGroupChips,
} from '../components/media/MediaFilterControls';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { UnusedIdleBadge } from '../components/UnusedIdleBadge';
import { useToast } from '../components/Toast';
import {
  applySetSelectionChanges,
  useCheckboxRangeSelect,
} from '../hooks/useCheckboxRangeSelect';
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
  UnusedResourceItemDto,
} from '../types/portal';
import {
  buildExtIpPairsFromSpec,
  ExtIpPair,
  isValidIpv4,
  parsePastedExtIpLines,
} from '../utils/mediaSpec';
import { openExternalUrl } from '../utils/externalLinks';

interface Props {
  customers: CustomerDto[];
  canWrite?: boolean;
  canUnusedRead?: boolean;
  isVisible?: boolean;
  onOpenInfraSettings?: () => void;
}

type MediaTopTab = 'recsee' | 'stt';
type SttSubMode = 'channels' | 'accounts';
type RecPairStatusFilter = 'ALL' | 'PAIRED' | 'SINGLE';
type RecSortKey = 'ext' | 'ip' | 'idle';
type SortDir = 'asc' | 'desc';
type PageSizeOption = 10 | 50 | 100 | 0; // 0 = 전체

function compareExtNum(a: string, b: string): number {
  const sa = (a || '').trim();
  const sb = (b || '').trim();
  if (/^\d+$/.test(sa) && /^\d+$/.test(sb)) {
    const diff = Number(sa) - Number(sb);
    if (diff !== 0) return diff;
  }
  return sa.localeCompare(sb, undefined, { numeric: true, sensitivity: 'base' });
}

function ipv4ToNumber(ip: string): number | null {
  const parts = (ip || '').trim().split('.');
  if (parts.length !== 4) return null;
  let acc = 0;
  for (let i = 0; i < 4; i++) {
    if (!/^\d{1,3}$/.test(parts[i])) return null;
    const n = Number(parts[i]);
    if (n < 0 || n > 255) return null;
    acc = acc * 256 + n;
  }
  return acc;
}

function compareIpv4(a: string, b: string): number {
  const na = ipv4ToNumber(a);
  const nb = ipv4ToNumber(b);
  if (na !== null && nb !== null) return na - nb;
  if (na !== null) return -1;
  if (nb !== null) return 1;
  return (a || '').localeCompare(b || '');
}

function compareIdleInfo(
  a: UnusedResourceItemDto | undefined,
  b: UnusedResourceItemDto | undefined,
  dir: SortDir
): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  const diff = (a.idleDays ?? 0) - (b.idleDays ?? 0);
  if (diff !== 0) return dir === 'asc' ? diff : -diff;
  const capDiff = (a.overCap ? 1 : 0) - (b.overCap ? 1 : 0);
  if (capDiff !== 0) return dir === 'asc' ? capDiff : -capDiff;
  return 0;
}

export const MediaProvisionPage: React.FC<Props> = ({
  customers,
  canWrite = false,
  canUnusedRead = false,
  isVisible = true,
  onOpenInfraSettings,
}) => {
  const { notify } = useToast();
  const { enqueueTask, subscribeCategoryDone } = useBackgroundTasks();
  const [topTab, setTopTab] = useState<MediaTopTab>('recsee');
  const [recIdleByExt, setRecIdleByExt] = useState<Record<string, UnusedResourceItemDto>>({});
  const [mediaLinks, setMediaLinks] = useState<{ recseeUrl: string; tovPlusUrl: string }>({
    recseeUrl: '',
    tovPlusUrl: '',
  });

  // ==================== Recsee State ====================
  const [recOverview, setRecOverview] = useState<RecseeOverviewResponse | null>(null);
  const [recLoading, setRecLoading] = useState(false);
  const [recCreateOpen, setRecCreateOpen] = useState(false);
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

  // Recsee filter / list / edit / delete + pagination
  const [recSelectedSysCodes, setRecSelectedSysCodes] = useState<Set<string>>(new Set());
  const [recPairStatus, setRecPairStatus] = useState<RecPairStatusFilter>('ALL');
  const [recSearch, setRecSearch] = useState('');
  const [recPairedView, setRecPairedView] = useState(true);
  const [recListDetailOpen, setRecListDetailOpen] = useState(false);
  const [recSortKey, setRecSortKey] = useState<RecSortKey | null>(null);
  const [recSortDir, setRecSortDir] = useState<SortDir>('asc');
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

  // STT channels create modal / list / edit / delete + pagination
  const [sttChCreateOpen, setSttChCreateOpen] = useState(false);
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

  // STT accounts filter / create modal / list / edit / delete + pagination
  const [sttAccCreateOpen, setSttAccCreateOpen] = useState(false);
  const [sttFilterGroupIds, setSttFilterGroupIds] = useState<Set<string>>(new Set());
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
    if (!mediaLinks.recseeUrl && !mediaLinks.tovPlusUrl) {
      api.getMediaLinks().then(setMediaLinks).catch(() => {});
    }
    if (topTab === 'recsee' && !recOverview && !recLoading) {
      loadRecsee();
    } else if (topTab === 'stt' && !sttOverview && !sttLoading) {
      loadStt();
    }
  }, [isVisible, topTab, recOverview, sttOverview, recLoading, sttLoading, loadRecsee, loadStt, mediaLinks.recseeUrl, mediaLinks.tovPlusUrl]);

  useEffect(() => {
    return subscribeCategoryDone('recsee', () => {
      void loadRecsee();
    });
  }, [subscribeCategoryDone, loadRecsee]);

  useEffect(() => {
    if (!canUnusedRead || !recOverview) {
      setRecIdleByExt({});
      return;
    }
    const exts = Array.from(new Set((recOverview.channels || []).map((c) => c.extNum).filter(Boolean)));
    if (exts.length === 0) return;
    api
      .lookupUnusedMap({ extNums: exts })
      .then((res) => setRecIdleByExt(res.byExt || {}))
      .catch(() => {});
  }, [canUnusedRead, recOverview]);

  // ==================== Recsee Computations ====================
  const recParsed = useMemo<{ pairs: ExtIpPair[]; errors: string[] }>(() => {
    if (recInputMode === 'paste') {
      return recPasteRaw.trim() ? parsePastedExtIpLines(recPasteRaw) : { pairs: [], errors: [] };
    }
    return recExtSpec.trim() || recStartIp.trim()
      ? buildExtIpPairsFromSpec(recExtSpec, recStartIp)
      : { pairs: [], errors: [] };
  }, [recInputMode, recExtSpec, recStartIp, recPasteRaw]);

  const recReady = recParsed.pairs.length > 0 && recParsed.errors.length === 0;

  const recAllowedDualCodes = useMemo(() => {
    const duals = new Set<string>();
    (recOverview?.systems || []).forEach((s) => {
      if (recSelectedSysCodes.has(s.mainCode)) {
        duals.add(s.dualCode || s.mainCode.replace(/^A/i, 'B'));
      }
    });
    return duals;
  }, [recOverview, recSelectedSysCodes]);

  const toggleRecSort = (key: RecSortKey) => {
    if (recSortKey !== key) {
      setRecSortKey(key);
      setRecSortDir(key === 'idle' ? 'desc' : 'asc');
      return;
    }
    const defaultDir: SortDir = key === 'idle' ? 'desc' : 'asc';
    if (recSortDir === defaultDir) {
      setRecSortDir(defaultDir === 'asc' ? 'desc' : 'asc');
    } else {
      setRecSortKey(null);
    }
  };

  const renderRecSortIcon = (key: RecSortKey) => {
    if (recSortKey !== key) {
      return <ArrowUpDown size={11} style={{ opacity: 0.45 }} />;
    }
    return recSortDir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />;
  };

  const openRecEditModal = (ch: RecseeChannelDto, syncDualDefault: boolean) => {
    if (!canWrite) return;
    setRecEditTarget(ch);
    setRecEditIp(ch.chIp);
    setRecEditSyncDual(syncDualDefault);
  };

  const recFilteredPairs = useMemo(() => {
    const list = recOverview?.pairedChannels || [];
    const q = recSearch.trim().toLowerCase();
    const filtered = list.filter((p) => {
      if (recSelectedSysCodes.size > 0) {
        const mCode = p.main?.sysCode || '';
        const dCode = p.dual?.sysCode || '';
        if (!recSelectedSysCodes.has(mCode) && !recAllowedDualCodes.has(dCode)) {
          return false;
        }
      }
      if (recPairStatus === 'PAIRED' && !p.paired) return false;
      if (recPairStatus === 'SINGLE' && p.paired) return false;
      if (!q) return true;
      return (
        p.extNum.toLowerCase().includes(q) ||
        p.chIp.toLowerCase().includes(q) ||
        (p.main?.sysName || '').toLowerCase().includes(q) ||
        (p.dual?.sysName || '').toLowerCase().includes(q) ||
        (p.main?.chNum || '').toLowerCase().includes(q) ||
        (p.dual?.chNum || '').toLowerCase().includes(q)
      );
    });
    if (!recSortKey) return filtered;
    const mul = recSortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (recSortKey === 'ext') return compareExtNum(a.extNum, b.extNum) * mul;
      if (recSortKey === 'ip') {
        const cmp = compareIpv4(a.chIp, b.chIp) * mul;
        return cmp !== 0 ? cmp : compareExtNum(a.extNum, b.extNum);
      }
      const idleCmp = compareIdleInfo(recIdleByExt[a.extNum], recIdleByExt[b.extNum], recSortDir);
      return idleCmp !== 0 ? idleCmp : compareExtNum(a.extNum, b.extNum);
    });
  }, [recOverview, recSelectedSysCodes, recAllowedDualCodes, recPairStatus, recSearch, recSortKey, recSortDir, recIdleByExt]);

  const recFilteredFlat = useMemo(() => {
    const list = recOverview?.channels || [];
    const q = recSearch.trim().toLowerCase();
    const filtered = list.filter((c) => {
      if (recSelectedSysCodes.size > 0) {
        if (!recSelectedSysCodes.has(c.sysCode) && !recAllowedDualCodes.has(c.sysCode)) {
          return false;
        }
      }
      if (!q) return true;
      return (
        c.extNum.toLowerCase().includes(q) ||
        c.chIp.toLowerCase().includes(q) ||
        c.sysName.toLowerCase().includes(q) ||
        c.chNum.toLowerCase().includes(q)
      );
    });
    if (!recSortKey) return filtered;
    const mul = recSortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (recSortKey === 'ext') return compareExtNum(a.extNum, b.extNum) * mul;
      if (recSortKey === 'ip') {
        const cmp = compareIpv4(a.chIp, b.chIp) * mul;
        return cmp !== 0 ? cmp : compareExtNum(a.extNum, b.extNum);
      }
      const idleCmp = compareIdleInfo(recIdleByExt[a.extNum], recIdleByExt[b.extNum], recSortDir);
      return idleCmp !== 0 ? idleCmp : compareExtNum(a.extNum, b.extNum);
    });
  }, [recOverview, recSelectedSysCodes, recAllowedDualCodes, recSearch, recSortKey, recSortDir, recIdleByExt]);

  const recListTotalCount = recPairedView ? recFilteredPairs.length : recFilteredFlat.length;
  const recTotalPages = recPageSize === 0 ? 1 : Math.max(1, Math.ceil(recListTotalCount / recPageSize));
  const recSafePage = Math.min(recPage, recTotalPages - 1);

  const recVisiblePairs = useMemo(() => {
    if (recPageSize === 0) return recFilteredPairs;
    const start = recSafePage * recPageSize;
    return recFilteredPairs.slice(start, start + recPageSize);
  }, [recFilteredPairs, recPageSize, recSafePage]);

  const recVisiblePairKeys = useMemo(
    () => recVisiblePairs.map((p) => `${p.extNum}|${p.main?.sysCode || p.dual?.sysCode || ''}`),
    [recVisiblePairs]
  );
  const recRangeSel = useCheckboxRangeSelect<string>({
    orderedKeys: recVisiblePairKeys,
    isSelected: (k) => recSelectedExts.has(k),
    applyChanges: (changes) => applySetSelectionChanges(setRecSelectedExts, changes),
  });

  const recVisibleFlat = useMemo(() => {
    if (recPageSize === 0) return recFilteredFlat;
    const start = recSafePage * recPageSize;
    return recFilteredFlat.slice(start, start + recPageSize);
  }, [recFilteredFlat, recPageSize, recSafePage]);

  useEffect(() => {
    setRecPage(0);
  }, [recSelectedSysCodes, recPairStatus, recSearch, recPairedView, recPageSize, recSortKey, recSortDir]);

  const recActiveChips = useMemo<ActiveFilterChip[]>(() => {
    const chips: ActiveFilterChip[] = [];
    (recOverview?.systems || []).forEach((s) => {
      if (recSelectedSysCodes.has(s.mainCode)) {
        chips.push({
          key: `sys-${s.mainCode}`,
          label: `채널: ${s.mainName}`,
          onRemove: () => {
            setRecSelectedSysCodes((prev) => {
              const next = new Set(prev);
              next.delete(s.mainCode);
              return next;
            });
          },
        });
      }
    });
    if (recPairStatus === 'PAIRED') {
      chips.push({
        key: 'status-paired',
        label: '상태: 페어 정상',
        onRemove: () => setRecPairStatus('ALL'),
      });
    } else if (recPairStatus === 'SINGLE') {
      chips.push({
        key: 'status-single',
        label: '상태: 단독 (_dual 누락)',
        onRemove: () => setRecPairStatus('ALL'),
      });
    }
    return chips;
  }, [recOverview, recSelectedSysCodes, recPairStatus]);

  const toggleRecSystemCard = (mainCode: string) => {
    setRecSelectedSysCodes((prev) => {
      const next = new Set(prev);
      if (next.has(mainCode)) next.delete(mainCode);
      else next.add(mainCode);
      return next;
    });
  };

  const openRecCreatePopup = () => {
    if (recSelectedSysCodes.size === 1) {
      const only = Array.from(recSelectedSysCodes)[0];
      if (recOverview?.systems?.some((s) => s.mainCode === only)) {
        setSelectedSysCode(only);
      }
    } else if (!selectedSysCode && recOverview?.systems?.length) {
      const rec = recOverview.systems.find((s) => s.recommended) || recOverview.systems[0];
      setSelectedSysCode(rec.mainCode);
    }
    setRecOverlap(null);
    setRecCreateOpen(true);
  };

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

    const pairsSnapshot = recParsed.pairs.map((p) => ({ ext: p.ext, ip: p.ip }));
    const sysCodeSnapshot = selectedSysCode;
    const sysNameSnapshot =
      recOverview?.systems?.find((s) => s.mainCode === sysCodeSnapshot)?.mainName || sysCodeSnapshot;
    const includeDualSnapshot = includeDual;
    const recUseSnapshot = recUse;
    const recTypeSnapshot = recType;
    const recMethodSnapshot = recMethod;
    const screenYnSnapshot = screenYn;

    setRecCreateOpen(false);
    setRecExtSpec('');
    setRecStartIp('');
    setRecPasteRaw('');
    setRecOverlap(null);
    setRecActionRes(null);

    notify(`백그라운드 작업 추가: 녹취 채널 등록 ${pairsSnapshot.length}건`, 'info');

    enqueueTask({
      category: 'recsee',
      title: `녹취 채널 등록 (${pairsSnapshot.length}건 · ${sysNameSnapshot})`,
      activePrefix: '녹취 채널',
      activeVerb: '등록 중...',
      items: pairsSnapshot.map((p, idx) => ({
        id: `rec-create-${idx}-${p.ext}`,
        label: `${p.ext} / ${p.ip}`,
        subLabel: includeDualSnapshot ? `${sysNameSnapshot} + _dual` : sysNameSnapshot,
        payload: p,
      })),
      runItem: async (pair) => {
        const res = await api.createRecseeChannels({
          systemCode: sysCodeSnapshot,
          includeDual: includeDualSnapshot,
          recordingUse: recUseSnapshot,
          recordingType: recTypeSnapshot,
          recordingMethod: recMethodSnapshot,
          screenYn: screenYnSnapshot,
          items: [{ extNum: pair.ext, chIp: pair.ip }],
        });
        const row = res.results?.[0];
        if (res.failedCount > 0 || row?.status === 'FAILED') {
          return {
            status: 'failed',
            resultLabel: '등록 실패',
            detail: row?.detail || res.logs?.[res.logs.length - 1] || '등록 실패',
          };
        }
        if (res.skippedCount > 0 || row?.status === 'SKIPPED') {
          return {
            status: 'skipped',
            resultLabel: '건너뜀',
            detail: row?.detail || '중복 또는 사전검증 거부',
          };
        }
        return {
          status: 'success',
          resultLabel: '등록 완료',
          detail: row?.detail || '',
        };
      },
      onComplete: (summary) => {
        notify(
          `녹취 채널 등록 완료: 성공 ${summary.successCount}건 / 건너뜀 ${summary.skippedCount}건 / 실패 ${summary.failedCount}건`,
          summary.failedCount === 0 ? 'ok' : 'warn'
        );
      },
    });
  };

  const handleRecDeleteConfirmed = async () => {
    if (!canWrite || recSelectedExts.size === 0) return;

    const withDualSnapshot = recDeleteWithDual;
    const targetsSnapshot = Array.from(recSelectedExts).map((selKey) => {
      const pair = recOverview?.pairedChannels?.find(
        (p) => `${p.extNum}|${p.main?.sysCode || p.dual?.sysCode || ''}` === selKey
      );
      const primary = pair?.main || pair?.dual;
      return {
        extNum: pair?.extNum || selKey.split('|')[0],
        chIp: pair?.chIp || primary?.chIp || '',
        sysCode: primary?.sysCode,
        sysName: primary?.sysName,
        chNum: primary?.chNum,
        includeDual: withDualSnapshot,
      };
    });

    setRecDeleteConfirmOpen(false);
    setRecSelectedExts(new Set());
    setRecActionRes(null);

    notify(`백그라운드 작업 추가: 녹취 채널 삭제 ${targetsSnapshot.length}건`, 'info');

    enqueueTask({
      category: 'recsee',
      title: `녹취 채널 삭제 (${targetsSnapshot.length}건)`,
      activePrefix: '녹취 채널',
      activeVerb: '삭제 중...',
      items: targetsSnapshot.map((t, idx) => ({
        id: `rec-del-${idx}-${t.extNum}-${t.chNum || ''}`,
        label: t.chIp ? `${t.extNum} / ${t.chIp}` : t.extNum,
        subLabel: t.sysName ? (t.includeDual ? `${t.sysName} + _dual` : t.sysName) : undefined,
        payload: t,
      })),
      runItem: async (target) => {
        const res = await api.deleteRecseeChannels({
          items: [
            {
              extNum: target.extNum,
              sysCode: target.sysCode,
              sysName: target.sysName,
              chNum: target.chNum,
              includeDual: target.includeDual,
            },
          ],
        });
        const failedRows = (res.results || []).filter((r) => r.status === 'FAILED');
        const deletedRows = (res.results || []).filter((r) => r.status === 'DELETED');
        if (failedRows.length > 0 && deletedRows.length === 0) {
          return {
            status: 'failed',
            resultLabel: '삭제 실패',
            detail: failedRows.map((r) => `${r.subTarget}: ${r.detail}`).join(' / '),
          };
        }
        if (failedRows.length > 0) {
          return {
            status: 'failed',
            resultLabel: '부분 실패',
            detail: `삭제 ${deletedRows.length}건, 실패: ${failedRows.map((r) => `${r.subTarget} (${r.detail})`).join(', ')}`,
          };
        }
        if (deletedRows.length > 0) {
          return {
            status: 'success',
            resultLabel: '삭제 완료',
            detail: deletedRows.map((r) => r.subTarget).join(' + '),
          };
        }
        return {
          status: 'skipped',
          resultLabel: '건너뜀',
          detail: 'Recsee에 존재하지 않음',
        };
      },
      onComplete: (summary) => {
        notify(
          `녹취 채널 삭제 완료: 성공 ${summary.successCount}건${summary.skippedCount > 0 ? ` / 건너뜀 ${summary.skippedCount}건` : ''}${summary.failedCount > 0 ? ` / 실패 ${summary.failedCount}건` : ''}`,
          summary.failedCount === 0 ? 'ok' : 'warn'
        );
      },
    });
  };

  const handleRecRepairDual = async (extNum: string, chIp: string, sysCode: string) => {
    if (!canWrite || !sysCode) return;
    setRecActionRes(null);
    const recUseSnapshot = recUse;
    const recTypeSnapshot = recType;
    const recMethodSnapshot = recMethod;
    const screenYnSnapshot = screenYn;

    enqueueTask({
      category: 'recsee',
      title: `녹취 _dual 보완 (${extNum})`,
      activePrefix: '녹취 _dual',
      activeVerb: '보완 등록 중...',
      items: [
        {
          id: `rec-repair-${extNum}`,
          label: `${extNum} / ${chIp}`,
          subLabel: sysCode,
          payload: { extNum, chIp, sysCode },
        },
      ],
      runItem: async (p) => {
        const res = await api.createRecseeChannels({
          systemCode: p.sysCode,
          includeDual: true,
          recordingUse: recUseSnapshot,
          recordingType: recTypeSnapshot,
          recordingMethod: recMethodSnapshot,
          screenYn: screenYnSnapshot,
          items: [{ extNum: p.extNum, chIp: p.chIp }],
        });
        const row = res.results?.[0];
        if (res.failedCount > 0 || row?.status === 'FAILED') {
          return { status: 'failed', resultLabel: '보완 실패', detail: row?.detail || '보완 실패' };
        }
        if (res.skippedCount > 0 || row?.status === 'SKIPPED') {
          return { status: 'skipped', resultLabel: '건너뜀', detail: row?.detail || '' };
        }
        return { status: 'success', resultLabel: '보완 완료', detail: row?.detail || '' };
      },
      onComplete: (summary) => {
        notify(
          `${extNum} _dual 보완: 성공 ${summary.successCount} / 실패 ${summary.failedCount}`,
          summary.failedCount === 0 ? 'ok' : 'warn'
        );
      },
    });
  };

  const handleRecEditSave = async () => {
    if (!canWrite || !recEditTarget || !isValidIpv4(recEditIp)) {
      notify('올바른 IPv4 주소를 입력하세요.', 'err');
      return;
    }
    const targetSnapshot = recEditTarget;
    const newIpSnapshot = recEditIp.trim();
    const syncDualSnapshot = recEditSyncDual;

    setRecEditTarget(null);
    setRecActionRes(null);

    enqueueTask({
      category: 'recsee',
      title: `녹취 채널 수정 (${targetSnapshot.extNum})`,
      activePrefix: '녹취 채널',
      activeVerb: '수정 중...',
      items: [
        {
          id: `rec-edit-${targetSnapshot.extNum}-${targetSnapshot.chNum}`,
          label: `${targetSnapshot.extNum} / ${newIpSnapshot}`,
          subLabel: syncDualSnapshot ? `${targetSnapshot.sysName} + _dual` : targetSnapshot.sysName,
          payload: { targetSnapshot, newIpSnapshot, syncDualSnapshot },
        },
      ],
      runItem: async ({ targetSnapshot: t, newIpSnapshot: ip, syncDualSnapshot: syncDual }) => {
        const res = await api.modifyRecseeChannel({
          systemCode: t.sysCode,
          oldSysCode: t.sysName || t.sysCode,
          chNum: t.chNum,
          extNum: t.extNum,
          chIp: ip,
          recYn: t.recYn,
          recType: t.recType,
          recKind: t.recKind,
          screenYn: t.screenYn,
          syncDual,
        });
        return {
          status: 'success',
          resultLabel: '수정 완료',
          detail: (res.results || []).map((r) => `${r.subTarget} (${r.detail})`).join(' + '),
        };
      },
      onComplete: (summary) => {
        notify(
          summary.failedCount === 0
            ? `Recsee 내선 ${targetSnapshot.extNum} 수정 완료`
            : `Recsee 내선 ${targetSnapshot.extNum} 수정 실패`,
          summary.failedCount === 0 ? 'ok' : 'err'
        );
      },
    });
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
        String(c.chNum).includes(q) ||
        (c.serverName || '').toLowerCase().includes(q)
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

  const sttVisibleChExts = useMemo(
    () => sttVisibleChannels.map((c) => c.ext),
    [sttVisibleChannels]
  );
  const sttChRangeSel = useCheckboxRangeSelect<string>({
    orderedKeys: sttVisibleChExts,
    isSelected: (k) => sttSelectedChExts.has(k),
    applyChanges: (changes) => applySetSelectionChanges(setSttSelectedChExts, changes),
  });

  useEffect(() => {
    setSttChPage(0);
  }, [sttChSearch, sttChPageSize]);

  const sttGroupTree = useMemo(
    () => buildSttGroupHierarchy(sttOverview?.groups || [], sttOverview?.accounts || []),
    [sttOverview]
  );

  const sttFilteredAccounts = useMemo(() => {
    const q = sttAccSearch.trim().toLowerCase();
    return (sttOverview?.accounts || []).filter((a) => {
      if (sttFilterGroupIds.size > 0) {
        const gid = sttGroupTree.resolveAccountGroupId(a);
        if (!sttFilterGroupIds.has(gid)) return false;
      }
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
  }, [sttOverview, sttFilterGroupIds, sttGroupTree, sttAccSearch]);

  const sttAccActiveChips = useMemo<ActiveFilterChip[]>(() => {
    const summary = summarizeSelectedGroupChips(sttFilterGroupIds, sttGroupTree);
    return summary.map((item) => ({
      key: `grp-${item.key}`,
      label: `그룹: ${item.label}`,
      onRemove: () => {
        setSttFilterGroupIds((prev) => {
          const next = new Set(prev);
          item.removeIds.forEach((id) => next.delete(id));
          return next;
        });
      },
    }));
  }, [sttFilterGroupIds, sttGroupTree]);

  const sttAccTotalPages =
    sttAccPageSize === 0 ? 1 : Math.max(1, Math.ceil(sttFilteredAccounts.length / sttAccPageSize));
  const sttAccSafePage = Math.min(sttAccPage, sttAccTotalPages - 1);

  const sttVisibleAccounts = useMemo(() => {
    if (sttAccPageSize === 0) return sttFilteredAccounts;
    const start = sttAccSafePage * sttAccPageSize;
    return sttFilteredAccounts.slice(start, start + sttAccPageSize);
  }, [sttFilteredAccounts, sttAccPageSize, sttAccSafePage]);

  const sttVisibleAccountNums = useMemo(
    () => sttVisibleAccounts.map((a) => a.userNum),
    [sttVisibleAccounts]
  );
  const sttAccRangeSel = useCheckboxRangeSelect<string>({
    orderedKeys: sttVisibleAccountNums,
    isSelected: (k) => sttSelectedUserNums.has(k),
    applyChanges: (changes) => applySetSelectionChanges(setSttSelectedUserNums, changes),
  });

  useEffect(() => {
    setSttAccPage(0);
  }, [sttFilterGroupIds, sttAccSearch, sttAccPageSize]);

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
      if (res.failedCount === 0 && res.successCount > 0) {
        setSttChCreateOpen(false);
        setSttExtSpec('');
        setSttStartIp('');
        setSttPasteRaw('');
        setSttCustomSlot('');
      }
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

  const openSttAccountCreatePopup = () => {
    const prefilled = pickSingleCreateGroupFromFilter(sttFilterGroupIds, sttGroupTree);
    if (prefilled) {
      setSttSelectedGroup(prefilled);
    }
    setSttAccCreateOpen(true);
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
      notify('STT 소속 그룹을 선택하세요.', 'warn');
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
      if (res.failedCount === 0 && res.successCount > 0) {
        setSttAccCreateOpen(false);
        setSelectedPersonKeys(new Set());
        setSttManualRows([{ userName: '', userId: '', ext: '', ctiId: '', voIP: '' }]);
      }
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
          {(() => {
            const recseeUrl = (recOverview?.baseUrl || mediaLinks.recseeUrl || '').trim();
            const tovPlusUrl = (sttOverview?.baseUrl || mediaLinks.tovPlusUrl || '').trim();
            return (
              <>
                <button
                  type="button"
                  className={`portal-link-cta is-recsee${topTab === 'recsee' ? ' is-current' : ''}${recseeUrl ? '' : ' is-disabled'}`}
                  disabled={!recseeUrl}
                  onClick={() => openExternalUrl(recseeUrl)}
                  title={recseeUrl ? `Recsee 바로가기 (${recseeUrl})` : 'Recsee URL이 설정되지 않았습니다.'}
                >
                  <Headphones size={14} />
                  <span>Recsee 바로가기</span>
                  <ExternalLink size={12} />
                </button>
                <button
                  type="button"
                  className={`portal-link-cta is-tov${topTab === 'stt' ? ' is-current' : ''}${tovPlusUrl ? '' : ' is-disabled'}`}
                  disabled={!tovPlusUrl}
                  onClick={() => openExternalUrl(tovPlusUrl)}
                  title={tovPlusUrl ? `TOV Plus 바로가기 (${tovPlusUrl})` : 'TOV Plus URL이 설정되지 않았습니다.'}
                >
                  <Radio size={14} />
                  <span>TOV Plus 바로가기</span>
                  <ExternalLink size={12} />
                </button>
              </>
            );
          })()}
          <button
            type="button"
            className="btn sm"
            disabled={topTab === 'recsee' ? recLoading : sttLoading}
            onClick={() => {
              api.getMediaLinks().then(setMediaLinks).catch(() => {});
              if (topTab === 'recsee') loadRecsee();
              else loadStt();
            }}
          >
            <RefreshCw size={12} className={(topTab === 'recsee' ? recLoading : sttLoading) ? 'spin' : ''} /> 새로고침
          </button>
        </div>
      </div>

      {/* Unified Horizontal Container matching all other menus (max-width: 1380px) */}
      <div className="portal-page-viewport is-scroll">
        <div className="portal-page-shell">
          {/* ==================== TAB 1: RECSEE (LOOKUP-FIRST) ==================== */}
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
                  {/* 5 Recsee Server Pair Cards (Click to toggle Channel filter) */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                    {recOverview.systems.map((sys) => {
                      const isFiltered = recSelectedSysCodes.has(sys.mainCode);
                      const pct = sys.mainLicense > 0 ? Math.min(100, Math.round((sys.mainUsed / sys.mainLicense) * 100)) : 0;
                      return (
                        <button
                          key={sys.mainCode}
                          type="button"
                          onClick={() => toggleRecSystemCard(sys.mainCode)}
                          className="card"
                          title="클릭하여 해당 녹취 채널로 필터"
                          style={{
                            textAlign: 'left',
                            cursor: 'pointer',
                            color: 'var(--text)',
                            fontFamily: 'inherit',
                            borderColor: isFiltered ? 'var(--primary)' : undefined,
                            boxShadow: isFiltered
                              ? '0 0 0 2px color-mix(in srgb, var(--primary) 24%, transparent)'
                              : undefined,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 6,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <Server size={14} style={{ color: isFiltered ? 'var(--primary)' : 'var(--muted)' }} />
                              <span style={{ fontWeight: 700, fontSize: 13, color: 'var(--text)' }}>{sys.mainName}</span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                              {isFiltered && (
                                <span className="pill" style={{ background: 'color-mix(in srgb, var(--primary) 14%, var(--surface))', color: 'var(--primary)', borderColor: 'color-mix(in srgb, var(--primary) 40%, var(--border))', fontSize: 10.5 }}>
                                  필터 중
                                </span>
                              )}
                              {sys.recommended && <span className="pill ok">여유 최다</span>}
                            </div>
                          </div>
                          <div style={{ fontSize: 12, display: 'flex', justifyContent: 'space-between', color: 'var(--text)' }}>
                            <span>사용 <strong>{sys.mainUsed}</strong> / {sys.mainLicense}</span>
                            <span style={{ color: sys.minAvailable > 50 ? 'var(--ok-fg)' : 'var(--warn-fg)', fontWeight: 700 }}>
                              잔여 {sys.minAvailable}
                            </span>
                          </div>
                          <div style={{ height: 5, borderRadius: 3, background: 'var(--border)', overflow: 'hidden' }}>
                            <div style={{ width: `${pct}%`, height: '100%', background: isFiltered ? 'var(--primary)' : 'var(--muted)' }} />
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                            이중화: {sys.dualName || '-'} ({sys.dualUsed}/{sys.dualLicense})
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Recsee Channel List Card */}
                  <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <RecseeChannelFilterPopover
                          systems={recOverview.systems}
                          pairs={recOverview.pairedChannels}
                          selectedCodes={recSelectedSysCodes}
                          onChange={setRecSelectedSysCodes}
                        />
                        {recPairedView && (
                          <SegmentedTabs<RecPairStatusFilter>
                            value={recPairStatus}
                            onChange={setRecPairStatus}
                            ariaLabel="페어 상태 필터"
                            items={[
                              { value: 'ALL', label: '전체' },
                              { value: 'PAIRED', label: '페어 정상' },
                              { value: 'SINGLE', label: '단독' },
                            ]}
                          />
                        )}
                        <input
                          className="input sm"
                          style={{ width: 210 }}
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

                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        {canWrite && recSelectedExts.size > 0 && (
                          <SelectionActionBar
                            count={recSelectedExts.size}
                            label="선택 채널 삭제"
                            busy={recBusy}
                            onClear={() => setRecSelectedExts(new Set())}
                            onDelete={() => setRecDeleteConfirmOpen(true)}
                          />
                        )}
                        {canWrite && (
                          <button
                            type="button"
                            className="btn sm primary"
                            onClick={openRecCreatePopup}
                          >
                            <Plus size={13} /> 신규 채널 등록
                          </button>
                        )}
                      </div>
                    </div>

                    <ActiveFilterChipsBar
                      chips={recActiveChips}
                      onResetAll={() => {
                        setRecSelectedSysCodes(new Set());
                        setRecPairStatus('ALL');
                      }}
                    />

                    {recListDetailOpen && (
                      <div style={{ padding: '8px 10px', borderRadius: 8, background: 'var(--surface-alt)', display: 'flex', alignItems: 'center', gap: 16 }}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                          <input type="checkbox" checked={recPairedView} onChange={(e) => setRecPairedView(e.target.checked)} />
                          <span>메인 + _dual 페어 묶어 보기</span>
                        </label>
                      </div>
                    )}

                    <div style={{ maxHeight: 500, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                      {recPairedView ? (
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th style={{ width: 34, textAlign: 'center' }}>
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
                              <th>
                                <button
                                  type="button"
                                  className={`table-sort-btn${recSortKey === 'ext' ? ' is-active' : ''}`}
                                  onClick={() => toggleRecSort('ext')}
                                >
                                  <span>내선번호</span>
                                  {renderRecSortIcon('ext')}
                                </button>
                              </th>
                              <th>
                                <button
                                  type="button"
                                  className={`table-sort-btn${recSortKey === 'ip' ? ' is-active' : ''}`}
                                  onClick={() => toggleRecSort('ip')}
                                >
                                  <span>VOIP IP</span>
                                  {renderRecSortIcon('ip')}
                                </button>
                              </th>
                              <th>메인 채널</th>
                              <th>이중화 (_dual) 채널</th>
                              <th>페어 상태</th>
                              {canUnusedRead && (
                                <th>
                                  <button
                                    type="button"
                                    className={`table-sort-btn${recSortKey === 'idle' ? ' is-active' : ''}`}
                                    onClick={() => toggleRecSort('idle')}
                                  >
                                    <span>미사용</span>
                                    {renderRecSortIcon('idle')}
                                  </button>
                                </th>
                              )}
                              <th>작업</th>
                            </tr>
                          </thead>
                          <tbody>
                            {recVisiblePairs.length === 0 ? (
                              <tr>
                                <td colSpan={canUnusedRead ? 8 : 7} style={{ textAlign: 'center', padding: 28, color: 'var(--muted)' }}>
                                  조건에 일치하는 녹취 채널이 없습니다.
                                </td>
                              </tr>
                            ) : (
                              recVisiblePairs.map((p, idx) => {
                                const rowKey = `${p.extNum}|${p.main?.sysCode || p.dual?.sysCode || ''}`;
                                const isChecked = recSelectedExts.has(rowKey);
                                const editTarget = p.main || p.dual;
                                return (
                                  <tr
                                    key={rowKey}
                                    className={isChecked ? 'is-selected-row' : undefined}
                                    style={{ cursor: canWrite && editTarget ? 'pointer' : undefined }}
                                    {...recRangeSel.getRowProps(idx)}
                                    onDoubleClick={(e) => {
                                      if (!canWrite || !editTarget) return;
                                      if ((e.target as HTMLElement).closest('input, button, a, label, .cb-select-cell')) return;
                                      openRecEditModal(editTarget, Boolean(p.main && p.dual));
                                    }}
                                  >
                                    <td
                                      className="cb-select-cell"
                                      {...recRangeSel.getCellProps(rowKey, idx)}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={isChecked}
                                        {...recRangeSel.getInputProps(rowKey)}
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
                                    {canUnusedRead && (
                                      <td>
                                        <UnusedIdleBadge item={recIdleByExt[p.extNum]} compact />
                                      </td>
                                    )}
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
                                        {canWrite && editTarget && (
                                          <button
                                            type="button"
                                            className="btn xs"
                                            onClick={() => openRecEditModal(editTarget, Boolean(p.main && p.dual))}
                                          >
                                            <Edit3 size={11} /> 수정
                                          </button>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      ) : (
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>시스템</th>
                              <th>CH#</th>
                              <th>
                                <button
                                  type="button"
                                  className={`table-sort-btn${recSortKey === 'ext' ? ' is-active' : ''}`}
                                  onClick={() => toggleRecSort('ext')}
                                >
                                  <span>내선</span>
                                  {renderRecSortIcon('ext')}
                                </button>
                              </th>
                              <th>
                                <button
                                  type="button"
                                  className={`table-sort-btn${recSortKey === 'ip' ? ' is-active' : ''}`}
                                  onClick={() => toggleRecSort('ip')}
                                >
                                  <span>VOIP IP</span>
                                  {renderRecSortIcon('ip')}
                                </button>
                              </th>
                              <th>녹취/유형/방식/화면</th>
                              {canUnusedRead && (
                                <th>
                                  <button
                                    type="button"
                                    className={`table-sort-btn${recSortKey === 'idle' ? ' is-active' : ''}`}
                                    onClick={() => toggleRecSort('idle')}
                                  >
                                    <span>미사용</span>
                                    {renderRecSortIcon('idle')}
                                  </button>
                                </th>
                              )}
                            </tr>
                          </thead>
                          <tbody>
                            {recVisibleFlat.length === 0 ? (
                              <tr>
                                <td colSpan={canUnusedRead ? 6 : 5} style={{ textAlign: 'center', padding: 28, color: 'var(--muted)' }}>
                                  조건에 일치하는 녹취 채널이 없습니다.
                                </td>
                              </tr>
                            ) : (
                              recVisibleFlat.map((c) => (
                                <tr
                                  key={`${c.sysName}-${c.chNum}`}
                                  style={{ cursor: canWrite ? 'pointer' : undefined }}
                                  onDoubleClick={(e) => {
                                    if (!canWrite) return;
                                    if ((e.target as HTMLElement).closest('input, button, a, label')) return;
                                    openRecEditModal(c, !c.isDual);
                                  }}
                                >
                                  <td className="mono">{c.sysName}</td>
                                  <td className="mono">{c.chNum}</td>
                                  <td className="mono">{c.extNum}</td>
                                  <td className="mono">{c.chIp}</td>
                                  <td className="mono">{`${c.recYn} / ${c.recType} / ${c.recKind} / ${c.screenYn}`}</td>
                                  {canUnusedRead && (
                                    <td>
                                      <UnusedIdleBadge item={recIdleByExt[c.extNum]} compact />
                                    </td>
                                  )}
                                </tr>
                              ))
                            )}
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

                  {recActionRes && <ActionLogCard res={recActionRes} />}
                </>
              )}
            </>
          )}

          {/* ==================== TAB 2: VOISTORE STT (LOOKUP-FIRST) ==================== */}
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
                  {/* License & Submode Header */}
                  <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <Radio size={15} style={{ color: 'var(--oxe)' }} />
                        <span style={{ fontWeight: 700, fontSize: 13 }}>
                          STT 채널 라이선스:{' '}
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
                          <span>빈 슬롯</span>
                          {sttSlotsOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                        </button>
                      </div>
                      <SegmentedTabs<SttSubMode>
                        variant="mode"
                        tone="oxe"
                        value={sttSubMode}
                        onChange={setSttSubMode}
                        items={[
                          { value: 'channels', label: 'STT 채널 관리' },
                          { value: 'accounts', label: 'STT 상담사 계정' },
                        ]}
                      />
                    </div>

                    {sttSlotsOpen && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 11.5, paddingTop: 4, borderTop: '1px solid var(--border)' }}>
                        <span style={{ color: 'var(--muted)' }}>사용 가능 빈 슬롯:</span>
                        {sttOverview.freeSlots.length === 0 ? (
                          <span style={{ color: 'var(--err)' }}>빈 슬롯 없음</span>
                        ) : (
                          sttOverview.freeSlots.slice(0, 25).map((slot) => (
                            <button
                              key={slot}
                              type="button"
                              className="btn xs"
                              disabled={!canWrite}
                              onClick={() => {
                                setSttSubMode('channels');
                                setSttChOptionsOpen(true);
                                setSttCustomSlot(String(slot));
                                setSttChCreateOpen(true);
                              }}
                              title={`슬롯 #${slot}로 신규 등록`}
                            >
                              #{slot}
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  {/* ---------- STT SUBMODE 1: CHANNELS (LOOKUP ONLY + CREATE MODAL, NO FILTER) ---------- */}
                  {sttSubMode === 'channels' && (
                    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                        <input
                          className="input sm"
                          style={{ width: 240 }}
                          value={sttChSearch}
                          onChange={(e) => setSttChSearch(e.target.value)}
                          placeholder="내선 / IP / 채널번호 검색..."
                        />
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          {canWrite && sttSelectedChExts.size > 0 && (
                            <SelectionActionBar
                              count={sttSelectedChExts.size}
                              label="선택 채널 삭제"
                              busy={sttBusy}
                              onClear={() => setSttSelectedChExts(new Set())}
                              onDelete={() => setSttChDeleteConfirmOpen(true)}
                            />
                          )}
                          {canWrite && (
                            <button
                              type="button"
                              className="btn sm primary"
                              onClick={() => setSttChCreateOpen(true)}
                            >
                              <Plus size={13} /> 신규 채널 등록
                            </button>
                          )}
                        </div>
                      </div>

                      <div style={{ maxHeight: 500, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th style={{ width: 34, textAlign: 'center' }}>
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
                              <th>서버</th>
                              <th>수정일</th>
                              <th>작업</th>
                            </tr>
                          </thead>
                          <tbody>
                            {sttVisibleChannels.length === 0 ? (
                              <tr>
                                <td colSpan={7} style={{ textAlign: 'center', padding: 28, color: 'var(--muted)' }}>
                                  조회된 STT 채널이 없습니다.
                                </td>
                              </tr>
                            ) : (
                              sttVisibleChannels.map((c, idx) => {
                                const isChecked = sttSelectedChExts.has(c.ext);
                                return (
                                  <tr
                                    key={`${c.chNum}-${c.ext}`}
                                    className={isChecked ? 'is-selected-row' : undefined}
                                    {...sttChRangeSel.getRowProps(idx)}
                                  >
                                    <td
                                      className="cb-select-cell"
                                      {...sttChRangeSel.getCellProps(c.ext, idx)}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={isChecked}
                                        {...sttChRangeSel.getInputProps(c.ext)}
                                      />
                                    </td>
                                    <td className="mono" style={{ fontWeight: 700 }}>#{c.chNum}</td>
                                    <td className="mono">{c.ext}</td>
                                    <td className="mono">{c.voIP}</td>
                                    <td>{c.serverName || '-'}</td>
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
                                );
                              })
                            )}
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

                  {/* ---------- STT SUBMODE 2: ACCOUNTS (LOOKUP + GROUP TREE FILTER + CREATE MODAL) ---------- */}
                  {sttSubMode === 'accounts' && (
                    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <SttGroupFilterPopover
                            tree={sttGroupTree}
                            selectedIds={sttFilterGroupIds}
                            onChange={setSttFilterGroupIds}
                          />
                          <input
                            className="input sm"
                            style={{ width: 240 }}
                            value={sttAccSearch}
                            onChange={(e) => setSttAccSearch(e.target.value)}
                            placeholder="ID / 이름 / 내선 / CTI / IP 검색..."
                          />
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          {canWrite && sttSelectedUserNums.size > 0 && (
                            <SelectionActionBar
                              count={sttSelectedUserNums.size}
                              label="선택 계정 삭제"
                              busy={sttBusy}
                              onClear={() => setSttSelectedUserNums(new Set())}
                              onDelete={() => setSttAccDeleteConfirmOpen(true)}
                            />
                          )}
                          {canWrite && (
                            <button
                              type="button"
                              className="btn sm primary"
                              onClick={openSttAccountCreatePopup}
                            >
                              <Plus size={13} /> 신규 계정 등록
                            </button>
                          )}
                        </div>
                      </div>

                      <ActiveFilterChipsBar
                        chips={sttAccActiveChips}
                        onResetAll={() => setSttFilterGroupIds(new Set())}
                      />

                      <div style={{ maxHeight: 500, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th style={{ width: 34, textAlign: 'center' }}>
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
                              <th>VOIP IP</th>
                              <th>권한</th>
                              <th>작업</th>
                            </tr>
                          </thead>
                          <tbody>
                            {sttVisibleAccounts.length === 0 ? (
                              <tr>
                                <td colSpan={9} style={{ textAlign: 'center', padding: 28, color: 'var(--muted)' }}>
                                  조건에 일치하는 STT 상담사 계정이 없습니다.
                                </td>
                              </tr>
                            ) : (
                              sttVisibleAccounts.map((a, idx) => {
                                const isChecked = sttSelectedUserNums.has(a.userNum);
                                return (
                                  <tr
                                    key={a.userNum}
                                    className={isChecked ? 'is-selected-row' : undefined}
                                    {...sttAccRangeSel.getRowProps(idx)}
                                  >
                                    <td
                                      className="cb-select-cell"
                                      {...sttAccRangeSel.getCellProps(a.userNum, idx)}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={isChecked}
                                        {...sttAccRangeSel.getInputProps(a.userNum)}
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
                                );
                              })
                            )}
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

                  {sttActionRes && <ActionLogCard res={sttActionRes} />}
                </>
              )}
            </>
          )}
        </div>
      </div>

      {/* ==================== Create Modals ==================== */}
      {recOverview && !recOverview.error && (
        <RecseeCreateModal
          open={recCreateOpen}
          overview={recOverview}
          canWrite={canWrite}
          selectedSysCode={selectedSysCode}
          setSelectedSysCode={setSelectedSysCode}
          includeDual={includeDual}
          setIncludeDual={setIncludeDual}
          recUse={recUse}
          setRecUse={setRecUse}
          recType={recType}
          setRecType={setRecType}
          recMethod={recMethod}
          setRecMethod={setRecMethod}
          screenYn={screenYn}
          setScreenYn={setScreenYn}
          showRecOptions={showRecOptions}
          setShowRecOptions={setShowRecOptions}
          inputMode={recInputMode}
          setInputMode={setRecInputMode}
          extSpec={recExtSpec}
          setExtSpec={setRecExtSpec}
          startIp={recStartIp}
          setStartIp={setRecStartIp}
          pasteRaw={recPasteRaw}
          setPasteRaw={setRecPasteRaw}
          parsed={recParsed}
          ready={recReady}
          overlap={recOverlap}
          setOverlap={setRecOverlap}
          busy={recBusy}
          onOverlapCheck={handleRecOverlapCheck}
          onCreate={handleRecCreate}
          onClose={() => setRecCreateOpen(false)}
        />
      )}

      {sttOverview && !sttOverview.error && (
        <SttChannelCreateModal
          open={sttChCreateOpen}
          overview={sttOverview}
          canWrite={canWrite}
          inputMode={sttChInputMode}
          setInputMode={setSttChInputMode}
          optionsOpen={sttChOptionsOpen}
          setOptionsOpen={setSttChOptionsOpen}
          extSpec={sttExtSpec}
          setExtSpec={setSttExtSpec}
          startIp={sttStartIp}
          setStartIp={setSttStartIp}
          customSlot={sttCustomSlot}
          setCustomSlot={setSttCustomSlot}
          pasteRaw={sttPasteRaw}
          setPasteRaw={setSttPasteRaw}
          parsed={sttChParsed}
          ready={sttChReady}
          previewSlots={sttChPreviewSlots}
          busy={sttBusy}
          onCreate={handleSttCreateChannels}
          onClose={() => setSttChCreateOpen(false)}
        />
      )}

      {sttOverview && !sttOverview.error && (
        <SttAccountCreateModal
          open={sttAccCreateOpen}
          overview={sttOverview}
          canWrite={canWrite}
          customers={customers}
          selectedGroup={sttSelectedGroup}
          setSelectedGroup={setSttSelectedGroup}
          selectedAuth={sttSelectedAuth}
          setSelectedAuth={setSttSelectedAuth}
          detailOpen={sttAccDetailOpen}
          setDetailOpen={setSttAccDetailOpen}
          source={sttAccSource}
          setSource={setSttAccSource}
          accCustomer={sttAccCustomer}
          setAccCustomer={setSttAccCustomer}
          genesysPersons={genesysPersons}
          genesysLoading={genesysLoading}
          selectedPersonKeys={selectedPersonKeys}
          setSelectedPersonKeys={setSelectedPersonKeys}
          personExtMap={personExtMap}
          setPersonExtMap={setPersonExtMap}
          personIpMap={personIpMap}
          setPersonIpMap={setPersonIpMap}
          manualRows={sttManualRows}
          setManualRows={setSttManualRows}
          readyCount={accReadyCount}
          busy={sttBusy}
          onFetchGenesysPersons={handleFetchGenesysPersons}
          onCreate={handleCreateSttAccounts}
          onClose={() => setSttAccCreateOpen(false)}
        />
      )}

      {/* ==================== Edit & Delete Modals ==================== */}
      {recDeleteConfirmOpen && (
        <ConfirmDeleteModal
          title="Recsee 녹취 채널 삭제 확인"
          message={`선택한 ${recSelectedExts.size}건(${Array.from(recSelectedExts)
            .map((k) => k.split('|')[0])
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
                <input
                  className="input mono"
                  value={recEditIp}
                  autoFocus
                  onChange={(e) => setRecEditIp(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleRecEditSave();
                    }
                  }}
                />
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
                  <label className="field-label">VOIP IP</label>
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
        실행 결과: 성공 {res.successCount} · 건너뜀 {res.skippedCount} · 실패 {res.failedCount}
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

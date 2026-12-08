import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightCircle,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Filter,
  History,
  Lock,
  Pencil,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useToast } from '../components/Toast';
import { SegmentedTabs } from '../components/SegmentedTabs';
import {
  CustomerDto,
  DialPlanCenterDto,
  DialPlanDatabaseDto,
  DialPlanLineDto,
} from '../types/portal';
import { ProvisionPrefill } from './ProvisionPage';

interface Props {
  customers: CustomerDto[];
  isVisible: boolean;
  canWrite?: boolean;
  onOpenCenterAdd: () => void;
  onOpenEmptyNumbers: () => void;
  onOpenBackups: () => void;
  restoredDb: DialPlanDatabaseDto | null;
  reloadNonce: number;
  onJumpToProvision: (prefill: ProvisionPrefill) => void;
}

type DialPlanTab = 'dialplan' | 'prompts' | 'priPlus';
type PriSectionFilter = 'all' | 'pri' | 'entity' | 'ipivr' | 'gpa' | 'pbx' | 'mdf';

const LINE_COLUMNS: { key: keyof DialPlanLineDto; label: string; width: number; mono?: boolean; legacy?: boolean }[] = [
  { key: 'subTask', label: '(세부업무)', width: 130 },
  { key: 'mainNumber', label: '대표번호', width: 120, mono: true },
  { key: 'carrier', label: '통신사', width: 80 },
  { key: 'ownerName', label: '대표번호 명의', width: 120 },
  { key: 'incomingNumber', label: '착신번호', width: 120, mono: true },
  { key: 'inboundRsi', label: '인입 RSI', width: 110, mono: true },
  { key: 'ivrPdsChannel', label: 'IVR (PDS) 채널', width: 110, mono: true },
  { key: 'ivrFwPilot', label: 'IVR-Fw Pilot', width: 105, mono: true },
  { key: 'agentTransferRsi', label: '상담연결 RSI', width: 110, mono: true },
  { key: 'agentPilot', label: 'Agent Pilot', width: 105, mono: true },
  { key: 'agentQueue', label: 'Agent Queue', width: 105, mono: true },
  { key: 'agentPg', label: 'Agent PG', width: 95, mono: true },
  { key: 'phoneExt', label: 'Phone 내선', width: 125, mono: true },
  { key: 'loginId', label: 'Login-ID', width: 125, mono: true },
  { key: 'callType', label: 'Call Type', width: 115 },
  { key: 'entityNo', label: 'Entity NO', width: 115, mono: true },
  { key: 'trunkGroupNo', label: 'Trunk 그룹 NO', width: 100, mono: true },
  { key: 'testIvrDn', label: '테스트 IVR DN', width: 105, mono: true },
  { key: 'note', label: '비고', width: 190 },
  { key: 'legacyIvrRsi', label: '구_IVR_RSI', width: 100, mono: true, legacy: true },
  { key: 'legacyIvrPilot', label: '구_IVR_Pilot', width: 100, mono: true, legacy: true },
  { key: 'legacyIvrQueue', label: '구_IVR_Queue', width: 100, mono: true, legacy: true },
  { key: 'legacyIvrPg', label: '구_IVR_PG', width: 95, mono: true, legacy: true },
  { key: 'legacyRsiNote', label: '구_RSI특징', width: 150, legacy: true },
];

const STATUS_OPTIONS: { value: 'active' | 'test' | 'closed'; label: string }[] = [
  { value: 'active', label: '운영 중' },
  { value: 'test', label: '테스트용' },
  { value: 'closed', label: '업무 종료' },
];

const emptyLine = (): DialPlanLineDto => ({
  subTask: '',
  mainNumber: '',
  carrier: '',
  ownerName: '',
  incomingNumber: '',
  inboundRsi: '',
  ivrPdsChannel: '',
  ivrFwPilot: '',
  agentTransferRsi: '',
  agentPilot: '',
  agentQueue: '',
  agentPg: '',
  phoneExt: '',
  loginId: '',
  callType: '',
  entityNo: '',
  trunkGroupNo: '',
  testIvrDn: '',
  note: '',
  legacyIvrRsi: '',
  legacyIvrPilot: '',
  legacyIvrQueue: '',
  legacyIvrPg: '',
  legacyRsiNote: '',
});

const cloneDb = (d: DialPlanDatabaseDto): DialPlanDatabaseDto => JSON.parse(JSON.stringify(d));

function summarizeField(lines: DialPlanLineDto[], key: keyof DialPlanLineDto): string {
  const vals = Array.from(new Set(lines.map((l) => (l[key] || '').trim()).filter(Boolean)));
  if (vals.length === 0) return '-';
  if (vals.length === 1) return vals[0];
  return `${vals[0]} (+${vals.length - 1})`;
}

function extractNumericHyphen(raw: string, stripParens = false): string {
  if (!raw) return '';
  let s = raw.trim();
  if (!s) return '';
  if (stripParens) s = s.replace(/\([^)]*\)/g, ' ');
  s = s.replace(/[A-Za-z_#]+\d+/g, ' ');
  s = s.replace(/(\d)\s*[~～]+\s*-?\s*(\d)/g, '$1-$2');
  s = s.replace(/(\d)\s+-\s+(\d)/g, '$1-$2');
  const m = s.match(/\d+(?:-\d+)*/);
  return m ? m[0] : '';
}

function summarizeNumericField(
  lines: DialPlanLineDto[],
  key: 'mainNumber' | 'entityNo' | 'agentPg' | 'phoneExt' | 'loginId'
): { text: string; tooltip: string } {
  const rawVals = Array.from(new Set(lines.map((l) => (l[key] || '').trim()).filter(Boolean)));
  const tooltip = rawVals.join(' / ');
  const cleanVals = Array.from(
    new Set(lines.map((l) => extractNumericHyphen(l[key] || '', key === 'entityNo')).filter(Boolean))
  );
  if (cleanVals.length === 0) return { text: '-', tooltip };
  return { text: cleanVals[0], tooltip };
}

function extractSmallestCenterNumber(raw: string, preferredPrefix: string): string {
  if (!raw) return '';
  let s = raw.replace(/\([^)]*\)/g, ' ').replace(/[A-Za-z_#]+\d+/g, ' ');
  const tokens: string[] = [];
  const rangeRe = /(\d{4,5})\s*[~～-]+\s*(\d{4,5})/g;
  let rm: RegExpExecArray | null;
  while ((rm = rangeRe.exec(s)) !== null) {
    tokens.push(Number(rm[1]) <= Number(rm[2]) ? rm[1] : rm[2]);
  }
  const numRe = /\d{4,5}/g;
  let nm: RegExpExecArray | null;
  while ((nm = numRe.exec(s)) !== null) {
    tokens.push(nm[0]);
  }
  if (tokens.length === 0) return '';
  const pickSmaller = (cur: string, cand: string) => (!cur || Number(cand) < Number(cur) ? cand : cur);
  let best5Pref = '';
  let best5Any = '';
  let best4Pref = '';
  let best4Any = '';
  for (const tok of tokens) {
    if (tok.length === 5) {
      if (preferredPrefix && tok.startsWith(preferredPrefix)) best5Pref = pickSmaller(best5Pref, tok);
      best5Any = pickSmaller(best5Any, tok);
    } else {
      if (preferredPrefix && tok.startsWith(preferredPrefix)) best4Pref = pickSmaller(best4Pref, tok);
      best4Any = pickSmaller(best4Any, tok);
    }
  }
  return best5Pref || best5Any || best4Pref || best4Any;
}

function pickSmallerPreferred(cur: string, cand: string, preferredPrefix: string): string {
  if (!cand) return cur;
  if (!cur) return cand;
  if (preferredPrefix) {
    const curPref = cur.length === 5 && cur.startsWith(preferredPrefix);
    const candPref = cand.length === 5 && cand.startsWith(preferredPrefix);
    if (curPref !== candPref) return candPref ? cand : cur;
  }
  return Number(cand) < Number(cur) ? cand : cur;
}

function resolveAutoCenterProfile(lines: DialPlanLineDto[]): { ext: string; login: string } {
  let ext = '';
  let login = '';
  for (const ln of lines || []) {
    ext = pickSmallerPreferred(ext, extractSmallestCenterNumber(ln.phoneExt || '', '3'), '3');
    login = pickSmallerPreferred(login, extractSmallestCenterNumber(ln.loginId || '', '7'), '7');
  }
  return { ext, login };
}

function rowMatchesQuery(row: object, q: string): boolean {
  if (!q) return true;
  return Object.values(row).some((v) =>
    Array.isArray(v)
      ? v.some((x) => String(x || '').toLowerCase().includes(q))
      : String(v || '').toLowerCase().includes(q)
  );
}

export const DialPlanPage: React.FC<Props> = ({
  customers,
  isVisible,
  canWrite = true,
  onOpenCenterAdd,
  onOpenEmptyNumbers,
  onOpenBackups,
  restoredDb,
  reloadNonce,
  onJumpToProvision,
}) => {
  const { notify } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importKind, setImportKind] = useState<'xlsx' | 'csv' | 'json'>('xlsx');

  const [savedDb, setSavedDb] = useState<DialPlanDatabaseDto | null>(null);
  const [db, setDb] = useState<DialPlanDatabaseDto | null>(null);
  const [undoStack, setUndoStack] = useState<DialPlanDatabaseDto[]>([]);
  const [redoStack, setRedoStack] = useState<DialPlanDatabaseDto[]>([]);
  const [editMode, setEditMode] = useState(false);
  const [modeAnim, setModeAnim] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // 3 Top-Level Tabs: Dial-Plan / 멘트 목록 / PRI+
  const [subTab, setSubTab] = useState<DialPlanTab>('dialplan');

  // Per-tab independent search terms
  const [tabSearch, setTabSearch] = useState<Record<DialPlanTab, string>>({
    dialplan: '',
    prompts: '',
    priPlus: '',
  });
  const [oxeDefaults, setOxeDefaults] = useState<{ profExt: string; profLogin: string }>({
    profExt: '31090',
    profLogin: '71090',
  });

  // Dial-Plan filters (Default: ALL visible; status filtered via column header popover)
  const [selectedStatuses, setSelectedStatuses] = useState<string[] | null>(null);
  const [selectedLocations, setSelectedLocations] = useState<string[] | null>(null);
  const [locSearch, setLocSearch] = useState('');
  const [apShowUsed, setApShowUsed] = useState(true);
  const [apShowUnused, setApShowUnused] = useState(true);
  const [openColFilter, setOpenColFilter] = useState<{
    col: 'status' | 'location' | 'ap';
    top: number;
    left: number;
  } | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [showLegacyCols, setShowLegacyCols] = useState(false);

  // Prompt (멘트 목록) filters
  const [dvgBand, setDvgBand] = useState<'all' | '700' | '800' | '900' | '1800'>('all');
  const [dvgCategory, setDvgCategory] = useState<string>('ALL');

  // PRI+ section focus pill
  const [priSection, setPriSection] = useState<PriSectionFilter>('all');

  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [importMenuOpen, setImportMenuOpen] = useState(false);
  const outerWrapRef = useRef<HTMLDivElement>(null);
  const filterPopoverRef = useRef<HTMLDivElement>(null);
  const [outerWrapWidth, setOuterWrapWidth] = useState<number>(0);

  const currentSearch = tabSearch[subTab];
  const setCurrentSearch = (val: string) =>
    setTabSearch((prev) => ({ ...prev, [subTab]: val }));

  const fetchDb = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.loadDialPlan();
      setSavedDb(cloneDb(data));
      setDb(data);
      setUndoStack([]);
      setRedoStack([]);
      setDirty(false);
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    fetchDb();
    api
      .getOxeSshStatus()
      .then((s) =>
        setOxeDefaults({
          profExt: (s.profExt || '').trim() || '31090',
          profLogin: (s.profLogin || '').trim() || '71090',
        })
      )
      .catch(() => {});
  }, [fetchDb, reloadNonce]);

  useEffect(() => {
    if (restoredDb) {
      setSavedDb(cloneDb(restoredDb));
      setDb(restoredDb);
      setUndoStack([]);
      setRedoStack([]);
      setDirty(false);
    }
  }, [restoredDb]);

  const commitChange = useCallback(
    (mutator: (draft: DialPlanDatabaseDto) => void) => {
      if (!db || !editMode) return;
      const before = cloneDb(db);
      const next = cloneDb(db);
      mutator(next);
      setUndoStack((u) => [...u.slice(-49), before]);
      setRedoStack([]);
      setDb(next);
      setDirty(true);
    },
    [db, editMode]
  );

  const handleUndo = useCallback(() => {
    if (!editMode || undoStack.length === 0 || !db) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((u) => u.slice(0, -1));
    setRedoStack((r) => [...r, cloneDb(db)]);
    setDb(prev);
    setDirty(true);
  }, [editMode, undoStack, db]);

  const handleRedo = useCallback(() => {
    if (!editMode || redoStack.length === 0 || !db) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, cloneDb(db)]);
    setDb(next);
    setDirty(true);
  }, [editMode, redoStack, db]);

  const handleSaveAll = useCallback(async () => {
    if (!db) return;
    setSaving(true);
    try {
      const saved = await api.saveDialPlan(db, 'WEB_EDIT_SAVE');
      setSavedDb(cloneDb(saved));
      setDb(saved);
      setUndoStack([]);
      setRedoStack([]);
      setDirty(false);
      notify(`선번장 변경사항 저장 완료 (${saved.centers.length}개 센터 · 자동 백업 생성)`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setSaving(false);
    }
  }, [db, notify]);

  const handleRevertAll = () => {
    if (!savedDb) return;
    if (!window.confirm('저장하지 않은 모든 변경사항을 마지막 저장 상태로 되돌리시겠습니까?')) return;
    setDb(cloneDb(savedDb));
    setUndoStack([]);
    setRedoStack([]);
    setDirty(false);
    notify('마지막 저장 상태로 복원되었습니다.', 'info');
  };

  useEffect(() => {
    if (!isVisible || !editMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey;
      if (!ctrl) return;
      if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (undoStack.length > 0) {
          e.preventDefault();
          handleUndo();
        }
      } else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) {
        if (redoStack.length > 0) {
          e.preventDefault();
          handleRedo();
        }
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (dirty) handleSaveAll();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isVisible, editMode, undoStack.length, redoStack.length, dirty, handleUndo, handleRedo, handleSaveAll]);

  useEffect(() => {
    const el = outerWrapRef.current;
    if (!el) return;
    const update = () => {
      if (el.clientWidth > 0) setOuterWrapWidth(el.clientWidth);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener('resize', update);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [loading, db, subTab]);

  useEffect(() => {
    if (!openColFilter) return;
    const onDown = (e: MouseEvent) => {
      if (filterPopoverRef.current && !filterPopoverRef.current.contains(e.target as Node)) {
        setOpenColFilter(null);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenColFilter(null);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onEsc);
    };
  }, [openColFilter]);

  useEffect(() => {
    if (!canWrite && editMode) setEditMode(false);
  }, [canWrite, editMode]);

  useEffect(() => {
    setModeAnim(true);
    const id = window.setTimeout(() => setModeAnim(false), 260);
    return () => window.clearTimeout(id);
  }, [editMode]);

  const statusCounts = useMemo(() => {
    const centers = db?.centers || [];
    return {
      active: centers.filter((c) => c.status === 'active').length,
      test: centers.filter((c) => c.status === 'test').length,
      closed: centers.filter((c) => c.status === 'closed').length,
      all: centers.length,
    };
  }, [db]);

  const locations = useMemo(() => {
    const set = new Set<string>();
    let hasBlank = false;
    (db?.centers || []).forEach((c) => {
      const loc = (c.location || '').trim();
      if (loc) set.add(loc);
      else hasBlank = true;
    });
    const list = Array.from(set).sort();
    if (hasBlank) list.push('(미지정)');
    return list;
  }, [db]);

  const apCounts = useMemo(() => {
    let used = 0;
    let unused = 0;
    (db?.centers || []).forEach((c) => {
      if (selectedStatuses !== null && !selectedStatuses.includes(c.status)) return;
      if ((c.apUrl || '').trim()) used++;
      else unused++;
    });
    return { used, unused };
  }, [db, selectedStatuses]);

  const promptCategories = useMemo(() => {
    const set = new Set<string>();
    (db?.dvgPrompts || []).forEach((p) => {
      const cat = (p.category || '').trim();
      if (cat) set.add(cat);
    });
    return Array.from(set).sort();
  }, [db]);

  const hasActiveFilter = useMemo(() => {
    if (subTab === 'dialplan') {
      return (
        selectedStatuses !== null ||
        selectedLocations !== null ||
        !apShowUsed ||
        !apShowUnused ||
        tabSearch.dialplan.trim() !== ''
      );
    }
    if (subTab === 'prompts') {
      return dvgBand !== 'all' || dvgCategory !== 'ALL' || tabSearch.prompts.trim() !== '';
    }
    return priSection !== 'all' || tabSearch.priPlus.trim() !== '';
  }, [subTab, selectedStatuses, selectedLocations, apShowUsed, apShowUnused, tabSearch, dvgBand, dvgCategory, priSection]);

  const resetTabFilters = () => {
    if (subTab === 'dialplan') {
      setSelectedStatuses(null);
      setSelectedLocations(null);
      setLocSearch('');
      setApShowUsed(true);
      setApShowUnused(true);
      setTabSearch((p) => ({ ...p, dialplan: '' }));
      setOpenColFilter(null);
    } else if (subTab === 'prompts') {
      setDvgBand('all');
      setDvgCategory('ALL');
      setTabSearch((p) => ({ ...p, prompts: '' }));
    } else {
      setPriSection('all');
      setTabSearch((p) => ({ ...p, priPlus: '' }));
    }
  };

  const toggleStatusValue = (stVal: string) => {
    const allVals = STATUS_OPTIONS.map((o) => o.value);
    const current = selectedStatuses === null ? allVals : [...selectedStatuses];
    const next = current.includes(stVal) ? current.filter((x) => x !== stVal) : [...current, stVal];
    setSelectedStatuses(next.length === allVals.length ? null : next);
  };

  const toggleLocationValue = (locVal: string) => {
    const current = selectedLocations === null ? [...locations] : [...selectedLocations];
    const next = current.includes(locVal) ? current.filter((x) => x !== locVal) : [...current, locVal];
    setSelectedLocations(next.length === locations.length ? null : next);
  };

  const toggleColFilterMenu = (col: 'status' | 'location' | 'ap', e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    setOpenColFilter((prev) =>
      prev && prev.col === col
        ? null
        : {
            col,
            top: Math.min(rect.bottom + 4, window.innerHeight - 320),
            left: Math.min(Math.max(8, rect.left - 30), window.innerWidth - 260),
          }
    );
  };

  // Tab 1: Dial-Plan filtered centers
  const filteredCenters = useMemo(() => {
    if (!db) return [];
    const q = tabSearch.dialplan.trim().toLowerCase();
    return db.centers.filter((c) => {
      if (selectedStatuses !== null && !selectedStatuses.includes(c.status)) return false;
      const locLabel = (c.location || '').trim() || '(미지정)';
      if (selectedLocations !== null && !selectedLocations.includes(locLabel)) return false;
      const hasAp = Boolean((c.apUrl || '').trim());
      if (hasAp && !apShowUsed) return false;
      if (!hasAp && !apShowUnused) return false;
      if (!q) return true;
      if (
        c.project.toLowerCase().includes(q) ||
        c.location.toLowerCase().includes(q) ||
        c.cmCustomerName.toLowerCase().includes(q) ||
        c.apUrl.toLowerCase().includes(q) ||
        (c.profileExt || '').toLowerCase().includes(q) ||
        (c.profileLogin || '').toLowerCase().includes(q) ||
        c.notes.toLowerCase().includes(q)
      ) {
        return true;
      }
      return (c.lines || []).some((ln) => rowMatchesQuery(ln, q));
    });
  }, [db, selectedStatuses, selectedLocations, apShowUsed, apShowUnused, tabSearch.dialplan]);

  // Tab 2: 멘트 목록 (D.V.G Prompts)
  const filteredDvg = useMemo(() => {
    if (!db) return [];
    const q = tabSearch.prompts.trim().toLowerCase();
    return db.dvgPrompts.filter((r) => {
      if (dvgBand !== 'all') {
        const b = `${r.band || ''} ${r.dvgNo || ''}`;
        if (!b.includes(dvgBand)) return false;
      }
      if (dvgCategory !== 'ALL' && (r.category || '').trim() !== dvgCategory) return false;
      return rowMatchesQuery(r, q);
    });
  }, [db, dvgBand, dvgCategory, tabSearch.prompts]);

  // Tab 3: PRI+ (ALL non-dialplan, non-prompt sections combined & individually searchable)
  const qPri = tabSearch.priPlus.trim().toLowerCase();
  const filteredPri = useMemo(
    () => (db ? db.priTrunks.filter((r) => rowMatchesQuery(r, qPri)) : []),
    [db, qPri]
  );
  const filteredEntities = useMemo(
    () => (db ? db.entities.filter((r) => rowMatchesQuery(r, qPri)) : []),
    [db, qPri]
  );
  const filteredIpIvr = useMemo(
    () => (db ? db.ipIvrChannels.filter((r) => rowMatchesQuery(r, qPri)) : []),
    [db, qPri]
  );
  const filteredGpa = useMemo(
    () => (db ? db.gpaBoards.filter((r) => rowMatchesQuery(r, qPri)) : []),
    [db, qPri]
  );
  const filteredPbx = useMemo(
    () => (db ? db.pbxHardware.filter((r) => rowMatchesQuery(r, qPri)) : []),
    [db, qPri]
  );
  const filteredMdf = useMemo(
    () => (db ? db.mdfBlocks.filter((r) => rowMatchesQuery(r, qPri)) : []),
    [db, qPri]
  );

  const visibleDetailColumns = useMemo(
    () => (editMode || showLegacyCols ? LINE_COLUMNS : LINE_COLUMNS.filter((c) => !c.legacy)),
    [editMode, showLegacyCols]
  );

  const handleToggleMode = (wantEdit: boolean) => {
    if (wantEdit && !canWrite) {
      notify('선번장 편집 권한(dialplan.write)이 없습니다.', 'warn');
      return;
    }
    if (wantEdit === editMode) return;
    if (!wantEdit && dirty) {
      if (
        !window.confirm(
          '저장하지 않은 편집 내용이 있습니다. 저장하지 않고 조회 모드로 전환하면 변경사항이 되돌려집니다. 계속하시겠습니까?'
        )
      ) {
        return;
      }
      if (savedDb) setDb(cloneDb(savedDb));
      setUndoStack([]);
      setRedoStack([]);
      setDirty(false);
    }
    setExportMenuOpen(false);
    setImportMenuOpen(false);
    setEditMode(wantEdit);
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (
      !window.confirm(
        `'${file.name}' 파일을 선번장 DB로 가져오시겠습니까?\n(현재 DB는 PostgreSQL 자동 백업 후 대체됩니다.)`
      )
    ) {
      return;
    }
    setLoading(true);
    try {
      const resp = await api.importDialPlanFile(importKind, file, true);
      setSavedDb(cloneDb(resp.database));
      setDb(resp.database);
      setUndoStack([]);
      setRedoStack([]);
      setDirty(false);
      notify(resp.summary, 'ok');
    } catch (err: any) {
      notify(err.message, 'err');
    } finally {
      setLoading(false);
    }
  };

  const triggerImport = (kind: 'xlsx' | 'csv' | 'json') => {
    setImportKind(kind);
    setImportMenuOpen(false);
    setTimeout(() => fileInputRef.current?.click(), 0);
  };

  const handleToggleCenterStatusInstant = async (c: DialPlanCenterDto) => {
    if (dirty) {
      commitChange((draft) => {
        const hit = draft.centers.find((x) => x.id === c.id);
        if (hit) hit.status = hit.status === 'closed' ? 'active' : 'closed';
      });
      return;
    }
    try {
      const updated = await api.toggleCenterStatus(c.id);
      setDb((prev) => (prev ? { ...prev, centers: prev.centers.map((x) => (x.id === c.id ? updated : x)) } : prev));
      setSavedDb((prev) =>
        prev ? { ...prev, centers: prev.centers.map((x) => (x.id === c.id ? updated : x)) } : prev
      );
      notify(`'${c.project}' 상태 변경 -> ${updated.status}`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    }
  };

  const handleDeleteCenter = async (c: DialPlanCenterDto) => {
    const deleteCfg = window.confirm(
      `센터 '${c.project}'를 선번장에서 삭제하시겠습니까?\n[확인] 선번장 삭제 진행 -> 다음 창에서 Genesys Config 삭제 여부를 선택합니다.`
    );
    if (!deleteCfg) return;
    const withConfig = window.confirm(
      `[선택] Genesys Config 서버의 '${c.cmCustomerName || c.project}' 폴더 및 Place Group도 함께 삭제하시겠습니까?\n(취소를 누르면 선번장 DB와 카탈로그에서만 삭제됩니다.)`
    );
    try {
      const res = await api.deleteDialPlanCenter(c.id, withConfig);
      notify(res.message, 'ok');
      fetchDb();
    } catch (e: any) {
      notify(e.message, 'err');
    }
  };

  const openApLink = (url: string) => {
    const raw = (url || '').trim();
    if (!raw) return;
    const target = /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
    window.open(target, '_blank', 'noopener,noreferrer');
  };

  const statusBadge = (st: string) => {
    if (st === 'active') return <span className="pill ok"><span className="dot" />운영</span>;
    if (st === 'test') return <span className="pill warn"><span className="dot" />테스트</span>;
    return <span className="pill err"><span className="dot" />종료</span>;
  };

  const searchPlaceholder =
    subTab === 'dialplan'
      ? '센터명, 대표번호, 착신, RSI, PG, 내선, Entity 검색'
      : subTab === 'prompts'
      ? 'D.V.G 번호, 멘트 내용, 구분, 보드 검색'
      : 'PRI, DID, Entity, IVR DN, 보드/IP, MDF 검색';

  const summaryText =
    subTab === 'dialplan'
      ? `표시 ${filteredCenters.length} / 전체 ${statusCounts.all}개`
      : subTab === 'prompts'
      ? `표시 ${filteredDvg.length} / 전체 ${db?.dvgPrompts.length || 0}건`
      : `총 ${
          filteredPri.length +
          filteredEntities.length +
          filteredIpIvr.length +
          filteredGpa.length +
          filteredPbx.length +
          filteredMdf.length
        }건`;

  const showPriSection = (sec: Exclude<PriSectionFilter, 'all'>, filteredLen: number) => {
    if (priSection !== 'all') return priSection === sec;
    if (qPri && filteredLen === 0) return false;
    return true;
  };

  const priCardsMaxHeight = priSection === 'all' ? 330 : undefined;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <input
        ref={fileInputRef}
        type="file"
        accept={importKind === 'xlsx' ? '.xlsx,.xls' : importKind === 'csv' ? '.csv' : '.json'}
        style={{ display: 'none' }}
        onChange={handleUploadFile}
      />

      {/* Top Mode & History Sub-Header */}
      <div className="sub-header" style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center' }}>
        <div className="block-title-group">
          <span className="block-title">선번장</span>
          <span key={`${editMode}-${dirty}`} className={`pill tab-panel-enter ${dirty ? 'warn' : editMode ? 'oxe' : ''}`}>
            {editMode ? (dirty ? '미저장 변경됨' : '편집 모드') : '조회 모드'}
          </span>
        </div>

        <SegmentedTabs
          variant="mode"
          tone={editMode ? 'oxe' : 'primary'}
          value={editMode ? 'edit' : 'view'}
          onChange={(v) => handleToggleMode(v === 'edit')}
          ariaLabel="선번장 모드 전환"
          items={
            canWrite
              ? [
                  {
                    value: 'view',
                    label: (
                      <>
                        <Lock size={11} /> 조회 모드
                      </>
                    ),
                  },
                  {
                    value: 'edit',
                    label: (
                      <>
                        <Pencil size={11} /> 편집 모드
                      </>
                    ),
                  },
                ]
              : [
                  {
                    value: 'view',
                    label: (
                      <>
                        <Lock size={11} /> 조회 모드
                      </>
                    ),
                  },
                ]
          }
        />

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 5, flexWrap: 'wrap' }}>
          {canWrite && editMode && (
            <div className="tab-panel-enter" style={{ display: 'inline-flex', gap: 5, flexWrap: 'wrap' }}>
              <button className="btn sm" disabled={undoStack.length === 0} onClick={handleUndo} title="실행 취소 (Ctrl+Z)">
                <Undo2 size={12} />
              </button>
              <button className="btn sm" disabled={redoStack.length === 0} onClick={handleRedo} title="다시 실행 (Ctrl+Y)">
                <Redo2 size={12} />
              </button>
              <button className="btn sm warn" disabled={!dirty} onClick={handleRevertAll}>
                <RotateCcw size={12} /> 되돌리기
              </button>
              <button className="btn sm primary" disabled={!dirty || saving} onClick={handleSaveAll} title="저장 (Ctrl+S)">
                <Save size={12} /> {saving ? '저장중' : '저장'}
              </button>
            </div>
          )}
          <button className="btn sm" onClick={onOpenBackups} title="선번장 버전 저장 · 미리보기 · 내보내기 · 복원">
            <History size={12} /> {canWrite ? '버전 관리 · 복원' : '버전 미리보기 · 내보내기'}
          </button>
        </div>
      </div>

      {/* Unified Content Column matching Lookup results framing */}
      <div className="portal-page-viewport is-fixed">
        <div className="portal-page-shell is-fill" style={{ gap: 10 }}>
          {/* Unified Compact Bar: 3 Tabs | Tab Filters | Search (moved here) | Edit-Only Tools */}
          <div
            className="card"
            style={{
              padding: '7px 10px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <SegmentedTabs
            value={subTab}
            onChange={(next) => {
              setSubTab(next);
              setOpenColFilter(null);
            }}
            ariaLabel="선번장 하위 탭"
            items={[
              { value: 'dialplan', label: 'Dial-Plan' },
              { value: 'prompts', label: '멘트 목록' },
              { value: 'priPlus', label: 'PRI +' },
            ]}
          />

          {subTab === 'prompts' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
              {(['all', '700', '800', '900', '1800'] as const).map((band) => (
                <button
                  key={band}
                  className={`btn xs ${dvgBand === band ? 'primary' : ''}`}
                  onClick={() => setDvgBand(band)}
                >
                  {band === 'all' ? '전체' : band === '1800' ? '1800~' : `${band}~`}
                </button>
              ))}
              {promptCategories.length > 0 && (
                <select
                  className="select sm"
                  style={{ width: 120 }}
                  value={dvgCategory}
                  onChange={(e) => setDvgCategory(e.target.value)}
                >
                  <option value="ALL">구분 전체</option>
                  {promptCategories.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              )}
            </div>
          )}

          {subTab === 'dialplan' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
              {selectedStatuses !== null && (
                <button className="btn xs primary" onClick={() => setSelectedStatuses(null)}>
                  상태: {selectedStatuses.length === 0 ? '없음' : selectedStatuses.map((s) => (s === 'active' ? '운영' : s === 'test' ? '테스트' : '종료')).join(',')} ×
                </button>
              )}
              {selectedLocations !== null && (
                <button className="btn xs primary" onClick={() => setSelectedLocations(null)}>
                  위치: {selectedLocations.length}개 ×
                </button>
              )}
              {(!apShowUsed || !apShowUnused) && (
                <button className="btn xs primary" onClick={() => { setApShowUsed(true); setApShowUnused(true); }}>
                  AP: {apShowUsed && !apShowUnused ? '사용만' : !apShowUsed && apShowUnused ? '미사용만' : '없음'} ×
                </button>
              )}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', position: 'relative' }}>
          {/* Tab-scoped Search Box + Reset + Count */}
          <div style={{ position: 'relative' }}>
            <Search size={13} style={{ position: 'absolute', left: 8, top: 8, color: 'var(--muted)' }} />
            <input
              className="input sm"
              style={{ width: 255, paddingLeft: 26, paddingRight: currentSearch ? 24 : 8 }}
              value={currentSearch}
              onChange={(e) => setCurrentSearch(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape') setCurrentSearch(''); }}
              placeholder={searchPlaceholder}
            />
            {currentSearch && (
              <button
                type="button"
                onClick={() => setCurrentSearch('')}
                title="검색어 지우기"
                style={{
                  position: 'absolute',
                  right: 6,
                  top: 6,
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--muted)',
                  cursor: 'pointer',
                  padding: 0,
                  display: 'flex',
                }}
              >
                <X size={13} />
              </button>
            )}
          </div>

          {hasActiveFilter && (
            <button className="btn xs warn" onClick={resetTabFilters} title="현재 탭의 필터/검색 초기화">
              <RotateCcw size={11} /> 초기화
            </button>
          )}

          <span style={{ fontSize: 11.5, color: 'var(--muted)', whiteSpace: 'nowrap' }}>{summaryText}</span>

          {/* Admin / Operator Tools — ONLY visible in Edit Mode */}
          {editMode && canWrite && (
            <div style={{ display: 'flex', gap: 5, alignItems: 'center', paddingLeft: 6, borderLeft: '1px solid var(--border)' }}>
              <button className="btn sm" onClick={onOpenEmptyNumbers}>빈 번호 찾기</button>
              <button className="btn sm primary" onClick={onOpenCenterAdd}>+ 센터 추가</button>

              <div style={{ position: 'relative' }}>
                <button className="btn sm" onClick={() => { setImportMenuOpen((v) => !v); setExportMenuOpen(false); }}>
                  <Upload size={12} /> 가져오기 ▾
                </button>
                {importMenuOpen && (
                  <div
                    className="card"
                    style={{
                      position: 'absolute', right: 0, top: 32, zIndex: 30, width: 190,
                      padding: 6, display: 'flex', flexDirection: 'column', gap: 4,
                      boxShadow: '0 10px 24px rgba(0,0,0,0.2)',
                    }}
                  >
                    <button className="btn sm" onClick={() => triggerImport('xlsx')}>Excel 통합본 (.xlsx)</button>
                    <button className="btn sm" onClick={() => triggerImport('csv')}>CSV 가져오기 (.csv)</button>
                    <button className="btn sm" onClick={() => triggerImport('json')}>JSON 백업 (.json)</button>
                  </div>
                )}
              </div>

              <div style={{ position: 'relative' }}>
                <button className="btn sm oxe" onClick={() => { setExportMenuOpen((v) => !v); setImportMenuOpen(false); }}>
                  <Download size={12} /> 내보내기 ▾
                </button>
                {exportMenuOpen && (
                  <div
                    className="card"
                    style={{
                      position: 'absolute', right: 0, top: 32, zIndex: 30, width: 205,
                      padding: 6, display: 'flex', flexDirection: 'column', gap: 4,
                      boxShadow: '0 10px 24px rgba(0,0,0,0.2)',
                    }}
                  >
                    <button className="btn sm" onClick={() => { setExportMenuOpen(false); api.exportDialPlanXlsx().catch((e) => notify(e.message, 'err')); }}>
                      Excel 9시트 통합 (.xlsx)
                    </button>
                    <button className="btn sm" onClick={() => { setExportMenuOpen(false); api.exportDialPlanCsv().catch((e) => notify(e.message, 'err')); }}>
                      Dial-Plan CSV (.csv)
                    </button>
                    <button className="btn sm" onClick={() => { setExportMenuOpen(false); api.exportDialPlanJson().catch((e) => notify(e.message, 'err')); }}>
                      JSON 전체 DB (.json)
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Main Workspace */}
      <div style={{ flex: 1, minHeight: 0, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        {loading || !db ? (
          <div className="card" style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>
            선번장 데이터베이스 불러오는 중...
          </div>
        ) : subTab === 'dialplan' ? (
          <div
            key="dialplan"
            ref={outerWrapRef}
            className={`table-wrap is-fit tab-panel-enter${modeAnim ? ' mode-panel-flash' : ''}`}
            style={{ minWidth: 0 }}
          >
            <table className="data-table centered dp-master-table">
              <thead>
                <tr>
                  <th style={{ width: 32 }}></th>
                  <th>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <span>상태</span>
                      <button
                        type="button"
                        className={`btn xs ${selectedStatuses !== null ? 'primary' : ''}`}
                        style={{ height: 19, padding: '0 4px' }}
                        onClick={(e) => toggleColFilterMenu('status', e)}
                        title="상태 필터 (운영 중 / 테스트용 / 업무 종료)"
                      >
                        <Filter size={10} />
                      </button>
                    </div>
                  </th>
                  <th className="dp-col-location">
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <span>위치</span>
                      <button
                        type="button"
                        className={`btn xs ${selectedLocations !== null ? 'primary' : ''}`}
                        style={{ height: 19, padding: '0 4px' }}
                        onClick={(e) => toggleColFilterMenu('location', e)}
                        title="위치별 필터"
                      >
                        <Filter size={10} />
                      </button>
                    </div>
                  </th>
                  <th className="dp-col-project" style={{ textAlign: 'left' }}>프로젝트 (센터명)</th>
                  <th className="dp-col-subtask" style={{ textAlign: 'left' }}>세부업무</th>
                  <th>대표번호</th>
                  <th>Entity NO</th>
                  <th>Agent PG</th>
                  <th>Phone 내선</th>
                  <th>Login-ID</th>
                  <th
                    className="dp-col-profile"
                    title={`비워두면 센터 최소 내선/CTI 자동 적용 (미존재 시 연결관리 기본값 ${oxeDefaults.profExt}/${oxeDefaults.profLogin})`}
                  >
                    Profile 내선/CTI
                  </th>
                  <th>라인</th>
                  <th className="dp-col-config">Config 연동</th>
                  <th>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <span>AP</span>
                      <button
                        type="button"
                        className={`btn xs ${!apShowUsed || !apShowUnused ? 'primary' : ''}`}
                        style={{ height: 19, padding: '0 4px' }}
                        onClick={(e) => toggleColFilterMenu('ap', e)}
                        title="AP 사용 여부 필터"
                      >
                        <Filter size={10} />
                      </button>
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredCenters.length === 0 ? (
                  <tr>
                    <td colSpan={14} style={{ padding: 30, color: 'var(--muted)' }}>
                      조건에 해당하는 센터가 없습니다.
                    </td>
                  </tr>
                ) : (
                  filteredCenters.map((c) => {
                    const isExp = Boolean(expandedIds[c.id]);
                    const lines = c.lines || [];
                    const subTaskSummary = summarizeField(lines, 'subTask');
                    const subTaskTooltip = Array.from(
                      new Set(lines.map((l) => (l.subTask || '').trim()).filter(Boolean))
                    ).join(', ');
                    const mainNum = summarizeNumericField(lines, 'mainNumber');
                    const entityNum = summarizeNumericField(lines, 'entityNo');
                    const agentPgNum = summarizeNumericField(lines, 'agentPg');
                    const phoneExtNum = summarizeNumericField(lines, 'phoneExt');
                    const loginIdNum = summarizeNumericField(lines, 'loginId');
                    const autoProf = resolveAutoCenterProfile(lines);
                    const manualExt = (c.profileExt || '').trim();
                    const manualLogin = (c.profileLogin || '').trim();
                    const dispExt = manualExt || autoProf.ext;
                    const dispLogin = manualLogin || autoProf.login;
                    const hasManualProf = Boolean(manualExt || manualLogin);
                    const profTooltip = [
                      `Profile 내선: ${manualExt ? `${manualExt} (수동 지정)` : autoProf.ext ? `${autoProf.ext} (센터 최소값 자동)` : `${oxeDefaults.profExt} (연결관리 기본값)`}`,
                      `Profile CTI: ${manualLogin ? `${manualLogin} (수동 지정)` : autoProf.login ? `${autoProf.login} (센터 최소값 자동)` : `${oxeDefaults.profLogin} (연결관리 기본값)`}`,
                    ].join('\n');
                    return (
                      <React.Fragment key={c.id}>
                        <tr
                          className={isExp ? 'selected-row' : ''}
                          onClick={() => setExpandedIds((p) => ({ ...p, [c.id]: !isExp }))}
                          style={{
                            cursor: 'pointer',
                            color: c.status === 'closed' ? 'var(--muted)' : 'var(--text)',
                            opacity: c.status === 'closed' && !isExp ? 0.72 : 1,
                          }}
                        >
                          <td>{isExp ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</td>
                          <td>{statusBadge(c.status)}</td>
                          <td className="dp-col-location" title={c.location || undefined}>
                            <div className="dp-cell-truncate">{c.location || '-'}</div>
                          </td>
                          <td className="dp-col-project" style={{ fontWeight: 700, textAlign: 'left' }} title={c.project}>
                            <div className="dp-cell-truncate">{c.project}</div>
                          </td>
                          <td className="dp-col-subtask" style={{ textAlign: 'left' }} title={subTaskTooltip || undefined}>
                            <div className="dp-cell-truncate">{subTaskSummary}</div>
                          </td>
                          <td className="mono" title={mainNum.tooltip}>{mainNum.text}</td>
                          <td className="mono" title={entityNum.tooltip}>{entityNum.text}</td>
                          <td className="mono" title={agentPgNum.tooltip}>{agentPgNum.text}</td>
                          <td className="mono" title={phoneExtNum.tooltip}>{phoneExtNum.text}</td>
                          <td className="mono" title={loginIdNum.tooltip}>{loginIdNum.text}</td>
                          <td
                            className="dp-col-profile mono"
                            title={profTooltip}
                            onClick={editMode ? (e) => e.stopPropagation() : undefined}
                          >
                            {editMode ? (
                              <div className="dp-profile-pair">
                                <input
                                  className="input sm mono dp-profile-input"
                                  value={c.profileExt || ''}
                                  placeholder={autoProf.ext || oxeDefaults.profExt}
                                  title="수동 Profile 내선 (비워두면 자동)"
                                  onChange={(e) =>
                                    commitChange((draft) => {
                                      const hit = draft.centers.find((x) => x.id === c.id);
                                      if (hit) hit.profileExt = e.target.value;
                                    })
                                  }
                                />
                                <span style={{ color: 'var(--muted)', fontSize: 11 }}>/</span>
                                <input
                                  className="input sm mono dp-profile-input"
                                  value={c.profileLogin || ''}
                                  placeholder={autoProf.login || oxeDefaults.profLogin}
                                  title="수동 Profile CTI (비워두면 자동)"
                                  onChange={(e) =>
                                    commitChange((draft) => {
                                      const hit = draft.centers.find((x) => x.id === c.id);
                                      if (hit) hit.profileLogin = e.target.value;
                                    })
                                  }
                                />
                                {hasManualProf && (
                                  <button
                                    type="button"
                                    className="btn xs"
                                    style={{ height: 22, padding: '0 4px' }}
                                    title="수동 지정 초기화 (자동 계산 복귀)"
                                    onClick={() =>
                                      commitChange((draft) => {
                                        const hit = draft.centers.find((x) => x.id === c.id);
                                        if (hit) {
                                          hit.profileExt = '';
                                          hit.profileLogin = '';
                                        }
                                      })
                                    }
                                  >
                                    ×
                                  </button>
                                )}
                              </div>
                            ) : dispExt || dispLogin ? (
                              <span>
                                <span>{dispExt || oxeDefaults.profExt}</span>
                                <span style={{ color: 'var(--muted)', margin: '0 2px' }}>/</span>
                                <span>{dispLogin || oxeDefaults.profLogin}</span>
                                {hasManualProf && <span className="dp-profile-tag">수동</span>}
                              </span>
                            ) : (
                              <span style={{ color: 'var(--muted)', fontSize: 11 }}>
                                기본({oxeDefaults.profExt}/{oxeDefaults.profLogin})
                              </span>
                            )}
                          </td>
                          <td className="mono">{lines.length}</td>
                          <td className="dp-col-config" title={c.cmCustomerName || '미연결'}>
                            {c.cmCustomerName ? (
                              <span className="dp-config-badge">
                                <span className="dp-config-dot" />
                                <span className="dp-cell-truncate">{c.cmCustomerName}</span>
                              </span>
                            ) : (
                              <span style={{ color: 'var(--muted)' }}>미연결</span>
                            )}
                          </td>
                          <td onClick={(e) => e.stopPropagation()}>
                            {c.apUrl ? (
                              <div style={{ display: 'inline-flex', gap: 3 }}>
                                <button className="btn xs" title={c.apUrl} onClick={() => openApLink(c.apUrl)}>
                                  AP <ExternalLink size={10} />
                                </button>
                                <button
                                  className="btn xs"
                                  title="AP URL 복사"
                                  onClick={() => {
                                    navigator.clipboard.writeText(c.apUrl);
                                    notify(`AP 복사: ${c.apUrl}`, 'ok');
                                  }}
                                >
                                  <Copy size={10} />
                                </button>
                              </div>
                            ) : (
                              <span style={{ color: 'var(--muted)' }}>-</span>
                            )}
                          </td>
                        </tr>

                        {isExp && (
                          <tr>
                            <td colSpan={14} style={{ padding: 0, background: 'var(--app-bg)', textAlign: 'left' }}>
                              <div
                                style={{
                                  position: 'sticky',
                                  left: 0,
                                  width: outerWrapWidth ? `${Math.max(360, outerWrapWidth - 4)}px` : '100%',
                                  maxWidth: '100%',
                                  padding: 10,
                                  boxSizing: 'border-box',
                                  overflow: 'hidden',
                                }}
                              >
                                <div
                                  className="card"
                                  style={{ borderColor: 'var(--primary)', width: '100%', boxSizing: 'border-box', overflow: 'hidden' }}
                                >
                                  <div
                                    style={{
                                      display: 'flex',
                                      justifyContent: 'space-between',
                                      alignItems: 'center',
                                      flexWrap: 'wrap',
                                      gap: 8,
                                      marginBottom: 8,
                                      paddingBottom: 7,
                                      borderBottom: '1px solid var(--border)',
                                    }}
                                  >
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                      <span style={{ fontWeight: 800, fontSize: 13.5 }}>{c.project}</span>
                                      {statusBadge(c.status)}
                                      {editMode ? (
                                        <>
                                          <input
                                            className="input sm"
                                            style={{ width: 95 }}
                                            value={c.location}
                                            placeholder="위치"
                                            onChange={(e) =>
                                              commitChange((draft) => {
                                                const hit = draft.centers.find((x) => x.id === c.id);
                                                if (hit) hit.location = e.target.value;
                                              })
                                            }
                                          />
                                          <select
                                            className="select sm"
                                            style={{ width: 150 }}
                                            value={c.cmCustomerName}
                                            onChange={(e) =>
                                              commitChange((draft) => {
                                                const hit = draft.centers.find((x) => x.id === c.id);
                                                if (hit) hit.cmCustomerName = e.target.value;
                                              })
                                            }
                                          >
                                            <option value="">Config 미연결</option>
                                            {customers.map((cm) => (
                                              <option key={cm.name} value={cm.name}>{cm.name}</option>
                                            ))}
                                          </select>
                                          <input
                                            className="input sm mono"
                                            style={{ width: 210 }}
                                            value={c.apUrl}
                                            placeholder="AP URL (http://...)"
                                            onChange={(e) =>
                                              commitChange((draft) => {
                                                const hit = draft.centers.find((x) => x.id === c.id);
                                                if (hit) hit.apUrl = e.target.value;
                                              })
                                            }
                                          />
                                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                            <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>Profile:</span>
                                            <input
                                              className="input sm mono"
                                              style={{ width: 76 }}
                                              value={c.profileExt || ''}
                                              placeholder={autoProf.ext || oxeDefaults.profExt}
                                              title="수동 Profile 내선 (비워두면 자동)"
                                              onChange={(e) =>
                                                commitChange((draft) => {
                                                  const hit = draft.centers.find((x) => x.id === c.id);
                                                  if (hit) hit.profileExt = e.target.value;
                                                })
                                              }
                                            />
                                            <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>/</span>
                                            <input
                                              className="input sm mono"
                                              style={{ width: 76 }}
                                              value={c.profileLogin || ''}
                                              placeholder={autoProf.login || oxeDefaults.profLogin}
                                              title="수동 Profile CTI (비워두면 자동)"
                                              onChange={(e) =>
                                                commitChange((draft) => {
                                                  const hit = draft.centers.find((x) => x.id === c.id);
                                                  if (hit) hit.profileLogin = e.target.value;
                                                })
                                              }
                                            />
                                          </div>
                                          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5 }}>
                                            <input
                                              type="checkbox"
                                              checked={c.useVQueue}
                                              onChange={(e) =>
                                                commitChange((draft) => {
                                                  const hit = draft.centers.find((x) => x.id === c.id);
                                                  if (hit) hit.useVQueue = e.target.checked;
                                                })
                                              }
                                            />
                                            VQueue
                                          </label>
                                          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5 }}>
                                            <input
                                              type="checkbox"
                                              checked={c.useIvr}
                                              onChange={(e) =>
                                                commitChange((draft) => {
                                                  const hit = draft.centers.find((x) => x.id === c.id);
                                                  if (hit) hit.useIvr = e.target.checked;
                                                })
                                              }
                                            />
                                            IVR
                                          </label>
                                        </>
                                      ) : (
                                        <span className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                                          Config: {c.cmCustomerName || '-'} · VQ: {c.useVQueue ? 'O' : 'X'} · IVR: {c.useIvr ? 'O' : 'X'}
                                        </span>
                                      )}
                                    </div>

                                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
                                      {!editMode &&
                                        (showLegacyCols ||
                                          lines.some(
                                            (ln) =>
                                              ln.legacyIvrRsi ||
                                              ln.legacyIvrPilot ||
                                              ln.legacyIvrQueue ||
                                              ln.legacyIvrPg ||
                                              ln.legacyRsiNote
                                          )) && (
                                          <button
                                            className={`btn xs ${showLegacyCols ? 'primary' : ''}`}
                                            onClick={() => setShowLegacyCols((v) => !v)}
                                            title="구_IVR 레거시 컬럼 5개 표시 토글"
                                          >
                                            {showLegacyCols ? '구_IVR 열 숨김' : '구_IVR 열 표시'}
                                          </button>
                                        )}
                                      <button
                                        className="btn xs primary"
                                        onClick={() =>
                                          onJumpToProvision({
                                            customerName: c.cmCustomerName || c.project,
                                            dnSpec: lines[0]?.phoneExt || '',
                                            ctiSpec: lines[0]?.loginId || '',
                                            entityNo: (lines[0]?.entityNo || '').match(/^\d+/)?.[0] || '',
                                            agentPg: (lines[0]?.agentPg || '').match(/\d+/)?.[0] || '',
                                            nonce: Date.now(),
                                          })
                                        }
                                      >
                                        <ArrowRightCircle size={11} /> 내선·CTI로 전달
                                      </button>
                                      {editMode && (
                                        <>
                                          <button className="btn xs" onClick={() => handleToggleCenterStatusInstant(c)}>
                                            {c.status === 'closed' ? '운영으로 복원' : '업무 종료'}
                                          </button>
                                          <button
                                            className="btn xs primary"
                                            onClick={() =>
                                              commitChange((draft) => {
                                                const hit = draft.centers.find((x) => x.id === c.id);
                                                if (hit) hit.lines.push(emptyLine());
                                              })
                                            }
                                          >
                                            <Plus size={11} /> 회선
                                          </button>
                                          <button className="btn xs danger" onClick={() => handleDeleteCenter(c)}>
                                            <Trash2 size={11} /> 삭제
                                          </button>
                                        </>
                                      )}
                                    </div>
                                  </div>

                                  <div className="table-wrap" style={{ maxHeight: 420, width: '100%', overflowX: 'auto', overflowY: 'auto' }}>
                                    <table className="data-table" style={{ width: 'max-content', minWidth: '100%' }}>
                                      <thead>
                                        <tr>
                                          <th style={{ width: 34 }}>#</th>
                                          {visibleDetailColumns.map((col) => (
                                            <th key={col.key} style={{ minWidth: col.width }}>
                                              {col.label}
                                            </th>
                                          ))}
                                          {editMode && <th>관리</th>}
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {lines.length === 0 ? (
                                          <tr>
                                            <td colSpan={visibleDetailColumns.length + (editMode ? 2 : 1)} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                                              등록된 회선 세부 정보가 없습니다.
                                            </td>
                                          </tr>
                                        ) : (
                                          lines.map((ln, rIdx) => (
                                            <tr key={rIdx}>
                                              <td className="mono">{rIdx + 1}</td>
                                              {visibleDetailColumns.map((col) => {
                                                if (!editMode) {
                                                  const curVal = (ln[col.key] || '').trim();
                                                  const prevVal = rIdx > 0 ? (lines[rIdx - 1][col.key] || '').trim() : '';
                                                  if (rIdx > 0 && curVal !== '' && curVal === prevVal) {
                                                    return null;
                                                  }
                                                  let span = 1;
                                                  if (curVal !== '') {
                                                    while (
                                                      rIdx + span < lines.length &&
                                                      (lines[rIdx + span][col.key] || '').trim() === curVal
                                                    ) {
                                                      span++;
                                                    }
                                                  }
                                                  return (
                                                    <td
                                                      key={col.key}
                                                      rowSpan={span}
                                                      className={col.mono ? 'mono' : ''}
                                                      style={{
                                                        fontSize: 11.5,
                                                        whiteSpace: 'pre-wrap',
                                                        background: span > 1 ? 'var(--surface-alt)' : undefined,
                                                      }}
                                                    >
                                                      {ln[col.key] || ''}
                                                    </td>
                                                  );
                                                }
                                                return (
                                                  <td key={col.key} style={{ padding: 3 }}>
                                                    <input
                                                      className={`input sm ${col.mono ? 'mono' : ''}`}
                                                      style={{ minWidth: col.width - 10 }}
                                                      value={ln[col.key] || ''}
                                                      onChange={(e) =>
                                                        commitChange((draft) => {
                                                          const hit = draft.centers.find((x) => x.id === c.id);
                                                          if (hit && hit.lines[rIdx]) {
                                                            hit.lines[rIdx][col.key] = e.target.value;
                                                          }
                                                        })
                                                      }
                                                    />
                                                  </td>
                                                );
                                              })}
                                              {editMode && (
                                                <td>
                                                  <button
                                                    className="btn xs danger"
                                                    onClick={() =>
                                                      commitChange((draft) => {
                                                        const hit = draft.centers.find((x) => x.id === c.id);
                                                        if (hit) hit.lines.splice(rIdx, 1);
                                                      })
                                                    }
                                                  >
                                                    <Trash2 size={11} />
                                                  </button>
                                                </td>
                                              )}
                                            </tr>
                                          ))
                                        )}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : subTab === 'prompts' ? (
          /* TAB 2: 멘트 목록 (Dedicated Full-Height Single Table) */
          <div key="prompts" className="card is-fit tab-panel-enter" style={{ gap: 8 }}>
            <div className="table-wrap is-fit">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: 80 }}>대역</th>
                    <th style={{ width: 110 }}>구분</th>
                    <th style={{ width: 130 }}>세부 구분</th>
                    <th>멘트 내용</th>
                    <th style={{ width: 95 }}>D.V.G 번호</th>
                    <th style={{ width: 75 }}>시간(s)</th>
                    <th style={{ width: 95 }}>보드</th>
                    <th style={{ width: 180 }}>비고</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredDvg.length === 0 ? (
                    <tr>
                      <td colSpan={8} style={{ textAlign: 'center', padding: 30, color: 'var(--muted)' }}>
                        일치하는 멘트 항목이 없습니다.
                      </td>
                    </tr>
                  ) : (
                    filteredDvg.map((r, idx) => (
                      <tr key={idx}>
                        <td className="mono">{r.band || '-'}</td>
                        <td>{r.category || '-'}</td>
                        <td>{r.subCategory || '-'}</td>
                        <td style={{ whiteSpace: 'pre-wrap', lineHeight: 1.4 }}>{r.content}</td>
                        <td className="mono" style={{ fontWeight: 700, color: 'var(--primary)' }}>{r.dvgNo}</td>
                        <td className="mono">{r.durationSec}</td>
                        <td className="mono">{r.board}</td>
                        <td style={{ color: 'var(--muted)' }}>{r.note}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          /* TAB 3: PRI + (All Remaining Infrastructure Masters Combined) */
          <div
            key="priPlus"
            className={`tab-panel-enter${modeAnim ? ' mode-panel-flash' : ''}`}
            style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 8 }}
          >
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              {(
                [
                  ['all', '전체 보기'],
                  ['pri', 'PRI 현황'],
                  ['entity', 'Entity'],
                  ['ipivr', 'IP IVR'],
                  ['gpa', 'GPA 보드'],
                  ['pbx', 'PBX 보드/IP'],
                  ['mdf', 'MDF 110 Block'],
                ] as [PriSectionFilter, string][]
              ).map(([secKey, secLabel]) => (
                <button
                  key={secKey}
                  className={`btn xs ${priSection === secKey ? 'primary' : ''}`}
                  onClick={() => setPriSection(secKey)}
                >
                  {secLabel}
                </button>
              ))}
            </div>

            <div style={{ flex: 1, minHeight: 0, overflowY: priSection === 'all' ? 'auto' : 'hidden', display: 'flex', flexDirection: 'column', gap: 10 }}>
              {/* Pair 1: PRI + Entity */}
              {(showPriSection('pri', filteredPri.length) || showPriSection('entity', filteredEntities.length)) && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns:
                      showPriSection('pri', filteredPri.length) && showPriSection('entity', filteredEntities.length)
                        ? '1.6fr 1fr'
                        : '1fr',
                    gridTemplateRows: priSection === 'all' ? undefined : 'minmax(0, 1fr)',
                    alignItems: 'start',
                    gap: 10,
                    maxHeight: priCardsMaxHeight,
                    flex: priSection === 'all' ? '0 0 auto' : 1,
                    minHeight: 0,
                  }}
                >
                  {showPriSection('pri', filteredPri.length) && (
                    <div className="card is-fit" style={{ maxHeight: priCardsMaxHeight || '100%' }}>
                      <div className="block-header">
                        <span className="block-title">PRI 현황 ({filteredPri.length}건)</span>
                        {editMode && (
                          <button
                            className="btn xs primary"
                            onClick={() =>
                              commitChange((d) => {
                                d.priTrunks.push({
                                  boardSlot: '', logical: '', tgNew: '', status: '', centerName: '',
                                  trunkGroupName: '', didRange: '', carrier: '', didDod: '',
                                  subscriberNo: '', relayNo: '', openedDate: '', note: '',
                                });
                              })
                            }
                          >
                            + PRI 추가
                          </button>
                        )}
                      </div>
                      <div className="table-wrap is-fit">
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>보드</th><th>Logical</th><th>TG신규</th><th>상태</th><th>사용센터</th>
                              <th>트렁크명</th><th>DID 대역</th><th>사업자</th><th>가입자번호</th><th>비고</th>
                              {editMode && <th></th>}
                            </tr>
                          </thead>
                          <tbody>
                            {filteredPri.map((r, idx) => (
                              <tr key={idx}>
                                {(['boardSlot', 'logical', 'tgNew', 'status', 'centerName', 'trunkGroupName', 'didRange', 'carrier', 'subscriberNo', 'note'] as const).map((k) => (
                                  <td key={k} className={k === 'didRange' || k === 'subscriberNo' ? 'mono' : ''}>
                                    {editMode ? (
                                      <input
                                        className="input sm"
                                        value={r[k] || ''}
                                        onChange={(e) =>
                                          commitChange((d) => {
                                            const realIdx = d.priTrunks.findIndex((_, i) => db.priTrunks[i] === r);
                                            if (realIdx >= 0) d.priTrunks[realIdx][k] = e.target.value;
                                          })
                                        }
                                      />
                                    ) : (
                                      r[k]
                                    )}
                                  </td>
                                ))}
                                {editMode && (
                                  <td>
                                    <button
                                      className="btn xs danger"
                                      onClick={() =>
                                        commitChange((d) => {
                                          const realIdx = db.priTrunks.indexOf(r);
                                          if (realIdx >= 0) d.priTrunks.splice(realIdx, 1);
                                        })
                                      }
                                    >
                                      <Trash2 size={11} />
                                    </button>
                                  </td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {showPriSection('entity', filteredEntities.length) && (
                    <div className="card is-fit" style={{ maxHeight: priCardsMaxHeight || '100%' }}>
                      <div className="block-header">
                        <span className="block-title">Entity 마스터 ({filteredEntities.length}건)</span>
                        {editMode && (
                          <button
                            className="btn xs primary"
                            onClick={() => commitChange((d) => { d.entities.push({ entityNo: '', entityName: '', discNum: '', note: '' }); })}
                          >
                            + Entity 추가
                          </button>
                        )}
                      </div>
                      <div className="table-wrap is-fit">
                        <table className="data-table">
                          <thead>
                            <tr><th>Entity</th><th>엔티티명</th><th>Disc.Num</th><th>비고</th>{editMode && <th></th>}</tr>
                          </thead>
                          <tbody>
                            {filteredEntities.map((r, idx) => (
                              <tr key={idx}>
                                {(['entityNo', 'entityName', 'discNum', 'note'] as const).map((k) => (
                                  <td key={k} className={k === 'entityNo' ? 'mono' : ''}>
                                    {editMode ? (
                                      <input
                                        className="input sm"
                                        value={r[k] || ''}
                                        onChange={(e) =>
                                          commitChange((d) => {
                                            const realIdx = db.entities.indexOf(r);
                                            if (realIdx >= 0) d.entities[realIdx][k] = e.target.value;
                                          })
                                        }
                                      />
                                    ) : (
                                      r[k]
                                    )}
                                  </td>
                                ))}
                                {editMode && (
                                  <td>
                                    <button
                                      className="btn xs danger"
                                      onClick={() => commitChange((d) => { const ri = db.entities.indexOf(r); if (ri >= 0) d.entities.splice(ri, 1); })}
                                    >
                                      <Trash2 size={11} />
                                    </button>
                                  </td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Pair 2: IP IVR + GPA */}
              {(showPriSection('ipivr', filteredIpIvr.length) || showPriSection('gpa', filteredGpa.length)) && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns:
                      showPriSection('ipivr', filteredIpIvr.length) && showPriSection('gpa', filteredGpa.length)
                        ? '1.5fr 1fr'
                        : '1fr',
                    gridTemplateRows: priSection === 'all' ? undefined : 'minmax(0, 1fr)',
                    alignItems: 'start',
                    gap: 10,
                    maxHeight: priCardsMaxHeight,
                    flex: priSection === 'all' ? '0 0 auto' : 1,
                    minHeight: 0,
                  }}
                >
                  {showPriSection('ipivr', filteredIpIvr.length) && (
                    <div className="card is-fit" style={{ maxHeight: priCardsMaxHeight || '100%' }}>
                      <div className="block-header"><span className="block-title">IP IVR 채널 ({filteredIpIvr.length}건)</span></div>
                      <div className="table-wrap is-fit">
                        <table className="data-table">
                          <thead><tr><th>장비명</th><th>신규 IVR DN</th><th>채널수</th><th>센터</th><th>비고</th></tr></thead>
                          <tbody>
                            {filteredIpIvr.map((r, idx) => (
                              <tr key={idx}>
                                <td>{r.deviceName}</td><td className="mono">{r.ivrDn}</td><td className="mono">{r.channelCount}</td><td>{r.centerName}</td><td>{r.note}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {showPriSection('gpa', filteredGpa.length) && (
                    <div className="card is-fit" style={{ maxHeight: priCardsMaxHeight || '100%' }}>
                      <div className="block-header"><span className="block-title">GPA 보드 잔여시간 ({filteredGpa.length}건)</span></div>
                      <div className="table-wrap is-fit">
                        <table className="data-table">
                          <thead><tr><th>GPA 보드 위치</th><th>잔여시간</th><th>비고</th></tr></thead>
                          <tbody>
                            {filteredGpa.map((g, idx) => (
                              <tr key={idx}><td>{g.boardLocation}</td><td className="mono">{g.remainingTime}</td><td>{g.note}</td></tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Pair 3: PBX Hardware + MDF 110 Block */}
              {(showPriSection('pbx', filteredPbx.length) || showPriSection('mdf', filteredMdf.length)) && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns:
                      showPriSection('pbx', filteredPbx.length) && showPriSection('mdf', filteredMdf.length)
                        ? '1fr 1.4fr'
                        : '1fr',
                    gridTemplateRows: priSection === 'all' ? undefined : 'minmax(0, 1fr)',
                    alignItems: 'start',
                    gap: 10,
                    maxHeight: priCardsMaxHeight,
                    flex: priSection === 'all' ? '0 0 auto' : 1,
                    minHeight: 0,
                  }}
                >
                  {showPriSection('pbx', filteredPbx.length) && (
                    <div className="card is-fit" style={{ maxHeight: priCardsMaxHeight || '100%' }}>
                      <div className="block-header"><span className="block-title">PBX 보드 / IP 정보 ({filteredPbx.length}건)</span></div>
                      <div className="table-wrap is-fit">
                        <table className="data-table">
                          <thead><tr><th>PBX SET</th><th>실장 보드</th><th>보드명</th><th>IP 정보</th><th>MAC 정보</th><th>비고</th></tr></thead>
                          <tbody>
                            {filteredPbx.map((h, idx) => (
                              <tr key={idx}>
                                <td>{h.pbxSet}</td><td className="mono">{h.boardSlot}</td><td>{h.boardName}</td>
                                <td className="mono">{h.ipAddress}</td><td className="mono">{h.macAddress}</td><td>{h.note}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {showPriSection('mdf', filteredMdf.length) && (
                    <div className="card is-fit" style={{ maxHeight: priCardsMaxHeight || '100%' }}>
                      <div className="block-header"><span className="block-title">MDF 110 Block ({filteredMdf.length}행)</span></div>
                      <div className="table-wrap is-fit">
                        <table className="data-table">
                          <thead><tr><th>구분 섹션</th><th>행</th><th>단자 / 배선 데이터</th></tr></thead>
                          <tbody>
                            {filteredMdf.map((m, idx) => (
                              <tr key={idx}>
                                <td style={{ fontWeight: 600 }}>{m.section || '-'}</td>
                                <td className="mono">{m.rowIndex}</td>
                                <td className="mono" style={{ fontSize: 11.5 }}>{(m.cells || []).filter(Boolean).join('  |  ')}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {qPri &&
                filteredPri.length + filteredEntities.length + filteredIpIvr.length + filteredGpa.length + filteredPbx.length + filteredMdf.length === 0 && (
                  <div className="card" style={{ padding: 30, textAlign: 'center', color: 'var(--muted)' }}>
                    PRI+ 내에 검색어 '{tabSearch.priPlus}'와 일치하는 데이터가 없습니다.
                  </div>
                )}
            </div>
          </div>
        )}
      </div>
        </div>
      </div>

      {/* Excel-Style Column AutoFilter Popover (상태 / 위치 / AP) */}
      {openColFilter && (
        <div
          ref={filterPopoverRef}
          className="card"
          style={{
            position: 'fixed',
            top: openColFilter.top,
            left: openColFilter.left,
            width: 248,
            zIndex: 1000,
            padding: 10,
            boxShadow: '0 12px 28px rgba(0,0,0,0.28)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          {openColFilter.col === 'status' ? (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 700, fontSize: 12 }}>상태 필터</span>
                <button className="btn xs" onClick={() => setSelectedStatuses(null)}>전체</button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, border: '1px solid var(--border)', borderRadius: 6, padding: 8 }}>
                {STATUS_OPTIONS.map((opt) => {
                  const checked = selectedStatuses === null || selectedStatuses.includes(opt.value);
                  return (
                    <label key={opt.value} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, cursor: 'pointer' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <input type="checkbox" checked={checked} onChange={() => toggleStatusValue(opt.value)} />
                        {opt.label}
                      </span>
                      <span className="chip">{statusCounts[opt.value]}</span>
                    </label>
                  );
                })}
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 5 }}>
                <button className="btn xs" onClick={() => setSelectedStatuses(null)}>필터 해제</button>
                <button className="btn xs primary" onClick={() => setOpenColFilter(null)}>확인</button>
              </div>
            </>
          ) : openColFilter.col === 'location' ? (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 700, fontSize: 12 }}>위치 필터</span>
                <button className="btn xs" onClick={() => setSelectedLocations(null)}>전체</button>
              </div>
              <input
                className="input sm"
                value={locSearch}
                onChange={(e) => setLocSearch(e.target.value)}
                placeholder="위치 검색..."
                autoFocus
              />
              <div style={{ maxHeight: 210, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4, border: '1px solid var(--border)', borderRadius: 6, padding: 6 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, cursor: 'pointer', paddingBottom: 4, borderBottom: '1px solid var(--border)' }}>
                  <input
                    type="checkbox"
                    checked={selectedLocations === null || selectedLocations.length === locations.length}
                    onChange={(e) => setSelectedLocations(e.target.checked ? null : [])}
                  />
                  (모두 선택 · {locations.length})
                </label>
                {locations
                  .filter((l) => !locSearch.trim() || l.toLowerCase().includes(locSearch.trim().toLowerCase()))
                  .map((loc) => {
                    const checked = selectedLocations === null || selectedLocations.includes(loc);
                    return (
                      <label key={loc} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                        <input type="checkbox" checked={checked} onChange={() => toggleLocationValue(loc)} />
                        <span>{loc}</span>
                      </label>
                    );
                  })}
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 5 }}>
                <button className="btn xs" onClick={() => { setSelectedLocations(null); setLocSearch(''); }}>
                  필터 해제
                </button>
                <button className="btn xs primary" onClick={() => setOpenColFilter(null)}>확인</button>
              </div>
            </>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 700, fontSize: 12 }}>AP 사용 여부 필터</span>
                <button className="btn xs" onClick={() => { setApShowUsed(true); setApShowUnused(true); }}>전체</button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, border: '1px solid var(--border)', borderRadius: 6, padding: 8 }}>
                <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, cursor: 'pointer' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <input type="checkbox" checked={apShowUsed} onChange={(e) => setApShowUsed(e.target.checked)} />
                    사용 (AP 링크 있음)
                  </span>
                  <span className="chip">{apCounts.used}</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, cursor: 'pointer' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <input type="checkbox" checked={apShowUnused} onChange={(e) => setApShowUnused(e.target.checked)} />
                    미사용 (AP 없음)
                  </span>
                  <span className="chip">{apCounts.unused}</span>
                </label>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 5 }}>
                <button className="btn xs" onClick={() => { setApShowUsed(true); setApShowUnused(true); }}>
                  필터 해제
                </button>
                <button className="btn xs primary" onClick={() => setOpenColFilter(null)}>확인</button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};

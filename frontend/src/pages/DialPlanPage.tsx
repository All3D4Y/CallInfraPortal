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
} from 'lucide-react';
import { api } from '../api/client';
import { useToast } from '../components/Toast';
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

const LINE_COLUMNS: { key: keyof DialPlanLineDto; label: string; width: number; mono?: boolean }[] = [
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
  { key: 'legacyIvrRsi', label: '구_IVR_RSI', width: 100, mono: true },
  { key: 'legacyIvrPilot', label: '구_IVR_Pilot', width: 100, mono: true },
  { key: 'legacyIvrQueue', label: '구_IVR_Queue', width: 100, mono: true },
  { key: 'legacyIvrPg', label: '구_IVR_PG', width: 95, mono: true },
  { key: 'legacyRsiNote', label: '구_RSI특징', width: 150 },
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
  const vals = Array.from(
    new Set(lines.map((l) => (l[key] || '').trim()).filter(Boolean))
  );
  if (vals.length === 0) return '-';
  if (vals.length === 1) return vals[0];
  return `${vals[0]} (+${vals.length - 1})`;
}

function extractNumericHyphen(raw: string, stripParens = false): string {
  if (!raw) return '';
  let s = raw.trim();
  if (!s) return '';
  if (stripParens) {
    s = s.replace(/\([^)]*\)/g, ' ');
  }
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
  const rawVals = Array.from(
    new Set(lines.map((l) => (l[key] || '').trim()).filter(Boolean))
  );
  const tooltip = rawVals.join(' / ');
  const cleanVals = Array.from(
    new Set(
      lines
        .map((l) => extractNumericHyphen(l[key] || '', key === 'entityNo'))
        .filter(Boolean)
    )
  );
  if (cleanVals.length === 0) return { text: '-', tooltip };
  return { text: cleanVals[0], tooltip };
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
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [subTab, setSubTab] = useState<'dialplan' | 'pri' | 'ivr' | 'hw'>('dialplan');
  const [statusFilter, setStatusFilter] = useState<'active' | 'test' | 'closed' | 'all'>('active');
  const [dvgBand, setDvgBand] = useState<'all' | '700' | '800' | '900' | '1800'>('all');
  const [selectedLocations, setSelectedLocations] = useState<string[] | null>(null);
  const [locSearch, setLocSearch] = useState('');
  const [apShowUsed, setApShowUsed] = useState(true);
  const [apShowUnused, setApShowUnused] = useState(true);
  const [openColFilter, setOpenColFilter] = useState<{
    col: 'location' | 'ap';
    top: number;
    left: number;
  } | null>(null);
  const [search, setSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [importMenuOpen, setImportMenuOpen] = useState(false);
  const outerWrapRef = useRef<HTMLDivElement>(null);
  const filterPopoverRef = useRef<HTMLDivElement>(null);
  const [outerWrapWidth, setOuterWrapWidth] = useState<number>(0);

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

  // Global keyboard shortcuts Ctrl+Z / Ctrl+Y / Ctrl+S while visible & editing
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

  const counts = useMemo(() => {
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
      if (statusFilter !== 'all' && c.status !== statusFilter) return;
      if ((c.apUrl || '').trim()) used++;
      else unused++;
    });
    return { used, unused };
  }, [db, statusFilter]);

  const hasActiveFilter =
    statusFilter !== 'active' ||
    selectedLocations !== null ||
    !apShowUsed ||
    !apShowUnused ||
    dvgBand !== 'all' ||
    search.trim() !== '';

  const resetAllFilters = () => {
    setStatusFilter('active');
    setSelectedLocations(null);
    setLocSearch('');
    setApShowUsed(true);
    setApShowUnused(true);
    setDvgBand('all');
    setSearch('');
    setOpenColFilter(null);
  };

  const toggleLocationValue = (locVal: string) => {
    const current = selectedLocations === null ? [...locations] : [...selectedLocations];
    const next = current.includes(locVal)
      ? current.filter((x) => x !== locVal)
      : [...current, locVal];
    setSelectedLocations(next.length === locations.length ? null : next);
  };

  const toggleColFilterMenu = (col: 'location' | 'ap', e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    setOpenColFilter((prev) =>
      prev && prev.col === col
        ? null
        : {
            col,
            top: Math.min(rect.bottom + 4, window.innerHeight - 320),
            left: Math.min(Math.max(8, rect.left - 80), window.innerWidth - 260),
          }
    );
  };

  const filteredCenters = useMemo(() => {
    if (!db) return [];
    const q = search.trim().toLowerCase();
    return db.centers.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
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
        c.notes.toLowerCase().includes(q)
      ) {
        return true;
      }
      return (c.lines || []).some((ln) =>
        Object.values(ln).some((v) => String(v || '').toLowerCase().includes(q))
      );
    });
  }, [db, statusFilter, selectedLocations, apShowUsed, apShowUnused, search]);

  const filteredPri = useMemo(() => {
    if (!db) return [];
    const q = search.trim().toLowerCase();
    if (!q) return db.priTrunks;
    return db.priTrunks.filter((r) => Object.values(r).some((v) => String(v || '').toLowerCase().includes(q)));
  }, [db, search]);

  const filteredEntities = useMemo(() => {
    if (!db) return [];
    const q = search.trim().toLowerCase();
    if (!q) return db.entities;
    return db.entities.filter((r) => Object.values(r).some((v) => String(v || '').toLowerCase().includes(q)));
  }, [db, search]);

  const filteredIpIvr = useMemo(() => {
    if (!db) return [];
    const q = search.trim().toLowerCase();
    if (!q) return db.ipIvrChannels;
    return db.ipIvrChannels.filter((r) => Object.values(r).some((v) => String(v || '').toLowerCase().includes(q)));
  }, [db, search]);

  const filteredDvg = useMemo(() => {
    if (!db) return [];
    const q = search.trim().toLowerCase();
    return db.dvgPrompts.filter((r) => {
      if (dvgBand !== 'all') {
        const b = (r.band || '') + ' ' + (r.dvgNo || '');
        if (!b.includes(dvgBand)) return false;
      }
      if (!q) return true;
      return Object.values(r).some((v) => String(v || '').toLowerCase().includes(q));
    });
  }, [db, dvgBand, search]);

  useEffect(() => {
    if (!canWrite && editMode) setEditMode(false);
  }, [canWrite, editMode]);

  const handleToggleMode = (wantEdit: boolean) => {
    if (wantEdit && !canWrite) {
      notify('선번장 편집 권한(dialplan.write)이 없습니다.', 'warn');
      return;
    }
    if (wantEdit === editMode) return;
    if (!wantEdit && dirty) {
      if (!window.confirm('저장하지 않은 편집 내용이 있습니다. 저장하지 않고 조회 모드로 전환하면 변경사항이 유지되지 않거나 되돌려집니다. 계속하시겠습니까?')) {
        return;
      }
      if (savedDb) setDb(cloneDb(savedDb));
      setUndoStack([]);
      setRedoStack([]);
      setDirty(false);
    }
    setEditMode(wantEdit);
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!window.confirm(`'${file.name}' 파일을 선번장 DB로 가져오시겠습니까?\n(현재 DB는 PostgreSQL 자동 백업 후 대체됩니다.)`)) {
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
      setDb((prev) =>
        prev ? { ...prev, centers: prev.centers.map((x) => (x.id === c.id ? updated : x)) } : prev
      );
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <input
        ref={fileInputRef}
        type="file"
        accept={importKind === 'xlsx' ? '.xlsx,.xls' : importKind === 'csv' ? '.csv' : '.json'}
        style={{ display: 'none' }}
        onChange={handleUploadFile}
      />

      {/* 3-Column Sub-Header Bar (WPF faithful) */}
      <div className="sub-header" style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center' }}>
        <div className="block-title-group">
          <span className="block-accent" />
          <span className="block-title">선번장 관리</span>
          <span className={`pill ${dirty ? 'warn' : editMode ? 'ok' : ''}`}>
            {editMode ? (dirty ? '편집 중 (미저장)' : '편집 모드') : '조회 모드 (잠금)'}
          </span>
        </div>

        <div
          className="segmented"
          style={{ borderColor: 'var(--primary)', borderWidth: 1.5, padding: 3 }}
        >
          <button
            className={`segmented-btn ${!editMode ? 'active' : ''}`}
            onClick={() => handleToggleMode(false)}
          >
            <Lock size={11} style={{ marginRight: 4, verticalAlign: 'middle' }} />
            조회 모드 (잠금)
          </button>
          {canWrite && (
            <button
              className={`segmented-btn ${editMode ? 'active' : ''}`}
              onClick={() => handleToggleMode(true)}
            >
              <Pencil size={11} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              편집 모드
            </button>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 5, flexWrap: 'wrap' }}>
          {canWrite && editMode && (
            <>
              <button className="btn sm" disabled={undoStack.length === 0} onClick={handleUndo} title="실행 취소 (Ctrl+Z)">
                <Undo2 size={12} /> 취소
              </button>
              <button className="btn sm" disabled={redoStack.length === 0} onClick={handleRedo} title="다시 실행 (Ctrl+Y)">
                <Redo2 size={12} /> 재실행
              </button>
              <button className="btn sm warn" disabled={!dirty} onClick={handleRevertAll}>
                <RotateCcw size={12} /> 되돌리기
              </button>
              <button className="btn sm primary" disabled={!dirty || saving} onClick={handleSaveAll} title="저장 + 자동 백업 (Ctrl+S)">
                <Save size={12} /> {saving ? '저장 중...' : '변경사항 저장'}
              </button>
            </>
          )}
          <button className="btn sm" onClick={onOpenBackups}>
            <History size={12} /> {canWrite ? '백업 복원' : '백업 이력'}
          </button>
        </div>
      </div>

      {/* Edit Mode Banner */}
      {editMode && (
        <div
          style={{
            margin: '8px 12px 0',
            padding: '6px 12px',
            borderRadius: 6,
            background: 'var(--chip-bg)',
            border: '1px solid var(--primary)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: 12,
          }}
        >
          <span style={{ fontWeight: 600 }}>
            편집 모드 활성화됨 — 표 셀 수정, 라인 추가/삭제, AP 주소 변경 후 '변경사항 저장'을 누르세요.
          </span>
          <span style={{ color: 'var(--muted)', fontSize: 11.5 }}>
            Ctrl+Z 실행 취소 · Ctrl+Y 다시 실행 · Ctrl+S 저장 (Undo {undoStack.length})
          </span>
        </div>
      )}

      {/* Sub-Tabs + Global Actions */}
      <div
        className="card"
        style={{
          margin: '8px 12px',
          padding: '8px 10px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button className={`btn sm ${subTab === 'dialplan' ? 'primary' : ''}`} onClick={() => setSubTab('dialplan')}>
            Dial-Plan (센터별)
          </button>
          <button className={`btn sm ${subTab === 'pri' ? 'primary' : ''}`} onClick={() => setSubTab('pri')}>
            PRI · Entity 마스터
          </button>
          <button className={`btn sm ${subTab === 'ivr' ? 'primary' : ''}`} onClick={() => setSubTab('ivr')}>
            IP IVR · D.V.G 멘트
          </button>
          <button className={`btn sm ${subTab === 'hw' ? 'primary' : ''}`} onClick={() => setSubTab('hw')}>
            PBX 보드 · 110 Block
          </button>
        </div>

        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', position: 'relative' }}>
          <button className="btn sm" onClick={onOpenEmptyNumbers}>빈 번호 찾기</button>
          {canWrite && (
            <>
              <button className="btn sm primary" onClick={onOpenCenterAdd}>+ 센터 추가</button>

              <div style={{ position: 'relative' }}>
                <button className="btn sm" onClick={() => { setImportMenuOpen((v) => !v); setExportMenuOpen(false); }}>
                  <Upload size={12} /> 가져오기 ▾
                </button>
                {importMenuOpen && (
                  <div
                    className="card"
                    style={{
                      position: 'absolute',
                      right: 0,
                      top: 32,
                      zIndex: 30,
                      width: 190,
                      padding: 6,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                      boxShadow: '0 10px 24px rgba(0,0,0,0.2)',
                    }}
                  >
                    <button className="btn sm" onClick={() => triggerImport('xlsx')}>Excel 통합본 (.xlsx)</button>
                    <button className="btn sm" onClick={() => triggerImport('csv')}>CSV 가져오기 (.csv)</button>
                    <button className="btn sm" onClick={() => triggerImport('json')}>JSON 백업 가져오기 (.json)</button>
                  </div>
                )}
              </div>
            </>
          )}

          <div style={{ position: 'relative' }}>
            <button className="btn sm oxe" onClick={() => { setExportMenuOpen((v) => !v); setImportMenuOpen(false); }}>
              <Download size={12} /> 내보내기 ▾
            </button>
            {exportMenuOpen && (
              <div
                className="card"
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 32,
                  zIndex: 30,
                  width: 210,
                  padding: 6,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  boxShadow: '0 10px 24px rgba(0,0,0,0.2)',
                }}
              >
                <button
                  className="btn sm"
                  onClick={() => {
                    setExportMenuOpen(false);
                    api.exportDialPlanXlsx().catch((e) => notify(e.message, 'err'));
                  }}
                >
                  Excel 9시트 통합 (.xlsx)
                </button>
                <button
                  className="btn sm"
                  onClick={() => {
                    setExportMenuOpen(false);
                    api.exportDialPlanCsv().catch((e) => notify(e.message, 'err'));
                  }}
                >
                  Dial-Plan CSV (.csv)
                </button>
                <button
                  className="btn sm"
                  onClick={() => {
                    setExportMenuOpen(false);
                    api.exportDialPlanJson().catch((e) => notify(e.message, 'err'));
                  }}
                >
                  JSON 전체 DB (.json)
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div
        className="card"
        style={{
          margin: '0 12px 8px',
          padding: '7px 10px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {subTab === 'dialplan' && (
            <div style={{ display: 'flex', gap: 4 }}>
              <button className={`btn sm ${statusFilter === 'active' ? 'primary' : ''}`} onClick={() => setStatusFilter('active')}>
                운영 중 ({counts.active})
              </button>
              <button className={`btn sm ${statusFilter === 'test' ? 'primary' : ''}`} onClick={() => setStatusFilter('test')}>
                테스트용 ({counts.test})
              </button>
              <button className={`btn sm ${statusFilter === 'closed' ? 'primary' : ''}`} onClick={() => setStatusFilter('closed')}>
                업무 종료 ({counts.closed})
              </button>
              <button className={`btn sm ${statusFilter === 'all' ? 'primary' : ''}`} onClick={() => setStatusFilter('all')}>
                전체 ({counts.all})
              </button>
            </div>
          )}

          {subTab === 'ivr' && (
            <div style={{ display: 'flex', gap: 4 }}>
              {(['all', '700', '800', '900', '1800'] as const).map((band) => (
                <button key={band} className={`btn sm ${dvgBand === band ? 'primary' : ''}`} onClick={() => setDvgBand(band)}>
                  {band === 'all' ? '멘트 전체' : band === '1800' ? '1800~' : `${band}~${parseInt(band, 10) + 99}`}
                </button>
              ))}
            </div>
          )}

          {subTab === 'dialplan' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
              {selectedLocations !== null && (
                <button
                  className="btn xs primary"
                  onClick={() => setSelectedLocations(null)}
                  title="위치 필터 해제"
                >
                  위치: {selectedLocations.length}개 선택 ×
                </button>
              )}
              {(!apShowUsed || !apShowUnused) && (
                <button
                  className="btn xs primary"
                  onClick={() => { setApShowUsed(true); setApShowUnused(true); }}
                  title="AP 필터 해제"
                >
                  AP: {apShowUsed && !apShowUnused ? '사용만' : !apShowUsed && apShowUnused ? '미사용만' : '없음'} ×
                </button>
              )}
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <div style={{ position: 'relative' }}>
              <Search size={13} style={{ position: 'absolute', left: 8, top: 8, color: 'var(--muted)' }} />
              <input
                className="input sm"
                style={{ width: 270, paddingLeft: 26 }}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape') setSearch(''); }}
                placeholder="센터명, 대표번호, 착신, RSI, PG, 내선, Entity 검색"
              />
            </div>
            <button
              className={`btn sm ${hasActiveFilter ? 'warn' : ''}`}
              disabled={!hasActiveFilter}
              onClick={resetAllFilters}
              title="상태(운영 중), 위치, AP, 검색어를 기본 상태로 초기화"
            >
              <RotateCcw size={12} /> 필터 초기화
            </button>
          </div>
        </div>

        <span style={{ fontSize: 12, color: 'var(--muted)' }}>
          {subTab === 'dialplan' && `표시 ${filteredCenters.length} / 전체 ${counts.all}개 센터`}
          {subTab === 'pri' && `PRI ${filteredPri.length}건 · Entity ${filteredEntities.length}건`}
          {subTab === 'ivr' && `IP-IVR ${filteredIpIvr.length}건 · D.V.G ${filteredDvg.length}건`}
          {subTab === 'hw' && `PBX 보드 ${db?.pbxHardware.length || 0}건 · MDF ${db?.mdfBlocks.length || 0}행`}
        </span>
      </div>

      {/* Main Content */}
      <div style={{ flex: 1, minHeight: 0, minWidth: 0, margin: '0 12px 12px', display: 'flex', flexDirection: 'column' }}>
        {loading || !db ? (
          <div className="card" style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>
            선번장 데이터베이스 불러오는 중...
          </div>
        ) : subTab === 'dialplan' ? (
          <div ref={outerWrapRef} className="table-wrap" style={{ flex: 1, minWidth: 0 }}>
            <table className="data-table centered">
              <thead>
                <tr>
                  <th style={{ width: 32 }}></th>
                  <th>상태</th>
                  <th>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <span>위치</span>
                      <button
                        type="button"
                        className={`btn xs ${selectedLocations !== null ? 'primary' : ''}`}
                        style={{ height: 19, padding: '0 4px' }}
                        onClick={(e) => toggleColFilterMenu('location', e)}
                        title="위치별 필터 (엑셀 필터)"
                      >
                        <Filter size={10} />
                      </button>
                    </div>
                  </th>
                  <th>프로젝트 (센터명)</th>
                  <th>세부업무</th>
                  <th>대표번호</th>
                  <th>Entity NO</th>
                  <th>Agent PG</th>
                  <th>Phone 내선</th>
                  <th>Login-ID</th>
                  <th>라인</th>
                  <th>Config 연동</th>
                  <th>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <span>AP</span>
                      <button
                        type="button"
                        className={`btn xs ${!apShowUsed || !apShowUnused ? 'primary' : ''}`}
                        style={{ height: 19, padding: '0 4px' }}
                        onClick={(e) => toggleColFilterMenu('ap', e)}
                        title="AP 사용 여부 필터 (엑셀 필터)"
                      >
                        <Filter size={10} />
                      </button>
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredCenters.map((c) => {
                  const isExp = Boolean(expandedIds[c.id]);
                  const lines = c.lines || [];
                  const mainNum = summarizeNumericField(lines, 'mainNumber');
                  const entityNum = summarizeNumericField(lines, 'entityNo');
                  const agentPgNum = summarizeNumericField(lines, 'agentPg');
                  const phoneExtNum = summarizeNumericField(lines, 'phoneExt');
                  const loginIdNum = summarizeNumericField(lines, 'loginId');
                  return (
                    <React.Fragment key={c.id}>
                      <tr
                        className={isExp ? 'selected-row' : ''}
                        onClick={() => setExpandedIds((p) => ({ ...p, [c.id]: !isExp }))}
                        style={{
                          cursor: 'pointer',
                          color: c.status === 'closed' ? 'var(--muted)' : 'var(--text)',
                        }}
                      >
                        <td>{isExp ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</td>
                        <td>{statusBadge(c.status)}</td>
                        <td>{c.location || '-'}</td>
                        <td style={{ fontWeight: 700 }}>{c.project}</td>
                        <td>{summarizeField(lines, 'subTask')}</td>
                        <td className="mono" title={mainNum.tooltip}>{mainNum.text}</td>
                        <td className="mono" title={entityNum.tooltip}>{entityNum.text}</td>
                        <td className="mono" title={agentPgNum.tooltip}>{agentPgNum.text}</td>
                        <td className="mono" title={phoneExtNum.tooltip}>{phoneExtNum.text}</td>
                        <td className="mono" title={loginIdNum.tooltip}>{loginIdNum.text}</td>
                        <td className="mono">{lines.length}</td>
                        <td>
                          {c.cmCustomerName ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 600 }}>
                              <span
                                style={{
                                  width: 6,
                                  height: 6,
                                  borderRadius: '50%',
                                  background: 'var(--oxe)',
                                }}
                              />
                              {c.cmCustomerName}
                            </span>
                          ) : (
                            <span style={{ color: 'var(--muted)' }}>미연결</span>
                          )}
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          {c.apUrl ? (
                            <div style={{ display: 'inline-flex', gap: 3 }}>
                              <button
                                className="btn xs"
                                title={c.apUrl}
                                onClick={() => openApLink(c.apUrl)}
                              >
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

                      {/* INLINE EXPAND DETAIL PANEL */}
                      {isExp && (
                        <tr>
                          <td colSpan={13} style={{ padding: 0, background: 'var(--app-bg)', textAlign: 'left' }}>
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
                              <div className="card" style={{ borderColor: 'var(--primary)', width: '100%', boxSizing: 'border-box', overflow: 'hidden' }}>
                              <div
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  flexWrap: 'wrap',
                                  gap: 10,
                                  marginBottom: 10,
                                  paddingBottom: 8,
                                  borderBottom: '1px solid var(--border)',
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                  <span style={{ fontWeight: 800, fontSize: 14 }}>{c.project}</span>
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
                                        style={{ width: 220 }}
                                        value={c.apUrl}
                                        placeholder="AP URL (http://...)"
                                        onChange={(e) =>
                                          commitChange((draft) => {
                                            const hit = draft.centers.find((x) => x.id === c.id);
                                            if (hit) hit.apUrl = e.target.value;
                                          })
                                        }
                                      />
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
                                      Config: {c.cmCustomerName || '-'} · VQueue: {c.useVQueue ? 'O' : 'X'} · IVR: {c.useIvr ? 'O' : 'X'}
                                    </span>
                                  )}
                                </div>

                                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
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
                                        {c.status === 'closed' ? '운영으로 복원' : '업무 종료 처리'}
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
                                        <Plus size={11} /> 회선 추가
                                      </button>
                                      <button className="btn xs danger" onClick={() => handleDeleteCenter(c)}>
                                        <Trash2 size={11} /> 센터 삭제
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>

                              {/* 24-column Detail Line Table with Vertical Identical Cell Merge in View Mode */}
                              <div className="table-wrap" style={{ maxHeight: 420, width: '100%', overflowX: 'auto', overflowY: 'auto' }}>
                                <table className="data-table" style={{ width: 'max-content', minWidth: '100%' }}>
                                  <thead>
                                    <tr>
                                      <th style={{ width: 34 }}>#</th>
                                      {LINE_COLUMNS.map((col) => (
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
                                        <td colSpan={LINE_COLUMNS.length + (editMode ? 2 : 1)} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                                          등록된 회선 세부 정보가 없습니다.
                                        </td>
                                      </tr>
                                    ) : (
                                      lines.map((ln, rIdx) => (
                                        <tr key={rIdx}>
                                          <td className="mono">{rIdx + 1}</td>
                                          {LINE_COLUMNS.map((col) => {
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
                })}
              </tbody>
            </table>
          </div>
        ) : subTab === 'pri' ? (
          <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '1.6fr 1fr', gap: 10 }}>
            <div className="card" style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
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
              <div className="table-wrap" style={{ flex: 1 }}>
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

            <div className="card" style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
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
              <div className="table-wrap" style={{ flex: 1 }}>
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
          </div>
        ) : subTab === 'ivr' ? (
          <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: 10 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0 }}>
              <div className="card" style={{ flex: 1.4, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                <div className="block-header"><span className="block-title">IP IVR 채널 ({filteredIpIvr.length}건)</span></div>
                <div className="table-wrap" style={{ flex: 1 }}>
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
              <div className="card" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                <div className="block-header"><span className="block-title">GPA 보드 잔여시간 ({db.gpaBoards.length}건)</span></div>
                <div className="table-wrap" style={{ flex: 1 }}>
                  <table className="data-table">
                    <thead><tr><th>GPA 보드 위치</th><th>잔여시간</th><th>비고</th></tr></thead>
                    <tbody>
                      {db.gpaBoards.map((g, idx) => (
                        <tr key={idx}><td>{g.boardLocation}</td><td className="mono">{g.remainingTime}</td><td>{g.note}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="card" style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
              <div className="block-header"><span className="block-title">D.V.G 멘트 목록 ({filteredDvg.length}건)</span></div>
              <div className="table-wrap" style={{ flex: 1 }}>
                <table className="data-table">
                  <thead><tr><th>대역</th><th>구분</th><th>세부</th><th>내용</th><th>D.V.G</th><th>시간(s)</th><th>보드</th><th>비고</th></tr></thead>
                  <tbody>
                    {filteredDvg.map((r, idx) => (
                      <tr key={idx}>
                        <td className="mono">{r.band}</td><td>{r.category}</td><td>{r.subCategory}</td>
                        <td>{r.content}</td><td className="mono" style={{ fontWeight: 700 }}>{r.dvgNo}</td>
                        <td className="mono">{r.durationSec}</td><td>{r.board}</td><td>{r.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
          <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 10 }}>
            <div className="card" style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
              <div className="block-header"><span className="block-title">PBX 보드 / IP 정보 ({db.pbxHardware.length}건)</span></div>
              <div className="table-wrap" style={{ flex: 1 }}>
                <table className="data-table">
                  <thead><tr><th>PBX SET</th><th>실장 보드</th><th>보드명</th><th>IP 정보</th><th>MAC 정보</th><th>비고</th></tr></thead>
                  <tbody>
                    {db.pbxHardware.map((h, idx) => (
                      <tr key={idx}>
                        <td>{h.pbxSet}</td><td className="mono">{h.boardSlot}</td><td>{h.boardName}</td>
                        <td className="mono">{h.ipAddress}</td><td className="mono">{h.macAddress}</td><td>{h.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card" style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
              <div className="block-header"><span className="block-title">MDF 110 Block ({db.mdfBlocks.length}행)</span></div>
              <div className="table-wrap" style={{ flex: 1 }}>
                <table className="data-table">
                  <thead><tr><th>구분 섹션</th><th>행</th><th>단자 / 배선 데이터</th></tr></thead>
                  <tbody>
                    {db.mdfBlocks.map((m, idx) => (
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
          </div>
        )}
      </div>

      {/* Excel-Style Column AutoFilter Popover */}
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
          {openColFilter.col === 'location' ? (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 700, fontSize: 12 }}>위치 필터 (Excel)</span>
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
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleLocationValue(loc)}
                        />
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
                    <input
                      type="checkbox"
                      checked={apShowUsed}
                      onChange={(e) => setApShowUsed(e.target.checked)}
                    />
                    사용 (AP 링크 있음)
                  </span>
                  <span className="chip">{apCounts.used}</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, cursor: 'pointer' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <input
                      type="checkbox"
                      checked={apShowUnused}
                      onChange={(e) => setApShowUnused(e.target.checked)}
                    />
                    미사용 (AP 없음)
                  </span>
                  <span className="chip">{apCounts.unused}</span>
                </label>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 5 }}>
                <button
                  className="btn xs"
                  onClick={() => { setApShowUsed(true); setApShowUnused(true); }}
                >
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

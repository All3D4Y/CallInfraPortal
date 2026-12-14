import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Building2,
  Check,
  CheckCircle2,
  ChevronRight,
  Edit3,
  KeyRound,
  Layers,
  Lock,
  LogOut,
  RefreshCw,
  RotateCcw,
  Sliders,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { CenterPickerModal } from '../components/CenterPickerModal';
import { ActiveSessionsModal, formatRelativeSecKo } from '../components/modals/ActiveSessionsModal';
import { AffiliationSettingsPanel, PORTAL_PERMISSION_ROWS } from '../components/admin/AffiliationSettingsPanel';
import {
  ActiveSessionDto,
  ActiveSessionsResponse,
  AffiliationMajorDto,
  AffiliationSubDto,
  CustomerDto,
  UserInfo,
} from '../types/portal';

interface AdminUsersProps {
  onRbacChanged?: () => void;
}

interface PermSwitchRowProps {
  checked: boolean;
  disabled?: boolean;
  title: string;
  description?: string;
  onToggle: () => void;
}

const PermSwitchRow: React.FC<PermSwitchRowProps> = ({
  checked,
  disabled = false,
  title,
  description,
  onToggle,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    className={`user-perm-switch-row${checked ? ' is-on' : ''}`}
    onClick={onToggle}
  >
    <div className="user-perm-switch-meta">
      <span className="user-perm-switch-title">{title}</span>
      {description && <span className="user-perm-switch-desc">{description}</span>}
    </div>
    <div className="user-perm-switch-ctrl">
      <span className="user-perm-switch-state">{checked ? 'ON' : 'OFF'}</span>
      <span className="prov-switch-track">
        <span className="prov-switch-thumb" />
      </span>
    </div>
  </button>
);

export const AdminUsersPage: React.FC<AdminUsersProps> = ({ onRbacChanged }) => {
  const { user, refreshUser } = useAuth();
  const { notify } = useToast();

  const [subTab, setSubTab] = useState<'users' | 'affiliations'>('users');
  const [users, setUsers] = useState<UserInfo[]>([]);
  const [catalog, setCatalog] = useState<AffiliationMajorDto[]>([]);
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [savingCatalog, setSavingCatalog] = useState(false);

  // Create Account Progressive Disclosure Popup
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createMajorId, setCreateMajorId] = useState('');
  const [createSubId, setCreateSubId] = useState('');
  const [affNavDir, setAffNavDir] = useState<'none' | 'forward' | 'back'>('none');
  const [createAssignedCustomers, setCreateAssignedCustomers] = useState<string[]>([]);
  const [createAllowAgentGroup, setCreateAllowAgentGroup] = useState(false);
  const [createAllowApInfo, setCreateAllowApInfo] = useState(false);
  const [createAllowUnusedRead, setCreateAllowUnusedRead] = useState(false);
  const [createCenterPopupOpen, setCreateCenterPopupOpen] = useState(false);
  const [createUsername, setCreateUsername] = useState('');
  const [createDisplayName, setCreateDisplayName] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const createDisplayInputRef = React.useRef<HTMLInputElement | null>(null);

  // Assigned centers modal editor (centerScoped affiliations only)
  const [scopeModalUser, setScopeModalUser] = useState<UserInfo | null>(null);
  const [scopeCustomers, setScopeCustomers] = useState<string[]>([]);
  const [scopeAllowAgentGroup, setScopeAllowAgentGroup] = useState(false);
  const [scopeAllowApInfo, setScopeAllowApInfo] = useState(false);
  const [scopeAllowUnusedRead, setScopeAllowUnusedRead] = useState(false);
  const [scopeCenterPopupOpen, setScopeCenterPopupOpen] = useState(false);
  const [savingScope, setSavingScope] = useState(false);

  // Password reset modal
  const [pwResetUser, setPwResetUser] = useState<UserInfo | null>(null);
  const [pwResetMode, setPwResetMode] = useState<'initial' | 'temp'>('initial');
  const [pwResetTemp, setPwResetTemp] = useState('');
  const [pwResetBusy, setPwResetBusy] = useState(false);

  // Delete / Restore confirmation modals
  const [deleteTargetState, setDeleteTargetState] = useState<{ user: UserInfo; permanent: boolean } | null>(null);
  const [restoreTargetUser, setRestoreTargetUser] = useState<UserInfo | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [usersLoadedAtMs, setUsersLoadedAtMs] = useState<number>(() => Date.now());
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Edit Account Info modal
  const [editModalUser, setEditModalUser] = useState<UserInfo | null>(null);
  const [editUsername, setEditUsername] = useState('');
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editMajorId, setEditMajorId] = useState('');
  const [editSubId, setEditSubId] = useState('');
  const [editIsActive, setEditIsActive] = useState(true);
  const [editAssignedCustomers, setEditAssignedCustomers] = useState<string[]>([]);
  const [editAllowAgentGroup, setEditAllowAgentGroup] = useState(false);
  const [editAllowApInfo, setEditAllowApInfo] = useState(false);
  const [editAllowUnusedRead, setEditAllowUnusedRead] = useState(false);
  const [editCenterPopupOpen, setEditCenterPopupOpen] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // Per-user fine-grained permissions override modal
  const [permModalUser, setPermModalUser] = useState<UserInfo | null>(null);
  const [permDraftOverrides, setPermDraftOverrides] = useState<Record<string, boolean>>({});
  const [savingPerms, setSavingPerms] = useState(false);

  // Live active sessions presence & filter
  const [activeSessions, setActiveSessions] = useState<ActiveSessionsResponse | null>(null);
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [sessionsModalOpen, setSessionsModalOpen] = useState(false);
  const [kickConfirmUser, setKickConfirmUser] = useState<string | null>(null);
  const [kickingUser, setKickingUser] = useState<string | null>(null);

  const loadActiveSessions = async () => {
    try {
      const res = await api.getActiveSessions();
      setActiveSessions(res);
    } catch {
      // ignore transient poll errors
    }
  };

  const loadAll = async () => {
    setLoading(true);
    try {
      const [list, affs, custList, live] = await Promise.all([
        api.listUsers(),
        api.getAffiliations(),
        api.listCustomers().catch(() => []),
        api.getActiveSessions().catch(() => null),
      ]);
      setUsers(list);
      setCatalog(Array.isArray(affs) ? affs : []);
      setCustomers(Array.isArray(custList) ? custList : []);
      if (live) setActiveSessions(live);
      setUsersLoadedAtMs(Date.now());
      setNowMs(Date.now());
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (user?.role === 'ADMIN') loadAll();
  }, [user]);

  useEffect(() => {
    if (user?.role !== 'ADMIN') return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadActiveSessions();
      }
    }, 15_000);
    return () => window.clearInterval(id);
  }, [user?.role]);

  const sessionByUser = useMemo(() => {
    const map = new Map<string, ActiveSessionDto>();
    (activeSessions?.sessions || []).forEach((s) => {
      map.set(s.username.toLowerCase(), s);
    });
    return map;
  }, [activeSessions]);

  const displayedUsers = useMemo(() => {
    if (!onlineOnly) return users;
    return users.filter((u) => sessionByUser.has(u.username.toLowerCase()));
  }, [users, onlineOnly, sessionByUser]);

  const handleInlineForceLogout = async (username: string) => {
    setKickingUser(username);
    try {
      const resp = await api.forceLogoutSession(username);
      notify(resp?.message || `${username} 세션을 종료했습니다.`, 'ok');
      setKickConfirmUser(null);
      await loadActiveSessions();
    } catch (e: any) {
      notify(e?.message || '강제 로그아웃 실패', 'err');
    } finally {
      setKickingUser(null);
    }
  };

  const subLookup = useMemo(() => {
    const map = new Map<string, { major: AffiliationMajorDto; sub: AffiliationSubDto }>();
    catalog.forEach((m) => {
      (m.subs || []).forEach((s) => map.set(s.id, { major: m, sub: s }));
    });
    return map;
  }, [catalog]);

  const totalSubCount = useMemo(
    () => catalog.reduce((acc, m) => acc + (m.subs?.length || 0), 0),
    [catalog]
  );

  const trimmedUsername = createUsername.trim();
  const isDuplicateUsername = useMemo(() => {
    if (!trimmedUsername) return false;
    return users.some((u) => u.username.toLowerCase() === trimmedUsername.toLowerCase());
  }, [users, trimmedUsername]);

  const selectedCreateMajor = useMemo(
    () => catalog.find((m) => m.id === createMajorId) || null,
    [catalog, createMajorId]
  );
  const selectedCreateSub = useMemo(
    () => (createSubId ? subLookup.get(createSubId)?.sub || null : null),
    [subLookup, createSubId]
  );
  const createCenterScoped = Boolean(selectedCreateSub?.centerScoped);

  const selectedEditMajor = useMemo(
    () => catalog.find((m) => m.id === editMajorId) || catalog[0] || null,
    [catalog, editMajorId]
  );
  const selectedEditSub = useMemo(
    () => (editSubId ? subLookup.get(editSubId)?.sub || null : null),
    [subLookup, editSubId]
  );
  const editCenterScoped = Boolean(selectedEditSub?.centerScoped);

  if (user?.role !== 'ADMIN') {
    return (
      <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>
        <Lock size={28} style={{ marginBottom: 8 }} />
        <div>최고 관리자(admin) 전용 페이지입니다.</div>
      </div>
    );
  }

  const isSuperUser = (u: UserInfo) => u.username === 'admin' || u.role === 'ADMIN';

  const openCreateWizard = () => {
    setCreateMajorId('');
    setCreateSubId('');
    setAffNavDir('none');
    setCreateAssignedCustomers([]);
    setCreateAllowAgentGroup(false);
    setCreateAllowApInfo(false);
    setCreateAllowUnusedRead(false);
    setCreateCenterPopupOpen(false);
    setCreateUsername('');
    setCreateDisplayName('');
    setCreateModalOpen(true);
  };

  const handleSelectWizardMajor = (majorId: string) => {
    setAffNavDir('forward');
    setCreateMajorId(majorId);
    setCreateSubId('');
    setCreateAssignedCustomers([]);
    setCreateAllowAgentGroup(false);
    setCreateAllowApInfo(false);
    setCreateAllowUnusedRead(false);
  };

  const handleBackWizardMajor = () => {
    setAffNavDir('back');
    setCreateMajorId('');
    setCreateSubId('');
    setCreateAssignedCustomers([]);
    setCreateAllowAgentGroup(false);
    setCreateAllowApInfo(false);
    setCreateAllowUnusedRead(false);
  };

  const handleSelectWizardSub = (majorId: string, sub: AffiliationSubDto) => {
    setCreateMajorId(majorId);
    setCreateSubId(sub.id);
    if (!sub.centerScoped) {
      setCreateAssignedCustomers([]);
      setCreateAllowAgentGroup(false);
      setCreateAllowApInfo(false);
      setCreateAllowUnusedRead(false);
    }
  };

  const wizardAffReady = Boolean(selectedCreateSub);
  const wizardCenterReady =
    wizardAffReady && (!createCenterScoped || createAssignedCustomers.length > 0);
  const wizardUsernameReady =
    wizardCenterReady && trimmedUsername.length > 0 && !isDuplicateUsername;
  const wizardDisplayNameReady = wizardUsernameReady && createDisplayName.trim().length > 0;

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wizardDisplayNameReady || !selectedCreateSub) return;
    setCreateBusy(true);
    try {
      const created = await api.createUser({
        username: trimmedUsername,
        displayName: createDisplayName.trim(),
        affiliationMajorId: createMajorId,
        affiliationSubId: selectedCreateSub.id,
        assignedCustomers: createCenterScoped ? createAssignedCustomers : [],
        restrictToAssigned: createCenterScoped,
        allowAgentGroup: createCenterScoped ? createAllowAgentGroup : false,
        allowApInfo: createCenterScoped ? createAllowApInfo : false,
        allowUnusedRead: createCenterScoped ? createAllowUnusedRead : false,
      });
      setUsers((p) => [...p, created]);
      setCreateModalOpen(false);
      notify(`'${created.username}' 계정이 생성되었습니다. (최초 로그인 시 비밀번호 설정)`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setCreateBusy(false);
    }
  };

  const handleToggleAllowAgentGroup = async (u: UserInfo) => {
    try {
      const next = !u.allowAgentGroup;
      const updated = await api.updateUser(u.id, { allowAgentGroup: next });
      setUsers((p) => p.map((x) => (x.id === u.id ? updated : x)));
      if (updated.username === user?.username) {
        await refreshUser();
      }
      onRbacChanged?.();
      notify(`'${u.username}' 소속 센터 Agent Group 배정 권한: ${updated.allowAgentGroup ? 'ON' : 'OFF'}`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    }
  };

  const handleToggleAllowApInfo = async (u: UserInfo) => {
    try {
      const next = !u.allowApInfo;
      const updated = await api.updateUser(u.id, { allowApInfo: next });
      setUsers((p) => p.map((x) => (x.id === u.id ? updated : x)));
      if (updated.username === user?.username) {
        await refreshUser();
      }
      onRbacChanged?.();
      notify(`'${u.username}' 소속 센터 AP 정보 접근 권한: ${updated.allowApInfo ? 'ON' : 'OFF'}`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    }
  };

  const handleToggleAllowUnusedRead = async (u: UserInfo) => {
    try {
      const next = !u.allowUnusedRead;
      const updated = await api.updateUser(u.id, { allowUnusedRead: next });
      setUsers((p) => p.map((x) => (x.id === u.id ? updated : x)));
      if (updated.username === user?.username) {
        await refreshUser();
      }
      onRbacChanged?.();
      notify(`'${u.username}' 소속 센터 미사용 일수 표시 권한: ${updated.allowUnusedRead ? 'ON' : 'OFF'}`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    }
  };

  const openPermModal = (u: UserInfo) => {
    const base: Record<string, boolean> = { ...(u.permissionOverrides || {}) };
    if (u.centerScoped && u.allowAgentGroup && !Object.prototype.hasOwnProperty.call(base, 'agentgroup.manage')) {
      base['agentgroup.manage'] = true;
    }
    if (u.centerScoped && u.allowApInfo && !Object.prototype.hasOwnProperty.call(base, 'ap.read')) {
      base['ap.read'] = true;
    }
    if (u.centerScoped && u.allowUnusedRead && !Object.prototype.hasOwnProperty.call(base, 'unused.read')) {
      base['unused.read'] = true;
    }
    setPermModalUser(u);
    setPermDraftOverrides(base);
  };

  const setPermOverrideState = (key: string, mode: 'inherit' | 'allow' | 'deny') => {
    setPermDraftOverrides((prev) => {
      const next = { ...prev };
      if (mode === 'inherit') delete next[key];
      else next[key] = mode === 'allow';
      return next;
    });
  };

  const savePermModal = async () => {
    if (!permModalUser) return;
    setSavingPerms(true);
    try {
      const updated = await api.updateUser(permModalUser.id, { permissionOverrides: permDraftOverrides });
      setUsers((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      setPermModalUser(null);
      onRbacChanged?.();
      notify(`'${updated.username}' 계정별 세부 권한이 저장되었습니다.`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setSavingPerms(false);
    }
  };

  const openEditModal = (u: UserInfo) => {
    const defaultSub = subLookup.get(u.affiliationSubId || '') || subLookup.values().next().value;
    setEditModalUser(u);
    setEditUsername(u.username || '');
    setEditDisplayName(u.displayName || '');
    setEditMajorId(u.affiliationMajorId || defaultSub?.major.id || catalog[0]?.id || '');
    setEditSubId(u.affiliationSubId || defaultSub?.sub.id || '');
    setEditIsActive(Boolean(u.isActive));
    setEditAssignedCustomers(u.assignedCustomers ? [...u.assignedCustomers] : []);
    setEditAllowAgentGroup(Boolean(u.allowAgentGroup));
    setEditAllowApInfo(Boolean(u.allowApInfo));
    setEditAllowUnusedRead(Boolean(u.allowUnusedRead));
    setEditCenterPopupOpen(false);
  };

  const handleSaveEditModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModalUser) return;
    const superAcc = isSuperUser(editModalUser);
    const nextUname = editUsername.trim();
    const nextDname = editDisplayName.trim();
    const canRenameUname = editModalUser.username !== 'admin' && editModalUser.username !== user?.username;

    if (canRenameUname) {
      if (nextUname.length === 0) return notify('아이디를 입력하세요.', 'warn');
      if (users.some((x) => x.id !== editModalUser.id && x.username.toLowerCase() === nextUname.toLowerCase())) {
        return notify(`이미 존재하는 아이디입니다: ${nextUname}`, 'warn');
      }
    }
    if (nextDname.length === 0) return notify('이름을 입력하세요.', 'warn');
    if (!superAcc && !editSubId) return notify('소속을 선택하세요.', 'warn');
    if (!superAcc && editCenterScoped && editAssignedCustomers.length === 0) {
      return notify('이 소속은 담당 센터를 1개 이상 선택해야 합니다.', 'warn');
    }

    setSavingEdit(true);
    try {
      const payload: Parameters<typeof api.updateUser>[1] = {
        displayName: nextDname,
      };
      if (canRenameUname && nextUname !== editModalUser.username) {
        payload.username = nextUname;
      }
      if (!superAcc) {
        payload.affiliationMajorId = editMajorId;
        payload.affiliationSubId = editSubId;
        if (editModalUser.username !== user?.username) {
          payload.isActive = editIsActive;
        }
        if (editCenterScoped) {
          payload.assignedCustomers = editAssignedCustomers;
          payload.restrictToAssigned = true;
          payload.allowAgentGroup = editAllowAgentGroup;
          payload.allowApInfo = editAllowApInfo;
          payload.allowUnusedRead = editAllowUnusedRead;
        }
      }
      const updated = await api.updateUser(editModalUser.id, payload);
      setUsers((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      setEditModalUser(null);
      if (updated.username === user?.username) {
        await refreshUser();
      }
      onRbacChanged?.();
      notify(`'${updated.username}' 계정 정보가 수정되었습니다.`, 'ok');
    } catch (err: any) {
      notify(err.message, 'err');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleActive = async (u: UserInfo) => {
    try {
      const updated = await api.updateUser(u.id, { isActive: !u.isActive });
      setUsers((p) => p.map((x) => (x.id === u.id ? updated : x)));
      notify(`'${u.username}' 상태 변경: ${updated.isActive ? '활성' : '중지'}`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    }
  };

  const openPwResetModal = (u: UserInfo) => {
    setPwResetUser(u);
    setPwResetMode('initial');
    setPwResetTemp('');
  };

  const handleConfirmPwReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pwResetUser) return;
    if (pwResetMode === 'temp' && pwResetTemp.trim().length < 6) {
      return notify('임시 비밀번호는 6자 이상 입력하세요.', 'warn');
    }
    setPwResetBusy(true);
    try {
      const updated = await api.updateUser(
        pwResetUser.id,
        pwResetMode === 'initial'
          ? { resetToInitial: true }
          : { resetPassword: pwResetTemp.trim() }
      );
      setUsers((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      setPwResetUser(null);
      notify(
        pwResetMode === 'initial'
          ? `'${updated.username}' 비밀번호가 초기화되었습니다. 다음 로그인 시 새 비밀번호를 설정하게 됩니다.`
          : `'${updated.username}' 임시 비밀번호가 설정되었습니다. 다음 로그인 시 변경이 요구됩니다.`,
        'ok'
      );
    } catch (err: any) {
      notify(err.message, 'err');
    } finally {
      setPwResetBusy(false);
    }
  };

  const formatGraceRemaining = (u: UserInfo) => {
    const elapsed = Math.floor((nowMs - usersLoadedAtMs) / 1000);
    const rem = Math.max(0, (u.remainingDeleteSeconds || 0) - elapsed);
    const h = Math.floor(rem / 3600);
    const m = Math.floor((rem % 3600) / 60);
    if (h > 0) return `${h}시간 ${m}분 남음`;
    return `${Math.max(1, m)}분 남음`;
  };

  const handleConfirmDeleteUser = async () => {
    if (!deleteTargetState) return;
    const { user: target, permanent } = deleteTargetState;
    setDeleteBusy(true);
    try {
      const res = await api.deleteUser(target.id, permanent);
      if (res.permanent || !res.user) {
        setUsers((prev) => prev.filter((x) => x.id !== target.id));
        notify(`계정 '${target.username}' 영구 삭제 완료`, 'ok');
      } else {
        setUsers((prev) => prev.map((x) => (x.id === target.id ? res.user! : x)));
        setUsersLoadedAtMs(Date.now());
        setNowMs(Date.now());
        notify(`계정 '${target.username}' 비활성화 처리됨 (24시간 후 영구 삭제)`, 'warn');
      }
      setDeleteTargetState(null);
    } catch (err: any) {
      notify(err.message, 'err');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleConfirmRestoreUser = async () => {
    if (!restoreTargetUser) return;
    setDeleteBusy(true);
    try {
      const restored = await api.restoreUser(restoreTargetUser.id);
      setUsers((prev) => prev.map((x) => (x.id === restored.id ? restored : x)));
      notify(`계정 '${restored.username}' 복구 및 활성화 완료`, 'ok');
      setRestoreTargetUser(null);
    } catch (err: any) {
      notify(err.message, 'err');
    } finally {
      setDeleteBusy(false);
    }
  };

  const openScopeModal = (u: UserInfo) => {
    setScopeModalUser(u);
    setScopeCustomers(u.assignedCustomers ? [...u.assignedCustomers] : []);
    setScopeAllowAgentGroup(Boolean(u.allowAgentGroup));
    setScopeAllowApInfo(Boolean(u.allowApInfo));
    setScopeAllowUnusedRead(Boolean(u.allowUnusedRead));
    setScopeCenterPopupOpen(false);
  };

  const saveScopeModal = async () => {
    if (!scopeModalUser) return;
    if (scopeCustomers.length === 0) {
      return notify('담당 센터를 1개 이상 지정해야 합니다.', 'warn');
    }
    setSavingScope(true);
    try {
      const updated = await api.updateUser(scopeModalUser.id, {
        assignedCustomers: scopeCustomers,
        restrictToAssigned: true,
        allowAgentGroup: scopeAllowAgentGroup,
        allowApInfo: scopeAllowApInfo,
        allowUnusedRead: scopeAllowUnusedRead,
      });
      setUsers((p) => p.map((x) => (x.id === updated.id ? updated : x)));
      setScopeModalUser(null);
      if (updated.username === user?.username) {
        await refreshUser();
      }
      onRbacChanged?.();
      notify(`'${updated.username}' 담당 센터 저장 (${updated.assignedCustomers?.length || 0}개)`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setSavingScope(false);
    }
  };

  const handleSaveAffiliationsCatalog = async (next: AffiliationMajorDto[]) => {
    setSavingCatalog(true);
    try {
      const saved = await api.saveAffiliations(next);
      setCatalog(saved);
      const refreshedUsers = await api.listUsers();
      setUsers(refreshedUsers);
      onRbacChanged?.();
      notify('소속 분류 및 기능 권한 설정이 DB에 저장되었습니다.', 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setSavingCatalog(false);
    }
  };

  const permModalSub = permModalUser?.affiliationSubId
    ? subLookup.get(permModalUser.affiliationSubId)?.sub || null
    : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Clean 3-column Sub-Header: Title Left | Centered Tabs */}
      <div className="sub-header person-sub-header">
        <div className="block-title-group">
          <span className="block-title">계정 · 소속 관리</span>
        </div>

        <div className="person-sub-header-center">
          <SegmentedTabs
            value={subTab}
            onChange={setSubTab}
            ariaLabel="계정 및 소속 관리 탭"
            items={[
              {
                value: 'users',
                label: (
                  <>
                    <Users size={12} /> 계정 관리
                  </>
                ),
              },
              {
                value: 'affiliations',
                label: (
                  <>
                    <Layers size={12} /> 소속 설정
                  </>
                ),
              },
            ]}
          />
        </div>

        <div className="person-sub-header-right" aria-hidden="true" />
      </div>

      <div className={`portal-page-viewport ${subTab === 'users' ? 'is-fixed' : 'is-scroll'}`}>
        <div className={`portal-page-shell ${subTab === 'users' ? 'is-fill' : ''}`}>
          {subTab === 'users' ? (
          <div key="users" className="card is-fit tab-panel-enter">
            <div className="block-header">
              <div className="block-title-group" style={{ flexWrap: 'wrap', gap: 8 }}>
                <span className="block-title">사용자</span>
                <button
                  type="button"
                  className={`live-session-chip${onlineOnly ? ' is-selected' : ''}${(activeSessions?.totalCount ?? 0) === 0 ? ' is-empty' : ''}`}
                  onClick={() => setOnlineOnly((v) => !v)}
                  title="접속 중인 사용자만 필터링"
                >
                  <span className={`live-session-dot ${(activeSessions?.totalCount ?? 0) > 0 ? 'is-online' : ''}`} />
                  <span className="mono">접속 중 {activeSessions?.totalCount ?? 0}명</span>
                  {activeSessions && activeSessions.ccpCount > 0 && (
                    <span className="mono" style={{ opacity: 0.85 }}>· CCP {activeSessions.ccpCount}</span>
                  )}
                </button>
                <button
                  type="button"
                  className="btn xs"
                  onClick={() => setSessionsModalOpen(true)}
                >
                  <Activity size={11} /> 접속 상세
                </button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button type="button" className="btn sm" disabled={loading} onClick={loadAll}>
                  <RefreshCw size={12} className={loading ? 'spin' : undefined} /> 새로고침
                </button>
                <button type="button" className="btn sm primary" onClick={openCreateWizard}>
                  <UserPlus size={13} /> 계정 추가
                </button>
              </div>
            </div>
            <div className="table-wrap is-fit">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>아이디</th>
                    <th>이름</th>
                    <th>소속</th>
                    <th>상태</th>
                    <th>개별 권한 · 옵션</th>
                    <th>생성 일시</th>
                    <th>최근 로그인</th>
                    <th>관리</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedUsers.length === 0 ? (
                    <tr>
                      <td colSpan={9} style={{ textAlign: 'center', padding: 32, color: 'var(--muted)' }}>
                        {onlineOnly ? '현재 접속 중인 사용자가 없습니다.' : '등록된 사용자가 없습니다.'}
                      </td>
                    </tr>
                  ) : displayedUsers.map((u) => {
                    const superAcc = isSuperUser(u);
                    const isCenterScoped = !superAcc && Boolean(u.centerScoped);
                    const isPendingDelete = Boolean(u.deletedAt);
                    const ovEntries = Object.entries(u.permissionOverrides || {});
                    const allowCount = ovEntries.filter(([, v]) => v === true).length;
                    const denyCount = ovEntries.filter(([, v]) => v === false).length;
                    const liveSess = sessionByUser.get(u.username.toLowerCase()) || null;
                    const isIdleSess = liveSess?.status === 'IDLE';
                    const liveLabel = liveSess
                      ? liveSess.status === 'CCP'
                        ? `${liveSess.modeLabel}${liveSess.currentTarget ? ` · ${liveSess.currentTarget}` : ''}`
                        : liveSess.status === 'ACTIVE'
                          ? `접속 중${liveSess.currentTarget ? ` · ${liveSess.currentTarget}` : ''}`
                          : `유휴 · ${formatRelativeSecKo(liveSess.idleSeconds)}`
                      : '';
                    const liveTitle = liveSess
                      ? `IP: ${liveSess.clientIp || '-'} (${liveSess.clientEnv || '-'})\n로그인: ${liveSess.loginAt || '-'}\n최근 활동: ${liveSess.lastActiveAt || '-'}`
                      : undefined;
                    return (
                      <tr key={u.id} className={isPendingDelete ? 'is-pending-delete-row' : undefined}>
                        <td className="mono">{u.id}</td>
                        <td className="mono" style={{ fontWeight: 700 }}>{u.username}</td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                            <span>{u.displayName}</span>
                            {!isPendingDelete && u.mustChangePassword && (
                              <span className="pill warn" style={{ fontSize: 10 }} title="최초 로그인 시 비밀번호 설정 대기 중">
                                PW 설정 대기
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          {superAcc ? (
                            <span className="pill ok" style={{ fontWeight: 700 }}>
                              시스템 관리자
                            </span>
                          ) : (
                            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 5 }}>
                              <span className="chip" style={{ fontWeight: 600 }}>
                                {u.affiliationMajorName || '기타'} · {u.affiliationSubName || '일반'}
                              </span>
                              {isCenterScoped && (
                                <>
                                  {u.assignedCustomers && u.assignedCustomers.length > 0 ? (
                                    <>
                                      {u.assignedCustomers.slice(0, 2).map((c) => (
                                        <span key={c} className="pill neutral" style={{ fontSize: 10.5 }}>{c}</span>
                                      ))}
                                      {u.assignedCustomers.length > 2 && (
                                        <span className="pill neutral" style={{ fontSize: 10.5 }}>+{u.assignedCustomers.length - 2}</span>
                                      )}
                                    </>
                                  ) : (
                                    <span className="pill warn" style={{ fontSize: 10.5 }}>담당 센터 미지정</span>
                                  )}
                                </>
                              )}
                            </div>
                          )}
                        </td>
                        <td>
                          {isPendingDelete ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                              <span className="pill err">삭제 대기</span>
                              <span className="mono" style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                                {formatGraceRemaining(u)}
                              </span>
                            </div>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                              <span className={`pill ${u.isActive ? 'ok' : 'err'}`}>
                                {u.isActive ? '활성' : '중지'}
                              </span>
                              {liveSess && (
                                <span
                                  className={`live-session-inline-tag${isIdleSess ? ' is-idle' : ''}`}
                                  title={liveTitle}
                                >
                                  <span className={`live-session-dot ${isIdleSess ? 'is-idle' : 'is-online'}`} />
                                  <span>{liveLabel}</span>
                                </span>
                              )}
                              {!u.isActive && (u.failedLoginAttempts || 0) >= 5 && (
                                <span style={{ fontSize: 10.5, color: 'var(--err-fg)', fontWeight: 600 }}>
                                  PW {u.failedLoginAttempts}회 오류 잠금
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td>
                          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4 }}>
                            {superAcc ? (
                              <span style={{ fontSize: 11, color: 'var(--muted)' }}>전체 허용</span>
                            ) : (
                              <>
                                {isCenterScoped && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={isPendingDelete}
                                      className={`btn xs ${u.allowAgentGroup ? 'oxe' : ''}`}
                                      onClick={() => handleToggleAllowAgentGroup(u)}
                                      title="클릭하여 소속 센터 Agent Group 배정 권한 ON/OFF 전환"
                                    >
                                      {u.allowAgentGroup ? 'AgentGroup ON' : 'AgentGroup OFF'}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isPendingDelete}
                                      className={`btn xs ${u.allowApInfo ? 'ap-btn' : ''}`}
                                      onClick={() => handleToggleAllowApInfo(u)}
                                      title="클릭하여 소속 센터 AP 정보 조회 권한 ON/OFF 전환"
                                    >
                                      {u.allowApInfo ? 'AP정보 ON' : 'AP정보 OFF'}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isPendingDelete}
                                      className={`btn xs ${u.allowUnusedRead ? 'primary' : ''}`}
                                      onClick={() => handleToggleAllowUnusedRead(u)}
                                      title="클릭하여 상담사 관리/배정 내 소속 센터 미사용 일수 표시 ON/OFF 전환"
                                    >
                                      {u.allowUnusedRead ? '미사용일수 ON' : '미사용일수 OFF'}
                                    </button>
                                  </>
                                )}
                                {ovEntries.length > 0 ? (
                                  <button
                                    type="button"
                                    disabled={isPendingDelete}
                                    className="btn xs"
                                    onClick={() => openPermModal(u)}
                                    title="개별 세부 권한 편집"
                                  >
                                    {allowCount > 0 && <span style={{ color: 'var(--ok-fg)', fontWeight: 700 }}>+{allowCount}</span>}
                                    {denyCount > 0 && <span style={{ color: 'var(--err-fg)', fontWeight: 700, marginLeft: allowCount > 0 ? 4 : 0 }}>-{denyCount}</span>}
                                    <span style={{ marginLeft: 3 }}>개별설정</span>
                                  </button>
                                ) : !isCenterScoped ? (
                                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>소속 기본값</span>
                                ) : null}
                              </>
                            )}
                          </div>
                        </td>
                        <td className="mono" style={{ fontSize: 11.5 }}>{u.createdAt || '-'}</td>
                        <td className="mono" style={{ fontSize: 11.5 }}>{u.lastLoginAt || '-'}</td>
                        <td className="user-actions-cell">
                          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                            {isPendingDelete ? (
                              <>
                                <button
                                  type="button"
                                  className="btn xs primary"
                                  onClick={() => setRestoreTargetUser(u)}
                                  title="삭제 대기 계정을 복구하여 다시 활성화"
                                >
                                  <RotateCcw size={11} /> 복구
                                </button>
                                <button
                                  type="button"
                                  className="btn xs danger"
                                  onClick={() => setDeleteTargetState({ user: u, permanent: true })}
                                  title="유예기간 종료 전 즉시 영구 삭제"
                                >
                                  <Trash2 size={11} /> 삭제 확정
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="btn xs primary"
                                  onClick={() => openEditModal(u)}
                                  title="계정 정보 수정"
                                >
                                  <Edit3 size={11} /> 정보 수정
                                </button>
                                {!superAcc && (
                                  <button
                                    type="button"
                                    className="btn xs"
                                    onClick={() => openPermModal(u)}
                                    title="계정별 기능 3상태(소속 기본값/허용/차단) 세부 권한 설정"
                                  >
                                    <Sliders size={11} /> 세부 권한
                                  </button>
                                )}
                                {isCenterScoped && (
                                  <button
                                    type="button"
                                    className="btn xs"
                                    onClick={() => openScopeModal(u)}
                                    title="담당 센터 지정"
                                  >
                                    <Building2 size={11} /> 담당 센터
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn xs"
                                  onClick={() => openPwResetModal(u)}
                                >
                                  PW 초기화
                                </button>
                                {!superAcc && (
                                  <button
                                    type="button"
                                    className={`btn xs ${u.isActive ? 'warn' : 'primary'}`}
                                    onClick={() => handleToggleActive(u)}
                                  >
                                    {u.isActive ? '계정 중지' : '활성화'}
                                  </button>
                                )}
                                {liveSess && !liveSess.currentUser && (
                                  kickConfirmUser === u.username ? (
                                    <div style={{ display: 'inline-flex', gap: 4 }}>
                                      <button
                                        type="button"
                                        className="btn xs danger"
                                        disabled={kickingUser === u.username}
                                        onClick={() => void handleInlineForceLogout(u.username)}
                                      >
                                        종료 확인
                                      </button>
                                      <button
                                        type="button"
                                        className="btn xs"
                                        disabled={kickingUser === u.username}
                                        onClick={() => setKickConfirmUser(null)}
                                      >
                                        취소
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      className="btn xs warn"
                                      onClick={() => setKickConfirmUser(u.username)}
                                      title="현재 접속 중인 세션을 즉시 종료"
                                    >
                                      <LogOut size={11} /> 강제 종료
                                    </button>
                                  )
                                )}
                                {!superAcc && u.username !== user?.username && (
                                  <button
                                    type="button"
                                    className="btn xs danger"
                                    onClick={() => setDeleteTargetState({ user: u, permanent: false })}
                                    title="계정 삭제 (24시간 복구 유예)"
                                  >
                                    <Trash2 size={11} /> 삭제
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div key="affiliations" className="tab-panel-enter">
            <AffiliationSettingsPanel
              catalog={catalog}
              users={users}
              saving={savingCatalog}
              onSaveCatalog={handleSaveAffiliationsCatalog}
            />
          </div>
        )}
        </div>
      </div>

      <ActiveSessionsModal
        open={sessionsModalOpen}
        onClose={() => setSessionsModalOpen(false)}
        onSessionsUpdated={setActiveSessions}
      />

      {/* Modal 1: Progressive Disclosure Account Creation Wizard */}
      {createModalOpen && (
        <div className="modal-backdrop" onClick={() => !createBusy && setCreateModalOpen(false)}>
          <div
            className="modal-card"
            style={{ width: 640, maxWidth: '94vw', maxHeight: '90vh' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <UserPlus size={16} style={{ color: 'var(--primary)' }} />
                <span style={{ fontWeight: 700, fontSize: 14 }}>계정 추가</span>
              </div>
              <button
                type="button"
                className="btn xs"
                disabled={createBusy}
                onClick={() => setCreateModalOpen(false)}
              >
                <X size={13} /> 닫기
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {/* Step 1: Select Affiliation (Major -> Sub) */}
                <div className="user-wizard-step">
                  <div className="user-wizard-step-head">
                    <span className={`user-wizard-num ${wizardAffReady ? 'is-done' : 'is-active'}`}>
                      {wizardAffReady ? <Check size={11} /> : '1'}
                    </span>
                    <span className="user-wizard-step-title">소속 선택 *</span>
                    {selectedCreateSub && (
                      <span className="chip" style={{ marginLeft: 'auto' }}>
                        {selectedCreateMajor?.name} · {selectedCreateSub.name}
                      </span>
                    )}
                  </div>

                  {/* Step 1 Content: Major Cards -> Animated Swap to Sub Cards */}
                  <div className="user-aff-stage">
                    {!selectedCreateMajor ? (
                      <div
                        key="aff-major"
                        className={`user-aff-pane${affNavDir === 'back' ? ' is-backward' : ''}`}
                      >
                        <div className="user-aff-major-grid">
                          {catalog.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              className="user-aff-major-btn"
                              onClick={() => handleSelectWizardMajor(m.id)}
                            >
                              <div className="user-aff-major-left">
                                <span className="user-aff-major-icon">
                                  <Building2 size={16} />
                                </span>
                                <div className="user-aff-major-meta">
                                  <span className="user-aff-major-name">{m.name}</span>
                                  <span className="user-aff-major-count">소분류 {m.subs.length}개</span>
                                </div>
                              </div>
                              <ChevronRight size={15} className="user-aff-major-arrow" />
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div
                        key={`aff-sub-${selectedCreateMajor.id}`}
                        className="user-aff-pane is-forward"
                      >
                        <div className="user-aff-sub-bar">
                          <button
                            type="button"
                            className="btn xs"
                            onClick={handleBackWizardMajor}
                          >
                            <ArrowLeft size={12} /> 뒤로
                          </button>
                          <div className="user-aff-sub-crumb">
                            <span>{selectedCreateMajor.name}</span>
                            <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--muted)' }}>
                              소분류 ({selectedCreateMajor.subs.length})
                            </span>
                          </div>
                        </div>

                        {selectedCreateMajor.subs.length > 0 ? (
                          <div className="user-role-card-grid">
                            {selectedCreateMajor.subs.map((sub) => {
                              const selected = createSubId === sub.id;
                              const activePermCount = Object.values(sub.permissions || {}).filter(Boolean).length;
                              return (
                                <button
                                  key={sub.id}
                                  type="button"
                                  className={`user-role-card ${selected ? 'is-selected' : ''}`}
                                  onClick={() => handleSelectWizardSub(selectedCreateMajor.id, sub)}
                                >
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                                    <span className="user-role-card-name">{sub.name}</span>
                                    {sub.centerScoped && (
                                      <span className="pill warn" style={{ fontSize: 10 }}>센터 지정</span>
                                    )}
                                  </div>
                                  <span className="user-role-card-desc">
                                    {sub.description ? `${sub.description} · ` : ''}권한 {activePermCount}개
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <div style={{ padding: '14px 12px', fontSize: 12, color: 'var(--muted)', textAlign: 'center' }}>
                            등록된 소분류가 없습니다.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Step 2: Center Scope (ONLY when chosen sub-affiliation requires center assignment) */}
                {wizardAffReady && createCenterScoped && (
                  <div className="user-wizard-step prov-step-reveal">
                    <div className="user-wizard-step-head">
                      <span className={`user-wizard-num ${wizardCenterReady ? 'is-done' : 'is-active'}`}>
                        {wizardCenterReady ? <Check size={11} /> : '2'}
                      </span>
                      <span className="user-wizard-step-title">담당 센터 지정 (필수) *</span>
                    </div>

                    <div className="user-wizard-center-box">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', flex: 1 }}>
                        {createAssignedCustomers.length > 0 ? (
                          createAssignedCustomers.map((c) => (
                            <span key={c} className="chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              {c}
                              <button
                                type="button"
                                style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, color: 'var(--muted)', display: 'inline-flex' }}
                                onClick={() => setCreateAssignedCustomers((prev) => prev.filter((x) => x !== c))}
                                title="제거"
                              >
                                <X size={11} />
                              </button>
                            </span>
                          ))
                        ) : (
                          <span style={{ fontSize: 12, color: 'var(--warn)' }}>
                            소속 담당 센터를 1개 이상 선택하세요.
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="btn sm oxe"
                        onClick={() => setCreateCenterPopupOpen(true)}
                      >
                        <Building2 size={13} /> 목록에서 선택
                      </button>
                    </div>

                    <div className="user-perm-switches-stack">
                      <PermSwitchRow
                        checked={createAllowAgentGroup}
                        disabled={createBusy}
                        title="소속 센터 Agent Group 배정 접근 허용"
                        description="상담사 관리/배정 내 Agent Group 배정 탭 및 기능 접근 허용 (기본 OFF)"
                        onToggle={() => setCreateAllowAgentGroup((v) => !v)}
                      />
                      <PermSwitchRow
                        checked={createAllowApInfo}
                        disabled={createBusy}
                        title="소속 센터 AP 정보 접근 허용"
                        description="상담사 조회 시 AP 연동 정보 노출 허용 (AP 전용·관리자 계정은 제외, 기본 OFF)"
                        onToggle={() => setCreateAllowApInfo((v) => !v)}
                      />
                      <PermSwitchRow
                        checked={createAllowUnusedRead}
                        disabled={createBusy}
                        title="소속 센터 미사용 일수 표시 허용"
                        description="상담사 관리/배정에서 담당 센터 확인 시 미사용 일수 표시 허용 (통합 조회 메뉴는 비공개, 기본 OFF)"
                        onToggle={() => setCreateAllowUnusedRead((v) => !v)}
                      />
                    </div>
                  </div>
                )}

                {/* Step 3: Username (min 4 chars) */}
                {wizardCenterReady && (
                  <div className="user-wizard-step prov-step-reveal">
                    <div className="user-wizard-step-head">
                      <span className={`user-wizard-num ${wizardUsernameReady ? 'is-done' : 'is-active'}`}>
                        {wizardUsernameReady ? <Check size={11} /> : createCenterScoped ? '3' : '2'}
                      </span>
                      <span className="user-wizard-step-title">아이디 입력 *</span>
                      <span
                        style={{
                          marginLeft: 'auto',
                          fontSize: 11.5,
                          fontWeight: 600,
                          color: isDuplicateUsername
                            ? 'var(--err-fg)'
                            : trimmedUsername.length > 0
                              ? '#15803d'
                              : 'var(--muted)',
                        }}
                      >
                        {isDuplicateUsername
                          ? '이미 사용 중인 아이디입니다'
                          : trimmedUsername.length > 0
                            ? '사용 가능 ✓'
                            : '아이디를 입력하세요'}
                      </span>
                    </div>
                    <input
                      className="input mono"
                      value={createUsername}
                      onChange={(e) => setCreateUsername(e.target.value)}
                      placeholder="예: op_kim (영문 · 숫자)"
                      autoFocus
                    />
                  </div>
                )}

                {/* Step 4: Name */}
                {wizardUsernameReady && (
                  <div className="user-wizard-step prov-step-reveal">
                    <div className="user-wizard-step-head">
                      <span className={`user-wizard-num ${wizardDisplayNameReady ? 'is-done' : 'is-active'}`}>
                        {wizardDisplayNameReady ? <Check size={11} /> : createCenterScoped ? '4' : '3'}
                      </span>
                      <span className="user-wizard-step-title">이름 입력 *</span>
                      <span
                        style={{
                          marginLeft: 'auto',
                          fontSize: 11.5,
                          fontWeight: 600,
                          color: wizardDisplayNameReady ? '#15803d' : 'var(--muted)',
                        }}
                      >
                        {wizardDisplayNameReady ? '입력 완료 ✓' : '이름을 입력하세요'}
                      </span>
                    </div>
                    <input
                      ref={createDisplayInputRef}
                      className="input"
                      value={createDisplayName}
                      onChange={(e) => setCreateDisplayName(e.target.value)}
                      placeholder="예: 홍길동"
                    />
                  </div>
                )}

                {/* Step 5: Initial Password Omitted Info */}
                {wizardDisplayNameReady && (
                  <div
                    className="prov-step-reveal"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '9px 11px',
                      borderRadius: 8,
                      background: 'rgba(22, 163, 74, 0.08)',
                      border: '1px solid rgba(22, 163, 74, 0.3)',
                      fontSize: 12,
                    }}
                  >
                    <CheckCircle2 size={15} style={{ color: '#16a34a', flexShrink: 0 }} />
                    <span>
                      초기 비밀번호 없이 계정이 생성되며, <strong>최초 로그인 시 사용자가 직접 비밀번호를 설정</strong>하게 됩니다.
                    </span>
                  </div>
                )}
              </div>

              <div className="modal-footer">
                <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                  {!selectedCreateMajor
                    ? '1단계: 대분류 소속을 선택하세요'
                    : !wizardAffReady
                      ? '1단계: 소분류 소속을 선택하세요'
                      : !wizardCenterReady
                        ? '2단계: 담당 센터를 지정하세요'
                      : !wizardUsernameReady
                        ? (isDuplicateUsername ? '이미 사용 중인 아이디입니다' : '아이디를 입력하세요')
                        : !wizardDisplayNameReady
                          ? '이름을 입력하세요'
                          : `${selectedCreateMajor?.name} · ${selectedCreateSub?.name} (${trimmedUsername}) 생성 준비 완료`}
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn sm"
                    disabled={createBusy}
                    onClick={() => setCreateModalOpen(false)}
                  >
                    취소
                  </button>
                  {wizardDisplayNameReady && (
                    <button type="submit" className="btn sm primary" disabled={createBusy}>
                      <UserPlus size={13} /> {createBusy ? '생성 중...' : '계정 생성'}
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Center Picker Popup reused inside Account Creation Wizard */}
      <CenterPickerModal
        open={createCenterPopupOpen}
        isSubModal
        multiple
        customers={customers}
        selected={createAssignedCustomers}
        requireAtLeastOne
        title="담당 센터 선택 (필수)"
        subtitle="인프라 프로비저닝 센터 목록에서 허용할 센터를 선택하세요."
        onClose={() => setCreateCenterPopupOpen(false)}
        onConfirmMulti={(picked) => setCreateAssignedCustomers(picked)}
      />

      {/* Modal 2: Center Scope Editor Modal (for centerScoped affiliations) */}
      {scopeModalUser && (
        <div className="modal-backdrop" onClick={() => setScopeModalUser(null)}>
          <div
            className="modal-card"
            style={{ width: 560, maxWidth: '94vw' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="chip">{scopeModalUser.affiliationMajorName} · {scopeModalUser.affiliationSubName}</span>
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>
                  담당 센터 설정 ({scopeModalUser.displayName || scopeModalUser.username})
                </span>
              </div>
              <button type="button" className="btn xs" onClick={() => setScopeModalUser(null)}>
                <X size={14} />
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                센터 지정이 필요한 소속 계정은 선택된 담당 센터에 대해서만 CCP·상담사 등을 확인하며 타 센터 접근이 제한됩니다.
              </div>

              <div className="user-perm-switches-stack" style={{ marginTop: 0 }}>
                <PermSwitchRow
                  checked={scopeAllowAgentGroup}
                  disabled={savingScope}
                  title="본인 소속 센터 Agent Group 배정 접근 허용"
                  description="상담사 관리/배정 내 Agent Group 배정 탭 및 기능 접근 허용 (기본 OFF)"
                  onToggle={() => setScopeAllowAgentGroup((v) => !v)}
                />
                <PermSwitchRow
                  checked={scopeAllowApInfo}
                  disabled={savingScope}
                  title="본인 소속 센터 AP 정보 접근 허용"
                  description="상담사 조회 시 AP 연동 정보 노출 허용 (AP 전용·관리자 계정은 제외, 기본 OFF)"
                  onToggle={() => setScopeAllowApInfo((v) => !v)}
                />
                <PermSwitchRow
                  checked={scopeAllowUnusedRead}
                  disabled={savingScope}
                  title="본인 소속 센터 미사용 일수 표시 허용"
                  description="상담사 관리/배정에서 담당 센터 확인 시 미사용 일수 표시 허용 (통합 조회 메뉴는 비공개, 기본 OFF)"
                  onToggle={() => setScopeAllowUnusedRead((v) => !v)}
                />
              </div>

              <div className="user-wizard-center-box">
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', flex: 1 }}>
                  {scopeCustomers.length > 0 ? (
                    scopeCustomers.map((c) => (
                      <span key={c} className="chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        {c}
                        <button
                          type="button"
                          style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, color: 'var(--muted)', display: 'inline-flex' }}
                          onClick={() => setScopeCustomers((prev) => prev.filter((x) => x !== c))}
                          title="제거"
                        >
                          <X size={11} />
                        </button>
                      </span>
                    ))
                  ) : (
                    <span style={{ fontSize: 12, color: 'var(--warn)' }}>
                      담당 센터를 1개 이상 선택하세요.
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="btn sm oxe"
                  onClick={() => setScopeCenterPopupOpen(true)}
                >
                  <Building2 size={13} /> 목록에서 선택
                </button>
              </div>
            </div>

            <div className="modal-footer">
              <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                {scopeCustomers.length}개 센터 선택됨
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn primary" onClick={saveScopeModal} disabled={savingScope}>
                  {savingScope ? '저장 중...' : '담당 센터 저장'}
                </button>
                <button type="button" className="btn" onClick={() => setScopeModalUser(null)} disabled={savingScope}>
                  닫기
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <CenterPickerModal
        open={scopeCenterPopupOpen}
        isSubModal
        multiple
        customers={customers}
        selected={scopeCustomers}
        requireAtLeastOne
        title="담당 센터 선택"
        onClose={() => setScopeCenterPopupOpen(false)}
        onConfirmMulti={(picked) => setScopeCustomers(picked)}
      />

      {/* Modal 3: Password Reset Modal */}
      {pwResetUser && (
        <div className="modal-backdrop" onClick={() => !pwResetBusy && setPwResetUser(null)}>
          <div className="modal-card" style={{ width: 460 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <KeyRound size={15} style={{ color: 'var(--primary)' }} />
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>
                  비밀번호 초기화 ({pwResetUser.displayName || pwResetUser.username})
                </span>
              </div>
              <button type="button" className="btn xs" disabled={pwResetBusy} onClick={() => setPwResetUser(null)}>
                <X size={13} /> 닫기
              </button>
            </div>
            <form onSubmit={handleConfirmPwReset}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <label className={`user-role-card ${pwResetMode === 'initial' ? 'is-selected' : ''}`} style={{ padding: '10px 12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input
                      type="radio"
                      name="pwResetMode"
                      checked={pwResetMode === 'initial'}
                      onChange={() => setPwResetMode('initial')}
                    />
                    <span style={{ fontWeight: 700, fontSize: 12.5 }}>최초 비밀번호 설정 상태로 초기화 (권장)</span>
                  </div>
                  <span className="user-role-card-desc">
                    기존 비밀번호를 지우고 다음 로그인 시 사용자가 직접 새 비밀번호를 설정합니다.
                  </span>
                </label>

                <label className={`user-role-card ${pwResetMode === 'temp' ? 'is-selected' : ''}`} style={{ padding: '10px 12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input
                      type="radio"
                      name="pwResetMode"
                      checked={pwResetMode === 'temp'}
                      onChange={() => setPwResetMode('temp')}
                    />
                    <span style={{ fontWeight: 700, fontSize: 12.5 }}>임시 비밀번호 직접 지정</span>
                  </div>
                  <span className="user-role-card-desc">
                    관리자가 임시 비밀번호를 부여하며 다음 로그인 시 비밀번호 재설정이 요구됩니다.
                  </span>
                </label>

                {pwResetMode === 'temp' && (
                  <input
                    type="text"
                    className="input mono"
                    value={pwResetTemp}
                    onChange={(e) => setPwResetTemp(e.target.value)}
                    placeholder="임시 비밀번호 (6자 이상)"
                    autoFocus
                  />
                )}
              </div>
              <div className="modal-footer">
                <span />
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="btn sm" disabled={pwResetBusy} onClick={() => setPwResetUser(null)}>
                    취소
                  </button>
                  <button type="submit" className="btn sm primary" disabled={pwResetBusy}>
                    {pwResetBusy ? '처리 중...' : '초기화 적용'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 4: User Delete Confirmation Modal (24h Grace or Immediate Permanent) */}
      {deleteTargetState && (
        <div className="modal-backdrop" onClick={() => !deleteBusy && setDeleteTargetState(null)}>
          <div className="modal-card" style={{ width: 450 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--err-fg)' }}>
                <AlertTriangle size={16} />
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>
                  {deleteTargetState.permanent ? '계정 삭제 확정' : '계정 삭제 확인 (24시간 유예)'}
                </span>
              </div>
              <button type="button" className="btn xs" disabled={deleteBusy} onClick={() => setDeleteTargetState(null)}>
                <X size={13} /> 닫기
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 13, lineHeight: 1.55 }}>
                {deleteTargetState.permanent
                  ? '유예 기간이 끝나기 전에 다음 계정을 즉시 영구 삭제하시겠습니까?'
                  : '다음 계정을 삭제 대기 처리하시겠습니까?'}
              </div>
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  background: 'var(--surface-alt)',
                  fontSize: 12.5,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div><strong>아이디:</strong> <span className="mono">{deleteTargetState.user.username}</span></div>
                <div><strong>이름:</strong> {deleteTargetState.user.displayName}</div>
                <div><strong>소속:</strong> {deleteTargetState.user.affiliationMajorName} · {deleteTargetState.user.affiliationSubName}</div>
              </div>
              <div style={{ fontSize: 11.5, color: deleteTargetState.permanent ? 'var(--err-fg)' : 'var(--muted)', lineHeight: 1.5 }}>
                {deleteTargetState.permanent
                  ? '영구 삭제 시 계정 정보는 즉시 제거되며 다시 복구할 수 없습니다.'
                  : '삭제 시 계정은 즉시 비활성화되고 목록에 회색으로 표시되며, 24시간 이내에 언제든지 복구할 수 있습니다. 24시간이 지나면 자동으로 영구 삭제됩니다.'}
              </div>
            </div>
            <div className="modal-footer">
              <span />
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn sm" disabled={deleteBusy} onClick={() => setDeleteTargetState(null)}>
                  취소
                </button>
                <button
                  type="button"
                  className="btn sm danger"
                  disabled={deleteBusy}
                  onClick={handleConfirmDeleteUser}
                >
                  <Trash2 size={12} />{' '}
                  {deleteBusy
                    ? '처리 중...'
                    : deleteTargetState.permanent
                      ? '삭제 확정'
                      : '삭제 (24시간 유예)'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal 5: User Restore Confirmation Modal */}
      {restoreTargetUser && (
        <div className="modal-backdrop" onClick={() => !deleteBusy && setRestoreTargetUser(null)}>
          <div className="modal-card" style={{ width: 440 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--primary)' }}>
                <RotateCcw size={16} />
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>계정 복구 확인</span>
              </div>
              <button type="button" className="btn xs" disabled={deleteBusy} onClick={() => setRestoreTargetUser(null)}>
                <X size={13} /> 닫기
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 13, lineHeight: 1.55 }}>
                삭제 대기 중인 다음 계정을 복구하시겠습니까?
              </div>
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  background: 'var(--surface-alt)',
                  fontSize: 12.5,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div><strong>아이디:</strong> <span className="mono">{restoreTargetUser.username}</span></div>
                <div><strong>이름:</strong> {restoreTargetUser.displayName}</div>
                <div><strong>소속:</strong> {restoreTargetUser.affiliationMajorName} · {restoreTargetUser.affiliationSubName}</div>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                복구 즉시 계정이 다시 활성화되어 로그인할 수 있습니다.
              </div>
            </div>
            <div className="modal-footer">
              <span />
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn sm" disabled={deleteBusy} onClick={() => setRestoreTargetUser(null)}>
                  취소
                </button>
                <button
                  type="button"
                  className="btn sm primary"
                  disabled={deleteBusy}
                  onClick={handleConfirmRestoreUser}
                >
                  <RotateCcw size={12} /> {deleteBusy ? '복구 중...' : '복구 실행'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal 6: Per-User 3-State Fine-Grained Permission Override Modal */}
      {permModalUser && (
        <div className="modal-backdrop" onClick={() => !savingPerms && setPermModalUser(null)}>
          <div className="modal-card" style={{ width: 740, maxWidth: '95vw', maxHeight: '88vh' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="chip">{permModalUser.affiliationMajorName} · {permModalUser.affiliationSubName}</span>
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>
                  계정별 세부 권한 ({permModalUser.displayName || permModalUser.username})
                </span>
              </div>
              <button type="button" className="btn xs" disabled={savingPerms} onClick={() => setPermModalUser(null)}>
                <X size={13} /> 닫기
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="table-wrap" style={{ maxHeight: '54vh' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th style={{ width: 84 }}>분류</th>
                      <th>메뉴 / 기능</th>
                      <th style={{ width: 96, textAlign: 'center' }}>소속 기본값</th>
                      <th style={{ width: 220, textAlign: 'center' }}>계정 개별 설정</th>
                    </tr>
                  </thead>
                  <tbody>
                    {PORTAL_PERMISSION_ROWS.map((row) => {
                      const baseAllowed = Boolean(permModalSub?.permissions?.[row.key]);
                      const hasOv = Object.prototype.hasOwnProperty.call(permDraftOverrides, row.key);
                      const mode: 'inherit' | 'allow' | 'deny' = !hasOv
                        ? 'inherit'
                        : permDraftOverrides[row.key]
                          ? 'allow'
                          : 'deny';
                      const lockedTempGrant =
                        row.key === 'person.temp_grant' && Boolean(permModalUser.centerScoped);
                      return (
                        <tr key={row.key}>
                          <td><span className="chip">{row.group}</span></td>
                          <td style={{ fontSize: 12, fontWeight: 600 }}>
                            <div>{row.label}</div>
                            {lockedTempGrant && (
                              <div style={{ fontSize: 10.5, color: 'var(--muted)', fontWeight: 400 }}>
                                담당 센터 지정 필수 소속에서는 활성화할 수 없습니다.
                              </div>
                            )}
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <span className={`pill ${baseAllowed ? 'ok' : 'neutral'}`} style={{ fontSize: 10.5 }}>
                              {baseAllowed ? '허용' : '차단'}
                            </span>
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <div className="segmented" style={{ display: 'inline-flex' }}>
                              <button
                                type="button"
                                disabled={savingPerms || lockedTempGrant}
                                className={`segmented-btn ${mode === 'inherit' ? 'active' : ''}`}
                                onClick={() => setPermOverrideState(row.key, 'inherit')}
                              >
                                기본값
                              </button>
                              <button
                                type="button"
                                disabled={savingPerms || lockedTempGrant}
                                className={`segmented-btn ${mode === 'allow' ? 'active' : ''}`}
                                style={mode === 'allow' ? { background: 'var(--ok-bg)', color: 'var(--ok-fg)', borderColor: 'var(--ok-border)' } : undefined}
                                onClick={() => setPermOverrideState(row.key, 'allow')}
                              >
                                허용
                              </button>
                              <button
                                type="button"
                                disabled={savingPerms || lockedTempGrant}
                                className={`segmented-btn ${mode === 'deny' ? 'active' : ''}`}
                                style={mode === 'deny' ? { background: 'var(--err-bg)', color: 'var(--err-fg)', borderColor: 'var(--err-border)' } : undefined}
                                onClick={() => setPermOverrideState(row.key, 'deny')}
                              >
                                차단
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn sm"
                disabled={savingPerms || Object.keys(permDraftOverrides).length === 0}
                onClick={() => setPermDraftOverrides({})}
              >
                <RotateCcw size={12} /> 모두 기본값으로 초기화
              </button>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn sm" disabled={savingPerms} onClick={() => setPermModalUser(null)}>
                  취소
                </button>
                <button type="button" className="btn sm primary" disabled={savingPerms} onClick={savePermModal}>
                  {savingPerms ? '저장 중...' : '세부 권한 저장'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal 7: Edit Registered Account Modal */}
      {editModalUser && (
        <div className="modal-backdrop" onClick={() => !savingEdit && setEditModalUser(null)}>
          <div
            className="modal-card"
            style={{ width: 580, maxWidth: '94vw' }}
            onClick={(e) => e.stopPropagation()}
          >
            <form onSubmit={handleSaveEditModal} style={{ display: 'flex', flexDirection: 'column', maxHeight: '88vh' }}>
              <div className="modal-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Edit3 size={15} style={{ color: 'var(--primary)' }} />
                  <span style={{ fontWeight: 700, fontSize: 13.5 }}>
                    계정 정보 수정 ({editModalUser.displayName || editModalUser.username})
                  </span>
                </div>
                <button
                  type="button"
                  className="btn xs"
                  disabled={savingEdit}
                  onClick={() => setEditModalUser(null)}
                >
                  <X size={13} /> 닫기
                </button>
              </div>

              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label className="field-label">아이디 *</label>
                    <input
                      className="input mono"
                      value={editUsername}
                      disabled={savingEdit || editModalUser.username === 'admin' || editModalUser.username === user?.username}
                      onChange={(e) => setEditUsername(e.target.value)}
                      placeholder="영문 · 숫자"
                    />
                    {(editModalUser.username === 'admin' || editModalUser.username === user?.username) && (
                      <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 3 }}>
                        {editModalUser.username === 'admin'
                          ? '기본 admin 아이디는 변경할 수 없습니다.'
                          : '현재 로그인 중인 본인 계정의 아이디는 변경할 수 없습니다.'}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="field-label">이름 *</label>
                    <input
                      className="input"
                      value={editDisplayName}
                      disabled={savingEdit}
                      onChange={(e) => setEditDisplayName(e.target.value)}
                      placeholder="예: 홍길동"
                    />
                  </div>
                </div>

                {!isSuperUser(editModalUser) && (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 0.85fr', gap: 10 }}>
                      <div>
                        <label className="field-label">대분류 소속</label>
                        <select
                          className="select"
                          value={editMajorId}
                          disabled={savingEdit}
                          onChange={(e) => {
                            const nextM = catalog.find((m) => m.id === e.target.value);
                            setEditMajorId(e.target.value);
                            setEditSubId(nextM?.subs[0]?.id || '');
                          }}
                        >
                          {catalog.map((m) => (
                            <option key={m.id} value={m.id}>{m.name}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="field-label">소분류 소속</label>
                        <select
                          className="select"
                          value={editSubId}
                          disabled={savingEdit || !selectedEditMajor?.subs?.length}
                          onChange={(e) => setEditSubId(e.target.value)}
                        >
                          {(selectedEditMajor?.subs || []).map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}{s.description ? ` (${s.description})` : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="field-label">계정 상태</label>
                        <select
                          className="select"
                          value={editIsActive ? 'ACTIVE' : 'STOPPED'}
                          disabled={savingEdit || editModalUser.username === user?.username}
                          onChange={(e) => setEditIsActive(e.target.value === 'ACTIVE')}
                        >
                          <option value="ACTIVE">활성</option>
                          <option value="STOPPED">중지</option>
                        </select>
                      </div>
                    </div>

                    {editCenterScoped && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 2 }}>
                        <label className="field-label" style={{ marginBottom: 0 }}>
                          담당 센터 지정 (필수) *
                        </label>
                        <div className="user-wizard-center-box">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', flex: 1 }}>
                            {editAssignedCustomers.length > 0 ? (
                              editAssignedCustomers.map((c) => (
                                <span key={c} className="chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                  {c}
                                  <button
                                    type="button"
                                    style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, color: 'var(--muted)', display: 'inline-flex' }}
                                    onClick={() => setEditAssignedCustomers((prev) => prev.filter((x) => x !== c))}
                                    title="제거"
                                  >
                                    <X size={11} />
                                  </button>
                                </span>
                              ))
                            ) : (
                              <span style={{ fontSize: 12, color: 'var(--warn)' }}>
                                담당 센터를 1개 이상 선택해 주세요.
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            className="btn sm oxe"
                            disabled={savingEdit}
                            onClick={() => setEditCenterPopupOpen(true)}
                          >
                            <Building2 size={13} /> 목록에서 선택
                          </button>
                        </div>

                        <div className="user-perm-switches-stack" style={{ marginTop: 2 }}>
                          <PermSwitchRow
                            checked={editAllowAgentGroup}
                            disabled={savingEdit}
                            title="소속 센터 Agent Group 배정 접근 허용"
                            description="상담사 관리/배정 내 Agent Group 배정 탭 및 기능 접근 허용 (기본 OFF)"
                            onToggle={() => setEditAllowAgentGroup((v) => !v)}
                          />
                          <PermSwitchRow
                            checked={editAllowApInfo}
                            disabled={savingEdit}
                            title="소속 센터 AP 정보 접근 허용"
                            description="상담사 조회 시 AP 연동 정보 노출 허용 (AP 전용·관리자 계정은 제외, 기본 OFF)"
                            onToggle={() => setEditAllowApInfo((v) => !v)}
                          />
                          <PermSwitchRow
                            checked={editAllowUnusedRead}
                            disabled={savingEdit}
                            title="소속 센터 미사용 일수 표시 허용"
                            description="상담사 관리/배정에서 담당 센터 확인 시 미사용 일수 표시 허용 (통합 조회 메뉴는 비공개, 기본 OFF)"
                            onToggle={() => setEditAllowUnusedRead((v) => !v)}
                          />
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="modal-footer">
                <span />
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn sm"
                    disabled={savingEdit}
                    onClick={() => setEditModalUser(null)}
                  >
                    취소
                  </button>
                  <button type="submit" className="btn sm primary" disabled={savingEdit}>
                    <Check size={13} /> {savingEdit ? '저장 중...' : '저장'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      <CenterPickerModal
        open={editCenterPopupOpen}
        isSubModal
        multiple
        customers={customers}
        selected={editAssignedCustomers}
        requireAtLeastOne
        title="담당 센터 선택 (필수)"
        subtitle="인프라 프로비저닝 센터 목록에서 허용할 센터를 선택하세요."
        onClose={() => setEditCenterPopupOpen(false)}
        onConfirmMulti={(picked) => setEditAssignedCustomers(picked)}
      />
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  Edit3,
  KeyRound,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { CenterPickerModal } from '../components/CenterPickerModal';
import { CustomerDto, RbacPermissionRowDto, UserInfo } from '../types/portal';

const DEFAULT_MATRIX: RbacPermissionRowDto[] = [
  { key: 'dashboard', label: '대시보드 (역할별 위젯)', group: '홈', admin: true, operator: true, staff: true, viewer: true },
  { key: 'ccp', label: '실시간 CCP · 미니 위젯', group: '홈', admin: true, operator: true, staff: true, viewer: true },
  { key: 'provision.read', label: '내선 · CTI 조회 / OXE 스크립트 생성', group: '프로비저닝', admin: true, operator: true, staff: false, viewer: false },
  { key: 'provision.write', label: '내선 · CTI Config 생성 / 삭제 실행', group: '프로비저닝', admin: true, operator: true, staff: false, viewer: false },
  { key: 'person.read', label: '상담사 조회 (소속 센터 확인)', group: '프로비저닝', admin: true, operator: true, staff: true, viewer: false },
  { key: 'person.manage', label: '상담사 등록 / 수정 / 삭제', group: '프로비저닝', admin: true, operator: true, staff: false, viewer: false },
  { key: 'agentgroup.manage', label: 'Agent Group 상담사 배정 (계정별 ON/OFF 가능)', group: '프로비저닝', admin: true, operator: true, staff: false, viewer: false },
  { key: 'dialplan.read', label: '선번장 조회 / Excel 내보내기', group: '센터 관리', admin: true, operator: true, staff: false, viewer: true },
  { key: 'dialplan.write', label: '선번장 편집 / 가져오기 / 백업 복원', group: '센터 관리', admin: true, operator: true, staff: false, viewer: false },
  { key: 'lookup', label: '통합 조회 (정합성 감사 포함)', group: '점검', admin: true, operator: true, staff: false, viewer: true },
  { key: 'snapshots.read', label: '스냅샷 조회 · Diff 비교', group: '점검', admin: true, operator: true, staff: false, viewer: false },
  { key: 'snapshots.restore', label: '스냅샷 캡처 · 삭제 · Config 실복원', group: '점검', admin: true, operator: false, staff: false, viewer: false },
  { key: 'person.temp_grant', label: '임시 수정 권한 부여 · 요청 관리 (Person First/User Name)', group: '관리', admin: true, operator: false, staff: false, viewer: false },
  { key: 'audit', label: '운영 감사 로그 열람', group: '관리', admin: true, operator: false, staff: false, viewer: false },
  { key: 'admin.users', label: '계정 · 권한 관리 (관리자 전용)', group: '관리', admin: true, operator: false, staff: false, viewer: false },
  { key: 'admin.infra', label: '연결 관리 (관리자 전용)', group: '관리', admin: true, operator: false, staff: false, viewer: false },
];

const ROLE_CARDS: { value: 'ADMIN' | 'OPERATOR' | 'STAFF' | 'VIEWER'; label: string; desc: string; centerScoped: boolean }[] = [
  { value: 'OPERATOR', label: 'OPERATOR', desc: '전체 센터 운영 · 프로비저닝', centerScoped: false },
  { value: 'STAFF', label: 'STAFF', desc: '소속 센터 매니저 · 간부 (CCP · 상담사 확인)', centerScoped: true },
  { value: 'VIEWER', label: 'VIEWER', desc: '조회 · CCP 모니터링', centerScoped: true },
  { value: 'ADMIN', label: 'ADMIN', desc: '시스템 · 계정 · 전체 관리', centerScoped: false },
];

interface AdminUsersProps {
  onRbacChanged?: () => void;
}

export const AdminUsersPage: React.FC<AdminUsersProps> = ({ onRbacChanged }) => {
  const { user, refreshUser } = useAuth();
  const { notify } = useToast();

  const [subTab, setSubTab] = useState<'users' | 'matrix'>('users');
  const [users, setUsers] = useState<UserInfo[]>([]);
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [loading, setLoading] = useState(false);

  // Create Account Progressive Disclosure Popup
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createRole, setCreateRole] = useState<string>('');
  const [createAssignedCustomers, setCreateAssignedCustomers] = useState<string[]>([]);
  const [createRestrictToAssigned, setCreateRestrictToAssigned] = useState(true);
  const [createAllowAgentGroup, setCreateAllowAgentGroup] = useState(false);
  const [createCenterPopupOpen, setCreateCenterPopupOpen] = useState(false);
  const [createUsername, setCreateUsername] = useState('');
  const [createDisplayName, setCreateDisplayName] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const createDisplayInputRef = React.useRef<HTMLInputElement | null>(null);

  // Assigned centers modal editor (Staff / Viewer only)
  const [scopeModalUser, setScopeModalUser] = useState<UserInfo | null>(null);
  const [scopeCustomers, setScopeCustomers] = useState<string[]>([]);
  const [scopeRestrict, setScopeRestrict] = useState(false);
  const [scopeAllowAgentGroup, setScopeAllowAgentGroup] = useState(false);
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
  const [editRole, setEditRole] = useState('OPERATOR');
  const [editIsActive, setEditIsActive] = useState(true);
  const [editAssignedCustomers, setEditAssignedCustomers] = useState<string[]>([]);
  const [editRestrictToAssigned, setEditRestrictToAssigned] = useState(false);
  const [editAllowAgentGroup, setEditAllowAgentGroup] = useState(false);
  const [editCenterPopupOpen, setEditCenterPopupOpen] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // Per-user fine-grained permissions override modal
  const [permModalUser, setPermModalUser] = useState<UserInfo | null>(null);
  const [permDraftOverrides, setPermDraftOverrides] = useState<Record<string, boolean>>({});
  const [savingPerms, setSavingPerms] = useState(false);

  // Role matrix (PostgreSQL persisted)
  const [matrix, setMatrix] = useState<RbacPermissionRowDto[]>(DEFAULT_MATRIX);
  const [savingMatrix, setSavingMatrix] = useState(false);

  const loadUsers = async () => {
    setLoading(true);
    try {
      const [list, mat, custList] = await Promise.all([
        api.listUsers(),
        api.getRbacMatrix().catch(() => DEFAULT_MATRIX),
        api.listCustomers().catch(() => []),
      ]);
      setUsers(list);
      setUsersLoadedAtMs(Date.now());
      setNowMs(Date.now());
      setCustomers(Array.isArray(custList) ? custList : []);
      if (Array.isArray(mat) && mat.length > 0) setMatrix(mat);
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
    if (user?.role === 'ADMIN') loadUsers();
  }, [user]);

  const trimmedUsername = createUsername.trim();
  const isDuplicateUsername = useMemo(() => {
    if (!trimmedUsername) return false;
    return users.some((u) => u.username.toLowerCase() === trimmedUsername.toLowerCase());
  }, [users, trimmedUsername]);

  if (user?.role !== 'ADMIN') {
    return (
      <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>
        <Lock size={28} style={{ marginBottom: 8 }} />
        <div>관리자(ADMIN) 전용 페이지입니다.</div>
      </div>
    );
  }

  const isStaffOrLowerRole = (role: string) => role === 'STAFF' || role === 'VIEWER';

  const openCreateWizard = () => {
    setCreateRole('');
    setCreateAssignedCustomers([]);
    setCreateRestrictToAssigned(true);
    setCreateAllowAgentGroup(false);
    setCreateCenterPopupOpen(false);
    setCreateUsername('');
    setCreateDisplayName('');
    setCreateModalOpen(true);
  };

  const handleSelectWizardRole = (nextRole: string) => {
    setCreateRole(nextRole);
    if (nextRole === 'STAFF') {
      setCreateRestrictToAssigned(true);
      setCreateAllowAgentGroup(false);
      if (createAssignedCustomers.length === 0) {
        setCreateCenterPopupOpen(true);
      }
    } else if (nextRole === 'VIEWER') {
      setCreateAllowAgentGroup(false);
      if (createAssignedCustomers.length === 0) {
        setCreateCenterPopupOpen(true);
      }
    } else {
      setCreateAssignedCustomers([]);
      setCreateRestrictToAssigned(false);
      setCreateAllowAgentGroup(false);
    }
  };

  // Progressive disclosure steps in Add Account wizard:
  // 1) Role chosen -> 2) If STAFF, >=1 center required (VIEWER center optional) -> 3) Username >=4 & unique -> 4) DisplayName >=2 -> Create CTA
  const wizardCenterReady =
    createRole !== '' &&
    (!isStaffOrLowerRole(createRole) ||
      createRole === 'VIEWER' ||
      createAssignedCustomers.length > 0);
  const wizardUsernameReady =
    wizardCenterReady && trimmedUsername.length >= 4 && !isDuplicateUsername;
  const wizardDisplayNameReady = wizardUsernameReady && createDisplayName.trim().length >= 2;

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wizardDisplayNameReady) return;
    setCreateBusy(true);
    try {
      const created = await api.createUser({
        username: trimmedUsername,
        displayName: createDisplayName.trim(),
        role: createRole,
        assignedCustomers: isStaffOrLowerRole(createRole) ? createAssignedCustomers : [],
        restrictToAssigned:
          createRole === 'STAFF'
            ? true
            : createRole === 'VIEWER'
              ? createRestrictToAssigned && createAssignedCustomers.length > 0
              : false,
        allowAgentGroup: createRole === 'STAFF' ? createAllowAgentGroup : false,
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

  const handleChangeRole = async (u: UserInfo, role: string) => {
    try {
      const updated = await api.updateUser(u.id, { role });
      setUsers((p) => p.map((x) => (x.id === u.id ? updated : x)));
      notify(`'${u.username}' 권한 변경: ${role}`, 'ok');
      if (role === 'STAFF' && (!updated.assignedCustomers || updated.assignedCustomers.length === 0)) {
        openScopeModal(updated);
      }
    } catch (e: any) {
      notify(e.message, 'err');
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
      notify(`'${u.username}' 소속 센터 Agent Group 배정 권한: ${updated.allowAgentGroup ? 'ON' : 'OFF'}`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    }
  };

  const roleDefaultFor = (row: RbacPermissionRowDto, role: string): boolean => {
    const r = (role || 'VIEWER').toUpperCase();
    if (r === 'ADMIN') return true;
    if (r === 'OPERATOR') return row.operator;
    if (r === 'STAFF') return row.staff;
    if (r === 'VIEWER') return row.viewer;
    return false;
  };

  const openPermModal = (u: UserInfo) => {
    const base: Record<string, boolean> = { ...(u.permissionOverrides || {}) };
    if (u.role === 'STAFF' && u.allowAgentGroup && !Object.prototype.hasOwnProperty.call(base, 'agentgroup.manage')) {
      base['agentgroup.manage'] = true;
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
    setEditModalUser(u);
    setEditUsername(u.username || '');
    setEditDisplayName(u.displayName || '');
    setEditRole(u.role || 'OPERATOR');
    setEditIsActive(Boolean(u.isActive));
    setEditAssignedCustomers(u.assignedCustomers ? [...u.assignedCustomers] : []);
    setEditRestrictToAssigned(u.role === 'STAFF' ? true : Boolean(u.restrictToAssigned));
    setEditAllowAgentGroup(Boolean(u.allowAgentGroup));
    setEditCenterPopupOpen(false);
  };

  const handleSaveEditModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModalUser) return;
    const nextUname = editUsername.trim();
    const nextDname = editDisplayName.trim();
    const canRenameUname =
      editModalUser.username !== 'admin' && editModalUser.username !== user?.username;
    if (canRenameUname) {
      if (nextUname.length < 4) {
        return notify('아이디는 최소 4자 이상이어야 합니다.', 'warn');
      }
      if (users.some((x) => x.id !== editModalUser.id && x.username.toLowerCase() === nextUname.toLowerCase())) {
        return notify(`이미 존재하는 아이디입니다: ${nextUname}`, 'warn');
      }
    }
    if (nextDname.length < 2) {
      return notify('이름은 최소 2자 이상이어야 합니다.', 'warn');
    }
    if (editRole === 'STAFF' && editAssignedCustomers.length === 0) {
      return notify('STAFF 계정은 소속 센터를 1개 이상 선택해야 합니다.', 'warn');
    }

    setSavingEdit(true);
    try {
      const payload: Parameters<typeof api.updateUser>[1] = {
        displayName: nextDname,
      };
      if (canRenameUname && nextUname !== editModalUser.username) {
        payload.username = nextUname;
      }
      if (editModalUser.username !== 'admin') {
        payload.role = editRole;
        if (editModalUser.username !== user?.username) {
          payload.isActive = editIsActive;
        }
      }
      if (isStaffOrLowerRole(editRole)) {
        payload.assignedCustomers = editAssignedCustomers;
        payload.restrictToAssigned =
          editRole === 'STAFF' ? true : editRestrictToAssigned && editAssignedCustomers.length > 0;
        payload.allowAgentGroup = editRole === 'STAFF' ? editAllowAgentGroup : false;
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
    setScopeCustomers(Array.isArray(u.assignedCustomers) ? [...u.assignedCustomers] : []);
    setScopeRestrict(u.role === 'STAFF' ? true : Boolean(u.restrictToAssigned));
    setScopeAllowAgentGroup(Boolean(u.allowAgentGroup));
  };

  const saveScopeModal = async () => {
    if (!scopeModalUser) return;
    setSavingScope(true);
    try {
      const payload: {
        assignedCustomers: string[];
        restrictToAssigned: boolean;
        allowAgentGroup?: boolean;
      } = {
        assignedCustomers: scopeCustomers,
        restrictToAssigned: scopeModalUser.role === 'STAFF' ? true : scopeRestrict,
      };
      if (scopeModalUser.role === 'STAFF') {
        payload.allowAgentGroup = scopeAllowAgentGroup;
      }
      const updated = await api.updateUser(scopeModalUser.id, payload);
      setUsers((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      if (updated.username === user?.username) {
        await refreshUser();
      }
      notify(`'${updated.username}' 담당 센터 설정 저장 완료`, 'ok');
      setScopeModalUser(null);
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setSavingScope(false);
    }
  };

  const toggleMatrixCell = (key: string, roleCol: 'operator' | 'staff' | 'viewer') => {
    if (key.startsWith('admin.')) return;
    if (key === 'person.temp_grant' && roleCol !== 'operator') return;
    setMatrix((prev) =>
      prev.map((r) => (r.key === key ? { ...r, [roleCol]: !r[roleCol] } : r))
    );
  };

  const saveMatrixToDb = async () => {
    setSavingMatrix(true);
    try {
      const saved = await api.saveRbacMatrix(matrix);
      setMatrix(saved);
      onRbacChanged?.();
      notify('권한 설정이 DB에 저장되고 즉시 적용되었습니다.', 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setSavingMatrix(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Clean 3-column Sub-Header: Title Left | Centered Tabs | Add Account CTA Right */}
      <div className="sub-header person-sub-header">
        <div className="block-title-group">
          <span className="block-accent" />
          <span className="block-title">계정 · 권한 관리</span>
        </div>

        <div className="person-sub-header-center">
          <div className="segmented">
            <button
              type="button"
              className={`segmented-btn ${subTab === 'users' ? 'active' : ''}`}
              onClick={() => setSubTab('users')}
            >
              <Users size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              계정 관리 ({users.length})
            </button>
            <button
              type="button"
              className={`segmented-btn ${subTab === 'matrix' ? 'active' : ''}`}
              onClick={() => setSubTab('matrix')}
            >
              <ShieldCheck size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              권한 설정
            </button>
          </div>
        </div>

        <div className="person-sub-header-right" aria-hidden="true" />
      </div>

      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {subTab === 'users' ? (
          <div className="card" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 260 }}>
            <div className="block-header">
              <div className="block-title-group">
                <span className="block-accent" />
                <span className="block-title">사용자</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button type="button" className="btn sm" disabled={loading} onClick={loadUsers}>
                  <RefreshCw size={12} className={loading ? 'spin' : undefined} /> 새로고침
                </button>
                <button type="button" className="btn sm primary" onClick={openCreateWizard}>
                  <UserPlus size={13} /> 계정 추가
                </button>
              </div>
            </div>
            <div className="table-wrap" style={{ flex: 1 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>아이디</th>
                    <th>이름</th>
                    <th>권한</th>
                    <th>상태</th>
                    <th>소속 센터 · 접근 범위</th>
                    <th>개별 권한 · 옵션</th>
                    <th>생성 일시</th>
                    <th>최근 로그인</th>
                    <th>관리</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => {
                    const scopedRole = isStaffOrLowerRole(u.role);
                    const isPendingDelete = Boolean(u.deletedAt);
                    const ovEntries = Object.entries(u.permissionOverrides || {});
                    const allowCount = ovEntries.filter(([, v]) => v === true).length;
                    const denyCount = ovEntries.filter(([, v]) => v === false).length;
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
                          <select
                            className="select sm"
                            style={{ width: 124 }}
                            disabled={u.username === 'admin' || isPendingDelete}
                            value={u.role}
                            onChange={(e) => handleChangeRole(u, e.target.value)}
                          >
                            <option value="ADMIN">ADMIN</option>
                            <option value="OPERATOR">OPERATOR</option>
                            <option value="STAFF">STAFF</option>
                            <option value="VIEWER">VIEWER</option>
                          </select>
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
                            <span className={`pill ${u.isActive ? 'ok' : 'err'}`}>
                              {u.isActive ? '활성' : '중지'}
                            </span>
                          )}
                        </td>
                        <td>
                          {!scopedRole ? (
                            <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>전체 센터</span>
                          ) : (
                            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4 }}>
                              {u.assignedCustomers && u.assignedCustomers.length > 0 ? (
                                u.assignedCustomers.slice(0, 2).map((c) => (
                                  <span key={c} className="chip">{c}</span>
                                ))
                              ) : u.role === 'STAFF' ? (
                                <span className="pill warn" style={{ fontSize: 10.5 }}>소속 센터 미지정</span>
                              ) : (
                                <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>전체(미지정)</span>
                              )}
                              {u.assignedCustomers && u.assignedCustomers.length > 2 && (
                                <span className="chip">+{u.assignedCustomers.length - 2}</span>
                              )}
                              {(u.restrictToAssigned || u.role === 'STAFF') && (
                                <span className="pill neutral" style={{ fontSize: 10 }}>소속만</span>
                              )}
                            </div>
                          )}
                        </td>
                        <td>
                          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4 }}>
                            {u.role === 'STAFF' && (
                              <button
                                type="button"
                                disabled={isPendingDelete}
                                className={`btn xs ${u.allowAgentGroup ? 'oxe' : ''}`}
                                onClick={() => handleToggleAllowAgentGroup(u)}
                                title="클릭하여 소속 센터 Agent Group 배정 권한 ON/OFF 전환"
                              >
                                {u.allowAgentGroup ? 'AgentGroup ON' : 'AgentGroup OFF'}
                              </button>
                            )}
                            {u.role === 'ADMIN' ? (
                              <span style={{ fontSize: 11, color: 'var(--muted)' }}>전체 허용</span>
                            ) : ovEntries.length > 0 ? (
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
                            ) : u.role !== 'STAFF' ? (
                              <span style={{ fontSize: 11, color: 'var(--muted)' }}>역할 기본값</span>
                            ) : null}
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
                                  title="계정 아이디 · 이름 · 권한 · 센터 · 상태 수정"
                                >
                                  <Edit3 size={11} /> 정보 수정
                                </button>
                                {u.role !== 'ADMIN' && (
                                  <button
                                    type="button"
                                    className="btn xs"
                                    onClick={() => openPermModal(u)}
                                    title="계정별 메뉴·기능 3상태(기본값/허용/차단) 세부 권한 설정"
                                  >
                                    <Sliders size={11} /> 세부 권한
                                  </button>
                                )}
                                {scopedRole && (
                                  <button
                                    type="button"
                                    className="btn xs"
                                    onClick={() => openScopeModal(u)}
                                    title="담당 센터 지정 및 접근 제한 설정 (STAFF · VIEWER)"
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
                                {u.username !== 'admin' && (
                                  <button
                                    type="button"
                                    className={`btn xs ${u.isActive ? 'warn' : 'primary'}`}
                                    onClick={() => handleToggleActive(u)}
                                  >
                                    {u.isActive ? '계정 중지' : '활성화'}
                                  </button>
                                )}
                                {u.username !== 'admin' && u.username !== user?.username && (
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
          <div className="card" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <div className="block-header">
              <div className="block-title-group">
                <span className="block-accent" />
                <span className="block-title">권한 설정</span>
                <span className="pill ok">실시간 인가 연동</span>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn sm" onClick={() => setMatrix(DEFAULT_MATRIX)} disabled={savingMatrix}>
                  기본값 복원
                </button>
                <button type="button" className="btn sm primary" onClick={saveMatrixToDb} disabled={savingMatrix}>
                  {savingMatrix ? '저장 중...' : '권한 설정 저장'}
                </button>
              </div>
            </div>

            <div className="table-wrap" style={{ flex: 1 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>분류</th>
                    <th>메뉴 / 기능</th>
                    <th style={{ textAlign: 'center', width: 105 }}>ADMIN</th>
                    <th style={{ textAlign: 'center', width: 105 }}>OPERATOR</th>
                    <th style={{ textAlign: 'center', width: 120 }}>STAFF (매니저)</th>
                    <th style={{ textAlign: 'center', width: 105 }}>VIEWER</th>
                  </tr>
                </thead>
                <tbody>
                  {matrix.map((row) => {
                    const isAdminOnlyKey = row.key.startsWith('admin.');
                    const isTempGrantKey = row.key === 'person.temp_grant';
                    return (
                      <tr key={row.key}>
                        <td><span className="chip">{row.group}</span></td>
                        <td style={{ fontWeight: 600 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span>{row.label}</span>
                            {isTempGrantKey && (
                              <span className="pill neutral" style={{ fontSize: 10 }}>OPERATOR 위임 가능</span>
                            )}
                          </div>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <input type="checkbox" checked={row.admin} disabled />
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <input
                            type="checkbox"
                            checked={isAdminOnlyKey ? false : row.operator}
                            disabled={isAdminOnlyKey}
                            onChange={() => toggleMatrixCell(row.key, 'operator')}
                          />
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <input
                              type="checkbox"
                              checked={isAdminOnlyKey || isTempGrantKey ? false : row.staff}
                              disabled={isAdminOnlyKey || isTempGrantKey}
                              onChange={() => toggleMatrixCell(row.key, 'staff')}
                            />
                            {row.key === 'agentgroup.manage' && (
                              <span style={{ fontSize: 10, color: 'var(--muted)' }}>(계정별)</span>
                            )}
                          </div>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <input
                            type="checkbox"
                            checked={isAdminOnlyKey || isTempGrantKey ? false : row.viewer}
                            disabled={isAdminOnlyKey || isTempGrantKey}
                            onChange={() => toggleMatrixCell(row.key, 'viewer')}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Modal 1: Progressive Disclosure Add Account Wizard */}
      {createModalOpen && (
        <div className="modal-backdrop" onClick={() => !createBusy && setCreateModalOpen(false)}>
          <div
            className="modal-card"
            style={{ width: 580, maxWidth: '94vw' }}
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

            <form onSubmit={handleCreateSubmit}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {/* Step 1: Role Selection */}
                <div className="user-wizard-step">
                  <div className="user-wizard-step-head">
                    <span className={`user-wizard-num ${createRole ? 'is-done' : 'is-active'}`}>
                      {createRole ? <Check size={11} /> : '1'}
                    </span>
                    <span className="user-wizard-step-title">권한 등급 선택 *</span>
                  </div>
                  <div className="user-role-card-grid">
                    {ROLE_CARDS.map((rc) => {
                      const active = createRole === rc.value;
                      return (
                        <button
                          key={rc.value}
                          type="button"
                          className={`user-role-card${active ? ' is-selected' : ''}`}
                          onClick={() => handleSelectWizardRole(rc.value)}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                            <span className="user-role-card-name">{rc.label}</span>
                            {rc.centerScoped && (
                              <span className="pill neutral" style={{ fontSize: 10, padding: '1px 5px' }}>
                                센터 지정
                              </span>
                            )}
                          </div>
                          <span className="user-role-card-desc">{rc.desc}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Step 2 (Staff or Viewer ONLY): Center Selection via Infra Center Picker Popup */}
                {createRole !== '' && isStaffOrLowerRole(createRole) && (
                  <div className="user-wizard-step prov-step-reveal">
                    <div className="user-wizard-step-head">
                      <span className={`user-wizard-num ${wizardCenterReady ? 'is-done' : 'is-active'}`}>
                        {wizardCenterReady ? <Check size={11} /> : '2'}
                      </span>
                      <span className="user-wizard-step-title">
                        {createRole === 'STAFF' ? '소속 센터 지정 *' : '담당 센터 지정 (선택)'}
                      </span>
                    </div>

                    <div className="user-wizard-center-box">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', flex: 1 }}>
                        {createAssignedCustomers.length > 0 ? (
                          createAssignedCustomers.map((cname) => (
                            <span key={cname} className="chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              {cname}
                              <button
                                type="button"
                                style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, color: 'var(--muted)', display: 'inline-flex' }}
                                onClick={() => setCreateAssignedCustomers((prev) => prev.filter((x) => x !== cname))}
                                title="제거"
                              >
                                <X size={11} />
                              </button>
                            </span>
                          ))
                        ) : (
                          <span style={{ fontSize: 12, color: createRole === 'STAFF' ? 'var(--warn)' : 'var(--muted)' }}>
                            {createRole === 'STAFF'
                              ? '소속 센터를 1개 이상 선택하세요.'
                              : '미선택 시 전체 센터 조회로 설정됩니다.'}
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

                    {createRole === 'STAFF' && (
                      <label
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          fontSize: 12,
                          fontWeight: 600,
                          marginTop: 4,
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={createAllowAgentGroup}
                          onChange={(e) => setCreateAllowAgentGroup(e.target.checked)}
                        />
                        소속 센터 Agent Group 배정 접근 허용 (기본 OFF)
                      </label>
                    )}

                    {createRole === 'VIEWER' && createAssignedCustomers.length > 0 && (
                      <label
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          fontSize: 12,
                          marginTop: 4,
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={createRestrictToAssigned}
                          onChange={(e) => setCreateRestrictToAssigned(e.target.checked)}
                        />
                        지정 센터 외 타 센터 CCP 모니터링 제한
                      </label>
                    )}
                  </div>
                )}

                {/* Step 3: Username (min 4 chars) */}
                {wizardCenterReady && (
                  <div className="user-wizard-step prov-step-reveal">
                    <div className="user-wizard-step-head">
                      <span className={`user-wizard-num ${wizardUsernameReady ? 'is-done' : 'is-active'}`}>
                        {wizardUsernameReady ? <Check size={11} /> : isStaffOrLowerRole(createRole) ? '3' : '2'}
                      </span>
                      <span className="user-wizard-step-title">아이디 입력 (4자 이상) *</span>
                      <span
                        style={{
                          marginLeft: 'auto',
                          fontSize: 11.5,
                          fontWeight: 600,
                          color: isDuplicateUsername
                            ? 'var(--err-fg)'
                            : wizardUsernameReady
                              ? '#15803d'
                              : 'var(--muted)',
                        }}
                      >
                        {isDuplicateUsername
                          ? '이미 존재하는 아이디입니다'
                          : wizardUsernameReady
                            ? '사용 가능 ✓'
                            : `${trimmedUsername.length}/4자 이상`}
                      </span>
                    </div>
                    <input
                      className="input mono"
                      value={createUsername}
                      onChange={(e) => setCreateUsername(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && wizardUsernameReady && !wizardDisplayNameReady) {
                          e.preventDefault();
                          createDisplayInputRef.current?.focus();
                        }
                      }}
                      placeholder="예: manager01 (영문/숫자 4자 이상)"
                      autoFocus
                    />
                  </div>
                )}

                {/* Step 4: Display Name (min 2 chars, shown ONLY after valid username) */}
                {wizardUsernameReady && (
                  <div className="user-wizard-step prov-step-reveal">
                    <div className="user-wizard-step-head">
                      <span className={`user-wizard-num ${wizardDisplayNameReady ? 'is-done' : 'is-active'}`}>
                        {wizardDisplayNameReady ? <Check size={11} /> : isStaffOrLowerRole(createRole) ? '4' : '3'}
                      </span>
                      <span className="user-wizard-step-title">이름 입력 (2자 이상) *</span>
                      <span
                        style={{
                          marginLeft: 'auto',
                          fontSize: 11.5,
                          fontWeight: 600,
                          color: wizardDisplayNameReady ? '#15803d' : 'var(--muted)',
                        }}
                      >
                        {wizardDisplayNameReady ? '입력 완료 ✓' : `${createDisplayName.trim().length}/2자 이상`}
                      </span>
                    </div>
                    <input
                      ref={createDisplayInputRef}
                      className="input"
                      value={createDisplayName}
                      onChange={(e) => setCreateDisplayName(e.target.value)}
                      placeholder="예: 홍길동 (센터장)"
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
                  {!createRole
                    ? '1단계: 권한 등급을 선택하세요'
                    : !wizardCenterReady
                      ? '2단계: 소속 센터를 지정하세요'
                      : !wizardUsernameReady
                        ? '아이디를 4자 이상 입력하세요'
                        : !wizardDisplayNameReady
                          ? '이름을 2자 이상 입력하세요'
                          : `${createRole} · ${trimmedUsername} 생성 준비 완료`}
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

      {/* Infra Provisioning Center Picker Popup reused in Add Account Wizard */}
      <CenterPickerModal
        open={createCenterPopupOpen}
        isSubModal
        multiple
        customers={customers}
        selected={createAssignedCustomers}
        requireAtLeastOne={createRole === 'STAFF'}
        title={createRole === 'STAFF' ? '소속 센터 선택 (필수)' : '담당 센터 선택'}
        subtitle="인프라 프로비저닝 센터 목록에서 계정에 허용할 센터를 선택하세요."
        onClose={() => setCreateCenterPopupOpen(false)}
        onConfirmMulti={(picked) => setCreateAssignedCustomers(picked)}
      />

      {/* Modal 2: Scope Editor Modal (Staff / Viewer only) */}
      {scopeModalUser && (
        <div className="modal-backdrop" onClick={() => setScopeModalUser(null)}>
          <div
            className="modal-card"
            style={{ width: 560, maxWidth: '94vw' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="chip">CENTER SCOPE</span>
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
                {scopeModalUser.role === 'STAFF'
                  ? 'STAFF(센터 매니저·간부) 계정은 지정된 소속 센터의 CCP, 상담사 확인 및 허용 시 Agent Group 배정만 접근합니다.'
                  : 'VIEWER 계정에 담당 센터를 지정하면 해당 센터 중심으로 모니터링합니다.'}
              </div>

              {scopeModalUser.role === 'STAFF' && (
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 10px',
                    borderRadius: 6,
                    border: '1px solid var(--border)',
                    background: scopeAllowAgentGroup ? 'rgba(22, 163, 74, 0.08)' : 'var(--surface-alt)',
                    cursor: 'pointer',
                    fontSize: 12.5,
                    fontWeight: 600,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={scopeAllowAgentGroup}
                    onChange={(e) => setScopeAllowAgentGroup(e.target.checked)}
                  />
                  본인 소속 센터 Agent Group 배정 접근 허용 (기본 OFF)
                </label>
              )}

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 10px',
                  borderRadius: 6,
                  border: '1px solid var(--border)',
                  background: 'var(--surface-alt)',
                  cursor: scopeModalUser.role === 'STAFF' ? 'default' : 'pointer',
                  fontSize: 12.5,
                  fontWeight: 600,
                  opacity: scopeModalUser.role === 'STAFF' ? 0.85 : 1,
                }}
              >
                <input
                  type="checkbox"
                  checked={scopeModalUser.role === 'STAFF' ? true : scopeRestrict}
                  disabled={scopeModalUser.role === 'STAFF'}
                  onChange={(e) => setScopeRestrict(e.target.checked)}
                />
                {scopeModalUser.role === 'STAFF'
                  ? '소속 센터 외 타 센터 접근 · API 호출 제한 (STAFF 필수 적용)'
                  : '담당 센터 외 타 센터 CCP 모니터링 · API 접근 제한'}
              </label>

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
                    <span style={{ fontSize: 12, color: scopeModalUser.role === 'STAFF' ? 'var(--warn)' : 'var(--muted)' }}>
                      {scopeModalUser.role === 'STAFF' ? '소속 센터를 1개 이상 선택하세요.' : '선택된 센터 없음 (전체)'}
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

      {/* Infra Provisioning Center Picker Popup reused in Scope Editor */}
      <CenterPickerModal
        open={scopeCenterPopupOpen}
        isSubModal
        multiple
        customers={customers}
        selected={scopeCustomers}
        requireAtLeastOne={scopeModalUser?.role === 'STAFF'}
        title="소속 / 담당 센터 선택"
        onClose={() => setScopeCenterPopupOpen(false)}
        onConfirmMulti={(picked) => setScopeCustomers(picked)}
      />

      {/* Modal 3: PW Reset Modal */}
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
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 8,
                    padding: '9px 11px',
                    borderRadius: 7,
                    border: `1px solid ${pwResetMode === 'initial' ? 'var(--primary)' : 'var(--border)'}`,
                    background: pwResetMode === 'initial' ? 'var(--chip-bg)' : 'var(--surface-alt)',
                    cursor: 'pointer',
                    fontSize: 12.5,
                  }}
                >
                  <input
                    type="radio"
                    name="pwResetMode"
                    checked={pwResetMode === 'initial'}
                    onChange={() => setPwResetMode('initial')}
                  />
                  <div>
                    <div style={{ fontWeight: 700 }}>최초 로그인 상태로 초기화 (권장)</div>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>
                      다음 로그인 시 사용자가 직접 새 비밀번호를 설정하도록 안내합니다.
                    </div>
                  </div>
                </label>

                <label
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 8,
                    padding: '9px 11px',
                    borderRadius: 7,
                    border: `1px solid ${pwResetMode === 'temp' ? 'var(--primary)' : 'var(--border)'}`,
                    background: pwResetMode === 'temp' ? 'var(--chip-bg)' : 'var(--surface-alt)',
                    cursor: 'pointer',
                    fontSize: 12.5,
                  }}
                >
                  <input
                    type="radio"
                    name="pwResetMode"
                    checked={pwResetMode === 'temp'}
                    onChange={() => setPwResetMode('temp')}
                  />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700 }}>임시 비밀번호 직접 지정</div>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2, marginBottom: pwResetMode === 'temp' ? 8 : 0 }}>
                      임시 비밀번호로 로그인 후 즉시 새 비밀번호 재설정을 요구합니다.
                    </div>
                    {pwResetMode === 'temp' && (
                      <input
                        type="password"
                        className="input sm"
                        value={pwResetTemp}
                        onChange={(e) => setPwResetTemp(e.target.value)}
                        placeholder="임시 비밀번호 (6자 이상)"
                        autoFocus
                      />
                    )}
                  </div>
                </label>
              </div>
              <div className="modal-footer">
                <span />
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="btn sm" disabled={pwResetBusy} onClick={() => setPwResetUser(null)}>
                    취소
                  </button>
                  <button
                    type="submit"
                    className="btn sm primary"
                    disabled={pwResetBusy || (pwResetMode === 'temp' && pwResetTemp.trim().length < 6)}
                  >
                    {pwResetBusy ? '처리 중...' : '비밀번호 초기화'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 4: User Delete / Permanent Confirm Modal */}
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
                  ? '유예기간 종료 전에 다음 계정을 즉시 영구 삭제하시겠습니까?'
                  : '다음 계정을 삭제 처리하시겠습니까?'}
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
                <div><strong>권한 등급:</strong> {deleteTargetState.user.role}</div>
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
                <div><strong>권한 등급:</strong> {restoreTargetUser.role}</div>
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
                <span className="chip">{permModalUser.role}</span>
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>
                  계정별 세부 권한 설정 ({permModalUser.displayName || permModalUser.username})
                </span>
              </div>
              <button type="button" className="btn xs" disabled={savingPerms} onClick={() => setPermModalUser(null)}>
                <X size={13} /> 닫기
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5 }}>
                역할(<strong>{permModalUser.role}</strong>)의 기본 권한을 그대로 상속하거나, 계정 단위로 특정 기능만 <strong>허용</strong> 또는 <strong>차단</strong>할 수 있습니다. (계정·인프라 관리자 메뉴 제외)
              </div>

              <div className="table-wrap" style={{ maxHeight: '54vh' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th style={{ width: 84 }}>분류</th>
                      <th>메뉴 / 기능</th>
                      <th style={{ width: 96, textAlign: 'center' }}>역할 기본값</th>
                      <th style={{ width: 220, textAlign: 'center' }}>계정 개별 설정</th>
                    </tr>
                  </thead>
                  <tbody>
                    {matrix
                      .filter((r) => !r.key.startsWith('admin.'))
                      .map((row) => {
                        const baseAllowed = roleDefaultFor(row, permModalUser.role);
                        const hasOv = Object.prototype.hasOwnProperty.call(permDraftOverrides, row.key);
                        const mode: 'inherit' | 'allow' | 'deny' = !hasOv
                          ? 'inherit'
                          : permDraftOverrides[row.key]
                            ? 'allow'
                            : 'deny';
                        const lockedTempGrant =
                          row.key === 'person.temp_grant' && permModalUser.role !== 'OPERATOR';
                        return (
                          <tr key={row.key}>
                            <td><span className="chip">{row.group}</span></td>
                            <td style={{ fontSize: 12, fontWeight: 600 }}>
                              <div>{row.label}</div>
                              {lockedTempGrant && (
                                <div style={{ fontSize: 10.5, color: 'var(--muted)', fontWeight: 400 }}>
                                  OPERATOR 이상 등급에서만 위임 가능합니다.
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
                    <label className="field-label">아이디 (4자 이상) *</label>
                    <input
                      className="input mono"
                      value={editUsername}
                      disabled={savingEdit || editModalUser.username === 'admin' || editModalUser.username === user?.username}
                      onChange={(e) => setEditUsername(e.target.value)}
                      placeholder="영문 · 숫자 4자 이상"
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
                    <label className="field-label">이름 (2자 이상) *</label>
                    <input
                      className="input"
                      value={editDisplayName}
                      disabled={savingEdit}
                      onChange={(e) => setEditDisplayName(e.target.value)}
                      placeholder="예: 홍길동 (센터장)"
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label className="field-label">권한 등급</label>
                    <select
                      className="select"
                      value={editRole}
                      disabled={savingEdit || editModalUser.username === 'admin'}
                      onChange={(e) => {
                        const nextRole = e.target.value;
                        setEditRole(nextRole);
                        if (nextRole === 'STAFF') {
                          setEditRestrictToAssigned(true);
                        } else if (nextRole === 'VIEWER') {
                          setEditAllowAgentGroup(false);
                        } else {
                          setEditAssignedCustomers([]);
                          setEditRestrictToAssigned(false);
                          setEditAllowAgentGroup(false);
                        }
                      }}
                    >
                      <option value="ADMIN">ADMIN (관리자)</option>
                      <option value="OPERATOR">OPERATOR (운영자)</option>
                      <option value="STAFF">STAFF (센터 매니저·간부)</option>
                      <option value="VIEWER">VIEWER (조회 전용)</option>
                    </select>
                  </div>

                  <div>
                    <label className="field-label">계정 상태</label>
                    <select
                      className="select"
                      value={editIsActive ? 'ACTIVE' : 'STOPPED'}
                      disabled={savingEdit || editModalUser.username === 'admin' || editModalUser.username === user?.username}
                      onChange={(e) => setEditIsActive(e.target.value === 'ACTIVE')}
                    >
                      <option value="ACTIVE">활성 (로그인 허용)</option>
                      <option value="STOPPED">중지 (로그인 차단)</option>
                    </select>
                  </div>
                </div>

                {isStaffOrLowerRole(editRole) && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 4 }}>
                    <label className="field-label" style={{ marginBottom: 0 }}>
                      {editRole === 'STAFF' ? '소속 센터 지정 (필수) *' : '담당 센터 지정 (선택)'}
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
                          <span style={{ fontSize: 12, color: editRole === 'STAFF' ? 'var(--warn)' : 'var(--muted)' }}>
                            {editRole === 'STAFF'
                              ? '소속 센터를 1개 이상 선택해 주세요.'
                              : '미지정 (전체 센터 조회 가능)'}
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

                    {editRole === 'STAFF' && (
                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          padding: '7px 10px',
                          borderRadius: 6,
                          border: '1px solid var(--border)',
                          background: editAllowAgentGroup ? 'rgba(22, 163, 74, 0.08)' : 'var(--surface-alt)',
                          cursor: 'pointer',
                          fontSize: 12,
                          fontWeight: 600,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={editAllowAgentGroup}
                          disabled={savingEdit}
                          onChange={(e) => setEditAllowAgentGroup(e.target.checked)}
                        />
                        소속 센터 Agent Group 배정 접근 허용 (기본 OFF)
                      </label>
                    )}

                    {editRole === 'VIEWER' && editAssignedCustomers.length > 0 && (
                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          fontSize: 12,
                          color: 'var(--text)',
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={editRestrictToAssigned}
                          disabled={savingEdit}
                          onChange={(e) => setEditRestrictToAssigned(e.target.checked)}
                        />
                        담당 센터 외 타 센터 접근 제한
                      </label>
                    )}
                  </div>
                )}
              </div>

              <div className="modal-footer">
                <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                  비밀번호 초기화 및 개별 세부 권한은 목록 버튼에서 별도 관리할 수 있습니다.
                </span>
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
        requireAtLeastOne={editRole === 'STAFF'}
        title={editRole === 'STAFF' ? '소속 센터 선택 (필수)' : '담당 센터 선택'}
        subtitle="인프라 프로비저닝 센터 목록에서 계정에 허용할 센터를 선택하세요."
        onClose={() => setEditCenterPopupOpen(false)}
        onConfirmMulti={(picked) => setEditAssignedCustomers(picked)}
      />
    </div>
  );
};

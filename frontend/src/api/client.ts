import {
  ActiveSessionsResponse,
  AffiliationMajorDto,
  ApAgentUpdateItem,
  ApBatchCreateResponse,
  ApBatchDeleteResponse,
  ApBatchResultItem,
  ApContextResponse,
  ApCtiDto,
  ApRegistryResponse,
  ApRegistrySaveRequest,
  ApTestResponse,
  AuditLogPageResponse,
  BatchActionResponse,
  BatchCheckResponse,
  BatchRequest,
  CcpCenterDetailDto,
  CcpMappingOverrideDto,
  CcpStreamEventDto,
  CcpSummaryResponse,
  CenterAuditResponse,
  CenterMappingDto,
  CenterRequest,
  CheckUsernameResponse,
  CmCenterApplyResponse,
  CmCenterCheckResponse,
  CmCenterCreateResponse,
  CmCenterStatusResponse,
  ConnectRequest,
  ConnectResponse,
  CustomerDto,
  DialPlanBackupMetaDto,
  DialPlanBackupPreviewResponse,
  DialPlanCenterDto,
  DialPlanDatabaseDto,
  EmptyNumberReportDto,
  ForceLogoutResponse,
  HealthResponse,
  IpAllowlistResponse,
  LoginResponse,
  LookupSearchResponse,
  MediaBatchActionResponse,
  MediaLinksResponse,
  MediaTestResponse,
  MyPermissionsResponse,
  MyTempPermissionStatusResponse,
  OxeCheckCmdResponse,
  OxeCheckResponse,
  OxeExecuteRequest,
  OxeExecuteResponse,
  OxeScriptRequest,
  OxeScriptResponse,
  OxeSshStatusResponse,
  OxeSshTestResponse,
  OxeUnifiedValidateResponse,
  OxeValidateResponse,
  PersonCheckSummary,
  PersonCreateSummary,
  PersonDeleteSummary,
  PersonLoginPoolResponse,
  PersonManageListResponse,
  PersonUpdateSummary,
  AgentGroupAssignRequest,
  AgentGroupAssignResponse,
  AgentGroupWorkspaceResponse,
  PortalSettingsResponse,
  RbacPermissionRowDto,
  RecseeDbTestRequest,
  RecseeDbTestResponse,
  RecseeOverlapResponse,
  RecseeOverviewResponse,
  SessionKeepaliveResponse,
  SessionPolicyDto,
  SessionPolicyUpdateRequest,
  SnapshotCaptureResponse,
  SnapshotDiffResponse,
  SnapshotMetaDto,
  SnapshotRestoreResponse,
  StatServerHealthDto,
  SttOverviewResponse,
  TempPermPendingCountResponse,
  TempPermissionAdminListResponse,
  TempPermissionRequestDto,
  UnifiedDeleteExecuteResponse,
  UnifiedDeleteScanResponse,
  UnusedItemsResponse,
  UnusedLookupMapResponse,
  UnusedPolicyDto,
  UnusedPreviewResponse,
  UnusedResourceConnectorsResponse,
  UnusedSyncStatusResponse,
  UsageMode,
  UsageRoleScope,
  UsageSummaryResponse,
  UserInfo,
} from '../types/portal';

const TOKEN_KEY = 'call_infra_jwt_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

let onUnauthorizedCallback: ((reason?: string) => void) | null = null;
export function setUnauthorizedHandler(cb: ((reason?: string) => void) | null) {
  onUnauthorizedCallback = cb;
}

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  skipAuthRedirect = false
): Promise<T> {
  const headers = new Headers(options.headers || {});
  const token = getStoredToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let parsed: any = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { message: text };
    }
  }

  if (res.status === 401 && !skipAuthRedirect) {
    setStoredToken(null);
    const serverMsg = typeof parsed?.message === 'string' ? parsed.message : undefined;
    if (onUnauthorizedCallback) onUnauthorizedCallback(serverMsg);
  }

  if (!res.ok) {
    const rawMsg = parsed?.message || parsed?.error || parsed?.detail || `요청 실패 (HTTP ${res.status})`;
    const cleanMsg =
      String(rawMsg)
        .replace(/^(?:[a-zA-Z0-9_]+\.)+[A-Za-z0-9_]*(?:Exception|Error):\s*/, '')
        .trim() || `요청 실패 (HTTP ${res.status})`;
    throw new Error(cleanMsg);
  }
  return parsed as T;
}

async function downloadFile(url: string, fallbackName: string) {
  const headers = new Headers();
  const token = getStoredToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const res = await fetch(url, { headers });
  if (res.status === 401) {
    setStoredToken(null);
    if (onUnauthorizedCallback) onUnauthorizedCallback();
    throw new Error('인증이 만료되었습니다. 다시 로그인해 주세요.');
  }
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(txt || `다운로드 실패 (${res.status})`);
  }

  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') || '';
  const match = cd.match(/filename="?([^"]+)"?/i);
  const filename = match ? match[1] : fallbackName;

  const link = document.createElement('a');
  const objUrl = URL.createObjectURL(blob);
  link.href = objUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(objUrl);
}

export const api = {
  // Auth & Users
  checkUsername: (username: string) =>
    requestJson<CheckUsernameResponse>(
      '/api/auth/check-username',
      { method: 'POST', body: JSON.stringify({ username }) },
      true
    ),
  login: (username: string, password: string) =>
    requestJson<LoginResponse>(
      '/api/auth/login',
      { method: 'POST', body: JSON.stringify({ username, password }) },
      true
    ),
  completeInitialPassword: (setupToken: string, newPassword: string) =>
    requestJson<LoginResponse>(
      '/api/auth/complete-initial-password',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${setupToken}` },
        body: JSON.stringify({ newPassword }),
      },
      true
    ),
  me: () => requestJson<UserInfo>('/api/auth/me'),
  getSessionPolicy: () => requestJson<SessionPolicyDto>('/api/auth/session-policy'),
  getAdminSessionPolicy: () => requestJson<SessionPolicyDto>('/api/admin/session-policy'),
  getActiveSessions: () => requestJson<ActiveSessionsResponse>('/api/admin/sessions'),
  forceLogoutSession: (username: string) =>
    requestJson<ForceLogoutResponse>(
      `/api/admin/sessions/${encodeURIComponent(username)}/force-logout`,
      { method: 'POST' }
    ),
  updateAdminSessionPolicy: (payload: SessionPolicyUpdateRequest) =>
    requestJson<SessionPolicyDto>('/api/admin/session-policy', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  getAdminIpAllowlist: () => requestJson<IpAllowlistResponse>('/api/admin/ip-allowlist'),
  addAdminIpAllowlist: (cidr: string, memo?: string) =>
    requestJson<IpAllowlistResponse>('/api/admin/ip-allowlist/add', {
      method: 'POST',
      body: JSON.stringify({ cidr, memo: memo || '' }),
    }),
  updateAdminIpAllowlistMemo: (cidr: string, memo: string) =>
    requestJson<IpAllowlistResponse>('/api/admin/ip-allowlist/memo', {
      method: 'PUT',
      body: JSON.stringify({ cidr, memo }),
    }),
  removeAdminIpAllowlist: (cidr: string) =>
    requestJson<IpAllowlistResponse>('/api/admin/ip-allowlist/remove', {
      method: 'POST',
      body: JSON.stringify({ cidr }),
    }),
  keepaliveSession: () =>
    requestJson<SessionKeepaliveResponse>('/api/auth/keepalive', { method: 'POST' }),
  logout: (reason?: string, idleMinutes?: number) =>
    requestJson<{ ok: boolean }>(
      '/api/auth/logout',
      {
        method: 'POST',
        ...(reason ? { body: JSON.stringify({ reason, idleMinutes }) } : {}),
      },
      true
    ),
  changePassword: (currentPassword: string, newPassword: string) =>
    requestJson<{ ok: boolean }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  listUsers: () => requestJson<UserInfo[]>('/api/users'),
  createUser: (payload: {
    username: string;
    password?: string;
    displayName: string;
    role?: string;
    affiliationMajorId?: string;
    affiliationSubId?: string;
    assignedCustomers?: string[];
    restrictToAssigned?: boolean;
    allowAgentGroup?: boolean;
    allowApInfo?: boolean;
    allowUnusedRead?: boolean;
    permissionOverrides?: Record<string, boolean>;
  }) => requestJson<UserInfo>('/api/users', { method: 'POST', body: JSON.stringify(payload) }),
  updateUser: (
    id: number,
    payload: {
      username?: string;
      displayName?: string;
      role?: string;
      affiliationMajorId?: string;
      affiliationSubId?: string;
      isActive?: boolean;
      resetPassword?: string;
      resetToInitial?: boolean;
      assignedCustomers?: string[];
      restrictToAssigned?: boolean;
      allowAgentGroup?: boolean;
      allowApInfo?: boolean;
      allowUnusedRead?: boolean;
      permissionOverrides?: Record<string, boolean>;
    }
  ) => requestJson<UserInfo>(`/api/users/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteUser: (id: number, permanent = false) =>
    requestJson<{ deleted: boolean; permanent: boolean; user?: UserInfo }>(
      `/api/users/${id}?permanent=${permanent}`,
      { method: 'DELETE' }
    ),
  restoreUser: (id: number) =>
    requestJson<UserInfo>(`/api/users/${id}/restore`, { method: 'POST' }),

  // Health & Connection
  health: () => requestJson<HealthResponse>('/api/health', {}, true),
  connect: (req?: ConnectRequest) =>
    requestJson<ConnectResponse>('/api/connect', {
      method: 'POST',
      body: req ? JSON.stringify(req) : '{}',
    }),
  disconnect: () => requestJson<HealthResponse>('/api/disconnect', { method: 'POST' }),

  // Customers Catalog
  listCustomers: () => requestJson<CustomerDto[]>('/api/customers'),
  upsertCustomer: (dto: CustomerDto) =>
    requestJson<CustomerDto>('/api/customers', { method: 'POST', body: JSON.stringify(dto) }),
  deleteCustomer: (name: string) =>
    requestJson<{ deleted: boolean }>(`/api/customers/${encodeURIComponent(name)}`, {
      method: 'DELETE',
    }),

  // OXE Script
  validateOxe: (dnRaw: string, ctiRaw: string) =>
    requestJson<OxeValidateResponse>('/api/oxe/validate', {
      method: 'POST',
      body: JSON.stringify({ dnRaw, ctiRaw }),
    }),
  generateOxe: (req: OxeScriptRequest, recordAudit = true) =>
    requestJson<OxeScriptResponse>(`/api/oxe/generate?recordAudit=${recordAudit}`, {
      method: 'POST',
      body: JSON.stringify(req),
    }),
  buildOxeCheckCmd: (dnRaw: string, ctiRaw: string, nodeNumber = 1) =>
    requestJson<OxeCheckCmdResponse>('/api/oxe/check-cmd', {
      method: 'POST',
      body: JSON.stringify({ dnRaw, ctiRaw, nodeNumber }),
    }),
  validateOxeUnified: (raw: string) =>
    requestJson<OxeUnifiedValidateResponse>('/api/oxe/validate-unified', {
      method: 'POST',
      body: JSON.stringify({ raw }),
    }),
  getOxeSshStatus: () => requestJson<OxeSshStatusResponse>('/api/oxe/ssh-status'),
  testOxeSsh: (payload: {
    targetNode?: 'A' | 'B';
    host?: string;
    sshPort?: number;
    sshUsername?: string;
    sshAuthMode?: 'PASSWORD' | 'KEY';
    sshPassword?: string;
    sshPrivateKey?: string;
  }) =>
    requestJson<OxeSshTestResponse>('/api/oxe/ssh-test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  checkOxePbx: (payload: {
    unifiedRaw?: string;
    dnRaw?: string;
    ctiRaw?: string;
    nodeNumber?: number;
    targetNode?: 'A' | 'B' | '';
  }) =>
    requestJson<OxeCheckResponse>('/api/oxe/check', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  executeOxePbx: (req: OxeExecuteRequest) =>
    requestJson<OxeExecuteResponse>('/api/oxe/execute', {
      method: 'POST',
      body: JSON.stringify(req),
    }),

  // Config Extension Batch
  checkBatch: (req: BatchRequest) =>
    requestJson<BatchCheckResponse>('/api/check', { method: 'POST', body: JSON.stringify(req) }),
  createBatch: (req: BatchRequest) =>
    requestJson<BatchActionResponse>('/api/create', { method: 'POST', body: JSON.stringify(req) }),
  deleteBatch: (req: BatchRequest) =>
    requestJson<BatchActionResponse>('/api/delete', { method: 'POST', body: JSON.stringify(req) }),

  // Center Config
  checkCenter: (req: CenterRequest) =>
    requestJson<CmCenterCheckResponse>('/api/center/check', {
      method: 'POST',
      body: JSON.stringify(req),
    }),
  createCenter: (req: CenterRequest) =>
    requestJson<CmCenterCreateResponse>('/api/center/create', {
      method: 'POST',
      body: JSON.stringify(req),
    }),
  getCenterStatus: (centerName: string) =>
    requestJson<CmCenterStatusResponse>('/api/center/status', {
      method: 'POST',
      body: JSON.stringify({ centerName }),
    }),
  applyCenterOptions: (req: CenterRequest) =>
    requestJson<CmCenterApplyResponse>('/api/center/apply', {
      method: 'POST',
      body: JSON.stringify(req),
    }),

  // Person Provisioning
  fetchPersonLogins: (customerName: string) =>
    requestJson<PersonLoginPoolResponse>('/api/person/logins', {
      method: 'POST',
      body: JSON.stringify({ customerName }),
    }),
  checkPersons: (customerName: string, items: any[]) =>
    requestJson<PersonCheckSummary>('/api/person/check', {
      method: 'POST',
      body: JSON.stringify({ customerName, items }),
    }),
  createPersons: (customerName: string, doGeneral: boolean, doAgentLogin: boolean, items: any[]) =>
    requestJson<PersonCreateSummary>('/api/person/create', {
      method: 'POST',
      body: JSON.stringify({ customerName, doGeneral, doAgentLogin, items }),
    }),
  listPersons: (customerName: string) =>
    requestJson<PersonManageListResponse>('/api/person/list', {
      method: 'POST',
      body: JSON.stringify({ customerName }),
    }),
  updatePersons: (customerName: string, manageItems: any[]) =>
    requestJson<PersonUpdateSummary>('/api/person/update', {
      method: 'POST',
      body: JSON.stringify({ customerName, manageItems }),
    }),
  deletePersons: (customerName: string, manageItems: any[]) =>
    requestJson<PersonDeleteSummary>('/api/person/delete', {
      method: 'POST',
      body: JSON.stringify({ customerName, manageItems }),
    }),

  // Agent Group Provisioning
  getAgentGroupWorkspace: (customerName: string, includeOtherCenters = false, refresh = false) =>
    requestJson<AgentGroupWorkspaceResponse>('/api/agent-groups/workspace', {
      method: 'POST',
      body: JSON.stringify({ customerName, includeOtherCenters, refresh }),
    }),
  assignAgentGroupMembers: (req: AgentGroupAssignRequest) =>
    requestJson<AgentGroupAssignResponse>('/api/agent-groups/assign', {
      method: 'POST',
      body: JSON.stringify(req),
    }),

  // Dial-Plan
  loadDialPlan: () => requestJson<DialPlanDatabaseDto>('/api/dialplan'),
  saveDialPlan: (db: DialPlanDatabaseDto, reason = 'WEB_SAVE') =>
    requestJson<DialPlanDatabaseDto>(`/api/dialplan?reason=${encodeURIComponent(reason)}`, {
      method: 'PUT',
      body: JSON.stringify(db),
    }),
  saveCenter: (centerKey: string, payload: DialPlanCenterDto) =>
    requestJson<DialPlanCenterDto>(`/api/dialplan/centers/${encodeURIComponent(centerKey)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  toggleCenterStatus: (centerKey: string) =>
    requestJson<DialPlanCenterDto>(
      `/api/dialplan/centers/${encodeURIComponent(centerKey)}/toggle-status`,
      { method: 'POST' }
    ),
  popupCreateCenter: (customer: CustomerDto, createConfigFolders: boolean) =>
    requestJson<{
      ok: boolean;
      center: DialPlanCenterDto;
      customer: CustomerDto;
      cmResult?: CmCenterCreateResponse;
      message: string;
    }>('/api/dialplan/centers/popup-create', {
      method: 'POST',
      body: JSON.stringify({ customer, createConfigFolders }),
    }),
  deleteDialPlanCenter: (centerKey: string, deleteConfig: boolean) =>
    requestJson<{ ok: boolean; centerId: string; project: string; message: string }>(
      `/api/dialplan/centers/${encodeURIComponent(centerKey)}?deleteConfig=${deleteConfig}`,
      { method: 'DELETE' }
    ),
  emptyNumbers: () => requestJson<EmptyNumberReportDto>('/api/dialplan/empty-numbers'),
  listBackups: () => requestJson<DialPlanBackupMetaDto[]>('/api/dialplan/backups'),
  createBackup: (memo: string) =>
    requestJson<DialPlanBackupMetaDto>('/api/dialplan/backups', {
      method: 'POST',
      body: JSON.stringify({ memo }),
    }),
  previewBackup: (backupId: number) =>
    requestJson<DialPlanBackupPreviewResponse>(`/api/dialplan/backups/${backupId}/preview`),
  exportBackupVersion: (backupId: number, format: 'xlsx' | 'csv' | 'json') =>
    downloadFile(
      `/api/dialplan/backups/${backupId}/export/${format}`,
      `dialplan_v${backupId}.${format}`
    ),
  restoreBackup: (backupId: number) =>
    requestJson<DialPlanDatabaseDto>(`/api/dialplan/backups/${backupId}/restore`, {
      method: 'POST',
    }),
  exportDialPlanXlsx: () => downloadFile('/api/dialplan/export/xlsx', 'dialplan_export.xlsx'),
  exportDialPlanCsv: () => downloadFile('/api/dialplan/export/csv', 'dialplan_export.csv'),
  exportDialPlanJson: () => downloadFile('/api/dialplan/export/json', 'dialplan_db.json'),
  importDialPlanFile: (kind: 'xlsx' | 'csv' | 'json', file: File, save = true) => {
    const fd = new FormData();
    fd.append('file', file);
    return requestJson<{ ok: boolean; summary: string; database: DialPlanDatabaseDto }>(
      `/api/dialplan/import/${kind}?save=${save}`,
      { method: 'POST', body: fd }
    );
  },

  // Unified Lookup & Audit
  lookupSearch: (req: {
    query: string;
    customerName?: string;
    sourceMode: 'ALL' | 'CONFIG' | 'DIALPLAN';
    category: string;
    exactMatch: boolean;
    refresh: boolean;
    limit?: number;
  }) => requestJson<LookupSearchResponse>('/api/lookup/search', { method: 'POST', body: JSON.stringify(req) }),
  auditCenter: (customerName: string, refresh = true) =>
    requestJson<CenterAuditResponse>('/api/audit/center', {
      method: 'POST',
      body: JSON.stringify({ customerName, refresh }),
    }),

  // Snapshots
  listSnapshots: () =>
    requestJson<{ snapshotsDir: string; totalCount: number; items: SnapshotMetaDto[] }>('/api/snapshots'),
  captureSnapshot: (label: string, customerName: string, includeGroupsAndScripts: boolean) =>
    requestJson<SnapshotCaptureResponse>('/api/snapshots/capture', {
      method: 'POST',
      body: JSON.stringify({ label, customerName, includeGroupsAndScripts }),
    }),
  deleteSnapshot: (snapshotId: string) =>
    requestJson<{ ok: boolean; deletedId: string }>('/api/snapshots/delete', {
      method: 'POST',
      body: JSON.stringify({ snapshotId }),
    }),
  renameSnapshot: (snapshotId: string, label: string) =>
    requestJson<SnapshotMetaDto>('/api/snapshots/rename', {
      method: 'PUT',
      body: JSON.stringify({ snapshotId, label }),
    }),
  diffSnapshot: (req: {
    leftId: string;
    rightId: string;
    customerFilter?: string;
    categoryFilter?: string;
    searchText?: string;
    onlyChanged: boolean;
  }) =>
    requestJson<SnapshotDiffResponse>('/api/snapshots/diff', {
      method: 'POST',
      body: JSON.stringify(req),
    }),
  restoreSnapshot: (snapshotId: string, identityKeys: string[], deleteAddedObjects: boolean, dryRun: boolean) =>
    requestJson<SnapshotRestoreResponse>('/api/snapshots/restore', {
      method: 'POST',
      body: JSON.stringify({ snapshotId, identityKeys, deleteAddedObjects, dryRun }),
    }),

  // Audit Logs
  queryAuditLogs: (params: Record<string, string | number | undefined>) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v) !== '') qs.set(k, String(v));
    });
    return requestJson<AuditLogPageResponse>(`/api/audit-logs?${qs.toString()}`);
  },
  exportAuditCsv: (params: Record<string, string | undefined>) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v) qs.set(k, v);
    });
    return downloadFile(`/api/audit-logs/export?${qs.toString()}`, 'audit_logs.csv');
  },

  getSettings: () => requestJson<PortalSettingsResponse>('/api/settings'),
  updateSettings: (payload: Partial<PortalSettingsResponse> & { genesys?: any; statServer?: any }) =>
    requestJson<PortalSettingsResponse>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // RBAC, Preferences & External Resource Connectors
  getMyPermissions: () => requestJson<MyPermissionsResponse>('/api/rbac/my-permissions'),
  getRbacMatrix: () => requestJson<RbacPermissionRowDto[]>('/api/admin/rbac'),
  saveRbacMatrix: (rows: RbacPermissionRowDto[]) =>
    requestJson<RbacPermissionRowDto[]>('/api/admin/rbac', {
      method: 'PUT',
      body: JSON.stringify(rows),
    }),
  getAffiliations: () => requestJson<AffiliationMajorDto[]>('/api/admin/affiliations'),
  saveAffiliations: (catalog: AffiliationMajorDto[]) =>
    requestJson<AffiliationMajorDto[]>('/api/admin/affiliations', {
      method: 'PUT',
      body: JSON.stringify(catalog),
    }),
  getMyPreferences: () => requestJson<Record<string, unknown>>('/api/preferences/me'),
  saveMyPreferences: (prefs: Record<string, unknown>) =>
    requestJson<Record<string, unknown>>('/api/preferences/me', {
      method: 'PUT',
      body: JSON.stringify(prefs),
    }),
  getResourceConnectors: () =>
    requestJson<UnusedResourceConnectorsResponse>('/api/resources/connectors'),

  // Temporary Person Edit Permissions (Staff request & Admin/Operator grant)
  getTempPermPresets: () => requestJson<number[]>('/api/temp-permissions/presets'),
  updateTempPermPresets: (durationPresets: number[]) =>
    requestJson<number[]>('/api/temp-permissions/presets', {
      method: 'PUT',
      body: JSON.stringify({ durationPresets }),
    }),
  getTempPermMyStatus: (customerName: string) =>
    requestJson<MyTempPermissionStatusResponse>(
      `/api/temp-permissions/my-status?customerName=${encodeURIComponent(customerName)}`
    ),
  createTempPermRequest: (payload: {
    customerName: string;
    reason: string;
    requestedMinutes?: number;
  }) =>
    requestJson<TempPermissionRequestDto>('/api/temp-permissions/requests', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  cancelTempPermRequest: (id: number) =>
    requestJson<TempPermissionRequestDto>(`/api/temp-permissions/requests/${id}/cancel`, {
      method: 'POST',
    }),
  getTempPermPendingCount: () =>
    requestJson<TempPermPendingCountResponse>('/api/temp-permissions/pending-count'),
  listTempPermRequests: () =>
    requestJson<TempPermissionAdminListResponse>('/api/temp-permissions/requests'),
  approveTempPermRequest: (id: number, payload: { durationMinutes: number; reviewNote?: string }) =>
    requestJson<TempPermissionRequestDto>(`/api/temp-permissions/requests/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  rejectTempPermRequest: (id: number, reviewNote?: string) =>
    requestJson<TempPermissionRequestDto>(`/api/temp-permissions/requests/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reviewNote: reviewNote || '' }),
    }),
  modifyTempPermDuration: (
    id: number,
    payload: { durationMinutes: number; mode?: 'SET_FROM_NOW' | 'EXTEND'; reviewNote?: string }
  ) =>
    requestJson<TempPermissionRequestDto>(`/api/temp-permissions/requests/${id}/duration`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  revokeTempPermRequest: (id: number, reviewNote?: string) =>
    requestJson<TempPermissionRequestDto>(`/api/temp-permissions/requests/${id}/revoke`, {
      method: 'POST',
      body: JSON.stringify({ reviewNote: reviewNote || '' }),
    }),
  directGrantTempPerm: (payload: {
    targetUsername: string;
    customerName: string;
    durationMinutes: number;
    reason?: string;
  }) =>
    requestJson<TempPermissionRequestDto>('/api/temp-permissions/direct-grant', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Real-time CCP (Stat Server)
  getCcpSummary: () => requestJson<CcpSummaryResponse>('/api/ccp/summary'),
  getCcpCenterDetail: (customerName: string) =>
    requestJson<CcpCenterDetailDto>(`/api/ccp/center/${encodeURIComponent(customerName)}`),
  getCcpTopology: () => requestJson<CenterMappingDto[]>('/api/ccp/topology'),
  refreshCcpTopology: () =>
    requestJson<CenterMappingDto[]>('/api/ccp/topology/refresh', { method: 'POST' }),
  saveCcpTopologyOverride: (payload: CcpMappingOverrideDto) =>
    requestJson<CenterMappingDto[]>('/api/ccp/topology/override', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  connectStatServer: (payload?: Record<string, unknown>) =>
    requestJson<StatServerHealthDto>('/api/ccp/statserver/connect', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),
  disconnectStatServer: () =>
    requestJson<StatServerHealthDto>('/api/ccp/statserver/disconnect', { method: 'POST' }),

  // Media: Recsee + Voistore STT & Unified Cascade
  getMediaLinks: () => requestJson<MediaLinksResponse>('/api/media/links'),
  testRecseeConnection: (payload?: {
    baseUrl?: string;
    username?: string;
    password?: string;
    trustSelfSigned?: boolean;
  }) =>
    requestJson<MediaTestResponse>('/api/media/recsee/test', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),
  getRecseeOverview: () => requestJson<RecseeOverviewResponse>('/api/media/recsee/overview'),
  checkRecseeOverlap: (payload: {
    systemCode: string;
    includeDual: boolean;
    items: { extNum: string; chIp: string }[];
  }) =>
    requestJson<RecseeOverlapResponse>('/api/media/recsee/channels/overlap', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createRecseeChannels: (payload: {
    systemCode: string;
    includeDual: boolean;
    recordingUse?: string;
    recordingType?: string;
    recordingMethod?: string;
    screenYn?: string;
    items: { extNum: string; chIp: string }[];
  }) =>
    requestJson<MediaBatchActionResponse>('/api/media/recsee/channels', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  modifyRecseeChannel: (payload: {
    systemCode: string;
    oldSysCode?: string;
    chNum?: string;
    extNum: string;
    chIp: string;
    recYn?: string;
    recType?: string;
    recKind?: string;
    screenYn?: string;
    syncDual?: boolean;
  }) =>
    requestJson<MediaBatchActionResponse>('/api/media/recsee/channels', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteRecseeChannels: (payload: {
    items: {
      sysCode?: string;
      sysName?: string;
      chNum?: string;
      extNum: string;
      includeDual?: boolean;
    }[];
  }) =>
    requestJson<MediaBatchActionResponse>('/api/media/recsee/channels/delete', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  testSttConnection: (payload?: {
    baseUrl?: string;
    username?: string;
    password?: string;
    forceDuplicateLogin?: boolean;
    trustSelfSigned?: boolean;
  }) =>
    requestJson<MediaTestResponse>('/api/media/stt/test', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),
  getSttOverview: (recId?: string) =>
    requestJson<SttOverviewResponse>(
      `/api/media/stt/overview${recId ? `?recId=${encodeURIComponent(recId)}` : ''}`
    ),
  createSttChannels: (payload: {
    recId?: string;
    trigger?: string;
    extIp?: string;
    items: { ext: string; voIP: string; chNum?: number }[];
  }) =>
    requestJson<MediaBatchActionResponse>('/api/media/stt/channels', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  modifySttChannel: (payload: {
    recId?: string;
    ext: string;
    chNum: number;
    extIp?: string;
    voIP: string;
    trigger?: string;
    sharedExt?: string;
    deviceName?: string;
  }) =>
    requestJson<MediaBatchActionResponse>('/api/media/stt/channels', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteSttChannels: (payload: { recId?: string; exts: string[] }) =>
    requestJson<MediaBatchActionResponse>('/api/media/stt/channels/delete', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createSttAccounts: (payload: {
    defaultGroupNum?: string;
    defaultAuthType?: string;
    defaultPassword?: string;
    items: {
      userName: string;
      userId: string;
      userPw?: string;
      ext?: string;
      ctiId?: string;
      voIP?: string;
      groupNum?: string;
      authType?: string;
    }[];
  }) =>
    requestJson<MediaBatchActionResponse>('/api/media/stt/accounts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  modifySttAccount: (payload: {
    userNum: string;
    userName: string;
    userId: string;
    userPw?: string;
    ext?: string;
    ctiId?: string;
    voIP?: string;
    authType?: string;
    status?: number;
  }) =>
    requestJson<MediaBatchActionResponse>('/api/media/stt/accounts', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteSttAccounts: (payload: { userNums: string[] }) =>
    requestJson<MediaBatchActionResponse>('/api/media/stt/accounts/delete', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  scanUnifiedDelete: (payload: {
    customerName?: string;
    dnSpec?: string;
    ctiSpec?: string;
    employeeIdsRaw?: string;
    userNamesRaw?: string;
    includeOxeCheck?: boolean;
  }) =>
    requestJson<UnifiedDeleteScanResponse>('/api/unified/delete-scan', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  executeUnifiedDelete: (payload: {
    customerName?: string;
    continueOnLayerError?: boolean;
    doRecsee: boolean;
    recseeItems: {
      sysCode?: string;
      sysName?: string;
      chNum?: string;
      extNum: string;
      includeDual?: boolean;
    }[];
    doSttChannel: boolean;
    sttRecId?: string;
    sttChannelExts: string[];
    doSttAccount: boolean;
    sttAccountUserNums: string[];
    doPerson: boolean;
    personTargets: {
      originalUserName: string;
      originalEmployeeId: string;
      userName: string;
      employeeId: string;
    }[];
    doApAgents?: boolean;
    apAgentIds?: string[];
    doApCtis?: boolean;
    apCtiTargets?: ApCtiDto[];
    doGenesysConfig: boolean;
    dnSpec?: string;
    ctiSpec?: string;
    doAgentDn?: boolean;
    doPlace?: boolean;
    doAgentLogin?: boolean;
    doAcdPosition?: boolean;
    doOxe: boolean;
    oxeNodeNumber?: number;
    oxeTargetNode?: string;
  }) =>
    requestJson<UnifiedDeleteExecuteResponse>('/api/unified/delete-execute', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // LBUcess Omni AP
  getApRegistry: () => requestJson<ApRegistryResponse>('/api/ap/registry'),
  saveApRegistry: (payload: ApRegistrySaveRequest) =>
    requestJson<ApRegistryResponse>('/api/ap/registry/save', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteApRegistry: (webUrl: string, clearDialPlanUrls = true) =>
    requestJson<ApRegistryResponse>('/api/ap/registry/delete', {
      method: 'POST',
      body: JSON.stringify({ webUrl, clearDialPlanUrls }),
    }),
  testApConnection: (payload: {
    customerName?: string;
    webUrl?: string;
    apiBaseUrl?: string;
    username?: string;
    password?: string;
    secondaryPassword?: string;
    autoRotatePassword?: boolean;
    trustSelfSigned?: boolean;
  }) =>
    requestJson<ApTestResponse>('/api/ap/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getApContext: (customerName: string, overrideApUrl = '') =>
    requestJson<ApContextResponse>(
      `/api/ap/context?customerName=${encodeURIComponent(customerName)}${overrideApUrl ? `&overrideApUrl=${encodeURIComponent(overrideApUrl)}` : ''}`
    ),
  batchCreateApAgents: (payload: {
    customerName: string;
    overrideApUrl?: string;
    registerMissingCti?: boolean;
    items: {
      agentId: string;
      agentNm: string;
      roleId: string;
      role: string;
      centerId: string;
      orgId: string;
      agentCtiId: string;
      agentDN: string;
      agentPg: string;
      clientIps: string[];
      agentSkill: string[];
      miniDashboardViewList: string[];
      isDynamicOut: string;
      callNumber: string[];
      tenantCdList: string[];
      brandCdList: string[];
      email?: string;
      agentEmpNo?: string;
    }[];
  }) =>
    requestJson<ApBatchCreateResponse>('/api/ap/agents/batch-create', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  batchDeleteApAgents: (payload: {
    customerName: string;
    overrideApUrl?: string;
    agentIds: string[];
    ctiTargets?: ApCtiDto[];
  }) =>
    requestJson<ApBatchDeleteResponse>('/api/ap/agents/batch-delete', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  batchUpdateApAgents: (payload: {
    customerName: string;
    items: ApAgentUpdateItem[];
  }) =>
    requestJson<ApBatchCreateResponse>('/api/ap/agents/batch-update', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  resetApAgentPassword: (customerName: string, agentId: string) =>
    requestJson<ApBatchResultItem>('/api/ap/agents/reset-password', {
      method: 'POST',
      body: JSON.stringify({ customerName, agentId }),
    }),

  // Unused Resources & Activity Tracking
  getUnusedPolicy: () => requestJson<UnusedPolicyDto>('/api/unused/policy'),
  saveUnusedPolicy: (payload: UnusedPolicyDto) =>
    requestJson<UnusedPolicyDto>('/api/unused/policy', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  testRecseeDb: (payload?: RecseeDbTestRequest) =>
    requestJson<RecseeDbTestResponse>('/api/unused/recsee-db/test', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),
  getUnusedStatus: () => requestJson<UnusedSyncStatusResponse>('/api/unused/status'),
  triggerUnusedSync: (payload?: { mode?: 'INCREMENTAL' | 'FULL_BACKFILL' | 'CENTER_AP'; customerName?: string }) =>
    requestJson<UnusedSyncStatusResponse>('/api/unused/sync', {
      method: 'POST',
      body: JSON.stringify(payload || { mode: 'INCREMENTAL' }),
    }),
  getUnusedPreview: (limit = 5) =>
    requestJson<UnusedPreviewResponse>(`/api/unused/preview?limit=${limit}`),
  getUnusedItems: (params?: {
    resourceType?: string;
    customer?: string;
    stageId?: string;
    minIdleDays?: number;
    search?: string;
    includeNew?: boolean;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.resourceType) qs.set('resourceType', params.resourceType);
    if (params?.customer) qs.set('customer', params.customer);
    if (params?.stageId) qs.set('stageId', params.stageId);
    if (params?.minIdleDays !== undefined) qs.set('minIdleDays', String(params.minIdleDays));
    if (params?.search) qs.set('search', params.search);
    if (params?.includeNew) qs.set('includeNew', 'true');
    if (params?.limit) qs.set('limit', String(params.limit));
    const q = qs.toString();
    return requestJson<UnusedItemsResponse>(`/api/unused/items${q ? `?${q}` : ''}`);
  },
  lookupUnusedMap: (payload: { customerName?: string; extNums?: string[]; agentKeys?: string[] }) =>
    requestJson<UnusedLookupMapResponse>('/api/unused/lookup-map', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  purgeUnusedDeleted: (payload: {
    customerName?: string;
    extNums?: string[];
    ctiLoginIds?: string[];
    apAgentIds?: string[];
    personEmpIds?: string[];
    summaryIds?: number[];
  }) =>
    requestJson<{ removed: number }>('/api/unused/purge-deleted', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Usage Analytics & Telemetry
  sendUsageHeartbeat: (payload: {
    mode: UsageMode;
    customerName?: string;
    deltaSeconds?: number;
    streamOk?: boolean;
  }) =>
    requestJson<{ accepted: boolean }>('/api/usage/heartbeat', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  sendUsageEvent: (payload: {
    category: 'CCP' | 'MENU' | 'SELF_SERVICE' | 'STREAM';
    eventType: string;
    targetKey?: string;
    customerName?: string;
    count?: number;
  }) =>
    requestJson<{ accepted: boolean }>('/api/usage/event', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getUsageSummary: (params?: {
    fromDate?: string;
    toDate?: string;
    roleScope?: UsageRoleScope;
    customer?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.fromDate) qs.set('fromDate', params.fromDate);
    if (params?.toDate) qs.set('toDate', params.toDate);
    if (params?.roleScope) qs.set('roleScope', params.roleScope);
    if (params?.customer) qs.set('customer', params.customer);
    const q = qs.toString();
    return requestJson<UsageSummaryResponse>(`/api/admin/usage/summary${q ? `?${q}` : ''}`);
  },
  exportUsageCsv: (params?: {
    fromDate?: string;
    toDate?: string;
    roleScope?: UsageRoleScope;
    customer?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.fromDate) qs.set('fromDate', params.fromDate);
    if (params?.toDate) qs.set('toDate', params.toDate);
    if (params?.roleScope) qs.set('roleScope', params.roleScope);
    if (params?.customer) qs.set('customer', params.customer);
    const q = qs.toString();
    const fallback = `telops_usage_report_${params?.fromDate || 'recent'}.csv`;
    return downloadFile(`/api/admin/usage/export${q ? `?${q}` : ''}`, fallback);
  },

  rawGet: <T>(url: string) => requestJson<T>(url),
  rawPost: <T>(url: string, body: unknown) =>
    requestJson<T>(url, { method: 'POST', body: JSON.stringify(body) }),
  rawDownload: (url: string, fallbackName: string) => downloadFile(url, fallbackName),
};

export function subscribeCcpStream(
  customer: string,
  onEvent: (ev: CcpStreamEventDto) => void,
  onStreamState?: (active: boolean, error?: string) => void
): () => void {
  let disposed = false;
  let controller: AbortController | null = null;
  let retryTimer: number | null = null;
  let backoffMs = 1500;

  const start = async () => {
    if (disposed) return;
    controller = new AbortController();
    const qs = customer ? `?customer=${encodeURIComponent(customer)}` : '';
    const token = getStoredToken();
    const headers = new Headers({ Accept: 'text/event-stream' });
    if (token) headers.set('Authorization', `Bearer ${token}`);

    try {
      const res = await fetch(`/api/ccp/stream${qs}`, {
        method: 'GET',
        headers,
        cache: 'no-store',
        signal: controller.signal,
      });

      if (res.status === 401) {
        setStoredToken(null);
        onUnauthorizedCallback?.();
        onStreamState?.(false, '인증 만료');
        return;
      }
      if (res.status === 403) {
        onStreamState?.(false, 'CCP 스트림 접근 권한 없음 (403)');
        return;
      }
      if (!res.ok || !res.body) {
        throw new Error(`HTTP ${res.status}`);
      }

      onStreamState?.(true);
      backoffMs = 1500;

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (!disposed) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        buffer = buffer.replace(/\r\n/g, '\n');

        let idx: number;
        while ((idx = buffer.indexOf('\n\n')) >= 0) {
          const frame = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          if (!frame.trim()) continue;

          let eventName = 'message';
          const dataLines: string[] = [];
          for (const line of frame.split('\n')) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
          }
          if (eventName === 'heartbeat' || dataLines.length === 0) continue;
          try {
            const parsed = JSON.parse(dataLines.join('\n')) as CcpStreamEventDto;
            onEvent(parsed);
          } catch {
            // Ignore malformed SSE frame
          }
        }
      }

      if (!disposed) {
        onStreamState?.(false, '스트림 재연결 중...');
        scheduleRetry();
      }
    } catch (err: any) {
      if (disposed || err?.name === 'AbortError') return;
      onStreamState?.(false, err?.message || '연결 재시도 중');
      scheduleRetry();
    }
  };

  const scheduleRetry = () => {
    if (disposed) return;
    if (retryTimer !== null) window.clearTimeout(retryTimer);
    const delay = backoffMs;
    backoffMs = Math.min(8000, backoffMs * 2);
    retryTimer = window.setTimeout(start, delay);
  };

  start();

  return () => {
    disposed = true;
    if (retryTimer !== null) window.clearTimeout(retryTimer);
    if (controller) controller.abort();
  };
}

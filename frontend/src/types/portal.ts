export type NavTabId =
  | 'dashboard'
  | 'ccp'
  | 'unified'
  | 'provision'
  | 'person'
  | 'media'
  | 'dialplan'
  | 'lookup'
  | 'snapshots'
  | 'audit'
  | 'admin-requests'
  | 'admin-users'
  | 'admin-infra';

export interface UserInfo {
  id: number;
  username: string;
  displayName: string;
  role: 'ADMIN' | 'OPERATOR' | 'STAFF' | 'VIEWER' | string;
  affiliationMajorId?: string;
  affiliationMajorName?: string;
  affiliationSubId?: string;
  affiliationSubName?: string;
  centerScoped?: boolean;
  isActive: boolean;
  assignedCustomers?: string[];
  restrictToAssigned?: boolean;
  allowAgentGroup?: boolean;
  allowApInfo?: boolean;
  allowUnusedRead?: boolean;
  permissionOverrides?: Record<string, boolean>;
  mustChangePassword?: boolean;
  failedLoginAttempts?: number;
  deletedAt?: string;
  deleteScheduledAt?: string;
  deletedBy?: string;
  remainingDeleteSeconds?: number;
  lastLoginAt?: string;
  createdAt?: string;
}

export interface CheckUsernameResponse {
  username: string;
  displayName: string;
  role: string;
  requirePasswordSetup: boolean;
  setupToken?: string | null;
}

export interface SessionPolicyDto {
  autoLogoutEnabled: boolean;
  idleTimeoutMinutes: number;
  warningSeconds: number;
  ccpExempt: boolean;
  updatedBy?: string;
  updatedAt?: string;
}

export interface SessionPolicyUpdateRequest {
  autoLogoutEnabled?: boolean;
  idleTimeoutMinutes?: number;
  warningSeconds?: number;
}

export interface SessionKeepaliveResponse {
  token: string;
  tokenExpiresAt: number;
  policy: SessionPolicyDto;
}

export interface IpAllowlistEntryDto {
  cidr: string;
  rawSource: string;
  memo: string;
  containsClientIp: boolean;
  protectedRule: boolean;
  protectedReason: string;
  createdBy: string;
  createdAt: string;
}

export interface IpAllowlistResponse {
  port: number;
  zone: string;
  clientIp: string;
  canManage: boolean;
  firewalldActive: boolean;
  error: string;
  entries: IpAllowlistEntryDto[];
}

export interface LoginResponse {
  token?: string | null;
  tokenExpiresAt?: number | null;
  requirePasswordSetup?: boolean;
  setupToken?: string | null;
  user: UserInfo;
  sessionPolicy?: SessionPolicyDto | null;
}

export interface StatServerHealthDto {
  connected: boolean;
  channelState: string;
  activeEndpoint: string;
  warmStandbyState: string;
  tenantName: string;
  openedMetricsCount: number;
  failedMetricsCount: number;
  tier1CentersCount: number;
  tier2ActiveAgentsCount: number;
  lastError: string;
}

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  connected: boolean;
  channelState: string;
  activeEndpoint: string;
  warmStandbyState: string;
  tenantDbid: number;
  switchDbid: number;
  switchName: string;
  lastError: string;
  ccpVerifyEnabled?: boolean;
  statServer?: StatServerHealthDto;
}

export interface ConnectRequest {
  primaryHost?: string;
  primaryPort?: number;
  backupHost?: string;
  backupPort?: number;
  userName?: string;
  password?: string;
  clientName?: string;
}

export interface ConnectResponse {
  connected: boolean;
  channelState: string;
  activeEndpoint: string;
  warmStandbyState: string;
  tenantDbid: number;
  switchDbid: number;
  message: string;
}

export interface OxePresetDto {
  label: string;
  entityNo: string;
  entityName: string;
  agentPg: string;
  sampleExt: string;
  sampleLoginId: string;
  source: string;
  dnRange: string;
  ctiRange: string;
  note: string;
}

export interface CustomerDto {
  name: string;
  floor: string;
  agentLogin: string[];
  acdPosition: string[];
  agentDn: string[];
  place: string[];
  rsi: string[];
  useVQueue: boolean;
  useIvr: boolean;
  note: string;
  apUrl?: string;
  oxePresets: OxePresetDto[];
}

export interface NumberErrorSpan {
  start: number;
  length: number;
  token: string;
  message: string;
}

export interface NumberParseResult {
  items: string[];
  errors: string[];
  errorSpans: NumberErrorSpan[];
}

export interface OxeValidateResponse {
  dn: NumberParseResult;
  cti: NumberParseResult;
}

export interface OxeScriptRequest {
  mode: 'create' | 'delete';
  customerName?: string;
  dnRaw: string;
  ctiRaw: string;
  entityNo?: string;
  agentPg?: string;
  profileExt?: string;
  profileLogin?: string;
  nodeNumber?: number;
  deliveryMode?: 'COPY' | 'SAVE_SH';
}

export interface OxeScriptResponse {
  ok: boolean;
  errors: string[];
  script: string;
  dnList: string[];
  ctiList: string[];
  lineCount: number;
  executionMode: string;
  message: string;
}

export interface OxeCheckCmdResponse {
  ok: boolean;
  errors: string[];
  command: string;
  dnList: string[];
  ctiList: string[];
}

export interface OxeUnifiedTokenDto {
  number: string;
  kind: 'DN' | 'CTI';
}

export interface OxeUnifiedValidateResponse {
  ok: boolean;
  dnRaw: string;
  ctiRaw: string;
  dnList: string[];
  ctiList: string[];
  tokens: OxeUnifiedTokenDto[];
  errors: string[];
  errorSpans: NumberErrorSpan[];
}

export interface OxeCheckItemDto {
  kind: 'E' | 'C';
  number: string;
  exists: boolean;
  entityNo: string;
  pgs: string[];
  customerName: string;
}

export interface OxeCheckResponse {
  ok: boolean;
  sshEnabled: boolean;
  sshConfigured: boolean;
  host: string;
  nodeLabel: string;
  elapsedSeconds: number;
  dnList: string[];
  ctiList: string[];
  items: OxeCheckItemDto[];
  error: string;
  rawOutput: string;
}

export interface OxeExecuteRequest {
  mode: 'create' | 'delete';
  customerName?: string;
  unifiedRaw?: string;
  dnRaw?: string;
  ctiRaw?: string;
  entityNo?: string;
  agentPg?: string;
  profileExt?: string;
  profileLogin?: string;
  nodeNumber?: number;
  targetNode?: 'A' | 'B' | '';
}

export interface OxeExecuteResponse {
  ok: boolean;
  sshExecuted: boolean;
  sshConfigured: boolean;
  executionMode: 'SSH_AUTO' | 'MANUAL_COPY' | string;
  host: string;
  nodeLabel: string;
  elapsedSeconds: number;
  errors: string[];
  dnList: string[];
  ctiList: string[];
  script: string;
  lineCount: number;
  stdoutText: string;
  stderrText: string;
  message: string;
}

export interface OxeSshStatusResponse {
  sshEnabled: boolean;
  sshConfigured: boolean;
  activeNode: 'A' | 'B';
  sshHostA: string;
  sshHostB: string;
  sshPort: number;
  sshUsername: string;
  sshAuthMode: 'PASSWORD' | 'KEY';
  hasSshPassword: boolean;
  hasSshPrivateKey: boolean;
  defaultNode: number;
  profExt: string;
  profLogin: string;
}

export interface OxeSshTestResponse {
  ok: boolean;
  host: string;
  port: number;
  username: string;
  elapsedSeconds: number;
  output: string;
  error: string;
}

export interface BatchRequest {
  customerName: string;
  dnSpec: string;
  ctiSpec: string;
  doAgentLogin: boolean;
  doAcdPosition: boolean;
  doAgentDn: boolean;
  doPlace: boolean;
  skipDuplicateCheck: boolean;
}

export interface CmFindResultItem {
  category: string;
  name: string;
  count: number;
  matches: string[];
}

export interface BatchCheckResponse {
  customer: string;
  foldersOk: boolean;
  missingFolder: string[];
  dnList: string[];
  ctiList: string[];
  doAgentDn: boolean;
  doPlace: boolean;
  doAgentLogin: boolean;
  doAcdPos: boolean;
  findResults: CmFindResultItem[];
  logs: string[];
}

export interface BatchActionItemResult {
  category: string;
  name: string;
  status: string;
  path: string;
  detail: string;
  dbid?: number;
}

export interface BatchActionResponse {
  ok: boolean;
  action: string;
  customer: string;
  elapsedSeconds: number;
  createdCount: number;
  deletedCount: number;
  skippedCount: number;
  failedCount: number;
  results: BatchActionItemResult[];
  logs: string[];
}

export interface CenterRequest {
  centerName: string;
  location?: string;
  useVQueue?: boolean;
  useIvr?: boolean;
  applyVQueue?: boolean;
  wantVQueue?: boolean;
  applyIvr?: boolean;
  wantIvr?: boolean;
  deleteLocationIfSpecified?: boolean;
}

export interface CmCenterItemResult {
  key: string;
  label: string;
  kind: string;
  path: string;
  status: string;
  action: string;
  existsNow: boolean;
  detail: string;
}

export interface CmCenterCheckResponse {
  centerName: string;
  location: string;
  useVQueue: boolean;
  useIvr: boolean;
  items: CmCenterItemResult[];
  logs: string[];
}

export interface CmCenterCreateResponse extends CmCenterCheckResponse {
  createdCount: number;
  skippedCount: number;
  failedCount: number;
  elapsedSeconds: number;
}

export interface CmCenterStatusResponse {
  centerName: string;
  vqueueExists: boolean;
  ivrExists: boolean;
  vqueuePath: string;
  ivrPath: string;
  logs: string[];
}

export interface CmCenterApplyResponse {
  centerName: string;
  vqueueExists: boolean;
  ivrExists: boolean;
  failedCount: number;
  items: CmCenterItemResult[];
  logs: string[];
}

export interface PersonBatchPayloadItem {
  userName: string;
  firstName: string;
  lastName: string;
  employeeId: string;
  isAgent: boolean;
  agentLogin: string;
}

export interface PersonManagePayloadItem {
  originalUserName: string;
  originalEmployeeId: string;
  userName: string;
  firstName: string;
  lastName: string;
  employeeId: string;
  isAgent: boolean;
  agentLogin: string;
  updateGeneral: boolean;
  updateAgentLogin: boolean;
}

export interface PersonLoginPoolItem {
  loginId: string;
  switchName: string;
  isAvailable: boolean;
  usedBy: string;
}

export interface PersonLoginPoolResponse {
  customer: string;
  personFolderPath: string;
  totalCount: number;
  availableCount: number;
  items: PersonLoginPoolItem[];
  logs: string[];
}

export interface PersonCheckSummary {
  totalChecked: number;
  globalPersonCount: number;
  dupEmpIds: string[];
  dupUserNames: string[];
  cleanEmpIds: string[];
  empMatches: { inputId: string; userName: string; employeeId: string; folderPath: string }[];
  userMatches: { inputId: string; userName: string; employeeId: string; folderPath: string }[];
  logs: string[];
}

export interface PersonCreateSummary {
  customer: string;
  folderPath: string;
  elapsedSeconds: number;
  createdEmpIds: string[];
  createdItems: { userName: string; employeeId: string; agentLogin: string }[];
  skipped: { employeeId: string; userName: string; reason: string }[];
  failed: { employeeId: string; userName: string; reason: string }[];
  logs: string[];
}

export interface PersonManageItem {
  userName: string;
  firstName: string;
  lastName: string;
  employeeId: string;
  isAgent: boolean;
  agentLogin: string;
  agentLogins: string[];
}

export interface PersonManageListResponse {
  customer: string;
  folderPath: string;
  elapsedSeconds: number;
  totalCount: number;
  items: PersonManageItem[];
  logs: string[];
}

export interface PersonUpdateSummary {
  customer: string;
  folderPath: string;
  elapsedSeconds: number;
  updatedItems: {
    originalUserName: string;
    userName: string;
    firstName: string;
    lastName: string;
    employeeId: string;
    isAgent: boolean;
    agentLogin: string;
  }[];
  failed: { originalUserName: string; employeeId: string; userName: string; reason: string }[];
  logs: string[];
}

export interface PersonDeleteSummary {
  customer: string;
  folderPath: string;
  elapsedSeconds: number;
  deletedItems: { originalUserName: string; userName: string; employeeId: string; unlinkedLogins: string[] }[];
  skipped: { originalUserName: string; employeeId: string; userName: string; reason: string }[];
  failed: { originalUserName: string; employeeId: string; userName: string; reason: string }[];
  logs: string[];
}

export interface AgentGroupPersonItem {
  dbid: number;
  employeeId: string;
  userName: string;
  firstName: string;
  lastName: string;
  displayName: string;
  isAgent: boolean;
  enabled: boolean;
  agentLogin: string;
  folderPath: string;
  customerName: string;
  crossCenter: boolean;
  groupCount: number;
}

export interface AgentGroupItem {
  dbid: number;
  name: string;
  folderPath: string;
  shortFolder: string;
  state: string;
  virtualGroup: boolean;
  virtualReason: string;
  memberCount: number;
  memberPersonDbids: number[];
}

export interface AgentGroupWorkspaceResponse {
  customer: string;
  restrictedToAssigned: boolean;
  canIncludeOtherCenters: boolean;
  includedOtherCenters: boolean;
  agentGroupFolders: string[];
  personFolders: string[];
  groups: AgentGroupItem[];
  centerPersons: AgentGroupPersonItem[];
  extraMembers: AgentGroupPersonItem[];
  otherCenterAgents: AgentGroupPersonItem[];
  elapsedSeconds: number;
}

export interface AgentGroupAssignRequest {
  customerName: string;
  groupDbid: number;
  addPersonDbids: number[];
  removePersonDbids: number[];
}

export interface AgentGroupAssignResponse {
  ok: boolean;
  customer: string;
  groupDbid: number;
  groupName: string;
  addedCount: number;
  removedCount: number;
  totalMemberCount: number;
  memberPersonDbids: number[];
  addedLabels: string[];
  removedLabels: string[];
  message: string;
  elapsedSeconds: number;
}

export interface DialPlanLineDto {
  subTask: string;
  mainNumber: string;
  carrier: string;
  ownerName: string;
  incomingNumber: string;
  inboundRsi: string;
  ivrPdsChannel: string;
  ivrFwPilot: string;
  agentTransferRsi: string;
  agentPilot: string;
  agentQueue: string;
  agentPg: string;
  phoneExt: string;
  loginId: string;
  callType: string;
  entityNo: string;
  trunkGroupNo: string;
  testIvrDn: string;
  note: string;
  legacyIvrRsi: string;
  legacyIvrPilot: string;
  legacyIvrQueue: string;
  legacyIvrPg: string;
  legacyRsiNote: string;
}

export interface DialPlanCenterDto {
  id: string;
  status: 'active' | 'test' | 'closed' | string;
  location: string;
  project: string;
  cmCustomerName: string;
  sourceSheet: string;
  useVQueue: boolean;
  useIvr: boolean;
  apUrl: string;
  profileExt?: string;
  profileLogin?: string;
  closedAt: string;
  notes: string;
  updatedBy: string;
  updatedAt: string;
  lines: DialPlanLineDto[];
}

export interface PriTrunkRowDto {
  boardSlot: string;
  logical: string;
  tgNew: string;
  status: string;
  centerName: string;
  trunkGroupName: string;
  didRange: string;
  carrier: string;
  didDod: string;
  subscriberNo: string;
  relayNo: string;
  openedDate: string;
  note: string;
}

export interface EntityMasterRowDto {
  entityNo: string;
  entityName: string;
  discNum: string;
  note: string;
}

export interface IpIvrChannelRowDto {
  deviceName: string;
  ivrDn: string;
  channelCount: string;
  centerName: string;
  note: string;
}

export interface GpaBoardRowDto {
  boardLocation: string;
  remainingTime: string;
  note: string;
}

export interface DvgPromptRowDto {
  band: string;
  category: string;
  subCategory: string;
  content: string;
  dvgNo: string;
  durationSec: string;
  board: string;
  note: string;
}

export interface PbxHardwareRowDto {
  pbxSet: string;
  boardSlot: string;
  boardName: string;
  ipAddress: string;
  macAddress: string;
  note: string;
}

export interface MdfBlockRowDto {
  section: string;
  rowIndex: number;
  cells: string[];
}

export interface DialPlanDatabaseDto {
  version: string;
  sourceFile: string;
  updatedAt: string;
  centers: DialPlanCenterDto[];
  priTrunks: PriTrunkRowDto[];
  entities: EntityMasterRowDto[];
  ipIvrChannels: IpIvrChannelRowDto[];
  gpaBoards: GpaBoardRowDto[];
  dvgPrompts: DvgPromptRowDto[];
  pbxHardware: PbxHardwareRowDto[];
  mdfBlocks: MdfBlockRowDto[];
}

export interface EmptyNumberReportDto {
  freeEntityNumbers: string[];
  freeCenter6xxPrefixes: string[];
  freeIvrDns: string[];
  freeDvgByBand: Record<string, string[]>;
}

export interface DialPlanBackupMetaDto {
  id: number;
  backupName: string;
  reason: string;
  memo?: string;
  sizeBytes: number;
  createdBy: string;
  createdAt: string;
}

export interface DialPlanCenterDiffDto {
  centerId: string;
  project: string;
  changeType: 'ADDED' | 'REMOVED' | 'MODIFIED' | 'UNCHANGED' | string;
  backupLines: number;
  liveLines: number;
  backupStatus: string;
  liveStatus: string;
}

export interface DialPlanBackupPreviewResponse {
  meta: DialPlanBackupMetaDto;
  database: DialPlanDatabaseDto;
  centerDiffs: DialPlanCenterDiffDto[];
  backupCenterCount: number;
  backupLineCount: number;
  liveCenterCount: number;
  liveLineCount: number;
}

export interface LookupRelationDto {
  relType: string;
  targetCategory: string;
  targetKey: string;
  targetName: string;
  targetPath: string;
}

export interface LookupItemDto {
  id: string;
  source: string;
  category: string;
  subType: string;
  dbid?: number;
  key: string;
  name: string;
  switchName: string;
  customerInferred: string;
  folderPath: string;
  relationSummary: string;
  relations: LookupRelationDto[];
  anomalies: string[];
  state: string;
  attributes: Record<string, string>;
}

export interface LookupSearchResponse {
  query: string;
  customerName: string;
  totalLoaded: number;
  totalMatched: number;
  fromCache: boolean;
  elapsedSeconds: number;
  categoryCounts: Record<string, number>;
  items: LookupItemDto[];
  logs: string[];
}

export interface CenterAuditSummaryRow {
  customer: string;
  floor: string;
  agentDnCount: number;
  placeCount: number;
  agentLoginCount: number;
  acdPosCount: number;
  personCount: number;
  rsiCount: number;
  issueCount: number;
  foldersOk: boolean;
  note: string;
}

export interface CenterPairRow {
  kind: string;
  customer: string;
  number: string;
  primaryExists: boolean;
  primaryPath: string;
  secondaryKey: string;
  secondaryExists: boolean;
  secondaryPath: string;
  linkedInfo: string;
  status: string;
  note: string;
}

export interface CenterAuditIssue {
  severity: string;
  customer: string;
  code: string;
  target: string;
  detail: string;
  folderPath: string;
}

export interface CenterAuditResponse {
  customerName: string;
  totalCustomersAudited: number;
  elapsedSeconds: number;
  stats: Record<string, number>;
  centerSummaries: CenterAuditSummaryRow[];
  pairRows: CenterPairRow[];
  issues: CenterAuditIssue[];
  logs: string[];
}

export interface SnapshotMetaDto {
  id: string;
  fileName: string;
  label: string;
  snapshotKind?: 'MANUAL' | 'AUTO' | 'CKPT' | string;
  createdAt: string;
  endpoint: string;
  customerScope: string;
  includeGroupsAndScripts: boolean;
  totalObjects: number;
  countsByCategory: Record<string, number>;
  sizeBytes: number;
  createdBy: string;
}

export interface SnapshotCaptureResponse {
  ok: boolean;
  elapsedSeconds: number;
  meta: SnapshotMetaDto;
  logs: string[];
}

export interface FieldDiffDto {
  field: string;
  beforeVal: string;
  afterVal: string;
}

export interface DiffEntryDto {
  diffType: 'ADDED' | 'REMOVED' | 'MODIFIED' | 'UNCHANGED';
  category: string;
  identityKey: string;
  naturalKey: string;
  name: string;
  customerInferred: string;
  beforeFolderPath: string;
  afterFolderPath: string;
  summary: string;
  fieldDiffs: FieldDiffDto[];
}

export interface SnapshotDiffResponse {
  leftMeta?: SnapshotMetaDto;
  rightMeta?: SnapshotMetaDto;
  addedCount: number;
  removedCount: number;
  modifiedCount: number;
  unchangedCount: number;
  totalLeft: number;
  totalRight: number;
  elapsedSeconds: number;
  entries: DiffEntryDto[];
  logs: string[];
}

export interface SnapshotRestoreResponse {
  ok: boolean;
  snapshotId: string;
  dryRun: boolean;
  recreatedCount: number;
  updatedCount: number;
  deletedCount: number;
  skippedCount: number;
  failedCount: number;
  elapsedSeconds: number;
  results: {
    identityKey: string;
    category: string;
    naturalKey: string;
    operation: string;
    status: string;
    detail: string;
    folderPath: string;
  }[];
  logs: string[];
}

export interface AuditLogRowDto {
  id: number;
  createdAt: string;
  operatorUsername: string;
  action: string;
  target: string;
  objectType: string;
  objectName: string;
  customer: string;
  folderPath: string;
  detail: string;
  metadata: Record<string, unknown>;
}

export interface AuditLogPageResponse {
  totalCount: number;
  page: number;
  size: number;
  items: AuditLogRowDto[];
}

export interface PortalSettingsResponse {
  genesys: {
    primaryHost: string;
    primaryPort: number;
    backupHost: string;
    backupPort: number;
    userName: string;
    clientName: string;
    switchName: string;
    stringsEncoding: string;
  };
  statServer?: {
    primaryHost: string;
    primaryPort: number;
    backupHost: string;
    backupPort: number;
    clientName: string;
    tenantName: string;
    stringsEncoding: string;
    timeProfile: string;
    slaTimeRange: string;
    warnWaitingCalls: number;
    warnMaxWaitSeconds: number;
    warnSlaPercent: number;
  };
  oxe: {
    defaultNode: number;
    sshHostA: string;
    sshHostB: string;
    sshEnabled: boolean;
    sshConfigured?: boolean;
    activeNode?: 'A' | 'B';
    sshPort?: number;
    sshUsername?: string;
    sshAuthMode?: 'PASSWORD' | 'KEY';
    hasSshPassword?: boolean;
    hasSshPrivateKey?: boolean;
    sshPassword?: string;
    sshPrivateKey?: string;
    clearSshPassword?: boolean;
    clearSshPrivateKey?: boolean;
    profExt?: string;
    profLogin?: string;
    warnThreshold?: number;
  };
  recsee?: {
    enabled?: boolean;
    baseUrl?: string;
    username?: string;
    trustSelfSigned?: boolean;
    hasPassword?: boolean;
    configured?: boolean;
    password?: string;
    clearPassword?: boolean;
  };
  recseeDb?: {
    enabled?: boolean;
    host?: string;
    port?: number;
    database?: string;
    username?: string;
    statementTimeoutMs?: number;
    hasPassword?: boolean;
    configured?: boolean;
    password?: string;
    clearPassword?: boolean;
  };
  stt?: {
    enabled?: boolean;
    baseUrl?: string;
    username?: string;
    defaultRecId?: string;
    defaultTrigger?: string;
    defaultExtIp?: string;
    defaultAuthType?: string;
    defaultUserPw?: string;
    forceDuplicateLogin?: boolean;
    trustSelfSigned?: boolean;
    hasPassword?: boolean;
    configured?: boolean;
    password?: string;
    clearPassword?: boolean;
  };
  ap?: {
    enabled?: boolean;
    defaultUsername?: string;
    defaultPassword?: string;
    secondaryPassword?: string;
    clearDefaultPassword?: boolean;
    clearSecondaryPassword?: boolean;
    hasDefaultPassword?: boolean;
    hasSecondaryPassword?: boolean;
    autoRotatePassword?: boolean;
    trustSelfSigned?: boolean;
    defaultDnFallback?: string;
    configured?: boolean;
    rotatedCount?: number;
    overrides?: ApOverrideDto[];
  };
  ui: {
    defaultTheme: string;
    bulkWarnThreshold: number;
  };
}

export interface ApOverrideDto {
  customerName: string;
  enabled: boolean;
  overrideApUrl: string;
  username: string;
  password?: string;
  clearPassword?: boolean;
  hasPassword?: boolean;
  notes: string;
}

export interface ApRegistryEntryDto {
  webUrl: string;
  displayUrl: string;
  apiBaseUrl: string;
  resolvedApiBaseUrl: string;
  label: string;
  enabled: boolean;
  username: string;
  hasPassword: boolean;
  notes: string;
  centers: string[];
  shared: boolean;
  hasCustomAuth: boolean;
  hasRotatedPassword: boolean;
  explicitEntry: boolean;
}

export interface ApCenterOptionDto {
  name: string;
  location: string;
  inDialPlan: boolean;
  currentApUrl: string;
}

export interface ApRegistryResponse {
  entries: ApRegistryEntryDto[];
  allCenters: ApCenterOptionDto[];
  totalApCount: number;
  sharedApCount: number;
  mappedCenterCount: number;
  unmappedCenterCount: number;
  disabledApCount: number;
}

export interface ApRegistrySaveRequest {
  originalWebUrl?: string;
  webUrl: string;
  apiBaseUrl?: string;
  label?: string;
  enabled: boolean;
  username?: string;
  password?: string;
  clearPassword?: boolean;
  notes?: string;
  centers: string[];
  syncDialPlan?: boolean;
}

export interface ApCapabilitiesDto {
  clientIpArray: boolean;
  clientIpRequired: boolean;
  dnRequired: boolean;
  dnDuplicateCheckUi: boolean;
  supportsWallboard: boolean;
  supportsDynamicOut: boolean;
  supportsCallNumber: boolean;
  supportsTenantList: boolean;
  supportsBrandList: boolean;
  supportsCreatorId: boolean;
  hasCtiPersonCheck: boolean;
  requiresIsActive: boolean;
  twoFaEnabled: boolean;
}

export interface ApTestResponse {
  ok: boolean;
  webUrl: string;
  apiBase: string;
  username: string;
  twoFaEnabled: boolean;
  passwordRotated: boolean;
  capabilities: ApCapabilitiesDto;
  centerCount: number;
  orgCount: number;
  ctiCount: number;
  agentCount: number;
  summary: string;
  error: string;
  elapsedSeconds: number;
}

export interface ApOptionDto {
  id: string;
  name: string;
  extra: string;
  useYn: string;
}

export interface ApCtiDto {
  id?: string;
  centerId: string;
  ctiId: string;
}

export interface ApAgentDto {
  id?: string;
  agentId: string;
  agentNm: string;
  roleId: string;
  role: string;
  centerId: string;
  orgId: string;
  agentCtiId: string;
  agentDN: string;
  agentPg: string;
  clientIpList: string[];
  clientIpRaw: string;
  agentSkill: string[];
  miniDashboardViewList: string[];
  isDynamicOut: string;
  callNumber: string[];
  tenantCdList: string[];
  brandCdList: string[];
  isActive?: boolean;
}

export interface ApContextResponse {
  ok: boolean;
  configured: boolean;
  enabled: boolean;
  supported: boolean;
  skipReason: string;
  customerName: string;
  webUrl: string;
  apiBase: string;
  authUsername: string;
  passwordRotated: boolean;
  twoFaEnabled: boolean;
  capabilities: ApCapabilitiesDto;
  centers: ApOptionDto[];
  orgs: ApOptionDto[];
  roles: ApOptionDto[];
  wallboards: ApOptionDto[];
  callNumbers: ApOptionDto[];
  tenants: ApOptionDto[];
  brands: ApOptionDto[];
  existingCtis: ApCtiDto[];
  existingAgents: ApAgentDto[];
  error: string;
  elapsedSeconds: number;
}

export interface ApBatchResultItem {
  agentId: string;
  agentNm: string;
  agentCtiId: string;
  ok: boolean;
  skipped: boolean;
  message: string;
}

export interface ApResetPasswordResponse extends ApBatchResultItem {}

export interface ApAgentUpdateItem {
  agentId: string;
  agentNm?: string;
  roleId?: string;
  role?: string;
  centerId?: string;
  orgId?: string;
  agentCtiId?: string;
  agentDN?: string;
  agentPg?: string;
  clientIps?: string[];
  agentSkill?: string[];
  miniDashboardViewList?: string[];
  isDynamicOut?: string;
  callNumber?: string[];
  tenantCdList?: string[];
  brandCdList?: string[];
  registerMissingCti?: boolean;
}

export interface ApBatchCreateResponse {
  ok: boolean;
  customerName: string;
  apiBase: string;
  ctiCreatedCount: number;
  ctiSkippedCount: number;
  ctiFailedCount: number;
  createdCount: number;
  skippedCount: number;
  failedCount: number;
  logs: string[];
  results: ApBatchResultItem[];
  elapsedSeconds: number;
}

export interface ApBatchDeleteResponse {
  ok: boolean;
  deletedCount: number;
  skippedCount: number;
  failedCount: number;
  ctiDeletedCount: number;
  logs: string[];
  elapsedSeconds: number;
}

export interface CenterMappingDto {
  customerName: string;
  location: string;
  apUrl: string;
  primaryAgentGroup: string;
  agentGroups: string[];
  routePoints: string[];
  virtQueues: string[];
  primaryCallObjects: string[];
  configuredAgentCount: number;
  autoMatched: boolean;
  overridden: boolean;
}

export interface CcpMappingOverrideDto {
  customerName: string;
  primaryAgentGroup?: string;
  agentGroups?: string[];
  routePoints?: string[];
  virtQueues?: string[];
  excluded?: boolean;
}

export interface CcpCenterSummaryDto {
  customerName: string;
  location: string;
  apUrl: string;
  primaryAgentGroup: string;
  agentGroups: string[];
  queueObjects: string[];
  waitingCalls: number;
  maxWaitTimeSec: number;
  maxWaitEstimatedAtMs: number;
  configuredAgents: number;
  loggedInAgents: number;
  waitAgents: number;
  onCallAgents: number;
  acwAgents: number;
  notReadyAgents: number;
  reasonCounts: Record<string, number>;
  enteredCalls: number;
  answeredCalls: number;
  abandonedCalls: number;
  inboundCalls: number;
  outboundCalls: number;
  inboundTalkTimeSec: number;
  workTimeSec: number;
  loginTimeSec: number;
  notReadyTimeSec: number;
  answerRatePercent: number;
  abandonRatePercent: number;
  ahtSeconds: number;
  slaPercent: number;
  alertWaiting: boolean;
  alertWaitTime: boolean;
  alertSla: boolean;
  updatedAtMs: number;
}

export interface CcpQueueMetricDto {
  objectId: string;
  objectType: string;
  label: string;
  primaryForCenter: boolean;
  waitingCalls: number;
  maxWaitTimeSec: number;
  enteredCalls: number;
  answeredCalls: number;
  abandonedCalls: number;
  serviceFactorPercent: number;
  answerRatePercent: number;
  updatedAtMs: number;
}

export interface CcpAgentMetricDto {
  employeeId: string;
  name: string;
  loginId: string;
  placeId: string;
  dnId: string;
  agentGroups: string[];
  statusCode: number;
  statusName: string;
  statusLabelKo: string;
  reasonCode?: number | null;
  reasonLabelKo: string;
  stateChangedAtEpoch: number;
  dnis: string;
  ani: string;
  updatedAtMs: number;
}

export interface CcpCenterDetailDto {
  summary: CcpCenterSummaryDto;
  queues: CcpQueueMetricDto[];
  agents: CcpAgentMetricDto[];
  tier2Active: boolean;
  viewerCount: number;
  updatedAtMs: number;
}

export interface CcpGlobalTotalsDto {
  activeCentersCount: number;
  alertCentersCount: number;
  totalWaitingCalls: number;
  maxWaitTimeSec: number;
  totalLoggedInAgents: number;
  totalWaitAgents: number;
  totalOnCallAgents: number;
  totalAcwAgents: number;
  totalNotReadyAgents: number;
  totalEnteredCalls: number;
  totalAnsweredCalls: number;
  totalAbandonedCalls: number;
  avgSlaPercent: number;
  avgAnswerRatePercent: number;
}

export interface CcpSummaryResponse {
  statServerConnected: boolean;
  activeEndpoint: string;
  channelState: string;
  tenantName: string;
  restrictedToAssigned: boolean;
  assignedCustomers: string[];
  reasonLabels: Record<string, string>;
  thresholds: {
    warnWaitingCalls?: number;
    warnMaxWaitSeconds?: number;
    warnSlaPercent?: number;
  };
  globalTotals: CcpGlobalTotalsDto;
  centers: CcpCenterSummaryDto[];
  updatedAtMs: number;
}

export interface CcpStreamEventDto {
  type: 'SNAPSHOT' | 'UPDATE' | 'STATUS' | string;
  customerName: string;
  summary?: CcpSummaryResponse;
  centerDetail?: CcpCenterDetailDto;
  statusMessage?: string;
  updatedAtMs: number;
}

export interface RbacPermissionRowDto {
  key: string;
  label: string;
  group: string;
  admin: boolean;
  operator: boolean;
  staff: boolean;
  viewer: boolean;
}

export interface AffiliationSubDto {
  id: string;
  name: string;
  description: string;
  centerScoped: boolean;
  permissions: Record<string, boolean>;
}

export interface AffiliationMajorDto {
  id: string;
  name: string;
  subs: AffiliationSubDto[];
}

export interface MyPermissionsResponse {
  username: string;
  role: string;
  affiliationMajorId?: string;
  affiliationMajorName?: string;
  affiliationSubId?: string;
  affiliationSubName?: string;
  centerScoped?: boolean;
  allowAgentGroup?: boolean;
  allowApInfo?: boolean;
  allowUnusedRead?: boolean;
  permissions: Record<string, boolean>;
}

export interface TempPermissionRequestDto {
  id: number;
  requesterUsername: string;
  requesterDisplayName: string;
  customerName: string;
  allowedFields: string[];
  reason: string;
  requestedMinutes: number;
  status: 'PENDING' | 'ACTIVE' | 'REJECTED' | 'REVOKED' | 'EXPIRED' | 'CANCELLED' | string;
  reviewedBy: string;
  reviewNote: string;
  grantedMinutes?: number | null;
  grantedAt: string;
  expiresAt: string;
  remainingSeconds: number;
  revokedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface TempGrantUserOptionDto {
  id: number;
  username: string;
  displayName: string;
  role: string;
  affiliationMajorName?: string;
  affiliationSubName?: string;
  centerScoped?: boolean;
  isActive: boolean;
  assignedCustomers: string[];
  restrictToAssigned: boolean;
}

export interface MyTempPermissionStatusResponse {
  customerName: string;
  canManageAll: boolean;
  canRequestTempEdit: boolean;
  durationPresets: number[];
  activeGrant: TempPermissionRequestDto | null;
  pendingRequest: TempPermissionRequestDto | null;
  recentRequests: TempPermissionRequestDto[];
}

export interface TempPermissionAdminListResponse {
  pendingCount: number;
  activeCount: number;
  durationPresets: number[];
  items: TempPermissionRequestDto[];
  users: TempGrantUserOptionDto[];
  customers: string[];
}

export interface TempPermPendingCountResponse {
  pendingCount: number;
  activeCount: number;
}

export interface ExternalResourceConnectorDto {
  id: string;
  label: string;
  status: string;
  detail: string;
  configurable: boolean;
}

export interface UnusedResourceConnectorsResponse {
  connectors: ExternalResourceConnectorDto[];
}

export type CcpBlockId = 'kpi' | 'centers' | 'queues' | 'agents' | 'calls' | 'sla';

export interface CcpBlockConfig {
  id: CcpBlockId;
  visible: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  fontSizePx?: number;
  hideTitleBar?: boolean;
  columns: Record<string, boolean>;
  rowFilter: string;
}

export interface CcpWorkspaceConfig {
  fontSizePx: number;
  fillWindow: boolean;
  compactMode: boolean;
  layoutLocked: boolean;
  blocks: Record<CcpBlockId, CcpBlockConfig>;
}

// ==================== Media (Recsee & Voistore STT) + Unified Provisioning ====================

export interface MediaTestResponse {
  ok: boolean;
  baseUrl: string;
  username: string;
  elapsedSeconds: number;
  summary: string;
  error: string;
}

export interface RecseeSystemPairDto {
  mainCode: string;
  mainName: string;
  mainLicense: number;
  mainUsed: number;
  mainAvailable: number;
  dualCode: string;
  dualName: string;
  dualLicense: number;
  dualUsed: number;
  dualAvailable: number;
  minAvailable: number;
  recommended: boolean;
}

export interface RecseeChannelDto {
  chNum: string;
  sysCode: string;
  sysName: string;
  extNum: string;
  chIp: string;
  recYn: string;
  recType: string;
  recKind: string;
  screenYn: string;
  isDual: boolean;
}

export interface MediaLinksResponse {
  recseeUrl: string;
  tovPlusUrl: string;
}

export interface RecseeChannelPairDto {
  extNum: string;
  chIp: string;
  main?: RecseeChannelDto;
  dual?: RecseeChannelDto;
  paired: boolean;
}

export interface RecseeOverviewResponse {
  configured: boolean;
  enabled: boolean;
  baseUrl: string;
  elapsedSeconds: number;
  systems: RecseeSystemPairDto[];
  channels: RecseeChannelDto[];
  pairedChannels: RecseeChannelPairDto[];
  totalChannels: number;
  error: string;
}

export interface RecseeOverlapResponse {
  ok: boolean;
  systemCode: string;
  dualCode: string;
  items: {
    extNum: string;
    chIp: string;
    ok: boolean;
    mainResult: string;
    dualResult: string;
    message: string;
  }[];
}

export interface SttLicenseServerDto {
  serverId: string;
  serverAddr: string;
  normalCount: number;
  usedCount: number;
  availableCount: number;
}

export interface SttServerNodeDto {
  serverId: string;
  serverType: string;
  serverName: string;
  serverIp: string;
  serverPort: string;
}

export interface SttChannelDto {
  ext: string;
  recId: string;
  chNum: number;
  extIp: string;
  voIP: string;
  trigger: string;
  deviceName: string;
  sharedExt: string;
  serverName: string;
  status: number;
  createTime: string;
  modifyTime: string;
}

export interface SttGroupNodeDto {
  id: string;
  parentId: string;
  text: string;
  pathLabel: string;
  depth: number;
}

export interface SttAuthGroupDto {
  authType: string;
  authTypeName: string;
}

export interface SttAccountDto {
  userNum: string;
  userId: string;
  userName: string;
  ext: string;
  ctiId: string;
  userFax: string;
  groupNum: string;
  groupName: string;
  authType: string;
  authTypeName: string;
  status: number;
}

export interface SttOverviewResponse {
  configured: boolean;
  enabled: boolean;
  baseUrl: string;
  defaultRecId: string;
  defaultTrigger: string;
  defaultExtIp: string;
  defaultAuthType: string;
  defaultUserPw: string;
  elapsedSeconds: number;
  licenses: SttLicenseServerDto[];
  servers: SttServerNodeDto[];
  channels: SttChannelDto[];
  normalLimit: number;
  availableCount: number;
  freeSlots: number[];
  groups: SttGroupNodeDto[];
  authGroups: SttAuthGroupDto[];
  accounts: SttAccountDto[];
  error: string;
}

export interface MediaBatchResultItem {
  target: string;
  subTarget: string;
  status: string;
  detail: string;
}

export interface MediaBatchActionResponse {
  ok: boolean;
  action: string;
  elapsedSeconds: number;
  successCount: number;
  skippedCount: number;
  failedCount: number;
  results: MediaBatchResultItem[];
  logs: string[];
}

export interface UnifiedDeleteScanResponse {
  ok: boolean;
  customer: string;
  dnList: string[];
  ctiList: string[];
  elapsedSeconds: number;
  recseeChannels: RecseeChannelDto[];
  sttChannels: SttChannelDto[];
  sttAccounts: SttAccountDto[];
  persons: PersonManageItem[];
  genesysConfig: {
    agentDnCount: number;
    placeCount: number;
    agentLoginCount: number;
    acdPositionCount: number;
    matchedDns: string[];
    matchedCtis: string[];
    foldersOk: boolean;
    note: string;
  };
  oxeSshEnabled: boolean;
  oxeItems: OxeCheckItemDto[];
  warnings: string[];
  apSupported: boolean;
  apNote: string;
  apAgents: ApAgentDto[];
  apCtis: ApCtiDto[];
}

export interface UnifiedLayerResult {
  layer: number;
  stepName: string;
  status: string;
  deletedCount: number;
  skippedCount: number;
  failedCount: number;
  logs: string[];
  error: string;
}

export interface UnifiedDeleteExecuteResponse {
  ok: boolean;
  customer: string;
  elapsedSeconds: number;
  haltedAtLayer?: number;
  layers: UnifiedLayerResult[];
  logs: string[];
}

export interface UnusedStageRuleDto {
  id: string;
  label: string;
  minDays: number;
  color: string;
}

export interface UnusedPolicyDto {
  recseeBackfillDays: number;
  apBackfillDays: number;
  incrementalLookbackDays: number;
  enableRecseeDb: boolean;
  enableApApi: boolean;
  enableStatAccumulate: boolean;
  autoSyncEnabled: boolean;
  autoSyncHour: number;
  autoSyncMinute: number;
  apBackfillSince: string;
  stages: UnusedStageRuleDto[];
}

export interface RecseeDbTestRequest {
  host?: string;
  port?: number;
  database?: string;
  username?: string;
  password?: string;
  statementTimeoutMs?: number;
}

export interface RecseeDbTestResponse {
  ok: boolean;
  host: string;
  port: number;
  database: string;
  latestRecDate: string;
  activeExts3d: number;
  registeredChannels: number;
  summary: string;
  error: string;
  elapsedSeconds: number;
}

export interface UnusedSyncRunDto {
  id: number;
  syncMode: string;
  triggeredBy: string;
  startedAt: string;
  finishedAt: string;
  status: string;
  recseeExtsCount: number;
  apCentersOk: number;
  apCentersSkip: number;
  apCentersErr: number;
  apAgentsCount: number;
  statAgentsCount: number;
  totalResources: number;
  summary: string;
  details: Record<string, unknown>;
}

export interface UnusedSyncStatusResponse {
  running: boolean;
  currentPhase: string;
  progressPercent: number;
  progressMessage: string;
  recseeDbConfigured: boolean;
  apConfigured: boolean;
  lastSyncAt: string;
  lastSyncMode: string;
  lastSyncStatus: string;
  lastSyncSummary: string;
  recentRuns: UnusedSyncRunDto[];
}

export interface UnusedResourceItemDto {
  id: number;
  resourceType: 'EXT' | 'AGENT' | string;
  customerName: string;
  resourceKey: string;
  displayName: string;
  extNum: string;
  ctiLoginId: string;
  apAgentId: string;
  personEmpId: string;
  personUsername: string;
  sources: string[];
  lastRecAt: string;
  recCountWindow: number;
  lastApLoginAt: string;
  apLoginWindow: number;
  lastCtiSeenAt: string;
  lastActiveAt: string;
  idleDays: number;
  capDays: number;
  overCap: boolean;
  recentlyCreated: boolean;
  idleLabel: string;
  stageId: string;
  stageLabel: string;
  stageColor: string;
  updatedAt: string;
}

export interface UnusedPreviewResponse {
  items: UnusedResourceItemDto[];
  totalTracked: number;
  longIdleCount: number;
  reclaimCount: number;
  lastSyncAt: string;
  syncRunning: boolean;
  syncProgressMessage: string;
  policy: UnusedPolicyDto;
}

export interface UnusedItemsResponse {
  items: UnusedResourceItemDto[];
  totalCount: number;
  stageCounts: Record<string, number>;
  typeCounts: Record<string, number>;
  customers: string[];
  lastSyncAt: string;
  syncRunning: boolean;
  policy: UnusedPolicyDto;
}

export interface UnusedLookupMapResponse {
  byExt: Record<string, UnusedResourceItemDto>;
  byAgent: Record<string, UnusedResourceItemDto>;
  lastSyncAt: string;
  policy: UnusedPolicyDto;
}

export type UsageMode = 'CCP_TAB' | 'CCP_PIP' | 'CCP_WIDGET' | 'PORTAL_ACTIVE';
export type UsageRoleScope = 'STAFF' | 'NON_ADMIN' | 'ALL';

export interface UsageKpiDto {
  registeredUsers: number;
  activeUsers: number;
  ccpActiveUsers: number;
  adoptionRatePercent: number;
  retentionRatePercent: number;
  avgDau: number;
  todayDau: number;
  totalCcpMinutes: number;
  avgDailyCcpMinutesPerUser: number;
  totalPortalMinutes: number;
  pipWidgetSharePercent: number;
  streamUptimePercent: number;
  streamSampleCount: number;
  selfServiceActionCount: number;
  totalLoginCount: number;
  featureEventCount: number;
  editRequestTotal: number;
  editRequestApproved: number;
  editRequestAvgLeadMinutes: number;
}

export interface UsageDailyTrendRow {
  date: string;
  activeUsers: number;
  ccpUsers: number;
  ccpTabMinutes: number;
  ccpPipMinutes: number;
  ccpWidgetMinutes: number;
  portalMinutes: number;
  loginCount: number;
  featureEvents: number;
}

export interface UsageHourlyActivityRow {
  hour: number;
  userDays: number;
  ccpUserDays: number;
}

export interface UsageModeBreakdownRow {
  mode: string;
  label: string;
  minutes: number;
  sharePercent: number;
  users: number;
  heartbeats: number;
}

export interface UsageFeatureBreakdownRow {
  category: string;
  eventType: string;
  targetKey: string;
  label: string;
  count: number;
  uniqueUsers: number;
}

export interface UsageCenterBreakdownRow {
  customerName: string;
  activeUsers: number;
  activeDays: number;
  ccpMinutes: number;
  pipWidgetMinutes: number;
  portalMinutes: number;
  featureEvents: number;
  loginCount: number;
}

export interface UsageUserBreakdownRow {
  username: string;
  displayName: string;
  role: string;
  assignedCenters: string[];
  activeDays: number;
  ccpMinutes: number;
  pipMinutes: number;
  widgetMinutes: number;
  tabMinutes: number;
  portalMinutes: number;
  loginCount: number;
  featureEvents: number;
  lastActiveAt: string;
}

export interface UsageSummaryResponse {
  fromDate: string;
  toDate: string;
  roleScope: UsageRoleScope | string;
  customerFilter: string;
  daysInRange: number;
  generatedAt: string;
  kpi: UsageKpiDto;
  dailyTrend: UsageDailyTrendRow[];
  hourlyDistribution: UsageHourlyActivityRow[];
  modeBreakdown: UsageModeBreakdownRow[];
  featureBreakdown: UsageFeatureBreakdownRow[];
  centerBreakdown: UsageCenterBreakdownRow[];
  userBreakdown: UsageUserBreakdownRow[];
  availableCustomers: string[];
}

export type ActiveSessionStatus = 'CCP' | 'ACTIVE' | 'IDLE';

export interface ActiveSessionDto {
  username: string;
  displayName: string;
  role: string;
  assignedCenters: string[];
  status: ActiveSessionStatus | string;
  mode: string;
  modeLabel: string;
  activeModes: string[];
  currentTarget: string;
  clientIp: string;
  clientEnv: string;
  loginAt: string;
  lastActiveAt: string;
  lastSeenSecondsAgo: number;
  idleSeconds: number;
  sessionDurationMinutes: number;
  streamOk?: boolean | null;
  currentUser: boolean;
}

export interface ActiveSessionsResponse {
  totalCount: number;
  ccpCount: number;
  activeCount: number;
  idleCount: number;
  generatedAt: string;
  sessions: ActiveSessionDto[];
}

export interface ForceLogoutResponse {
  ok: boolean;
  username: string;
  message: string;
}



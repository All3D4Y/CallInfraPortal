import React, { useMemo } from 'react';
import {
  AlertTriangle,
  Headphones,
  KeyRound,
  Link2,
  Loader2,
  RotateCcw,
  Shield,
  Unlink,
} from 'lucide-react';
import {
  ApAgentDto,
  ApAgentUpdateItem,
  ApContextResponse,
  ApOptionDto,
} from '../types/portal';

export interface EditableApAgentDraft {
  agentId: string;
  agentNm: string;
  roleId: string;
  role: string;
  centerId: string;
  orgId: string;
  agentPg: string;
  agentCtiId: string;
  agentDN: string;
  clientIpText: string;
  agentSkill: string[];
  miniDashboardViewList: string[];
  isDynamicOut: 'Y' | 'N';
  callNumber: string[];
  tenantCdList: string[];
  brandCdList: string[];
}

export function parseOrgMeta(extra: string): { centerId: string; pg: string } {
  const parts = (extra || '').split('|');
  return { centerId: (parts[0] || '').trim(), pg: (parts[1] || '').trim() };
}

export function splitClientIps(raw: string): string[] {
  return (raw || '')
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function pickDefaultOrgForCenter(orgs: ApOptionDto[], cid: string): ApOptionDto | undefined {
  const matching = orgs.filter((o) => parseOrgMeta(o.extra).centerId === cid);
  const pool = matching.length > 0 ? matching : orgs;
  return pool.find((o) => !o.name.includes('테스트')) || pool[0];
}

export function toEditableApDraft(a: ApAgentDto): EditableApAgentDraft {
  const ips = (a.clientIpList && a.clientIpList.length > 0 ? a.clientIpList : splitClientIps(a.clientIpRaw || '')).filter(Boolean);
  return {
    agentId: a.agentId || '',
    agentNm: a.agentNm || '',
    roleId: a.roleId || 'R0003',
    role: a.role || 'agent',
    centerId: a.centerId || 'C0001',
    orgId: a.orgId || '',
    agentPg: a.agentPg || '',
    agentCtiId: a.agentCtiId || '',
    agentDN: a.agentDN || '',
    clientIpText: ips.join(', '),
    agentSkill: [...(a.agentSkill || [])],
    miniDashboardViewList: [...(a.miniDashboardViewList || [])],
    isDynamicOut: (a.isDynamicOut || 'N').toUpperCase() === 'Y' ? 'Y' : 'N',
    callNumber: [...(a.callNumber || [])],
    tenantCdList: [...(a.tenantCdList || [])],
    brandCdList: [...(a.brandCdList || [])],
  };
}

function normSorted(arr: string[]): string {
  return [...arr].map((s) => s.trim()).filter(Boolean).sort().join('|');
}

export function getApFieldDiffs(cur?: EditableApAgentDraft, orig?: EditableApAgentDraft) {
  if (!cur || !orig) {
    return {
      any: false,
      agentNm: false,
      roleId: false,
      centerId: false,
      orgId: false,
      agentCtiId: false,
      agentDN: false,
      clientIpText: false,
      agentSkill: false,
      miniDashboardViewList: false,
      isDynamicOut: false,
      callNumber: false,
      tenantCdList: false,
      brandCdList: false,
    };
  }
  const agentNm = cur.agentNm.trim() !== orig.agentNm.trim();
  const roleId = cur.roleId !== orig.roleId || cur.role !== orig.role;
  const centerId = cur.centerId !== orig.centerId;
  const orgId = cur.orgId !== orig.orgId || cur.agentPg !== orig.agentPg;
  const agentCtiId = cur.agentCtiId.trim() !== orig.agentCtiId.trim();
  const agentDN = cur.agentDN.trim() !== orig.agentDN.trim();
  const clientIpText = splitClientIps(cur.clientIpText).join(',') !== splitClientIps(orig.clientIpText).join(',');
  const agentSkill = normSorted(cur.agentSkill) !== normSorted(orig.agentSkill);
  const miniDashboardViewList = normSorted(cur.miniDashboardViewList) !== normSorted(orig.miniDashboardViewList);
  const isDynamicOut = cur.isDynamicOut !== orig.isDynamicOut;
  const callNumber = normSorted(cur.callNumber) !== normSorted(orig.callNumber);
  const tenantCdList = normSorted(cur.tenantCdList) !== normSorted(orig.tenantCdList);
  const brandCdList = normSorted(cur.brandCdList) !== normSorted(orig.brandCdList);
  return {
    any:
      agentNm ||
      roleId ||
      centerId ||
      orgId ||
      agentCtiId ||
      agentDN ||
      clientIpText ||
      agentSkill ||
      miniDashboardViewList ||
      isDynamicOut ||
      callNumber ||
      tenantCdList ||
      brandCdList,
    agentNm,
    roleId,
    centerId,
    orgId,
    agentCtiId,
    agentDN,
    clientIpText,
    agentSkill,
    miniDashboardViewList,
    isDynamicOut,
    callNumber,
    tenantCdList,
    brandCdList,
  };
}

export function isApDraftDirty(cur?: EditableApAgentDraft, orig?: EditableApAgentDraft): boolean {
  return getApFieldDiffs(cur, orig).any;
}

export function buildApUpdatePayloadItem(cur: EditableApAgentDraft): ApAgentUpdateItem {
  return {
    agentId: cur.agentId,
    agentNm: cur.agentNm.trim() || cur.agentId,
    roleId: cur.roleId,
    role: cur.role,
    centerId: cur.centerId,
    orgId: cur.orgId,
    agentCtiId: cur.agentCtiId.trim(),
    agentDN: cur.agentDN.trim(),
    agentPg: cur.agentPg.trim(),
    clientIps: splitClientIps(cur.clientIpText),
    agentSkill: cur.agentSkill,
    miniDashboardViewList: cur.miniDashboardViewList,
    isDynamicOut: cur.isDynamicOut,
    callNumber: cur.callNumber,
    tenantCdList: cur.tenantCdList,
    brandCdList: cur.brandCdList,
    registerMissingCti: true,
  };
}

export function formatApRoleLabel(roles: ApOptionDto[], roleId: string, roleFallback: string): string {
  const hit = roles.find((r) => r.id === roleId);
  return hit?.extra || hit?.name || roleFallback || roleId || '-';
}

export function formatApOrgLabel(orgs: ApOptionDto[], orgId: string, pgFallback: string): string {
  const hit = orgs.find((o) => o.id === orgId);
  if (hit) {
    const pg = parseOrgMeta(hit.extra).pg || pgFallback;
    return pg ? `${hit.name} (${pg})` : hit.name;
  }
  return pgFallback ? `${orgId || '-'} (${pgFallback})` : orgId || '-';
}

interface ApAccountPanelProps {
  draft: EditableApAgentDraft;
  orig?: EditableApAgentDraft;
  apContext: ApContextResponse;
  canEdit: boolean;
  linkedPerson?: {
    employeeId: string;
    userName: string;
    isAgent: boolean;
    agentLogin: string;
  } | null;
  busy?: boolean;
  pwResetBusy?: boolean;
  compact?: boolean;
  onChange: (next: EditableApAgentDraft) => void;
  onResetRow?: () => void;
  onRequestResetPassword?: (agentId: string, agentNm: string) => void;
}

export const ApAccountPanel: React.FC<ApAccountPanelProps> = ({
  draft,
  orig,
  apContext,
  canEdit,
  linkedPerson,
  busy = false,
  pwResetBusy = false,
  compact = false,
  onChange,
  onResetRow,
  onRequestResetPassword,
}) => {
  const cap = apContext.capabilities;
  const diffs = useMemo(() => getApFieldDiffs(draft, orig), [draft, orig]);

  const orgOptions = useMemo(() => {
    const filtered = apContext.orgs.filter((o) => {
      const { centerId } = parseOrgMeta(o.extra);
      return !centerId || !draft.centerId || centerId === draft.centerId;
    });
    return filtered.length > 0 ? filtered : apContext.orgs;
  }, [apContext.orgs, draft.centerId]);

  const ctiAssignMap = useMemo(() => {
    const m = new Map<string, string>();
    (apContext.existingAgents || []).forEach((a) => {
      if (a.agentCtiId && a.agentId !== draft.agentId) {
        m.set(a.agentCtiId.trim(), a.agentId);
      }
    });
    return m;
  }, [apContext.existingAgents, draft.agentId]);

  const centerCtis = useMemo(() => {
    const list = (apContext.existingCtis || []).filter(
      (c) => !draft.centerId || !c.centerId || c.centerId === draft.centerId
    );
    return list.length > 0 ? list : apContext.existingCtis || [];
  }, [apContext.existingCtis, draft.centerId]);

  const ctiRegistered = useMemo(() => {
    const c = draft.agentCtiId.trim();
    if (!c) return true;
    return (apContext.existingCtis || []).some(
      (x) => x.ctiId.trim() === c && (!draft.centerId || !x.centerId || x.centerId === draft.centerId)
    );
  }, [apContext.existingCtis, draft.agentCtiId, draft.centerId]);

  const phoneOn = draft.agentSkill.includes('p');
  const ro = !canEdit || busy;

  const toggleSkillPhone = () => {
    if (ro) return;
    const rest = draft.agentSkill.filter((s) => s !== 'p');
    onChange({
      ...draft,
      agentSkill: phoneOn ? rest : ['p', ...rest],
    });
  };

  const toggleListValue = (
    field: 'miniDashboardViewList' | 'callNumber' | 'tenantCdList' | 'brandCdList',
    val: string
  ) => {
    if (ro) return;
    const cur = draft[field];
    const next = cur.includes(val) ? cur.filter((x) => x !== val) : [...cur, val];
    onChange({ ...draft, [field]: next });
  };

  return (
    <div className={`ap-panel-box${compact ? ' is-compact' : ''}`}>
      {/* Header strip: Identity + Quick Sync + Reset Password */}
      <div className="ap-panel-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span className="pill ap-pill mono" style={{ fontSize: 11 }}>
            <Shield size={11} /> AP ID: {draft.agentId}
          </span>
          {linkedPerson ? (
            <span className="pill ok" style={{ fontSize: 11 }}>
              <Link2 size={11} /> Person 연동: {linkedPerson.userName || linkedPerson.employeeId}
              {linkedPerson.isAgent && linkedPerson.agentLogin ? ` (${linkedPerson.agentLogin})` : ''}
            </span>
          ) : (
            <span className="pill ap-only-pill" style={{ fontSize: 11 }}>
              AP 전용 계정 (Genesys Person 없음)
            </span>
          )}
          {diffs.any && (
            <span className="pill warn" style={{ fontSize: 11 }}>
              AP 미저장 변경
            </span>
          )}
          {draft.agentCtiId.trim() && !ctiRegistered && (
            <span className="pill warn" style={{ fontSize: 10.5 }} title="저장 시 AP 센터관리 → CTI관리에 자동 선행 등록됩니다.">
              신규 CTI 자동등록 예정
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {canEdit && linkedPerson && linkedPerson.userName && draft.agentNm.trim() !== linkedPerson.userName.trim() && (
            <button
              type="button"
              className="btn xs"
              disabled={busy}
              onClick={() => onChange({ ...draft, agentNm: linkedPerson.userName.trim() })}
              title="Genesys Person의 User Name을 AP 사용자명에 반영"
            >
              이름 ← {linkedPerson.userName}
            </button>
          )}
          {canEdit &&
            linkedPerson &&
            linkedPerson.isAgent &&
            linkedPerson.agentLogin &&
            draft.agentCtiId.trim() !== linkedPerson.agentLogin.trim() && (
              <button
                type="button"
                className="btn xs oxe"
                disabled={busy}
                onClick={() => onChange({ ...draft, agentCtiId: linkedPerson.agentLogin.trim() })}
                title="Genesys Person의 Agent Login을 AP CTI ID에 반영"
              >
                CTI ← {linkedPerson.agentLogin}
              </button>
            )}
          {canEdit && diffs.any && onResetRow && (
            <button
              type="button"
              className="btn xs"
              disabled={busy}
              onClick={onResetRow}
              title="AP 변경 사항을 원래대로 되돌리기"
            >
              <RotateCcw size={11} /> 원래대로
            </button>
          )}
          {canEdit && onRequestResetPassword && (
            <button
              type="button"
              className="btn xs danger"
              disabled={busy || pwResetBusy}
              onClick={() => onRequestResetPassword(draft.agentId, draft.agentNm)}
              title="AP 로그인 비밀번호를 초기 상태로 초기화"
            >
              {pwResetBusy ? <Loader2 size={11} className="spin" /> : <KeyRound size={11} />}
              비밀번호 초기화
            </button>
          )}
        </div>
      </div>

      {/* Main Editable Grid */}
      <div className="ap-panel-grid">
        <div className={`ap-panel-field${diffs.agentNm ? ' is-dirty-field' : ''}`}>
          <label className="field-label">
            AP 사용자명 (agentNm)
            {diffs.agentNm && orig && <span className="ap-orig-tag">기존: {orig.agentNm || '-'}</span>}
          </label>
          <input
            className={`input sm${ro ? ' is-locked-input' : ''}`}
            disabled={ro}
            readOnly={ro}
            value={draft.agentNm}
            onChange={(e) => !ro && onChange({ ...draft, agentNm: e.target.value })}
            placeholder="사용자명"
          />
        </div>

        <div className={`ap-panel-field${diffs.roleId ? ' is-dirty-field' : ''}`}>
          <label className="field-label">
            사용자 등급
            {diffs.roleId && orig && (
              <span className="ap-orig-tag">기존: {formatApRoleLabel(apContext.roles, orig.roleId, orig.role)}</span>
            )}
          </label>
          <select
            className="select sm"
            disabled={ro}
            value={draft.roleId}
            onChange={(e) => {
              const r = apContext.roles.find((x) => x.id === e.target.value);
              onChange({
                ...draft,
                roleId: e.target.value,
                role: r?.extra || r?.name || draft.role,
              });
            }}
          >
            {apContext.roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} ({r.extra || r.id})
              </option>
            ))}
            {!apContext.roles.some((r) => r.id === draft.roleId) && draft.roleId && (
              <option value={draft.roleId}>{draft.role || draft.roleId}</option>
            )}
          </select>
        </div>

        <div className={`ap-panel-field${diffs.centerId ? ' is-dirty-field' : ''}`}>
          <label className="field-label">센터</label>
          <select
            className="select sm"
            disabled={ro}
            value={draft.centerId}
            onChange={(e) => {
              const cid = e.target.value;
              const nextOrg = pickDefaultOrgForCenter(apContext.orgs, cid);
              onChange({
                ...draft,
                centerId: cid,
                orgId: nextOrg?.id || draft.orgId,
                agentPg: nextOrg ? parseOrgMeta(nextOrg.extra).pg : draft.agentPg,
              });
            }}
          >
            {apContext.centers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.id})
              </option>
            ))}
            {!apContext.centers.some((c) => c.id === draft.centerId) && draft.centerId && (
              <option value={draft.centerId}>{draft.centerId}</option>
            )}
          </select>
        </div>

        <div className={`ap-panel-field${diffs.orgId ? ' is-dirty-field' : ''}`}>
          <label className="field-label">
            팀 (PG 자동 반영)
            {diffs.orgId && orig && (
              <span className="ap-orig-tag">기존: {formatApOrgLabel(apContext.orgs, orig.orgId, orig.agentPg)}</span>
            )}
          </label>
          <select
            className="select sm"
            disabled={ro}
            value={draft.orgId}
            onChange={(e) => {
              const o = apContext.orgs.find((x) => x.id === e.target.value);
              onChange({
                ...draft,
                orgId: e.target.value,
                agentPg: o ? parseOrgMeta(o.extra).pg : draft.agentPg,
              });
            }}
          >
            {orgOptions.map((o) => {
              const pg = parseOrgMeta(o.extra).pg;
              return (
                <option key={o.id} value={o.id}>
                  {o.name} {pg ? `(${pg})` : ''}
                </option>
              );
            })}
            {!orgOptions.some((o) => o.id === draft.orgId) && draft.orgId && (
              <option value={draft.orgId}>{draft.orgId}</option>
            )}
          </select>
        </div>

        <div className={`ap-panel-field${diffs.agentDN ? ' is-dirty-field' : ''}`}>
          <label className="field-label">
            내선번호 (agentDN)
            {diffs.agentDN && orig && <span className="ap-orig-tag">기존: {orig.agentDN || '(없음)'}</span>}
          </label>
          <input
            className={`input sm mono${ro ? ' is-locked-input' : ''}`}
            disabled={ro}
            readOnly={ro}
            value={draft.agentDN}
            onChange={(e) => !ro && onChange({ ...draft, agentDN: e.target.value.replace(/[^0-9]/g, '') })}
            placeholder={cap?.dnRequired ? '필수 숫자' : '선택 (미입력 가능)'}
          />
        </div>

        <div className={`ap-panel-field${diffs.agentCtiId ? ' is-dirty-field' : ''}`} style={{ gridColumn: compact ? 'span 2' : 'span 2' }}>
          <label className="field-label">
            CTI ID 설정 · 해제 (agentCtiId)
            {diffs.agentCtiId && orig && <span className="ap-orig-tag">기존: {orig.agentCtiId || '해제'}</span>}
          </label>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <select
              className="select sm mono"
              style={{ flex: '1 1 150px', minWidth: 140 }}
              disabled={ro}
              value={centerCtis.some((c) => c.ctiId === draft.agentCtiId) ? draft.agentCtiId : ''}
              onChange={(e) => onChange({ ...draft, agentCtiId: e.target.value })}
            >
              <option value="">-- CTI 목록 선택 / 해제 --</option>
              {centerCtis.map((c) => {
                const owner = ctiAssignMap.get(c.ctiId.trim());
                return (
                  <option key={`${c.centerId}_${c.ctiId}`} value={c.ctiId}>
                    {c.ctiId} {owner ? `(사용중: ${owner})` : '(여유)'}
                  </option>
                );
              })}
            </select>
            <input
              className={`input sm mono${ro ? ' is-locked-input' : ''}`}
              style={{ width: 105 }}
              disabled={ro}
              readOnly={ro}
              value={draft.agentCtiId}
              onChange={(e) => !ro && onChange({ ...draft, agentCtiId: e.target.value.trim() })}
              placeholder="직접 입력"
            />
            {canEdit && draft.agentCtiId && (
              <button
                type="button"
                className="btn xs danger"
                disabled={busy}
                onClick={() => onChange({ ...draft, agentCtiId: '' })}
                title="AP 계정의 CTI ID 배정 해제"
              >
                <Unlink size={11} /> 해제
              </button>
            )}
          </div>
        </div>

        <div className={`ap-panel-field${diffs.agentSkill ? ' is-dirty-field' : ''}`}>
          <label className="field-label">전화상담 채널</label>
          <button
            type="button"
            className={`btn sm ${phoneOn ? 'primary' : ''}`}
            disabled={ro}
            onClick={toggleSkillPhone}
            style={{ justifyContent: 'center', width: '100%' }}
          >
            <Headphones size={12} /> {phoneOn ? '전화상담 사용 (p)' : '미사용 (해제)'}
          </button>
        </div>

        <div className={`ap-panel-field${diffs.clientIpText ? ' is-dirty-field' : ''}`}>
          <label className="field-label">
            상담석 IP ({cap?.clientIpArray ? '배열형' : '문자열형'}
            {cap?.clientIpRequired ? ' · 필수' : ''})
          </label>
          <input
            className={`input sm mono${ro ? ' is-locked-input' : ''}`}
            disabled={ro}
            readOnly={ro}
            value={draft.clientIpText}
            onChange={(e) => !ro && onChange({ ...draft, clientIpText: e.target.value })}
            placeholder={cap?.clientIpRequired ? '필수 IP (쉼표 구분)' : '선택 IP'}
          />
        </div>

        {cap?.supportsDynamicOut && (
          <div className={`ap-panel-field${diffs.isDynamicOut ? ' is-dirty-field' : ''}`}>
            <label className="field-label">동적 발신 (isDynamicOut)</label>
            <select
              className="select sm"
              disabled={ro}
              value={draft.isDynamicOut}
              onChange={(e) => onChange({ ...draft, isDynamicOut: e.target.value === 'Y' ? 'Y' : 'N' })}
            >
              <option value="N">미사용 (N)</option>
              <option value="Y">사용 (Y)</option>
            </select>
          </div>
        )}
      </div>

      {/* Conditional Lists: Wallboard / CallNumber / Tenant / Brand */}
      {((cap?.supportsWallboard && apContext.wallboards.length > 0) ||
        (cap?.supportsCallNumber && apContext.callNumbers.length > 0) ||
        (cap?.supportsTenantList && apContext.tenants.length > 0) ||
        (cap?.supportsBrandList && apContext.brands.length > 0)) && (
        <div className="ap-panel-chips-area">
          {cap?.supportsWallboard && apContext.wallboards.length > 0 && (
            <div className="ap-chip-group">
              <div className="ap-chip-group-label">
                <span>미니전광판 ({draft.miniDashboardViewList.length}/{apContext.wallboards.length})</span>
                {canEdit && (
                  <>
                    <button
                      type="button"
                      className="btn xs"
                      disabled={busy}
                      onClick={() =>
                        onChange({
                          ...draft,
                          miniDashboardViewList: apContext.wallboards.map((w) => w.id),
                        })
                      }
                    >
                      전체
                    </button>
                    <button
                      type="button"
                      className="btn xs"
                      disabled={busy}
                      onClick={() => onChange({ ...draft, miniDashboardViewList: [] })}
                    >
                      해제
                    </button>
                  </>
                )}
              </div>
              <div className="ap-chip-list">
                {apContext.wallboards.map((w) => {
                  const active = draft.miniDashboardViewList.includes(w.id);
                  return (
                    <button
                      key={w.id}
                      type="button"
                      disabled={ro}
                      className={`btn xs ${active ? 'primary' : ''}`}
                      onClick={() => toggleListValue('miniDashboardViewList', w.id)}
                    >
                      {w.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {cap?.supportsCallNumber && apContext.callNumbers.length > 0 && (
            <div className="ap-chip-group">
              <span className="ap-chip-group-label">발신번호 (callNumber)</span>
              <div className="ap-chip-list">
                {apContext.callNumbers.map((cn) => {
                  const active = draft.callNumber.includes(cn.id);
                  return (
                    <button
                      key={cn.id}
                      type="button"
                      disabled={ro}
                      className={`btn xs ${active ? 'primary' : ''}`}
                      onClick={() => toggleListValue('callNumber', cn.id)}
                    >
                      {cn.name} ({cn.id})
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {cap?.supportsTenantList && apContext.tenants.length > 0 && (
            <div className="ap-chip-group">
              <span className="ap-chip-group-label">테넌트 (tenantCdList)</span>
              <div className="ap-chip-list">
                {apContext.tenants.map((t) => {
                  const active = draft.tenantCdList.includes(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      disabled={ro}
                      className={`btn xs ${active ? 'primary' : ''}`}
                      onClick={() => toggleListValue('tenantCdList', t.id)}
                    >
                      {t.name} ({t.id})
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {cap?.supportsBrandList && apContext.brands.length > 0 && (
            <div className="ap-chip-group">
              <span className="ap-chip-group-label">브랜드 (brandCdList)</span>
              <div className="ap-chip-list">
                {apContext.brands.map((b) => {
                  const active = draft.brandCdList.includes(b.id);
                  return (
                    <button
                      key={b.id}
                      type="button"
                      disabled={ro}
                      className={`btn xs ${active ? 'primary' : ''}`}
                      onClick={() => toggleListValue('brandCdList', b.id)}
                    >
                      {b.name} ({b.id})
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {cap?.clientIpRequired && splitClientIps(draft.clientIpText).length === 0 && (
        <div className="prov-error-banner" style={{ marginTop: 4, padding: '6px 10px', fontSize: 11.5 }}>
          <AlertTriangle size={13} /> 이 AP는 상담석 IP(`clientIp`) 입력이 필수입니다.
        </div>
      )}
    </div>
  );
};

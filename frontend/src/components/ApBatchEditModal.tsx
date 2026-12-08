import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { ApCapabilitiesDto, ApOptionDto } from '../types/portal';
import { parseOrgMeta, pickDefaultOrgForCenter } from './ApAccountPanel';

export interface ApBatchPatchPayload {
  applyCenterTeam: boolean;
  centerId: string;
  orgId: string;
  agentPg: string;
  applyRole: boolean;
  roleId: string;
  role: string;
  applyPhone: boolean;
  phoneOn: boolean;
  applyDynamicOut: boolean;
  isDynamicOut: 'Y' | 'N';
}

interface Props {
  open: boolean;
  selectedCount: number;
  centers: ApOptionDto[];
  orgs: ApOptionDto[];
  roles: ApOptionDto[];
  capabilities?: ApCapabilitiesDto | null;
  footerNote?: string;
  onApply: (patch: ApBatchPatchPayload) => void;
  onClose: () => void;
}

export const ApBatchEditModal: React.FC<Props> = ({
  open,
  selectedCount,
  centers,
  orgs,
  roles,
  capabilities,
  footerNote = "적용 후 상단 'AP 저장' 버튼을 눌러 실제 서버에 반영하세요.",
  onApply,
  onClose,
}) => {
  const [applyCenterTeam, setApplyCenterTeam] = useState(true);
  const [centerId, setCenterId] = useState('');
  const [orgId, setOrgId] = useState('');
  const [applyRole, setApplyRole] = useState(false);
  const [roleId, setRoleId] = useState('R0003');
  const [applyPhone, setApplyPhone] = useState(false);
  const [phoneOn, setPhoneOn] = useState(true);
  const [applyDynamicOut, setApplyDynamicOut] = useState(false);
  const [isDynamicOut, setIsDynamicOut] = useState<'Y' | 'N'>('N');

  useEffect(() => {
    if (!open) return;
    const cid = centers[0]?.id || 'C0001';
    const defOrg = pickDefaultOrgForCenter(orgs, cid);
    const defRole = roles.find((r) => r.id === 'R0003') || roles[0];
    setApplyCenterTeam(true);
    setCenterId(cid);
    setOrgId(defOrg?.id || '');
    setApplyRole(false);
    setRoleId(defRole?.id || 'R0003');
    setApplyPhone(false);
    setPhoneOn(true);
    setApplyDynamicOut(false);
    setIsDynamicOut('N');
  }, [open, centers, orgs, roles]);

  if (!open) return null;

  const filteredOrgs = orgs.filter((o) => {
    const c = parseOrgMeta(o.extra).centerId;
    return !c || !centerId || c === centerId;
  });
  const orgList = filteredOrgs.length > 0 ? filteredOrgs : orgs;

  const canApply = applyCenterTeam || applyRole || applyPhone || (Boolean(capabilities?.supportsDynamicOut) && applyDynamicOut);

  const handleApply = () => {
    const chosenOrg = orgs.find((o) => o.id === orgId);
    const chosenRole = roles.find((r) => r.id === roleId);
    onApply({
      applyCenterTeam,
      centerId,
      orgId,
      agentPg: chosenOrg ? parseOrgMeta(chosenOrg.extra).pg : '',
      applyRole,
      roleId,
      role: chosenRole?.extra || chosenRole?.name || 'agent',
      applyPhone,
      phoneOn,
      applyDynamicOut: Boolean(capabilities?.supportsDynamicOut) && applyDynamicOut,
      isDynamicOut,
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ width: 500, maxWidth: 'calc(100vw - 32px)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span style={{ fontWeight: 700, fontSize: 14 }}>
            선택 {selectedCount}명 AP 일괄 설정 (센터 · 팀 · 등급)
          </span>
          <button type="button" className="btn xs" onClick={onClose}>
            <X size={12} /> 닫기
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={applyCenterTeam}
                onChange={(e) => setApplyCenterTeam(e.target.checked)}
              />
              <span>센터 및 팀 변경</span>
            </label>
            <div className="infra-summary-grid-2" style={{ marginBottom: 0 }}>
              <div>
                <label className="field-label">센터</label>
                <select
                  className="select sm"
                  disabled={!applyCenterTeam}
                  value={centerId}
                  onChange={(e) => {
                    const nextCid = e.target.value;
                    setCenterId(nextCid);
                    const nextOrg = pickDefaultOrgForCenter(orgs, nextCid);
                    if (nextOrg) setOrgId(nextOrg.id);
                  }}
                >
                  {centers.map((c) => (
                    <option key={c.id} value={c.id}>{c.name} ({c.id})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="field-label">팀 (PG 자동 반영)</label>
                <select
                  className="select sm"
                  disabled={!applyCenterTeam}
                  value={orgId}
                  onChange={(e) => setOrgId(e.target.value)}
                >
                  {orgList.map((o) => {
                    const pg = parseOrgMeta(o.extra).pg;
                    return (
                      <option key={o.id} value={o.id}>
                        {o.name} {pg ? `(${pg})` : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>
          </div>

          <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={applyRole}
                onChange={(e) => setApplyRole(e.target.checked)}
              />
              <span>사용자 등급(권한) 변경</span>
            </label>
            <select
              className="select sm"
              disabled={!applyRole}
              value={roleId}
              onChange={(e) => setRoleId(e.target.value)}
            >
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.extra || r.id})
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={applyPhone} onChange={(e) => setApplyPhone(e.target.checked)} />
              <span>전화상담 →</span>
              <select
                className="select sm"
                style={{ width: 92 }}
                disabled={!applyPhone}
                value={phoneOn ? 'Y' : 'N'}
                onChange={(e) => setPhoneOn(e.target.value === 'Y')}
              >
                <option value="Y">사용</option>
                <option value="N">미사용</option>
              </select>
            </label>
            {capabilities?.supportsDynamicOut && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input type="checkbox" checked={applyDynamicOut} onChange={(e) => setApplyDynamicOut(e.target.checked)} />
                <span>동적 발신 →</span>
                <select
                  className="select sm"
                  style={{ width: 70 }}
                  disabled={!applyDynamicOut}
                  value={isDynamicOut}
                  onChange={(e) => setIsDynamicOut(e.target.value === 'Y' ? 'Y' : 'N')}
                >
                  <option value="N">N</option>
                  <option value="Y">Y</option>
                </select>
              </label>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>{footerNote}</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn sm" onClick={onClose}>취소</button>
            <button type="button" className="btn sm primary" disabled={!canApply} onClick={handleApply}>
              선택 대상에 적용
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

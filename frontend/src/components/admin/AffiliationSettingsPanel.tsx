import React, { useEffect, useMemo, useState } from 'react';
import { Building2, Check, Edit3, FolderPlus, Plus, RotateCcw, Save, ShieldCheck, Trash2, Users } from 'lucide-react';
import { AffiliationMajorDto, AffiliationSubDto, UserInfo } from '../../types/portal';

export const PORTAL_PERMISSION_ROWS: { key: string; label: string; group: string }[] = [
  { key: 'dashboard', label: '대시보드', group: '홈' },
  { key: 'ccp', label: '실시간 모니터링 · 미니 위젯', group: '홈' },
  { key: 'unified', label: '통합 생성 · 삭제 (일괄 프로비저닝)', group: '프로비저닝' },
  { key: 'provision.read', label: '내선 · CTI 조회 / OXE 스크립트 생성', group: '프로비저닝' },
  { key: 'provision.write', label: '내선 · CTI Config 생성 / 삭제 실행', group: '프로비저닝' },
  { key: 'person.read', label: '상담사 조회 (소속 센터 확인)', group: '프로비저닝' },
  { key: 'person.manage', label: '상담사 등록 / 수정 / 삭제', group: '프로비저닝' },
  { key: 'agentgroup.manage', label: 'Agent Group 상담사 배정', group: '프로비저닝' },
  { key: 'ap.read', label: 'AP 정보 조회 (AP 연동 · 상세 정보)', group: '프로비저닝' },
  { key: 'media.read', label: '녹취(Recsee) · STT 채널/계정 조회', group: '프로비저닝' },
  { key: 'media.write', label: '녹취(Recsee) · STT 채널/계정 생성/수정/삭제', group: '프로비저닝' },
  { key: 'dialplan.read', label: '선번장 조회 / 내보내기', group: '센터 관리' },
  { key: 'dialplan.write', label: '선번장 편집 / 가져오기 / 복원', group: '센터 관리' },
  { key: 'lookup', label: '통합 조회 (정합성 감사 포함)', group: '점검' },
  { key: 'unused.read', label: '미사용 일수 표시 (통합 조회 권한 시 미사용 자원 메뉴 포함)', group: '점검' },
  { key: 'snapshots.read', label: '스냅샷 조회 · Diff 비교', group: '점검' },
  { key: 'snapshots.restore', label: '스냅샷 캡처 · 삭제 · Config 실복원', group: '점검' },
  { key: 'person.temp_grant', label: '임시 수정 권한 부여 · 요청 관리', group: '관리' },
  { key: 'audit', label: '운영 감사 로그 열람', group: '관리' },
];

interface Props {
  catalog: AffiliationMajorDto[];
  users: UserInfo[];
  saving: boolean;
  onSaveCatalog: (next: AffiliationMajorDto[]) => Promise<void>;
}

const cloneCatalog = (src: AffiliationMajorDto[]): AffiliationMajorDto[] =>
  JSON.parse(JSON.stringify(src));

export const AffiliationSettingsPanel: React.FC<Props> = ({
  catalog,
  users,
  saving,
  onSaveCatalog,
}) => {
  const [draft, setDraft] = useState<AffiliationMajorDto[]>(() => cloneCatalog(catalog));
  const [selectedSubId, setSelectedSubId] = useState<string>(
    () => catalog[0]?.subs?.[0]?.id || ''
  );

  // Add / Rename controls
  const [newMajorName, setNewMajorName] = useState('');
  const [editingMajorId, setEditingMajorId] = useState<string | null>(null);
  const [editingMajorName, setEditingMajorName] = useState('');
  const [addingSubForMajorId, setAddingSubForMajorId] = useState<string | null>(null);
  const [newSubName, setNewSubName] = useState('');
  const [newSubCenterScoped, setNewSubCenterScoped] = useState(false);

  useEffect(() => {
    setDraft(cloneCatalog(catalog));
    if (!catalog.some((m) => m.subs.some((s) => s.id === selectedSubId))) {
      setSelectedSubId(catalog[0]?.subs?.[0]?.id || '');
    }
  }, [catalog]);

  const dirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(catalog),
    [draft, catalog]
  );

  const userCountBySub = useMemo(() => {
    const map = new Map<string, number>();
    users.forEach((u) => {
      if (u.username === 'admin' || u.role === 'ADMIN') return;
      const sid = u.affiliationSubId || '';
      if (sid) map.set(sid, (map.get(sid) || 0) + 1);
    });
    return map;
  }, [users]);

  const totalSubCount = useMemo(
    () => draft.reduce((acc, m) => acc + (m.subs?.length || 0), 0),
    [draft]
  );

  const selectedContext = useMemo(() => {
    for (const m of draft) {
      const sub = m.subs.find((s) => s.id === selectedSubId);
      if (sub) return { major: m, sub };
    }
    for (const m of draft) {
      if (m.subs.length > 0) return { major: m, sub: m.subs[0] };
    }
    return null;
  }, [draft, selectedSubId]);

  const updateSelectedSub = (updater: (sub: AffiliationSubDto) => AffiliationSubDto) => {
    if (!selectedContext) return;
    setDraft((prev) =>
      prev.map((m) =>
        m.id !== selectedContext.major.id
          ? m
          : {
              ...m,
              subs: m.subs.map((s) => (s.id === selectedContext.sub.id ? updater(s) : s)),
            }
      )
    );
  };

  const handleAddMajor = (e: React.FormEvent) => {
    e.preventDefault();
    const nm = newMajorName.trim();
    if (!nm) return;
    const mId = `grp_${Date.now().toString(36)}`;
    const sId = `sub_${Date.now().toString(36)}`;
    const defaultSub: AffiliationSubDto = {
      id: sId,
      name: '기본',
      description: '',
      centerScoped: false,
      permissions: { dashboard: true, ccp: true },
    };
    setDraft((prev) => [...prev, { id: mId, name: nm, subs: [defaultSub] }]);
    setNewMajorName('');
    setSelectedSubId(sId);
  };

  const handleCommitRenameMajor = (majorId: string) => {
    const nm = editingMajorName.trim();
    if (!nm) {
      setEditingMajorId(null);
      return;
    }
    setDraft((prev) => prev.map((m) => (m.id === majorId ? { ...m, name: nm } : m)));
    setEditingMajorId(null);
  };

  const handleDeleteMajor = (m: AffiliationMajorDto) => {
    const assigned = (m.subs || []).reduce((acc, s) => acc + (userCountBySub.get(s.id) || 0), 0);
    if (assigned > 0) {
      window.alert(`'${m.name}' 대분류에 배정된 계정이 ${assigned}명 있습니다. 계정의 소속을 먼저 변경한 뒤 삭제하세요.`);
      return;
    }
    const remainingSubs = totalSubCount - (m.subs?.length || 0);
    if (remainingSubs <= 0) {
      window.alert('최소 1개 이상의 소분류 소속은 유지해야 합니다.');
      return;
    }
    const next = draft.filter((x) => x.id !== m.id);
    setDraft(next);
    if (!next.some((gm) => gm.subs.some((s) => s.id === selectedSubId))) {
      setSelectedSubId(next.find((gm) => gm.subs.length > 0)?.subs[0]?.id || '');
    }
  };

  const handleAddSub = (majorId: string) => {
    const nm = newSubName.trim();
    if (!nm) return;
    const sId = `sub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const sub: AffiliationSubDto = {
      id: sId,
      name: nm,
      description: '',
      centerScoped: newSubCenterScoped,
      permissions: {
        dashboard: true,
        ccp: true,
        ...(newSubCenterScoped ? { 'person.read': true } : {}),
      },
    };
    setDraft((prev) =>
      prev.map((m) => (m.id === majorId ? { ...m, subs: [...m.subs, sub] } : m))
    );
    setNewSubName('');
    setNewSubCenterScoped(false);
    setAddingSubForMajorId(null);
    setSelectedSubId(sId);
  };

  const handleDeleteSub = (major: AffiliationMajorDto, sub: AffiliationSubDto) => {
    const cnt = userCountBySub.get(sub.id) || 0;
    if (cnt > 0) {
      window.alert(`'${major.name} · ${sub.name}' 소속에 배정된 계정이 ${cnt}명 있어 삭제할 수 없습니다.`);
      return;
    }
    if (totalSubCount <= 1) {
      window.alert('최소 1개 이상의 소분류 소속이 필요합니다.');
      return;
    }
    const next = draft.map((m) =>
      m.id === major.id ? { ...m, subs: m.subs.filter((s) => s.id !== sub.id) } : m
    );
    setDraft(next);
    if (selectedSubId === sub.id) {
      const firstSub = next.find((m) => m.subs.length > 0)?.subs[0]?.id || '';
      setSelectedSubId(firstSub);
    }
  };

  const activeSub = selectedContext?.sub;
  const activeMajor = selectedContext?.major;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, flex: 1, minHeight: 0 }}>
      {/* Top Action Strip */}
      <div className="card" style={{ padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="block-title">소속 분류 · 권한 설정</span>
          <span className="chip">대분류 {draft.length} · 소분류 {totalSubCount}</span>
          {dirty && <span className="pill warn">미저장 변경사항</span>}
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className="btn sm"
            disabled={saving || !dirty}
            onClick={() => setDraft(cloneCatalog(catalog))}
          >
            <RotateCcw size={12} /> 되돌리기
          </button>
          <button
            type="button"
            className="btn sm primary"
            disabled={saving || !dirty}
            onClick={() => onSaveCatalog(draft)}
          >
            <Save size={12} /> {saving ? '저장 중...' : '소속 설정 저장'}
          </button>
        </div>
      </div>

      {/* 2-Column Affiliation Tree + Selected Sub Editor */}
      <div className="aff-grid-2">
        {/* Left: Major / Sub Hierarchy Tree */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontWeight: 700, fontSize: 13 }}>대분류 · 소분류 목록</span>
          </div>

          <form onSubmit={handleAddMajor} style={{ display: 'flex', gap: 6 }}>
            <input
              className="input sm"
              value={newMajorName}
              onChange={(e) => setNewMajorName(e.target.value)}
              placeholder="새 대분류 이름 입력..."
            />
            <button type="submit" className="btn sm" disabled={!newMajorName.trim()}>
              <FolderPlus size={12} /> 대분류 추가
            </button>
          </form>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {draft.map((m) => {
              const majorAssigned = m.subs.reduce((a, s) => a + (userCountBySub.get(s.id) || 0), 0);
              return (
                <div key={m.id} className="aff-major-group">
                  <div className="aff-major-head">
                    {editingMajorId === m.id ? (
                      <div style={{ display: 'flex', gap: 4, flex: 1 }}>
                        <input
                          className="input sm"
                          value={editingMajorName}
                          autoFocus
                          onChange={(e) => setEditingMajorName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleCommitRenameMajor(m.id);
                            } else if (e.key === 'Escape') {
                              setEditingMajorId(null);
                            }
                          }}
                        />
                        <button type="button" className="btn xs primary" onClick={() => handleCommitRenameMajor(m.id)}>
                          <Check size={11} />
                        </button>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                        <Building2 size={13} style={{ color: 'var(--primary)', flexShrink: 0 }} />
                        <span style={{ fontWeight: 800, fontSize: 13 }}>{m.name}</span>
                        <span className="chip">{m.subs.length}</span>
                      </div>
                    )}

                    <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="btn xs"
                        onClick={() => {
                          setAddingSubForMajorId(addingSubForMajorId === m.id ? null : m.id);
                          setNewSubName('');
                          setNewSubCenterScoped(false);
                        }}
                        title="소분류 추가"
                      >
                        <Plus size={11} /> 소분류
                      </button>
                      <button
                        type="button"
                        className="btn xs"
                        onClick={() => {
                          setEditingMajorId(m.id);
                          setEditingMajorName(m.name);
                        }}
                        title="대분류 이름 변경"
                      >
                        <Edit3 size={10} />
                      </button>
                      <button
                        type="button"
                        className="btn xs danger"
                        disabled={majorAssigned > 0 || totalSubCount - m.subs.length <= 0}
                        onClick={() => handleDeleteMajor(m)}
                        title={majorAssigned > 0 ? `${majorAssigned}명이 배정되어 삭제 불가` : '대분류 삭제'}
                      >
                        <Trash2 size={10} />
                      </button>
                    </div>
                  </div>

                  {addingSubForMajorId === m.id && (
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                        padding: 8,
                        borderRadius: 6,
                        background: 'var(--surface)',
                        border: '1px solid var(--primary)',
                        marginBottom: 6,
                      }}
                    >
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input
                          className="input sm"
                          value={newSubName}
                          autoFocus
                          onChange={(e) => setNewSubName(e.target.value)}
                          placeholder="새 소분류 이름 (예: OO테크)"
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddSub(m.id);
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="btn sm primary"
                          disabled={!newSubName.trim()}
                          onClick={() => handleAddSub(m.id)}
                        >
                          추가
                        </button>
                      </div>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={newSubCenterScoped}
                          onChange={(e) => setNewSubCenterScoped(e.target.checked)}
                        />
                        담당 센터 지정 필수 (매니저 급)
                      </label>
                    </div>
                  )}

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {m.subs.length === 0 ? (
                      <div style={{ fontSize: 11.5, color: 'var(--muted)', padding: '4px 6px' }}>
                        소분류가 없습니다. 상단 '+ 소분류'로 추가하세요.
                      </div>
                    ) : (
                      m.subs.map((s) => {
                        const active = selectedContext?.sub.id === s.id;
                        const cnt = userCountBySub.get(s.id) || 0;
                        return (
                          <div
                            key={s.id}
                            className={`aff-sub-item ${active ? 'is-selected' : ''}`}
                            onClick={() => setSelectedSubId(s.id)}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 }}>
                              <span style={{ fontWeight: 700, fontSize: 12.5 }}>{s.name}</span>
                              {s.description && (
                                <span style={{ fontSize: 11, color: 'var(--muted)' }}>({s.description})</span>
                              )}
                              {s.centerScoped && (
                                <span className="pill warn" style={{ fontSize: 10 }}>센터 지정</span>
                              )}
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                              <span className="mono" style={{ fontSize: 11, color: 'var(--muted)', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                                <Users size={11} /> {cnt}
                              </span>
                              <button
                                type="button"
                                className="btn xs danger"
                                disabled={cnt > 0 || totalSubCount <= 1}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteSub(m, s);
                                }}
                                title={cnt > 0 ? `${cnt}명이 배정되어 삭제 불가` : '소분류 삭제'}
                              >
                                <Trash2 size={10} />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Selected Sub-Affiliation Permissions & Policy */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {!activeSub || !activeMajor ? (
            <div style={{ padding: 30, textAlign: 'center', color: 'var(--muted)' }}>
              좌측에서 편집할 소분류를 선택하세요.
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <ShieldCheck size={15} style={{ color: 'var(--primary)' }} />
                  <span style={{ fontWeight: 800, fontSize: 13.5 }}>
                    {activeMajor.name} · {activeSub.name}
                  </span>
                  <span className="chip">
                    {Object.values(activeSub.permissions || {}).filter(Boolean).length}개 권한 활성
                  </span>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={activeSub.centerScoped}
                  className={`prov-switch sm ${activeSub.centerScoped ? 'is-on' : ''}`}
                  onClick={() =>
                    updateSelectedSub((s) => {
                      const nextScoped = !s.centerScoped;
                      const nextPerms = { ...(s.permissions || {}) };
                      if (nextScoped) nextPerms['person.temp_grant'] = false;
                      return { ...s, centerScoped: nextScoped, permissions: nextPerms };
                    })
                  }
                >
                  <span className="prov-switch-label">담당 센터 지정 필수 (매니저 급)</span>
                  <span className="prov-switch-track">
                    <span className="prov-switch-thumb" />
                  </span>
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label className="field-label">소분류 이름</label>
                  <input
                    className="input sm"
                    value={activeSub.name}
                    onChange={(e) => updateSelectedSub((s) => ({ ...s, name: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="field-label">설명 태그 (선택)</label>
                  <input
                    className="input sm"
                    value={activeSub.description || ''}
                    placeholder="예: 운영자, 센터 담당자"
                    onChange={(e) => updateSelectedSub((s) => ({ ...s, description: e.target.value }))}
                  />
                </div>
              </div>

              <div
                style={{
                  fontSize: 11.5,
                  color: 'var(--muted)',
                  padding: '7px 10px',
                  borderRadius: 6,
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--border)',
                }}
              >
                {activeSub.centerScoped
                  ? '담당 센터 지정이 필요한 소속입니다. 계정 추가·수정 시 담당 센터를 지정하며 타 센터 접근이 제한됩니다.'
                  : '전체 센터 대상 소속입니다. 계정 추가·수정 시 담당 센터 지정 없이 깔끔하게 운영됩니다.'}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 700, fontSize: 12.5 }}>소속 기본 기능 권한</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn xs"
                    onClick={() =>
                      updateSelectedSub((s) => {
                        const nextPerms: Record<string, boolean> = {};
                        PORTAL_PERMISSION_ROWS.forEach((r) => {
                          nextPerms[r.key] = !(r.key === 'person.temp_grant' && s.centerScoped);
                        });
                        return { ...s, permissions: nextPerms };
                      })
                    }
                  >
                    전체 허용
                  </button>
                  <button
                    type="button"
                    className="btn xs"
                    onClick={() =>
                      updateSelectedSub((s) => ({
                        ...s,
                        permissions: { dashboard: true, ccp: false },
                      }))
                    }
                  >
                    최소화
                  </button>
                </div>
              </div>

              <div className="table-wrap" style={{ maxHeight: 420 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th style={{ width: 88 }}>분류</th>
                      <th>메뉴 / 기능</th>
                      <th style={{ width: 76, textAlign: 'center' }}>허용</th>
                    </tr>
                  </thead>
                  <tbody>
                    {PORTAL_PERMISSION_ROWS.map((row) => {
                      const lockedTempGrant = row.key === 'person.temp_grant' && activeSub.centerScoped;
                      const checked = !lockedTempGrant && Boolean(activeSub.permissions?.[row.key]);
                      return (
                        <tr
                          key={row.key}
                          onClick={() => {
                            if (lockedTempGrant) return;
                            updateSelectedSub((s) => ({
                              ...s,
                              permissions: {
                                ...(s.permissions || {}),
                                [row.key]: !checked,
                              },
                            }));
                          }}
                          style={{ cursor: lockedTempGrant ? 'not-allowed' : 'pointer' }}
                        >
                          <td><span className="chip">{row.group}</span></td>
                          <td style={{ fontSize: 12, fontWeight: 600 }}>
                            <div>{row.label}</div>
                            {lockedTempGrant && (
                              <div style={{ fontSize: 10.5, color: 'var(--muted)', fontWeight: 400 }}>
                                센터 지정 필수 소속에서는 활성화할 수 없습니다.
                              </div>
                            )}
                          </td>
                          <td style={{ textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={lockedTempGrant}
                              onChange={(e) =>
                                updateSelectedSub((s) => ({
                                  ...s,
                                  permissions: {
                                    ...(s.permissions || {}),
                                    [row.key]: e.target.checked,
                                  },
                                }))
                              }
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

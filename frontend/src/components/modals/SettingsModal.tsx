import React, { useState } from 'react';
import { Check, KeyRound, Layout, Moon, Palette, Sun, X } from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { PORTAL_THEME_FAMILIES, useTheme } from '../../context/ThemeContext';
import { useToast } from '../Toast';
import { SegmentedTabs } from '../SegmentedTabs';
import { CustomerDto, NavTabId } from '../../types/portal';
import { UserPreferences } from '../../utils/userPrefs';

interface Props {
  open: boolean;
  onClose: () => void;
  customers: CustomerDto[];
  prefs: UserPreferences;
  availableStartPages: { id: NavTabId; label: string }[];
  onSavePrefs: (next: UserPreferences) => void;
}

export const SettingsModal: React.FC<Props> = ({
  open,
  onClose,
  customers,
  prefs,
  availableStartPages,
  onSavePrefs,
}) => {
  const { user } = useAuth();
  const { familyId, themeLabel, isDark, setThemeFamily } = useTheme();
  const { notify } = useToast();

  const [tab, setTab] = useState<'general' | 'password'>('general');
  const [draft, setDraft] = useState<UserPreferences>(prefs);
  const [favFilter, setFavFilter] = useState('');

  // Password change
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');

  React.useEffect(() => {
    if (open) setDraft(prefs);
  }, [open, prefs]);

  if (!open) return null;

  const filteredCusts = customers.filter(
    (c) => !favFilter.trim() || c.name.toLowerCase().includes(favFilter.trim().toLowerCase())
  );

  const toggleFav = (name: string) => {
    setDraft((p) => {
      const has = p.favoriteCustomers.includes(name);
      return {
        ...p,
        favoriteCustomers: has
          ? p.favoriteCustomers.filter((x) => x !== name)
          : [...p.favoriteCustomers, name],
      };
    });
  };

  const handleSavePrefs = () => {
    onSavePrefs(draft);
    notify('개인 설정이 저장되었습니다.', 'ok');
    onClose();
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!curPw || !newPw) return notify('현재 비밀번호와 새 비밀번호를 입력하세요.', 'warn');
    if (newPw !== confirmPw) return notify('새 비밀번호 확인이 일치하지 않습니다.', 'warn');
    if (newPw.length < 4) return notify('비밀번호는 4자 이상이어야 합니다.', 'warn');
    try {
      await api.changePassword(curPw, newPw);
      setCurPw('');
      setNewPw('');
      setConfirmPw('');
      notify('비밀번호가 변경되었습니다.', 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 700, maxHeight: '88vh' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="chip">PERSONAL</span>
            <span style={{ fontWeight: 700, fontSize: 13.5 }}>
              개인 설정 ({user?.displayName || user?.username})
            </span>
          </div>
          <button className="btn xs" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div
          style={{
            padding: '8px 14px',
            borderBottom: '1px solid var(--border)',
            background: 'var(--surface-alt)',
          }}
        >
          <SegmentedTabs
            value={tab}
            onChange={setTab}
            ariaLabel="개인 설정 탭"
            items={[
              {
                value: 'general',
                label: (
                  <>
                    <Layout size={12} /> 일반 설정
                  </>
                ),
              },
              {
                value: 'password',
                label: (
                  <>
                    <KeyRound size={12} /> 비밀번호 변경
                  </>
                ),
              },
            ]}
          />
        </div>

        <div key={tab} className="modal-body tab-panel-enter" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {tab === 'general' ? (
            <>
              <div className="card">
                <div className="block-header">
                  <div className="block-title-group">
                    <span className="block-title">시작 화면 및 레이아웃 기본값</span>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, alignItems: 'center' }}>
                  <div>
                    <label className="field-label">로그인 후 첫 화면</label>
                    <select
                      className="select"
                      value={draft.startPage}
                      onChange={(e) => setDraft((p) => ({ ...p, startPage: e.target.value as NavTabId }))}
                    >
                      {availableStartPages.map((p) => (
                        <option key={p.id} value={p.id}>{p.label}</option>
                      ))}
                    </select>
                  </div>
                  <div style={{ paddingTop: 18 }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 12.5 }}>
                      <input
                        type="checkbox"
                        checked={draft.sidebarCollapsed}
                        onChange={(e) => setDraft((p) => ({ ...p, sidebarCollapsed: e.target.checked }))}
                      />
                      기본 사이드바 접힌 상태로 시작
                    </label>
                  </div>
                </div>
              </div>

              <div className="card">
                <div className="block-header" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <div className="block-title-group">
                    <Palette size={14} />
                    <span className="block-title">UI 테마 ({PORTAL_THEME_FAMILIES.length}종)</span>
                    <span className="chip">{themeLabel}</span>
                  </div>
                  <SegmentedTabs<'light' | 'dark'>
                    value={isDark ? 'dark' : 'light'}
                    onChange={(mode) => setThemeFamily(familyId, mode === 'dark')}
                    ariaLabel="현재 테마 라이트/다크 모드"
                    items={[
                      { value: 'light', label: <><Sun size={11} /> Light</> },
                      { value: 'dark', label: <><Moon size={11} /> Dark</> },
                    ]}
                  />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                  {PORTAL_THEME_FAMILIES.map((fam) => {
                    const active = fam.familyId === familyId;
                    const sw = isDark ? fam.swatches.dark : fam.swatches.light;
                    return (
                      <button
                        key={fam.familyId}
                        type="button"
                        onClick={() => setThemeFamily(fam.familyId)}
                        className="btn"
                        style={{
                          height: 'auto',
                          minHeight: 46,
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '8px 11px',
                          gap: 10,
                          textAlign: 'left',
                          borderColor: active ? 'var(--primary)' : 'var(--border)',
                          background: active ? 'var(--chip-bg)' : 'var(--surface-alt)',
                          color: active ? 'var(--chip-fg)' : 'var(--text)',
                          boxShadow: active ? '0 0 0 1px color-mix(in srgb, var(--primary) 35%, transparent)' : undefined,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0, flex: 1 }}>
                          <span
                            style={{
                              width: 26,
                              height: 26,
                              borderRadius: 7,
                              background: sw.bg,
                              border: `1.5px solid ${sw.primary}`,
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: 2,
                              flexShrink: 0,
                              boxShadow: `inset 0 0 0 3px ${sw.surface}`,
                            }}
                          >
                            <span style={{ width: 6, height: 6, borderRadius: '50%', background: sw.primary }} />
                            <span style={{ width: 6, height: 6, borderRadius: '50%', background: sw.accent }} />
                          </span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 12.5, minWidth: 0 }}>
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{fam.name}</span>
                            {fam.isDefault && <span className="pill ok" style={{ fontSize: 10, padding: '0 6px' }}>기본</span>}
                          </div>
                        </div>
                        {active && <Check size={14} style={{ flexShrink: 0 }} />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="card">
                <div className="block-header">
                  <div className="block-title-group">
                    <span className="block-title">관심 고객사</span>
                  </div>
                  <span className="chip">{draft.favoriteCustomers.length}개 선택</span>
                </div>
                <input
                  className="input sm"
                  style={{ marginBottom: 8 }}
                  value={favFilter}
                  onChange={(e) => setFavFilter(e.target.value)}
                  placeholder="고객사 필터 검색..."
                />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, maxHeight: 112, overflow: 'auto' }}>
                  {filteredCusts.map((c) => {
                    const active = draft.favoriteCustomers.includes(c.name);
                    return (
                      <button
                        key={c.name}
                        type="button"
                        className={`btn xs ${active ? 'primary' : ''}`}
                        onClick={() => toggleFav(c.name)}
                      >
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <form className="card" onSubmit={handleChangePassword}>
              <div className="block-header">
                <div className="block-title-group">
                  <span className="block-title">내 비밀번호 변경 ({user?.username})</span>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: 8, alignItems: 'end' }}>
                <div>
                  <label className="field-label">현재 비밀번호</label>
                  <input type="password" className="input" value={curPw} onChange={(e) => setCurPw(e.target.value)} />
                </div>
                <div>
                  <label className="field-label">새 비밀번호</label>
                  <input type="password" className="input" value={newPw} onChange={(e) => setNewPw(e.target.value)} />
                </div>
                <div>
                  <label className="field-label">비밀번호 확인</label>
                  <input type="password" className="input" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} />
                </div>
                <button type="submit" className="btn primary">
                  <KeyRound size={13} />
                  변경
                </button>
              </div>
            </form>
          )}
        </div>

        <div className="modal-footer" style={{ justifyContent: 'flex-end' }}>
          <div style={{ display: 'flex', gap: 8 }}>
            {tab !== 'password' && (
              <button className="btn primary" onClick={handleSavePrefs}>
                개인 설정 저장
              </button>
            )}
            <button className="btn" onClick={onClose}>
              닫기
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

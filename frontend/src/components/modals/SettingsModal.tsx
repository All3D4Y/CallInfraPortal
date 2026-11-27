import React, { useState } from 'react';
import { Check, KeyRound, Layout, Palette, Sliders, X } from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { PORTAL_THEMES, useTheme } from '../../context/ThemeContext';
import { useToast } from '../Toast';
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
  const { themeId, setThemeId } = useTheme();
  const { notify } = useToast();

  const [tab, setTab] = useState<'general' | 'personal-rules' | 'password'>('general');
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
      <div className="modal-card" style={{ width: 720, maxHeight: '88vh' }} onClick={(e) => e.stopPropagation()}>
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
          <div className="segmented">
            <button
              className={`segmented-btn ${tab === 'general' ? 'active' : ''}`}
              onClick={() => setTab('general')}
            >
              <Layout size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              시작화면 · 테마
            </button>
            <button
              className={`segmented-btn ${tab === 'personal-rules' ? 'active' : ''}`}
              onClick={() => setTab('personal-rules')}
            >
              <Sliders size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              정합성 · 미사용 자원 기준
            </button>
            <button
              className={`segmented-btn ${tab === 'password' ? 'active' : ''}`}
              onClick={() => setTab('password')}
            >
              <KeyRound size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              비밀번호 변경
            </button>
          </div>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {tab === 'general' ? (
            <>
              <div className="card">
                <div className="block-header">
                  <div className="block-title-group">
                    <span className="block-accent" />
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
                <div className="block-header">
                  <div className="block-title-group">
                    <Palette size={14} />
                    <span className="block-title">UI 테마 ({PORTAL_THEMES.length}종 · 클릭 즉시 미리보기)</span>
                  </div>
                  <span className="chip">{themeId}</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
                  {PORTAL_THEMES.map((t) => {
                    const active = t.id === themeId;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setThemeId(t.id)}
                        className="btn"
                        style={{
                          height: 38,
                          justifyContent: 'space-between',
                          padding: '0 12px',
                          borderColor: active ? 'var(--primary)' : 'var(--border)',
                          background: active ? 'var(--chip-bg)' : 'var(--surface-alt)',
                          color: active ? 'var(--chip-fg)' : 'var(--text)',
                        }}
                      >
                        <span>{t.label}</span>
                        <span className={`pill ${t.isDark ? '' : 'ok'}`}>
                          {active && <Check size={12} />}
                          {t.isDark ? 'Dark' : 'Light'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          ) : tab === 'personal-rules' ? (
            <>
              <div className="card">
                <div className="block-header">
                  <div className="block-title-group">
                    <span className="block-accent" />
                    <span className="block-title">내 관심 고객사 · 센터 필터</span>
                    <span className="pill ok">계정별 PostgreSQL DB 동기화</span>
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
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, maxHeight: 150, overflow: 'auto' }}>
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

              <div className="card">
                <div className="block-header">
                  <span className="block-title">정합성 감사 · 미사용 자원 스캔 개인 기준</span>
                </div>
                <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 12, fontSize: 12 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={draft.auditOnlyFavorites}
                      onChange={(e) => setDraft((p) => ({ ...p, auditOnlyFavorites: e.target.checked }))}
                    />
                    정합성 감사 시 관심 고객사만 우선 표시
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={draft.auditSkipTestFolders}
                      onChange={(e) => setDraft((p) => ({ ...p, auditSkipTestFolders: e.target.checked }))}
                    />
                    테스트 폴더(__TEST__/FTEST) 정합성 제외
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={draft.auditCheckDnPlace}
                      onChange={(e) => setDraft((p) => ({ ...p, auditCheckDnPlace: e.target.checked }))}
                    />
                    DN ↔ Place 페어 검사
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={draft.auditCheckLoginAcd}
                      onChange={(e) => setDraft((p) => ({ ...p, auditCheckLoginAcd: e.target.checked }))}
                    />
                    Login ↔ ACD 검사
                  </label>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                  <div>
                    <label className="field-label">Entity 시작</label>
                    <input
                      className="input sm mono"
                      value={draft.emptyEntityMin}
                      onChange={(e) => setDraft((p) => ({ ...p, emptyEntityMin: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="field-label">Entity 종료</label>
                    <input
                      className="input sm mono"
                      value={draft.emptyEntityMax}
                      onChange={(e) => setDraft((p) => ({ ...p, emptyEntityMax: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="field-label">6XX 시작</label>
                    <input
                      className="input sm mono"
                      value={draft.empty6xxMin}
                      onChange={(e) => setDraft((p) => ({ ...p, empty6xxMin: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="field-label">6XX 종료</label>
                    <input
                      className="input sm mono"
                      value={draft.empty6xxMax}
                      onChange={(e) => setDraft((p) => ({ ...p, empty6xxMax: e.target.value }))}
                    />
                  </div>
                </div>
              </div>

              <div className="card">
                <div className="block-header">
                  <div className="block-title-group">
                    <span className="block-accent" />
                    <span className="block-title">미사용 자원 외부 DB 연동 기준 (연동 틀)</span>
                    <span className="pill warn">녹취 DB · AP DB 추후 연결</span>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 12 }}>
                  <div style={{ padding: 10, borderRadius: 6, border: '1px solid var(--border)', background: 'var(--surface-alt)' }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, cursor: 'pointer', marginBottom: 6 }}>
                      <input
                        type="checkbox"
                        checked={draft.emptyRecDbEnabled}
                        onChange={(e) => setDraft((p) => ({ ...p, emptyRecDbEnabled: e.target.checked }))}
                      />
                      녹취 DB 교차 검증 대상 포함
                    </label>
                    <input
                      className="input sm mono"
                      value={draft.recDbProfile}
                      onChange={(e) => setDraft((p) => ({ ...p, recDbProfile: e.target.value }))}
                      placeholder="연동 프로파일 예: REC-DB-MAIN (연결 후 활성)"
                    />
                  </div>
                  <div style={{ padding: 10, borderRadius: 6, border: '1px solid var(--border)', background: 'var(--surface-alt)' }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, cursor: 'pointer', marginBottom: 6 }}>
                      <input
                        type="checkbox"
                        checked={draft.emptyApDbEnabled}
                        onChange={(e) => setDraft((p) => ({ ...p, emptyApDbEnabled: e.target.checked }))}
                      />
                      AP DB 교차 검증 대상 포함
                    </label>
                    <input
                      className="input sm mono"
                      value={draft.apDbProfile}
                      onChange={(e) => setDraft((p) => ({ ...p, apDbProfile: e.target.value }))}
                      placeholder="연동 프로파일 예: AP-DB-MAIN (연결 후 활성)"
                    />
                  </div>
                </div>
              </div>
            </>
          ) : (
            <form className="card" onSubmit={handleChangePassword}>
              <div className="block-header">
                <div className="block-title-group">
                  <span className="block-accent" />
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

        <div className="modal-footer">
          <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
            개인 설정은 현재 계정에 바인딩됩니다. (서버 시스템 설정은 관리자 전용 메뉴로 분리됨)
          </span>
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

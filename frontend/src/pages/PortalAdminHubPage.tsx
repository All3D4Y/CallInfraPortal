import React, { useEffect, useState } from 'react';
import { ArrowRight, BarChart3, Clock, Globe, Lock, ServerCog, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AdminInfraPage } from './AdminInfraPage';
import { ApAdminPage } from './ApAdminPage';
import { SessionSecurityPage } from './SessionSecurityPage';
import { UnusedResourceSettingsPage } from './UnusedResourceSettingsPage';
import { UsageAnalyticsPage } from './UsageAnalyticsPage';

export type PortalAdminSection =
  | 'hub'
  | 'infra'
  | 'ap-admin'
  | 'unused-settings'
  | 'session-security'
  | 'usage-analytics';

interface Props {
  entryNonce?: number;
  initialSection?: PortalAdminSection;
}

export const PortalAdminHubPage: React.FC<Props> = ({ entryNonce = 0, initialSection = 'hub' }) => {
  const { user } = useAuth();
  const [section, setSection] = useState<PortalAdminSection>(initialSection);

  useEffect(() => {
    setSection(initialSection);
  }, [entryNonce, initialSection]);

  if (user?.role !== 'ADMIN') {
    return (
      <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>
        <Lock size={28} style={{ marginBottom: 8 }} />
        <div>관리자(ADMIN) 전용 페이지입니다.</div>
      </div>
    );
  }

  if (section === 'infra') {
    return (
      <AdminInfraPage
        onBack={() => setSection('hub')}
        onOpenApAdmin={() => setSection('ap-admin')}
      />
    );
  }

  if (section === 'ap-admin') {
    return <ApAdminPage onBack={() => setSection('hub')} />;
  }

  if (section === 'unused-settings') {
    return <UnusedResourceSettingsPage onBack={() => setSection('hub')} />;
  }

  if (section === 'session-security') {
    return <SessionSecurityPage onBack={() => setSection('hub')} />;
  }

  if (section === 'usage-analytics') {
    return <UsageAnalyticsPage onBack={() => setSection('hub')} />;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div className="sub-header">
        <div className="block-title-group">
          <span className="block-title">포탈 관리</span>
          <span className="chip">ADMIN 전용</span>
        </div>
      </div>

      <div className="ccp-entry-screen">
        <div className="ccp-entry-actions" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', maxWidth: 840 }}>
          <button
            type="button"
            className="ccp-entry-btn is-detail"
            onClick={() => setSection('infra')}
          >
            <div className="ccp-entry-icon">
              <ServerCog size={36} strokeWidth={1.9} />
            </div>
            <div className="ccp-entry-copy">
              <span className="ccp-entry-label">연결 관리</span>
              <span className="ccp-entry-sub">Config · Stat · OXE · 녹취 · STT</span>
            </div>
            <span className="ccp-entry-pill">
              <span>열기</span>
              <ArrowRight size={13} />
            </span>
          </button>

          <button
            type="button"
            className="ccp-entry-btn is-detail"
            onClick={() => setSection('ap-admin')}
          >
            <div className="ccp-entry-icon">
              <Globe size={36} strokeWidth={1.9} />
            </div>
            <div className="ccp-entry-copy">
              <span className="ccp-entry-label">업무 AP 관리</span>
              <span className="ccp-entry-sub">AP 등록 · 다중 센터 매핑 · 인증 관리</span>
            </div>
            <span className="ccp-entry-pill">
              <span>열기</span>
              <ArrowRight size={13} />
            </span>
          </button>

          <button
            type="button"
            className="ccp-entry-btn is-widget"
            onClick={() => setSection('unused-settings')}
          >
            <div className="ccp-entry-icon">
              <Clock size={36} strokeWidth={1.9} />
            </div>
            <div className="ccp-entry-copy">
              <span className="ccp-entry-label">미사용 자원 설정</span>
              <span className="ccp-entry-sub">상태 구간 · 색상 · 수집 주기 관리</span>
            </div>
            <span className="ccp-entry-pill">
              <span>설정 열기</span>
              <ArrowRight size={13} />
            </span>
          </button>

          <button
            type="button"
            className="ccp-entry-btn is-widget"
            onClick={() => setSection('session-security')}
          >
            <div className="ccp-entry-icon">
              <ShieldCheck size={36} strokeWidth={1.9} />
            </div>
            <div className="ccp-entry-copy">
              <span className="ccp-entry-label">세션 · 보안 설정</span>
              <span className="ccp-entry-sub">자동 로그아웃 · 접근 허용 대역</span>
            </div>
            <span className="ccp-entry-pill">
              <span>설정 열기</span>
              <ArrowRight size={13} />
            </span>
          </button>

          <button
            type="button"
            className="ccp-entry-btn is-detail"
            onClick={() => setSection('usage-analytics')}
          >
            <div className="ccp-entry-icon">
              <BarChart3 size={36} strokeWidth={1.9} />
            </div>
            <div className="ccp-entry-copy">
              <span className="ccp-entry-label">활용 통계</span>
              <span className="ccp-entry-sub">CCP 가동시간 · 채택률 · 성과 리포트</span>
            </div>
            <span className="ccp-entry-pill">
              <span>열기</span>
              <ArrowRight size={13} />
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

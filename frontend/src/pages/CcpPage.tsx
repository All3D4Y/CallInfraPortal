import React, { useState } from 'react';
import {
  Activity,
  ExternalLink,
  Grid,
  LayoutTemplate,
  Pin,
  PhoneCall,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { useToast } from '../components/Toast';
import { UserPreferences } from '../utils/userPrefs';

interface Props {
  prefs: UserPreferences;
  onSavePrefs: (next: UserPreferences) => void;
}

export const CcpPage: React.FC<Props> = ({ prefs, onSavePrefs }) => {
  const { notify } = useToast();
  const [editLayout, setEditLayout] = useState(false);

  const preset = prefs.ccpLayoutPreset;
  const widgets = prefs.ccpWidgets;

  const setPreset = (p: UserPreferences['ccpLayoutPreset']) => {
    onSavePrefs({ ...prefs, ccpLayoutPreset: p });
  };

  const toggleWidget = (key: keyof UserPreferences['ccpWidgets']) => {
    onSavePrefs({
      ...prefs,
      ccpWidgets: { ...widgets, [key]: !widgets[key] },
    });
  };

  const openFloatingMiniWidget = async () => {
    const htmlBody = `
      <div style="font-family:'Malgun Gothic',sans-serif;background:#0F1117;color:#E6EDF3;padding:12px;height:100vh;box-sizing:border-box;display:flex;flex-direction:column;gap:8px;">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #2D3343;padding-bottom:6px;">
          <strong style="font-size:13px;color:#3B82F6;">CCP 미니 모니터 (항상 위)</strong>
          <span style="font-size:10px;background:#1E293B;color:#93C5FD;padding:2px 6px;border-radius:99px;">미리보기</span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
          ${widgets.queues ? '<div style="background:#171A23;border:1px solid #2D3343;border-radius:6px;padding:8px;"><div style="font-size:10px;color:#94A3B8;">대기호</div><div style="font-size:18px;font-weight:800;color:#6EE7B7;">--</div></div>' : ''}
          ${widgets.agents ? '<div style="background:#171A23;border:1px solid #2D3343;border-radius:6px;padding:8px;"><div style="font-size:10px;color:#94A3B8;">대기 상담원</div><div style="font-size:18px;font-weight:800;color:#93C5FD;">--</div></div>' : ''}
          ${widgets.calls ? '<div style="background:#171A23;border:1px solid #2D3343;border-radius:6px;padding:8px;"><div style="font-size:10px;color:#94A3B8;">금일 응대</div><div style="font-size:18px;font-weight:800;">--</div></div>' : ''}
          ${widgets.sla ? '<div style="background:#171A23;border:1px solid #2D3343;border-radius:6px;padding:8px;"><div style="font-size:10px;color:#94A3B8;">SLA (%)</div><div style="font-size:18px;font-weight:800;color:#FCD34D;">--</div></div>' : ''}
        </div>
        <div style="font-size:11px;color:#94A3B8;margin-top:auto;">
          CCPulse+ 이식 완료 시 실시간 Stat Server 수치가 표시됩니다.
        </div>
      </div>
    `;

    const dpip = (window as any).documentPictureInPicture;
    if (dpip && typeof dpip.requestWindow === 'function') {
      try {
        const pipWin: Window = await dpip.requestWindow({ width: 340, height: 260 });
        pipWin.document.body.style.margin = '0';
        pipWin.document.body.innerHTML = htmlBody;
        notify('항상 위(Always-on-Top) 미니 위젯 창이 열렸습니다.', 'ok');
        return;
      } catch {
        // Fallback below if user blocked or browser denied
      }
    }

    const pop = window.open('', 'call_infra_ccp_widget', 'popup=yes,width=360,height=280,resizable=yes');
    if (pop) {
      pop.document.title = 'Call Infra CCP 미니 위젯';
      pop.document.body.style.margin = '0';
      pop.document.body.innerHTML = htmlBody;
      notify('팝업 미니 위젯 창이 열렸습니다. (항상 위 창은 Chrome HTTPS Document PiP 지원 시 자동 적용)', 'info');
    } else {
      notify('브라우저 팝업 차단을 해제한 후 다시 시도하세요.', 'warn');
    }
  };

  const gridTemplateColumns =
    preset === 'stack-1' ? '1fr' : preset === 'dense-3' ? 'repeat(3, 1fr)' : 'repeat(2, 1fr)';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div className="sub-header">
        <div className="block-title-group">
          <span className="block-accent oxe" />
          <span className="block-title">실시간 CCP 모니터링</span>
          <span className="pill warn">CCPulse+ 기능 이식 예정 자리</span>
          <span className="block-subtitle">
            센터장용 개인 맞춤 위젯 배치 및 항상 위 플로팅 미니 창 지원
          </span>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            className={`btn sm ${editLayout ? 'primary' : ''}`}
            onClick={() => setEditLayout((v) => !v)}
          >
            <SlidersHorizontal size={12} /> {editLayout ? '레이아웃 편집 완료' : '위젯 레이아웃 조절'}
          </button>
          <button className="btn sm oxe" onClick={openFloatingMiniWidget}>
            <Pin size={12} /> 항상 위 미니 위젯 띄우기
          </button>
        </div>
      </div>

      <div style={{ flex: 1, overflow: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {editLayout && (
          <div
            className="card"
            style={{
              borderColor: 'var(--oxe)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 700, fontSize: 12 }}>배치 형태:</span>
              <div className="segmented">
                <button className={`segmented-btn ${preset === 'grid-2x2' ? 'active' : ''}`} onClick={() => setPreset('grid-2x2')}>
                  <Grid size={11} /> 2×2 표준
                </button>
                <button className={`segmented-btn ${preset === 'dense-3' ? 'active' : ''}`} onClick={() => setPreset('dense-3')}>
                  <LayoutTemplate size={11} /> 3열 밀집
                </button>
                <button className={`segmented-btn ${preset === 'stack-1' ? 'active' : ''}`} onClick={() => setPreset('stack-1')}>
                  1열 세로(구석 배치용)
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 12 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                <input type="checkbox" checked={widgets.queues} onChange={() => toggleWidget('queues')} /> 큐 현황
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                <input type="checkbox" checked={widgets.agents} onChange={() => toggleWidget('agents')} /> 상담원 상태
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                <input type="checkbox" checked={widgets.calls} onChange={() => toggleWidget('calls')} /> 응대 · 포기콜
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                <input type="checkbox" checked={widgets.sla} onChange={() => toggleWidget('sla')} /> SLA · 경보
              </label>
            </div>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns, gap: 12 }}>
          {widgets.queues && (
            <div className="card" style={{ minHeight: 190 }}>
              <div className="block-header">
                <div className="block-title-group">
                  <PhoneCall size={15} style={{ color: 'var(--primary)' }} />
                  <span className="block-title">큐 / VQueue 실시간 대기 현황</span>
                </div>
                <span className="chip">위젯 1</span>
              </div>
              <div style={{ color: 'var(--muted)', fontSize: 12, paddingTop: 12 }}>
                C:\GCTI\CCPulse+ 이식 시 선택 센터의 큐별 대기호·최장대기시간 테이블이 표시될 영역입니다.
              </div>
            </div>
          )}

          {widgets.agents && (
            <div className="card" style={{ minHeight: 190 }}>
              <div className="block-header">
                <div className="block-title-group">
                  <Users size={15} style={{ color: 'var(--oxe)' }} />
                  <span className="block-title">상담원 상태 (Ready · Call · ACW · Aux)</span>
                </div>
                <span className="chip">위젯 2</span>
              </div>
              <div style={{ color: 'var(--muted)', fontSize: 12, paddingTop: 12 }}>
                상담원 그룹 / 스킬별 현재 인원 및 이석 상태 모니터링 영역입니다.
              </div>
            </div>
          )}

          {widgets.calls && (
            <div className="card" style={{ minHeight: 190 }}>
              <div className="block-header">
                <div className="block-title-group">
                  <Activity size={15} />
                  <span className="block-title">금일 인입 · 응대율 · 포기콜 지표</span>
                </div>
                <span className="chip">위젯 3</span>
              </div>
              <div style={{ color: 'var(--muted)', fontSize: 12, paddingTop: 12 }}>
                센터별 누적 인입/응대/포기 지표 및 전광판 KPI 카드 영역입니다.
              </div>
            </div>
          )}

          {widgets.sla && (
            <div className="card" style={{ minHeight: 190 }}>
              <div className="block-header">
                <div className="block-title-group">
                  <ExternalLink size={15} />
                  <span className="block-title">서비스 레벨(SLA) & 임계치 경보</span>
                </div>
                <span className="chip">위젯 4</span>
              </div>
              <div style={{ color: 'var(--muted)', fontSize: 12, paddingTop: 12 }}>
                대기호/대기시간 임계치 초과 알림 및 미니 창 고정 위젯과 연동될 영역입니다.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

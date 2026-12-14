import React, { useEffect, useState } from 'react';
import { api, subscribeCcpStream } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { CcpCenterDetailDto, CcpSummaryResponse } from '../types/portal';
import {
  loadUserPrefs,
  mergeUserPrefs,
  saveUserPrefs,
  UserPreferences,
} from '../utils/userPrefs';
import { CcpDetachedWidgetView } from '../components/ccp/CcpDetachedWidgetView';
import { trackUsageEvent, useUsageHeartbeat } from '../utils/usageTracker';

export const CcpStandaloneWidgetPage: React.FC = () => {
  const { user, setCcpExemptSource } = useAuth();
  const { notify } = useToast();

  const [prefs, setPrefs] = useState<UserPreferences>(() => loadUserPrefs(user?.username));
  const [summary, setSummary] = useState<CcpSummaryResponse | null>(null);
  const [centerDetail, setCenterDetail] = useState<CcpCenterDetailDto | null>(null);
  const [streamConnected, setStreamConnected] = useState(false);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  const isRestrictedUser = Boolean(user?.centerScoped || user?.restrictToAssigned);

  const [selectedCenter, setSelectedCenter] = useState<string>(() => {
    const paramCenter = new URLSearchParams(window.location.search).get('center') || '';
    if (isRestrictedUser) {
      return user?.assignedCustomers?.[0] || '';
    }
    return paramCenter || '';
  });

  useEffect(() => {
    setCcpExemptSource('ccp-widget', true);
    trackUsageEvent({
      category: 'CCP',
      eventType: 'CCP_LAUNCH_WIDGET',
      customerName: selectedCenter,
      dedupeMs: 10_000,
    });
    return () => setCcpExemptSource('ccp-widget', false);
  }, [setCcpExemptSource]);

  useUsageHeartbeat({
    active: true,
    mode: 'CCP_WIDGET',
    customerName: selectedCenter,
    streamOk: streamConnected,
    requireVisible: false,
  });

  useEffect(() => {
    document.title = `실시간 모니터링 - ${selectedCenter || '전체 센터'}`;
  }, [selectedCenter]);

  useEffect(() => {
    const id = window.setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    api
      .getMyPreferences()
      .then((remote) => {
        if (remote && Object.keys(remote).length > 0) {
          const merged = mergeUserPrefs(remote);
          setPrefs(merged);
          saveUserPrefs(user?.username, merged);
        }
      })
      .catch(() => {});

    const onStorage = (ev: StorageEvent) => {
      if (ev.key && ev.key.startsWith('call_infra_user_prefs_') && ev.newValue) {
        try {
          setPrefs(mergeUserPrefs(JSON.parse(ev.newValue)));
        } catch {}
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [user?.username]);

  useEffect(() => {
    if (!summary) return;
    if (summary.restrictedToAssigned) {
      if (summary.centers.length > 0) {
        if (!selectedCenter || !summary.centers.some((c) => c.customerName === selectedCenter)) {
          setSelectedCenter(summary.centers[0].customerName);
        }
      } else if (selectedCenter) {
        setSelectedCenter('');
      }
    }
  }, [summary, selectedCenter]);

  useEffect(() => {
    const stop = subscribeCcpStream(
      selectedCenter,
      (ev) => {
        if (ev.summary) setSummary(ev.summary);
        if (selectedCenter && ev.centerDetail) {
          setCenterDetail(ev.centerDetail);
        } else if (!selectedCenter) {
          setCenterDetail(null);
        }
      },
      (active, err) => {
        setStreamConnected(active);
        if (!active && err && err !== '인증 만료') {
          trackUsageEvent({
            category: 'STREAM',
            eventType: 'CCP_STREAM_ERROR',
            customerName: selectedCenter,
            dedupeMs: 30_000,
          });
        }
      }
    );
    return stop;
  }, [selectedCenter]);

  const handleSavePrefs = (next: UserPreferences) => {
    setPrefs(next);
    saveUserPrefs(user?.username, next);
    api
      .saveMyPreferences(next as unknown as Record<string, unknown>)
      .catch((e) => notify(`DB 설정 동기화 실패: ${e.message}`, 'warn'));
  };

  const handleSelectCenter = (cname: string) => {
    setSelectedCenter(cname);
    if (!cname) setCenterDetail(null);
    handleSavePrefs({ ...prefs, ccpSelectedCustomer: cname });
    trackUsageEvent({
      category: 'CCP',
      eventType: 'CCP_SWITCH_CENTER',
      customerName: cname,
    });
  };

  const warnWaitCount = prefs.ccpWarnWaiting || summary?.thresholds?.warnWaitingCalls || 3;
  const warnWaitSec = prefs.ccpWarnWaitSec || summary?.thresholds?.warnMaxWaitSeconds || 30;
  const warnSla = prefs.ccpWarnSla || summary?.thresholds?.warnSlaPercent || 85;

  return (
    <CcpDetachedWidgetView
      isPip={false}
      prefs={prefs}
      summary={summary}
      centerDetail={centerDetail}
      selectedCenter={selectedCenter}
      streamConnected={streamConnected}
      nowSec={nowSec}
      warnWaitCount={warnWaitCount}
      warnWaitSec={warnWaitSec}
      warnSla={warnSla}
      onSelectCenter={handleSelectCenter}
      onSavePrefs={handleSavePrefs}
    />
  );
};

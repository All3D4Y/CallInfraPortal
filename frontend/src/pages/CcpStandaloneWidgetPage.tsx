import React, { useCallback, useEffect, useState } from 'react';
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

export const CcpStandaloneWidgetPage: React.FC = () => {
  const { user } = useAuth();
  const { notify } = useToast();

  const [prefs, setPrefs] = useState<UserPreferences>(() => loadUserPrefs(user?.username));
  const [summary, setSummary] = useState<CcpSummaryResponse | null>(null);
  const [centerDetail, setCenterDetail] = useState<CcpCenterDetailDto | null>(null);
  const [streamConnected, setStreamConnected] = useState(false);
  const [streamError, setStreamError] = useState('');
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  const [selectedCenter, setSelectedCenter] = useState<string>(() => {
    const paramCenter = new URLSearchParams(window.location.search).get('center') || '';
    if (user?.restrictToAssigned && user?.assignedCustomers?.length) {
      return user.assignedCustomers[0];
    }
    return paramCenter || loadUserPrefs(user?.username).ccpSelectedCustomer || user?.assignedCustomers?.[0] || '';
  });

  useEffect(() => {
    document.title = `CCP 위젯 - ${selectedCenter || '전체 센터'}`;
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
    if (summary?.restrictedToAssigned && summary.centers.length > 0) {
      if (!selectedCenter || !summary.centers.some((c) => c.customerName === selectedCenter)) {
        setSelectedCenter(summary.centers[0].customerName);
      }
    }
  }, [summary, selectedCenter]);

  const reloadOnce = useCallback(async () => {
    try {
      const s = await api.getCcpSummary();
      setSummary(s);
      if (selectedCenter) {
        const d = await api.getCcpCenterDetail(selectedCenter);
        setCenterDetail(d);
      } else {
        setCenterDetail(null);
      }
    } catch (e: any) {
      notify(e.message, 'err');
    }
  }, [selectedCenter, notify]);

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
        setStreamError(err || '');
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
      streamError={streamError}
      nowSec={nowSec}
      warnWaitCount={warnWaitCount}
      warnWaitSec={warnWaitSec}
      warnSla={warnSla}
      onSelectCenter={handleSelectCenter}
      onSavePrefs={handleSavePrefs}
      onReloadOnce={reloadOnce}
    />
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Loader2,
  Square,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { BgTaskItem, BgTaskJob, useBackgroundTasks } from '../context/BackgroundTaskContext';

function countJobStats(job: BgTaskJob) {
  let done = 0;
  let success = 0;
  let skipped = 0;
  let failed = 0;
  let cancelled = 0;
  for (const it of job.items) {
    if (it.status === 'success') {
      success++;
      done++;
    } else if (it.status === 'skipped') {
      skipped++;
      done++;
    } else if (it.status === 'failed') {
      failed++;
      done++;
    } else if (it.status === 'cancelled') {
      cancelled++;
      done++;
    }
  }
  const total = job.items.length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 100;
  return { done, total, success, skipped, failed, cancelled, pct };
}

function itemBadgeMeta(item: BgTaskItem): { cls: string; text: string } {
  switch (item.status) {
    case 'running':
      return { cls: 'info', text: '진행 중' };
    case 'success':
      return { cls: 'ok', text: item.resultLabel || '완료' };
    case 'skipped':
      return { cls: 'warn', text: item.resultLabel || '건너뜀' };
    case 'failed':
      return { cls: 'err', text: item.resultLabel || '실패' };
    case 'cancelled':
      return { cls: 'neutral', text: item.resultLabel || '중단됨' };
    default:
      return { cls: 'neutral', text: '대기' };
  }
}

export const BackgroundTaskDock: React.FC = () => {
  const { jobs, hasActiveJobs, cancelTask, dismissTask, clearFinishedTasks } = useBackgroundTasks();
  const [expanded, setExpanded] = useState(false);
  const [openJobIds, setOpenJobIds] = useState<Set<string>>(new Set());

  const activeJob = useMemo(
    () => jobs.find((j) => j.status === 'running') || jobs.find((j) => j.status === 'queued') || null,
    [jobs]
  );

  // Auto-open the newest/active job inside the expanded drawer
  useEffect(() => {
    const focusId = activeJob?.id || jobs[0]?.id;
    if (!focusId) return;
    setOpenJobIds((prev) => {
      if (prev.has(focusId)) return prev;
      const next = new Set(prev);
      next.add(focusId);
      return next;
    });
  }, [activeJob?.id, jobs]);

  if (jobs.length === 0) return null;

  const activeJobs = jobs.filter((j) => j.status === 'running' || j.status === 'queued');
  const finishedJobs = jobs.filter((j) => j.status !== 'running' && j.status !== 'queued');

  const primaryJob = activeJob || jobs[0];
  const overallTotals = (activeJobs.length > 0 ? activeJobs : [primaryJob]).reduce(
    (acc, j) => {
      const s = countJobStats(j);
      acc.done += s.done;
      acc.total += s.total;
      acc.success += s.success;
      acc.skipped += s.skipped;
      acc.failed += s.failed;
      return acc;
    },
    { done: 0, total: 0, success: 0, skipped: 0, failed: 0 }
  );
  const overallPct =
    overallTotals.total > 0 ? Math.round((overallTotals.done / overallTotals.total) * 100) : 100;

  const runningItem =
    activeJob?.items.find((it) => it.id === activeJob.activeItemId || it.status === 'running') ||
    activeJob?.items.find((it) => it.status === 'pending') ||
    null;

  const currentLine = activeJob
    ? runningItem
      ? `${activeJob.activePrefix} ${runningItem.label} ${activeJob.activeVerb}`
      : `${activeJob.title} 대기 중...`
    : `${primaryJob.title} · 성공 ${overallTotals.success}${overallTotals.skipped > 0 ? ` · 건너뜀 ${overallTotals.skipped}` : ''}${overallTotals.failed > 0 ? ` · 실패 ${overallTotals.failed}` : ''}`;

  const barTone = hasActiveJobs
    ? 'is-running'
    : overallTotals.failed > 0 && overallTotals.success === 0
      ? 'is-err'
      : overallTotals.failed > 0
        ? 'is-warn'
        : 'is-ok';

  const toggleJobOpen = (jobId: string) => {
    setOpenJobIds((prev) => {
      const next = new Set(prev);
      if (next.has(jobId)) next.delete(jobId);
      else next.add(jobId);
      return next;
    });
  };

  return (
    <div className={`bg-task-dock${expanded ? ' is-expanded' : ''}`}>
      {expanded && (
        <div className="bg-task-panel">
          <div className="bg-task-panel-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <span style={{ fontWeight: 700, fontSize: 13 }}>백그라운드 작업</span>
              <span className="chip mono">
                {activeJobs.length > 0 ? `진행 ${activeJobs.length} / 전체 ${jobs.length}` : `${jobs.length}건`}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              {finishedJobs.length > 0 && (
                <button
                  type="button"
                  className="btn xs"
                  onClick={clearFinishedTasks}
                >
                  <Trash2 size={11} /> 완료 정리
                </button>
              )}
              <button
                type="button"
                className="btn xs"
                onClick={() => setExpanded(false)}
                aria-label="접기"
              >
                <ChevronDown size={13} />
              </button>
            </div>
          </div>

          <div className="bg-task-panel-body">
            {jobs.map((job) => {
              const st = countJobStats(job);
              const isJobOpen = openJobIds.has(job.id);
              const isJobActive = job.status === 'running' || job.status === 'queued';
              const jobTone = isJobActive
                ? 'is-running'
                : job.status === 'failed'
                  ? 'is-err'
                  : job.status === 'partial' || job.status === 'cancelled'
                    ? 'is-warn'
                    : 'is-ok';

              return (
                <div key={job.id} className="bg-task-job-card">
                  <div className="bg-task-job-head">
                    <button
                      type="button"
                      className="bg-task-job-toggle"
                      onClick={() => toggleJobOpen(job.id)}
                    >
                      {isJobOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                      {isJobActive ? (
                        <Loader2 size={13} className="spin" style={{ color: 'var(--primary)', flexShrink: 0 }} />
                      ) : job.status === 'done' ? (
                        <CheckCircle2 size={13} style={{ color: 'var(--ok)', flexShrink: 0 }} />
                      ) : job.status === 'failed' ? (
                        <XCircle size={13} style={{ color: 'var(--err)', flexShrink: 0 }} />
                      ) : (
                        <AlertTriangle size={13} style={{ color: 'var(--warn)', flexShrink: 0 }} />
                      )}
                      <span className="bg-task-job-title">{job.title}</span>
                    </button>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                      <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                        {st.done}/{st.total}
                      </span>
                      {isJobActive ? (
                        <button
                          type="button"
                          className="btn xs danger"
                          onClick={() => cancelTask(job.id)}
                          title="남은 항목 중단"
                        >
                          <Square size={10} /> 중단
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn xs"
                          onClick={() => dismissTask(job.id)}
                          aria-label="닫기"
                        >
                          <X size={11} />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="bg-task-job-meta">
                    <div className="bg-task-counts">
                      {st.success > 0 && <span className="pill ok">완료 {st.success}</span>}
                      {st.skipped > 0 && <span className="pill warn">건너뜀 {st.skipped}</span>}
                      {st.failed > 0 && <span className="pill err">실패 {st.failed}</span>}
                      {st.cancelled > 0 && <span className="pill neutral">중단 {st.cancelled}</span>}
                      {isJobActive && st.done === 0 && <span className="pill info">진행 중</span>}
                    </div>
                    <div className="bg-task-progress-track">
                      <div
                        className={`bg-task-progress-fill ${jobTone}`}
                        style={{ width: `${st.pct}%` }}
                      />
                    </div>
                  </div>

                  {isJobOpen && (
                    <div className="bg-task-items">
                      {job.items.map((item) => {
                        const badge = itemBadgeMeta(item);
                        return (
                          <div key={item.id} className={`bg-task-item-row is-${item.status}`}>
                            <div className="bg-task-item-main">
                              <div className="bg-task-item-label mono">
                                {item.status === 'running' && (
                                  <Loader2 size={11} className="spin" style={{ color: 'var(--primary)', flexShrink: 0 }} />
                                )}
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {item.label}
                                </span>
                                {item.subLabel && (
                                  <span style={{ fontSize: 10.5, color: 'var(--muted)', flexShrink: 0 }}>
                                    {item.subLabel}
                                  </span>
                                )}
                              </div>
                              <span className={`pill ${badge.cls}`} style={{ fontSize: 10.5, padding: '0 6px', flexShrink: 0 }}>
                                {badge.text}
                              </span>
                            </div>
                            {item.detail && item.status !== 'pending' && item.status !== 'running' && (
                              <div
                                className={`bg-task-item-detail${item.status === 'failed' ? ' is-err' : ''}`}
                              >
                                {item.detail}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div
        role="button"
        tabIndex={0}
        className="bg-task-summary-bar"
        onClick={() => setExpanded((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setExpanded((v) => !v);
          }
        }}
      >
        <div className="bg-task-summary-top">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
            {hasActiveJobs ? (
              <Loader2 size={15} className="spin" style={{ color: 'var(--primary)', flexShrink: 0 }} />
            ) : overallTotals.failed > 0 && overallTotals.success === 0 ? (
              <XCircle size={15} style={{ color: 'var(--err)', flexShrink: 0 }} />
            ) : overallTotals.failed > 0 ? (
              <AlertTriangle size={15} style={{ color: 'var(--warn)', flexShrink: 0 }} />
            ) : (
              <CheckCircle2 size={15} style={{ color: 'var(--ok)', flexShrink: 0 }} />
            )}
            <span style={{ fontWeight: 700, fontSize: 12.5, whiteSpace: 'nowrap' }}>
              {hasActiveJobs ? `진행 ${overallTotals.done} / ${overallTotals.total}` : '작업 완료'}
            </span>
            <span className="chip mono" style={{ fontSize: 11 }}>
              {overallPct}%
            </span>
            {activeJobs.length > 1 && (
              <span className="pill info" style={{ fontSize: 10.5, padding: '0 6px' }}>
                +{activeJobs.length - 1} 대기
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            {!hasActiveJobs && (
              <button
                type="button"
                className="btn xs"
                onClick={(e) => {
                  e.stopPropagation();
                  clearFinishedTasks();
                }}
                aria-label="작업 알림 닫기"
              >
                <X size={12} />
              </button>
            )}
            <span style={{ color: 'var(--muted)', display: 'inline-flex', alignItems: 'center' }}>
              {expanded ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
            </span>
          </div>
        </div>

        <div className="bg-task-summary-line" title={currentLine}>
          {currentLine}
        </div>

        <div className="bg-task-progress-track">
          <div
            className={`bg-task-progress-fill ${barTone}`}
            style={{ width: `${overallPct}%` }}
          />
        </div>
      </div>
    </div>
  );
};

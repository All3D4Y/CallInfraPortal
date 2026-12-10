import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';

export type BgTaskItemStatus = 'pending' | 'running' | 'success' | 'skipped' | 'failed' | 'cancelled';

export interface BgTaskItem {
  id: string;
  label: string;
  subLabel?: string;
  status: BgTaskItemStatus;
  resultLabel?: string;
  detail?: string;
}

export interface BgTaskItemOutcome {
  status: 'success' | 'skipped' | 'failed';
  resultLabel?: string;
  detail?: string;
}

export type BgTaskStatus = 'queued' | 'running' | 'done' | 'partial' | 'failed' | 'cancelled';

export interface BgTaskJob {
  id: string;
  category: string;
  title: string;
  activePrefix: string;
  activeVerb: string;
  status: BgTaskStatus;
  createdAt: number;
  finishedAt?: number;
  items: BgTaskItem[];
  activeItemId?: string;
}

export interface BgTaskCompletionSummary {
  successCount: number;
  skippedCount: number;
  failedCount: number;
  cancelledCount: number;
  totalCount: number;
}

export interface EnqueueTaskInput<T = unknown> {
  category: string;
  title: string;
  activePrefix: string;
  activeVerb: string;
  items: { id: string; label: string; subLabel?: string; payload: T }[];
  runItem: (payload: T) => Promise<BgTaskItemOutcome>;
  onComplete?: (summary: BgTaskCompletionSummary) => void;
}

interface InternalQueueEntry {
  jobId: string;
  category: string;
  items: { id: string; payload: unknown }[];
  runItem: (payload: any) => Promise<BgTaskItemOutcome>;
  onComplete?: (summary: BgTaskCompletionSummary) => void;
}

interface BackgroundTaskContextValue {
  jobs: BgTaskJob[];
  hasActiveJobs: boolean;
  enqueueTask: <T>(input: EnqueueTaskInput<T>) => string;
  cancelTask: (jobId: string) => void;
  dismissTask: (jobId: string) => void;
  clearFinishedTasks: () => void;
  subscribeCategoryDone: (category: string, listener: () => void) => () => void;
}

const BackgroundTaskContext = createContext<BackgroundTaskContextValue>({
  jobs: [],
  hasActiveJobs: false,
  enqueueTask: () => '',
  cancelTask: () => {},
  dismissTask: () => {},
  clearFinishedTasks: () => {},
  subscribeCategoryDone: () => () => {},
});

const MAX_RETAINED_JOBS = 12;

export const BackgroundTaskProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, setCcpExemptSource } = useAuth();
  const [jobs, setJobs] = useState<BgTaskJob[]>([]);

  const queueRef = useRef<InternalQueueEntry[]>([]);
  const processingRef = useRef(false);
  const cancelledIdsRef = useRef<Set<string>>(new Set());
  const categoryListenersRef = useRef<Map<string, Set<() => void>>>(new Map());

  const hasActiveJobs = useMemo(
    () => jobs.some((j) => j.status === 'running' || j.status === 'queued'),
    [jobs]
  );

  // Keep session alive while background bulk jobs are actively executing
  useEffect(() => {
    setCcpExemptSource('bg-task', hasActiveJobs);
    return () => setCcpExemptSource('bg-task', false);
  }, [hasActiveJobs, setCcpExemptSource]);

  // Reset queue cleanly on logout
  useEffect(() => {
    if (!user) {
      queueRef.current.forEach((e) => cancelledIdsRef.current.add(e.jobId));
      queueRef.current = [];
      setJobs([]);
    }
  }, [user]);

  const notifyCategoryDone = useCallback((category: string) => {
    const set = categoryListenersRef.current.get(category);
    if (!set) return;
    set.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore listener errors
      }
    });
  }, []);

  const processQueue = useCallback(async () => {
    if (processingRef.current) return;
    processingRef.current = true;
    try {
      while (queueRef.current.length > 0) {
        const entry = queueRef.current.shift()!;
        const { jobId, category, items, runItem, onComplete } = entry;

        if (cancelledIdsRef.current.has(jobId)) {
          setJobs((prev) =>
            prev.map((j) =>
              j.id !== jobId
                ? j
                : {
                    ...j,
                    status: 'cancelled',
                    activeItemId: undefined,
                    finishedAt: Date.now(),
                    items: j.items.map((it) =>
                      it.status === 'pending' ? { ...it, status: 'cancelled', resultLabel: '중단됨' } : it
                    ),
                  }
            )
          );
          continue;
        }

        setJobs((prev) =>
          prev.map((j) => (j.id === jobId ? { ...j, status: 'running' } : j))
        );

        let successCount = 0;
        let skippedCount = 0;
        let failedCount = 0;
        let cancelledCount = 0;

        for (let i = 0; i < items.length; i++) {
          const cur = items[i];
          if (cancelledIdsRef.current.has(jobId)) {
            cancelledCount += items.length - i;
            setJobs((prev) =>
              prev.map((j) =>
                j.id !== jobId
                  ? j
                  : {
                      ...j,
                      activeItemId: undefined,
                      items: j.items.map((it) =>
                        it.status === 'pending'
                          ? { ...it, status: 'cancelled', resultLabel: '중단됨' }
                          : it
                      ),
                    }
              )
            );
            break;
          }

          setJobs((prev) =>
            prev.map((j) =>
              j.id !== jobId
                ? j
                : {
                    ...j,
                    activeItemId: cur.id,
                    items: j.items.map((it) =>
                      it.id === cur.id ? { ...it, status: 'running' } : it
                    ),
                  }
            )
          );

          let outcome: BgTaskItemOutcome;
          try {
            outcome = await runItem(cur.payload);
          } catch (err: any) {
            outcome = {
              status: 'failed',
              resultLabel: '실패',
              detail: err?.message || '작업 실행 중 오류가 발생했습니다.',
            };
          }

          if (outcome.status === 'success') successCount++;
          else if (outcome.status === 'skipped') skippedCount++;
          else failedCount++;

          setJobs((prev) =>
            prev.map((j) =>
              j.id !== jobId
                ? j
                : {
                    ...j,
                    items: j.items.map((it) =>
                      it.id === cur.id
                        ? {
                            ...it,
                            status: outcome.status,
                            resultLabel: outcome.resultLabel,
                            detail: outcome.detail,
                          }
                        : it
                    ),
                  }
            )
          );
        }

        const wasCancelled = cancelledIdsRef.current.has(jobId);
        let finalStatus: BgTaskStatus = 'done';
        if (wasCancelled) {
          finalStatus = 'cancelled';
        } else if (failedCount > 0 && successCount === 0 && skippedCount === 0) {
          finalStatus = 'failed';
        } else if (failedCount > 0) {
          finalStatus = 'partial';
        }

        setJobs((prev) =>
          prev.map((j) =>
            j.id !== jobId
              ? j
              : {
                  ...j,
                  status: finalStatus,
                  activeItemId: undefined,
                  finishedAt: Date.now(),
                }
          )
        );

        const summary: BgTaskCompletionSummary = {
          successCount,
          skippedCount,
          failedCount,
          cancelledCount,
          totalCount: items.length,
        };
        try {
          onComplete?.(summary);
        } catch {
          // ignore callback errors
        }
        notifyCategoryDone(category);
      }
    } finally {
      processingRef.current = false;
    }
  }, [notifyCategoryDone]);

  const enqueueTask = useCallback(
    <T,>(input: EnqueueTaskInput<T>): string => {
      const jobId = `bg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const newJob: BgTaskJob = {
        id: jobId,
        category: input.category,
        title: input.title,
        activePrefix: input.activePrefix,
        activeVerb: input.activeVerb,
        status: 'queued',
        createdAt: Date.now(),
        items: input.items.map((it) => ({
          id: it.id,
          label: it.label,
          subLabel: it.subLabel,
          status: 'pending',
        })),
      };

      setJobs((prev) => {
        const next = [newJob, ...prev];
        if (next.length <= MAX_RETAINED_JOBS) return next;
        const active = next.filter((j) => j.status === 'running' || j.status === 'queued');
        const finished = next.filter((j) => j.status !== 'running' && j.status !== 'queued');
        return [...active, ...finished.slice(0, Math.max(1, MAX_RETAINED_JOBS - active.length))];
      });

      queueRef.current.push({
        jobId,
        category: input.category,
        items: input.items.map((it) => ({ id: it.id, payload: it.payload })),
        runItem: input.runItem,
        onComplete: input.onComplete,
      });

      void processQueue();
      return jobId;
    },
    [processQueue]
  );

  const cancelTask = useCallback((jobId: string) => {
    cancelledIdsRef.current.add(jobId);
    const inQueueIdx = queueRef.current.findIndex((e) => e.jobId === jobId);
    if (inQueueIdx >= 0) {
      queueRef.current.splice(inQueueIdx, 1);
      setJobs((prev) =>
        prev.map((j) =>
          j.id !== jobId
            ? j
            : {
                ...j,
                status: 'cancelled',
                activeItemId: undefined,
                finishedAt: Date.now(),
                items: j.items.map((it) =>
                  it.status === 'pending' ? { ...it, status: 'cancelled', resultLabel: '중단됨' } : it
                ),
              }
        )
      );
    }
  }, []);

  const dismissTask = useCallback((jobId: string) => {
    setJobs((prev) => prev.filter((j) => j.id !== jobId || j.status === 'running' || j.status === 'queued'));
  }, []);

  const clearFinishedTasks = useCallback(() => {
    setJobs((prev) => prev.filter((j) => j.status === 'running' || j.status === 'queued'));
  }, []);

  const subscribeCategoryDone = useCallback((category: string, listener: () => void) => {
    let set = categoryListenersRef.current.get(category);
    if (!set) {
      set = new Set();
      categoryListenersRef.current.set(category, set);
    }
    set.add(listener);
    return () => {
      const cur = categoryListenersRef.current.get(category);
      if (cur) {
        cur.delete(listener);
        if (cur.size === 0) categoryListenersRef.current.delete(category);
      }
    };
  }, []);

  return (
    <BackgroundTaskContext.Provider
      value={{
        jobs,
        hasActiveJobs,
        enqueueTask,
        cancelTask,
        dismissTask,
        clearFinishedTasks,
        subscribeCategoryDone,
      }}
    >
      {children}
    </BackgroundTaskContext.Provider>
  );
};

export const useBackgroundTasks = () => useContext(BackgroundTaskContext);

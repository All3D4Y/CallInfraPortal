import React from 'react';
import { ArrowRight } from 'lucide-react';
import { DiffEntryDto } from '../../types/portal';
import { orderFieldDiffsForDisplay } from '../../utils/snapshotDiffFormat';

interface Props {
  entry: DiffEntryDto;
}

export const SnapshotInlineDiffCard: React.FC<Props> = ({ entry }) => {
  const orderedDiffs = orderFieldDiffsForDisplay(entry.fieldDiffs || []);
  const folderChanged =
    entry.diffType === 'MODIFIED' &&
    Boolean(entry.beforeFolderPath || entry.afterFolderPath) &&
    entry.beforeFolderPath !== entry.afterFolderPath;

  return (
    <div className="snap-inline-card">
      <div className="snap-inline-meta">
        <span>
          객체 ID: <strong className="mono">{entry.identityKey}</strong>
        </span>
        <span>고객사: {entry.customerInferred || '-'}</span>
        {entry.diffType !== 'MODIFIED' && (entry.afterFolderPath || entry.beforeFolderPath) && (
          <span>
            경로: <span className="mono">{entry.diffType === 'ADDED' ? entry.afterFolderPath : entry.beforeFolderPath}</span>
          </span>
        )}
        {entry.diffType === 'MODIFIED' && !folderChanged && entry.afterFolderPath && (
          <span>
            경로: <span className="mono">{entry.afterFolderPath}</span>
          </span>
        )}
      </div>

      {folderChanged && (
        <div className="snap-path-change-box">
          <span className="snap-path-label">폴더 경로 변경</span>
          <span className="snap-val-old mono">{entry.beforeFolderPath || '(없음)'}</span>
          <ArrowRight size={13} style={{ flexShrink: 0, color: 'var(--muted)' }} />
          <span className="snap-val-new mono">{entry.afterFolderPath || '(없음)'}</span>
        </div>
      )}

      {orderedDiffs.length === 0 ? (
        <div style={{ color: 'var(--muted)', fontSize: 12, padding: '6px 2px' }}>
          {entry.summary || '세부 필드 차이 없음'}
        </div>
      ) : entry.diffType === 'MODIFIED' ? (
        <div className="snap-field-diff-table-wrap">
          <table className="data-table snap-field-diff-table">
            <thead>
              <tr>
                <th style={{ width: 175 }}>변경 항목</th>
                <th>이전 값 (Left)</th>
                <th style={{ width: 28, textAlign: 'center' }} />
                <th>변경 후 (Right)</th>
              </tr>
            </thead>
            <tbody>
              {orderedDiffs.map((item) => (
                <React.Fragment key={item.field}>
                  <tr>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 700, fontSize: 12 }}>{item.label}</span>
                        {item.isDerived && (
                          <span className="chip" style={{ fontSize: 9.5, padding: '0 5px' }} title="연관 객체 변경으로 자동 반영되는 읽기 전용 필드">
                            연관
                          </span>
                        )}
                      </div>
                      {item.label !== item.field && (
                        <div className="mono" style={{ fontSize: 10, color: 'var(--muted)' }}>
                          {item.field}
                        </div>
                      )}
                    </td>
                    <td>
                      <span className="snap-val-old mono">{item.raw.beforeVal || '(비어있음)'}</span>
                    </td>
                    <td style={{ textAlign: 'center', color: 'var(--muted)' }}>
                      <ArrowRight size={13} />
                    </td>
                    <td>
                      <span className="snap-val-new mono">{item.raw.afterVal || '(비어있음)'}</span>
                    </td>
                  </tr>

                  {item.tokenDiff && (
                    <tr className="snap-subdiff-row">
                      <td style={{ fontSize: 10.5, color: 'var(--muted)' }}>세부 증감</td>
                      <td colSpan={3}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                          {item.tokenDiff.removed.map((r) => (
                            <span key={`rem-${r}`} className="pill err mono">
                              - {r}
                            </span>
                          ))}
                          {item.tokenDiff.added.map((a) => (
                            <span key={`add-${a}`} className="pill ok mono">
                              + {a}
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}

                  {item.kvDiffs && (
                    <tr className="snap-subdiff-row">
                      <td style={{ fontSize: 10.5, color: 'var(--muted)' }}>속성 키 비교</td>
                      <td colSpan={3}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {item.kvDiffs.map((kv) => (
                            <div key={kv.key} style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 11 }}>
                              <span className="chip mono" style={{ fontWeight: 700 }}>{kv.key}</span>
                              {kv.kind === 'added' && (
                                <span className="pill ok mono">+ {kv.afterVal || '(빈 값)'}</span>
                              )}
                              {kv.kind === 'removed' && (
                                <span className="pill err mono">- {kv.beforeVal || '(빈 값)'}</span>
                              )}
                              {kv.kind === 'changed' && (
                                <>
                                  <span className="snap-val-old mono">{kv.beforeVal || '(비어있음)'}</span>
                                  <ArrowRight size={11} style={{ color: 'var(--muted)' }} />
                                  <span className="snap-val-new mono">{kv.afterVal || '(비어있음)'}</span>
                                </>
                              )}
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="snap-attr-grid">
          {orderedDiffs.map((item) => {
            const val = entry.diffType === 'ADDED' ? item.raw.afterVal : item.raw.beforeVal;
            return (
              <div key={item.field} className="snap-attr-item">
                <div className="snap-attr-k">
                  <span>{item.label}</span>
                  {item.label !== item.field && (
                    <span className="mono" style={{ opacity: 0.65, marginLeft: 4 }}>
                      ({item.field})
                    </span>
                  )}
                </div>
                <div className="snap-attr-v mono">{val || '(비어있음)'}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

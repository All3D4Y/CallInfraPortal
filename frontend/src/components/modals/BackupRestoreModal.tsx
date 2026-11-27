import React, { useEffect, useState } from 'react';
import { History, RotateCcw, X } from 'lucide-react';
import { api } from '../../api/client';
import { useToast } from '../Toast';
import { DialPlanBackupMetaDto, DialPlanDatabaseDto } from '../../types/portal';

interface Props {
  open: boolean;
  onClose: () => void;
  onRestored: (db: DialPlanDatabaseDto) => void;
}

export const BackupRestoreModal: React.FC<Props> = ({ open, onClose, onRestored }) => {
  const { notify } = useToast();
  const [items, setItems] = useState<DialPlanBackupMetaDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [restoringId, setRestoringId] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    api
      .listBackups()
      .then(setItems)
      .catch((e) => notify(e.message, 'err'))
      .finally(() => setLoading(false));
  }, [open, notify]);

  if (!open) return null;

  const handleRestore = async (b: DialPlanBackupMetaDto) => {
    if (
      !window.confirm(
        `백업 '${b.backupName}' (${b.createdAt}) 상태로 선번장 DB를 복원하시겠습니까?\n(복원 직전 현재 상태도 자동 백업됩니다.)`
      )
    ) {
      return;
    }
    setRestoringId(b.id);
    try {
      const db = await api.restoreBackup(b.id);
      notify(`백업 복원 완료 (${db.centers.length}개 센터)`, 'ok');
      onRestored(db);
      onClose();
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 700, maxHeight: '80vh' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <History size={15} />
            <span style={{ fontWeight: 700 }}>선번장 자동 백업 복원 (PostgreSQL)</span>
          </div>
          <button className="btn xs" onClick={onClose}><X size={14} /></button>
        </div>

        <div className="modal-body">
          {loading ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--muted)' }}>백업 목록 조회 중...</div>
          ) : items.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--muted)' }}>
              아직 저장된 자동 백업이 없습니다. 선번장 저장/가져오기 시 자동으로 생성됩니다.
            </div>
          ) : (
            <div className="table-wrap" style={{ maxHeight: 420 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>생성 일시</th>
                    <th>사유</th>
                    <th>작업자</th>
                    <th>크기</th>
                    <th>백업명</th>
                    <th>복원</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((b) => (
                    <tr key={b.id}>
                      <td className="mono" style={{ fontSize: 11.5 }}>{b.createdAt}</td>
                      <td><span className="chip">{b.reason}</span></td>
                      <td>{b.createdBy}</td>
                      <td className="mono">{(b.sizeBytes / 1024).toFixed(1)} KB</td>
                      <td className="mono" style={{ fontSize: 11 }}>{b.backupName}</td>
                      <td>
                        <button
                          className="btn xs warn"
                          disabled={restoringId !== null}
                          onClick={() => handleRestore(b)}
                        >
                          <RotateCcw size={11} />
                          복원
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>최근 20개의 변경 전 스냅샷이 자동 보관됩니다.</span>
          <button className="btn" onClick={onClose}>닫기</button>
        </div>
      </div>
    </div>
  );
};

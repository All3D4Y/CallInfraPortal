import React, { useEffect, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';
import { CustomerDto } from '../../types/portal';

interface Props {
  open: boolean;
  customers: CustomerDto[];
  busy: boolean;
  onSave: (label: string, customerName: string, includeGroupsAndScripts: boolean) => Promise<void>;
  onClose: () => void;
}

const QUICK_TAGS = ['작업 전 백업', '상담사 수정 전', '프로비저닝 전', '작업 완료 후'];

function formatLocalStamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const SnapshotSaveModal: React.FC<Props> = ({
  open,
  customers,
  busy,
  onSave,
  onClose,
}) => {
  const [label, setLabel] = useState('');
  const [customerScope, setCustomerScope] = useState('전체');
  const [includeGs, setIncludeGs] = useState(true);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      const initial = `${formatLocalStamp()} `;
      setLabel(initial);
      setCustomerScope('전체');
      setIncludeGs(true);
      window.setTimeout(() => {
        if (inputRef.current) {
          inputRef.current.focus();
          const len = inputRef.current.value.length;
          inputRef.current.setSelectionRange(len, len);
        }
      }, 20);
    }
  }, [open]);

  if (!open) return null;

  const appendQuickTag = (tag: string) => {
    setLabel((prev) => {
      const stampMatch = prev.match(/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/);
      if (stampMatch) {
        return `${stampMatch[0]} ${tag}`;
      }
      return `${formatLocalStamp()} ${tag}`;
    });
    inputRef.current?.focus();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave(label.trim(), customerScope === '전체' ? '' : customerScope, includeGs);
  };

  return (
    <div className="modal-backdrop" onClick={() => !busy && onClose()}>
      <div
        className="modal-card"
        style={{ width: 490, maxWidth: 'calc(100vw - 32px)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Camera size={16} style={{ color: 'var(--primary)' }} />
            <span style={{ fontWeight: 700, fontSize: 14 }}>현재 Config 스냅샷 저장</span>
          </div>
          <button type="button" className="btn xs" disabled={busy} onClick={onClose}>
            <X size={12} /> 닫기
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <label className="field-label">스냅샷 이름 (날짜 + 상세 내용)</label>
              <input
                ref={inputRef}
                className="input"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="예: 2026-12-01 10:15 상담사 수정 전 백업"
                maxLength={160}
                disabled={busy}
              />
              <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>
                현재 날짜·시각이 기본 입력되며, 뒤에 상세 내용을 덧붙이거나 전체 이름을 직접 수정할 수 있습니다.
              </div>
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 7 }}>
                {QUICK_TAGS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    className="btn xs"
                    disabled={busy}
                    onClick={() => appendQuickTag(tag)}
                  >
                    + {tag}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="field-label">저장 범위</label>
              <select
                className="select"
                value={customerScope}
                onChange={(e) => setCustomerScope(e.target.value)}
                disabled={busy}
              >
                <option value="전체">전체 객체</option>
                {customers.map((c) => (
                  <option key={c.name} value={c.name}>{c.name}</option>
                ))}
              </select>
            </div>

            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                fontSize: 12,
                cursor: 'pointer',
                padding: '6px 8px',
                borderRadius: 8,
                background: 'var(--surface-alt)',
                border: '1px solid var(--border)',
              }}
            >
              <input
                type="checkbox"
                checked={includeGs}
                onChange={(e) => setIncludeGs(e.target.checked)}
                disabled={busy}
              />
              <span>Agent Group · DN Group · Place Group · Script 포함</span>
            </label>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn sm" disabled={busy} onClick={onClose}>
              취소
            </button>
            <button type="submit" className="btn sm primary" disabled={busy}>
              <Camera size={13} /> {busy ? '저장 중...' : '스냅샷 저장'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

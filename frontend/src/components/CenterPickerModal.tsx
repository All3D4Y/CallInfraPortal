import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Building2, Check, ExternalLink, Search, X } from 'lucide-react';
import { CustomerDto } from '../types/portal';
import { openExternalUrl } from '../utils/externalLinks';

interface Props {
  open: boolean;
  customers: CustomerDto[];
  onClose: () => void;
  title?: string;
  placeholder?: string;
  isSubModal?: boolean;
  apLinkMode?: boolean;
  // Single-select mode (used by CenterSpotlightPicker)
  onSelectSingle?: (customerName: string) => void;
  // Multi-select mode (used by AdminUsersPage for STAFF / VIEWER center assignment)
  multiple?: boolean;
  selected?: string[];
  onConfirmMulti?: (selectedNames: string[]) => void;
  requireAtLeastOne?: boolean;
  subtitle?: string;
}

const EMPTY_SELECTED: string[] = [];

export const CenterPickerModal: React.FC<Props> = ({
  open,
  customers,
  onClose,
  title = '센터 목록에서 선택',
  placeholder = '센터명 또는 층/위치 검색 (예: GS네트웍스, LGEIT, 25층)...',
  isSubModal = false,
  apLinkMode = false,
  onSelectSingle,
  multiple = false,
  selected = EMPTY_SELECTED,
  onConfirmMulti,
  requireAtLeastOne = false,
  subtitle,
}) => {
  const [modalQuery, setModalQuery] = useState('');
  const [draftSelected, setDraftSelected] = useState<string[]>(selected);
  const isApMode = Boolean(apLinkMode && !multiple);

  const visiblePool = useMemo(
    () => (isApMode ? customers.filter((c) => Boolean((c.apUrl || '').trim())) : customers),
    [customers, isApMode]
  );

  useEffect(() => {
    if (open) {
      setModalQuery('');
    }
  }, [open]);

  useEffect(() => {
    if (open) {
      setDraftSelected(Array.isArray(selected) ? [...selected] : []);
    }
  }, [open, selected]);

  const modalMatches = useMemo(() => {
    const q = modalQuery.trim().toLowerCase();
    if (!q) return visiblePool;
    return visiblePool.filter(
      (c) => c.name.toLowerCase().includes(q) || (c.floor || '').toLowerCase().includes(q)
    );
  }, [visiblePool, modalQuery]);

  if (!open) return null;

  const toggleDraft = (name: string) => {
    setDraftSelected((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]
    );
  };

  return createPortal(
    <div
      className={`modal-backdrop${isSubModal ? ' sub' : ''}`}
      onClick={onClose}
    >
      <div
        className="modal-card"
        style={{ width: 820, maxWidth: 'calc(100vw - 32px)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Building2 size={16} style={{ color: 'var(--primary)' }} />
            <span style={{ fontWeight: 700, fontSize: 14 }}>{title}</span>
            <span className="pill neutral">
              {modalQuery.trim() ? `${modalMatches.length} / ${visiblePool.length}개 센터` : `${visiblePool.length}개 센터`}
            </span>
            {multiple && (
              <span className={`pill ${draftSelected.length > 0 ? 'ok' : 'neutral'}`}>
                {draftSelected.length}개 선택됨
              </span>
            )}
          </div>
          <button type="button" className="btn xs" onClick={onClose}>
            <X size={12} /> 닫기
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {subtitle && (
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>{subtitle}</div>
          )}

          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <div style={{ position: 'relative', flex: 1 }}>
              <Search size={14} style={{ position: 'absolute', left: 11, top: 9, color: 'var(--muted)', pointerEvents: 'none' }} />
              <input
                className="input"
                style={{ paddingLeft: 32, paddingRight: modalQuery ? 30 : 10 }}
                value={modalQuery}
                onChange={(e) => setModalQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    if (modalQuery) {
                      setModalQuery('');
                    } else {
                      onClose();
                    }
                  } else if (e.key === 'Enter' && !multiple && modalQuery.trim() && modalMatches.length > 0) {
                    e.preventDefault();
                    if (isApMode) {
                      openExternalUrl(modalMatches[0].apUrl);
                    } else {
                      onClose();
                      onSelectSingle?.(modalMatches[0].name);
                    }
                  }
                }}
                placeholder={placeholder}
                autoFocus
              />
              {modalQuery && (
                <button
                  type="button"
                  className="center-hero-modal-clear"
                  onClick={() => setModalQuery('')}
                  title="검색어 지우기"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            {multiple && draftSelected.length > 0 && (
              <button
                type="button"
                className="btn sm"
                onClick={() => setDraftSelected([])}
              >
                선택 해제
              </button>
            )}
          </div>

          {modalMatches.length === 0 ? (
            <div style={{ padding: 36, textAlign: 'center', color: 'var(--muted)', fontSize: 12.5 }}>
              일치하는 센터가 없습니다.
            </div>
          ) : (
            <div className="ag-center-picker-grid" style={{ maxHeight: 430 }}>
              {modalMatches.map((c) => {
                const isSelected = multiple && draftSelected.includes(c.name);
                return (
                  <button
                    key={c.name}
                    type="button"
                    className={`ag-center-pick-btn${isSelected ? ' is-selected' : ''}`}
                    title={isApMode ? `${c.name} AP 페이지 열기 (${c.apUrl})` : undefined}
                    onClick={() => {
                      if (multiple) {
                        toggleDraft(c.name);
                      } else if (isApMode) {
                        openExternalUrl(c.apUrl);
                      } else {
                        onClose();
                        onSelectSingle?.(c.name);
                      }
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: 6 }}>
                      <span className="ag-center-pick-name">{c.name}</span>
                      {isSelected && (
                        <Check size={14} style={{ color: 'var(--primary)', flexShrink: 0 }} />
                      )}
                      {isApMode && (
                        <ExternalLink size={12} style={{ color: 'var(--oxe)', flexShrink: 0 }} />
                      )}
                    </div>
                    {c.floor && <span className="ag-center-pick-floor">{c.floor}</span>}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {multiple && (
          <div className="modal-footer">
            <span style={{ fontSize: 11.5, color: requireAtLeastOne && draftSelected.length === 0 ? 'var(--warn)' : 'var(--muted)' }}>
              {requireAtLeastOne && draftSelected.length === 0
                ? '소속 센터를 1개 이상 선택하세요.'
                : draftSelected.length > 0
                  ? `선택된 센터: ${draftSelected.slice(0, 3).join(', ')}${draftSelected.length > 3 ? ` 외 ${draftSelected.length - 3}개` : ''}`
                  : '미선택 시 전체 센터 조회로 설정됩니다.'}
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn sm" onClick={onClose}>
                취소
              </button>
              <button
                type="button"
                className="btn sm primary"
                disabled={requireAtLeastOne && draftSelected.length === 0}
                onClick={() => {
                  onConfirmMulti?.(draftSelected);
                  onClose();
                }}
              >
                <Check size={13} /> 선택 완료 ({draftSelected.length}개)
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

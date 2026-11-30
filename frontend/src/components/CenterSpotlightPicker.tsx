import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Building2, ChevronRight, Search, X } from 'lucide-react';
import { CustomerDto } from '../types/portal';

interface Props {
  customers: CustomerDto[];
  onSelect: (customerName: string) => void;
  title?: string;
  placeholder?: string;
}

export const CenterSpotlightPicker: React.FC<Props> = ({
  customers,
  onSelect,
  title = '센터를 선택하세요',
  placeholder = '센터명 또는 층/위치 검색 (예: GS네트웍스, LGEIT, 25층)...',
}) => {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalQuery, setModalQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return customers.filter(
      (c) => c.name.toLowerCase().includes(q) || (c.floor || '').toLowerCase().includes(q)
    );
  }, [customers, query]);

  const modalMatches = useMemo(() => {
    const q = modalQuery.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) => c.name.toLowerCase().includes(q) || (c.floor || '').toLowerCase().includes(q)
    );
  }, [customers, modalQuery]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen]);

  const openModal = (prefill = true) => {
    setModalQuery(prefill ? query : '');
    setModalOpen(true);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && matches.length > 0) {
      e.preventDefault();
      setActiveIdx((prev) => (prev + 1) % matches.length);
    } else if (e.key === 'ArrowUp' && matches.length > 0) {
      e.preventDefault();
      setActiveIdx((prev) => (prev - 1 + matches.length) % matches.length);
    } else if (e.key === 'Enter' && query.trim()) {
      e.preventDefault();
      const target = matches[activeIdx] || matches[0];
      if (target) {
        onSelect(target.name);
      }
    } else if (e.key === 'Escape' && query) {
      e.preventDefault();
      setQuery('');
    }
  };

  return (
    <div className="center-hero-wrap">
      <div className="center-hero-inner">
        <h2 className="center-hero-title">{title}</h2>

        <div className="center-hero-anchor">
          <div className="center-hero-bar">
            <Search size={17} className="center-hero-search-icon" />
            <input
              ref={inputRef}
              type="text"
              className="center-hero-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder={placeholder}
              autoFocus
            />
            {query && (
              <button
                type="button"
                className="center-hero-clear"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
                title="검색어 지우기"
              >
                <X size={14} />
              </button>
            )}
            <button
              type="button"
              className="center-hero-list-btn"
              onClick={() => openModal(true)}
            >
              <Building2 size={14} />
              <span>목록에서 선택</span>
            </button>
          </div>

          {query.trim().length > 0 && !modalOpen && (
            <div className="center-hero-dropdown">
              {matches.length === 0 ? (
                <div className="center-hero-empty">
                  <span>일치하는 센터가 없습니다.</span>
                  <button
                    type="button"
                    className="btn xs"
                    onClick={() => openModal(false)}
                  >
                    전체 목록 보기
                  </button>
                </div>
              ) : (
                <div className="center-hero-dropdown-list">
                  {matches.slice(0, 12).map((c, idx) => (
                    <button
                      key={c.name}
                      type="button"
                      className={`center-hero-option${idx === activeIdx ? ' is-active' : ''}`}
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => onSelect(c.name)}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <Building2 size={14} style={{ color: 'var(--primary)', flexShrink: 0 }} />
                        <span className="center-hero-option-name">{c.name}</span>
                        {c.floor && <span className="center-hero-option-floor">{c.floor}</span>}
                      </div>
                      <ChevronRight size={14} style={{ color: 'var(--muted)', flexShrink: 0 }} />
                    </button>
                  ))}
                  {matches.length > 12 && (
                    <button
                      type="button"
                      className="center-hero-more-btn"
                      onClick={() => openModal(true)}
                    >
                      나머지 {matches.length - 12}개 포함 목록 팝업에서 전체 보기
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Full Center Catalog Popup */}
      {modalOpen && (
        <div className="modal-backdrop" onClick={() => setModalOpen(false)}>
          <div
            className="modal-card"
            style={{ width: 820, maxWidth: 'calc(100vw - 32px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Building2 size={16} style={{ color: 'var(--primary)' }} />
                <span style={{ fontWeight: 700, fontSize: 14 }}>센터 목록에서 선택</span>
                <span className="pill neutral">{customers.length}개 센터</span>
              </div>
              <button type="button" className="btn xs" onClick={() => setModalOpen(false)}>
                <X size={12} /> 닫기
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ position: 'relative' }}>
                <Search size={14} style={{ position: 'absolute', left: 11, top: 9, color: 'var(--muted)' }} />
                <input
                  className="input"
                  style={{ paddingLeft: 32, paddingRight: modalQuery ? 30 : 10 }}
                  value={modalQuery}
                  onChange={(e) => setModalQuery(e.target.value)}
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

              {modalMatches.length === 0 ? (
                <div style={{ padding: 36, textAlign: 'center', color: 'var(--muted)', fontSize: 12.5 }}>
                  일치하는 센터가 없습니다.
                </div>
              ) : (
                <div className="ag-center-picker-grid" style={{ maxHeight: 460 }}>
                  {modalMatches.map((c) => (
                    <button
                      key={c.name}
                      type="button"
                      className="ag-center-pick-btn"
                      onClick={() => {
                        setModalOpen(false);
                        onSelect(c.name);
                      }}
                    >
                      <span className="ag-center-pick-name">{c.name}</span>
                      {c.floor && <span className="ag-center-pick-floor">{c.floor}</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Building2, ChevronRight, Search, X } from 'lucide-react';
import { CustomerDto } from '../types/portal';
import { CenterPickerModal } from './CenterPickerModal';

interface Props {
  customers: CustomerDto[];
  onSelect: (customerName: string) => void;
  title?: string;
  placeholder?: string;
  stepLabel?: string;
}

export const CenterSpotlightPicker: React.FC<Props> = ({
  customers,
  onSelect,
  title = '센터를 선택하세요',
  placeholder = '센터명 또는 층/위치 검색 (예: GS네트웍스, LGEIT, 25층)...',
  stepLabel,
}) => {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return customers.filter(
      (c) => c.name.toLowerCase().includes(q) || (c.floor || '').toLowerCase().includes(q)
    );
  }, [customers, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  const openModal = () => {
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
        {stepLabel && <span className="prov-step-badge is-active center-hero-step">{stepLabel}</span>}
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
              onClick={openModal}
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
                    onClick={openModal}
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
                      onClick={openModal}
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

      <CenterPickerModal
        open={modalOpen}
        customers={customers}
        onClose={() => setModalOpen(false)}
        placeholder={placeholder}
        onSelectSingle={onSelect}
      />
    </div>
  );
};

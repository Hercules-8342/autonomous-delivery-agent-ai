import React from 'react';

export type NavTab = 'workbench' | 'formulation' | 'experiments';

interface TopBarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string }> = [
  { id: 'workbench', label: 'City Map' },
  { id: 'formulation', label: 'Model & Proof' },
  { id: 'experiments', label: 'Results' },
];

export const TopBar: React.FC<TopBarProps> = ({ activeTab, onSelectTab }) => {
  return (
    <header className="sticky top-0 z-30 bg-[#FAFAFA]/95 backdrop-blur-sm border-b border-zinc-200">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 h-12 md:h-14 flex items-center justify-between gap-6">
        <a
          href="#workbench"
          onClick={(e) => {
            e.preventDefault();
            onSelectTab('workbench');
          }}
          className="text-base font-semibold tracking-tight text-zinc-950 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] rounded"
        >
          CS-370 Delivery Lab
        </a>

        <nav aria-label="Primary sections" className="hidden md:flex items-center gap-8">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] rounded ${
                  isActive ? 'text-zinc-950' : 'text-zinc-500 hover:text-zinc-900'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 right-0 bottom-0 h-0.5 bg-[#1D4ED8]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <div className="hidden md:block text-xs text-zinc-400 font-mono whitespace-nowrap">
          20×20 · 4 stops
        </div>
      </div>

      <nav
        aria-label="Mobile sections"
        className="md:hidden grid grid-cols-3 border-t border-zinc-200/80 bg-[#FAFAFA] px-2"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative py-2.5 text-xs font-medium text-center transition-colors whitespace-nowrap ${
                isActive ? 'text-zinc-950' : 'text-zinc-500 hover:text-zinc-900'
              }`}
            >
              {item.label}
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute left-3 right-3 bottom-0 h-0.5 bg-[#1D4ED8]"
                />
              )}
            </button>
          );
        })}
      </nav>
    </header>
  );
};

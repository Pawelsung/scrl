import React from "react";

// Desktop left column: an icon rail that switches the panel beside it.
// Choosing the open tab again folds the panel away to give the canvas room.
export default function SidePanel({ tabs, activeTab, collapsed = false, onTabChange, children }) {
  const active = tabs.find((tab) => tab.key === activeTab) || tabs[0];
  return (
    <aside className={`side-panel ${collapsed ? "side-panel--collapsed" : ""}`}>
      <nav className="rail" aria-label="工具">
        {tabs.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            className={`rail__item ${key === active.key && !collapsed ? "is-active" : ""}`}
            aria-expanded={key === active.key && !collapsed}
            title={key === active.key && !collapsed ? `收合${label}面板` : `開啟${label}面板`}
            onClick={() => onTabChange(key)}
          >
            <Icon size={20} strokeWidth={1.8} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </nav>
      {!collapsed && (
        <section className="side-panel__content" aria-label={active.label}>
          <header className="side-panel__head">
            <h2 tabIndex={-1}>{active.label}</h2>
          </header>
          <div className="side-panel__scroll">{children}</div>
        </section>
      )}
    </aside>
  );
}

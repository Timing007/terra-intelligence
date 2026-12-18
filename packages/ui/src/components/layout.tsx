"use client";

import React from "react";
import { ChevronLeft, ChevronRight, Terminal } from "lucide-react";
import { ModeBadge } from "./badges";

export interface NavItem {
  id: string;
  code: string;
  label: string;
  href: string;
  icon: React.ReactNode;
}

export function SidebarNav({
  items,
  activeId,
  collapsed,
  onToggleCollapse,
  onNavigate,
}: {
  items: NavItem[];
  activeId: string;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onNavigate: (href: string) => void;
}) {
  return (
    <aside
      aria-label="Primary Workstation Navigation"
      className={`flex flex-col border-r border-[#244A5E]/55 bg-[#0B1A24] transition-all duration-150 ${
        collapsed ? "w-14" : "w-60"
      } shrink-0`}
    >
      <div className="flex h-12 items-center justify-between border-b border-[#244A5E]/55 px-3">
        {!collapsed && (
          <div className="flex flex-col leading-tight">
            <span className="font-serif text-[14px] font-semibold tracking-tight text-[#E6F2F5]">
              Terra Intelligence
            </span>
            <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-[#8EB4C2]">
              Earth Above · Below
            </span>
          </div>
        )}
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="terra-focus-ring rounded-[4px] p-1 text-[#8EB4C2] hover:bg-[#112430] hover:text-[#E6F2F5]"
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 py-2">
        {items.map((item) => {
          const active = item.id === activeId;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.href)}
              aria-current={active ? "page" : undefined}
              title={collapsed ? `${item.code} ${item.label}` : undefined}
              className={`terra-focus-ring flex w-full items-center gap-2.5 rounded-[4px] px-2.5 py-2 text-left text-[12.5px] transition-colors duration-150 ${
                active
                  ? "border-l-2 border-[#5EC4D4] bg-[#112430] font-medium text-[#E6F2F5]"
                  : "border-l-2 border-transparent text-[#8EB4C2] hover:bg-[#112430]/60 hover:text-[#E6F2F5]"
              }`}
            >
              <span className={`shrink-0 ${active ? "text-[#5EC4D4]" : "text-[#8EB4C2]"}`}>
                {item.icon}
              </span>
              {!collapsed && (
                <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate">
                  <span className="font-mono text-[10px] text-[#8EB4C2]/80 tabular-nums">
                    {item.code}
                  </span>
                  <span className="truncate">{item.label}</span>
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </aside>
  );
}

export function TopBar({
  projectName,
  crs,
  unitsLabel = "m / ns / nm",
  isDemo,
  demoSeed,
  userRole,
  onOpenCommandPalette,
  actions,
}: {
  projectName: string;
  crs: string;
  unitsLabel?: string;
  isDemo: boolean;
  demoSeed?: number | null;
  userRole?: string;
  onOpenCommandPalette?: () => void;
  actions?: React.ReactNode;
}) {
  return (
    <header className="flex h-12 shrink-0 items-center justify-between border-b border-[#244A5E]/55 bg-[#112430] px-4">
      <div className="flex items-center gap-4 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8EB4C2]">
            SITE
          </span>
          <span className="truncate font-serif text-[14px] font-medium text-[#E6F2F5]">
            {projectName}
          </span>
        </div>
        <span className="hidden md:inline-block h-4 w-[1px] bg-[#244A5E]/60" aria-hidden="true" />
        <span className="hidden md:inline-flex items-center gap-1.5 font-mono text-[11px] text-[#8EB4C2] tabular-nums">
          <span className="uppercase text-[10px] text-[#8EB4C2]/75">CRS</span>
          <span className="text-[#5EC4D4]">{crs}</span>
        </span>
        <span className="hidden lg:inline-flex items-center gap-1.5 font-mono text-[11px] text-[#8EB4C2]">
          <span className="uppercase text-[10px] text-[#8EB4C2]/75">UNITS</span>
          <span>{unitsLabel}</span>
        </span>
      </div>

      <div className="flex items-center gap-3">
        {actions}
        {onOpenCommandPalette && (
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="terra-focus-ring hidden sm:inline-flex items-center gap-1.5 rounded-[4px] border border-[#244A5E]/80 bg-[#0B1A24] px-2 py-1 font-mono text-[11px] text-[#8EB4C2] hover:border-[#5EC4D4] hover:text-[#E6F2F5]"
          >
            <Terminal className="h-3 w-3" />
            <span>⌘K</span>
          </button>
        )}
        <ModeBadge isDemo={isDemo} seed={demoSeed} />
        {userRole && (
          <span className="hidden sm:inline-block rounded-[4px] border border-[#244A5E]/70 bg-[#0B1A24] px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-[#5EC4D4]">
            {userRole}
          </span>
        )}
      </div>
    </header>
  );
}

export function AppShell({
  sidebar,
  topBar,
  inspector,
  bottomDock,
  children,
}: {
  sidebar: React.ReactNode;
  topBar: React.ReactNode;
  inspector?: React.ReactNode;
  bottomDock?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#0B1A24] text-[#E6F2F5]">
      {sidebar}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {topBar}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <main className="terra-topo-bg min-w-0 flex-1 overflow-y-auto p-4">{children}</main>
          {inspector && (
            <aside className="hidden xl:flex w-80 shrink-0 flex-col border-l border-[#244A5E]/55 bg-[#112430] overflow-y-auto">
              {inspector}
            </aside>
          )}
        </div>
        {bottomDock && (
          <div className="shrink-0 border-t border-[#244A5E]/55 bg-[#112430]">{bottomDock}</div>
        )}
      </div>
    </div>
  );
}

export function StatTile({
  label,
  value,
  unit,
  subtext,
  accent = "sandstone",
}: {
  label: string;
  value: string | number;
  unit?: string;
  subtext?: string;
  accent?: "sandstone" | "sage" | "copper";
}) {
  const accentColor =
    accent === "copper"
      ? "text-[#67D4E8]"
      : accent === "sage"
        ? "text-[#8EB4C2]"
        : "text-[#5EC4D4]";
  const topBorder =
    accent === "copper"
      ? "border-t-[#67D4E8]"
      : accent === "sage"
        ? "border-t-[#8EB4C2]"
        : "border-t-[#5EC4D4]";
  return (
    <div className={`rounded-[4px] border border-[#244A5E]/80 border-t-2 ${topBorder} bg-[#112430] p-3.5 transition-colors hover:bg-[#173140]`}>
      <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8EB4C2]">
        {label}
      </div>
      <div className="mt-1.5 flex items-baseline gap-1.5">
        <span className={`font-mono text-2xl font-semibold tabular-nums ${accentColor}`}>
          {value}
        </span>
        {unit && <span className="font-mono text-[11px] text-[#8EB4C2]">{unit}</span>}
      </div>
      {subtext && <div className="mt-1 text-[11px] text-[#8EB4C2]">{subtext}</div>}
    </div>
  );
}

export function Tabs({
  tabs,
  activeId,
  onChange,
}: {
  tabs: { id: string; label: string; badge?: string | number }[];
  activeId: string;
  onChange: (id: string) => void;
}) {
  return (
    <div role="tablist" className="flex items-center gap-1 border-b border-[#244A5E]/55">
      {tabs.map((t) => {
        const active = t.id === activeId;
        return (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(t.id)}
            className={`terra-focus-ring border-b-2 px-3 py-2 font-mono text-[11px] uppercase tracking-[0.08em] transition-colors ${
              active
                ? "border-[#5EC4D4] text-[#E6F2F5]"
                : "border-transparent text-[#8EB4C2] hover:text-[#E6F2F5]"
            }`}
          >
            {t.label}
            {t.badge !== undefined && (
              <span className="ml-1.5 rounded-[4px] bg-[#0B1A24] px-1.5 py-0.5 text-[10px] text-[#5EC4D4] tabular-nums">
                {t.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function SplitPane({
  left,
  right,
  leftTitle,
  rightTitle,
}: {
  left: React.ReactNode;
  right: React.ReactNode;
  leftTitle?: string;
  rightTitle?: string;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
      <div className="rounded-[4px] border border-[#244A5E]/60 bg-[#112430] p-3">
        {leftTitle && (
          <div className="mb-2 font-mono text-[10px] uppercase tracking-[0.12em] text-[#8EB4C2]">
            {leftTitle}
          </div>
        )}
        {left}
      </div>
      <div className="rounded-[4px] border border-[#244A5E]/60 bg-[#112430] p-3">
        {rightTitle && (
          <div className="mb-2 font-mono text-[10px] uppercase tracking-[0.12em] text-[#8EB4C2]">
            {rightTitle}
          </div>
        )}
        {right}
      </div>
    </div>
  );
}

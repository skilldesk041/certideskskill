"use client";

import * as React from "react";
import { ChevronDown, Loader2, Search, X } from "lucide-react";
import { cn } from "@/lib/cn";

export interface SearchCategoryOption {
  label: string;
  value: string;
}

export interface SearchWithCategoryProps {
  value: string;
  onChange: (value: string) => void;
  category: string;
  onCategoryChange: (category: string) => void;
  categories: SearchCategoryOption[];
  placeholder?: string;
  loading?: boolean;
  emptyMessage?: string;
  showEmptyHint?: boolean;
  onSubmit?: () => void;
  className?: string;
}

export function SearchWithCategory({
  value,
  onChange,
  category,
  onCategoryChange,
  categories,
  placeholder = "Search...",
  loading = false,
  emptyMessage = "No matching records found.",
  showEmptyHint = false,
  onSubmit,
  className,
}: SearchWithCategoryProps) {
  const [dropdownOpen, setDropdownOpen] = React.useState(false);
  const [activeIdx, setActiveIdx] = React.useState(0);
  const containerRef = React.useRef<HTMLDivElement>(null);

  const selectedLabel =
    categories.find((c) => c.value === category)?.label ?? categories[0]?.label ?? "All";

  React.useEffect(() => {
    const onOutside = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("pointerdown", onOutside);
    return () => document.removeEventListener("pointerdown", onOutside);
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      if (dropdownOpen) {
        setDropdownOpen(false);
      } else if (value) {
        onChange("");
      }
    } else if (e.key === "Enter" && onSubmit) {
      e.preventDefault();
      onSubmit();
    } else if (dropdownOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const next =
        e.key === "ArrowDown"
          ? (activeIdx + 1) % Math.max(categories.length, 1)
          : (activeIdx - 1 + Math.max(categories.length, 1)) %
            Math.max(categories.length, 1);
      setActiveIdx(next);
      const opt = categories[next];
      if (opt) onCategoryChange(opt.value);
    }
  };

  return (
    <div ref={containerRef} className={cn("relative w-full", className)}>
      <div className="border-border bg-surface focus-within:border-primary flex h-10 w-full items-center rounded-xl border transition focus-within:ring-2 focus-within:ring-blue-500/20">
        {/* Category Dropdown */}
        <div className="border-border relative shrink-0 border-r">
          <button
            type="button"
            aria-haspopup="listbox"
            aria-expanded={dropdownOpen}
            onClick={() => setDropdownOpen((o) => !o)}
            className="text-foreground hover:bg-background flex h-9.5 cursor-pointer items-center gap-1.5 rounded-l-xl px-3 text-xs font-semibold transition"
          >
            <span className="max-w-[110px] truncate">{selectedLabel}</span>
            <ChevronDown className="text-muted h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </button>

          {dropdownOpen && (
            <div
              role="listbox"
              className="border-border bg-background absolute top-11 left-0 z-40 min-w-[170px] rounded-xl border p-1 shadow-xl"
            >
              {categories.map((cat, idx) => (
                <button
                  key={cat.value}
                  type="button"
                  role="option"
                  aria-selected={cat.value === category}
                  onClick={() => {
                    onCategoryChange(cat.value);
                    setActiveIdx(idx);
                    setDropdownOpen(false);
                  }}
                  className={cn(
                    "flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium transition",
                    cat.value === category
                      ? "bg-primary/10 text-primary font-semibold"
                      : "text-foreground hover:bg-surface"
                  )}
                >
                  <span>{cat.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Search Input */}
        <div className="relative flex min-w-0 flex-1 items-center">
          <Search
            className="text-muted pointer-events-none ml-3 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <input
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            className="text-foreground placeholder:text-muted h-full w-full bg-transparent px-2.5 text-xs focus:outline-none sm:text-sm"
          />
          {loading && (
            <Loader2
              className="text-primary mr-2 h-4 w-4 shrink-0 animate-spin"
              aria-hidden="true"
            />
          )}
          {value && !loading && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => onChange("")}
              className="text-muted hover:text-foreground mr-2 cursor-pointer rounded-md p-1"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {showEmptyHint && value.trim().length > 0 && (
        <p className="text-muted mt-1.5 text-xs">{emptyMessage}</p>
      )}
    </div>
  );
}

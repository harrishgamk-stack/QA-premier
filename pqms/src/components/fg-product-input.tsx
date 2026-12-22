"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { fgProductMatches } from "@/lib/fg-products";

export function FgProductInput({ value, products, onChange, readOnly, disabled, required, loading, error }: {
  value: string; products: string[]; onChange: (value: string) => void;
  readOnly: boolean; disabled: boolean; required: boolean; loading: boolean; error: string;
}) {
  const id = useId(), input = useRef<HTMLInputElement>(null), activeOption = useRef<HTMLButtonElement>(null);
  const [mode, setMode] = useState<"closed" | "matches" | "all">("closed"), [active, setActive] = useState(0);
  const matches = useMemo(() => mode === "all" ? products : fgProductMatches(products, value), [mode, products, value]);
  const open = mode !== "closed" && !disabled && !readOnly;
  const selected = matches[Math.min(active, Math.max(0, matches.length - 1))];
  useEffect(() => { if (open) activeOption.current?.scrollIntoView({ block: "nearest" }); }, [active, open]);
  const choose = (name: string) => { onChange(name); setMode("closed"); setActive(0); };
  return <div className="field fg-product-field">
    <label htmlFor={id}>Product</label>
    <div className="fg-product-picker">
      <input ref={input} id={id} role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={`${id}-list`} aria-activedescendant={open && selected ? `${id}-option-${matches.indexOf(selected)}` : undefined} aria-describedby={`${id}-hint`} autoComplete="off" value={value} readOnly={readOnly} disabled={disabled} required={required}
        onChange={event => { onChange(event.target.value); setActive(0); setMode(event.target.value.trim() ? "matches" : "closed"); }}
        onBlur={() => setMode("closed")}
        onKeyDown={event => {
          if (readOnly || disabled || event.nativeEvent.isComposing) return;
          if (event.key === "Shift" && !event.ctrlKey && !event.altKey && !event.metaKey) { setMode("all"); setActive(0); }
          else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (!open) { setMode(value.trim() ? "matches" : "all"); setActive(0); }
            else setActive(current => Math.max(0, Math.min(matches.length - 1, current + (event.key === "ArrowDown" ? 1 : -1))));
          } else if (event.key === "Tab") {
            if (!event.shiftKey && open && selected) choose(selected);
            setMode("closed"); // Native Tab / Shift+Tab keeps the normal focus order.
          } else if (event.key === "Enter" && open && selected) { event.preventDefault(); choose(selected); }
          else if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); setMode("closed"); }
        }} />
      {!readOnly && <button type="button" className="fg-product-toggle" aria-label="Show saved products" aria-expanded={open} aria-controls={`${id}-list`} tabIndex={-1} disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={() => { input.current?.focus(); setMode(open ? "closed" : "all"); setActive(0); }}>▾</button>}
      {open && <div id={`${id}-list`} role="listbox" aria-label="Saved products" className="fg-product-options">
        {matches.map((name, index) => <button ref={name === selected ? activeOption : undefined} key={name} id={`${id}-option-${index}`} type="button" role="option" aria-selected={name === selected} tabIndex={-1} onMouseDown={event => event.preventDefault()} onClick={() => choose(name)}>{name}</button>)}
        {!matches.length && <p role="status">{loading ? "Loading saved products…" : "No saved matches. Keep typing a new product name."}</p>}
      </div>}
    </div>
    {!readOnly && <small id={`${id}-hint`}>{error || (loading ? "Loading saved products…" : "Tab: accept match and continue · Shift: show all products · ↑/↓: select")}</small>}
  </div>;
}

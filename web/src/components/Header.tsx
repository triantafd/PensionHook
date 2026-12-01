import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useState } from "react";
import { NavLink, Link } from "react-router-dom";

import { useUnit, type Unit } from "../lib/money";
import { Logo } from "./Logo";

const nav = [
  { to: "/", label: "Home" },
  { to: "/swap", label: "Swap" },
  { to: "/pension", label: "My pension" },
  { to: "/fund", label: "The fund" },
];

function UnitSwitch() {
  const { unit, setUnit } = useUnit();
  return (
    <div role="group" aria-label="Currency" className="flex overflow-hidden pill border border-white/15">
      {(["EUR", "USD"] as Unit[]).map((u) => (
        <button
          key={u}
          type="button"
          aria-pressed={unit === u}
          onClick={() => setUnit(u)}
          className={`px-3 py-2 text-[13px] font-semibold ${unit === u ? "bg-bright text-ink" : "text-muted hover:text-bright"}`}
        >
          {u === "EUR" ? "€" : "$"}
        </button>
      ))}
    </div>
  );
}

export function Header() {
  const [open, setOpen] = useState(false);
  const link = ({ isActive }: { isActive: boolean }) =>
    `text-[15px] font-medium no-underline ${isActive ? "text-bright" : "text-muted hover:text-bright"}`;

  return (
    <header className="sticky top-0 z-20 border-b border-white/10 bg-ink/90 backdrop-blur">
      <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-3 px-4 py-3.5 sm:gap-6 sm:px-5 md:px-8 md:py-4">
        <Link to="/" className="flex min-w-0 shrink items-center gap-2 font-display text-lg font-extrabold text-bright no-underline hover:text-bright sm:gap-2.5 sm:text-[22px]">
          <Logo />
          SwapToRetire
        </Link>
        <nav className="hidden gap-7 md:flex">
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} end className={link}>
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <div className="hidden sm:block">
            <UnitSwitch />
          </div>
          <ConnectButton
            showBalance={false}
            chainStatus={{ smallScreen: "none", largeScreen: "icon" }}
            accountStatus={{ smallScreen: "avatar", largeScreen: "address" }}
            label="Connect"
          />
          <button
            type="button"
            aria-label="Menu"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 md:hidden"
          >
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M3 6h14M3 10h14M3 14h14" stroke="#F5F2FB" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </div>
      {open && (
        <nav className="flex flex-col gap-4 border-t border-white/10 px-5 py-4 md:hidden" onClick={() => setOpen(false)}>
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} end className={link}>
              {n.label}
            </NavLink>
          ))}
          <UnitSwitch />
        </nav>
      )}
    </header>
  );
}

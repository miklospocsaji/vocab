import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { useAuth } from "./AuthProvider.tsx";
import { HealthLine, type Health } from "./Health.tsx";
import { TrajectoryTabs, useWideScreen } from "./TrajectoryTabs.tsx";
import "./Header.css";

/** The "Account" button and, while open, its menu. A press outside, Escape or a change of page closes it. */
function AccountMenu({ health }: { health: Health }): ReactNode {
  const auth = useAuth();
  const { key: locationKey } = useLocation();
  const [open, setOpen] = useState(false);
  const [menuLocationKey, setMenuLocationKey] = useState(locationKey);
  const wrapper = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // Links followed with the keyboard and the browser's Back send no press outside. Not a `key` on the
  // menu: that would remount "Account" and lose its focus.
  if (menuLocationKey !== locationKey) {
    setMenuLocationKey(locationKey);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    // Not "click": some phone browsers send none for a press on plain text.
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && wrapper.current?.contains(event.target) === true) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="header-account" ref={wrapper}>
      <button
        type="button"
        className="btn small"
        aria-expanded={open}
        ref={button}
        onClick={() => {
          setOpen((current) => !current);
        }}
      >
        Account
      </button>
      {open && (
        <div className="header-menu">
          {auth.email !== undefined && <b>{auth.email}</b>}
          {health.commit !== undefined && <p className="quiet">Version: {health.commit.slice(0, 7)}</p>}
          <HealthLine health={health} />
          <button type="button" className="btn small" onClick={() => void auth.signOut()}>
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * The header of every signed-in page except a practice session. On the pages of the trajectory
 * `tabsFor` it has their tabs, which are at the bottom of the screen instead on a phone.
 */
export function Header({ health, tabsFor }: { health: Health; tabsFor?: string | undefined }): ReactNode {
  const wide = useWideScreen();
  const tabs = tabsFor !== undefined && <TrajectoryTabs id={tabsFor} bottom={!wide} />;
  return (
    <>
      <header className="header">
        <Link className="header-brand" to="/">
          Kindle Vocab
        </Link>
        {wide && tabs}
        <AccountMenu health={health} />
      </header>
      {!wide && tabs}
    </>
  );
}

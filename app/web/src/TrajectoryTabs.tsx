import { useSyncExternalStore, type ReactNode } from "react";
import { NavLink } from "react-router";
import { trajectoryPath } from "./trajectory.ts";
import "./TrajectoryTabs.css";

/**
 * The tabs to a trajectory's Practice, Words and Upload pages, in the header or at the bottom of the
 * screen. `NavLink` marks the current one with `aria-current="page"`, whatever the query is.
 */
export function TrajectoryTabs({ id, bottom }: { id: string; bottom: boolean }): ReactNode {
  return (
    <nav className={bottom ? "tabs tabs-bottom" : "tabs"} aria-label="Trajectory">
      <NavLink to={trajectoryPath(id)} end>
        Practice
      </NavLink>
      <NavLink to={trajectoryPath(id, "words")}>Words</NavLink>
      <NavLink to={trajectoryPath(id, "upload")}>Upload</NavLink>
    </nav>
  );
}

/** The width at which the stylesheets switch too. */
const WIDE_SCREEN = "(min-width: 760px)";

function subscribeToWidth(onChange: () => void): () => void {
  const query = window.matchMedia(WIDE_SCREEN);
  query.addEventListener("change", onChange);
  return () => {
    query.removeEventListener("change", onChange);
  };
}

/** Whether the screen is at least 760px wide, which puts the tabs in the header. */
export function useWideScreen(): boolean {
  return useSyncExternalStore(subscribeToWidth, () => window.matchMedia(WIDE_SCREEN).matches);
}

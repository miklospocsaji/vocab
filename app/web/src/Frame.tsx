import { useEffect, type ReactNode } from "react";
import { NavigationType, Outlet, useLocation, useMatch, useNavigationType } from "react-router";
import { Header } from "./Header.tsx";
import type { Health } from "./Health.tsx";
import { useTrajectory } from "./trajectory.ts";

/** The frame of every signed-in page except a practice session. It loads the details of the open trajectory. */
export function Frame({ health }: { health: Health }): ReactNode {
  const id = useMatch("/trajectories/:id/*")?.params.id;
  const trajectory = useTrajectory(id);
  const { pathname } = useLocation();
  const navigationType = useNavigationType();

  // A tab at the bottom of a phone screen can be pressed far down a page; the next one starts at its top.
  // For Back and Forward the browser restores the position itself.
  useEffect(() => {
    if (navigationType !== NavigationType.Pop) window.scrollTo(0, 0);
    // Only a new path: a change of the query, or of `navigationType` with it, stays where it is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  return (
    <>
      {/* The tabs are there while the details load, so that the frame does not jump. */}
      <Header health={health} tabsFor={trajectory.notFound ? undefined : id} />
      <Outlet context={trajectory} />
    </>
  );
}

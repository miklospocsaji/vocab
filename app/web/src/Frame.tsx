import type { ReactNode } from "react";
import { Outlet, useMatch } from "react-router";
import { Header } from "./Header.tsx";
import type { Health } from "./Health.tsx";
import { useTrajectory } from "./trajectory.ts";

/** The frame of every signed-in page except a practice session. It loads the details of the open trajectory. */
export function Frame({ health }: { health: Health }): ReactNode {
  const id = useMatch("/trajectories/:id/*")?.params.id;
  const trajectory = useTrajectory(id);
  return (
    <>
      <Header health={health} />
      <Outlet context={trajectory} />
    </>
  );
}

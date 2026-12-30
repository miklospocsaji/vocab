import type { ReactNode } from "react";
import { PracticeSection } from "./PracticeSection.tsx";
import { useTrajectoryPage } from "./trajectory.ts";

/** A trajectory's Practice page, with the practice sets. */
export function TrajectoryPage(): ReactNode {
  const { detail } = useTrajectoryPage();
  return (
    <>
      {/* The section reads the sets each time the page is opened, so nothing here has to refresh it. */}
      <PracticeSection trajectoryId={detail.trajectory.id} refreshKey={0} />
      {detail.wordCount === 0 && <p>No words yet. Upload a Kindle vocab.db first.</p>}
    </>
  );
}

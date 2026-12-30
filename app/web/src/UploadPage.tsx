import type { ReactNode } from "react";
import { Upload } from "./Upload.tsx";
import { useTrajectoryPage } from "./trajectory.ts";

/** A trajectory's Upload page. Every accepted upload reads the totals again, also one that added nothing. */
export function UploadPage(): ReactNode {
  const { detail, reload } = useTrajectoryPage();
  return <Upload trajectoryId={detail.trajectory.id} onUploaded={reload} />;
}

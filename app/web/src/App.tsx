import { Route, Routes } from "react-router";
import { useAuth } from "./AuthProvider.tsx";
import { Frame } from "./Frame.tsx";
import { useHealth } from "./Health.tsx";
import { PracticePage } from "./PracticePage.tsx";
import { PracticeSetsPage } from "./PracticeSetsPage.tsx";
import { SignInPage } from "./SignInPage.tsx";
import { Trajectories } from "./Trajectories.tsx";
import { TrajectoryLayout } from "./TrajectoryLayout.tsx";
import { UploadPage } from "./UploadPage.tsx";
import { WordsPage } from "./WordsPage.tsx";

/** Shows the pages to a signed-in user, and the sign-in page to everyone else, at any address. */
export function App() {
  const auth = useAuth();
  const health = useHealth();
  if (auth.state !== "signed-in") return <SignInPage health={health} />;
  return (
    <Routes>
      <Route element={<Frame health={health} />}>
        <Route path="/" element={<Trajectories />} />
        <Route path="/trajectories/:id" element={<TrajectoryLayout />}>
          <Route index element={<PracticeSetsPage />} />
          <Route path="words" element={<WordsPage />} />
          <Route path="upload" element={<UploadPage />} />
        </Route>
      </Route>
      {/* Outside the frame: a practice session has no header. */}
      <Route path="/trajectories/:id/practice/:sessionId" element={<PracticePage />} />
    </Routes>
  );
}

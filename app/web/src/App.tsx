import { Outlet, Route, Routes } from "react-router";
import { useAuth } from "./AuthProvider.tsx";
import { Header } from "./Header.tsx";
import { useHealth } from "./Health.tsx";
import { PracticePage } from "./PracticePage.tsx";
import { SignInPage } from "./SignInPage.tsx";
import { Trajectories } from "./Trajectories.tsx";
import { TrajectoryPage } from "./TrajectoryPage.tsx";
import { WordsPage } from "./WordsPage.tsx";

/** Shows the pages to a signed-in user, and the sign-in page to everyone else, at any address. */
export function App() {
  const auth = useAuth();
  const health = useHealth();
  if (auth.state !== "signed-in") return <SignInPage health={health} />;
  return (
    <Routes>
      <Route
        element={
          <>
            <Header health={health} />
            <Outlet />
          </>
        }
      >
        <Route path="/" element={<Trajectories />} />
        <Route path="/trajectories/:id" element={<TrajectoryPage />} />
        <Route path="/trajectories/:id/words" element={<WordsPage />} />
      </Route>
      {/* Outside the layout route: a practice session has no header. */}
      <Route path="/trajectories/:id/practice/:sessionId" element={<PracticePage />} />
    </Routes>
  );
}

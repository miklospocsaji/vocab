import { Route, Routes } from "react-router";
import { useAuth } from "./AuthProvider.tsx";
import { HealthLine, useHealth, type Health } from "./Health.tsx";
import { PracticePage } from "./PracticePage.tsx";
import { SignInPage } from "./SignInPage.tsx";
import { Trajectories } from "./Trajectories.tsx";
import { TrajectoryPage } from "./TrajectoryPage.tsx";

/** The signed-in home page: the account's details and the trajectory list. */
function Home({ health }: { health: Health }) {
  const auth = useAuth();
  return (
    <main>
      <h1>Kindle Vocab</h1>
      <HealthLine health={health} />
      {auth.email !== undefined && <p>{auth.email}</p>}
      {health.commit !== undefined && <p>Version: {health.commit.slice(0, 7)}</p>}
      <button type="button" onClick={() => void auth.signOut()}>
        Sign out
      </button>
      <Trajectories />
    </main>
  );
}

/** Shows the pages to a signed-in user, and the sign-in page to everyone else, at any address. */
export function App() {
  const auth = useAuth();
  const health = useHealth();
  if (auth.state !== "signed-in") return <SignInPage health={health} />;
  return (
    <Routes>
      <Route path="/" element={<Home health={health} />} />
      <Route path="/trajectories/:id" element={<TrajectoryPage />} />
      <Route path="/trajectories/:id/practice/:sessionId" element={<PracticePage />} />
    </Routes>
  );
}

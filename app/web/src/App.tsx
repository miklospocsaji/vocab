import { useEffect, useState, type ReactNode } from "react";
import { Route, Routes } from "react-router";
import { useAuth } from "./AuthProvider.tsx";
import { PracticePage } from "./PracticePage.tsx";
import { Trajectories } from "./Trajectories.tsx";
import { TrajectoryPage } from "./TrajectoryPage.tsx";
import { fetchHealth, type HealthState } from "./api.ts";

// The walking skeleton's only page: the app's name and whether the API reaches its database.

function Health() {
  const auth = useAuth();
  const [state, setState] = useState<HealthState>("checking");
  const [commit, setCommit] = useState<string | undefined>(undefined);
  useEffect(() => {
    const controller = new AbortController();
    void fetchHealth(controller.signal).then((health) => {
      if (controller.signal.aborted) return;
      setState(health.database);
      setCommit(health.commit);
    });
    return () => {
      controller.abort();
    };
  }, []);
  return (
    <main>
      <h1>Kindle Vocab</h1>
      <p>
        API: <span role="status">{state}</span>
      </p>
      {auth.state === "signed-in" ? (
        <>
          {auth.email !== undefined && <p>{auth.email}</p>}
          {commit !== undefined && <p>Version: {commit.slice(0, 7)}</p>}
          <button type="button" onClick={() => void auth.signOut()}>
            Sign out
          </button>
          <Trajectories />
        </>
      ) : (
        <>
          {auth.state === "unavailable" && <p>Sign-in is not available right now.</p>}
          <button
            type="button"
            disabled={auth.state === "unavailable" || auth.state === "loading"}
            onClick={() => void auth.signIn()}
          >
            Sign in
          </button>
        </>
      )}
    </main>
  );
}

/** Shows a page to a signed-in user, and the sign-in screen to everyone else. */
function TrajectoryRoute({ children }: { children: ReactNode }) {
  const auth = useAuth();
  if (auth.state === "signed-in") return children;
  return (
    <main>
      <h1>Kindle Vocab</h1>
      {auth.state === "unavailable" && <p>Sign-in is not available right now.</p>}
      <button
        type="button"
        disabled={auth.state === "unavailable" || auth.state === "loading"}
        onClick={() => void auth.signIn()}
      >
        Sign in
      </button>
    </main>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Health />} />
      <Route
        path="/trajectories/:id"
        element={
          <TrajectoryRoute>
            <TrajectoryPage />
          </TrajectoryRoute>
        }
      />
      <Route
        path="/trajectories/:id/practice/:sessionId"
        element={
          <TrajectoryRoute>
            <PracticePage />
          </TrajectoryRoute>
        }
      />
    </Routes>
  );
}

import { useEffect, useState } from "react";
import { Route, Routes } from "react-router";
import { useAuth } from "./AuthProvider.tsx";
import { Trajectories } from "./Trajectories.tsx";
import { fetchHealth, type HealthState } from "./api.ts";

// The walking skeleton's only page: the app's name and whether the API reaches its database.

function Health() {
  const auth = useAuth();
  const [state, setState] = useState<HealthState>("checking");
  useEffect(() => {
    const controller = new AbortController();
    void fetchHealth(controller.signal).then((database) => {
      if (!controller.signal.aborted) setState(database);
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

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Health />} />
    </Routes>
  );
}

import { useEffect, useState, type ReactNode } from "react";
import { fetchHealth, type HealthState } from "./api.ts";

export type Health = { database: HealthState; commit?: string };

/** Asks `GET /health` once, and is "checking" until it has answered. */
export function useHealth(): Health {
  const [health, setHealth] = useState<Health>({ database: "checking" });
  useEffect(() => {
    const controller = new AbortController();
    void fetchHealth(controller.signal).then((answer) => {
      if (!controller.signal.aborted) setHealth(answer);
    });
    return () => {
      controller.abort();
    };
  }, []);
  return health;
}

/** The line "API: <health>", for the sign-in page and the "Account" menu. */
export function HealthLine({ health }: { health: Health }): ReactNode {
  return (
    <p className="quiet">
      API: <span role="status">{health.database}</span>
    </p>
  );
}

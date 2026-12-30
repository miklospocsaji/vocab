import { useEffect, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { useAuth } from "../src/AuthProvider.tsx";

// Helpers for the tests that open a trajectory's Words page, at `/trajectories/<id>/words`.

/**
 * Lets a test of the table, filters or translations hold before and after Words moves to its own
 * address: while the app has no page there, it opens the trajectory's page instead, with the same
 * query. Once the app has the page, this does nothing, and can be removed.
 *
 * The tests that prove the move itself do not use it. It goes inside `AuthProvider`, after `App`.
 */
export function UntilWordsMoves(): ReactNode {
  const { state } = useAuth();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    // Every page of a trajectory has the header, so without one the router knows no such address.
    if (state !== "signed-in" || !pathname.endsWith("/words") || document.querySelector("header") !== null) return;
    void navigate(`${pathname.slice(0, -"/words".length)}${search}`, { replace: true });
  }, [state, pathname, search, navigate]);
  return null;
}

/** Links between a trajectory's pages, followed without a reload: the app itself has none to Words yet. */
export function ProbeLinks({ id, wordsSearch = "" }: { id: string; wordsSearch?: string }): ReactNode {
  return (
    <>
      <Link to={`/trajectories/${id}`}>probe-trajectory</Link>
      <Link to={`/trajectories/${id}/words${wordsSearch}`}>probe-words</Link>
    </>
  );
}

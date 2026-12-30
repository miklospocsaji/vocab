import type { TrajectoryDetailResponse } from "@vocab/contracts";
import { useEffect, useRef, useState, type RefObject } from "react";
import { useOutletContext } from "react-router";
import { useAuth } from "./AuthProvider.tsx";
import { getTrajectory } from "./api.ts";

// The details of the trajectory whose pages are open: `Frame` loads them once, and Practice, Words and
// Upload share them.

export type TrajectoryState = {
  /** The last answer, kept while a reload runs or after it failed. */
  detail: TrajectoryDetailResponse | undefined;
  /** The message of the latest failed request. */
  error: string | undefined;
  notFound: boolean;
  /** The latest request has no answer yet. */
  loading: boolean;
  reload: () => void;
  /**
   * The latest start of a translation run, settled once the API has answered it; it never rejects.
   * It is kept here because Words can be left and opened again before that answer.
   */
  runStartRef: RefObject<Promise<void> | undefined>;
};

/** What is known of the trajectory `id`; `refresh` is that of the request answered last, if any was. */
type Answer = Pick<TrajectoryState, "detail" | "error" | "notFound"> & {
  id: string | undefined;
  refresh: number | undefined;
};

const unanswered = (id: string | undefined): Answer => ({
  id,
  refresh: undefined,
  detail: undefined,
  error: undefined,
  notFound: false,
});

/** Loads the trajectory's details, and again on `reload`. Without an id it requests nothing. */
export function useTrajectory(id: string | undefined): TrajectoryState {
  const auth = useAuth();
  const [refresh, setRefresh] = useState(0);
  const [answer, setAnswer] = useState<Answer>(() => unanswered(id));
  const runStartRef = useRef<Promise<void> | undefined>(undefined);
  // During render, so that one trajectory's details never show on another's page.
  if (answer.id !== id) setAnswer(unanswered(id));

  useEffect(() => {
    if (id === undefined) return;
    const flag = { cancelled: false };
    void (async () => {
      const token = await auth.getAccessToken();
      if (token === null) return;
      const result = await getTrajectory(token, id);
      if (flag.cancelled) return;
      if (result.ok) {
        setAnswer({ id, refresh, detail: result.value, error: undefined, notFound: false });
      } else if (result.message === "Trajectory not found") {
        setAnswer({ id, refresh, detail: undefined, error: undefined, notFound: true });
      } else {
        setAnswer((last) => ({ id, refresh, detail: last.detail, error: result.message, notFound: false }));
      }
    })();
    return () => {
      flag.cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, refresh]);

  return {
    detail: answer.detail,
    error: answer.error,
    notFound: answer.notFound,
    loading: id !== undefined && answer.refresh !== refresh,
    reload: () => {
      setRefresh((n) => n + 1);
    },
    runStartRef,
  };
}

/** A trajectory's page is only shown once the details are known. */
export type TrajectoryPageContext = Omit<TrajectoryState, "detail"> & { detail: TrajectoryDetailResponse };

/** What `TrajectoryLayout` hands to the Practice, Words and Upload pages. */
export function useTrajectoryPage(): TrajectoryPageContext {
  return useOutletContext<TrajectoryPageContext>();
}

/** The address of a trajectory's Practice page, or of the given page. */
export const trajectoryPath = (id: string, page?: "words" | "upload"): string =>
  `/trajectories/${encodeURIComponent(id)}${page === undefined ? "" : `/${page}`}`;

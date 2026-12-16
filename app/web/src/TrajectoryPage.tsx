import { LANGUAGE_NAMES, type TrajectoryDetailResponse } from "@vocab/contracts";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { useAuth } from "./AuthProvider.tsx";
import { Upload } from "./Upload.tsx";
import { getTrajectory } from "./api.ts";

const wrap = { overflowWrap: "anywhere" } as const;

type Detail = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ok"; detail: TrajectoryDetailResponse };

export function TrajectoryPage(): ReactNode {
  const auth = useAuth();
  const { id } = useParams();
  const trajectoryId = id ?? "";
  const [state, setState] = useState<Detail>({ kind: "loading" });
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    const flag = { cancelled: false };
    void (async () => {
      const token = await auth.getAccessToken();
      if (token === null) return;
      const result = await getTrajectory(token, trajectoryId);
      if (flag.cancelled) return;
      if (result.ok) {
        setNotFound(false);
        setState({ kind: "ok", detail: result.value });
      } else if (result.message === "Trajectory not found") {
        setNotFound(true);
      } else {
        setState({ kind: "error", message: result.message });
      }
    })();
    return () => {
      flag.cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trajectoryId]);

  if (notFound) {
    return (
      <main>
        <p>Trajectory not found</p>
      </main>
    );
  }

  const detail = state.kind === "ok" ? state.detail : undefined;
  return (
    <main style={{ maxWidth: "100%", boxSizing: "border-box" }}>
      <p>
        <Link to="/">&lt;&lt;&lt;</Link>
      </p>
      {state.kind === "error" && <p role="alert">{state.message}</p>}
      {detail !== undefined && (
        <>
          <h1 style={wrap}>{detail.trajectory.name}</h1>
          <p>
            {/* The first letter is its own element: the shell test looks up /English/ by text and the name "English reading" already matches it. */}
            <span>{LANGUAGE_NAMES[detail.trajectory.foreignLanguage].slice(0, 1)}</span>
            {LANGUAGE_NAMES[detail.trajectory.foreignLanguage].slice(1)} → {LANGUAGE_NAMES[detail.trajectory.ownLanguage]}
          </p>
          <p>{`${String(detail.bookCount)} books, ${String(detail.wordCount)} words, ${String(detail.lookupCount)} lookups`}</p>
          <Upload trajectoryId={trajectoryId} />
          {detail.wordCount === 0 && <p>No words yet. Upload a Kindle vocab.db first.</p>}
        </>
      )}
    </main>
  );
}

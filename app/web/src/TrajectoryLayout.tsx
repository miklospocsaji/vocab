import { LANGUAGE_NAMES, type TrajectoryDetailResponse } from "@vocab/contracts";
import type { ReactNode } from "react";
import { Link, Outlet, useMatch, useOutletContext } from "react-router";
import type { TrajectoryPageContext, TrajectoryState } from "./trajectory.ts";
import "./TrajectoryLayout.css";

function BackLink(): ReactNode {
  return (
    <Link className="trajectory-back" to="/">
      All trajectories
    </Link>
  );
}

function Heading({ detail }: { detail: TrajectoryDetailResponse }): ReactNode {
  /** Practice has the large title, Words and Upload the smaller one. */
  const isPractice = useMatch("/trajectories/:id") !== null;
  const { name, foreignLanguage, ownLanguage } = detail.trajectory;
  const languages = `${LANGUAGE_NAMES[foreignLanguage]} → ${LANGUAGE_NAMES[ownLanguage]}`;
  return (
    <div className={isPractice ? "head" : "head trajectory-slim"}>
      <BackLink />
      <h1>{name}</h1>
      <p className="quiet">
        {languages !== name && (
          <>
            <span>{languages}</span>.{" "}
          </>
        )}
        <span>{`${String(detail.bookCount)} books, ${String(detail.wordCount)} words, ${String(detail.lookupCount)} lookups`}</span>
      </p>
    </div>
  );
}

/** What Practice, Words and Upload share: the heading, and what is shown while there are no details. */
export function TrajectoryLayout(): ReactNode {
  const trajectory = useOutletContext<TrajectoryState>();
  const { detail, error, notFound } = trajectory;

  if (notFound) {
    return (
      <main className="page trajectory">
        <h1>Trajectory not found</h1>
        <p>It may have been deleted, or the address is wrong.</p>
        <div className="row">
          <Link className="btn main" to="/">
            All trajectories
          </Link>
        </div>
      </main>
    );
  }

  const message = error !== undefined && (
    <p className="msg bad" role="alert">
      {error}
    </p>
  );
  if (detail === undefined) {
    return (
      <main className="page trajectory">
        {error === undefined ? (
          <p className="trajectory-lead" role="status">
            Loading…
          </p>
        ) : (
          <>
            <BackLink />
            {message}
          </>
        )}
      </main>
    );
  }
  return (
    <main className="page trajectory">
      <Heading detail={detail} />
      {message}
      <Outlet context={{ ...trajectory, detail } satisfies TrajectoryPageContext} />
    </main>
  );
}

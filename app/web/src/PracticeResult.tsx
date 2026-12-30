import type { PracticeResult } from "@vocab/contracts";
import type { ReactNode } from "react";
import { Link } from "react-router";

/** The result of an ended session, from the API's counts, and the way back to the trajectory. */
export function SessionResult({ result, trajectoryId }: { result: PracticeResult; trajectoryId: string }): ReactNode {
  const { words, answered, right, wrong, dontKnow, hints } = result;
  const counts = [
    { name: "right", count: right },
    { name: "wrong", count: wrong },
    { name: "don't know", count: dontKnow },
    { name: hints === 1 ? "hint" : "hints", count: hints },
  ];
  const sentence = counts.map(({ name, count }) => `${String(count)} ${name}`).join(", ");
  /** A part of the bar, as a share of all words of the session: the unanswered ones leave it empty. */
  const share = (count: number): { width: string } => ({ width: `${String((count / words) * 100)}%` });
  return (
    <>
      <h1>{answered === words ? "Set finished" : "Practice ended"}</h1>
      <p className="practice-result">{`${String(answered)} of ${String(words)} words: ${sentence}`}</p>
      <div className="bar practice-bar" aria-hidden="true">
        <i className="practice-bar-right" style={share(right)} />
        <i className="practice-bar-wrong" style={share(wrong)} />
        <i className="practice-bar-dont-know" style={share(dontKnow)} />
      </div>
      <dl className="practice-counts">
        {counts.map(({ name, count }) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{count}</dd>
          </div>
        ))}
      </dl>
      <div className="row">
        <Link className="btn main" to={`/trajectories/${encodeURIComponent(trajectoryId)}`}>
          Back to the trajectory
        </Link>
      </div>
    </>
  );
}

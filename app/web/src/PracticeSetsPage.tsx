import type { PracticeSet } from "@vocab/contracts";
import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import { Link, useNavigate } from "react-router";
import { useAuth } from "./AuthProvider.tsx";
import { createPracticeSet, deletePracticeSet, listPracticeSets, startPracticeSession } from "./api.ts";
import { formatDate } from "./dates.ts";
import { trajectoryPath, useTrajectoryPage } from "./trajectory.ts";

// A trajectory's Practice page: the list of its practice sets, and the form that creates a set of random
// translated words. The page of a running session is `PracticePage`.

/** The numbers of words that a press fills in. */
const SHORTCUTS = [10, 20, 30] as const;

const wordsText =(n: number): string => (n === 1 ? "word" : "words");

/** One set of the list. `onDeleted` is called once the API has deleted it. */
function PracticeSetItem({
  trajectoryId,
  set,
  onDeleted,
}: {
  trajectoryId: string;
  set: PracticeSet;
  onDeleted: () => void;
}): ReactNode {
  const auth = useAuth();
  const navigate = useNavigate();
  const [starting, setStarting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const open = (sessionId: string): void => {
    void navigate(`${trajectoryPath(trajectoryId)}/practice/${encodeURIComponent(sessionId)}`);
  };

  const start = async (): Promise<void> => {
    setStarting(true);
    setError(undefined);
    const token = await auth.getAccessToken();
    const result = token === null ? undefined : await startPracticeSession(token, trajectoryId, set.id);
    // A user who has left the page meanwhile is not taken away from where they are now.
    if (!mounted.current) return;
    setStarting(false);
    if (result?.ok === true) open(result.value.id);
    else setError(result?.message);
  };

  const remove = async (): Promise<void> => {
    setDeleting(true);
    setError(undefined);
    const token = await auth.getAccessToken();
    const result = token === null ? undefined : await deletePracticeSet(token, trajectoryId, set.id);
    setDeleting(false);
    if (result?.ok === true) onDeleted();
    else setError(result?.message);
  };

  const { unfinishedSessionId } = set;
  return (
    <li>
      <div className="line">
        <div>
          <p className="name">{set.name}</p>
          <p className="quiet">
            <span>{`${String(set.wordCount)} ${wordsText(set.wordCount)}`}</span>, <span>{formatDate(set.createdAt)}</span>
            {unfinishedSessionId !== null && ". Unfinished"}
          </p>
        </div>
        <div className="row">
          {unfinishedSessionId === null ? (
            <button type="button" className="btn" disabled={starting} onClick={() => void start()}>
              Practise
            </button>
          ) : (
            // Opens the session without a start request, so it can never start a new one.
            <button
              type="button"
              className="btn main"
              onClick={() => {
                open(unfinishedSessionId);
              }}
            >
              Continue
            </button>
          )}
          {/* The focus stays here when the confirmation opens, so Enter pressed twice cannot delete. */}
          <button
            ref={deleteButton}
            type="button"
            className="link"
            disabled={deleting}
            onClick={() => {
              setConfirming(true);
            }}
          >
            Delete
          </button>
        </div>
      </div>
      {confirming && (
        <div className="ask" role="group" aria-label="Confirm the deletion">
          <p>{`Delete practice set ${set.name}?`}</p>
          <div className="row">
            <button type="button" className="btn dont" disabled={deleting} onClick={() => void remove()}>
              Yes, delete
            </button>
            <button
              type="button"
              className="btn"
              disabled={deleting}
              onClick={() => {
                setConfirming(false);
                setError(undefined);
                deleteButton.current?.focus();
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {error !== undefined && (
        <p className="msg bad" role="alert">
          {error}
        </p>
      )}
    </li>
  );
}

/** Reads the sets each time it is opened, so it follows what was translated on Words meanwhile. */
export function PracticeSetsPage(): ReactNode {
  const auth = useAuth();
  const { detail, loading } = useTrajectoryPage();
  const trajectoryId = detail.trajectory.id;
  /** How many words there are to choose from; undefined until the API has said it. */
  const [translatedWordCount, setTranslatedWordCount] = useState<number | undefined>(undefined);
  /** Newest first, as the API lists them. */
  const [sets, setSets] = useState<readonly PracticeSet[]>([]);
  /** Rises with each set created or deleted here: the list is read again, and an older answer to it ignored. */
  const [changes, setChanges] = useState(0);
  const [loadError, setLoadError] = useState<string | undefined>(undefined);
  const [wordCount, setWordCount] = useState("");
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | undefined>(undefined);

  useEffect(() => {
    const flag = { cancelled: false };
    void (async () => {
      const token = await auth.getAccessToken();
      if (token === null) return;
      const result = await listPracticeSets(token, trajectoryId);
      if (flag.cancelled) return;
      if (result.ok) {
        setTranslatedWordCount(result.value.translatedWordCount);
        setSets(result.value.sets);
      }
      setLoadError(result.ok ? undefined : result.message);
    })();
    return () => {
      flag.cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trajectoryId, changes]);

  /** Shows a change of the list at once, before the list has been read again. */
  const changeSets = (change: (current: readonly PracticeSet[]) => readonly PracticeSet[]): void => {
    setSets(change);
    setChanges((n) => n + 1);
  };

  const create = async (): Promise<void> => {
    setCreating(true);
    setCreateError(undefined);
    const token = await auth.getAccessToken();
    // Only an empty field is left out: the API judges everything else, also a name of only spaces.
    const request = { ...(wordCount === "" ? {} : { wordCount: Number(wordCount) }), ...(name === "" ? {} : { name }) };
    const result = token === null ? undefined : await createPracticeSet(token, trajectoryId, request);
    setCreating(false);
    if (result?.ok === true) {
      const created = result.value;
      setWordCount("");
      setName("");
      // A list read while the set was being created can hold it already.
      changeSets((current) => [created, ...current.filter((s) => s.id !== created.id)]);
    } else setCreateError(result?.message);
  };

  const onSubmit = (event: SyntheticEvent): void => {
    event.preventDefault();
    void create();
  };

  /** The sets, or why there are none and what to do next; nothing while that is not known. */
  const list = (): ReactNode => {
    if (loadError !== undefined) {
      return (
        <p className="msg bad" role="alert">
          {loadError}
        </p>
      );
    }
    if (sets.length > 0) {
      return (
        <ul className="items">
          {sets.map((set) => (
            <PracticeSetItem
              key={set.id}
              trajectoryId={trajectoryId}
              set={set}
              onDeleted={() => {
                changeSets((current) => current.filter((s) => s.id !== set.id));
              }}
            />
          ))}
        </ul>
      );
    }
    if (translatedWordCount !== undefined && translatedWordCount > 0) {
      return <p>No sets yet. Create one from random translated words.</p>;
    }
    // Right after a first upload, the details that are read again can bring words.
    if (detail.wordCount === 0 && !loading) {
      return (
        <>
          <p>No words yet. Upload a Kindle vocab.db first.</p>
          <div className="row">
            <Link className="btn main" to={trajectoryPath(trajectoryId, "upload")}>
              Upload words
            </Link>
          </div>
        </>
      );
    }
    if (translatedWordCount === 0) {
      return (
        <>
          <p>Translate some words first.</p>
          <div className="row">
            <Link className="btn main" to={trajectoryPath(trajectoryId, "words")}>
              Go to words
            </Link>
          </div>
        </>
      );
    }
    return null;
  };

  const disabled = translatedWordCount === undefined || translatedWordCount === 0;
  return (
    <div className="two">
      <div className="stack">
        <h2>Practice sets</h2>
        {list()}
      </div>
      {/* `noValidate`: the API's messages are shown instead of the browser's. */}
      <form className="sheet" noValidate onSubmit={onSubmit}>
        <h2>New set</h2>
        {translatedWordCount !== undefined && (
          <p className="quiet">
            {translatedWordCount === 0
              ? "Translate some words first."
              : `Random words from your ${String(translatedWordCount)} translated ${wordsText(translatedWordCount)}.`}
          </p>
        )}
        <label className="field">
          Number of words
          <input
            type="number"
            inputMode="numeric"
            disabled={disabled}
            value={wordCount}
            onChange={(e) => {
              setWordCount(e.target.value);
            }}
          />
        </label>
        <div className="row">
          {SHORTCUTS.map((count) => (
            <button
              key={count}
              type="button"
              className="btn small"
              disabled={translatedWordCount === undefined || translatedWordCount < count}
              onClick={() => {
                setWordCount(String(count));
              }}
            >
              {count}
            </button>
          ))}
        </div>
        <label className="field">
          Name
          <input
            type="text"
            placeholder="20 random words"
            disabled={disabled}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
            }}
          />
        </label>
        <button type="submit" className="btn main" disabled={disabled || creating}>
          Create set
        </button>
        {createError !== undefined && (
          <p className="msg bad" role="alert">
            {createError}
          </p>
        )}
      </form>
    </div>
  );
}

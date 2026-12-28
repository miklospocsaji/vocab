import type { PracticeSet } from "@vocab/contracts";
import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import { useNavigate } from "react-router";
import { useAuth } from "./AuthProvider.tsx";
import { createPracticeSet, deletePracticeSet, listPracticeSets, startPracticeSession } from "./api.ts";
import { formatDate } from "./dates.ts";

// The "Practice" section of the trajectory page: the form that creates a set of random translated words,
// and the list of the sets.

const wrap = { overflowWrap: "anywhere" } as const;
const control = { minHeight: 44, maxWidth: "100%", boxSizing: "border-box" } as const;
const buttonRow = { display: "flex", flexWrap: "wrap", gap: 8 } as const;

const wordsText = (n: number): string => (n === 1 ? "word" : "words");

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
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const open = (sessionId: string): void => {
    void navigate(`/trajectories/${encodeURIComponent(trajectoryId)}/practice/${encodeURIComponent(sessionId)}`);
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
    <li style={{ marginBottom: 16 }}>
      <strong style={{ ...wrap, display: "block" }}>{set.name}</strong>
      <p style={{ margin: "4px 0" }}>
        <span>{`${String(set.wordCount)} ${wordsText(set.wordCount)}`}</span>, <span>{formatDate(set.createdAt)}</span>
      </p>
      <div style={buttonRow}>
        {unfinishedSessionId === null ? (
          <button type="button" style={control} disabled={starting} onClick={() => void start()}>
            Practise
          </button>
        ) : (
          // Opens the session without a start request, so it can never start a new one.
          <button
            type="button"
            style={control}
            onClick={() => {
              open(unfinishedSessionId);
            }}
          >
            Continue
          </button>
        )}
        <button
          type="button"
          style={control}
          onClick={() => {
            setConfirming(true);
          }}
        >
          Delete
        </button>
      </div>
      {confirming && (
        <div role="group" aria-label="Confirm the deletion">
          <p style={wrap}>{`Delete practice set ${set.name}?`}</p>
          <div style={buttonRow}>
            <button type="button" style={control} disabled={deleting} onClick={() => void remove()}>
              Yes, delete
            </button>
            <button
              type="button"
              style={control}
              disabled={deleting}
              onClick={() => {
                setConfirming(false);
                setError(undefined);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {error !== undefined && (
        <p role="alert" style={wrap}>
          {error}
        </p>
      )}
    </li>
  );
}

/** `refreshKey` changes when the trajectory may have new translations: the section then reads them again. */
export function PracticeSection({ trajectoryId, refreshKey }: { trajectoryId: string; refreshKey: number }): ReactNode {
  const auth = useAuth();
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
  }, [trajectoryId, refreshKey, changes]);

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

  const disabled = translatedWordCount === undefined || translatedWordCount === 0;
  return (
    <section>
      <h2>Practice</h2>
      {/* Not an alert: the rest of the page works without the section. */}
      {loadError !== undefined && <p style={wrap}>{loadError}</p>}
      {translatedWordCount !== undefined && (
        <p>
          {translatedWordCount === 0
            ? "Translate some words first."
            : `${String(translatedWordCount)} translated ${wordsText(translatedWordCount)}`}
        </p>
      )}
      {/* `noValidate`: the API's messages are shown instead of the browser's. */}
      <form noValidate onSubmit={onSubmit}>
        <p>
          <label>
            Number of words{" "}
            <input
              type="number"
              style={control}
              disabled={disabled}
              value={wordCount}
              onChange={(e) => {
                setWordCount(e.target.value);
              }}
            />
          </label>
        </p>
        <p>
          <label>
            Name{" "}
            <input
              type="text"
              style={control}
              disabled={disabled}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
            />
          </label>
        </p>
        <button type="submit" style={control} disabled={disabled || creating}>
          Create set
        </button>
        {createError !== undefined && (
          <p role="alert" style={wrap}>
            {createError}
          </p>
        )}
      </form>
      {sets.length > 0 && (
        <ul style={{ paddingLeft: 16 }}>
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
      )}
    </section>
  );
}

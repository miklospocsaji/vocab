import { useEffect, useState, type ReactNode, type SyntheticEvent } from "react";
import { useAuth } from "./AuthProvider.tsx";
import { createPracticeSet, listPracticeSets } from "./api.ts";

// The "Practice" section of the trajectory page: the form that creates a set of random translated words.

const wrap = { overflowWrap: "anywhere" } as const;
const control = { minHeight: 44, maxWidth: "100%", boxSizing: "border-box" } as const;

const countText = (n: number): string => `${String(n)} translated ${n === 1 ? "word" : "words"}`;

/** `refreshKey` changes when the trajectory may have new translations: the section then reads them again. */
export function PracticeSection({ trajectoryId, refreshKey }: { trajectoryId: string; refreshKey: number }): ReactNode {
  const auth = useAuth();
  /** How many words there are to choose from; undefined until the API has said it. */
  const [translatedWordCount, setTranslatedWordCount] = useState<number | undefined>(undefined);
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
      if (result.ok) setTranslatedWordCount(result.value.translatedWordCount);
      setLoadError(result.ok ? undefined : result.message);
    })();
    return () => {
      flag.cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trajectoryId, refreshKey]);

  const create = async (): Promise<void> => {
    setCreating(true);
    setCreateError(undefined);
    const token = await auth.getAccessToken();
    // Only an empty field is left out: the API judges everything else, also a name of only spaces.
    const request = { ...(wordCount === "" ? {} : { wordCount: Number(wordCount) }), ...(name === "" ? {} : { name }) };
    const result = token === null ? undefined : await createPracticeSet(token, trajectoryId, request);
    setCreating(false);
    if (result?.ok === true) {
      setWordCount("");
      setName("");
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
        <p>{translatedWordCount === 0 ? "Translate some words first." : countText(translatedWordCount)}</p>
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
    </section>
  );
}

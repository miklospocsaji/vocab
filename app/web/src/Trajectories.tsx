import { LANGUAGE_CODES, LANGUAGE_NAMES, Language, type Trajectory } from "@vocab/contracts";
import { useEffect, useState, type SyntheticEvent } from "react";
import { useAuth } from "./AuthProvider.tsx";
import { createTrajectory, listTrajectories } from "./api.ts";

const control = { maxWidth: "100%", boxSizing: "border-box" } as const;
const wrap = { overflowWrap: "anywhere" } as const;

export function Trajectories() {
  const auth = useAuth();
  const [items, setItems] = useState<Trajectory[] | undefined>(undefined);
  const [foreign, setForeign] = useState<Language>("en");
  const [own, setOwn] = useState<Language>("hu");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);

  useEffect(() => {
    const state = { cancelled: false };
    void (async () => {
      const token = await auth.getAccessToken();
      if (token === null) return;
      const result = await listTrajectories(token);
      if (state.cancelled) return;
      if (result.ok) setItems(result.value);
      else setError(result.message);
    })();
    return () => {
      state.cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onSubmit(event: SyntheticEvent) {
    event.preventDefault();
    setError(undefined);
    const token = await auth.getAccessToken();
    if (token === null) return;
    const trimmed = name.trim();
    const result = await createTrajectory(token, {
      foreignLanguage: foreign,
      ownLanguage: own,
      ...(trimmed === "" ? {} : { name: trimmed }),
    });
    if (result.ok) {
      setItems((current) => [...(current ?? []), result.value]);
      setName("");
    } else {
      setError(result.message);
    }
  }

  return (
    <section>
      <h2>Trajectories</h2>
      {items !== undefined &&
        (items.length === 0 ? (
          <p>No trajectories yet</p>
        ) : (
          <ul>
            {items.map((t) => (
              <li key={t.id}>
                <span style={wrap}>{t.name}</span>{" "}
                <span>
                  {LANGUAGE_NAMES[t.foreignLanguage]} → {LANGUAGE_NAMES[t.ownLanguage]}
                </span>
              </li>
            ))}
          </ul>
        ))}
      <form onSubmit={(e) => void onSubmit(e)}>
        <p>
          <label>
            Foreign language{" "}
            <select
              style={control}
              value={foreign}
              onChange={(e) => {
                setForeign(Language.parse(e.target.value));
              }}
            >
              {LANGUAGE_CODES.map((code) => (
                <option key={code} value={code}>
                  {LANGUAGE_NAMES[code]}
                </option>
              ))}
            </select>
          </label>
        </p>
        <p>
          <label>
            Your language{" "}
            <select
              style={control}
              value={own}
              onChange={(e) => {
                setOwn(Language.parse(e.target.value));
              }}
            >
              {LANGUAGE_CODES.map((code) => (
                <option key={code} value={code}>
                  {LANGUAGE_NAMES[code]}
                </option>
              ))}
            </select>
          </label>
        </p>
        <p>
          <label>
            Name{" "}
            <input
              type="text"
              style={control}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
            />
          </label>
        </p>
        <button type="submit">Create</button>
        {error !== undefined && <p role="alert">{error}</p>}
      </form>
    </section>
  );
}

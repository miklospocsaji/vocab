import { LANGUAGE_CODES, LANGUAGE_NAMES, Language, type Trajectory } from "@vocab/contracts";
import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { Link } from "react-router";
import { useAuth } from "./AuthProvider.tsx";
import { createTrajectory, deleteTrajectory, listTrajectories, renameTrajectory } from "./api.ts";
import { trajectoryPath } from "./trajectory.ts";
import "./Trajectories.css";

function Row(props: { item: Trajectory; onChange: (t: Trajectory) => void; onDeleted: (id: string) => void }) {
  const auth = useAuth();
  const t = props.item;
  const [mode, setMode] = useState<"idle" | "renaming" | "deleting">("idle");
  const [draft, setDraft] = useState(t.name);
  const [error, setError] = useState<string | undefined>(undefined);
  /** A deletion is running: the row's buttons are disabled, so that it is sent only once. */
  const [busy, setBusy] = useState(false);
  const renameButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  /** The rename form is closing: "Rename" gets the focus as soon as it is rendered again. */
  const focusRename = useRef(false);

  useEffect(() => {
    // Cleared at every change of mode, so that it never moves the focus at a later one.
    const wanted = focusRename.current;
    focusRename.current = false;
    if (wanted && mode === "idle") renameButton.current?.focus();
  }, [mode]);

  function show(next: typeof mode) {
    setMode(next);
    setError(undefined);
  }

  async function save() {
    setError(undefined);
    const token = await auth.getAccessToken();
    if (token === null) return;
    const result = await renameTrajectory(token, t.id, draft);
    if (result.ok) {
      focusRename.current = true;
      setMode("idle");
      props.onChange(result.value);
    } else {
      setError(result.message);
    }
  }

  async function remove() {
    setBusy(true);
    setError(undefined);
    const token = await auth.getAccessToken();
    const result = token === null ? undefined : await deleteTrajectory(token, t.id);
    setBusy(false);
    if (result?.ok === true) props.onDeleted(t.id);
    else setError(result?.message);
  }

  return (
    <li>
      {mode === "renaming" ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label className="field">
            Name
            <input
              type="text"
              autoFocus
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
              }}
            />
          </label>
          <div className="row">
            <button type="submit" className="btn main">
              Save
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                focusRename.current = true;
                show("idle");
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="line">
          <div>
            <Link className="name trajectories-name" to={trajectoryPath(t.id)}>
              {t.name}
            </Link>
            <p className="quiet">
              {LANGUAGE_NAMES[t.foreignLanguage]} → {LANGUAGE_NAMES[t.ownLanguage]}
            </p>
          </div>
          <div className="row">
            <Link className="btn small" to={trajectoryPath(t.id, "upload")}>
              Upload
            </Link>
            <button
              ref={renameButton}
              type="button"
              className="link"
              disabled={busy}
              onClick={() => {
                setDraft(t.name);
                show("renaming");
              }}
            >
              Rename
            </button>
            {/* The focus stays here when the confirmation opens, so Enter pressed twice cannot delete. */}
            <button
              ref={deleteButton}
              type="button"
              className="link"
              disabled={busy}
              onClick={() => {
                show("deleting");
              }}
            >
              Delete
            </button>
          </div>
        </div>
      )}
      {mode === "deleting" && (
        <div className="ask" role="group" aria-label="Confirm the deletion">
          <p>{`Delete trajectory ${t.name}? Its words, translations and practice go with it.`}</p>
          <div className="row">
            <button type="button" className="btn dont" disabled={busy} onClick={() => void remove()}>
              Yes, delete
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => {
                show("idle");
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

export function Trajectories() {
  const auth = useAuth();
  const [items, setItems] = useState<Trajectory[] | undefined>(undefined);
  const [foreign, setForeign] = useState<Language>("en");
  const [own, setOwn] = useState<Language>("hu");
  const [name, setName] = useState("");
  const [loadError, setLoadError] = useState<string | undefined>(undefined);
  const [createError, setCreateError] = useState<string | undefined>(undefined);

  useEffect(() => {
    const state = { cancelled: false };
    void (async () => {
      const token = await auth.getAccessToken();
      if (token === null) return;
      const result = await listTrajectories(token);
      if (state.cancelled) return;
      if (result.ok) setItems(result.value);
      else setLoadError(result.message);
    })();
    return () => {
      state.cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onSubmit(event: SyntheticEvent) {
    event.preventDefault();
    setCreateError(undefined);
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
      setCreateError(result.message);
    }
  }

  return (
    <main className="page trajectories">
      <h1>Trajectories</h1>
      <div className="two">
        <div className="stack">
          {loadError !== undefined && (
            <p className="msg bad" role="alert">
              {loadError}
            </p>
          )}
          {items?.length === 0 && loadError === undefined && (
            <p className="trajectories-empty">
              No trajectories yet. Create one for each language you read in, then upload your Kindle&apos;s words into
              it.
            </p>
          )}
          {items !== undefined && items.length > 0 && (
            <ul className="items">
              {items.map((t) => (
                <Row
                  key={t.id}
                  item={t}
                  onChange={(u) => {
                    setItems((cur) => (cur ?? []).map((x) => (x.id === u.id ? u : x)));
                  }}
                  onDeleted={(id) => {
                    setItems((cur) => (cur ?? []).filter((x) => x.id !== id));
                  }}
                />
              ))}
            </ul>
          )}
        </div>
        <form className="sheet" onSubmit={(e) => void onSubmit(e)}>
          <h2>New trajectory</h2>
          <label className="field">
            Foreign language
            <select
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
          <label className="field">
            Your language
            <select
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
          <label className="field">
            Name
            <input
              type="text"
              placeholder={`${LANGUAGE_NAMES[foreign]} → ${LANGUAGE_NAMES[own]}`}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
            />
          </label>
          <button type="submit" className="btn main">
            Create
          </button>
          {createError !== undefined && (
            <p className="msg bad" role="alert">
              {createError}
            </p>
          )}
        </form>
      </div>
    </main>
  );
}

import { LANGUAGE_CODES, LANGUAGE_NAMES, Language, type Trajectory } from "@vocab/contracts";
import { useEffect, useState, type SyntheticEvent } from "react";
import { Link, useInRouterContext } from "react-router";
import { useAuth } from "./AuthProvider.tsx";
import { Upload } from "./Upload.tsx";
import { createTrajectory, deleteTrajectory, listTrajectories, renameTrajectory } from "./api.ts";

const control = { maxWidth: "100%", boxSizing: "border-box" } as const;
const wrap = { overflowWrap: "anywhere" } as const;

// The list is also rendered outside a router (its own tests); there the link is a plain anchor.
function NameLink(props: { id: string; name: string }) {
  const inRouter = useInRouterContext();
  const to = `/trajectories/${props.id}`;
  return inRouter ? <Link to={to}>{props.name}</Link> : <a href={to}>{props.name}</a>;
}

function Row(props: { item: Trajectory; onChange: (t: Trajectory) => void; onDeleted: (id: string) => void }) {
  const auth = useAuth();
  const t = props.item;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(t.name);
  const [error, setError] = useState<string | undefined>(undefined);

  async function save() {
    setError(undefined);
    const token = await auth.getAccessToken();
    if (token === null) return;
    const result = await renameTrajectory(token, t.id, draft);
    if (result.ok) {
      setEditing(false);
      props.onChange(result.value);
    } else {
      setError(result.message);
    }
  }

  async function remove() {
    if (!window.confirm(`Delete trajectory ${t.name}?`)) return;
    const token = await auth.getAccessToken();
    if (token === null) return;
    const result = await deleteTrajectory(token, t.id);
    if (result.ok) props.onDeleted(t.id);
    else setError(result.message);
  }

  return (
    <li>
      {editing ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <input
            type="text"
            aria-label="Name"
            style={{ ...control, display: "block" }}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
            }}
          />
          <button type="submit">Save</button>{" "}
          <button
            type="button"
            onClick={() => {
              setEditing(false);
              setError(undefined);
            }}
          >
            Cancel
          </button>
        </form>
      ) : (
        <div>
          <strong style={{ ...wrap, display: "block" }}>
            <NameLink id={t.id} name={t.name} />
          </strong>
          <span style={{ ...wrap, display: "block" }}>
            {LANGUAGE_NAMES[t.foreignLanguage]} → {LANGUAGE_NAMES[t.ownLanguage]}
          </span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5em" }}>
            <button
              type="button"
              onClick={() => {
                setDraft(t.name);
                setEditing(true);
              }}
            >
              Rename
            </button>
            <button type="button" onClick={() => void remove()}>
              Delete
            </button>
          </div>
        </div>
      )}
      <Upload trajectoryId={t.id} />
      {error !== undefined && <p role="alert" style={wrap}>{error}</p>}
    </li>
  );
}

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

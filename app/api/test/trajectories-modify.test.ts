import { PGlite } from "@electric-sql/pglite";
import { ApiErrorResponse, Trajectory, TrajectoryListResponse } from "@vocab/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/db/db.ts";
import { createPgliteDb } from "../src/db/pglite.ts";
import { handleTrajectories } from "../src/handlers/trajectories.ts";
import { migrate } from "../src/migrate.ts";
import { migrations } from "../src/migrations/index.ts";

let pglite: PGlite;
let db: Db;

beforeEach(async () => {
  pglite = await PGlite.create();
  db = createPgliteDb(pglite);
  await migrate(db, migrations, { reset: false });
});

afterEach(async () => {
  await pglite.close();
});

function call(
  sub: string,
  routeKey: string,
  opts: { id?: string; body?: unknown } = {},
): Promise<{ statusCode: number; headers: Record<string, string>; body: string }> {
  const request: { routeKey: string; id?: string; body?: string } = { routeKey };
  if (opts.id !== undefined) request.id = opts.id;
  if (opts.body !== undefined) request.body = JSON.stringify(opts.body);
  return handleTrajectories(
    db,
    { sub, accessToken: "t" },
    () => Promise.resolve({ sub, email: `${sub}@example.com` }),
    request,
  );
}

async function create(sub: string, body: unknown): Promise<Trajectory> {
  const res = await call(sub, "POST /trajectories", { body });
  expect(res.statusCode).toBe(201);
  return Trajectory.parse(JSON.parse(res.body));
}

const patch = (sub: string, id: string, body: unknown) =>
  call(sub, "PATCH /trajectories/{id}", { id, body });
const del = (sub: string, id: string) => call(sub, "DELETE /trajectories/{id}", { id });
const list = async (sub: string) =>
  TrajectoryListResponse.parse(JSON.parse((await call(sub, "GET /trajectories")).body)).trajectories;

function message(res: { body: string }): string {
  return ApiErrorResponse.parse(JSON.parse(res.body)).message;
}

describe("PATCH and DELETE /trajectories/{id}", () => {
  it("Scenario: Rename changes only the name", async () => {
    const t = await create("sub-1", { foreignLanguage: "en", ownLanguage: "hu", name: "Books" });
    const res = await patch("sub-1", t.id, { name: "Thrillers" });
    expect(res.statusCode).toBe(200);
    const renamed = Trajectory.parse(JSON.parse(res.body));
    expect(renamed).toMatchObject({
      id: t.id,
      name: "Thrillers",
      foreignLanguage: "en",
      ownLanguage: "hu",
      createdAt: t.createdAt,
    });
    expect((await list("sub-1")).map((x) => x.name)).toEqual(["Thrillers"]);
  });

  it("Scenario: Rename with languages in the request is refused with 400", async () => {
    const t = await create("sub-1", { foreignLanguage: "en", ownLanguage: "hu", name: "Books" });
    for (const extra of [{ foreignLanguage: "de" }, { ownLanguage: "fr" }]) {
      const res = await patch("sub-1", t.id, { name: "Changed", ...extra });
      expect(res.statusCode).toBe(400);
      expect(message(res).length).toBeGreaterThan(0);
    }
    expect(await list("sub-1")).toEqual([t]);
  });

  it("Scenario: Duplicate name on rename is refused with 409", async () => {
    await create("sub-1", { foreignLanguage: "en", ownLanguage: "hu", name: "Books" });
    const other = await create("sub-1", { foreignLanguage: "de", ownLanguage: "hu", name: "Novels" });
    const res = await patch("sub-1", other.id, { name: "bOOKS" });
    expect(res.statusCode).toBe(409);
    expect(message(res).length).toBeGreaterThan(0);
    expect((await list("sub-1")).map((x) => x.name)).toEqual(["Books", "Novels"]);
  });

  it("Scenario: Blank name is refused", async () => {
    const t = await create("sub-1", { foreignLanguage: "en", ownLanguage: "hu", name: "Books" });
    const res = await patch("sub-1", t.id, { name: "   " });
    expect(res.statusCode).toBe(400);
    expect(message(res).length).toBeGreaterThan(0);
    expect(await list("sub-1")).toEqual([t]);
  });

  it("Scenario: Name over 60 characters is refused", async () => {
    const t = await create("sub-1", { foreignLanguage: "en", ownLanguage: "hu", name: "Books" });
    const res = await patch("sub-1", t.id, { name: "a".repeat(61) });
    expect(res.statusCode).toBe(400);
    expect(message(res).length).toBeGreaterThan(0);
    expect(await list("sub-1")).toEqual([t]);
  });

  it("Scenario: Delete answers 204 and removes the trajectory", async () => {
    const t = await create("sub-1", { foreignLanguage: "en", ownLanguage: "hu", name: "Books" });
    const keep = await create("sub-1", { foreignLanguage: "de", ownLanguage: "hu", name: "Keep" });
    for (const traj of [t.id, keep.id]) {
      await db.query(
        "INSERT INTO app.trajectory_books (trajectory_id, kindle_id) VALUES (:t::uuid, 'b1')",
        { t: traj },
      );
      await db.query(
        "INSERT INTO app.trajectory_words (trajectory_id, kindle_id) VALUES (:t::uuid, 'w1')",
        { t: traj },
      );
      await db.query(
        "INSERT INTO app.trajectory_lookups (trajectory_id, kindle_id, word_kindle_id, book_kindle_id) VALUES (:t::uuid, 'l1', 'w1', 'b1')",
        { t: traj },
      );
    }
    const res = await del("sub-1", t.id);
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");
    expect(await list("sub-1")).toEqual([keep]);
    for (const table of ["trajectory_books", "trajectory_words", "trajectory_lookups"]) {
      const rows = await db.query<{ trajectory_id: string }>(
        `SELECT trajectory_id FROM app.${table}`,
      );
      expect(rows.map((r) => r.trajectory_id)).toEqual([keep.id]);
    }
  });

  it("Scenario: Another user's trajectory gets 404", async () => {
    const t = await create("sub-1", { foreignLanguage: "en", ownLanguage: "hu", name: "Books" });
    await call("sub-2", "GET /trajectories");
    const renamed = await patch("sub-2", t.id, { name: "Stolen" });
    expect(renamed.statusCode).toBe(404);
    expect(message(renamed).length).toBeGreaterThan(0);
    const deleted = await del("sub-2", t.id);
    expect(deleted.statusCode).toBe(404);
    expect(message(deleted).length).toBeGreaterThan(0);
    expect(await list("sub-1")).toEqual([t]);
  });

  it("Scenario: Unknown trajectory id gets 404", async () => {
    await call("sub-1", "GET /trajectories");
    const unknown = "00000000-0000-4000-8000-000000000000";
    for (const id of [unknown, "not-a-uuid"]) {
      expect((await patch("sub-1", id, { name: "X" })).statusCode).toBe(404);
      expect((await del("sub-1", id)).statusCode).toBe(404);
    }
  });
});

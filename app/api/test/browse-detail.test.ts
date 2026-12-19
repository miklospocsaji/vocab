import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ApiErrorResponse, BROWSE_MESSAGES, TrajectoryDetailResponse } from "@vocab/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/db/db.ts";
import { createPgliteDb } from "../src/db/pglite.ts";
import { handleBrowse } from "../src/handlers/browse.ts";
import { handleUpload } from "../src/handlers/uploads.ts";
import { migrate } from "../src/migrate.ts";
import { migrations } from "../src/migrations/index.ts";

const fixture = (name: string) =>
  new Uint8Array(readFileSync(fileURLToPath(new URL(`../../fixtures/${name}`, import.meta.url))));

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

async function trajectory(sub: string, lang = "en"): Promise<string> {
  const u = await db.query<{ id: string }>(
    "INSERT INTO app.users (sub, email) VALUES (:sub, :email) RETURNING id",
    { sub, email: `${sub}@example.com` },
  );
  const t = await db.query<{ id: string }>(
    "INSERT INTO app.trajectories (user_id, name, foreign_language, own_language) VALUES (:u::uuid, 'T', :f, 'hu') RETURNING id",
    { u: u[0]?.id ?? "", f: lang },
  );
  return t[0]?.id ?? "";
}

function detail(sub: string, id: string) {
  return handleBrowse(db, { sub }, {
    routeKey: "GET /trajectories/{id}",
    rawPath: `/trajectories/${id}`,
    rawQueryString: "",
    id,
  });
}

async function uploaded(): Promise<string> {
  const id = await trajectory("s1");
  const up = await handleUpload(db, { sub: "s1" }, { id, body: fixture("vocab.db") });
  expect(up.statusCode).toBe(200);
  return id;
}

function expectRefusal(res: { statusCode: number; body: string }, status: number, message: string): void {
  expect(res.statusCode).toBe(status);
  expect(ApiErrorResponse.parse(JSON.parse(res.body)).message).toBe(message);
}

describe("handleBrowse: trajectory detail", () => {
  it("Scenario: Trajectory details hold its totals", async () => {
    const id = await uploaded();
    const res = await detail("s1", id);
    expect(res.statusCode).toBe(200);
    const body = TrajectoryDetailResponse.parse(JSON.parse(res.body));
    expect(body.trajectory.id).toBe(id);
    expect(body.bookCount).toBe(4);
    expect(body.wordCount).toBe(640);
    expect(body.lookupCount).toBe(733);
  });

  it("Scenario: Trajectory details list books with their word counts", async () => {
    const id = await uploaded();
    const res = await detail("s1", id);
    expect(res.statusCode).toBe(200);
    const body = TrajectoryDetailResponse.parse(JSON.parse(res.body));
    expect(body.books).toHaveLength(4);
    const titles = body.books.map((b) => b.title ?? "");
    expect(titles).toEqual([...titles].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
    expect(body.books.find((b) => b.title === "Project Hail Mary")?.wordCount).toBe(271);
  });

  it("Scenario: Empty trajectory details hold zero totals", async () => {
    const id = await trajectory("s1");
    const res = await detail("s1", id);
    expect(res.statusCode).toBe(200);
    const body = TrajectoryDetailResponse.parse(JSON.parse(res.body));
    expect(body.bookCount).toBe(0);
    expect(body.wordCount).toBe(0);
    expect(body.lookupCount).toBe(0);
    expect(body.books).toEqual([]);
  });

  it("Scenario: Another user's trajectory details get 404", async () => {
    const id = await uploaded();
    await trajectory("s2");
    expectRefusal(await detail("s2", id), 404, BROWSE_MESSAGES.trajectoryNotFound);
  });

  it("Scenario: Unknown trajectory details get 404", async () => {
    await trajectory("s1");
    expectRefusal(
      await detail("s1", "00000000-0000-4000-8000-000000000000"),
      404,
      BROWSE_MESSAGES.trajectoryNotFound,
    );
    expectRefusal(await detail("s1", "not-a-uuid"), 404, BROWSE_MESSAGES.trajectoryNotFound);
  });
});

import { PGlite } from "@electric-sql/pglite";
import { MeResponse } from "@vocab/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/db/db.ts";
import { createPgliteDb } from "../src/db/pglite.ts";
import { getMe } from "../src/handlers/me.ts";
import { migrate } from "../src/migrate.ts";
import { migrations } from "../src/migrations/index.ts";
import { fetchUserInfo } from "../src/userinfo.ts";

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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function info(sub: string, email: string): (token: string) => Promise<{ sub: string; email: string }> {
  return () => Promise.resolve({ sub, email });
}

function failing(): (token: string) => Promise<{ sub: string; email: string }> {
  return () => Promise.reject(new Error("userInfo down"));
}

describe("GET /me", () => {
  it("Scenario: First call creates the user row", async () => {
    const result = await getMe(db, { sub: "sub-1", accessToken: "t" }, info("sub-1", "a@example.com"));
    expect(result.statusCode).toBe(200);
    const body = MeResponse.parse(JSON.parse(result.body));
    expect(body.email).toBe("a@example.com");
    const rows = await db.query<{ id: string; sub: string; email: string }>("SELECT id, sub, email FROM app.users");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: body.userId, sub: "sub-1", email: "a@example.com" });
  });

  it("Scenario: User id is a generated UUID", async () => {
    const result = await getMe(db, { sub: "sub-1", accessToken: "t" }, info("sub-1", "a@example.com"));
    const body = MeResponse.parse(JSON.parse(result.body));
    expect(body.userId).toMatch(UUID);
    expect(body.userId).not.toBe("sub-1");
  });

  it("Scenario: Email comes from the userInfo endpoint", async () => {
    const fetchFn = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify({ sub: "sub-1", email: "ui@example.com" }), { status: 200 })),
    );
    const userInfo = (token: string): Promise<{ sub: string; email: string }> =>
      fetchUserInfo("https://d.example/oauth2/userInfo", token, fetchFn);
    const result = await getMe(db, { sub: "sub-1", accessToken: "tok-123" }, userInfo);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const call = fetchFn.mock.calls[0] as unknown as [string, RequestInit | undefined];
    expect(call[0]).toBe("https://d.example/oauth2/userInfo");
    expect(new Headers(call[1]?.headers).get("authorization")).toBe("Bearer tok-123");
    expect(MeResponse.parse(JSON.parse(result.body)).email).toBe("ui@example.com");
  });

  it("Scenario: Later calls return the same user id", async () => {
    const first = MeResponse.parse(
      JSON.parse((await getMe(db, { sub: "sub-1", accessToken: "t" }, info("sub-1", "a@example.com"))).body),
    );
    const second = MeResponse.parse(
      JSON.parse((await getMe(db, { sub: "sub-1", accessToken: "t" }, info("sub-1", "a@example.com"))).body),
    );
    expect(second.userId).toBe(first.userId);
    const rows = await db.query<{ id: string }>("SELECT id FROM app.users WHERE sub = 'sub-1'");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe(first.userId);
  });

  it("Scenario: Changed email is updated", async () => {
    const first = MeResponse.parse(
      JSON.parse((await getMe(db, { sub: "sub-1", accessToken: "t" }, info("sub-1", "old@example.com"))).body),
    );
    const second = MeResponse.parse(
      JSON.parse((await getMe(db, { sub: "sub-1", accessToken: "t" }, info("sub-1", "new@example.com"))).body),
    );
    expect(second.email).toBe("new@example.com");
    expect(second.userId).toBe(first.userId);
    const rows = await db.query<{ id: string; email: string }>("SELECT id, email FROM app.users");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: first.userId, email: "new@example.com" });
  });

  it("Scenario: Different subjects get different user ids", async () => {
    const a = MeResponse.parse(
      JSON.parse((await getMe(db, { sub: "sub-1", accessToken: "t" }, info("sub-1", "a@example.com"))).body),
    );
    const b = MeResponse.parse(
      JSON.parse((await getMe(db, { sub: "sub-2", accessToken: "t" }, info("sub-2", "b@example.com"))).body),
    );
    expect(a.userId).not.toBe(b.userId);
  });

  it("Scenario: Failed userInfo call fails GET /me", async () => {
    await db.query("INSERT INTO app.users (sub, email) VALUES ('sub-1', 'old@example.com')");
    const failed = await getMe(db, { sub: "sub-1", accessToken: "t" }, failing());
    expect(failed.statusCode).toBe(502);
    expect(JSON.parse(failed.body)).toEqual({ message: "user info unavailable" });

    const newSub = await getMe(db, { sub: "sub-2", accessToken: "t" }, failing());
    expect(newSub.statusCode).toBe(502);

    const errorStatus = await getMe(db, { sub: "sub-3", accessToken: "t" }, () =>
      fetchUserInfo(
        "https://d.example/oauth2/userInfo",
        "t",
        () => Promise.resolve(new Response("nope", { status: 401 })),
      ),
    );
    expect(errorStatus.statusCode).toBe(502);

    const rows = await db.query<{ sub: string; email: string }>("SELECT sub, email FROM app.users");
    expect(rows).toEqual([{ sub: "sub-1", email: "old@example.com" }]);
  });
});

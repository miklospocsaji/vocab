import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { UPLOAD_MAX_BYTES, UPLOAD_MESSAGES, UploadResponse } from "@vocab/contracts";
import type { VocabImport } from "@vocab/contracts";
import { parseVocabDb, selectVocabForLanguage, VocabImportError } from "../../../domain/src/index.ts";
import { createDataApiDb, dataApiConfigFromEnv } from "../db/data-api.ts";
import type { Db } from "../db/db.ts";
import { findOwnTrajectory, storeUpload } from "../uploads.ts";

// POST /trajectories/{id}/uploads (change add-upload-a-kindle-vocab-db-into-a).

export interface UploadResult extends APIGatewayProxyStructuredResultV2 {
  readonly statusCode: number;
  readonly headers: Record<string, string>;
  readonly body: string;
}

const HEADERS = { "content-type": "application/json", "cache-control": "no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(statusCode: number, value: unknown): UploadResult {
  return { statusCode, headers: HEADERS, body: JSON.stringify(value) };
}

function error(statusCode: number, message: string): UploadResult {
  return json(statusCode, { message });
}

type Parsed = { ok: true; value: VocabImport } | { ok: false; message: string };

async function parseBytes(body: Uint8Array): Promise<Parsed> {
  const dir = await mkdtemp(join(tmpdir(), "vocab-upload-"));
  try {
    const path = join(dir, "vocab.db");
    await writeFile(path, body);
    return { ok: true, value: parseVocabDb(path) };
  } catch (cause) {
    console.error("The vocab.db could not be parsed", cause);
    if (cause instanceof VocabImportError) {
      if (cause.code === "not-sqlite" || cause.code === "missing-table") {
        return { ok: false, message: UPLOAD_MESSAGES.notVocabDb };
      }
      if (cause.code === "no-lookups") return { ok: false, message: UPLOAD_MESSAGES.noLookups };
    }
    return { ok: false, message: UPLOAD_MESSAGES.damaged };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function handleUpload(
  db: Db,
  caller: { sub: string },
  request: { id?: string; body: Uint8Array },
): Promise<UploadResult> {
  try {
    const { id, body } = request;
    if (body.byteLength > UPLOAD_MAX_BYTES) return error(413, UPLOAD_MESSAGES.tooLarge);
    if (id === undefined || !UUID.test(id)) return error(404, UPLOAD_MESSAGES.trajectoryNotFound);
    const trajectory = await findOwnTrajectory(db, caller.sub, id);
    if (trajectory === undefined) return error(404, UPLOAD_MESSAGES.trajectoryNotFound);
    if (body.byteLength === 0) return error(400, UPLOAD_MESSAGES.notVocabDb);
    const parsed = await parseBytes(body);
    if (!parsed.ok) return error(400, parsed.message);
    const selection = selectVocabForLanguage(parsed.value, trajectory.foreignLanguage);
    const added = await storeUpload(db, trajectory.id, selection);
    return json(200, UploadResponse.parse({ ...added, lookupsSkipped: selection.lookupsSkipped }));
  } catch (cause) {
    console.error("Unexpected error", cause);
    return error(500, "internal error");
  }
}

// Built once per container, on the first request.
let db: Db | undefined;

export async function handler(event: APIGatewayProxyEventV2WithJWTAuthorizer): Promise<UploadResult> {
  db ??= createDataApiDb(dataApiConfigFromEnv(process.env));
  const sub = event.requestContext.authorizer.jwt.claims["sub"];
  if (typeof sub !== "string" || sub === "") return error(500, "internal error");
  const raw = event.body ?? "";
  const body = new Uint8Array(Buffer.from(raw, event.isBase64Encoded ? "base64" : "utf8"));
  const request: { id?: string; body: Uint8Array } = { body };
  const id = event.pathParameters?.["id"];
  if (id !== undefined) request.id = id;
  return handleUpload(db, { sub }, request);
}

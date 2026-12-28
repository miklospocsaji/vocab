import {
  AnswerPracticeWordResponse,
  ApiErrorResponse,
  HealthResponse,
  MeResponse,
  PracticeSession,
  PracticeSessionState,
  PracticeSet,
  PracticeSetListResponse,
  Trajectory,
  TrajectoryListResponse,
  UPLOAD_MESSAGES,
  UploadResponse,
  TrajectoryDetailResponse,
  WordLookupsResponse,
  WordPageResponse,
  WordTranslationResponse,
  TranslationRunResponse,
  type AnswerPracticeWordRequest,
  type CreatePracticeSetRequest,
  type CreateTrajectoryRequest,
  type StartTranslationRunRequest,
  type TranslateWordRequest,
} from "@vocab/contracts";

/** `status` is the HTTP status of a failed answer; without one, no answer came or it could not be read. */
export type ApiResult<T> = { ok: true; value: T } | { ok: false; message: string; status?: number };

/** Just above the API's own 30 seconds, so a lost connection becomes a failure the user can retry. */
const SAVE_TIME_LIMIT_MS = 35_000;

/** Sends one request; with `timeLimitMs`, a request that takes longer is given up and fails. */
async function call<T>(
  token: string,
  method: string,
  path: string,
  body: unknown,
  parse: (json: unknown) => T,
  timeLimitMs?: number,
): Promise<ApiResult<T>> {
  const controller = timeLimitMs === undefined ? undefined : new AbortController();
  const timer = controller === undefined ? undefined : setTimeout(() => { controller.abort(); }, timeLimitMs);
  try {
    const headers: Record<string, string> = { accept: "application/json", authorization: `Bearer ${token}` };
    if (body !== undefined) headers["content-type"] = "application/json";
    const response = await fetch(`${import.meta.env.VITE_API_URL}${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(controller === undefined ? {} : { signal: controller.signal }),
    });
    if (!response.ok) {
      const parsed = ApiErrorResponse.safeParse(await response.json().catch(() => undefined));
      return {
        ok: false,
        message: parsed.success ? parsed.data.message : `Something went wrong (status ${String(response.status)})`,
        status: response.status,
      };
    }
    const json: unknown = response.status === 204 ? undefined : await response.json();
    return { ok: true, value: parse(json) };
  } catch {
    return { ok: false, message: "Something went wrong (status 0)" };
  } finally {
    clearTimeout(timer);
  }
}

export function listTrajectories(token: string): Promise<ApiResult<Trajectory[]>> {
  return call(token, "GET", "/trajectories", undefined, (j) => TrajectoryListResponse.parse(j).trajectories);
}

export function createTrajectory(token: string, body: CreateTrajectoryRequest): Promise<ApiResult<Trajectory>> {
  return call(token, "POST", "/trajectories", body, (j) => Trajectory.parse(j));
}

export function renameTrajectory(token: string, id: string, name: string): Promise<ApiResult<Trajectory>> {
  return call(token, "PATCH", `/trajectories/${id}`, { name }, (j) => Trajectory.parse(j));
}

export function deleteTrajectory(token: string, id: string): Promise<ApiResult<null>> {
  return call(token, "DELETE", `/trajectories/${id}`, undefined, () => null);
}

export function getTrajectory(token: string, id: string): Promise<ApiResult<TrajectoryDetailResponse>> {
  return call(token, "GET", `/trajectories/${encodeURIComponent(id)}`, undefined, (j) =>
    TrajectoryDetailResponse.parse(j),
  );
}

export function listWords(
  token: string,
  id: string,
  query: { book?: string | undefined; sort: string; page: number },
): Promise<ApiResult<WordPageResponse>> {
  const params = new URLSearchParams();
  if (query.book !== undefined) params.set("book", query.book);
  params.set("sort", query.sort);
  params.set("page", String(query.page));
  return call(token, "GET", `/trajectories/${encodeURIComponent(id)}/words?${params.toString()}`, undefined, (j) =>
    WordPageResponse.parse(j),
  );
}

export function listWordLookups(
  token: string,
  id: string,
  wordId: string,
  book?: string,
): Promise<ApiResult<WordLookupsResponse>> {
  const params = new URLSearchParams();
  if (book !== undefined) params.set("book", book);
  const qs = params.toString();
  return call(
    token,
    "GET",
    `/trajectories/${encodeURIComponent(id)}/words/${encodeURIComponent(wordId)}/lookups${qs === "" ? "" : `?${qs}`}`,
    undefined,
    (j) => WordLookupsResponse.parse(j),
  );
}

export function getWordTranslation(
  token: string,
  id: string,
  wordId: string,
): Promise<ApiResult<WordTranslationResponse>> {
  return call(
    token,
    "GET",
    `/trajectories/${encodeURIComponent(id)}/words/${encodeURIComponent(wordId)}/translation`,
    undefined,
    (j) => WordTranslationResponse.parse(j),
  );
}

/** Translates a word; with `again`, anew even if it has a translation, which the new one replaces. */
export function translateWord(
  token: string,
  id: string,
  wordId: string,
  { again }: { again: boolean },
): Promise<ApiResult<WordTranslationResponse>> {
  const body: TranslateWordRequest | undefined = again ? { again: true } : undefined;
  return call(
    token,
    "POST",
    `/trajectories/${encodeURIComponent(id)}/words/${encodeURIComponent(wordId)}/translation`,
    body,
    (j) => WordTranslationResponse.parse(j),
  );
}

/** Reads the trajectory's latest translation run; its `run` is null when there never was one. */
export function getTranslationRun(token: string, id: string): Promise<ApiResult<TranslationRunResponse>> {
  return call(token, "GET", `/trajectories/${encodeURIComponent(id)}/translation-run`, undefined, (j) =>
    TranslationRunResponse.parse(j),
  );
}

/** Starts a translation run of the trajectory's words; a refusal carries the API's message. */
export function startTranslationRun(
  token: string,
  id: string,
  body: StartTranslationRunRequest,
): Promise<ApiResult<TranslationRunResponse>> {
  return call(token, "POST", `/trajectories/${encodeURIComponent(id)}/translation-run`, body, (j) =>
    TranslationRunResponse.parse(j),
  );
}

/** Reads the trajectory's practice sets, and how many translated words there are to choose from. */
export function listPracticeSets(token: string, id: string): Promise<ApiResult<PracticeSetListResponse>> {
  return call(token, "GET", `/trajectories/${encodeURIComponent(id)}/practice-sets`, undefined, (j) =>
    PracticeSetListResponse.parse(j),
  );
}

/** Creates a practice set. The body may lack its number of words: the API's refusal then carries the message. */
export function createPracticeSet(
  token: string,
  id: string,
  body: Partial<CreatePracticeSetRequest>,
): Promise<ApiResult<PracticeSet>> {
  return call(token, "POST", `/trajectories/${encodeURIComponent(id)}/practice-sets`, body, (j) => PracticeSet.parse(j));
}

/** Deletes a practice set, and with it its sessions. */
export function deletePracticeSet(token: string, id: string, setId: string): Promise<ApiResult<null>> {
  return call(
    token,
    "DELETE",
    `/trajectories/${encodeURIComponent(id)}/practice-sets/${encodeURIComponent(setId)}`,
    undefined,
    () => null,
  );
}

/** Starts a session of a practice set; the response is the set's unfinished session when it has one. */
export function startPracticeSession(token: string, id: string, setId: string): Promise<ApiResult<PracticeSession>> {
  return call(
    token,
    "POST",
    `/trajectories/${encodeURIComponent(id)}/practice-sets/${encodeURIComponent(setId)}/sessions`,
    undefined,
    (j) => PracticeSession.parse(j),
  );
}

/** Reads a practice session with its words in order; status 404 means the user cannot read it. */
export function getPracticeSession(token: string, id: string, sessionId: string): Promise<ApiResult<PracticeSession>> {
  return call(
    token,
    "GET",
    `/trajectories/${encodeURIComponent(id)}/practice-sessions/${encodeURIComponent(sessionId)}`,
    undefined,
    (j) => PracticeSession.parse(j),
  );
}

/** Sends a word's answer; the response holds the stored one, which is always the word's first. */
export function answerPracticeWord(
  token: string,
  id: string,
  sessionId: string,
  body: AnswerPracticeWordRequest,
): Promise<ApiResult<AnswerPracticeWordResponse>> {
  return call(
    token,
    "POST",
    `/trajectories/${encodeURIComponent(id)}/practice-sessions/${encodeURIComponent(sessionId)}/answers`,
    body,
    (j) => AnswerPracticeWordResponse.parse(j),
    SAVE_TIME_LIMIT_MS,
  );
}

/** Ends a practice session; the response holds its end time and result, also when it had ended before. */
export function endPracticeSession(
  token: string,
  id: string,
  sessionId: string,
): Promise<ApiResult<PracticeSessionState>> {
  return call(
    token,
    "POST",
    `/trajectories/${encodeURIComponent(id)}/practice-sessions/${encodeURIComponent(sessionId)}/end`,
    undefined,
    (j) => PracticeSessionState.parse(j),
    SAVE_TIME_LIMIT_MS,
  );
}

export async function uploadVocab(token: string, trajectoryId: string, file: Blob): Promise<ApiResult<UploadResponse>> {
  const failed = { ok: false, message: UPLOAD_MESSAGES.failed } as const;
  try {
    const response = await fetch(`${import.meta.env.VITE_API_URL}/trajectories/${trajectoryId}/uploads`, {
      method: "POST",
      headers: { accept: "application/json", authorization: `Bearer ${token}`, "content-type": "application/octet-stream" },
      body: file,
    });
    const json: unknown = await response.json().catch(() => undefined);
    if (!response.ok) {
      const parsed = ApiErrorResponse.safeParse(json);
      return parsed.success ? { ok: false, message: parsed.data.message } : failed;
    }
    const parsed = UploadResponse.safeParse(json);
    return parsed.success ? { ok: true, value: parsed.data } : failed;
  } catch {
    return failed;
  }
}

/** `GET /me` with the access token as a bearer token; rejects on any failure. */
export async function fetchMe(accessToken: string, signal?: AbortSignal): Promise<MeResponse> {
  const response = await fetch(`${import.meta.env.VITE_API_URL}/me`, {
    headers: { accept: "application/json", authorization: `Bearer ${accessToken}` },
    ...(signal === undefined ? {} : { signal }),
  });
  if (!response.ok) throw new Error(`GET /me failed with status ${String(response.status)}`);
  return MeResponse.parse(await response.json());
}

// The web app's API client (change add-app-foundations). The API's URL is set at build
// time: `infra:synth` builds each environment with its own `VITE_API_URL`.

export type HealthState = "checking" | HealthResponse["database"];

/**
 * Asks `GET /health` whether the API reaches its database. Anything but a valid
 * `HealthResponse` with `database: "ok"`, including a network error, is "unavailable".
 */
export async function fetchHealth(
  signal?: AbortSignal,
): Promise<{ database: HealthResponse["database"]; commit?: string }> {
  try {
    const response = await fetch(`${import.meta.env.VITE_API_URL}/health`, {
      headers: { accept: "application/json" },
      ...(signal === undefined ? {} : { signal }),
    });
    const body = HealthResponse.safeParse(await response.json());
    if (!body.success) return { database: "unavailable" };
    return { database: response.ok ? body.data.database : "unavailable", commit: body.data.commit };
  } catch {
    return { database: "unavailable" };
  }
}

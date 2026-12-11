import { z } from "zod";

// Learning trajectories (change add-create-list-rename-and-delete): a foreign language (the
// books' language) paired with the learner's own language, owned by one user.

/** The supported languages: ISO 639-1 codes, in the order the web app lists them. */
export const LANGUAGE_CODES = ["en", "de", "fr", "es", "it", "pt", "nl", "hu"] as const;

/** A supported language code. Any other code is invalid input (400). */
export const Language = z.enum(LANGUAGE_CODES, { error: "Choose a supported language" });
export type Language = z.infer<typeof Language>;

/** Each supported language's English name, as the web app shows it and the default name uses. */
export const LANGUAGE_NAMES: Readonly<Record<Language, string>> = {
  en: "English",
  de: "German",
  fr: "French",
  es: "Spanish",
  it: "Italian",
  pt: "Portuguese",
  nl: "Dutch",
  hu: "Hungarian",
};

/** The longest name, counted after trimming. */
export const TRAJECTORY_NAME_MAX = 60;

/** A trajectory's name in a request: trimmed, then 1 to 60 characters. */
export const TrajectoryName = z
  .string({ error: "The name must be text" })
  .trim()
  .min(1, { error: "The name must not be empty" })
  .max(TRAJECTORY_NAME_MAX, { error: `The name must be at most ${String(TRAJECTORY_NAME_MAX)} characters` });
export type TrajectoryName = z.infer<typeof TrajectoryName>;

/**
 * A trajectory as the API returns it. `id` is `app.trajectories.id`; `createdAt` is an ISO 8601
 * UTC timestamp, such as `2026-12-11T10:00:00.000Z`.
 */
export const Trajectory = z.strictObject({
  id: z.uuid(),
  name: z.string().min(1).max(TRAJECTORY_NAME_MAX),
  foreignLanguage: Language,
  ownLanguage: Language,
  createdAt: z.iso.datetime(),
});
export type Trajectory = z.infer<typeof Trajectory>;

/** The body of `GET /trajectories`: the caller's trajectories, oldest first. */
export const TrajectoryListResponse = z.strictObject({
  trajectories: z.array(Trajectory),
});
export type TrajectoryListResponse = z.infer<typeof TrajectoryListResponse>;

/**
 * The body of `POST /trajectories`. Without `name`, the API names the trajectory
 * "<foreign English name> → <own English name>". The two languages must differ.
 * The 201 response body is a `Trajectory`.
 */
export const CreateTrajectoryRequest = z
  .strictObject(
    {
      foreignLanguage: Language,
      ownLanguage: Language,
      name: TrajectoryName.optional(),
    },
    { error: "Unexpected field in the request" },
  )
  .refine((body) => body.foreignLanguage !== body.ownLanguage, {
    error: "The foreign language and your language must differ",
    path: ["ownLanguage"],
  });
export type CreateTrajectoryRequest = z.infer<typeof CreateTrajectoryRequest>;

/**
 * The body of `PATCH /trajectories/{id}`: only the name. A body holding `foreignLanguage` or
 * `ownLanguage` is refused with 400, as is any other extra field. The 200 response body is a
 * `Trajectory`.
 */
export const RenameTrajectoryRequest = z.strictObject(
  { name: TrajectoryName },
  { error: "Only the name of a trajectory can change" },
);
export type RenameTrajectoryRequest = z.infer<typeof RenameTrajectoryRequest>;

/**
 * The body of every 400, 404 and 409 (and 5xx) answer of the trajectory routes: a message the
 * web app shows as it is.
 */
export const ApiErrorResponse = z.strictObject({
  message: z.string().min(1),
});
export type ApiErrorResponse = z.infer<typeof ApiErrorResponse>;

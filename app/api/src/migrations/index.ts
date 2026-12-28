import type { Migration } from "../migrate.ts";
import { createUsers } from "./0001-create-users.ts";
import { createTrajectories } from "./0002-create-trajectories.ts";
import { indexTrajectoryNames } from "./0003-index-trajectory-names.ts";
import { createTrajectoryBooks } from "./0004-create-trajectory-books.ts";
import { createTrajectoryWords } from "./0005-create-trajectory-words.ts";
import { createTrajectoryLookups } from "./0006-create-trajectory-lookups.ts";
import { indexTrajectoryWordsAndLookups } from "./0007-index-trajectory-words-and-lookups.ts";
import { createWordTranslations } from "./0008-create-word-translations.ts";
import { createTranslationRuns } from "./0009-create-translation-runs.ts";
import { createPracticeSets } from "./0010-create-practice-sets.ts";
import { createPracticeSessions } from "./0011-create-practice-sessions.ts";
import { createPracticeAnswers } from "./0012-create-practice-answers.ts";

/**
 * Every migration, in the order they apply (ADR 0007). Append only: never edit, reorder or
 * remove one that has shipped. Each is a module exporting its SQL, so nothing is bundled
 * besides code. The first comes with the first feature that needs a table.
 */
export const migrations: readonly Migration[] = [
  createUsers,
  createTrajectories,
  indexTrajectoryNames,
  createTrajectoryBooks,
  createTrajectoryWords,
  createTrajectoryLookups,
  indexTrajectoryWordsAndLookups,
  createWordTranslations,
  createTranslationRuns,
  createPracticeSets,
  createPracticeSessions,
  createPracticeAnswers,
];

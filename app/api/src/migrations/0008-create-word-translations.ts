import type { Migration } from "../migrate.ts";

export const createWordTranslations: Migration = {
  id: "0008-create-word-translations",
  sql: "SELECT 1",
};

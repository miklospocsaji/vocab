import { readFileSync } from "node:fs";
import { join } from "node:path";

// Vitest leaves imported CSS empty, so a test of a trajectory page's styles puts the stylesheets into the document.

/** The stylesheets of a trajectory's pages, in the order in which `main.tsx` brings them in. */
const FILES = ["design.css", "Header.css", "TrajectoryTabs.css", "TrajectoryLayout.css", "UploadPage.css", "PracticePage.css"];

/**
 * The test DOM has no theme to resolve `light-dark()` with. A test that checks colours names the theme,
 * and then each `light-dark()` becomes that theme's colour.
 */
export function addTrajectoryStyles(theme?: "light" | "dark"): void {
  for (const file of FILES) {
    const css = readFileSync(join(import.meta.dirname, "../src", file), "utf8");
    const style = document.createElement("style");
    style.dataset["test"] = file;
    style.textContent =
      theme === undefined
        ? css
        : css.replaceAll(/light-dark\(\s*([^,()]+?)\s*,\s*([^,()]+?)\s*\)/g, theme === "light" ? "$1" : "$2");
    document.head.append(style);
  }
}

/** For `afterEach`: the document outlives a test. */
export function removeTrajectoryStyles(): void {
  for (const style of document.head.querySelectorAll("style[data-test]")) style.remove();
}

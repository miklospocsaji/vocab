// Screen sizes for tests. The test DOM has no layout, but it answers media queries for this size, both
// in `matchMedia` and in the computed styles of stylesheets that a test puts into the document.
// Stubbing `innerWidth` reaches neither.

type TestWindow = { happyDOM: { setViewport: (size: { width: number; height: number }) => void } };

/** Gives the browser window this size, for `matchMedia` and for the stylesheets. Call it before rendering. */
export function setViewport(width: number, height: number): void {
  (window as unknown as TestWindow).happyDOM.setViewport({ width, height });
  // Without this check, a test for a phone could run on a wide screen and not notice.
  if (window.innerWidth !== width || !window.matchMedia(`(width: ${String(width)}px)`).matches) {
    throw new Error(`The test window is not ${String(width)}px wide`);
  }
}

/** The phone of the specs. */
export const setPhone = (): void => {
  setViewport(390, 844);
};

/** The size the test DOM starts with, for `afterEach`: the window outlives a test. */
export const resetViewport = (): void => {
  setViewport(1024, 768);
};

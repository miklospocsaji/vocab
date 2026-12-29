import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
// Before `App`, which brings in the pages' styles: they must come after `design.css` to win over it.
import "@fontsource-variable/instrument-sans/index.css";
import "@fontsource-variable/newsreader/opsz.css";
import "./design.css";
import { AuthProvider } from "./AuthProvider.tsx";
import { App } from "./App.tsx";

const root = document.getElementById("root");
if (root === null) throw new Error("index.html has no #root");

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);

import type { ReactNode } from "react";
import { useAuth } from "./AuthProvider.tsx";
import { HealthLine, type Health } from "./Health.tsx";
import "./SignInPage.css";

/** What everyone who is not signed in sees, at every address. */
export function SignInPage({ health }: { health: Health }): ReactNode {
  const auth = useAuth();
  return (
    <main className="sign-in">
      <h1>Kindle Vocab</h1>
      <blockquote>
        His <mark>meticulous</mark> paperwork and notes were arrayed in front of him.
      </blockquote>
      <p>Practise the words you looked up on your Kindle.</p>
      {auth.state === "unavailable" && (
        <p className="msg bad" role="alert">
          Sign-in is not available right now.
        </p>
      )}
      <div className="row">
        <button
          type="button"
          className="btn main"
          disabled={auth.state === "unavailable" || auth.state === "loading"}
          onClick={() => void auth.signIn()}
        >
          Sign in
        </button>
      </div>
      <HealthLine health={health} />
    </main>
  );
}

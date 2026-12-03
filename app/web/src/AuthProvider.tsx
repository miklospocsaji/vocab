import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { WebConfig } from "@vocab/contracts";
import { fetchMe } from "./api.ts";
import { authSettings, createAuthClient, signOut, type AuthClient, type CreateAuthClient } from "./auth.ts";
import { loadConfig } from "./config.ts";

export type AuthContextValue = {
  state: "loading" | "signed-out" | "signed-in" | "unavailable";
  email?: string;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  getAccessToken: () => Promise<string | null>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (value === null) throw new Error("useAuth needs an AuthProvider");
  return value;
}

type Session = { state: AuthContextValue["state"]; email?: string };

export function AuthProvider(props: {
  children: ReactNode;
  createClient?: CreateAuthClient;
}): ReactNode {
  const create = props.createClient ?? createAuthClient;
  const [session, setSession] = useState<Session>({ state: "loading" });
  const ref = useRef<{ client: AuthClient; config: WebConfig } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const set = (s: Session) => {
      if (!cancelled) setSession(s);
    };
    const run = async () => {
      let config: WebConfig;
      try {
        config = await loadConfig();
      } catch {
        set({ state: "unavailable" });
        return;
      }
      if (cancelled) return;
      const client = create(authSettings(config, window.location.origin));
      ref.current = { client, config };
      const signedOut = async () => {
        try {
          await client.removeUser();
        } catch {
          // the session is gone either way
        }
        set({ state: "signed-out" });
      };
      client.events.addSilentRenewError(() => {
        void signedOut();
      });
      try {
        const params = new URLSearchParams(window.location.search);
        let user;
        if (params.has("code") && params.has("state")) {
          user = await client.signinCallback();
          window.history.replaceState({}, "", "/");
        } else {
          user = await client.getUser();
          if (user?.expired === true) user = await client.signinSilent();
        }
        if (user === null || user === undefined) {
          set({ state: "signed-out" });
          return;
        }
        try {
          const me = await fetchMe(user.access_token);
          set({ state: "signed-in", email: me.email });
        } catch {
          set({ state: "signed-in" });
        }
      } catch {
        await signedOut();
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
    // The client is created once, at start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      state: session.state,
      ...(session.email === undefined ? {} : { email: session.email }),
      signIn: async () => {
        await ref.current?.client.signinRedirect();
      },
      signOut: async () => {
        const current = ref.current;
        if (current) await signOut(current.client, current.config, window.location.origin);
      },
      getAccessToken: async () => (await ref.current?.client.getUser())?.access_token ?? null,
    }),
    [session],
  );

  return <AuthContext.Provider value={value}>{props.children}</AuthContext.Provider>;
}

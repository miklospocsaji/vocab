import type { ReactNode } from "react";
import type { CreateAuthClient } from "./auth.ts";

export type AuthContextValue = {
  state: "loading" | "signed-out" | "signed-in" | "unavailable";
  email?: string;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  getAccessToken: () => Promise<string | null>;
};

export function useAuth(): AuthContextValue {
  throw new Error("not implemented");
}

// Stub: renders its children only, until the task is implemented.
export function AuthProvider(props: {
  children: ReactNode;
  createClient?: CreateAuthClient;
}): ReactNode {
  return props.children;
}

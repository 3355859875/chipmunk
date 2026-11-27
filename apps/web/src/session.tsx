import type { User } from "@chipmunk/sdk";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { ApiErr, get, post } from "./api";

interface Session {
  user: User | null;
  needsSetup: boolean;
  loaded: boolean;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [s, setS] = useState({ user: null as User | null, needsSetup: false, loaded: false });
  const refresh = useCallback(async () => {
    const { needsSetup } = await get<{ needsSetup: boolean }>("/setup");
    let user: User | null = null;
    if (!needsSetup) {
      try {
        user = (await get<{ user: User }>("/me")).user;
      } catch (e) {
        if (!(e instanceof ApiErr && e.status === 401)) throw e;
      }
    }
    setS({ user, needsSetup, loaded: true });
  }, []);
  const logout = useCallback(async () => {
    await post("/auth/logout");
    setS((x) => ({ ...x, user: null }));
  }, []);
  useEffect(() => {
    refresh().catch(() => setS((x) => ({ ...x, loaded: true })));
  }, [refresh]);
  return <Ctx.Provider value={{ ...s, refresh, logout }}>{children}</Ctx.Provider>;
}

export function useSession() {
  const s = useContext(Ctx);
  if (!s) throw new Error("useSession outside SessionProvider");
  return s;
}

/** The signed-in user; only call where the router guarantees one. */
export const useUser = () => useSession().user!;

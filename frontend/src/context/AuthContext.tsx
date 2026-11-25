import * as React from "react";

import {
  demoSwitchRequest,
  getMeRequest,
  loginRequest,
} from "@/api/auth";
import {
  clearAccessToken,
  getAccessToken,
  setAccessToken,
} from "@/api/client";
import type { User, UserRole } from "@/types/auth";

interface AuthContextValue {
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<User>;
  demoSwitch: (role: UserRole) => Promise<User>;
  logout: () => void;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<User | null>(null);
  const [isLoading, setIsLoading] = React.useState<boolean>(() =>
    Boolean(getAccessToken()),
  );

  React.useEffect(() => {
    const token = getAccessToken();
    if (!token) {
      setIsLoading(false);
      return;
    }

    let isMounted = true;
    getMeRequest()
      .then((currentUser) => {
        if (isMounted) {
          setUser(currentUser);
        }
      })
      .catch(() => {
        clearAccessToken();
        if (isMounted) {
          setUser(null);
        }
      })
      .finally(() => {
        if (isMounted) {
          setIsLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const login = React.useCallback(async (email: string, password: string) => {
    const response = await loginRequest({ email, password });
    setAccessToken(response.access_token);
    setUser(response.user);
    return response.user;
  }, []);

  const demoSwitch = React.useCallback(async (role: UserRole) => {
    const response = await demoSwitchRequest(role);
    setAccessToken(response.access_token);
    setUser(response.user);
    return response.user;
  }, []);

  const logout = React.useCallback(() => {
    clearAccessToken();
    setUser(null);
  }, []);

  const value = React.useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      isAuthenticated: user !== null,
      login,
      demoSwitch,
      logout,
    }),
    [user, isLoading, login, demoSwitch, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth должен использоваться внутри AuthProvider");
  }
  return ctx;
}

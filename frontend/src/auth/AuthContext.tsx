import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useMemo } from "react";

import { api, ApiError } from "../api/client";
import { AuthContext, type AuthValue } from "./auth-context";

const AUTH_QUERY_KEY = ["auth", "me"] as const;

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const authQuery = useQuery({
    queryKey: AUTH_QUERY_KEY,
    queryFn: async () => {
      try {
        return await api.auth.me();
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          return null;
        }
        throw error;
      }
    },
    retry: false,
    staleTime: 30_000,
  });

  useEffect(() => {
    const handleUnauthorized = () => {
      queryClient.setQueryData(AUTH_QUERY_KEY, null);
    };
    window.addEventListener("campus:unauthorized", handleUnauthorized);
    return () => window.removeEventListener("campus:unauthorized", handleUnauthorized);
  }, [queryClient]);

  const value = useMemo<AuthValue>(
    () => ({
      user: authQuery.data ?? null,
      isLoading: authQuery.isPending,
      login: async (payload) => {
        const user = await api.auth.login(payload);
        queryClient.setQueryData(AUTH_QUERY_KEY, user);
        return user;
      },
      logout: async () => {
        try {
          await api.auth.logout();
        } finally {
          queryClient.setQueryData(AUTH_QUERY_KEY, null);
          queryClient.removeQueries({
            predicate: (query) => query.queryKey[0] !== "auth",
          });
        }
      },
    }),
    [authQuery.data, authQuery.isPending, queryClient],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

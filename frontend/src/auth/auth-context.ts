import { createContext } from "react";

import type { LoginInput, User } from "../api/types";

export interface AuthValue {
  user: User | null;
  isLoading: boolean;
  login: (payload: LoginInput) => Promise<User>;
  logout: () => Promise<void>;
}

export const AuthContext = createContext<AuthValue | null>(null);

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";

import { App } from "../App";
import { AuthProvider } from "../auth/AuthContext";

export interface MockRequest {
  url: URL;
  method: string;
  body: unknown;
  init: RequestInit;
}

export type MockFetchHandler = (
  request: MockRequest,
) => Response | Promise<Response>;

export function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export function emptyResponse(status = 204): Response {
  return new Response(null, { status });
}

export function problemResponse(
  status: number,
  title: string,
  detail: string,
): Response {
  return jsonResponse({ title, detail, status }, status);
}

function parseBody(init: RequestInit): unknown {
  if (typeof init.body !== "string" || !init.body) {
    return undefined;
  }
  return JSON.parse(init.body) as unknown;
}

export function mockFetch(handler: MockFetchHandler) {
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
      const rawUrl =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      const url = new URL(rawUrl, "http://localhost");
      return handler({
        url,
        method: (init.method ?? "GET").toUpperCase(),
        body: parseBody(init),
        init,
      });
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

export function renderApp(initialRoute: string) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialRoute]}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

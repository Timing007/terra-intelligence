export class ApiProblemError extends Error {
  code: string;
  title: string;
  status: number;
  correlationId?: string;
  howToFix?: string;

  constructor(payload: {
    code?: string;
    title?: string;
    detail?: string;
    status?: number;
    correlation_id?: string;
    how_to_fix?: string;
  }) {
    super(payload.detail || payload.title || "API request failed");
    this.code = payload.code || "API_ERROR";
    this.title = payload.title || "Request Error";
    this.status = payload.status || 500;
    this.correlationId = payload.correlation_id;
    this.howToFix = payload.how_to_fix;
  }
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token =
    typeof window !== "undefined" ? window.localStorage.getItem("terra_access_token") : null;
  const headers = new Headers(init?.headers || {});
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (!(init?.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`/api/v1${path}`, { ...init, headers });
  if (!res.ok) {
    let errPayload: Record<string, unknown> = {};
    try {
      errPayload = (await res.json()) as Record<string, unknown>;
    } catch {
      errPayload = { detail: res.statusText, status: res.status };
    }
    throw new ApiProblemError(errPayload as never);
  }
  return (await res.json()) as T;
}

export function subscribeJobEvents(
  jobId: string,
  onEvent: (data: {
    id: string;
    status: "queued" | "running" | "succeeded" | "failed" | "cancelled";
    progress: number;
    stage_name: string;
    logs?: string[];
    result?: Record<string, unknown>;
    error_message?: string;
  }) => void
): () => void {
  const es = new EventSource(`/api/v1/jobs/${jobId}/events`);
  es.onmessage = (ev) => {
    try {
      const parsed = JSON.parse(ev.data);
      onEvent(parsed);
      if (["succeeded", "failed", "cancelled"].includes(parsed.status)) {
        es.close();
      }
    } catch {
      // ignore keep-alive
    }
  };
  es.onerror = () => {
    es.close();
  };
  return () => es.close();
}

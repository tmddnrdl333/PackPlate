// Client for the group session endpoints (Project 3, M1).
//
// Lives beside api.ts rather than in it, so PackPlate's original client is
// unchanged. It reuses API_URL and ApiError from there, so errors look the same
// to the pages: the server's `detail` text when it sends one. Every call is a
// GET or a POST, like the rest of the API.
import { API_URL, ApiError } from "./api.ts";
import type {
  GroupSessionView,
  MemberJoined,
  Restrictions,
  SessionCreated,
  SessionMember,
} from "./groupSessions.ts";

async function send<T>(path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers:
        body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(
      "Can’t reach the PackPlate server. Check your connection and try again.",
      0,
      null,
    );
  }
  if (!response.ok) {
    let message = `Something went wrong (${response.status}).`;
    try {
      const payload: unknown = await response.json();
      if (
        typeof payload === "object" &&
        payload !== null &&
        "detail" in payload &&
        typeof payload.detail === "string"
      ) {
        message = payload.detail;
      }
    } catch {
      // keep the generic message
    }
    throw new ApiError(message, response.status, null);
  }
  return (await response.json()) as T;
}

const sessionPath = (code: string) =>
  `/group-sessions/${encodeURIComponent(code)}`;

export const groupApi = {
  create: () => send<SessionCreated>("/group-sessions", {}),

  get: (code: string) => send<GroupSessionView>(sessionPath(code)),

  join: (code: string, nickname: string, restrictions: Restrictions) =>
    send<MemberJoined>(`${sessionPath(code)}/members`, {
      nickname,
      restrictions,
    }),

  // Replaces every field: always send the member's full form.
  updateRestrictions: (
    code: string,
    memberId: number,
    token: string,
    restrictions: Restrictions,
  ) =>
    send<SessionMember>(
      `${sessionPath(code)}/members/${memberId}/restrictions`,
      { token, restrictions },
    ),
};

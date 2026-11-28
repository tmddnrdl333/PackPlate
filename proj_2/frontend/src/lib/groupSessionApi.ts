// Client for the group session endpoints (Project 3, M1).
//
// Lives beside api.ts rather than in it, and sends every request through
// api.ts's own request(), so errors look the same to the pages: the server's
// `detail` text when it sends one. Every call is a GET or a POST, like the
// rest of the API.
import { request } from "./api.ts";
import type {
  GroupSessionView,
  MemberJoined,
  Restrictions,
  SessionCreated,
  SessionMember,
} from "./groupSessions.ts";

const sessionPath = (code: string) =>
  `/group-sessions/${encodeURIComponent(code)}`;

export const groupApi = {
  create: () => request<SessionCreated>("/group-sessions", {}),

  get: (code: string) => request<GroupSessionView>(sessionPath(code)),

  join: (code: string, nickname: string, restrictions: Restrictions) =>
    request<MemberJoined>(`${sessionPath(code)}/members`, {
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
    request<SessionMember>(
      `${sessionPath(code)}/members/${memberId}/restrictions`,
      { token, restrictions },
    ),
};

// Client for the group session endpoints (Project 3, M1).
//
// Lives beside api.ts rather than in it, and sends every request through
// api.ts's own request(), so errors look the same to the pages: the server's
// `detail` text when it sends one. Every call is a GET or a POST, like the
// rest of the API.
//
// A member's token goes in the request body (update) or in the
// X-Group-Member-Token header (get), never in a URL. The server exempts a
// valid member token from its limit on lookups, so members' polls keep
// working when their address has had too many wrong codes.
import { request } from "./api.ts";
import type {
  GroupSessionView,
  MemberJoined,
  Restrictions,
  SessionCreated,
  SessionMember,
} from "./groupSessions.ts";

export const MEMBER_TOKEN_HEADER = "X-Group-Member-Token";

const sessionPath = (code: string) =>
  `/group-sessions/${encodeURIComponent(code)}`;

export const groupApi = {
  create: () => request<SessionCreated>("/group-sessions", {}),

  get: (code: string, memberToken?: string) =>
    request<GroupSessionView>(
      sessionPath(code),
      undefined,
      memberToken ? { [MEMBER_TOKEN_HEADER]: memberToken } : undefined,
    ),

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

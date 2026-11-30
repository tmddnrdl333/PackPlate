"use client";

// Keeps a group session fresh by polling (Project 3, M1). No websockets.
//
// Polls every POLL_INTERVAL_MS while the tab is visible, refreshes as soon as
// it becomes visible again, and stops for good on a 404 (unknown or expired
// group). A failed refresh keeps the last good data and tries again next time.
// Once this browser has joined, polls send its member token (in a header), so
// the server never rate-limits them.
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, errorMessage } from "./api";
import { groupApi } from "./groupSessionApi";
import {
  isGone,
  POLL_INTERVAL_MS,
  ResponseOrder,
  shouldPoll,
  type GroupSessionView,
} from "./groupSessions";

export type GroupSessionState =
  | { status: "loading" }
  | { status: "gone"; message: string }
  | { status: "error"; message: string } // first load failed
  | {
      status: "ready";
      session: GroupSessionView;
      updatedAt: number;
      refreshError: string | null; // last refresh failed; data is from updatedAt
    };

export function useGroupSession(
  code: string,
  memberToken?: string,
): {
  state: GroupSessionState;
  refresh: () => Promise<void>;
} {
  const [state, setState] = useState<GroupSessionState>({ status: "loading" });
  const order = useRef(new ResponseOrder());
  const gone = state.status === "gone";

  const refresh = useCallback(async () => {
    const id = order.current.next();
    try {
      const session = await groupApi.get(code, memberToken);
      if (!order.current.accept(id)) return;
      setState({
        status: "ready",
        session,
        updatedAt: Date.now(),
        refreshError: null,
      });
    } catch (error) {
      if (!order.current.accept(id)) return;
      const message = errorMessage(error);
      if (error instanceof ApiError && isGone(error.status)) {
        setState({ status: "gone", message });
        return;
      }
      setState((previous) =>
        previous.status === "ready"
          ? { ...previous, refreshError: message }
          : previous.status === "gone"
            ? previous
            : { status: "error", message },
      );
    }
  }, [code, memberToken]);

  useEffect(() => {
    if (gone) return; // a 404 ends polling for good
    const poll = () => {
      if (shouldPoll({ hidden: document.hidden, gone: false })) void refresh();
    };
    poll(); // first load, and again whenever code changes
    const timer = window.setInterval(poll, POLL_INTERVAL_MS);
    document.addEventListener("visibilitychange", poll);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [gone, refresh]);

  return { state, refresh };
}

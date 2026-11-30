"use client";

// Project 3, M1: one shared group session at /group/<code>. Everyone joins on
// their own phone; the "where can everyone eat" results come from PackPlate's
// own group filter on the server and refresh by polling.
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ApiError, errorMessage } from "@/lib/api";
import { MAX_NAME_LENGTH } from "@/lib/diet";
import { formatTime } from "@/lib/format";
import { groupApi } from "@/lib/groupSessionApi";
import {
  currentMember,
  describeRestrictions,
  groupPath,
  youPanelView,
  isValidCode,
  joinGroup,
  profileFromMember,
  splitResults,
  toRestrictions,
  type GroupSessionView,
  type JoinOutcome,
  type SessionMember,
} from "@/lib/groupSessions";
import { useHydrated, useSavedProfile } from "@/lib/profileStore";
import type { Profile } from "@/lib/types";
import { useGroupMembership } from "@/lib/useGroupMembership";
import { useGroupSession } from "@/lib/useGroupSession";
import { DistanceSort, useDistanceSort } from "./DistanceSort";
import { ResultCard } from "./GroupBuilder";
import { ProfileFields } from "./ProfileFields";
import { StateMessage } from "./StateMessage";

const NOT_FOUND = "This group doesn’t exist or has expired.";

function StartAnother() {
  return (
    <p className="row-links">
      <Link href="/group">Start a new group</Link>
    </p>
  );
}

// --- Sharing ----------------------------------------------------------------

function ShareBox({ session }: { session: GroupSessionView }) {
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}${groupPath(session.code)}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false); // the link is on screen to copy by hand
    }
  }

  return (
    <section className="panel" aria-labelledby="share-title">
      <h2 id="share-title" className="section-title">
        Group code{" "}
        <span style={{ fontFamily: "monospace", letterSpacing: "0.15em" }}>
          {session.code}
        </span>
      </h2>
      <p className="help">
        Share this link. Anyone with it can join, see who is in the group and
        their restrictions, until {formatTime(session.expires_at)} on{" "}
        {new Date(session.expires_at).toLocaleDateString("en-US", {
          weekday: "long",
        })}
        .
      </p>
      <p style={{ wordBreak: "break-all" }}>
        <a href={link}>{link}</a>
      </p>
      <div className="button-row">
        <button type="button" className="btn btn-outline" onClick={copy}>
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
    </section>
  );
}

// --- Joining and editing ----------------------------------------------------

function JoinForm({
  initial,
  join,
}: {
  initial: Profile;
  join: (nickname: string, profile: Profile) => Promise<JoinOutcome>;
}) {
  const [nickname, setNickname] = useState(initial.name ?? "");
  const [profile, setProfile] = useState<Profile>(initial);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    // Resolves once the refresh listing the new member has landed, so the
    // button never sits on "Joining…" waiting for the next poll.
    const outcome = await join(nickname, profile);
    setBusy(false);
    if (outcome.status === "error") setProblem(outcome.message);
  }

  return (
    <form className="form" onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor="join-nickname">Nickname</label>
        <input
          id="join-nickname"
          className="input"
          value={nickname}
          maxLength={MAX_NAME_LENGTH}
          autoComplete="nickname"
          onChange={(event) => setNickname(event.target.value)}
        />
      </div>
      <ProfileFields idPrefix="join" value={profile} onChange={setProfile} />
      {problem ? (
        <p className="form-error" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="button-row">
        <button type="submit" className="btn" disabled={busy}>
          {busy ? "Joining…" : "Join this group"}
        </button>
      </div>
    </form>
  );
}

function EditForm({
  code,
  member,
  token,
  onSaved,
  onCancel,
  onTokenRejected,
}: {
  code: string;
  member: SessionMember;
  token: string;
  onSaved: () => void;
  onCancel: () => void;
  onTokenRejected: () => void;
}) {
  // Starts from what the server has; polling never overwrites an open edit.
  const [profile, setProfile] = useState<Profile>(() =>
    profileFromMember(member),
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      // The full form, every time: the server replaces all restrictions.
      await groupApi.updateRestrictions(
        code,
        member.id,
        token,
        toRestrictions(profile),
      );
      onSaved();
    } catch (error) {
      setBusy(false);
      if (error instanceof ApiError && error.status === 403) {
        onTokenRejected();
        return;
      }
      setProblem(errorMessage(error));
    }
  }

  return (
    <form className="form" onSubmit={submit} noValidate>
      <ProfileFields idPrefix="edit" value={profile} onChange={setProfile} />
      {problem ? (
        <p className="form-error" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="button-row">
        <button
          type="button"
          className="btn btn-outline"
          onClick={onCancel}
          disabled={busy}
        >
          Cancel
        </button>
        <button type="submit" className="btn" disabled={busy}>
          {busy ? "Saving…" : "Save my restrictions"}
        </button>
      </div>
    </form>
  );
}

function YouPanel({
  session,
  refresh,
}: {
  session: GroupSessionView;
  refresh: () => Promise<void>;
}) {
  const hydrated = useHydrated();
  const saved = useSavedProfile();
  const { membership, remember, forget } = useGroupMembership(session.code);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [joinedId, setJoinedId] = useState<number | null>(null);
  const view = youPanelView(session, membership, joinedId);
  const me = currentMember(session, membership);

  if (view === "member" && me && membership) {
    return (
      <section className="panel" aria-labelledby="you-title">
        <h2 id="you-title" className="section-title">
          You’re in as {me.nickname}
        </h2>
        {notice ? <p className="banner banner-warn">{notice}</p> : null}
        {editing ? (
          <EditForm
            key={me.id}
            code={session.code}
            member={me}
            token={membership.token}
            onCancel={() => setEditing(false)}
            onSaved={() => {
              setEditing(false);
              void refresh();
            }}
            onTokenRejected={() => {
              forget();
              setEditing(false);
              setNotice(
                "This browser can no longer edit your entry. Join again with a different nickname.",
              );
            }}
          />
        ) : (
          <>
            <p>{describeRestrictions(me.restrictions)}</p>
            <div className="button-row">
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setEditing(true)}
              >
                Edit my restrictions
              </button>
            </div>
          </>
        )}
      </section>
    );
  }

  if (view === "updating") {
    return (
      <section className="panel" aria-labelledby="you-title" aria-busy="true">
        <h2 id="you-title" className="section-title">
          Joined, updating…
        </h2>
        {notice ? <p className="banner banner-warn">{notice}</p> : null}
        <p className="help">
          You’re in. The group list will show you within a few seconds.
        </p>
      </section>
    );
  }

  if (view === "full") {
    return (
      <p className="banner banner-warn">
        This group is full ({session.max_members} people), so you can’t join.
      </p>
    );
  }

  return (
    <section className="panel" aria-labelledby="join-title">
      <h2 id="join-title" className="section-title">
        Join this group
      </h2>
      <p className="help">
        Starts from your saved dietary profile, if you have one. Changes here
        only apply to this group.
      </p>
      {notice ? <p className="banner banner-warn">{notice}</p> : null}
      {hydrated ? (
        <JoinForm
          initial={saved}
          join={async (nickname, profile) => {
            const outcome = await joinGroup(
              { code: session.code, nickname, profile },
              { join: groupApi.join, remember, refresh },
            );
            if (outcome.status === "joined") setJoinedId(outcome.memberId);
            if (outcome.status === "joined" && !outcome.stored) {
              setNotice(
                "Your browser blocked saving this group, so you can edit your restrictions only until you close this page.",
              );
            }
            return outcome;
          }}
        />
      ) : null}
    </section>
  );
}

// --- Members and results ----------------------------------------------------

function MemberList({
  session,
  myId,
}: {
  session: GroupSessionView;
  myId: number | null;
}) {
  return (
    <section aria-labelledby="members-title">
      <h2 id="members-title" className="section-title">
        Who’s in{" "}
        <span className="count">
          ({session.members.length} of {session.max_members})
        </span>
      </h2>
      {session.members.length === 0 ? (
        <p className="help">Nobody has joined yet.</p>
      ) : (
        <ul className="stack">
          {session.members.map((member) => (
            <li key={member.id} className="panel">
              <strong>
                {member.nickname}
                {member.id === myId ? " (you)" : ""}
              </strong>
              <p className="meta">
                {describeRestrictions(member.restrictions)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Results({ session }: { session: GroupSessionView }) {
  // M3's walking-distance sort, as on Eat as a Group. It survives polling:
  // the user's position and the location list are kept in the hook.
  const distance = useDistanceSort();
  if (session.members.length === 0) {
    return (
      <p className="help">Results appear here as soon as someone joins.</p>
    );
  }
  const { everyone, others } = splitResults(
    session.results,
    distance.distances,
  );
  const labels = session.members.map((m) => m.nickname);
  return (
    <section
      aria-live="polite"
      aria-labelledby="results-title"
      className="page-body"
      style={{ marginTop: 0 }}
    >
      <DistanceSort controls={distance} />
      <div>
        <h2 id="results-title" className="section-title">
          Everyone can eat here{" "}
          <span className="count">({everyone.length})</span>
        </h2>
        {everyone.length === 0 ? (
          <p className="help">No location has something for everyone today.</p>
        ) : (
          <ul className="stack">
            {everyone.map((location) => (
              <ResultCard
                key={location.id}
                location={location}
                labels={labels}
                meters={distance.distances.get(location.id)}
              />
            ))}
          </ul>
        )}
      </div>
      {others.length > 0 ? (
        <div>
          <h2 className="section-title">
            Not everyone can eat here{" "}
            <span className="count">({others.length})</span>
          </h2>
          <ul className="stack">
            {others.map((location) => (
              <ResultCard
                key={location.id}
                location={location}
                labels={labels}
                meters={distance.distances.get(location.id)}
              />
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

// --- The page ---------------------------------------------------------------

function LiveSession({ code }: { code: string }) {
  const { membership } = useGroupMembership(code);
  const { state, refresh } = useGroupSession(code, membership?.token);

  if (state.status === "loading") {
    return <StateMessage kind="loading">Loading the group…</StateMessage>;
  }
  if (state.status === "gone") {
    return (
      <>
        <StateMessage kind="error">{state.message}</StateMessage>
        <StartAnother />
      </>
    );
  }
  if (state.status === "error") {
    return (
      <StateMessage kind="error" onRetry={() => void refresh()}>
        {state.message}
      </StateMessage>
    );
  }

  const { session } = state;
  const me = currentMember(session, membership);
  return (
    <>
      <ShareBox session={session} />
      <YouPanel session={session} refresh={refresh} />
      <MemberList session={session} myId={me?.id ?? null} />
      {state.refreshError ? (
        <p className="banner banner-warn" role="status">
          Showing the group as of{" "}
          {new Date(state.updatedAt).toLocaleTimeString("en-US")}.{" "}
          {state.refreshError}
        </p>
      ) : null}
      <Results session={session} />
    </>
  );
}

export function GroupSession({ code }: { code: string }) {
  if (!isValidCode(code)) {
    // Not a code PackPlate would issue, so there is nothing to ask the server.
    return (
      <>
        <StateMessage kind="error">{NOT_FOUND}</StateMessage>
        <StartAnother />
      </>
    );
  }
  return <LiveSession code={code} />;
}

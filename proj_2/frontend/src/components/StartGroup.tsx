"use client";

// Project 3, M1: the way into a shared group session. "Start a group" creates
// one and opens /group/<code>; "Have a code?" opens a friend's group.
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { errorMessage } from "@/lib/api";
import { groupApi } from "@/lib/groupSessionApi";
import { groupPath, parseCodeInput } from "@/lib/groupSessions";

export function StartGroup() {
  const router = useRouter();
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);

  async function start() {
    setStarting(true);
    setStartError(null);
    try {
      const { code } = await groupApi.create();
      router.push(groupPath(code));
    } catch (error) {
      setStartError(errorMessage(error));
      setStarting(false);
    }
  }

  function openCode(event: FormEvent) {
    event.preventDefault();
    const parsed = parseCodeInput(typed);
    if ("error" in parsed) {
      setCodeError(parsed.error);
      return;
    }
    setCodeError(null);
    router.push(groupPath(parsed.code));
  }

  return (
    <section className="panel" aria-labelledby="start-group-title">
      <h2 id="start-group-title" className="section-title">
        Everyone on their own phone
      </h2>
      <p className="help">
        Start a group and share the link. Each person adds their own
        restrictions, and the results update as people join. Groups last 24
        hours.
      </p>
      <div className="button-row">
        <button
          type="button"
          className="btn"
          onClick={start}
          disabled={starting}
        >
          {starting ? "Starting…" : "Start a group"}
        </button>
      </div>
      {startError ? (
        <p className="form-error" role="alert">
          {startError}
        </p>
      ) : null}

      <form className="form" onSubmit={openCode} noValidate>
        <div className="field">
          <label htmlFor="group-code">Have a code?</label>
          <input
            id="group-code"
            className="input"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            placeholder="K7MP3Q"
            aria-invalid={codeError ? true : undefined}
            aria-describedby={codeError ? "group-code-error" : undefined}
          />
        </div>
        {codeError ? (
          <p id="group-code-error" className="form-error" role="alert">
            {codeError}
          </p>
        ) : null}
        <div className="button-row">
          <button type="submit" className="btn btn-outline">
            Open group
          </button>
        </div>
      </form>
    </section>
  );
}

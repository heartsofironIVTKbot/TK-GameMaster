"use client";

import { Lock, WifiOff, Wrench } from "lucide-react";
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { GateMessage, GateScreen, LoginScreen } from "@/components/schedule/HostGate";
import { Spinner } from "@/components/schedule/ui";
import { fetchLibrary, LibraryError, type LibraryView } from "@/lib/modLibrary/libraryClient";

export function Opening({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-3 text-ink-300">
      <Spinner className="h-5 w-5 text-brand-400" />
      <span className="text-sm font-semibold">{text}…</span>
    </div>
  );
}

type Login = Pick<ComponentProps<typeof LoginScreen>, "page" | "title" | "intro" | "features" | "returnPath">;

/** Hosts and mod developers only, which the server decides. Not HostGate:
 * that one is for hosts alone. */
export default function LibraryGate({ children, ...login }: Login & { children: (view: LibraryView) => ReactNode }) {
  const { page, title } = login;
  const [view, setView] = useState<LibraryView | null>(null);
  const [error, setError] = useState<LibraryError | null>(null);

  useEffect(() => {
    let gone = false;
    fetchLibrary()
      .then((found) => !gone && setView(found))
      .catch((reason: unknown) => !gone && setError(reason instanceof LibraryError ? reason : new LibraryError(0, "")));
    return () => {
      gone = true;
    };
  }, []);

  if (view) return children(view);
  if (error?.status === 401) {
    return <LoginScreen {...login} note="Logged in but can't get in? Ask Host Management for a Host or Developer role, then try again in a few minutes." />;
  }
  return (
    <GateScreen page={page} title={title}>
      {!error ? (
        <Opening text="Opening the mod library" />
      ) : error.status === 403 ? (
        <GateMessage
          icon={Lock}
          title="Hosts and mod developers only"
          text={`${title} are for members with a Host or Developer role. If you were just given one, try again in a few minutes.`}
        />
      ) : error.status === 404 ? (
        <GateMessage icon={Wrench} title="Not switched on yet" text="The mod library is still being built." />
      ) : (
        <GateMessage icon={WifiOff} title="Can't reach the mod library" text={error.message || "Check your connection and reload the page."} />
      )}
    </GateScreen>
  );
}

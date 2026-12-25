"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { focusPictures, loadFocusTree, TreeIsGone } from "@/lib/focusTrees/source";
import type { FocusTree } from "@/lib/focusTrees/types";
import FocusTreeView from "./FocusTreeView";
import { PANEL, TYPEWRITER } from "./look";

interface FocusWindowProps {
  /** Address of the tree's file. */
  file: string;
  nation: string;
  note: string;
  flagUrl: string;
  onClose: () => void;
}

/** A nation's focus tree over the whole page, looking like the game's. */
export default function FocusWindow({ file, nation, note, flagUrl, onClose }: FocusWindowProps) {
  const dialog = useRef<HTMLDialogElement | null>(null);
  const [tree, setTree] = useState<FocusTree | null>(null);
  const [failed, setFailed] = useState<"offline" | "outdated" | null>(null);
  /** What Esc does before it closes the window: true when there was something. */
  const back = useRef<(() => boolean) | null>(null);
  // The browser gives the keyboard back to the button that opened this; for
  // that the window must close before it goes.
  const close = () => dialog.current?.close();
  const [tries, setTries] = useState(0);
  const picture = useMemo(() => focusPictures(file), [file]);

  // The browser keeps the keyboard inside, and gives it back afterwards.
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    let gone = false;
    loadFocusTree(file).then(
      (loaded) => !gone && setTree(loaded),
      (error: unknown) => !gone && setFailed(error instanceof TreeIsGone ? "outdated" : "offline"),
    );
    return () => {
      gone = true;
    };
  }, [file, tries]);

  return createPortal(
    <dialog
      ref={dialog}
      aria-labelledby="focus-window-title"
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden bg-[#1d1a18] p-0 backdrop:bg-black/70"
      onCancel={(event) => {
        if (event.target === event.currentTarget && back.current?.()) event.preventDefault();
      }}
      // Told a moment later: by then it may have been opened again.
      onClose={(event) => !event.currentTarget.open && onClose()}
      // The page behind has its own keys (Esc, arrows).
      onKeyDown={(event) => event.stopPropagation()}
    >
      {tree ? (
        <FocusTreeView tree={tree} file={file} picture={picture} nation={nation} note={note} flagUrl={flagUrl} back={back} onClose={close} />
      ) : (
        <div className="flex h-full items-center justify-center p-6 text-[#e6dfd0]">
          <div className="max-w-sm p-6 text-center text-sm" style={PANEL}>
            <h2 id="focus-window-title" className="text-2xl leading-tight" style={TYPEWRITER}>
              {nation} Focus Tree
            </h2>
            <p role="status" className="mt-2">
              {failed === "outdated"
                ? "GameMaster was updated since you opened this page. Reload it to see the focus tree."
                : failed
                  ? "The focus tree didn't load. Check your connection and try again."
                  : "Loading the focus tree…"}
            </p>
            <div className="mt-4 flex justify-center gap-2">
              {failed && (
                <button
                  type="button"
                  className="gm-btn gm-btn-primary h-9 px-4"
                  onClick={() => {
                    if (failed === "outdated") return window.location.reload();
                    setFailed(null);
                    setTries((count) => count + 1);
                  }}
                >
                  {failed === "outdated" ? "Reload the page" : "Try again"}
                </button>
              )}
              <button type="button" className="gm-btn gm-btn-secondary h-9 px-4" onClick={close}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </dialog>,
    document.body,
  );
}

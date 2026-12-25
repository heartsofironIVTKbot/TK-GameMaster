// The game's own window pieces (made by scripts/build-focus-trees.mjs).
import type { CSSProperties } from "react";
import bar from "./look/bar.webp";
import button from "./look/button.webp";
import clear from "./look/clear.webp";
import close from "./look/close.webp";
import closer from "./look/closer.webp";
import communism from "./look/communism.webp";
import corners from "./look/corners.webp";
import democratic from "./look/democratic.webp";
import fascism from "./look/fascism.webp";
import filter from "./look/filter.webp";
import frame from "./look/frame.webp";
import further from "./look/further.webp";
import glow from "./look/glow.webp";
import nonAligned from "./look/nonAligned.webp";
import panel from "./look/panel.webp";
import rivals from "./look/rivals.webp";
import search from "./look/search.webp";
import undecided from "./look/undecided.webp";
import unity from "./look/unity.webp";

export const LOOK = {
  bar: bar.src, clear: clear.src, close: close.src, closer: closer.src, corners: corners.src, filter: filter.src,
  frame: frame.src, further: further.src, glow: glow.src, panel: panel.src, rivals: rivals.src, search: search.src,
  unity: unity.src,
};

/** The game's emblem of each ideology, and its question mark. */
export const EMBLEMS = { democratic: democratic.src, communism: communism.src, fascism: fascism.src, nonAligned: nonAligned.src, undecided: undecided.src };

/** A picture whose edges keep their size while the middle stretches. */
const stretched = (src: string, edge: number, width = edge): CSSProperties => ({
  borderStyle: "solid",
  borderColor: "transparent",
  borderWidth: 0,
  borderImage: `url("${src}") ${edge} fill / ${width}px / 0 stretch`,
});

/** The game's titles: small capitals of a typewriter. No font to download;
 * Android calls its own "serif-monospace". */
export const TYPEWRITER: CSSProperties = {
  fontFamily: '"Courier New", "Cutive Mono", serif-monospace, monospace',
  fontVariantCaps: "small-caps",
  fontWeight: 700,
  letterSpacing: "0.06em",
  color: "#f6f1e4",
  textShadow: "0 1px 2px #000",
};

export const FRAME = stretched(LOOK.frame, 64);
export const CORNERS = stretched(LOOK.corners, 247, 495);
export const BAR = stretched(LOOK.bar, 24);
export const PANEL = stretched(LOOK.panel, 32);
/** The game's button for choosing a focus: the wreath on the left and the
 * laurel on the right keep their shape. */
export const FOCUS_BUTTON: CSSProperties = { ...stretched(button.src, 0), borderImage: `url("${button.src}") 0 50 0 100 fill / 0 50px 0 100px / 0 stretch` };
/** The magnifier keeps its shape, the field next to it can be any width. */
export const SEARCH: CSSProperties = { ...stretched(LOOK.search, 0), borderImage: `url("${LOOK.search}") 0 12 0 42 fill / 0 12px 0 42px / 0 stretch` };

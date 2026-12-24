import { Check, X } from "lucide-react";
import { createContext, useContext, type CSSProperties } from "react";
import { spokenIcon, textParts } from "@/lib/focusTrees/text";
import type { TextIcons, TipLine } from "@/lib/focusTrees/types";

/** The icons of the tree's texts; `sheet` is the picture's address here. */
export const IconsInTexts = createContext<TextIcons | null>(null);

/** Room for an icon in front of a line; only one in fifty is wider. */
const ICON_ROOM = 24;

interface IconProps {
  name: string;
  /** At the beginning of the line. */
  inFront: boolean;
  /** For screen readers; null when the words behind it say the same. */
  spoken: string | null;
}

/** One of the small pictures in a text. */
function Icon({ name, inFront, spoken }: IconProps) {
  const icons = useContext(IconsInTexts);
  const place = icons?.places[name];
  if (!icons || !place) return null;
  const [x, y, width, height, shown] = place;
  const size = shown / height;
  const picture = (
    <span
      {...(spoken ? { role: "img", "aria-label": spoken } : { "aria-hidden": true })}
      className="inline-block max-w-none shrink-0 bg-no-repeat align-middle"
      style={{
        width: width * size,
        height: shown,
        // The line stays as high as one without.
        marginBlock: -3,
        backgroundImage: `url("${icons.sheet}")`,
        backgroundPosition: `${-x * size}px ${-y * size}px`,
        backgroundSize: `${icons.size[0] * size}px ${icons.size[1] * size}px`,
      }}
    />
  );
  // All as wide, so that the words below each other begin at the same place.
  return inFront ? (
    <span className="inline-flex items-center justify-center indent-0 align-middle" style={{ minWidth: ICON_ROOM }}>
      {picture}
    </span>
  ) : (
    picture
  );
}

/** A game text with its own colours and icons. */
export function TipText({ text }: { text: string }) {
  return textParts(text).map((part, index, parts) =>
    part.icon ? (
      <Icon key={index} name={part.icon} inFront={index === 0} spoken={spokenIcon(parts, index)} />
    ) : part.color ? (
      <span key={index} style={{ color: part.color }}>
        {part.text}
      </span>
    ) : (
      part.text
    ),
  );
}

/** The game's tick or cross; a dot where only the running game knows. */
function Mark({ met }: { met: boolean | undefined }) {
  if (met === undefined) {
    return (
      <abbr title="Depends on how the game goes" className="cursor-help text-center text-[#8f8878] no-underline">
        •
      </abbr>
    );
  }
  const Sign = met ? Check : X;
  return (
    <span className="flex h-[1.4em] items-center">
      <Sign aria-hidden strokeWidth={4} className="size-[1.05em]" style={{ color: met ? "#5fc96a" : "#f0563f" }} />
      <span className="sr-only">{met ? "Met: " : "Not met: "}</span>
    </span>
  );
}

/** One step in per level. Behind an icon, a second line begins below the
 * words and not below the icon. */
function indentOf({ depth, text }: TipLine): CSSProperties {
  const left = `${Math.min(depth, 6) * 0.9}em`;
  const behind = ICON_ROOM + 4;
  return text.startsWith("£{") ? { paddingLeft: `calc(${left} + ${behind}px)`, textIndent: -behind } : { paddingLeft: left };
}

interface TipLinesProps {
  lines: readonly TipLine[];
  most?: number;
  /** Conditions: with a tick or a cross in front of each. */
  marks?: boolean;
}

/** Conditions or effects, set in the way the game does. */
export function TipLines({ lines, most = Infinity, marks = false }: TipLinesProps) {
  const shown = lines.length > most + 1 ? lines.slice(0, most) : lines;
  return (
    <ul className="space-y-0.5">
      {shown.map((line, index) => (
        <li key={index} className={marks ? "grid grid-cols-[1.3em_1fr]" : undefined}>
          {marks && (line.depth === 0 ? <Mark met={line.met} /> : <span />)}
          <span className="block whitespace-pre-line" style={indentOf(line)}>
            <TipText text={line.text} />
            {line.unsure && (
              <abbr title="This depends on how the game goes, or the mod says it in a way we can't read" className="ml-1 cursor-help text-[#b0b0b0] no-underline">
                (?)
              </abbr>
            )}
          </span>
        </li>
      ))}
      {shown.length < lines.length && <li className="text-[#b0b0b0]">… and {lines.length - shown.length} more. Click the focus to read all.</li>}
    </ul>
  );
}

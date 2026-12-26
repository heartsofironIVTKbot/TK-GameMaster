import { Fragment } from "react";
import type { DoubtGroup } from "@/lib/mapReader/doubts";

/** Text with `codes` between backticks. Long ones break after a _ or a /. */
export function Coded({ text }: { text: string }) {
  return text.split("`").map((part, index) =>
    index % 2 === 0 ? part : (
      <code key={index} className="wrap-anywhere font-mono text-[11.5px] text-ink-200">
        {part.split(/(?<=[_/])/).map((piece, at) => (
          <Fragment key={at}>
            {at > 0 && <wbr />}
            {piece}
          </Fragment>
        ))}
      </code>
    ),
  );
}

/** What happened, and what to do about it. */
export function DoubtText({ group }: { group: DoubtGroup }) {
  return (
    <>
      <p>{group.about}</p>
      <p>
        <b className="font-semibold text-ink-100">What to do:</b> {group.todo}
      </p>
    </>
  );
}

/** The codes and files behind it, folded away. */
export function ForModMakers({ details }: { details: readonly string[] }) {
  if (details.length === 0) return null;
  return (
    <details className="text-xs text-ink-400">
      <summary className="w-fit cursor-pointer font-semibold hover:text-ink-100">For mod makers</summary>
      <ul className="mt-1.5 space-y-1.5 border-l border-ink-700 pl-2.5">
        {details.map((line) => (
          <li key={line}>
            <Coded text={line} />
          </li>
        ))}
      </ul>
    </details>
  );
}

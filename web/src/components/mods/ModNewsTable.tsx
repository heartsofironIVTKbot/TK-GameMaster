"use client";

import { Check, ChevronDown } from "lucide-react";
import { useState } from "react";
import { TOPICS, type ModNews } from "@/lib/modLibrary/modNews";
import { TOPIC_HINTS, TOPIC_NAMES } from "./words";

const FIRST = 12;

/** Which nations an update changes and how, ticked by GameMaster. */
export default function ModNewsTable({ news }: { news: ModNews }) {
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const { nations, lines } = news;
  if (nations.length === 0) {
    return <p className="text-[12.5px] text-ink-300">{lines.length > 0 ? lines.join(". ") : "No nation looks different, but the files are newer than GameMaster's."}</p>;
  }
  const shown = all ? nations : nations.slice(0, FIRST);
  const touched = TOPICS.filter((topic) => nations.some(({ topics }) => topics.includes(topic)));
  const untouched = TOPICS.filter((topic) => !touched.includes(topic));
  return (
    <div>
      <div className="roster-scroll max-h-[420px] overflow-auto">
        <table className="w-full border-collapse text-[12.5px]">
          <thead className="sticky top-0 bg-ink-900">
            <tr className="text-left text-ink-400">
              <th scope="col" className="py-1.5 pr-2 font-semibold">{nations.length === 1 ? "1 nation" : `${nations.length} nations`}</th>
              {touched.map((topic) => (
                <th key={topic} scope="col" title={TOPIC_HINTS[topic]} className="w-[68px] px-1 py-1.5 text-center text-[11px] font-semibold leading-tight">
                  {TOPIC_NAMES[topic]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map(({ tag, name, is, topics, lines: details }) => (
              <tr key={tag} className="border-t border-ink-800 align-top">
                <td className="py-1.5 pr-2">
                  <button
                    type="button" aria-expanded={open === tag} disabled={details.length === 0} onClick={() => setOpen(open === tag ? null : tag)}
                    className="flex items-start gap-1 text-left font-semibold text-ink-100 enabled:hover:text-brand-300"
                  >
                    {details.length > 0 && <ChevronDown aria-hidden className={`mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400 transition-transform ${open === tag ? "" : "-rotate-90"}`} />}
                    <span>
                      {name}
                      {is && <span className={is === "new" ? "text-emerald-300" : "text-rose-300"}>{is === "new" ? " (new)" : " (gone)"}</span>}
                    </span>
                  </button>
                  {open === tag && (
                    <ul className="mt-1 space-y-0.5 pl-[18px] text-xs text-ink-300">
                      {details.map((line, index) => (
                        <li key={index}>{line}</li>
                      ))}
                    </ul>
                  )}
                </td>
                {touched.map((topic) => (
                  <td key={topic} className="px-1 py-1.5 text-center">
                    {topics.includes(topic) && <Check aria-label={`${TOPIC_NAMES[topic]} changed`} className="mx-auto h-4 w-4 text-brand-400" strokeWidth={2.25} />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {untouched.length > 0 && <p className="mt-1.5 text-xs text-ink-400">No changes: {untouched.map((topic) => TOPIC_NAMES[topic].toLowerCase()).join(", ")}.</p>}
      {nations.length > FIRST && !all && (
        <button type="button" onClick={() => setAll(true)} className="mt-1.5 text-xs font-semibold text-ink-300 hover:text-ink-100">
          Show all {nations.length} nations
        </button>
      )}
    </div>
  );
}

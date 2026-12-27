"use client";

import { ChevronDown, ExternalLink, Factory, Flag as FlagIcon, Handshake, Search, Shield, Swords, Trophy, X, type LucideIcon } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { GG_RULESET, GG_RULESET_DOC } from "../ggRuleset";
import { Flag } from "../ggUi";
import { countEntries, numberedParts, pieces, searchRuleset, searchWords, type NumberedGroup, type NumberedPart } from "./rulesetSearch";

/**
 * The front page's ruleset (#ruleset): six parts that fold, all closed at
 * first, with a search over every rule. The rules keep the numbers of the
 * official document (../ggRuleset).
 */

const PARTS = numberedParts(GG_RULESET);

const ICONS: Record<string, LucideIcon> = { winning: Trophy, draft: Factory, diplomacy: Handshake, war: Swords, forces: Shield, nations: FlagIcon };

export default function GGRuleset() {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [query, setQuery] = useState("");
  const asked = useDeferredValue(query);
  const words = useMemo(() => searchWords(asked), [asked]);
  const found = useMemo(() => searchRuleset(PARTS, asked), [asked]);
  const searching = words.length > 0;
  const allOpen = open.size === PARTS.length;

  const fold = (id: string, on: boolean) =>
    setOpen((current) => {
      if (current.has(id) === on) return current;
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <div className="ggf-rs">
      <div className="ggf-rs-bar">
        <label className="ggf-rs-search">
          <Search size={18} aria-hidden />
          <input
            type="text"
            inputMode="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => event.key === "Escape" && setQuery("")}
            placeholder="Search the rules"
            aria-label="Search the rules by word or number"
            autoComplete="off"
            maxLength={60}
          />
          {query && (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear the search">
              <X size={16} aria-hidden />
            </button>
          )}
        </label>
        {searching ? (
          <span className="ggf-rs-count" role="status">
            {countEntries(found)} found
          </span>
        ) : (
          <button type="button" className="ggf-rs-all" onClick={() => setOpen(allOpen ? new Set() : new Set(PARTS.map((part) => part.id)))}>
            {allOpen ? "Close all" : "Open all"}
          </button>
        )}
      </div>

      {found.map((part) => (
        <Part key={part.id} part={part} words={words} searching={searching} open={searching || open.has(part.id)} onFold={(on) => fold(part.id, on)} />
      ))}

      {found.length === 0 && (
        <p className="ggf-rs-none">
          No rule has “{asked.trim()}” in it. Try one word, like “submarines” or “Italy”, or a rule&apos;s number.
        </p>
      )}

      <p className="ggf-rs-foot">
        Same numbers as in{" "}
        <a className="ggf-link" href={GG_RULESET_DOC} target="_blank" rel="noreferrer">
          the official document <ExternalLink size={13} aria-hidden style={{ display: "inline", verticalAlign: "-1px" }} />
        </a>
      </p>
    </div>
  );
}

function Part({ part, words, searching, open, onFold }: { part: NumberedPart; words: string[]; searching: boolean; open: boolean; onFold: (open: boolean) => void }) {
  const Icon = ICONS[part.id] ?? Shield;
  return (
    <details
      className={`ggf-rs-part ${searching ? "is-search" : ""}`}
      open={open}
      // The browser opens a part by itself too: when its own page search finds a word in it.
      onToggle={(event) => {
        if (!searching) onFold(event.currentTarget.open);
      }}
    >
      <summary
        onClick={(event) => {
          event.preventDefault();
          if (searching) return;
          const box = event.currentTarget.parentElement;
          onFold(!open);
          // Closed from further down, where its bar sticks to the top: stay at this part.
          if (open && box && box.getBoundingClientRect().top < 0) box.scrollIntoView({ block: "start" });
        }}
      >
        <span className="ggf-rs-icon" aria-hidden>
          <Icon size={22} strokeWidth={1.9} />
        </span>
        <span className="ggf-rs-name">
          <b>{part.title}</b>
          <small>{part.about}</small>
        </span>
        {part.first !== null && (
          <span className="ggf-rs-range">
            Rules {part.first} to {part.last}
          </span>
        )}
        <ChevronDown className="ggf-rs-arrow" size={22} aria-hidden />
      </summary>
      <div className="ggf-rs-body">
        {part.groups.map((group) => (
          <Group key={group.title} group={group} words={words} />
        ))}
      </div>
    </details>
  );
}

function Group({ group, words }: { group: NumberedGroup; words: string[] }) {
  return (
    <section className="ggf-rs-group">
      <h3>
        {group.flag && <Flag tag={group.flag} w={33} h={22} title="" />}
        {group.title}
      </h3>
      {group.rules && (
        <ol className="ggf-rs-rules">
          {group.rules.map((rule) => (
            <li key={rule.n} value={rule.n}>
              <b className="ggf-rs-n" aria-hidden>
                {rule.n}
              </b>
              <div>
                <Text text={rule.text} words={words} />
                {rule.sub && (
                  <ul className="ggf-rs-points">
                    {rule.sub.map((sub) => (
                      <li key={sub}>
                        <Text text={sub} words={words} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
      {group.points && (
        <ul className="ggf-rs-points">
          {group.points.map((point) => (
            <li key={point}>
              <Text text={point} words={words} />
            </li>
          ))}
        </ul>
      )}
      {group.dates && (
        <ol className="ggf-rs-dates">
          {group.dates.map((entry) => (
            <li key={entry.date}>
              <b>{entry.date}</b>
              <ul className="ggf-rs-points">
                {entry.points.map((point) => (
                  <li key={point}>
                    <Text text={point} words={words} />
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
      {group.boosts && (
        <table className="ggf-rs-table">
          <thead>
            <tr>
              <th scope="col">Nation</th>
              <th scope="col" className="is-start">
                Starting factories
              </th>
              <th scope="col">Suggested boost</th>
              <th scope="col">Total factories</th>
            </tr>
          </thead>
          <tbody>
            {group.boosts.map((row) => (
              <tr key={row.flag}>
                <th scope="row">
                  <span>
                    <Flag tag={row.flag} w={27} h={18} title="" />
                    <Text text={row.nation} words={words} />
                  </span>
                </th>
                <td className="is-start">{together(row.start)}</td>
                <td className={row.boost ? "is-boost" : "is-none"}>{row.boost ? together(row.boost) : "None"}</td>
                <td>{together(row.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/** "29 civs – 23 mils" may break after the dash, never between a number and its word. */
const together = (factories: string) => factories.replace(/(\d+) (?=civs|mils)/g, "$1\u00a0").replace(" –", "\u00a0–");

function Text({ text, words }: { text: string; words: string[] }) {
  return (
    <>
      {pieces(text, words).map((piece, i) => {
        const body = piece.hit ? <mark>{piece.text}</mark> : piece.text;
        return piece.bold ? <strong key={i}>{body}</strong> : <span key={i}>{body}</span>;
      })}
    </>
  );
}

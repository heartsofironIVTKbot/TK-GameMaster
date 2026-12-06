"use client";

import { ExternalLink } from "lucide-react";
import { GG_FACTORY_BOOSTS, GG_RULESET_DOC, GG_RULESET_INTRO, GG_WAR_TIMELINE, numberedRules } from "../ggRuleset";

/**
 * The front page's ruleset (#ruleset), laid out like the official document:
 * win conditions and the minor draft, the factory boosts and the war
 * timeline, then the 79 numbered rules under their headings.
 */
export default function GGRuleset() {
  return (
    <div className="ggf-rb">
      <div className="ggf-rb-top">
        {GG_RULESET_INTRO.map((part) => (
          <div key={part.title} className="ggf-rb-card">
            <h3>{part.title}</h3>
            <ul className="ggf-rb-list">
              {part.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        ))}
        <div className="ggf-rb-card">
          <h3>Balancing factory boost</h3>
          <Table table={GG_FACTORY_BOOSTS} />
        </div>
        <div className="ggf-rb-card">
          <h3>War timeline</h3>
          <Table table={GG_WAR_TIMELINE} />
        </div>
      </div>

      <div className="ggf-rb-card">
        <h3>Rules</h3>
        <div className="ggf-rb-rules">
          {numberedRules().map((group) => (
            <section key={group.title} className="ggf-rb-group">
              <h4>{group.title}</h4>
              <ol className="ggf-rb-list is-numbered" start={group.start}>
                {group.rules.map((rule) => (
                  <li key={rule.n}>
                    {rule.text}
                    {rule.discuss && <span className="ggf-rb-check">Discuss before the draft</span>}
                    {rule.sub && (
                      <ol className="ggf-rb-sub">
                        {rule.sub.map((sub) => (
                          <li key={sub}>{sub}</li>
                        ))}
                      </ol>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      </div>

      <p className="ggf-rb-foot">
        Tommy&apos;s decision is final.{" "}
        <a className="ggf-link" href={GG_RULESET_DOC} target="_blank" rel="noreferrer">
          The official ruleset <ExternalLink size={13} aria-hidden style={{ display: "inline", verticalAlign: "-1px" }} />
        </a>
      </p>
    </div>
  );
}

function Table({ table }: { table: { head: string[]; rows: string[][]; phoneHide?: number[] } }) {
  const hide = (c: number) => (table.phoneHide?.includes(c) ? "is-phone-hidden" : undefined);
  return (
    <div className="ggf-rb-table-wrap">
      <table className="ggf-rb-table">
        <thead>
          <tr>
            {table.head.map((cell, c) => (
              <th key={cell} className={hide(c)}>
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row) => (
            <tr key={row[0]}>
              {row.map((cell, c) =>
                c === 0 ? (
                  <th key={c} className={hide(c)}>
                    {cell}
                  </th>
                ) : (
                  <td key={c} className={hide(c)}>
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

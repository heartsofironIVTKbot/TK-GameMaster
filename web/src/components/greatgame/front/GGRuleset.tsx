"use client";

import { ExternalLink } from "lucide-react";
import { GG_PREDRAFT_CHECKS, GG_RULESET, GG_RULESET_DOC, GG_RULESET_FACTS, splitLead, type GGRule, type GGRuleGroup } from "../ggRuleset";

/**
 * The front page's game-day rulebook (#ruleset): the key facts, the three
 * pre-draft checks, then every section of the official ruleset as a fold-out
 * (the first one open), with a link to the official document.
 */
export default function GGRuleset() {
  return (
    <div className="ggf-rb">
      <div className="ggf-rb-facts">
        {GG_RULESET_FACTS.map((fact) => (
          <div key={fact.label} className="ggf-rb-fact">
            <small>
              <span aria-hidden>{fact.icon}</span> {fact.label}
            </small>
            <b>{fact.value}</b>
            <span>{fact.note}</span>
          </div>
        ))}
      </div>

      <div className="ggf-rb-checks">
        <h3>⚠️ Pre-draft checks</h3>
        <p>Reviewed and finalized with Tommy and all team captains before the minor draft begins.</p>
        <ul>
          {GG_PREDRAFT_CHECKS.map((check) => (
            <li key={check.title}>
              <b>
                <span aria-hidden>{check.icon}</span> {check.title}
              </b>
              <span>{check.text}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="ggf-rb-sections">
        {GG_RULESET.map((section, i) => (
          <details key={section.id} id={`ruleset-${section.id}`} className="ggf-rb-section" open={i === 0}>
            <summary>
              <span className="ggf-rules-n">{String(i + 1).padStart(2, "0")}</span>
              <span className="ggf-rb-title">
                <span aria-hidden>{section.icon}</span> {section.title}
              </span>
            </summary>
            <div className="ggf-rb-body">
              {section.groups.map((group, g) => (
                <Group key={g} group={group} />
              ))}
            </div>
          </details>
        ))}
      </div>

      <p className="ggf-rb-foot">
        Tommy&apos;s decision is final: he may overrule, amend or interpret any rule during the match.{" "}
        <a className="ggf-link" href={GG_RULESET_DOC} target="_blank" rel="noreferrer">
          The official ruleset <ExternalLink size={13} aria-hidden style={{ display: "inline", verticalAlign: "-1px" }} />
        </a>
      </p>
    </div>
  );
}

function Group({ group }: { group: GGRuleGroup }) {
  const List = group.numbered ? "ol" : "ul";
  return (
    <div className="ggf-rb-group">
      {group.title && <h4>{group.title}</h4>}
      {group.intro && <p className="ggf-rb-intro">{group.intro}</p>}
      {group.rules && (
        <List className={`ggf-rb-list ${group.numbered ? "is-numbered" : ""}`}>
          {group.rules.map((rule, i) => (
            <Rule key={i} rule={rule} />
          ))}
        </List>
      )}
      {group.table && (
        <div className="ggf-rb-table-wrap">
          <table className="ggf-rb-table">
            <thead>
              <tr>
                {group.table.head.map((cell, c) => (
                  <th key={cell} className={group.table?.phoneHide?.includes(c) ? "is-phone-hidden" : undefined}>
                    {cell}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {group.table.rows.map((row) => (
                <tr key={row[0]}>
                  {row.map((cell, c) => {
                    const hide = group.table?.phoneHide?.includes(c) ? "is-phone-hidden" : undefined;
                    return c === 0 ? (
                      <th key={c} className={hide}>
                        {cell}
                      </th>
                    ) : (
                      <td key={c} className={hide}>
                        {cell}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Rule({ rule }: { rule: GGRule }) {
  const entry = typeof rule === "string" ? { text: rule } : rule;
  const { lead, rest } = splitLead(entry.text);
  return (
    <li>
      {entry.check && <span className="ggf-rb-check">Pre-draft check</span>}
      {lead && <b>{lead}: </b>}
      {rest}
      {entry.sub && (
        <ul className="ggf-rb-sub">
          {entry.sub.map((sub) => {
            const part = splitLead(sub);
            return (
              <li key={sub}>
                {part.lead && <b>{part.lead}: </b>}
                {part.rest}
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

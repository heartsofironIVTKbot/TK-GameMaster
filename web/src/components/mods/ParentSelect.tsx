import type { LibraryMod } from "@/lib/modLibrary/libraryTypes";
import { ANY_MOD } from "@/lib/modKinds";
import { inGroups, parentName } from "./words";

/** What a mod goes on top of. `own`: the mod itself. `kinds`: also offer to
 * make it a main mod or an add-on. */
export default function ParentSelect({ own, value, library, disabled, kinds = false, label, onChoose }: {
  own: string; value: string | null; library: readonly LibraryMod[]; disabled: boolean; kinds?: boolean; label: string; onChoose: (parent: string | null) => void;
}) {
  const { main, addon } = inGroups(library);
  const isAway = value !== null && value !== ANY_MOD && value !== "game" && !library.some((mod) => mod.key === value);
  return (
    <select aria-label={label} value={value ?? ""} disabled={disabled} onChange={(event) => onChoose(event.target.value || null)} className="gm-input h-8 max-w-[220px] py-0 text-[12.5px]">
      {kinds && <option value="">Nothing: a main mod</option>}
      {kinds && <option value={ANY_MOD}>Any mod: an add-on</option>}
      <option value="game">The plain game</option>
      {isAway && <option value={value}>{`${parentName(value, library) ?? "Another mod"} (not added yet)`}</option>}
      {[...main, ...addon].filter(({ mod }) => mod.key !== own).map(({ mod, depth }) => (
        <option key={mod.key} value={mod.key}>{`${"\u2003".repeat(depth)}${mod.name}`}</option>
      ))}
    </select>
  );
}

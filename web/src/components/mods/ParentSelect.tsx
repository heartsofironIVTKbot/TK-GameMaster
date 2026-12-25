import type { LibraryMod } from "@/lib/modLibrary/libraryTypes";
import { inOrder } from "./words";

/** What a mod goes on top of. `own`: the mod itself. `none`: also offer to
 * make it a main mod. */
export default function ParentSelect({ own, value, library, disabled, none = false, label, onChoose }: {
  own: string; value: string | null; library: readonly LibraryMod[]; disabled: boolean; none?: boolean; label: string; onChoose: (parent: string | null) => void;
}) {
  return (
    <select aria-label={label} value={value ?? ""} disabled={disabled} onChange={(event) => onChoose(event.target.value || null)} className="gm-input h-8 max-w-[220px] py-0 text-[12.5px]">
      {none && <option value="">Nothing: a main mod</option>}
      <option value="game">Vanilla</option>
      {inOrder(library).filter(({ mod }) => mod.key !== own).map(({ mod, depth }) => (
        <option key={mod.key} value={mod.key}>{`${"\u2003".repeat(depth)}${mod.name}`}</option>
      ))}
    </select>
  );
}

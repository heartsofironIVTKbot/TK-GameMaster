import { CornerDownRight, Package, PackagePlus, type LucideIcon } from "lucide-react";
import { KINDS, type ModKind } from "@/lib/modKinds";

export const KIND_ICONS: Record<ModKind, LucideIcon> = { main: Package, sub: CornerDownRight, addon: PackagePlus };

/** What a mod is, in a line under its name. */
export function KindLine({ kind, text, className = "text-[11.5px]" }: { kind: ModKind; text: string; className?: string }) {
  const Icon = KIND_ICONS[kind];
  return (
    <span title={KINDS[kind].text} className={`flex min-w-0 items-center gap-1.5 text-ink-300 ${className}`}>
      <Icon aria-hidden className="h-3.5 w-3.5 shrink-0 text-ink-400" strokeWidth={1.75} />
      <span className="truncate">{text}</span>
    </span>
  );
}

/** The heading over the mods of one kind, with what that kind is. */
export function KindHeading({ kind, note }: { kind: ModKind; note?: string }) {
  const Icon = KIND_ICONS[kind];
  return (
    <div className="mb-2">
      <h3 className="flex items-center gap-2 text-[13px] font-semibold text-ink-100">
        <Icon aria-hidden className="h-4 w-4 shrink-0 text-brand-400" strokeWidth={1.75} /> {KINDS[kind].plural}
      </h3>
      <p className="mt-0.5 text-xs text-ink-400">
        {KINDS[kind].many}
        {note && ` ${note}`}
      </p>
    </div>
  );
}

/** The three kinds side by side, folded away until someone asks. */
export function KindsHelp({ className = "" }: { className?: string }) {
  return (
    <details className={`text-xs text-ink-400 ${className}`}>
      <summary className="cursor-pointer font-semibold hover:text-ink-100">What are main mods, sub-mods and add-ons?</summary>
      <dl className="mt-2 space-y-2">
        {(Object.keys(KINDS) as ModKind[]).map((kind) => {
          const Icon = KIND_ICONS[kind];
          return (
            <div key={kind} className="flex gap-2">
              <Icon aria-hidden className="mt-px h-4 w-4 shrink-0 text-brand-400" strokeWidth={1.75} />
              <div>
                <dt className="font-semibold text-ink-100">{KINDS[kind].label}</dt>
                <dd className="text-ink-300">{KINDS[kind].text}</dd>
              </div>
            </div>
          );
        })}
      </dl>
      <p className="mt-2">Mods that only change music, graphics or menus are add-ons too. GameMaster doesn&apos;t need those: nothing on the map changes.</p>
    </details>
  );
}

import {
  Anchor, Crown, Factory, Flag, Flame, Globe, Handshake, Landmark, Moon, Mountain, Plane, Shield, Snowflake, Star, Sun, Swords,
  type LucideIcon,
} from "lucide-react";
import { hexOf, onMap, type GroupIconId, type GroupLook } from "@/lib/nationColors";

export const GROUP_ICON: Record<GroupIconId, LucideIcon> = {
  crown: Crown, shield: Shield, swords: Swords, star: Star, flag: Flag, landmark: Landmark, handshake: Handshake, globe: Globe,
  anchor: Anchor, plane: Plane, factory: Factory, flame: Flame, sun: Sun, moon: Moon, snowflake: Snowflake, mountain: Mountain,
};

/** Dark or light, whichever reads on this colour. */
export function inkOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 > 140 ? "#10191c" : "#ffffff";
}

/** A group's colour and icon, as its host picked them. Nothing when there are none. */
export default function GroupMark({ look, size = 20 }: { look: GroupLook | undefined; size?: number }) {
  if (!look?.color && !look?.icon) return null;
  const Icon = look.icon ? GROUP_ICON[look.icon] : null;
  const color = look.color ? onMap(hexOf(look.color)) : null;
  return (
    <span
      aria-hidden
      className={`gm-cut grid shrink-0 place-items-center [--cut:5px] ${color ? "" : "bg-ink-800 text-ink-200"}`}
      style={{ width: size, height: size, ...(color && { background: color, color: inkOn(color) }) }}
    >
      {Icon && <Icon style={{ width: size * 0.62, height: size * 0.62 }} strokeWidth={2} />}
    </span>
  );
}

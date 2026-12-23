// Who may use the mod library: hosts, and members with a Developer role from
// the server's setup. It is one library for every server, so either of them
// in any server GameMaster works in is enough. No imports: tests load it.

export interface MemberServer {
  id: string;
  isHost: boolean;
  /** The member's roles there. */
  roleIds: ReadonlySet<string>;
  /** The server's Developer roles (Server setup → Tickets). */
  developerRoles: readonly string[];
}

export interface LibraryAccess {
  /** The server whose audit log gets what this person does. */
  guildId: string;
  as: "host" | "developer";
}

/** `current`: the server picked in the site's header, preferred if it counts. */
export function libraryAccess(servers: readonly MemberServer[], current: string): LibraryAccess | null {
  const inOrder = [...servers].sort((a, b) => Number(b.id === current) - Number(a.id === current));
  const host = inOrder.find((server) => server.isHost);
  const developer = inOrder.find((server) => server.developerRoles.some((role) => server.roleIds.has(role)));
  const server = host?.id === current ? host : developer?.id === current ? developer : (host ?? developer);
  return server ? { guildId: server.id, as: server === host ? "host" : "developer" } : null;
}

import { getHostStatus } from "../hostAuth.ts";

/** Whether the visitor is Host Management on the server they are on. */
export async function isStaffHere(): Promise<boolean> {
  const status = await getHostStatus();
  return status.status === "ok" && status.host.is_staff;
}

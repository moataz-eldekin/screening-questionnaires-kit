/**
 * Who is logged in, and what they may do.
 *   admin:    manages provider accounts, sees every screening (read-only)
 *   provider: starts screenings, handles flags, signs notes, and sees only their own
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { readSessionToken, SESSION_COOKIE } from "./session";
import { getUser, getScreening } from "./store";
import type { Screening, Role, User } from "./types";

export async function getCurrentUser(): Promise<User | null> {
  const id = readSessionToken((await cookies()).get(SESSION_COOKIE)?.value);
  return id ? ((await getUser(id)) ?? null) : null;
}

/** For pages: redirect to /login (or home) unless the user has the role. */
export async function requirePageUser(role?: Role): Promise<User> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (role && user.role !== role) redirect("/");
  return user;
}

/** For API routes: returns the user, or a 401/403 response to send back. */
export async function requireApiUser(role?: Role): Promise<User | NextResponse> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: { title: "Please log in", message: "Your session has ended. Log in again." } }, { status: 401 });
  }
  if (role && user.role !== role) {
    return NextResponse.json({ error: { title: "Not allowed", message: role === "admin" ? "Only the admin can do this." : "Only providers can do this." } }, { status: 403 });
  }
  return user;
}

export function canView(user: User, screening: Screening): boolean {
  return user.role === "admin" || screening.provider.id === user.id;
}

/**
 * Loads a screening for an API route. Someone else's screening is reported as not found.
 * With `write`, only the provider who owns it may continue (the admin is read-only).
 */
export async function requireScreeningAccess(id: string, write = false): Promise<{ user: User; screening: Screening } | NextResponse> {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  const screening = await getScreening(id);
  if (!screening || !canView(user, screening)) {
    return NextResponse.json({ error: { title: "Not found", message: "That screening does not exist." } }, { status: 404 });
  }
  if (write && screening.provider.id !== user.id) {
    return NextResponse.json({ error: { title: "Read only", message: "Only the provider who added this screening can change it." } }, { status: 403 });
  }
  return { user, screening };
}

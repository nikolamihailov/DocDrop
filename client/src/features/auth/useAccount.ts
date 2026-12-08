import { authClient } from './authClient';

/**
 * Who's logged in (null = guest, or accounts are off on this server), and log out.
 * Better Auth's useSession() updates every component using it after log in / log out.
 */
export function useAccount(accountsEnabled: boolean) {
  const { data: session } = authClient.useSession();
  const user = accountsEnabled ? (session?.user ?? null) : null;

  async function logout() {
    await authClient.signOut();
  }

  return { user, logout };
}

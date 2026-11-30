/** The Home Assistant session of the page: the tokens the frontend keeps in localStorage
 *  (`hassTokens`), and their refresh. Split out of `connexion.ts`, which owns the websocket; the
 *  connection is the only caller that refreshes them. */

export type Jetons = {
  access_token: string; refresh_token: string; expires: number; clientId: string;
};

/** How long before its expiry the access token is refreshed. */
const MARGE_MS = 5 * 60_000;

export function lireJetons(stockage: Storage): Jetons | null {
  try {
    const brut = stockage.getItem('hassTokens');
    if (!brut) return null;
    const j = JSON.parse(brut);
    return j && j.access_token ? j : null;
  } catch {
    return null;   // storage emptied or corrupt: a session will be asked for again
  }
}

/** The access token expires in 30 minutes. Without a refresh, a wall screen dies silently after
 *  half an hour. */
export function doitRafraichir(j: Jetons, maintenant: number): boolean {
  return maintenant >= j.expires - MARGE_MS;
}

export async function rafraichir(
  j: Jetons, fetchFn: typeof fetch, maintenant: number,
): Promise<Jetons> {
  const corps = new URLSearchParams({
    grant_type: 'refresh_token', refresh_token: j.refresh_token, client_id: j.clientId,
  });
  const rep = await fetchFn('/auth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: corps,
  });
  if (!rep.ok) throw new Error(`token refresh refused: ${rep.status}`);
  const d = await rep.json();
  return {
    ...j,
    access_token: d.access_token,
    expires: maintenant + d.expires_in * 1000,
  };
}

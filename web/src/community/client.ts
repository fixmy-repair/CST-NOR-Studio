import { communityPath } from './contract';

export async function fetchCommunity<T>(endpoint = '', data?: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const response = await fetch(communityPath + endpoint, data
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }
    : { signal, cache: 'no-store' });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error ?? 'Community cases are unavailable. Try again when online.');
  return result as T;
}

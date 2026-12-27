import { useEffect, useState } from 'react';
import { fetchCommunity } from './client';

export const accountUrl = '/research/account/';
export type AccountStatus = { stage: 'anonymous' | 'active' | 'pending' | 'enroll' | 'verify';
  username?: string; role?: 'owner' | 'contributor'; setupKey?: string; setupUri?: string };

export function useCommunityAccount() {
  const [account, setAccount] = useState<AccountStatus>();
  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => void fetchCommunity<AccountStatus>('?view=account', undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setAccount(result); }).catch(() => {});
    refresh();
    window.addEventListener('focus', refresh);
    return () => { controller.abort(); window.removeEventListener('focus', refresh); };
  }, []);
  return account;
}

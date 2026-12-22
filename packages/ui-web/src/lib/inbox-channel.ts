import { supabase } from './supabase.ts';

/**
 * Listens to my private channel, which the database feeds. Messages carry no data: they only say
 * that there is something to read, also after every (re)connection. Returns how to stop.
 */
export function listenToInbox(profileId: string, onchange: () => void): () => void {
  const client = supabase();
  const channel = client.channel(`inbox:${profileId}`, { config: { private: true } });
  let isOpen = true;

  channel.on('broadcast', { event: 'inbox' }, () => {
    if (isOpen) onchange();
  });
  void client.realtime
    .setAuth()
    .catch((error: unknown) => console.warn('Realtime without a fresh token', error))
    .then(() => {
      if (!isOpen) return;
      channel.subscribe((status) => {
        if (isOpen && status === 'SUBSCRIBED') onchange();
      });
    });

  return () => {
    isOpen = false;
    void client.removeChannel(channel);
  };
}

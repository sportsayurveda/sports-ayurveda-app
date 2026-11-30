'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from './AuthProvider';
import { flushQueue, getQueue } from '@/lib/offline';

// Shows entries waiting on this phone and uploads them whenever the connection is back.
export default function QueueBanner() {
  const { session } = useAuth();
  const [waiting, setWaiting] = useState(0);
  const [problems, setProblems] = useState(0);
  const [online, setOnline] = useState(true);

  const refresh = useCallback(() => {
    const q = getQueue();
    setWaiting(q.length);
    setProblems(q.filter((i) => i.err).length);
  }, []);

  const tryFlush = useCallback(async () => {
    if (!navigator.onLine || getQueue().length === 0) return;
    await flushQueue();
    refresh();
  }, [refresh]);

  useEffect(() => {
    refresh();
    setOnline(navigator.onLine);
    const on = () => {
      setOnline(true);
      tryFlush();
    };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    window.addEventListener('sa-queue-changed', refresh);
    const t = setInterval(tryFlush, 30000);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      window.removeEventListener('sa-queue-changed', refresh);
      clearInterval(t);
    };
  }, [refresh, tryFlush]);

  useEffect(() => {
    if (session) tryFlush();
  }, [session, tryFlush]);

  if (!session || (online && waiting === 0)) return null;
  return (
    <div className={`banner ${online ? 'warn' : 'off'}`}>
      {!online && 'You are offline. Entries are saved on this phone. '}
      {waiting > 0 && `${waiting} entr${waiting === 1 ? 'y' : 'ies'} waiting to upload${online ? '…' : '.'}`}
      {problems > 0 && ` ${problems} could not be uploaded; open Entries to see why.`}
    </div>
  );
}

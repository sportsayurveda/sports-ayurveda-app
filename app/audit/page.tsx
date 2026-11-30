'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { getSupabase } from '@/lib/supabase';
import { fmtDateTime } from '@/lib/format';

type Log = {
  id: number; entry_id: string | null; action: string; changed_by: string | null; changed_at: string;
  old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null;
};

const SKIP = new Set(['sync_status', 'synced_at', 'sync_error', 'updated_at', 'updated_by']);

function changes(l: Log) {
  if (l.action === 'insert') return 'New entry';
  if (l.action === 'delete') return 'Entry deleted';
  if (l.action === 'restore') return 'Entry restored';
  if (!l.old_data || !l.new_data) return '';
  const out: string[] = [];
  for (const k of Object.keys(l.new_data)) {
    if (SKIP.has(k)) continue;
    const a = JSON.stringify(l.old_data[k] ?? null);
    const b = JSON.stringify(l.new_data[k] ?? null);
    if (a !== b) out.push(`${k}: ${a} → ${b}`);
  }
  return out.join('; ');
}

export default function AuditPage() {
  const { session, profile, loading } = useAuth();
  const router = useRouter();
  const [rows, setRows] = useState<Log[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<'changes' | 'all'>('changes');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!loading && !session) router.replace('/login');
    if (!loading && profile && profile.role !== 'coordinator') router.replace('/entry');
  }, [loading, session, profile, router]);

  useEffect(() => {
    if (profile?.role !== 'coordinator') return;
    (async () => {
      const sb = getSupabase();
      let q = sb.from('audit_log').select('*').order('changed_at', { ascending: false }).limit(300);
      if (filter === 'changes') q = q.neq('action', 'insert');
      const [l, p] = await Promise.all([q, sb.from('profiles').select('id, full_name')]);
      if (l.error) setNote(l.error.message);
      else setRows((l.data as Log[]) ?? []);
      setNames(Object.fromEntries((p.data ?? []).map((x: { id: string; full_name: string }) => [x.id, x.full_name])));
    })();
  }, [profile, filter]);

  if (loading || !profile) return <p>Loading…</p>;
  if (profile.role !== 'coordinator') return null;

  return (
    <div>
      <div className="card">
        <h2>Audit trail</h2>
        <div className="seg">
          <button className={filter === 'changes' ? 'on' : ''} onClick={() => setFilter('changes')}>Edits & deletions</button>
          <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>Everything</button>
        </div>
        <p className="hint">Latest 300 records. Every edit, deletion and restore is kept with who did it and what changed.</p>
      </div>
      {note && <div className="msg err">{note}</div>}
      <div className="scroll">
        <table>
          <thead><tr><th>When</th><th>Who</th><th>Action</th><th>What changed</th></tr></thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.id}>
                <td>{fmtDateTime(l.changed_at)}</td>
                <td>{(l.changed_by && names[l.changed_by]) || (l.changed_by ? l.changed_by.slice(0, 8) : 'system')}</td>
                <td>{l.action}</td>
                <td className="wrap-cell">{changes(l)}<br /><span className="tiny">{l.entry_id}</span></td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={4}>Nothing recorded yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

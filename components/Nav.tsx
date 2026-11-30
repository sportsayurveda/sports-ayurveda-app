'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from './AuthProvider';

export default function Nav() {
  const { session, profile, signOut } = useAuth();
  const path = usePathname();
  if (!session) return null;
  return (
    <header className="topbar">
      <div className="brand">
        <strong>Kerala Sports Ayurveda</strong>
        <span>{profile ? profile.full_name : ''}</span>
      </div>
      <nav>
        <Link href="/entry" className={path === '/entry' ? 'active' : ''}>
          New entry
        </Link>
        <Link href="/entries" className={path === '/entries' ? 'active' : ''}>
          Entries
        </Link>
        <button onClick={signOut} className="linkbtn">
          Sign out
        </button>
      </nav>
    </header>
  );
}

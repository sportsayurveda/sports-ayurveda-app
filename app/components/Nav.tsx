'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from './AuthProvider';

export default function Nav() {
  const { session, profile, signOut } = useAuth();
  const path = usePathname();
  if (!session) return null;

  const links: [string, string][] = [
    ['/entry', 'New entry'],
    ['/scan', 'Scan register'],
    ['/entries', 'Entries'],
    ['/history', 'History'],
    ['/dashboard', 'Dashboard'],
    ['/reports', 'Reports'],
  ];
  if (profile?.role === 'coordinator') {
    links.push(['/admin', 'Admin'], ['/audit', 'Audit']);
  }
  links.push(['/account', 'Account']);

  return (
    <header className="topbar">
      <div className="brand">
        <strong>Kerala Sports Ayurveda</strong>
        <span>{profile ? profile.full_name : ''}</span>
      </div>
      <nav>
        {links.map(([href, label]) => (
          <Link key={href} href={href} className={path === href ? 'active' : ''}>
            {label}
          </Link>
        ))}
        <button onClick={signOut} className="linkbtn">
          Sign out
        </button>
      </nav>
    </header>
  );
}

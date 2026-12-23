import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

function CalendarIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4.5" width="18" height="16" rx="3" />
      <path d="M8 3v3M16 3v3M3 9.5h18" />
      <path d="M7.5 13.5h3M13.5 13.5h3M7.5 17h3" />
    </svg>
  );
}

function LogoutIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 4h8a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H9" />
      <path d="M13 12H4" />
      <path d="M7 8.5 3.5 12 7 15.5" />
    </svg>
  );
}

export default function Layout() {
  const { session, signOut } = useAuth();
  const navigate = useNavigate();
  const staffEmail = session?.user?.email || 'موظف';

  const handleSignOut = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="brand-mark" aria-hidden="true">
            C
          </div>
          <div>
            <div className="brand-name">CeliaGlow</div>
            <div className="brand-sub">Clinic · بوابة الموظفين</div>
          </div>
        </div>

        <nav className="sidebar-nav" aria-label="التنقل الرئيسي">
          <div className="nav-section-title">القائمة</div>
          <NavLink to="/appointments" className={({ isActive }) => `nav-item${isActive ? ' is-active' : ''}`}>
            <CalendarIcon />
            <span>المواعيد</span>
          </NavLink>
        </nav>

        <div className="sidebar-footer">
          <div className="user-chip">
            <div className="user-avatar" aria-hidden="true">
              {staffEmail.slice(0, 1).toUpperCase()}
            </div>
            <div className="user-meta">
              <div className="user-label">حساب الموظف</div>
              <div className="user-email" title={staffEmail} dir="ltr">
                {staffEmail}
              </div>
            </div>
          </div>
          <button type="button" className="logout-btn" onClick={handleSignOut}>
            <LogoutIcon />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      <main className="main-area">
        <Outlet />
      </main>
    </div>
  );
}

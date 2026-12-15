import { useState, useEffect, useRef } from 'react'
import { useScrollMemory } from '../lib/useScrollMemory'
import { drainAllQueues } from '../lib/procedures/api'
import { safeStorage } from '../lib/procedures/tickQueue'
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useTheme } from '../contexts/ThemeContext'
import { record } from '../lib/feedback/breadcrumbs'
import FeedbackButton from './Feedback/FeedbackButton'
import VehicleSelector from './VehicleSelector'
import NavIcon from './NavIcon'

const NAV_ITEMS = [
  { path: '/',            label: 'Dashboard', short: 'Home',     icon: 'home', mobileTab: true },
  { path: '/fleet',       label: 'Fleet',     short: 'Fleet',    icon: 'fleet' },
  { path: '/fuel',        label: 'Fuel Log',  short: 'Fuel',     icon: 'fuel', mobileTab: true },
  { path: '/service',     label: 'Service',   short: 'Service',  icon: 'service' },
  { path: '/parts',       label: 'Parts',     short: 'Parts',    icon: 'parts', mobileTab: true },
  { path: '/parts-store',  label: 'Parts Store', short: 'Parts Store', icon: 'parts' },
  { path: '/to-buy',      label: 'To buy',    short: 'To buy',   icon: 'cart' },
  { path: '/ipc',         label: 'IPC',       short: 'IPC',      icon: 'ipc' },
  { path: '/maintenance', label: 'Maintenance Schedule', short: 'Maintenance Schedule', icon: 'schedule' },
  { path: '/templates',   label: 'Templates', short: 'Tpl',      icon: 'templates' },
  { path: '/work-orders', label: 'Work Orders', short: 'Jobs',   icon: 'jobs' },
  { path: '/procedures',  label: 'Procedures', short: 'Proc',   icon: 'procedures', mobileTab: true },
  { path: '/snags',       label: 'Snags',     short: 'Snags',    icon: 'snags', mobileTab: true },
  { path: '/dtc',         label: 'DTC Log',   short: 'DTC',      icon: 'dtc' },
  { path: '/known-faults', label: 'Known faults', short: 'Faults', icon: 'faults' },
  { path: '/wiring',      label: 'Wiring',    short: 'Wiring',   icon: 'wiring' },
  { path: '/documents',   label: 'Documents', short: 'Docs',     icon: 'documents' },
  { path: '/analysis',    label: 'Analysis',  short: 'Stats',    icon: 'analysis' },
  { path: '/routes',      label: 'Routes',    short: 'Routes',   icon: 'routes' },
  { path: '/backup',      label: 'Backup',    short: 'Backup',   icon: 'backup' },
  { path: '/feedback',    label: 'Feedback',  short: 'Bugs',     icon: 'bug' },
]

// Phone: five fixed tabs, everything else in the More sheet.
const MOBILE_TABS = NAV_ITEMS.filter(i => i.mobileTab)
const MORE_ITEMS = NAV_ITEMS.filter(i => !i.mobileTab)

export default function Layout() {
  const { user, signOut } = useAuth()
  const { theme, setTheme } = useTheme()
  const navigate = useNavigate()
  const location = useLocation()
  const mainRef = useRef(null)
  useScrollMemory(mainRef)
  const [collapsed, setCollapsed] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  // Tablet (iPad): the side menu is hidden and slides over the page from the top-bar menu button.
  const [drawerOpen, setDrawerOpen] = useState(false)

  const toggleTheme = () => setTheme(theme === 'dark' ? 'light' : 'dark')

  useEffect(() => {
    record({ kind: 'nav', route: location.pathname })
  }, [location.pathname])

  useEffect(() => {
    if (!drawerOpen) return
    const onKey = e => { if (e.key === 'Escape') setDrawerOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawerOpen])

  // Procedure ticks saved on this device while offline are sent on app start and when back online.
  useEffect(() => {
    const storage = safeStorage(window)
    const run = () => { drainAllQueues(storage) }
    run()
    window.addEventListener('online', run)
    return () => window.removeEventListener('online', run)
  }, [])

  const handleSignOut = async () => {
    await signOut()
    navigate('/login')
  }

  return (
    <div className={`app-shell ${collapsed ? 'sidebar-collapsed' : ''} ${drawerOpen ? 'drawer-open' : ''}`}>
      {/* Desktop sidebar; on tablets it is a drawer opened from the top bar */}
      <aside className="sidebar" id="side-menu">
        <div className="sidebar-header">
          <div className="sidebar-logo">
            {!collapsed && <span className="logo-text">STALLION <span className="logo-accent">PIT</span></span>}
            {collapsed && <span className="logo-icon">S</span>}
          </div>
          <button className="sidebar-toggle" onClick={() => setCollapsed(!collapsed)}
            title={collapsed ? 'Expand' : 'Collapse'}>
            {collapsed ? '›' : '‹'}
          </button>
        </div>

        {!collapsed && <VehicleSelector />}

        <nav className="sidebar-nav">
          {NAV_ITEMS.map(item => (
            <NavLink key={item.path} to={item.path} end={item.path === '/'} onClick={() => setDrawerOpen(false)}
              className={({ isActive }) => `nav-item ${isActive ? 'nav-item-active' : ''}`}
              title={collapsed ? item.label : ''}>
              <span className="nav-icon"><NavIcon name={item.icon} /></span>
              {!collapsed && <span className="nav-label">{item.label}</span>}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-footer">
          {!collapsed && <div className="sidebar-user">{user?.email}</div>}
          <button className="btn-secondary" onClick={toggleTheme} title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}>
            <NavIcon name={theme === 'dark' ? 'sun' : 'moon'} size={16} />{!collapsed && (theme === 'dark' ? ' Light mode' : ' Dark mode')}
          </button>
          <FeedbackButton className="btn-secondary" label={<><NavIcon name="bug" size={16} />{!collapsed && ' Report a bug'}</>} />
          <button className="btn-signout" onClick={handleSignOut} title="Sign out">
            {collapsed ? <NavIcon name="power" size={16} /> : 'Sign out'}
          </button>
        </div>
      </aside>

      {/* Tablet: tap outside the open drawer to close it */}
      {drawerOpen && <div className="drawer-scrim" onClick={() => setDrawerOpen(false)} />}

      {/* Mobile top bar */}
      <header className="mobile-topbar">
        <button type="button" className="drawer-toggle" onClick={() => setDrawerOpen(o => !o)}
          aria-label={drawerOpen ? 'Close menu' : 'Open menu'} aria-expanded={drawerOpen} aria-controls="side-menu">
          <NavIcon name="more" size={22} />
        </button>
        <span className="logo-text">STALLION <span className="logo-accent">PIT</span></span>
        <div className="mobile-topbar-right">
          <VehicleSelector />
          <FeedbackButton className="btn-signout mobile-signout" label={<NavIcon name="bug" size={20} />} />
          <button className="btn-signout mobile-signout" onClick={handleSignOut} title="Sign out" aria-label="Sign out"><NavIcon name="power" size={20} /></button>
        </div>
      </header>

      <main className="main-content" ref={mainRef}>
        <Outlet />
      </main>

      {/* Mobile "More" sheet — makes the desktop-only pages reachable on phones/tablets */}
      {moreOpen && (
        <>
          <div onClick={() => setMoreOpen(false)}
            style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 60 }} />
          <div style={{ position: 'fixed', left: 0, right: 0, bottom: 64, zIndex: 61, background: 'var(--surface)', borderTop: '1px solid var(--border)', padding: 14, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
            {MORE_ITEMS.map(item => (
              <NavLink key={item.path} to={item.path} onClick={() => setMoreOpen(false)}
                className={({ isActive }) => `nav-item ${isActive ? 'nav-item-active' : ''}`}
                style={{ flexDirection: 'column', alignItems: 'center', textAlign: 'center', padding: '14px 6px', gap: 4 }}>
                <span className="nav-icon"><NavIcon name={item.icon} size={24} /></span>
                <span className="nav-label">{item.label}</span>
              </NavLink>
            ))}
            {/* Theme toggle lives here on phones so the top bar has room for the bug report button */}
            <button type="button" className="nav-item" onClick={toggleTheme}
              style={{ flexDirection: 'column', alignItems: 'center', textAlign: 'center', padding: '14px 6px', gap: 4, background: 'none', border: 'none', cursor: 'pointer' }}>
              <span className="nav-icon"><NavIcon name={theme === 'dark' ? 'sun' : 'moon'} size={24} /></span>
              <span className="nav-label">{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
            </button>
          </div>
        </>
      )}

      {/* Mobile bottom tab bar */}
      <nav className="mobile-bottomnav">
        {MOBILE_TABS.map(item => (
          <NavLink key={item.path} to={item.path} end={item.path === '/'} onClick={() => setMoreOpen(false)}
            className={({ isActive }) => `nav-item ${isActive ? 'nav-item-active' : ''}`}>
            <span className="nav-icon"><NavIcon name={item.icon} /></span>
            <span className="nav-label">{item.short}</span>
          </NavLink>
        ))}
        <button type="button" className={`nav-item ${moreOpen || /^\/parts-store(?:\/|$)/.test(location.pathname) ? 'nav-item-active' : ''}`}
          onClick={() => setMoreOpen(o => !o)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
          <span className="nav-icon"><NavIcon name="more" /></span>
          <span className="nav-label">More</span>
        </button>
      </nav>

    </div>
  )
}

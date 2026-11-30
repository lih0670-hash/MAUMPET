import { useEffect } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { copy } from '../copy'
import LogoutButton from './LogoutButton'
import PresentationStatus from './PresentationStatus'
import { isPresentation } from '../lib/presentation'

const tabs = [
  { to: '/', label: '홈' },
  { to: '/check-in', label: '마음 체크' },
  { to: '/missions', label: '미션' },
  { to: '/room', label: '방' },
  { to: '/report', label: '리포트' },
]

// 내담자 화면 공통 틀: 위 내용 + 아래 탭 바
export default function Layout() {
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  return (
    <div className={`mx-auto flex min-h-full flex-col ${['/', '/room', '/missions'].includes(pathname) ? 'max-w-5xl' : 'max-w-md md:max-w-xl'}`}>
      <main className="min-w-0 flex-1 px-5 pb-28 pt-4 md:px-8">
        <div className="mb-2 flex justify-end">{isPresentation ? <PresentationStatus /> : <LogoutButton />}</div>
        <Outlet />
      </main>
      <p className="px-5 pb-24 text-center text-[11px] text-muted">{copy.disclaimer}</p>
      <nav className="app-bottom-nav fixed inset-x-0 bottom-0 mx-auto z-30 flex max-w-md justify-around md:max-w-2xl md:rounded-t-2xl border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        {tabs.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.to === '/'}
            className={({ isActive }) =>
              `flex-1 py-3 text-center text-xs md:py-4 md:text-sm ${isActive ? 'font-semibold text-leaf-dark' : 'text-muted'}`
            }
          >
            {t.label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

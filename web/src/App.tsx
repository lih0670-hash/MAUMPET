import DemoBar from './components/DemoBar'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import Layout from './components/Layout'
import { SessionProvider, useSession } from './lib/session'
import { isLocalDemo, supabaseConfigured } from './lib/supabase'
import { isPresentation, presentationPath } from './lib/presentation'
import CheckIn from './pages/CheckIn'
import Counselor from './pages/Counselor'
import Home from './pages/Home'
import Login from './pages/Login'
import Missions from './pages/Missions'
import Onboarding from './pages/Onboarding'
import Report from './pages/Report'
import Room from './pages/Room'
import NotificationRoute from './components/NotificationRoute'
import SetPassword from './pages/SetPassword'

// 화면 흐름: 로그인 안 함 → Login / 프로필 없음 → Onboarding / 상담사 → Counselor / 내담자 → 탭 화면
function Routed() {
  const { session, profile, loading } = useSession()
  const { pathname } = useLocation()

  if (!supabaseConfigured) {
    return <p className="p-6 text-sm">web/.env.local 에 Supabase URL과 anon 키를 넣어 주세요 (README 참고).</p>
  }
  if (loading) return <p className="p-6 text-muted">불러오는 중…</p>
  if (pathname === '/set-password' && !isLocalDemo) return <SetPassword />
  if (!session) return <Login />
  if (!profile) return <Onboarding />

  if (profile.role === 'counselor') {
    return (
      <Routes>
        <Route path="*" element={<Counselor />} />
      </Routes>
    )
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="check-in" element={<CheckIn />} />
        <Route path="missions" element={<Missions />} />
        <Route path="room" element={<Room />} />
        <Route path="report" element={<Report />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

export default function App() {
  return (
    <>
    <SessionProvider>
      <BrowserRouter basename={isPresentation ? presentationPath : '/'}>
        {!isPresentation && <NotificationRoute />}
        {!isPresentation && <DemoBar />}
        <Routed />
      </BrowserRouter>
    </SessionProvider>
    </>
  )
}

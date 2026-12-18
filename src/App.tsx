import { Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { SignIn } from './components/SignIn'
import Invite from './pages/Invite'
import TripPage from './pages/TripPage'
import Trips from './pages/Trips'
import { useAuth } from './state'

function Protected({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <p className="text-slate-500">Loading…</p>
  return user ? <>{children}</> : <SignIn />
}
export default function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Protected><Trips /></Protected>} />
        <Route path="/trip/:id" element={<Protected><TripPage /></Protected>} />
        <Route path="/invite/:token" element={<Invite />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  )
}

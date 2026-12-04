import React, { useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import IDELayout from './pages/IDELayout'
import LoginPage from './pages/LoginPage'
import SignupPage from './pages/SignupPage'
import useAuthStore from './store/authStore'

function OAuthCallbackPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const login = useAuthStore((s) => s.login)

  useEffect(() => {
    const token = params.get('token')
    const rawUser = params.get('user')
    if (token) {
      let user = null
      try {
        user = rawUser ? JSON.parse(rawUser) : null
      } catch {}
      login(user, token, null, true)
      navigate('/', { replace: true })
    } else {
      navigate('/login?error=oauth_failed', { replace: true })
    }
  }, [params, login, navigate])

  return null
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<IDELayout />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/register" element={<Navigate to="/signup" replace />} />
        <Route path="/auth/callback" element={<OAuthCallbackPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}

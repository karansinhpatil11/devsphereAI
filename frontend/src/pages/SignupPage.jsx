import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { authAPI } from '../services/api'
import useAuthStore from '../store/authStore'
import { saveBrowserCredential } from '../utils/credentialHelper'
import { Lock, Mail, User, ArrowRight, Bot, AlertCircle, Github } from 'lucide-react'

export default function SignupPage() {
  const navigate = useNavigate()
  const { login, rememberMe: storedRememberMe, setRememberMe: persistRememberMe } = useAuthStore()

  const [formData, setFormData] = useState({ name: '', email: '', password: '' })
  const [rememberMe, setRememberMe] = useState(storedRememberMe ?? true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value })
    if (error) setError('')
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!formData.name || !formData.email || !formData.password) {
      setError('Please fill in all fields.')
      return
    }

    if (formData.password.length < 6) {
      setError('Password must be at least 6 characters.')
      return
    }

    setLoading(true)
    setError('')
    try {
      const cleanEmail = formData.email.trim()
      const cleanName = formData.name.trim()
      const res = await authAPI.register({
        name: cleanName,
        email: cleanEmail,
        password: formData.password,
      })
      login(res.data.user, res.data.accessToken, res.data.refreshToken, rememberMe)
      if (rememberMe) {
        await saveBrowserCredential({
          email: res.data.user?.email || cleanEmail,
          password: formData.password,
          name: res.data.user?.name || cleanName,
        })
      }
      navigate('/')
    } catch (err) {
      setError(err.response?.data?.error || 'Registration failed. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-ide-bg px-4 relative overflow-hidden">
      {/* Subtle ambient lighting */}
      <div className="absolute -top-40 -right-40 w-96 h-96 bg-ide-purple/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-ide-accent/10 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-md bg-ide-panel border border-ide-border rounded-2xl p-8 shadow-2xl relative z-10">
        {/* Brand Header */}
        <div className="flex flex-col items-center mb-8">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-ide-accent to-ide-purple flex items-center justify-center shadow-lg shadow-ide-accent/20 mb-3">
            <Bot size={26} className="text-white" />
          </div>
          <h1 className="text-xl font-bold text-ide-text-bright tracking-tight">Create an Account</h1>
          <p className="text-xs text-ide-text/60 mt-1">Join AI Developer Assistant workspace</p>
        </div>

        {/* Error message */}
        {error && (
          <div className="mb-5 flex items-center gap-2 p-3 bg-ide-red/10 border border-ide-red/30 rounded-xl text-ide-red text-xs">
            <AlertCircle size={15} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-ide-text/70 mb-1.5">Developer Name</label>
            <div className="relative flex items-center">
              <User size={15} className="absolute left-3 text-ide-text/40 pointer-events-none" />
              <input
                type="text"
                name="name"
                value={formData.name}
                onChange={handleChange}
                placeholder="Karansinh Patil"
                className="w-full bg-ide-bg border border-ide-border rounded-xl pl-9 pr-3 py-2.5 text-xs text-ide-text-bright placeholder-ide-text/30 outline-none focus:border-ide-accent transition-colors"
                autoComplete="name"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-ide-text/70 mb-1.5">Email Address</label>
            <div className="relative flex items-center">
              <Mail size={15} className="absolute left-3 text-ide-text/40 pointer-events-none" />
              <input
                type="email"
                name="email"
                value={formData.email}
                onChange={handleChange}
                placeholder="developer@example.com"
                className="w-full bg-ide-bg border border-ide-border rounded-xl pl-9 pr-3 py-2.5 text-xs text-ide-text-bright placeholder-ide-text/30 outline-none focus:border-ide-accent transition-colors"
                autoComplete="email"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-ide-text/70 mb-1.5">Password</label>
            <div className="relative flex items-center">
              <Lock size={15} className="absolute left-3 text-ide-text/40 pointer-events-none" />
              <input
                type="password"
                name="password"
                value={formData.password}
                onChange={handleChange}
                placeholder="At least 6 characters"
                className="w-full bg-ide-bg border border-ide-border rounded-xl pl-9 pr-3 py-2.5 text-xs text-ide-text-bright placeholder-ide-text/30 outline-none focus:border-ide-accent transition-colors"
                autoComplete="new-password"
                required
              />
            </div>
          </div>

          <label className="flex items-start gap-2 text-[11px] text-ide-text/75 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => {
                setRememberMe(e.target.checked)
                persistRememberMe(e.target.checked)
              }}
              className="mt-0.5 rounded border-ide-border accent-ide-accent cursor-pointer"
            />
            <span>
              Keep me signed in & remember email in local storage for future sessions
            </span>
          </label>

          <button
            type="submit"
            disabled={loading}
            className="w-full mt-2 bg-ide-accent hover:bg-ide-accent-hover text-white py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all shadow-md shadow-ide-accent/20 cursor-pointer disabled:opacity-50"
          >
            {loading ? 'Creating Account...' : 'Get Started'}
            <ArrowRight size={14} />
          </button>

          <div className="relative flex py-1 items-center">
            <div className="flex-grow border-t border-ide-border/60"></div>
            <span className="flex-shrink mx-3 text-[10px] text-ide-text/40 uppercase font-semibold">Or</span>
            <div className="flex-grow border-t border-ide-border/60"></div>
          </div>

          <button
            type="button"
            onClick={async () => {
              const rawBase = import.meta.env.VITE_API_URL || ''
              const githubAuthUrl = rawBase ? `${rawBase.replace(/\/$/, '')}/api/auth/github` : '/api/auth/github'
              try {
                const probe = await fetch(githubAuthUrl, { redirect: 'manual' })
                if (probe.status === 503) {
                  const data = await probe.json().catch(() => ({}))
                  setError(data.error || 'GitHub OAuth is not configured on the server. Please sign up with email & password above.')
                  return
                }
              } catch {}
              window.location.href = githubAuthUrl
            }}
            className="w-full py-2 bg-ide-panel hover:bg-ide-border border border-ide-border rounded-xl text-xs text-ide-text-bright font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Github size={14} />
            <span>Continue with GitHub</span>
          </button>
        </form>

        {/* Footer links */}
        <div className="mt-6 pt-5 border-t border-ide-border/60 flex items-center justify-between text-xs">
          <Link to="/" className="text-ide-text/50 hover:text-ide-text transition-colors">
            ← Continue as Guest
          </Link>
          <p className="text-ide-text/60">
            Already have an account?{' '}
            <Link to="/login" className="text-ide-accent hover:underline font-medium">
              Sign In
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}

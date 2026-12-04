import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { authAPI } from '../services/api'
import useAuthStore from '../store/authStore'
import { saveBrowserCredential } from '../utils/credentialHelper'
import { Lock, Mail, ArrowRight, Bot, AlertCircle, ShieldCheck, X } from 'lucide-react'

export default function LoginPage() {
  const navigate = useNavigate()
  const {
    login,
    savedEmail,
    savedAccounts = [],
    rememberMe: storedRememberMe,
    setRememberMe: persistRememberMe,
    removeSavedAccount,
  } = useAuthStore()

  const [formData, setFormData] = useState({ email: savedEmail || '', password: '' })
  const [rememberMe, setRememberMe] = useState(storedRememberMe ?? true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value })
    if (error) setError('')
  }

  const handleToggleRemember = (checked) => {
    setRememberMe(checked)
    persistRememberMe(checked)
  }

  const handleLoginWithCredentials = async (email, password) => {
    if (!email || !password) {
      setError('Please provide both email and password.')
      return
    }

    setLoading(true)
    setError('')
    try {
      const cleanEmail = email.trim()
      const res = await authAPI.login({
        email: cleanEmail,
        password: password,
      })
      // Store JWT tokens, authenticated user & remembered account metadata in localStorage
      login(res.data.user, res.data.accessToken, res.data.refreshToken, rememberMe)
      if (rememberMe) {
        await saveBrowserCredential({
          email: res.data.user?.email || cleanEmail,
          password,
          name: res.data.user?.name,
        })
      }
      navigate('/')
    } catch (err) {
      setError(err.response?.data?.error || 'Authentication failed. Please verify your credentials.')
    } finally {
      setLoading(false)
    }
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    handleLoginWithCredentials(formData.email, formData.password)
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-ide-bg px-4 relative overflow-hidden">
      {/* Ambient background glow */}
      <div className="absolute -top-40 -left-40 w-96 h-96 bg-ide-accent/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-40 -right-40 w-96 h-96 bg-ide-purple/10 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-md bg-ide-panel border border-ide-border rounded-2xl p-8 shadow-2xl relative z-10">
        {/* Brand Header */}
        <div className="flex flex-col items-center mb-6">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-ide-accent to-ide-purple flex items-center justify-center shadow-lg shadow-ide-accent/20 mb-3">
            <Bot size={26} className="text-white" />
          </div>
          <h1 className="text-xl font-bold text-ide-text-bright tracking-tight">AI Developer Assistant</h1>
          <div className="flex items-center gap-1.5 mt-1.5 px-2.5 py-0.5 rounded-full bg-ide-accent/15 border border-ide-accent/30 text-ide-accent text-[11px] font-medium">
            <ShieldCheck size={13} />
            <span>JWT Token Authentication</span>
          </div>
          <p className="text-xs text-ide-text/60 mt-2 text-center">
            Sign in to authenticate with secure JSON Web Tokens (JWT)
          </p>
        </div>

        {/* Error message */}
        {error && (
          <div className="mb-5 flex items-center gap-2 p-3 bg-ide-red/10 border border-ide-red/30 rounded-xl text-ide-red text-xs">
            <AlertCircle size={15} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Remembered Accounts */}
        {savedAccounts.length > 0 && (
          <div className="mb-4">
            <p className="text-[11px] font-medium text-ide-text/60 mb-1.5">Saved Accounts</p>
            <div className="flex flex-wrap gap-1.5">
              {savedAccounts.map((acc) => (
                <div
                  key={acc.email}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] transition-colors ${
                    formData.email.toLowerCase() === acc.email.toLowerCase()
                      ? 'bg-ide-accent/15 border-ide-accent/50 text-ide-text-bright'
                      : 'bg-ide-bg border-ide-border text-ide-text/80 hover:border-ide-accent/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setFormData((prev) => ({ ...prev, email: acc.email }))
                      if (error) setError('')
                    }}
                    className="cursor-pointer truncate max-w-[180px]"
                    title={acc.email}
                  >
                    {acc.name ? `${acc.name} (${acc.email})` : acc.email}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeSavedAccount(acc.email)}
                    className="text-ide-text/40 hover:text-ide-red cursor-pointer"
                    aria-label={`Remove ${acc.email}`}
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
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
                placeholder="••••••••"
                className="w-full bg-ide-bg border border-ide-border rounded-xl pl-9 pr-3 py-2.5 text-xs text-ide-text-bright placeholder-ide-text/30 outline-none focus:border-ide-accent transition-colors"
                autoComplete="current-password"
                required
              />
            </div>
          </div>

          <label className="flex items-start gap-2 text-[11px] text-ide-text/75 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => handleToggleRemember(e.target.checked)}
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
            {loading ? 'Authenticating with JWT...' : 'Sign In with JWT'}
            <ArrowRight size={14} />
          </button>
        </form>

        {/* Footer links */}
        <div className="mt-6 pt-5 border-t border-ide-border/60 flex items-center justify-between text-xs">
          <Link to="/" className="text-ide-text/50 hover:text-ide-text transition-colors">
            ← Continue as Guest
          </Link>
          <p className="text-ide-text/60">
            Need an account?{' '}
            <Link to="/signup" className="text-ide-accent hover:underline font-medium">
              Sign Up
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}

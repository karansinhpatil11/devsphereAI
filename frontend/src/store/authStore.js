import { create } from 'zustand'
import { persist } from 'zustand/middleware'

const useAuthStore = create(
  persist(
    (set) => ({
      user: null,
      accessToken: null,
      refreshToken: null,
      isAuthenticated: false,
      isLoading: false,
      rememberMe: true,
      savedEmail: '',
      savedAccounts: [],
      setUser: (user) => set({ user, isAuthenticated: !!user }),
      setAccessToken: (token) => set({ accessToken: token }),
      setRememberMe: (rememberMe) => set({ rememberMe: Boolean(rememberMe) }),
      login: (user, accessToken, refreshToken = null, rememberMe = true) =>
        set((state) => {
          const email = user?.email?.trim() || ''
          const shouldRemember = Boolean(rememberMe)
          const nextSavedAccounts =
            shouldRemember && email
              ? [
                  {
                    id: user.id || email,
                    name: user.name || email.split('@')[0],
                    email,
                    avatar: user.avatar || '',
                    lastSignedInAt: new Date().toISOString(),
                  },
                  ...(state.savedAccounts || []).filter(
                    (acc) => acc.email?.toLowerCase() !== email.toLowerCase()
                  ),
                ].slice(0, 5)
              : state.savedAccounts || []

          return {
            user,
            accessToken,
            refreshToken,
            isAuthenticated: true,
            isLoading: false,
            rememberMe: shouldRemember,
            savedEmail: shouldRemember && email ? email : '',
            savedAccounts: nextSavedAccounts,
          }
        }),
      logout: () =>
        set({
          user: null,
          accessToken: null,
          refreshToken: null,
          isAuthenticated: false,
        }),
      removeSavedAccount: (email) =>
        set((state) => {
          const clean = (email || '').toLowerCase()
          const nextAccounts = (state.savedAccounts || []).filter(
            (acc) => acc.email?.toLowerCase() !== clean
          )
          const nextEmail =
            state.savedEmail?.toLowerCase() === clean ? nextAccounts[0]?.email || '' : state.savedEmail
          return { savedAccounts: nextAccounts, savedEmail: nextEmail }
        }),
      setLoading: (isLoading) => set({ isLoading }),
      updateAccessToken: (accessToken, refreshToken) =>
        set((state) => ({
          accessToken,
          refreshToken: refreshToken || state.refreshToken,
        })),
    }),
    {
      name: 'auth-storage',
      partialize: (state) => ({
        user: state.user,
        accessToken: state.accessToken,
        refreshToken: state.refreshToken,
        isAuthenticated: state.isAuthenticated,
        rememberMe: state.rememberMe,
        savedEmail: state.savedEmail,
        savedAccounts: state.savedAccounts,
      }),
    }
  )
)

export default useAuthStore

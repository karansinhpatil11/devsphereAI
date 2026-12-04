/**
 * Store credentials in the browser's built-in Credential Management API when supported.
 * Never persists raw passwords in localStorage.
 */
export async function saveBrowserCredential({ email, password, name }) {
  if (!email || !password) return
  try {
    if (typeof window !== 'undefined' && window.PasswordCredential && navigator.credentials?.store) {
      const cred = new window.PasswordCredential({
        id: email,
        password,
        name: name || email,
      })
      await navigator.credentials.store(cred)
    }
  } catch {
    // Browser blocked or unsupported Credential Management API
  }
}

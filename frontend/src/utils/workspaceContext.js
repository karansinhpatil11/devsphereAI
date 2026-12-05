import useStore from '../store/useStore'
import { fileCache, detectLanguage } from '../store/fileStorage'

export const PROJECT_LIFECYCLE_PHASES = [
  { id: 'full_lifecycle', label: 'Full Project Lifecycle (End-to-End)' },
  { id: 'requirements', label: '1. Requirements & Planning' },
  { id: 'architecture', label: '2. Architecture & System Design' },
  { id: 'implementation', label: '3. Implementation & Core Coding' },
  { id: 'testing', label: '4. Testing, QA & Security' },
  { id: 'deployment', label: '5. Deployment, CI/CD & DevOps' },
  { id: 'maintenance', label: '6. Maintenance, Monitoring & Scaling' },
]

function flattenRepoFiles(nodes = [], acc = []) {
  for (const node of nodes) {
    if (!node) continue
    if (node.type === 'file') {
      acc.push({ name: node.name, path: node.path || node.name, lang: node.lang || detectLanguage(node.name) })
    } else if (Array.isArray(node.children)) {
      flattenRepoFiles(node.children, acc)
    }
    if (acc.length >= 30) break
  }
  return acc
}

/**
 * Collect real project, repository, open-tab, and active-editor context for AI Task/Doc generation.
 */
export function getWorkspaceProjectContext({ phase = 'full_lifecycle', focus = '' } = {}) {
  const state = useStore.getState()
  const activeTab = state.activeEditorTab
  const activeRepoName = state.activeRepoName && state.activeRepoName !== 'workspace' ? state.activeRepoName : ''

  let activeFile = ''
  let activeLang = ''
  let activeCode = ''

  if (typeof window !== 'undefined' && window.__ideActiveCode && activeTab && activeTab !== 'welcome') {
    activeFile = window.__ideActiveCode.name || activeTab
    activeLang = window.__ideActiveCode.lang || detectLanguage(activeFile)
    activeCode = (window.__ideActiveCode.content || '').slice(0, 6000)
  } else if (activeTab && activeTab !== 'welcome' && fileCache[activeTab]) {
    activeFile = fileCache[activeTab].name || activeTab
    activeLang = fileCache[activeTab].lang || detectLanguage(activeFile)
    activeCode = (fileCache[activeTab].content || '').slice(0, 6000)
  }

  const openFiles = (state.openTabs || [])
    .filter((t) => t?.id && t.id !== 'welcome')
    .map((t) => ({
      name: t.name || t.id,
      path: fileCache[t.id]?.path || t.name || t.id,
      lang: fileCache[t.id]?.lang || detectLanguage(t.name || t.id),
    }))

  const repoFiles = flattenRepoFiles(state.repositories || [])
  const seen = new Set()
  const files = [...openFiles, ...repoFiles].filter((f) => {
    const key = f.path || f.name
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })

  const cleanFocus = (focus || '').trim()
  const inferredName =
    activeRepoName ||
    (activeFile ? activeFile.replace(/\.[^.]+$/, '') : '') ||
    (cleanFocus ? cleanFocus.split(/\s+/).slice(0, 4).join(' ') : 'Project Workspace')

  const langs = [...new Set(files.map((f) => f.lang).filter(Boolean))]
  const stackSummary = langs.length > 0 ? langs.join(', ') : (activeLang || 'Multi-Language')

  return {
    phase: phase || 'full_lifecycle',
    focus: cleanFocus,
    activeFile,
    activeLang,
    activeCode,
    code: activeCode,
    files,
    projectInfo: {
      name: inferredName,
      framework: stackSummary,
      repository: activeRepoName || undefined,
      activeFile: activeFile || undefined,
      activeLang: activeLang || undefined,
      files: files.map((f) => f.path || f.name),
      phase: phase || 'full_lifecycle',
      focus: cleanFocus || undefined,
    },
  }
}

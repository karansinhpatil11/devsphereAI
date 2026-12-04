import React, { useState, useRef } from 'react'
import {
  FileCode,
  FilePlus,
  FolderOpen,
  GitBranch,
  Terminal as TerminalIcon,
  Search,
  ChevronRight,
  Code2,
  Clock,
  Sparkles,
  Command,
} from 'lucide-react'
import useStore from '../store/useStore'
import { Icons8Icon, FileIcons8 } from './Icons8Icon'

const VSCODE_LANGUAGES = [
  { id: 'c', name: 'C', ext: 'c', file: 'main.c', icon: 'C', color: 'text-slate-300' },
  { id: 'cpp', name: 'C++', ext: 'cpp', file: 'main.cpp', icon: 'C++', color: 'text-cyan-400' },
  { id: 'java', name: 'Java', ext: 'java', file: 'Main.java', icon: '☕', color: 'text-orange-400' },
  { id: 'python', name: 'Python', ext: 'py', file: 'main.py', icon: 'PY', color: 'text-sky-400' },
  { id: 'javascript', name: 'JavaScript', ext: 'js', file: 'index.js', icon: 'JS', color: 'text-amber-300' },
]

const RECENT_FILES = [
  { name: 'AppService.java', path: 'src/main/java/com/company/service' },
  { name: 'AppController.java', path: 'src/main/java/com/company/service' },
  { name: 'application.yml', path: 'src/main/resources' },
  { name: 'AppControllerTest.java', path: 'src/test/java/com/company/service' },
  { name: 'pom.xml', path: 'core-service' },
]

export default function WelcomeScreen() {
  const { createFile, openFile, loadFolder, setSidebarSection } = useStore()
  const [searchTerm, setSearchTerm] = useState('')
  const [showNewFileInput, setShowNewFileInput] = useState(false)
  const [fileNameInput, setFileNameInput] = useState('')
  const folderInputRef = useRef(null)

  React.useEffect(() => {
    const onOpenWelcomeNewFile = () => setShowNewFileInput(true)
    window.addEventListener('ide-open-welcome-new-file', onOpenWelcomeNewFile)
    return () => window.removeEventListener('ide-open-welcome-new-file', onOpenWelcomeNewFile)
  }, [])

  const handleOpenFolder = async () => {
    try {
      if (window.showDirectoryPicker) {
        const dirHandle = await window.showDirectoryPicker()
        const files = []
        async function readDirectory(handle, pathPrefix = '') {
          for await (const entry of handle.values()) {
            if (entry.kind === 'file') {
              if (entry.name.startsWith('.') || entry.name.endsWith('.png') || entry.name.endsWith('.jpg') || entry.name.endsWith('.ico') || entry.name.endsWith('.exe')) continue
              try {
                const fileData = await entry.getFile()
                const text = await fileData.text()
                const relPath = pathPrefix ? `${pathPrefix}/${entry.name}` : entry.name
                files.push({
                  name: entry.name,
                  path: relPath,
                  content: text,
                })
              } catch (e) {
                // Ignore binary/unreadable files
              }
            } else if (entry.kind === 'directory') {
              if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist' || entry.name === 'build') continue
              await readDirectory(entry, pathPrefix ? `${pathPrefix}/${entry.name}` : entry.name)
            }
          }
        }
        await readDirectory(dirHandle)
        if (files.length > 0) {
          loadFolder(dirHandle.name, files)
        }
      } else if (folderInputRef.current) {
        folderInputRef.current.click()
      }
    } catch (err) {
      if (err.name !== 'AbortError' && folderInputRef.current) {
        folderInputRef.current.click()
      }
    }
  }

  const handleFolderInputChange = async (e) => {
    const rawFiles = Array.from(e.target.files || [])
    if (rawFiles.length === 0) return
    const files = []
    for (const f of rawFiles) {
      if (f.name.startsWith('.') || f.size > 2 * 1024 * 1024) continue
      try {
        const text = await f.text()
        files.push({
          name: f.name,
          path: f.webkitRelativePath || f.name,
          content: text,
        })
      } catch (err) {
        // Skip unreadable files
      }
    }
    if (files.length > 0) {
      const folderName = (rawFiles[0].webkitRelativePath || '').split('/')[0] || 'workspace'
      loadFolder(folderName, files)
    }
  }

  const filteredLanguages = VSCODE_LANGUAGES.filter(
    (lang) =>
      lang.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      lang.ext.toLowerCase().includes(searchTerm.toLowerCase())
  )

  const handleSelectLanguage = (lang) => {
    createFile(lang.file)
  }

  const handleCreateCustomFile = (e) => {
    e.preventDefault()
    const trimmed = fileNameInput.trim()
    if (!trimmed) return
    createFile(trimmed)
    setFileNameInput('')
    setShowNewFileInput(false)
  }

  return (
    <div className="flex-1 h-full bg-ide-bg overflow-y-auto font-sans text-ide-text select-none p-8 md:p-14">
      {/* VS Code Quick Input Modal */}
      {showNewFileInput && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-start justify-center pt-20">
          <div className="w-full max-w-lg bg-ide-panel border border-ide-border rounded-xl shadow-2xl overflow-hidden slide-in text-xs">
            <div className="p-2 border-b border-ide-border flex items-center gap-2">
              <span className="text-ide-accent font-mono text-sm px-1.5">{'>'}</span>
              <input
                type="text"
                value={fileNameInput}
                onChange={(e) => setFileNameInput(e.target.value)}
                placeholder="Enter file name (e.g. main.c, main.cpp, Main.java, main.py, index.js)..."
                className="flex-1 bg-transparent text-xs text-ide-text-bright outline-none font-mono"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCreateCustomFile(e)
                  if (e.key === 'Escape') setShowNewFileInput(false)
                }}
              />
              <button
                onClick={() => setShowNewFileInput(false)}
                className="text-ide-text/40 hover:text-ide-text px-1.5"
              >
                ✕
              </button>
            </div>
            <div className="max-h-60 overflow-y-auto divide-y divide-ide-border/30">
              <div className="px-3 py-1 text-[10px] text-ide-text/40 uppercase font-semibold">
                Or select language mode:
              </div>
              {filteredLanguages.slice(0, 8).map((lang) => (
                <div
                  key={lang.id}
                  onClick={() => {
                    handleSelectLanguage(lang)
                    setShowNewFileInput(false)
                  }}
                  className="px-3 py-2 flex items-center justify-between hover:bg-ide-accent/15 hover:text-ide-text-bright cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <Icons8Icon name={lang.id} size={15} />
                    <span className="font-medium text-xs">{lang.name}</span>
                  </div>
                  <span className="text-[10px] font-mono text-ide-text/40">.{lang.ext} ({lang.file})</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="max-w-4xl mx-auto space-y-10">
        {/* VS Code Title Header */}
        <div className="space-y-1">
          <h1 className="text-3xl font-bold bg-gradient-to-r from-ide-text-bright via-emerald-300 to-ide-accent bg-clip-text text-transparent tracking-tight">
            DevSphere Code
          </h1>
          <p className="text-sm text-ide-text/60">Editing evolved</p>
        </div>

        {/* 2-Column VS Code Layout: Start & Recent (Left) + Languages & Shortcuts (Right) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-10">
          {/* Left Column: Start + Recent */}
          <div className="space-y-8">
            {/* Start Section */}
            <div className="space-y-3">
              <h2 className="text-xs font-semibold text-ide-text-bright uppercase tracking-wider">
                Start
              </h2>
              <div className="space-y-1">
                <button
                  onClick={() => setShowNewFileInput(true)}
                  className="w-full flex items-center gap-2.5 py-1.5 px-2 rounded-lg text-xs text-ide-accent hover:bg-ide-panel/80 hover:text-ide-accent-hover transition-colors text-left cursor-pointer group"
                >
                  <FilePlus size={15} className="shrink-0" />
                  <span className="font-medium group-hover:underline">New File...</span>
                  <span className="text-[10px] text-ide-text/40 font-mono ml-auto">Ctrl+Alt+N</span>
                </button>

                <button
                  onClick={handleOpenFolder}
                  className="w-full flex items-center gap-2.5 py-1.5 px-2 rounded-lg text-xs text-ide-accent hover:bg-ide-panel/80 hover:text-ide-accent-hover transition-colors text-left cursor-pointer group"
                >
                  <FolderOpen size={15} className="shrink-0" />
                  <span className="font-medium group-hover:underline">Open Folder...</span>
                </button>
                <input
                  ref={folderInputRef}
                  type="file"
                  webkitdirectory=""
                  directory=""
                  multiple
                  className="hidden"
                  onChange={handleFolderInputChange}
                />
              </div>
            </div>

            {/* Recent Files Section */}
            <div className="space-y-3">
              <h2 className="text-xs font-semibold text-ide-text-bright uppercase tracking-wider">
                Recent
              </h2>
              <div className="space-y-1">
                {RECENT_FILES.map((file) => (
                  <div
                    key={file.name}
                    onClick={() => openFile(file.name)}
                    className="flex items-center justify-between py-1.5 px-2 rounded-lg hover:bg-ide-panel/80 cursor-pointer transition-colors group"
                  >
                    <div className="flex items-center gap-2 truncate">
                      <FileIcons8 filename={file.name} size={15} className="shrink-0" />
                      <span className="text-xs text-ide-text group-hover:text-ide-text-bright truncate font-medium">
                        {file.name}
                      </span>
                    </div>
                    <span className="text-[10px] text-ide-text/40 font-mono truncate ml-2">
                      {file.path}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right Column: Select Language (VS Code QuickPick style) + Shortcuts */}
          <div className="space-y-8">
            {/* Select a Language Section */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-ide-text-bright uppercase tracking-wider">
                  Select a language
                </h2>
                <span className="text-[10px] text-ide-text/40">to get started</span>
              </div>

              {/* Search filter input */}
              <div className="flex items-center gap-2 bg-ide-panel border border-ide-border rounded-lg px-2.5 py-1.5 text-xs">
                <Search size={13} className="text-ide-text/40 shrink-0" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Select language mode (type to filter)..."
                  className="w-full bg-transparent text-xs text-ide-text-bright placeholder-ide-text/30 outline-none"
                />
              </div>

              {/* VS Code Language List */}
              <div className="bg-ide-panel/40 border border-ide-border/80 rounded-xl divide-y divide-ide-border/40 max-h-64 overflow-y-auto">
                {filteredLanguages.map((lang) => (
                  <div
                    key={lang.id}
                    onClick={() => handleSelectLanguage(lang)}
                    className="flex items-center justify-between px-3 py-2 hover:bg-ide-accent/15 cursor-pointer transition-colors group"
                  >
                    <div className="flex items-center gap-2.5">
                      <Icons8Icon name={lang.id} size={16} />
                      <span className="text-xs text-ide-text group-hover:text-ide-text-bright font-medium">
                        {lang.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-ide-text/40 font-mono">
                        .{lang.ext}
                      </span>
                      <ChevronRight size={12} className="text-ide-text/30 group-hover:text-ide-accent transition-colors" />
                    </div>
                  </div>
                ))}

                {filteredLanguages.length === 0 && (
                  <div className="p-3 text-center text-xs text-ide-text/40">
                    No language matched "{searchTerm}"
                  </div>
                )}
              </div>
            </div>

            {/* Keyboard Shortcuts Section */}
            <div className="space-y-2.5 pt-1">
              <h2 className="text-xs font-semibold text-ide-text-bright uppercase tracking-wider">
                Keyboard Shortcuts
              </h2>
              <div className="space-y-1.5 text-xs text-ide-text/70">
                <button
                  type="button"
                  onClick={() => window.__ideToggleTerminalPanel?.()}
                  className="w-full flex items-center justify-between py-1 px-2 rounded bg-ide-panel/40 hover:bg-ide-panel border border-ide-border/40 hover:border-ide-accent/40 transition-colors cursor-pointer text-left"
                >
                  <span>Toggle Integrated Terminal</span>
                  <kbd className="px-1.5 py-0.5 rounded bg-ide-bg border border-ide-border text-[10px] font-mono text-ide-accent">
                    Ctrl + `
                  </kbd>
                </button>
                <button
                  type="button"
                  onClick={() => window.__ideTriggerCompileRun?.()}
                  className="w-full flex items-center justify-between py-1 px-2 rounded bg-ide-panel/40 hover:bg-ide-panel border border-ide-border/40 hover:border-emerald-400/40 transition-colors cursor-pointer text-left"
                >
                  <span>Compile & Run Active Code</span>
                  <kbd className="px-1.5 py-0.5 rounded bg-ide-bg border border-ide-border text-[10px] font-mono text-emerald-400">
                    Ctrl + Enter
                  </kbd>
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewFileInput(true)}
                  className="w-full flex items-center justify-between py-1 px-2 rounded bg-ide-panel/40 hover:bg-ide-panel border border-ide-border/40 hover:border-ide-cyan/40 transition-colors cursor-pointer text-left"
                >
                  <span>Create New File Prompt</span>
                  <kbd className="px-1.5 py-0.5 rounded bg-ide-bg border border-ide-border text-[10px] font-mono text-ide-cyan">
                    Ctrl + Alt + N
                  </kbd>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

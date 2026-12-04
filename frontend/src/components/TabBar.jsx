import React, { useState, useEffect, useRef } from 'react'
import useStore from '../store/useStore'
import {
  X,
  FileCode,
  Terminal as TerminalIcon,
  Plus,
  Sparkles,
} from 'lucide-react'
import { Icons8Icon, FileIcons8 } from './Icons8Icon'

function TabIcon({ tab }) {
  if (tab.id === 'welcome') return <span className="text-[11px]">✨</span>
  if (tab.id === 'terminal') return <Icons8Icon name="terminal" size={13} />
  // compiler now opens in bottom panel, not as a tab

  return <FileIcons8 filename={tab.name || tab.id} size={14} className="shrink-0" />
}

export default function TabBar() {
  const { openTabs, activeEditorTab, setActiveEditorTab, closeTab, createFile } = useStore()
  const [showNewFileModal, setShowNewFileModal] = useState(false)
  const [newFileName, setNewFileName] = useState('')
  const modalRef = useRef(null)
  const newFileInputRef = useRef(null)

  useEffect(() => {
    const handleOpenNewFile = () => {
      if (activeEditorTab === 'welcome' || openTabs.length === 0) {
        window.dispatchEvent(new CustomEvent('ide-open-welcome-new-file'))
      } else {
        setShowNewFileModal(true)
        setTimeout(() => newFileInputRef.current?.focus(), 0)
      }
    }
    window.addEventListener('ide-open-new-file', handleOpenNewFile)
    return () => window.removeEventListener('ide-open-new-file', handleOpenNewFile)
  }, [activeEditorTab, openTabs.length])

  useEffect(() => {
    if (!showNewFileModal) return
    const handleOutside = (e) => {
      if (modalRef.current && !modalRef.current.contains(e.target)) {
        setShowNewFileModal(false)
      }
    }
    const handleEsc = (e) => {
      if (e.key === 'Escape') setShowNewFileModal(false)
    }
    document.addEventListener('mousedown', handleOutside)
    window.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      window.removeEventListener('keydown', handleEsc)
    }
  }, [showNewFileModal])

  const handleCreateFileSubmit = (e) => {
    e.preventDefault()
    const trimmed = newFileName.trim()
    if (!trimmed) return
    createFile(trimmed)
    setNewFileName('')
    setShowNewFileModal(false)
  }

  const handleQuickLanguage = (langExt) => {
    const defaultNames = {
      py: 'main.py',
      js: 'index.js',
      ts: 'index.ts',
      cpp: 'main.cpp',
      java: 'Main.java',
      go: 'main.go',
      rs: 'main.rs',
      html: 'index.html',
    }
    const name = defaultNames[langExt] || `file.${langExt}`
    createFile(name)
    setShowNewFileModal(false)
  }

  return (
    <div className="flex items-center bg-ide-sidebar border-b border-ide-border overflow-x-auto shrink-0 relative" style={{ minHeight: '35px', height: '35px' }}>
      {/* Tabs List */}
      <div className="flex items-stretch h-full overflow-x-auto">
        {openTabs.map((tab) => {
          const isActive = tab.id === activeEditorTab
          return (
            <div
              key={tab.id}
              onClick={() => setActiveEditorTab(tab.id)}
              className={`
                flex items-center gap-2 px-3.5 text-xs cursor-pointer whitespace-nowrap border-r border-ide-border shrink-0 transition-all group relative select-none
                ${isActive
                  ? 'bg-ide-panel text-ide-text-bright'
                  : 'text-ide-text hover:bg-ide-panel/50 hover:text-ide-text-bright'
                }
              `}
            >
              {/* Active tab top border indicator */}
              {isActive && (
                <div className="absolute top-0 left-0 right-0 h-0.5 bg-ide-accent shadow-[0_0_8px_rgba(0,255,136,0.6)]" />
              )}
              <TabIcon tab={tab} />
              <span>{tab.name}</span>
              {tab.closable && (
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    closeTab(tab.id)
                  }}
                  title="Close tab"
                  className="opacity-60 group-hover:opacity-100 hover:text-white transition-all rounded p-0.5 hover:bg-ide-border cursor-pointer ml-1"
                >
                  <X size={10} />
                </button>
              )}
            </div>
          )
        })}
      </div>

      {/* VS Code New File (+) Button */}
      <div className="relative flex items-center px-1 shrink-0" ref={modalRef}>
        <button
          onClick={() => setShowNewFileModal(!showNewFileModal)}
          title="New File (Ctrl+Alt+N)"
          className="p-1.5 rounded hover:bg-ide-border text-ide-text hover:text-ide-text-bright transition-colors cursor-pointer"
        >
          <Plus size={14} />
        </button>

        {/* New File Inline Dropdown */}
        {showNewFileModal && (
          <div className="absolute top-full left-0 mt-1 w-72 bg-ide-panel border border-ide-border rounded-xl shadow-2xl z-50 p-3 text-xs slide-in">
            <div className="flex items-center justify-between mb-2">
              <span className="font-semibold text-ide-text-bright text-[11px] uppercase tracking-wider">
                Create New File
              </span>
              <button
                type="button"
                onClick={() => setShowNewFileModal(false)}
                className="text-ide-text/40 hover:text-ide-text cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateFileSubmit} className="space-y-2">
              <input
                ref={newFileInputRef}
                type="text"
                value={newFileName}
                onChange={(e) => setNewFileName(e.target.value)}
                placeholder="e.g. main.c, main.cpp, Main.java, main.py, index.js"
                autoFocus
                className="w-full bg-ide-bg border border-ide-border rounded-lg px-2.5 py-1.5 text-xs text-ide-text-bright font-mono outline-none focus:border-ide-accent placeholder-ide-text/30"
              />
              <button
                type="submit"
                disabled={!newFileName.trim()}
                className="w-full py-1.5 bg-ide-accent hover:bg-ide-accent-hover disabled:opacity-40 text-white rounded-lg text-xs font-semibold cursor-pointer transition-colors"
              >
                Create File
              </button>
            </form>

            <div className="mt-2 pt-2 border-t border-ide-border/60">
              <span className="text-[10px] text-ide-text/40 block mb-1 font-semibold uppercase">
                Select language mode:
              </span>
              <div className="max-h-36 overflow-y-auto divide-y divide-ide-border/30">
                {[
                  { label: 'C', ext: 'c' },
                  { label: 'C++', ext: 'cpp' },
                  { label: 'Java', ext: 'java' },
                  { label: 'Python', ext: 'py' },
                  { label: 'JavaScript', ext: 'js' },
                ].map((item) => (
                  <div
                    key={item.ext}
                    onClick={() => handleQuickLanguage(item.ext)}
                    className="flex items-center justify-between px-2 py-1.5 hover:bg-ide-accent/15 cursor-pointer text-ide-text hover:text-ide-text-bright rounded transition-colors text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <Icons8Icon name={item.ext} size={13} />
                      <span>{item.label}</span>
                    </div>
                    <span className="text-[10px] font-mono text-ide-text/40">.{item.ext}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

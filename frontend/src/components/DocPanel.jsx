import React, { useState, useEffect, useRef } from 'react'
import { docAPI, generateDocs } from '../services/api'
import { PROJECT_LIFECYCLE_PHASES, getWorkspaceProjectContext } from '../utils/workspaceContext'
import { BookOpen, Search, Plus, FileText, ChevronRight, ArrowLeft, Sparkles, Loader2, Trash2, CheckSquare } from 'lucide-react'

const AI_DOC_TYPES = [
  { id: 'srs_requirements', label: '📋 Requirements & SRS' },
  { id: 'architecture_design', label: '🏗️ Architecture & Design' },
  { id: 'readme', label: '📘 README.md' },
  { id: 'api_docs', label: '📑 API & Interface Docs' },
  { id: 'test_plan', label: '🧪 Test Plan & QA' },
  { id: 'installation', label: '⚙️ Installation Guide' },
  { id: 'deployment_guide', label: '🚀 Deployment & Runbook' },
  { id: 'summary', label: '📊 Project Summary' },
]

export default function DocPanel() {
  const [docs, setDocs] = useState([])
  const [search, setSearch] = useState('')
  const [selectedDoc, setSelectedDoc] = useState(null)
  const [loading, setLoading] = useState(false)
  const [showCreate, setShowCreate] = useState(false)
  const [showAiMenu, setShowAiMenu] = useState(false)
  const [aiPhase, setAiPhase] = useState('full_lifecycle')
  const [aiFocus, setAiFocus] = useState('')
  const [generatingAi, setGeneratingAi] = useState(false)
  const aiMenuRef = useRef(null)
  const [newTitle, setNewTitle] = useState('')
  const [newCategory, setNewCategory] = useState('General')
  const [newContent, setNewContent] = useState('')
  const [selectedIds, setSelectedIds] = useState([])
  const [isDeletingBatch, setIsDeletingBatch] = useState(false)
  const [confirmBatchDelete, setConfirmBatchDelete] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const fetchDocs = async (query = '') => {
    setLoading(true)
    try {
      const res = await docAPI.getDocs(query)
      setDocs(res.data)
    } catch (e) {
      console.error(e)
    } finally {
      setLoading(false)
    }
  }

  const handleDeleteDoc = async (id, e) => {
    if (e) e.stopPropagation()
    if (!id) return
    setErrorMsg('')
    try {
      await docAPI.deleteDoc(id)
      setDocs((prev) => prev.filter((d) => d.id !== id))
      setSelectedIds((prev) => prev.filter((item) => item !== id))
      setConfirmBatchDelete(false)
      if (selectedDoc && selectedDoc.id === id) {
        setSelectedDoc(null)
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Failed to delete document.')
      console.error('Failed to delete doc:', err)
    }
  }

  const handleToggleSelect = (id, e) => {
    e.stopPropagation()
    setConfirmBatchDelete(false)
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  const handleSelectAllToggle = () => {
    setConfirmBatchDelete(false)
    if (selectedIds.length === docs.length) {
      setSelectedIds([])
    } else {
      setSelectedIds(docs.map((d) => d.id))
    }
  }

  const handleBatchDelete = async () => {
    if (selectedIds.length === 0) return
    if (!confirmBatchDelete) {
      setConfirmBatchDelete(true)
      return
    }
    setIsDeletingBatch(true)
    setErrorMsg('')
    try {
      await Promise.all(selectedIds.map((id) => docAPI.deleteDoc(id)))
      setDocs((prev) => prev.filter((d) => !selectedIds.includes(d.id)))
      if (selectedDoc && selectedIds.includes(selectedDoc.id)) {
        setSelectedDoc(null)
      }
      setSelectedIds([])
      setConfirmBatchDelete(false)
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Failed to delete selected documents.')
      console.error('Failed to delete docs:', err)
    } finally {
      setIsDeletingBatch(false)
    }
  }

  useEffect(() => {
    fetchDocs(search)
  }, [search])

  useEffect(() => {
    const handleSync = () => fetchDocs(search)
    window.addEventListener('docs-updated', handleSync)
    return () => window.removeEventListener('docs-updated', handleSync)
  }, [search])

  useEffect(() => {
    if (!showAiMenu) return
    const handleOutside = (e) => {
      if (aiMenuRef.current && !aiMenuRef.current.contains(e.target)) {
        setShowAiMenu(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [showAiMenu])

  const handleAiGenerate = async (docType) => {
    setGeneratingAi(true)
    setShowAiMenu(false)
    setErrorMsg('')
    try {
      const contextPayload = getWorkspaceProjectContext({ phase: aiPhase, focus: aiFocus })
      const res = await generateDocs({
        ...contextPayload,
        docType,
        saveToDocs: true,
      })
      await fetchDocs(search)
      if (res.data) {
        setSelectedDoc({
          id: res.data.savedId || res.data.id,
          title: res.data.title,
          category: res.data.category,
          content: res.data.content,
          tags: res.data.tags || [],
        })
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Failed to generate documentation.')
      console.error(err)
    } finally {
      setGeneratingAi(false)
    }
  }

  const handleCreate = async (e) => {
    e.preventDefault()
    if (!newTitle.trim()) return
    try {
      const res = await docAPI.createDoc({
        title: newTitle,
        category: newCategory,
        content: newContent,
      })
      setDocs([res.data, ...docs])
      setSelectedDoc(res.data)
      setShowCreate(false)
      setNewTitle('')
      setNewContent('')
    } catch (e) {
      console.error(e)
    }
  }

  if (selectedDoc) {
    return (
      <div className="flex flex-col h-full overflow-hidden text-xs">
        {/* Back header */}
        <div className="flex items-center justify-between px-3 py-2 border-b border-ide-border shrink-0 bg-ide-bg">
          <button
            onClick={() => setSelectedDoc(null)}
            className="flex items-center gap-1 text-[11px] text-ide-text hover:text-ide-text-bright transition-colors cursor-pointer"
          >
            <ArrowLeft size={13} />
            <span>All Docs</span>
          </button>
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-ide-accent bg-ide-accent/10 px-2 py-0.5 rounded-full font-medium">
              {selectedDoc.category}
            </span>
            <button
              onClick={(e) => handleDeleteDoc(selectedDoc.id, e)}
              className="flex items-center gap-1 text-[11px] text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 px-2 py-0.5 rounded transition-colors cursor-pointer border border-rose-500/20"
              title="Delete Document"
            >
              <Trash2 size={12} />
              <span>Delete</span>
            </button>
          </div>
        </div>

        {/* Document Content View */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          <h2 className="text-sm font-bold text-ide-text-bright">{selectedDoc.title}</h2>
          <div className="text-[11px] text-ide-text/70 whitespace-pre-wrap leading-relaxed font-mono bg-ide-bg p-3 rounded-xl border border-ide-border/50">
            {selectedDoc.content}
          </div>
          {selectedDoc.tags?.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-2">
              {selectedDoc.tags.map((t) => (
                <span key={t} className="text-[9px] bg-ide-border/40 text-ide-text/50 px-1.5 py-0.5 rounded">
                  #{t}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full overflow-hidden text-xs">
      {/* Search Header */}
      <div className="p-2 border-b border-ide-border shrink-0 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[10px] text-ide-text/40 font-semibold uppercase tracking-wider">
            Documentation ({docs.length})
          </span>
          <div className="flex items-center gap-1.5 relative" ref={aiMenuRef}>
            {docs.length > 0 && (
              <button
                onClick={handleSelectAllToggle}
                title="Select / Multi-select Documents"
                className={`flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border transition-colors cursor-pointer ${
                  selectedIds.length > 0
                    ? 'bg-ide-accent/20 border-ide-accent text-ide-accent font-semibold'
                    : 'border-ide-border text-ide-text hover:text-ide-text-bright'
                }`}
              >
                <CheckSquare size={11} />
                <span>{selectedIds.length > 0 ? `${selectedIds.length} Sel` : 'Select'}</span>
              </button>
            )}
            <button
              onClick={() => setShowAiMenu(!showAiMenu)}
              disabled={generatingAi}
              className="flex items-center gap-1 text-[11px] text-ide-purple hover:text-ide-purple/80 transition-colors cursor-pointer disabled:opacity-50"
              title="Generate with Gemini"
            >
              {generatingAi ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
              <span>AI Generate</span>
            </button>
            <button
              onClick={() => setShowCreate(!showCreate)}
              className="flex items-center gap-1 text-[11px] text-ide-accent hover:text-ide-accent-hover transition-colors cursor-pointer"
            >
              <Plus size={13} />
              <span>New</span>
            </button>

            {/* AI Generator Dropdown Menu */}
            {showAiMenu && (
              <div className="absolute top-full right-0 mt-1 w-56 bg-ide-panel border border-ide-border rounded-xl shadow-2xl z-50 p-2 text-xs slide-in space-y-1.5">
                <div className="flex items-center justify-between px-1 pb-1 border-b border-ide-border/50">
                  <span className="text-[9px] text-ide-purple font-semibold uppercase tracking-wider">
                    AI Lifecycle Docs
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAiMenu(false)}
                    className="text-[10px] text-ide-text/40 hover:text-ide-text cursor-pointer"
                  >
                    ✕
                  </button>
                </div>

                <select
                  value={aiPhase}
                  onChange={(e) => setAiPhase(e.target.value)}
                  className="w-full bg-ide-bg border border-ide-border rounded-lg px-2 py-1 text-[11px] text-ide-text-bright outline-none focus:border-ide-purple cursor-pointer"
                >
                  {PROJECT_LIFECYCLE_PHASES.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  value={aiFocus}
                  onChange={(e) => setAiFocus(e.target.value)}
                  placeholder="Project / topic (optional)..."
                  className="w-full bg-ide-bg border border-ide-border rounded-lg px-2 py-1 text-[11px] text-ide-text-bright placeholder-ide-text/30 outline-none focus:border-ide-purple"
                />

                <div className="max-h-48 overflow-y-auto space-y-0.5 pt-0.5">
                  {AI_DOC_TYPES.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => handleAiGenerate(item.id)}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-ide-text hover:text-ide-text-bright hover:bg-ide-border text-left cursor-pointer text-[11px]"
                    >
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="relative flex items-center">
          <Search size={12} className="absolute left-2.5 text-ide-text/40 pointer-events-none" />
          <input
            type="text"
            placeholder="Search docs or tags..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-ide-bg border border-ide-border rounded-lg pl-7 pr-2.5 py-1 text-xs text-ide-text-bright placeholder-ide-text/30 outline-none focus:border-ide-accent"
          />
        </div>
      </div>

      {/* Multi-Selection Batch Action Bar */}
      {selectedIds.length > 0 && (
        <div className="flex items-center justify-between px-3 py-1.5 bg-ide-panel border-b border-ide-accent/30 shrink-0 text-xs slide-in">
          <label className="flex items-center gap-2 cursor-pointer text-ide-text-bright text-[11px] font-medium">
            <input
              type="checkbox"
              checked={docs.length > 0 && selectedIds.length === docs.length}
              onChange={handleSelectAllToggle}
              className="w-3.5 h-3.5 rounded accent-ide-accent cursor-pointer"
            />
            <span>{selectedIds.length} Selected</span>
          </label>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setSelectedIds([])
                setConfirmBatchDelete(false)
              }}
              className="text-[10px] text-ide-text/50 hover:text-ide-text cursor-pointer"
            >
              Cancel
            </button>
            <button
              onClick={handleBatchDelete}
              disabled={isDeletingBatch}
              className={`flex items-center gap-1 text-[10px] font-semibold px-2 py-1 rounded-md border transition-colors cursor-pointer shadow-sm ${
                confirmBatchDelete
                  ? 'bg-rose-600 hover:bg-rose-500 text-white border-rose-500'
                  : 'bg-rose-500/20 hover:bg-rose-500/30 text-rose-400 border-rose-500/40'
              }`}
            >
              <Trash2 size={11} />
              <span>{confirmBatchDelete ? `Confirm (${selectedIds.length})` : `Delete (${selectedIds.length})`}</span>
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="px-3 py-1.5 bg-ide-red/10 border-b border-ide-red/30 text-ide-red text-[10px] flex items-center justify-between gap-2 shrink-0">
          <span className="truncate">{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg('')} className="cursor-pointer hover:underline shrink-0">✕</button>
        </div>
      )}

      {/* New Doc Form */}
      {showCreate && (
        <form onSubmit={handleCreate} className="p-3 bg-ide-bg border-b border-ide-border flex flex-col gap-2 shrink-0">
          <input
            type="text"
            placeholder="Document title..."
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            className="w-full bg-ide-panel border border-ide-border rounded-lg px-2.5 py-1.5 text-xs text-ide-text-bright placeholder-ide-text/30 outline-none focus:border-ide-accent"
            autoFocus
          />
          <input
            type="text"
            placeholder="Category (e.g. Architecture, API, Setup)..."
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value)}
            className="w-full bg-ide-panel border border-ide-border rounded-lg px-2.5 py-1 text-xs text-ide-text-bright placeholder-ide-text/30 outline-none focus:border-ide-accent"
          />
          <textarea
            placeholder="Markdown content..."
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
            rows={4}
            className="w-full bg-ide-panel border border-ide-border rounded-lg px-2.5 py-1 text-xs text-ide-text-bright placeholder-ide-text/30 outline-none focus:border-ide-accent resize-none font-mono"
          />
          <div className="flex justify-end gap-2 mt-1">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-2.5 py-1 rounded-lg text-ide-text/50 hover:text-ide-text transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3 py-1 bg-ide-accent hover:bg-ide-accent-hover text-white rounded-lg font-medium transition-colors cursor-pointer"
            >
              Save Doc
            </button>
          </div>
        </form>
      )}

      {/* Docs List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        {loading && <p className="text-center text-ide-text/40 py-4">Loading documents...</p>}
        {!loading && docs.length === 0 && (
          <div className="text-center py-8 text-ide-text/40">
            <BookOpen size={24} className="mx-auto mb-2 opacity-30" />
            <p>No documentation found</p>
          </div>
        )}
        {docs.map((doc) => {
          const isSelected = selectedIds.includes(doc.id)
          return (
            <div
              key={doc.id}
              onClick={() => setSelectedDoc(doc)}
              className={`p-2.5 rounded-xl border transition-all cursor-pointer group flex items-center justify-between ${
                isSelected
                  ? 'bg-ide-accent/15 border-ide-accent shadow-[0_0_8px_rgba(0,255,136,0.15)]'
                  : 'bg-ide-panel border-ide-border hover:border-ide-accent/40'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1 mr-2">
                <input
                  type="checkbox"
                  checked={isSelected}
                  onChange={(e) => handleToggleSelect(doc.id, e)}
                  onClick={(e) => e.stopPropagation()}
                  title="Select doc"
                  className="w-3.5 h-3.5 rounded accent-ide-accent cursor-pointer shrink-0"
                />
                <FileText size={14} className="text-ide-accent shrink-0" />
                <div className="min-w-0">
                  <p className="font-medium text-xs text-ide-text-bright truncate">{doc.title}</p>
                  <p className="text-[10px] text-ide-text/40">{doc.category}</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={(e) => handleDeleteDoc(doc.id, e)}
                  title="Delete Document"
                  className="p-1 rounded text-ide-text/40 hover:text-rose-400 hover:bg-rose-500/15 transition-all opacity-60 group-hover:opacity-100 cursor-pointer"
                >
                  <Trash2 size={13} />
                </button>
                <ChevronRight size={13} className="text-ide-text/30 group-hover:text-ide-accent transition-colors shrink-0" />
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

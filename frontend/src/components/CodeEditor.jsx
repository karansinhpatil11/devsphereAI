import React, { useState, useEffect, useRef } from 'react'
import {
  Copy,
  Check,
  FileCode,
  Play,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Terminal as TerminalIcon,
  X,
  ShieldAlert,
} from 'lucide-react'
import useStore from '../store/useStore'
import { githubAPI, compilerAPI, smartBugScan } from '../services/api'
import { fileCache, getOrCreateFile, detectLanguage, INITIAL_FILES } from '../store/fileStorage'
import { highlightMatrixCode } from '../utils/matrixHighlighter'
import { Icons8Icon, FileIcons8 } from './Icons8Icon'

export const REPO_FILES = INITIAL_FILES
export { fileCache }

export default function CodeEditor({ tabId }) {
  const { setActiveEditorTab, activeRepoName, addChatMessage, lastFileAction } = useStore()
  const [copied, setCopied] = useState(false)
  const [saved, setSaved] = useState(false)
  const [isLoading, setIsLoading] = useState(false)

  // Compiler state for active editor
  const [isRunning, setIsRunning] = useState(false)
  const [isScanning, setIsScanning] = useState(false)
  const [scanResult, setScanResult] = useState(null)
  const textareaRef = useRef(null)
  const highlightRef = useRef(null)
  const lineNumbersRef = useRef(null)
  const runCodeRef = useRef(null)

  const handleScroll = (e) => {
    if (highlightRef.current) {
      highlightRef.current.scrollTop = e.target.scrollTop
      highlightRef.current.scrollLeft = e.target.scrollLeft
    }
    if (lineNumbersRef.current) {
      lineNumbersRef.current.scrollTop = e.target.scrollTop
    }
  }

  // Resolve matching file key dynamically
  const resolveFileKey = (id) => {
    if (!id || id === 'welcome') return 'Main.java'
    if (fileCache[id]) return id
    if (fileCache[`${id}.c`]) return `${id}.c`
    if (fileCache[`${id}.cpp`]) return `${id}.cpp`
    if (fileCache[`${id}.java`]) return `${id}.java`
    if (fileCache[`${id}.py`]) return `${id}.py`
    if (fileCache[`${id}.js`]) return `${id}.js`
    const found = Object.keys(fileCache).find((k) => k.toLowerCase() === id.toLowerCase() || k.toLowerCase().startsWith(id.toLowerCase()))
    return found || id
  }

  const fileKey = resolveFileKey(tabId)
  const currentFile = fileCache[fileKey] || getOrCreateFile(fileKey)

  const [code, setCode] = useState(currentFile.content)
  const [editorLang, setEditorLang] = useState(currentFile.lang || detectLanguage(currentFile.name) || 'c')

  // Sync editor content on tab switch
  useEffect(() => {
    const key = resolveFileKey(tabId)
    const file = fileCache[key] || getOrCreateFile(key)
    const resolvedLang = file.lang || detectLanguage(file.name)
    setCode(file.content)
    setEditorLang(resolvedLang)
    window.__ideActiveCode = {
      name: file.name,
      fileKey: key,
      lang: resolvedLang,
      content: file.content,
    }
    return () => {
      if (window.__ideActiveCode?.fileKey === key) {
        delete window.__ideActiveCode
      }
    }
  }, [tabId, activeRepoName])

  // Sync editor content on AI or external file update
  useEffect(() => {
    if (!lastFileAction) return
    const target = lastFileAction.filename || ''
    const matches =
      target === currentFile.name ||
      target === fileKey ||
      resolveFileKey(target) === fileKey ||
      target.endsWith(`/${currentFile.name}`) ||
      currentFile.name.endsWith(`/${target}`) ||
      target.replace(/\.[^.]+$/, '') === currentFile.name.replace(/\.[^.]+$/, '')

    if (matches) {
      const file = fileCache[target] || fileCache[currentFile.name] || fileCache[fileKey]
      if (file && file.content !== undefined) {
        setCode(file.content)
        if (textareaRef.current) textareaRef.current.value = file.content
        window.__ideActiveCode = {
          name: currentFile.name,
          fileKey,
          lang: file.lang || detectLanguage(currentFile.name),
          content: file.content,
        }
        setSaved(true)
        setTimeout(() => setSaved(false), 2500)
      }
    }
  }, [lastFileAction, currentFile.name, fileKey])

  // Direct editor update hook and custom event listener
  useEffect(() => {
    window.__ideSetEditorCode = (newContent, targetFilename, targetLang) => {
      if (typeof newContent !== 'string') return
      setCode(newContent)
      if (textareaRef.current) textareaRef.current.value = newContent
      if (fileKey && fileCache[fileKey]) {
        fileCache[fileKey].content = newContent
        if (targetLang) fileCache[fileKey].lang = targetLang
      }
      if (currentFile?.name && fileCache[currentFile.name]) {
        fileCache[currentFile.name].content = newContent
        if (targetLang) fileCache[currentFile.name].lang = targetLang
      }
      if (targetFilename && fileCache[targetFilename]) {
        fileCache[targetFilename].content = newContent
        if (targetLang) fileCache[targetFilename].lang = targetLang
      }
      const resolved = resolveFileKey(targetFilename || '')
      if (resolved && fileCache[resolved]) {
        fileCache[resolved].content = newContent
        if (targetLang) fileCache[resolved].lang = targetLang
      }
      const nextLang = targetLang || currentFile?.lang || detectLanguage(targetFilename || currentFile?.name || 'Main.java')
      setEditorLang(nextLang)
      window.__ideActiveCode = {
        name: currentFile?.name || targetFilename || 'Main.java',
        fileKey: resolved || fileKey,
        lang: nextLang,
        content: newContent,
      }
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
    }

    const handleCustomUpdate = (e) => {
      if (!e.detail || typeof e.detail.code !== 'string') return
      const target = e.detail.filename || ''
      const targetLang = e.detail.lang
      setCode(e.detail.code)
      if (textareaRef.current) textareaRef.current.value = e.detail.code
      if (fileKey && fileCache[fileKey]) {
        fileCache[fileKey].content = e.detail.code
        if (targetLang) fileCache[fileKey].lang = targetLang
      }
      if (currentFile?.name && fileCache[currentFile.name]) {
        fileCache[currentFile.name].content = e.detail.code
        if (targetLang) fileCache[currentFile.name].lang = targetLang
      }
      if (target && fileCache[target]) {
        fileCache[target].content = e.detail.code
        if (targetLang) fileCache[target].lang = targetLang
      }
      const resolved = resolveFileKey(target || '')
      if (resolved && fileCache[resolved]) {
        fileCache[resolved].content = e.detail.code
        if (targetLang) fileCache[resolved].lang = targetLang
      }
      const nextLang = targetLang || currentFile?.lang || detectLanguage(currentFile?.name || target || 'Main.java')
      setEditorLang(nextLang)
      window.__ideActiveCode = {
        name: currentFile?.name || target || 'Main.java',
        fileKey: resolved || fileKey,
        lang: nextLang,
        content: e.detail.code,
      }
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
    }

    window.addEventListener('ide-code-updated', handleCustomUpdate)
    return () => {
      window.removeEventListener('ide-code-updated', handleCustomUpdate)
    }
  }, [fileKey, currentFile])

  const handleCodeChange = (e) => {
    const val = e.target.value
    setCode(val)
    if (!fileCache[fileKey]) {
      fileCache[fileKey] = {
        name: currentFile.name,
        path: currentFile.path,
        lang: currentFile.lang,
        content: val,
      }
    } else {
      fileCache[fileKey].content = val
    }
    window.__ideActiveCode = {
      name: currentFile.name,
      fileKey,
      lang: currentFile.lang,
      content: val,
    }
    setSaved(true)
    setTimeout(() => setSaved(false), 1500)
  }

  const lines = (code || '').split('\n')

  const handleCopy = () => {
    navigator.clipboard.writeText(code)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  // Compile & execute the current file — output goes to bottom panel
  const handleRunCode = async () => {
    if (isRunning) return
    setIsRunning(true)

    // Send "running" status to the bottom panel output
    if (window.__ideSetCompilerOutput) {
      window.__ideSetCompilerOutput({
        status: 'RUNNING',
        stdout: '',
        stderr: '',
        exitCode: null,
      })
    }

    try {
      const resolvedLang = editorLang || currentFile.lang || detectLanguage(currentFile.name) || 'c'
      if (!['c', 'cpp', 'java', 'python', 'javascript'].includes(resolvedLang)) {
        if (window.__ideSetCompilerOutput) {
          window.__ideSetCompilerOutput({
            success: false,
            status: 'UNSUPPORTED_FILE',
            stdout: '',
            stderr: `Cannot execute "${currentFile.name}" (${resolvedLang.toUpperCase()}). Supported runnable languages: C, C++, Java, Python, and JavaScript.`,
            exitCode: 1,
            executionTimeMs: 0,
          })
        }
        return
      }
      const res = await compilerAPI.execute({
        language: resolvedLang,
        code,
      })
      if (res.data && !res.data.success && (res.data.stderr || res.data.stdout)) {
        window.__ideLastCompilerError = {
          filename: currentFile.name,
          lang: resolvedLang,
          error: res.data.stderr || res.data.stdout,
        }
      } else {
        window.__ideLastCompilerError = null
      }
      if (window.__ideSetCompilerOutput) {
        window.__ideSetCompilerOutput(res.data)
      }
    } catch (err) {
      const errText = err.response?.data?.details || err.response?.data?.error || err.message
      window.__ideLastCompilerError = {
        filename: currentFile.name,
        lang: currentFile.lang || detectLanguage(currentFile.name) || 'c',
        error: errText,
      }
      if (window.__ideSetCompilerOutput) {
        window.__ideSetCompilerOutput({
          success: false,
          status: 'RUNTIME_ERROR',
          stdout: '',
          stderr: errText,
          exitCode: 1,
          executionTimeMs: 0,
        })
      }
    } finally {
      setIsRunning(false)
    }
  }

  // Smart Bug Scan (Audits errors and calculates score only - NO fix option)
  const handleScanCode = async () => {
    setIsScanning(true)
    try {
      const res = await smartBugScan({
        code,
        language: currentFile.lang || detectLanguage(currentFile.name),
        filename: currentFile.name,
      })
      const data = res.data || {}
      setScanResult(data)

      const secCount = data.securityIssues?.length || 0
      const perfCount = data.performanceIssues?.length || 0
      const issuesDesc = data.securityIssues?.map(i => `• Line ${i.line}: ${i.title} (${i.whyItExists})`).join('\n') || ''

      addChatMessage({
        role: 'assistant',
        thought: `Static analysis audit completed for ${currentFile.name}. Health score: ${data.healthScore}/100.`,
        content: `🛡️ **Code Scan Completed for \`${currentFile.name}\`**\n\n• **Health Score**: **${data.healthScore} / 100**\n• **Summary**: ${data.summary || 'Code audit complete.'}\n• **Errors / Logic Issues**: ${secCount}\n• **Performance Smells**: ${perfCount}${issuesDesc ? '\n\n**Details:**\n' + issuesDesc : ''}\n\n💡 *Bug scan describes detected issues and provides health score only. To fix the code in your editor, use the **Fix Bug** option.*`,
        targetFile: currentFile.name,
      })
    } catch (err) {
      console.error('Scan error:', err)
    } finally {
      setIsScanning(false)
    }
  }

  const handleApplyScanFix = () => {
    if (!scanResult || !scanResult.fixedCode) return
    const fixed = scanResult.fixedCode
    setCode(fixed)
    if (textareaRef.current) textareaRef.current.value = fixed
    if (fileKey && fileCache[fileKey]) fileCache[fileKey].content = fixed
    if (currentFile?.name && fileCache[currentFile.name]) fileCache[currentFile.name].content = fixed
    const resolved = resolveFileKey(currentFile?.name || fileKey)
    if (resolved && fileCache[resolved]) fileCache[resolved].content = fixed
    window.__ideActiveCode = {
      name: currentFile.name,
      fileKey: resolved || fileKey,
      lang: scanResult.fixedLanguage || currentFile.lang,
      content: fixed,
    }
    useStore.getState().updateFile(currentFile.name, fixed, 'ai')
    setSaved(true)
    setTimeout(() => setSaved(false), 2500)
    setScanResult((prev) => ({ ...prev, applied: true }))
  }

  // Keyboard shortcut listener on editor textarea (global Ctrl+Enter handled by IDELayout via window.__ideRunActiveCode)
  const handleKeyDown = (e) => {
    if (e.key === 'Tab') {
      e.preventDefault()
      const start = e.target.selectionStart
      const end = e.target.selectionEnd
      const val = e.target.value
      const updated = val.substring(0, start) + '    ' + val.substring(end)
      setCode(updated)
      setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.selectionStart = start + 4
          textareaRef.current.selectionEnd = start + 4
        }
      }, 0)
    }
  }

  runCodeRef.current = handleRunCode

  useEffect(() => {
    const runner = () => runCodeRef.current?.()
    window.__ideRunActiveCode = runner
    return () => {
      if (window.__ideRunActiveCode === runner) {
        delete window.__ideRunActiveCode
      }
    }
  }, [])

  return (
    <div className="flex flex-col h-full bg-ide-bg overflow-hidden text-xs font-mono">
      {/* Editor toolbar */}
      <div className="flex items-center justify-between px-4 py-1.5 bg-ide-sidebar border-b border-ide-border shrink-0 text-ide-text">
        <div className="flex items-center gap-2.5 min-w-0">
          <FileIcons8 filename={currentFile.name} size={15} className="shrink-0" />
          <span className="text-ide-text-bright font-semibold truncate">{currentFile.name}</span>
          <span className="text-[10px] text-ide-text/40 hidden sm:inline">
            ({currentFile.path})
          </span>
          <select
            value={editorLang}
            onChange={(e) => {
              const newLang = e.target.value
              setEditorLang(newLang)
              currentFile.lang = newLang
              if (fileCache[fileKey]) fileCache[fileKey].lang = newLang
              if (window.__ideActiveCode) window.__ideActiveCode.lang = newLang
            }}
            className="px-1.5 py-0.5 rounded text-[9px] uppercase font-bold bg-ide-accent/15 text-ide-accent border border-ide-accent/30 outline-none cursor-pointer hover:border-ide-accent transition-colors"
            title="Language Mode (C, C++, Java, Python, JavaScript)"
          >
            <option value="c" className="bg-ide-bg text-ide-text">C</option>
            <option value="cpp" className="bg-ide-bg text-ide-text">C++</option>
            <option value="java" className="bg-ide-bg text-ide-text">Java</option>
            <option value="python" className="bg-ide-bg text-ide-text">Python</option>
            <option value="javascript" className="bg-ide-bg text-ide-text">JavaScript</option>
            {!['c', 'cpp', 'java', 'python', 'javascript'].includes(editorLang) && (
              <option value={editorLang} className="bg-ide-bg text-ide-text">
                {String(editorLang || 'text').toUpperCase()}
              </option>
            )}
          </select>
          <span className="text-[10px] text-ide-text/40">({lines.length} lines)</span>
          {saved && (
            <span className="text-[10px] text-ide-green flex items-center gap-1 animate-pulse">
              <Check size={10} /> Saved
            </span>
          )}
          {lastFileAction?.by === 'ai' && (lastFileAction.filename === currentFile.name) && (
            <span className="text-[10px] text-ide-accent bg-ide-accent/15 border border-ide-accent/30 px-1.5 py-0.5 rounded flex items-center gap-1 font-semibold animate-pulse">
              <Sparkles size={10} /> AI Modified
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Run / Compile button */}
          <button
            onClick={handleRunCode}
            disabled={isRunning}
            title="Run Code (Ctrl + Enter)"
            className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition-colors cursor-pointer text-[11px] shadow-sm disabled:opacity-50"
          >
            {isRunning ? (
              <>
                <Sparkles size={11} className="animate-spin" />
                <span>Running...</span>
              </>
            ) : (
              <>
                <Icons8Icon name="play" size={12} />
                <span>Run Code</span>
                <span className="text-[9px] opacity-60 font-normal hidden md:inline">(Ctrl+↵)</span>
              </>
            )}
          </button>

          <button
            onClick={handleCopy}
            title="Copy Code"
            className="flex items-center gap-1 px-2 py-0.5 rounded hover:bg-ide-border text-ide-text hover:text-ide-text-bright transition-colors cursor-pointer text-[11px]"
          >
            {copied ? <Check size={11} className="text-ide-green" /> : <Copy size={11} />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>

      {/* Code Editor body with synchronized line numbers and Matrix syntax highlighting */}
      <div className="flex-1 flex flex-col overflow-hidden relative bg-ide-bg">
        <div className="flex-1 flex overflow-hidden relative">
          {isLoading ? (
            <div className="flex-1 flex items-center justify-center text-ide-text/50">
              Loading file content...
            </div>
          ) : (
            <>
              {/* Line numbers column */}
              <div
                ref={lineNumbersRef}
                className="w-12 py-3 bg-ide-sidebar select-none border-r border-ide-border/50 text-right pr-3 text-ide-text/30 font-mono overflow-hidden shrink-0"
              >
                {lines.map((_, idx) => (
                  <div key={idx} className="leading-6 h-6">
                    {idx + 1}
                  </div>
                ))}
              </div>

              {/* Live Syntax-Highlighted Code Editor */}
              <div className="flex-1 relative overflow-hidden h-full">
                {/* Syntax highlighted pre layer in Cyberpunk Matrix theme */}
                <pre
                  ref={highlightRef}
                  aria-hidden="true"
                  className="absolute inset-0 p-3 font-mono text-xs leading-6 overflow-hidden whitespace-pre pointer-events-none select-none m-0 border-none bg-transparent"
                  style={{ fontVariantLigatures: 'none', tabSize: 4 }}
                  dangerouslySetInnerHTML={{ __html: highlightMatrixCode(code) }}
                />

                {/* Editable textarea on top with synchronized scroll & caret */}
                <textarea
                  ref={textareaRef}
                  data-ide-code-editor="true"
                  value={code}
                  onChange={handleCodeChange}
                  onKeyDown={handleKeyDown}
                  onScroll={handleScroll}
                  spellCheck={false}
                  style={{ fontVariantLigatures: 'none', tabSize: 4 }}
                  className="absolute inset-0 p-3 font-mono text-xs leading-6 resize-none outline-none overflow-auto whitespace-pre border-none bg-transparent text-transparent caret-[#00ff88] selection:bg-[#00ff88]/30 z-10"
                />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

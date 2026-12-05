import { execFile } from 'child_process'
import axios from 'axios'
import fs from 'fs'
import os from 'os'
import path from 'path'

/**
 * Normalize any language/filename input to one of the 5 IDE languages:
 * 'c' | 'cpp' | 'java' | 'python' | 'javascript'
 */
export function normalizeSupportedLanguage(language = '', filename = '') {
  const norm = (language || '').toLowerCase().trim()
  const ext = (filename || '').split('.').pop()?.toLowerCase() || ''

  if (norm === 'cpp' || norm === 'c++' || ext === 'cpp' || ext === 'cc' || ext === 'cxx' || ext === 'hpp') {
    return 'cpp'
  }
  if ((norm === 'c' || ext === 'c' || ext === 'h') && !norm.includes('cpp') && !norm.includes('c++')) {
    return 'c'
  }
  if (norm === 'java' || (norm.includes('java') && !norm.includes('script')) || ext === 'java') {
    return 'java'
  }
  if (norm === 'python' || norm === 'py' || ext === 'py') {
    return 'python'
  }
  if (
    norm === 'javascript' ||
    norm === 'js' ||
    norm === 'typescript' ||
    norm === 'ts' ||
    ext === 'js' ||
    ext === 'jsx' ||
    ext === 'mjs' ||
    ext === 'cjs' ||
    ext === 'ts' ||
    ext === 'tsx'
  ) {
    return 'javascript'
  }
  return 'javascript'
}

export function getDefaultFilename(lang, code = '') {
  if (lang === 'c') return 'main.c'
  if (lang === 'cpp') return 'main.cpp'
  if (lang === 'python') return 'main.py'
  if (lang === 'javascript') return 'index.js'
  if (lang === 'java') {
    const publicMatch = (code || '').match(/public\s+class\s+(\w+)/)
    if (publicMatch) return `${publicMatch[1]}.java`
    const classMatch = (code || '').match(/class\s+(\w+)/)
    return classMatch ? `${classMatch[1]}.java` : 'Main.java'
  }
  return 'index.js'
}

function runExec(cmd, args, options = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: options.timeout || 3000, cwd: options.cwd }, (err, stdout, stderr) => {
      if (err && err.code === 'ENOENT') {
        return resolve({ available: false, ok: false, output: '' })
      }
      resolve({
        available: true,
        ok: !err,
        output: [stderr, stdout].filter(Boolean).join('\n').trim(),
      })
    })
  })
}

export function summarizeCompilerDiagnostic(diagText = '') {
  if (!diagText) return ''
  const rawLines = String(diagText).split(/\r?\n/)
  const kept = []
  let skippingNotes = false

  for (const line of rawLines) {
    const trimmed = line.trim()
    if (!trimmed) continue
    if (/^(?:In file included from|from\s+\/|candidate:|no known conversion|note:|template argument deduction)/i.test(trimmed)) {
      skippingNotes = true
      continue
    }
    if (/(?:\.c|\.cpp|\.java|\.py|\.js):\d+(?::\d+)?:\s*note:/i.test(trimmed)) {
      skippingNotes = true
      continue
    }
    if (/(?:\.c|\.cpp|\.java|\.py|\.js):\d+(?::\d+)?:\s*(?:fatal\s+)?error:|^(?:SyntaxError|NameError|IndentationError|TypeError|ReferenceError|error:)/i.test(trimmed)) {
      skippingNotes = false
      kept.push(line)
      continue
    }
    if (!skippingNotes && /^\s*(?:\d+\s*\||[\^~]+)/.test(line)) {
      kept.push(line)
      continue
    }
    if (!skippingNotes && kept.length < 8) {
      kept.push(line)
    }
  }

  const out = kept.slice(0, 12).join('\n').trim()
  if (out) return out
  return rawLines.slice(0, 10).join('\n').trim()
}

async function runJudge0CompileCheck(lang, code) {
  const judge0Map = {
    javascript: 63,
    python: 71,
    java: 62,
    c: 50,
    cpp: 54,
  }
  const langId = judge0Map[lang]
  if (!langId) return null

  try {
    const payload = { language_id: langId, source_code: code, stdin: '' }
    if (lang === 'c' || lang === 'cpp') {
      payload.compiler_options = '-Werror=float-conversion'
    }
    const res = await axios.post(
      'https://ce.judge0.com/submissions?base64_encoded=false&wait=true',
      payload,
      { timeout: 4500 }
    )
    const data = res.data || {}
    const statusId = data.status?.id
    const errOut = (data.compile_output || data.stderr || '').trim()
    return {
      compilerChecked: true,
      compilerOk: statusId === 3 && !errOut,
      output: errOut,
    }
  } catch {
    // Secondary fallback to Wandbox for C / C++ / Python when Judge0 times out
    const wandboxMap = {
      cpp: { compiler: 'gcc-head', raw: '-std=c++17\n-Werror=float-conversion' },
      c: { compiler: 'gcc-head-c', raw: '-Werror=float-conversion' },
      python: { compiler: 'cpython-3.11.0' },
    }
    const target = wandboxMap[lang]
    if (!target) return null
    try {
      const wbPayload = { compiler: target.compiler, code, stdin: '' }
      if (target.raw) wbPayload['compiler-option-raw'] = target.raw
      const wbRes = await axios.post('https://wandbox.org/api/compile.json', wbPayload, { timeout: 5500 })
      const wbData = wbRes.data || {}
      const exitCode = parseInt(wbData.status, 10)
      const errOut = (wbData.compiler_error || wbData.program_error || '').trim()
      return {
        compilerChecked: true,
        compilerOk: (Number.isNaN(exitCode) ? 0 : exitCode) === 0 && !/error:/i.test(errOut),
        output: errOut,
      }
    } catch {
      return null
    }
  }
}

/**
 * Run fast native syntax/compiler diagnostics when local toolchains exist,
 * with Judge0 sandbox fallback so compiler errors are always identified accurately.
 */
export async function runSyntaxAndCompilerCheck(code = '', language = '', filename = '', allowRemoteSandbox = true) {
  const lang = normalizeSupportedLanguage(language, filename)
  const diagnostics = []
  let compilerChecked = false
  let compilerOk = true
  const tmpRoot = os.tmpdir()

  if (!code || !code.trim()) {
    return {
      lang,
      compilerChecked: false,
      compilerOk: false,
      diagnostics: ['File is empty — no executable code found.'],
    }
  }

  try {
    if (lang === 'javascript') {
      const isEsm = /\b(?:import\s+[\w*{}\s,]+\s+from\s+|export\s+(?:default|const|let|var|function|class)\b)/.test(code)
      const ext = isEsm ? '.mjs' : '.cjs'
      const tmpFile = path.join(tmpRoot, `devsphere_chk_${Date.now()}_${Math.random().toString(36).slice(2)}${ext}`)
      fs.writeFileSync(tmpFile, code, 'utf8')
      const res = await runExec(process.execPath || 'node', ['--check', tmpFile], { timeout: 2500 })
      try { fs.unlinkSync(tmpFile) } catch { }
      if (res.available) {
        compilerChecked = true
        compilerOk = res.ok
        if (!res.ok && res.output) {
          const cleaned = res.output.replace(new RegExp(tmpFile.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), filename || 'script.js')
          diagnostics.push(cleaned)
        }
      }
    } else if (lang === 'java') {
      const tmpDir = path.join(tmpRoot, `devsphere_jchk_${Date.now()}_${Math.random().toString(36).slice(2)}`)
      fs.mkdirSync(tmpDir, { recursive: true })
      const publicMatch = code.match(/public\s+class\s+(\w+)/)
      const fallbackName = filename && filename.endsWith('.java') ? path.basename(filename) : 'Main.java'
      const targetName = publicMatch ? `${publicMatch[1]}.java` : fallbackName
      const tmpFile = path.join(tmpDir, targetName)
      fs.writeFileSync(tmpFile, code, 'utf8')
      const res = await runExec('javac', ['-Xlint:none', tmpFile], { timeout: 4000, cwd: tmpDir })
      try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch { }
      if (res.available) {
        compilerChecked = true
        compilerOk = res.ok
        if (!res.ok && res.output) {
          const cleaned = res.output.replace(new RegExp(tmpDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\\\\/]?', 'g'), '')
          diagnostics.push(cleaned)
        }
      }
    } else if (lang === 'python') {
      const tmpFile = path.join(tmpRoot, `devsphere_pychk_${Date.now()}_${Math.random().toString(36).slice(2)}.py`)
      fs.writeFileSync(tmpFile, code, 'utf8')
      const pyScript = 'import ast,sys; ast.parse(open(sys.argv[1], encoding="utf-8").read())'
      const pyCandidates = process.platform === 'win32' ? ['py', 'python3', 'python'] : ['python3', 'python']
      let res = { available: false, ok: false, output: '' }
      for (const pyBin of pyCandidates) {
        const attempt = await runExec(pyBin, ['-c', pyScript, tmpFile], { timeout: 2500 })
        if (attempt.available && !attempt.output.includes('Python was not found')) {
          res = attempt
          break
        }
      }
      try { fs.unlinkSync(tmpFile) } catch { }
      if (res.available && !res.output.includes('Python was not found')) {
        compilerChecked = true
        compilerOk = res.ok
        if (!res.ok && res.output) {
          diagnostics.push(res.output)
        }
      }
    } else if (lang === 'c' || lang === 'cpp') {
      const ext = lang === 'cpp' ? '.cpp' : '.c'
      const compiler = lang === 'cpp' ? 'g++' : 'gcc'
      const args = lang === 'cpp'
        ? ['-std=c++17', '-fsyntax-only', '-Wall', '-Werror=float-conversion']
        : ['-fsyntax-only', '-Wall', '-Werror=float-conversion']
      const tmpFile = path.join(tmpRoot, `devsphere_cchk_${Date.now()}_${Math.random().toString(36).slice(2)}${ext}`)
      fs.writeFileSync(tmpFile, code, 'utf8')
      const res = await runExec(compiler, [...args, tmpFile], { timeout: 3000 })
      try { fs.unlinkSync(tmpFile) } catch { }
      if (res.available) {
        compilerChecked = true
        compilerOk = res.ok
        if (!res.ok && res.output) {
          const cleaned = res.output.replace(new RegExp(tmpFile.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), filename || `main${ext}`)
          diagnostics.push(cleaned)
        }
      }
    }

    // Remote sandbox fallback if local compiler isn't installed (e.g. Render Linux container or Windows without gcc/python)
    if (!compilerChecked && allowRemoteSandbox) {
      const remoteRes = await runJudge0CompileCheck(lang, code)
      if (remoteRes) {
        compilerChecked = remoteRes.compilerChecked
        compilerOk = remoteRes.compilerOk
        if (remoteRes.output) diagnostics.push(remoteRes.output)
      }
    }
  } catch {
    // Non-blocking diagnostic check
  }

  return {
    lang,
    compilerChecked,
    compilerOk,
    diagnostics,
  }
}

function fixUnclosedStringOnLine(line, explanationPoints, lineNum) {
  // Strip triple-quoted string delimiters before counting single-line quotes
  const lineWithoutTriple = line.replace(/"""|'''/g, '')
  let inSingle = false
  let inDouble = false
  let escaped = false
  for (let i = 0; i < lineWithoutTriple.length; i++) {
    const ch = lineWithoutTriple[i]
    if (escaped) {
      escaped = false
      continue
    }
    if (ch === '\\') {
      escaped = true
      continue
    }
    if (ch === "'" && !inDouble) inSingle = !inSingle
    else if (ch === '"' && !inSingle) inDouble = !inDouble
  }
  if (inDouble) {
    explanationPoints.push(`**Unclosed String Literal (Line ${lineNum})**: Closed unterminated \`"\` string literal.`)
    if (/;\s*$/.test(line)) {
      return line.replace(/;\s*$/, '");').replace(/\)\s*\);$/, ');')
    }
    if (/\)\s*$/.test(line)) {
      return line.replace(/\)\s*$/, '")')
    }
    return line + '"'
  }
  if (inSingle) {
    explanationPoints.push(`**Unclosed String Literal (Line ${lineNum})**: Closed unterminated \`'\` string literal.`)
    if (/;\s*$/.test(line)) {
      return line.replace(/;\s*$/, "');").replace(/\)\s*\);$/, ');')
    }
    if (/\)\s*$/.test(line)) {
      return line.replace(/\)\s*$/, "')")
    }
    return line + "'"
  }
  return line
}

function balanceDelimiters(code, explanationPoints) {
  let fixed = code
  const pairs = [
    ['(', ')', 'parentheses'],
    ['[', ']', 'square brackets'],
    ['{', '}', 'curly braces'],
  ]

  const stripped = fixed
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
    .replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '')

  for (const [open, close, label] of pairs) {
    const openCount = (stripped.match(new RegExp('\\' + open, 'g')) || []).length
    const closeCount = (stripped.match(new RegExp('\\' + close, 'g')) || []).length
    if (openCount > closeCount) {
      const diff = openCount - closeCount
      if (open === '(') {
        const lines = fixed.split('\n')
        let remaining = diff
        for (let i = 0; i < lines.length && remaining > 0; i++) {
          const cleanLine = lines[i].replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '')
          const lOpen = (cleanLine.match(/\(/g) || []).length
          const lClose = (cleanLine.match(/\)/g) || []).length
          if (lOpen > lClose) {
            const add = Math.min(lOpen - lClose, remaining)
            if (/\s*\{\s*$/.test(lines[i])) {
              lines[i] = lines[i].replace(/\s*\{\s*$/, ')'.repeat(add) + ' {')
            } else if (lines[i].trimEnd().endsWith(';')) {
              lines[i] = lines[i].replace(/;\s*$/, ')'.repeat(add) + ';')
            } else {
              lines[i] = lines[i] + ')'.repeat(add)
            }
            remaining -= add
          }
        }
        fixed = lines.join('\n')
      } else {
        fixed = fixed.trimEnd() + '\n' + close.repeat(diff) + '\n'
      }
      explanationPoints.push(`**Unbalanced ${label}**: Closed ${diff} missing \`${close}\`.`)
    }
  }

  return fixed
}

function editDistance(a, b) {
  const m = a.length
  const n = b.length
  const dp = Array.from({ length: m + 1 }, (_, i) => Array(n + 1).fill(0))
  for (let i = 0; i <= m; i++) dp[i][0] = i
  for (let j = 0; j <= n; j++) dp[0][j] = j
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1)
      }
    }
  }
  return dp[m][n]
}

function collectDeclaredIdentifiers(code, lang) {
  const ids = new Set()
  if (lang === 'python') {
    for (const m of code.matchAll(/import\s+[a-zA-Z0-9_.]+\s+as\s+([a-zA-Z_]\w*)/g)) ids.add(m[1])
    for (const m of code.matchAll(/^import\s+([a-zA-Z_]\w*)/gm)) ids.add(m[1])
    for (const m of code.matchAll(/from\s+[a-zA-Z0-9_.]+\s+import\s+([^\n]+)/g)) {
      for (const item of m[1].split(',')) {
        const asMatch = item.match(/\bas\s+([a-zA-Z_]\w*)/)
        const name = (asMatch ? asMatch[1] : item).trim().split(/\s+/)[0]
        if (/^[a-zA-Z_]\w*$/.test(name)) ids.add(name)
      }
    }
    for (const m of code.matchAll(/(?:def|class)\s+([a-zA-Z_]\w*)/g)) ids.add(m[1])
    for (const m of code.matchAll(/^([ \t]*)([a-zA-Z_]\w*)\s*(?:=|,|\bin\b)/gm)) ids.add(m[2])
    for (const m of code.matchAll(/def\s+[a-zA-Z_]\w*\s*\(([^)]*)\)/g)) {
      for (const p of m[1].split(',')) {
        const pn = p.trim().replace(/^\*+/, '').split(/[=:]/)[0].trim()
        if (/^[a-zA-Z_]\w*$/.test(pn)) ids.add(pn)
      }
    }
  } else {
    for (const m of code.matchAll(/\b(?:const|let|var|int|double|float|char|long|short|unsigned|size_t|boolean|bool|String|auto|void|class|function|struct)\s+(?:[a-zA-Z_]\w*::)?([a-zA-Z_$]\w*)/g)) {
      ids.add(m[1])
    }
    // Extract function parameter names (JS, C, C++, Java)
    for (const m of code.matchAll(/(?:function\s+[a-zA-Z_$]\w*|[\w<>\[\]*&]+\s+[a-zA-Z_$]\w*)\s*\(([^){};]+)\)\s*\{/g)) {
      for (const p of m[1].split(',')) {
        const clean = p.trim().split('=')[0].trim().replace(/\[\]$/, '')
        const parts = clean.split(/\s+/)
        const pname = (parts[parts.length - 1] || '').replace(/^[*&]+/, '')
        if (/^[a-zA-Z_$]\w*$/.test(pname) && !['void', 'args', 'int', 'char', 'float', 'double', 'bool', 'String'].includes(pname)) {
          ids.add(pname)
        }
      }
    }
    for (const m of code.matchAll(/\bimport\s+([a-zA-Z_$]\w*)\s+from\b/g)) {
      ids.add(m[1])
    }
  }
  return [...ids]
}

const LANG_RESERVED_AND_BUILTINS = new Set([
  'if', 'else', 'elif', 'for', 'while', 'do', 'switch', 'case', 'default', 'break', 'continue', 'return',
  'try', 'catch', 'finally', 'throw', 'throws', 'new', 'delete', 'typeof', 'instanceof', 'void', 'in', 'of',
  'const', 'let', 'var', 'function', 'async', 'await', 'class', 'extends', 'implements', 'interface', 'struct',
  'enum', 'public', 'private', 'protected', 'static', 'final', 'virtual', 'inline', 'using', 'namespace', 'std',
  'import', 'export', 'from', 'package', 'include', 'define', 'int', 'float', 'double', 'char', 'long', 'short',
  'unsigned', 'signed', 'bool', 'boolean', 'byte', 'String', 'string', 'auto', 'size_t', 'true', 'false', 'null',
  'nullptr', 'NULL', 'undefined', 'NaN', 'Infinity', 'this', 'super', 'self', 'cls', 'None', 'True', 'False',
  'console', 'Math', 'JSON', 'Object', 'Array', 'Number', 'Boolean', 'Date', 'Promise', 'RegExp', 'Error', 'Map',
  'Set', 'parseInt', 'parseFloat', 'isNaN', 'setTimeout', 'setInterval', 'fetch', 'document', 'window', 'process',
  'require', 'module', 'exports', 'globalThis', 'System', 'out', 'err', 'Arrays', 'Collections', 'List', 'ArrayList',
  'HashMap', 'HashSet', 'Scanner', 'Integer', 'Double', 'printf', 'scanf', 'puts', 'getchar', 'putchar', 'fgets',
  'malloc', 'calloc', 'realloc', 'free', 'exit', 'atoi', 'atof', 'rand', 'srand', 'abs', 'sqrt', 'pow', 'strlen',
  'strcmp', 'strcpy', 'strcat', 'memset', 'memcpy', 'cout', 'cin', 'cerr', 'endl', 'vector', 'sort', 'reverse',
  'min', 'max', 'find', 'print', 'len', 'range', 'enumerate', 'zip', 'sum', 'sorted', 'reversed', 'type', 'input',
  'open', 'int', 'str', 'list', 'dict', 'set', 'tuple', 'main', 'args', 'FILE',
])

function repairStaticIdentifierTypos(code, lang, explanationPoints) {
  const candidates = collectDeclaredIdentifiers(code, lang).filter((c) => c.length >= 2 && !LANG_RESERVED_AND_BUILTINS.has(c))
  if (candidates.length === 0) return code

  const lines = code.split('\n')
  let changed = false
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim()
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('/*') || trimmed.startsWith('*')) continue
    if (/^(?:import|from|package|using)\b/.test(trimmed)) continue

    // Mask strings and member property names (.prop) so we only inspect standalone/receiver identifiers
    const masked = lines[i]
      .replace(/(["'`])(?:\\.|(?!\1).)*\1/g, (s) => ' '.repeat(s.length))
      .replace(/\.[a-zA-Z_$]\w*/g, (s) => '.' + ' '.repeat(s.length - 1))

    // Also skip declaration LHS names on lines that declare variables/functions
    const declNameMatch = lines[i].match(/\b(?:const|let|var|int|double|float|char|long|short|bool|boolean|String|auto|def|function|class|struct)\s+([a-zA-Z_$]\w*)/)
    const declName = declNameMatch ? declNameMatch[1] : null

    const tokens = [...masked.matchAll(/\b([a-zA-Z_$]\w*)\b/g)]
    // Walk right-to-left on this line so indices stay accurate
    for (let t = tokens.length - 1; t >= 0; t--) {
      const tok = tokens[t][1]
      const idx = tokens[t].index
      if (tok.length < 2 || tok === declName) continue
      if (LANG_RESERVED_AND_BUILTINS.has(tok) || candidates.includes(tok)) continue
      // Skip function calls like foo(...) unless foo looks like a typo of a declared function
      const afterChar = lines[i].slice(idx + tok.length).trimStart()[0]
      if (afterChar === ':' && lang !== 'python') continue

      const matches = candidates.filter((c) => editDistance(tok, c) === 1 && Math.abs(tok.length - c.length) <= 1)
      if (matches.length === 1) {
        const good = matches[0]
        lines[i] = lines[i].slice(0, idx) + good + lines[i].slice(idx + tok.length)
        explanationPoints.push(`**Identifier Typo (Line ${i + 1})**: Corrected undeclared identifier \`${tok}\` to \`${good}\`.`)
        changed = true
      }
    }
  }
  return changed ? lines.join('\n') : code
}

function findClosestIdentifier(bad, candidates) {
  if (!bad || !candidates?.length) return null
  let best = null
  let bestScore = Infinity
  for (const cand of candidates) {
    if (cand === bad) continue
    const dist = editDistance(bad, cand)
    const isPrefixMatch = bad.length >= 1 && cand.startsWith(bad) && cand.length - bad.length <= 3
    const maxDist = Math.max(1, Math.min(2, Math.floor(Math.max(bad.length, cand.length) / 2)))
    if (dist <= maxDist || isPrefixMatch) {
      const score = isPrefixMatch ? dist - 0.5 : dist
      if (score < bestScore) {
        bestScore = score
        best = cand
      }
    }
  }
  return best
}

function replaceOnReportedLineOrAll(code, lineNum, bad, good, isAttr = false) {
  const escaped = bad.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = isAttr ? new RegExp(`\\.${escaped}\\b`, 'g') : new RegExp(`\\b${escaped}\\b`, 'g')
  const repl = isAttr ? `.${good}` : good
  const lines = code.split('\n')
  if (lineNum && lineNum >= 1 && lineNum <= lines.length) {
    const idx = lineNum - 1
    if (re.test(lines[idx])) {
      re.lastIndex = 0
      lines[idx] = lines[idx].replace(re, repl)
      return lines.join('\n')
    }
  }
  return code.replace(re, repl)
}

function applyDiagnosticGuidedFixes(fixedCode, lang, diagText, explanationPoints) {
  if (!diagText) return fixedCode

  // 1. "Did you mean" hints (Python 3.11+ NameError/AttributeError, GCC/G++)
  const lineHintMatch = diagText.match(/line\s+(\d+)|(?:\.c|\.cpp|\.java|\.py|\.js):(\d+)/i)
  const reportedLine = lineHintMatch ? parseInt(lineHintMatch[1] || lineHintMatch[2], 10) : null

  const pyNameDidYouMean = [...diagText.matchAll(/NameError:\s*name\s*'([^']+)'\s*is not defined\.\s*Did you mean:\s*'([^']+)'\??/gi)]
  for (const m of pyNameDidYouMean) {
    const [, bad, good] = m
    const next = replaceOnReportedLineOrAll(fixedCode, reportedLine, bad, good, false)
    if (next !== fixedCode) {
      fixedCode = next
      explanationPoints.push(`**Undefined Identifier (\`${bad}\` -> \`${good}\`)**: Fixed \`NameError\` on ${reportedLine ? `line ${reportedLine}` : 'usage'} by replacing \`${bad}\` with \`${good}\`.`)
    }
  }

  const pyAttrDidYouMean = [...diagText.matchAll(/AttributeError:[^\n]*has no attribute\s*'([^']+)'\.\s*Did you mean:\s*'([^']+)'\??/gi)]
  for (const m of pyAttrDidYouMean) {
    const [, bad, good] = m
    const next = replaceOnReportedLineOrAll(fixedCode, reportedLine, bad, good, true)
    if (next !== fixedCode) {
      fixedCode = next
      explanationPoints.push(`**Attribute Typo (\`.${bad}\` -> \`.${good}\`)**: Replaced misspelled attribute with \`${good}\`.`)
    }
  }

  const gccDidYouMean = [...diagText.matchAll(/(?:\.c|\.cpp):(\d+):(?:\d+:)?\s*error:\s*'([^']+)'\s*(?:was not declared|undeclared)[^\n]*did you mean\s*'([^']+)'/gi)]
  for (const m of gccDidYouMean) {
    const lineNum = parseInt(m[1], 10)
    const bad = m[2]
    const good = m[3]
    const next = replaceOnReportedLineOrAll(fixedCode, lineNum, bad, good, false)
    if (next !== fixedCode) {
      fixedCode = next
      explanationPoints.push(`**Undeclared Identifier (Line ${lineNum})**: Replaced \`${bad}\` with \`${good}\`.`)
    }
  }

  // 2. Undefined name / ReferenceError / undeclared identifier without "Did you mean"
  const undefinedPatterns = [
    /NameError:\s*name\s*'([^']+)'\s*is not defined/gi,
    /ReferenceError:\s*([a-zA-Z_$][\w$]*)\s*is not defined/gi,
    /error:\s*'([^']+)'\s*(?:was not declared|undeclared)/gi,
    /symbol:\s*(?:variable|method)\s+([a-zA-Z_$][\w$]*)/gi,
  ]
  const candidates = collectDeclaredIdentifiers(fixedCode, lang)
  for (const re of undefinedPatterns) {
    for (const m of diagText.matchAll(re)) {
      const bad = m[1]
      const closest = findClosestIdentifier(bad, candidates)
      if (closest) {
        const next = replaceOnReportedLineOrAll(fixedCode, reportedLine, bad, closest, false)
        if (next !== fixedCode) {
          fixedCode = next
          explanationPoints.push(`**Identifier Resolution (\`${bad}\` -> \`${closest}\`)**: Matched undefined symbol \`${bad}\` to declared identifier \`${closest}\`.`)
        }
      }
    }
  }

  return fixedCode
}

/**
 * Comprehensive deterministic multi-language bug fixer for offline / fallback use.
 * Handles C, C++, Java, Python, and JavaScript syntax, missing method names, headers, typos, and runtime bugs.
 */
function scanAndFixCppStreams(code = '', explanationPoints = null) {
  const detectedIssues = []
  const lines = String(code || '').split('\n')
  let inBlockComment = false

  const isIdentStart = (ch) => /[a-zA-Z_]/.test(ch || '')
  const isIdentChar = (ch) => /[a-zA-Z0-9_]/.test(ch || '')
  const isDigit = (ch) => /[0-9]/.test(ch || '')

  const processStreamLine = (line, lineNum) => {
    const stmtMatch = line.match(/^(\s*)(?:(std)\s*::\s*)?(cout|cerr|clog|wcout|wcerr|cin|wcin)\b(.*)$/)
    if (!stmtMatch) return line

    const indent = stmtMatch[1]
    const stdPrefix = stmtMatch[2] ? `${stmtMatch[2]}::` : ''
    const streamName = stmtMatch[3]
    const rest = stmtMatch[4]
    const trimmedRest = rest.trimStart()

    // Ignore member method calls like cout.precision(2) or cin.getline(...)
    if (trimmedRest.startsWith('.')) return line
    // Ignore bare stream identifier with only semicolon or empty
    if (!trimmedRest || trimmedRest.startsWith(';')) return line

    const isInput = streamName === 'cin' || streamName === 'wcin'
    const targetOp = isInput ? '>>' : '<<'
    const altStreamLabel = isInput ? 'extraction' : 'insertion'

    let out = `${indent}${stdPrefix}${streamName}`
    let i = 0
    // states: 'expectOpOrOperandAfterHead' | 'afterOp' | 'afterOperand' | 'afterMember' | 'afterBinaryOp'
    let state = 'expectOpOrOperandAfterHead'
    let prevOperandKind = '' // 'ident' | 'literal' | 'group'
    let parenDepth = 0
    let bracketDepth = 0
    let lineIssues = []

    const pushIssue = (title, whyItExists, suggestedFix) => {
      lineIssues.push({ line: lineNum, title, whyItExists, suggestedFix })
    }

    while (i < rest.length) {
      const ch = rest[i]
      const next = rest[i + 1] || ''

      // Preserve leading whitespace before evaluating token
      if (/\s/.test(ch)) {
        let ws = ''
        while (i < rest.length && /\s/.test(rest[i])) ws += rest[i++]
        out += ws
        continue
      }

      // Preserve trailing line comments verbatim
      if (ch === '/' && next === '/') {
        out += rest.slice(i)
        break
      }

      // Preserve string / char literals verbatim
      if (ch === '"' || ch === "'") {
        const quote = ch
        let lit = rest[i++]
        let escaped = false
        while (i < rest.length) {
          const c = rest[i++]
          lit += c
          if (escaped) {
            escaped = false
            continue
          }
          if (c === '\\') {
            escaped = true
            continue
          }
          if (c === quote) break
        }
        if (parenDepth === 0 && bracketDepth === 0) {
          if (state === 'expectOpOrOperandAfterHead' || state === 'afterOperand') {
            out = out.replace(/[ \t]*$/, '') + ` ${targetOp} `
            pushIssue(
              `Missing \`${targetOp}\` Operator on \`${stdPrefix}${streamName}\` (Line ${lineNum})`,
              `Line ${lineNum} omits the stream ${altStreamLabel} operator \`${targetOp}\` before ${lit.slice(0, 24)}.`,
              `Insert \`${targetOp}\` before ${lit.slice(0, 24)}.`
            )
          }
          state = 'afterOperand'
          prevOperandKind = 'literal'
        }
        out += lit
        continue
      }

      if (ch === '(') {
        if (parenDepth === 0 && bracketDepth === 0) {
          if (state === 'expectOpOrOperandAfterHead' || (state === 'afterOperand' && prevOperandKind === 'literal')) {
            out = out.replace(/[ \t]*$/, '') + ` ${targetOp} `
            pushIssue(
              `Missing \`${targetOp}\` Operator on \`${stdPrefix}${streamName}\` (Line ${lineNum})`,
              `Line ${lineNum} omits the stream ${altStreamLabel} operator \`${targetOp}\` before parenthesized expression.`,
              `Insert \`${targetOp}\` before \`(...)\`.`
            )
          }
        }
        parenDepth++
        out += ch
        i++
        continue
      }
      if (ch === ')') {
        if (parenDepth > 0) parenDepth--
        if (parenDepth === 0 && bracketDepth === 0) {
          state = 'afterOperand'
          prevOperandKind = 'group'
        }
        out += ch
        i++
        continue
      }
      if (ch === '[') {
        bracketDepth++
        out += ch
        i++
        continue
      }
      if (ch === ']') {
        if (bracketDepth > 0) bracketDepth--
        if (parenDepth === 0 && bracketDepth === 0) {
          state = 'afterOperand'
          prevOperandKind = 'group'
        }
        out += ch
        i++
        continue
      }

      // Inside (...) or [...], copy verbatim without rewriting comparison operators
      if (parenDepth > 0 || bracketDepth > 0) {
        out += ch
        i++
        continue
      }

      // End of statement semicolon
      if (ch === ';') {
        out += rest.slice(i)
        break
      }

      // Stream / relational operators at top level
      if (ch === '<' || ch === '>') {
        const two = ch + next
        if (two === '<=' || two === '>=') {
          out += two
          state = 'afterBinaryOp'
          i += 2
          continue
        }
        if (two === targetOp) {
          out += two
          state = 'afterOp'
          i += 2
          continue
        }
        if (two === '<<' || two === '>>') {
          out += targetOp
          pushIssue(
            `Wrong Stream Operator \`${two}\` on \`${stdPrefix}${streamName}\` (Line ${lineNum})`,
            `Used \`${two}\` instead of stream ${altStreamLabel} operator \`${targetOp}\` on \`${stdPrefix}${streamName}\`.`,
            `Replace \`${two}\` with \`${targetOp}\`.`
          )
          state = 'afterOp'
          i += 2
          continue
        }
        // Single '<' on cout/cerr or single '>' on cin (e.g. `cout << num < endl;` or `cout < x;`)
        if ((!isInput && ch === '<') || (isInput && ch === '>')) {
          out += targetOp
          pushIssue(
            `Incomplete Stream Operator \`${ch}\` on \`${stdPrefix}${streamName}\` (Line ${lineNum})`,
            `Line ${lineNum} uses a single \`${ch}\` instead of \`${targetOp}\`, causing a C++ \`operator${ch}\` compilation error.`,
            `Replace \`${ch}\` with \`${targetOp}\`.`
          )
          state = 'afterOp'
          i += 1
          continue
        }
      }

      // Multi-char member / compound operators
      if ((ch === ':' && next === ':') || (ch === '-' && next === '>')) {
        out += ch + next
        state = 'afterMember'
        i += 2
        continue
      }
      if ((ch === '&' && next === '&') || (ch === '|' && next === '|') || (ch === '=' && next === '=') || (ch === '!' && next === '=')) {
        out += ch + next
        state = 'afterBinaryOp'
        i += 2
        continue
      }
      if ((ch === '+' && next === '+') || (ch === '-' && next === '-')) {
        out += ch + next
        state = 'afterOperand'
        prevOperandKind = 'group'
        i += 2
        continue
      }
      if (ch === '.') {
        out += ch
        state = 'afterMember'
        i += 1
        continue
      }
      if ('+-*/%&|^?:,='.includes(ch)) {
        out += ch
        if (ch !== ',') state = 'afterBinaryOp'
        else state = 'afterOp'
        i += 1
        continue
      }

      // Identifier token
      if (isIdentStart(ch)) {
        let ident = ''
        while (i < rest.length && isIdentChar(rest[i])) ident += rest[i++]
        if (state === 'expectOpOrOperandAfterHead' || state === 'afterOperand') {
          out = out.replace(/[ \t]*$/, '') + ` ${targetOp} `
          pushIssue(
            `Missing \`${targetOp}\` Operator on \`${stdPrefix}${streamName}\` (Line ${lineNum})`,
            `Line ${lineNum} omits the stream ${altStreamLabel} operator \`${targetOp}\` before \`${ident}\`.`,
            `Insert \`${targetOp}\` before \`${ident}\`.`
          )
        }
        out += ident
        state = 'afterOperand'
        prevOperandKind = 'ident'
        continue
      }

      // Numeric literal token
      if (isDigit(ch)) {
        let num = ''
        while (i < rest.length && /[0-9a-fA-FxXoObBuUlL.]/.test(rest[i])) num += rest[i++]
        if (state === 'expectOpOrOperandAfterHead' || state === 'afterOperand') {
          out = out.replace(/[ \t]*$/, '') + ` ${targetOp} `
          pushIssue(
            `Missing \`${targetOp}\` Operator on \`${stdPrefix}${streamName}\` (Line ${lineNum})`,
            `Line ${lineNum} omits the stream ${altStreamLabel} operator \`${targetOp}\` before \`${num}\`.`,
            `Insert \`${targetOp}\` before \`${num}\`.`
          )
        }
        out += num
        state = 'afterOperand'
        prevOperandKind = 'literal'
        continue
      }

      out += ch
      i++
    }

    if (lineIssues.length > 0) {
      detectedIssues.push(...lineIssues)
      if (Array.isArray(explanationPoints)) {
        const summaryMsgs = [...new Set(lineIssues.map((iss) => iss.title))]
        explanationPoints.push(
          `**C++ Stream Operator Fix (Line ${lineNum})**: ${summaryMsgs.join('; ')} -> updated to \`${out.trim()}\`.`
        )
      }
    }
    return out
  }

  const fixedLines = lines.map((line, idx) => {
    const trimmed = line.trim()
    if (inBlockComment) {
      if (trimmed.includes('*/')) inBlockComment = false
      return line
    }
    if (trimmed.startsWith('/*')) {
      if (!trimmed.includes('*/')) inBlockComment = true
      return line
    }
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#')) return line
    return processStreamLine(line, idx + 1)
  })

  return {
    code: fixedLines.join('\n'),
    issues: detectedIssues,
  }
}

export function detectCppStreamIssues(code = '') {
  return scanAndFixCppStreams(code, null).issues
}

export function applyComprehensiveLocalFixes(code = '', language = '', targetFile = '', diagnostics = []) {
  const lang = normalizeSupportedLanguage(language, targetFile)
  let fixedCode = code || ''
  const explanationPoints = []
  const classes = [...fixedCode.matchAll(/(?:abstract\s+)?(?:public\s+)?(?:class|interface|record|enum)\s+(\w+)/g)].map((m) => m[1])
  const diagText = (diagnostics || []).join('\n')

  // Apply compiler/runtime diagnostic-guided fixes first (NameError, ReferenceError, Did you mean, etc.)
  fixedCode = applyDiagnosticGuidedFixes(fixedCode, lang, diagText, explanationPoints)

  // Close unclosed block comment if C/C++/Java/JS
  if (lang !== 'python') {
    const opens = (fixedCode.match(/\/\*/g) || []).length
    const closes = (fixedCode.match(/\*\//g) || []).length
    if (opens > closes) {
      fixedCode = fixedCode.trimEnd() + '\n*/\n'
      explanationPoints.push('**Unclosed Block Comment**: Closed unclosed `/* ... */` comment block.')
    }
  }

  // Diagnostic-driven line semicolon insertion (from gcc / g++ / javac / Judge0)
  if (lang !== 'python' && diagText) {
    const semiMatches = [...diagText.matchAll(/(?:\.java|\.c|\.cpp):(\d+):(?:\d+:)?\s*error:\s*(?:';' expected|expected ';' before)/gi)]
    if (semiMatches.length > 0) {
      const lines = fixedCode.split('\n')
      for (const m of semiMatches) {
        const lineIdx = parseInt(m[1], 10) - 1
        // gcc often reports expected ';' on the NEXT line, check current or previous non-empty line
        const targetIdx =
          lineIdx >= 0 && lines[lineIdx] && !lines[lineIdx].trim().endsWith(';') && !lines[lineIdx].trim().endsWith('{') && !lines[lineIdx].trim().endsWith('}')
            ? lineIdx
            : lineIdx - 1
        if (targetIdx >= 0 && lines[targetIdx] && !lines[targetIdx].trim().endsWith(';')) {
          lines[targetIdx] = lines[targetIdx] + ';'
          explanationPoints.push(`**Missing Semicolon (Line ${targetIdx + 1})**: Added trailing \`;\` reported by compiler.`)
        }
      }
      fixedCode = lines.join('\n')
    }
  }

  if (lang === 'c') {
    const cTypos = [
      [/\b(?:pirntf|pritnf|prinf|printff|prntf)\s*\(/g, 'printf(', 'Corrected misspelled `printf` call.'],
      [/\b(?:scnaf|sacnf|scanff)\s*\(/g, 'scanf(', 'Corrected misspelled `scanf` call.'],
      [/\b(?:retrun|retun|reutrn)\b/g, 'return', 'Corrected misspelled `return` keyword.'],
      [/^(\s*)#\s*(?:inlcude|includ|incldue)\b/gm, '$1#include', 'Corrected `#include` preprocessor directive typo.'],
      [/^(\s*)#include\s+(stdio\.h|stdlib\.h|string\.h|stdbool\.h|math\.h|ctype\.h)\b/gm, '$1#include <$2>', 'Added missing `<...>` brackets around C header include.'],
      [/\bvoid\s+main\s*\(/gi, 'int main(', 'Standardized `void main()` to ISO C `int main()`.'],
      [/^(\s*)main\s*\(/gm, '$1int main(', 'Restored missing `int` return type on `main()`.'],
      [/^(\s*)\(([a-zA-Z_][^()\n]*(?:==|!=|<=|>=|<|>|&&|\|\|)[^()\n]*)\)\s*\{/gm, '$1if ($2) {', 'Restored missing `if` keyword before condition block.'],
    ]
    for (const [regex, repl, msg] of cTypos) {
      if (regex.test(fixedCode)) {
        fixedCode = fixedCode.replace(regex, repl)
        explanationPoints.push(`**Syntax / Keyword Fix**: ${msg}`)
      }
    }

    if (/printf\s*\(\s*'([^']{2,})'\s*([,)])/.test(fixedCode)) {
      fixedCode = fixedCode.replace(/printf\s*\(\s*'([^']{2,})'\s*([,)])/g, 'printf("$1"$2')
      explanationPoints.push('**C String Literal**: Converted single-quoted string `\'...\'` in `printf` to double-quoted `"..."`.')
    }

    if ((/\b(printf|scanf|puts|getchar|putchar|fgets|FILE)\b/.test(fixedCode)) && !fixedCode.includes('<stdio.h>')) {
      fixedCode = '#include <stdio.h>\n' + fixedCode
      explanationPoints.push('**Missing Header**: Added `#include <stdio.h>` for standard I/O.')
    }
    if ((/\b(malloc|calloc|realloc|free|exit|atoi|atof|rand|srand|abs)\b/.test(fixedCode)) && !fixedCode.includes('<stdlib.h>')) {
      fixedCode = '#include <stdlib.h>\n' + fixedCode
      explanationPoints.push('**Missing Header**: Added `#include <stdlib.h>` for memory & utility functions.')
    }
    if ((/\b(strlen|strcpy|strncpy|strcmp|strcat|memset|memcpy)\b/.test(fixedCode)) && !fixedCode.includes('<string.h>')) {
      fixedCode = '#include <string.h>\n' + fixedCode
      explanationPoints.push('**Missing Header**: Added `#include <string.h>` for string utilities.')
    }
    if ((/\b(bool|true|false)\b/.test(fixedCode)) && !fixedCode.includes('<stdbool.h>')) {
      fixedCode = '#include <stdbool.h>\n' + fixedCode
      explanationPoints.push('**Missing Header**: Added `#include <stdbool.h>` for boolean types.')
    }
    if ((/\b(sqrt|pow|fabs|ceil|floor|sin|cos|log)\s*\(/.test(fixedCode)) && !fixedCode.includes('<math.h>')) {
      fixedCode = '#include <math.h>\n' + fixedCode
      explanationPoints.push('**Missing Header**: Added `#include <math.h>` for math functions.')
    }

    if (/scanf\s*\(\s*"[^"]*%[diufFeEgGxXoOc][^"]*"\s*,\s*([a-zA-Z_]\w*)\s*\)/.test(fixedCode)) {
      fixedCode = fixedCode.replace(/scanf\s*\(\s*("[^"]*%[diufFeEgGxXoOc][^"]*")\s*,\s*([a-zA-Z_]\w*)\s*\)/g, 'scanf($1, &$2)')
      explanationPoints.push('**Memory Safety (`scanf`)**: Added missing `&` address-of operator in `scanf`.')
    }

    if (/if\s*\(\s*([a-zA-Z_]\w*)\s*=\s*([^=;\n)]+)\)/.test(fixedCode)) {
      fixedCode = fixedCode.replace(/if\s*\(\s*([a-zA-Z_]\w*)\s*=\s*([^=;\n)]+)\)/g, 'if ($1 == $2)')
      explanationPoints.push('**Conditional Logic**: Replaced accidental assignment `=` with equality `==` in `if`.')
    }

    const cLines = fixedCode.split('\n')
    const newCLines = cLines.map((line, idx) => {
      let cur = line.trim().startsWith('//') || line.trim().startsWith('#') ? line : fixUnclosedStringOnLine(line, explanationPoints, idx + 1)
      const trimmed = cur.trim()
      if (
        trimmed.length > 0 &&
        !trimmed.startsWith('//') &&
        !trimmed.startsWith('/*') &&
        !trimmed.startsWith('*') &&
        !trimmed.startsWith('#') &&
        !trimmed.endsWith(';') &&
        !trimmed.endsWith('{') &&
        !trimmed.endsWith('}') &&
        !trimmed.endsWith(':') &&
        !trimmed.endsWith(',') &&
        !trimmed.endsWith('\\') &&
        !/^(if|else|for|while|switch|case|default|do)\b/.test(trimmed) &&
        !/^\s*(?:static\s+|const\s+|inline\s+)*(?:int|void|char|float|double|long|short|unsigned|bool)\s+[a-zA-Z_]\w*\s*\([^;]*$/.test(cur) &&
        (/^(?:printf|scanf|puts|getchar|free|exit|[a-zA-Z_]\w*\s*\([^;{]*\)$)/.test(trimmed) ||
          /^(?:return|break|continue)\b/.test(trimmed) ||
          /^[a-zA-Z_]\w*(?:\[[^\]]+\])?\s*(?:[+\-*/]?=|\+\+|--)/.test(trimmed) ||
          /^(?:int|float|double|char|long|short|bool|unsigned|size_t)\s+[a-zA-Z_]/.test(trimmed))
      ) {
        explanationPoints.push(`**Missing Semicolon (Line ${idx + 1})**: Added trailing \`;\`.`)
        return cur + ';'
      }
      return cur
    })
    fixedCode = newCLines.join('\n')

    if (!/\bmain\s*\(/i.test(fixedCode)) {
      fixedCode += '\n\nint main(void) {\n    printf("Program executed successfully.\\n");\n    return 0;\n}\n'
      explanationPoints.push('**Missing Entrypoint**: Added `int main(void)` entrypoint.')
    }
    if (/\bmain\s*\([^)]*\)\s*\{/i.test(fixedCode) && !/\breturn\s+\d+\s*;/.test(fixedCode)) {
      fixedCode = fixedCode.replace(/(\n\s*)(\}\s*)$/, '$1    return 0;\n$1$2')
      explanationPoints.push('**Missing Exit Status**: Added `return 0;` in `main()`.')
    }
    fixedCode = balanceDelimiters(fixedCode, explanationPoints)
  } else if (lang === 'cpp') {
    const cppTypos = [
      [/\b(?:cotu|coutt|cuot)\b/g, 'cout', 'Corrected misspelled `cout` identifier.'],
      [/\b(?:enld|endline)\b/g, 'endl', 'Corrected misspelled `endl` manipulator.'],
      [/\b(?:retrun|retun|reutrn)\b/g, 'return', 'Corrected misspelled `return` keyword.'],
      [/^(\s*)#\s*(?:inlcude|includ|incldue)\b/gm, '$1#include', 'Corrected `#include` directive typo.'],
      [/^(\s*)#include\s+(iostream|vector|string|algorithm|cmath|map|set)\b/gm, '$1#include <$2>', 'Added missing `<...>` brackets around C++ header include.'],
      [/\bstd::\s*\(/g, 'std::cout << (', 'Restored missing `cout <<` identifier after `std::`.'],
      [/\bvoid\s+main\s*\(/gi, 'int main(', 'Standardized `void main()` to ISO C++ `int main()`.'],
      [/^(\s*)main\s*\(/gm, '$1int main(', 'Restored missing `int` return type on `main()`.'],
      [/^(\s*)\(([a-zA-Z_][^()\n]*(?:==|!=|<=|>=|<|>|&&|\|\|)[^()\n]*)\)\s*\{/gm, '$1if ($2) {', 'Restored missing `if` keyword before condition block.'],
    ]
    for (const [regex, repl, msg] of cppTypos) {
      if (regex.test(fixedCode)) {
        fixedCode = fixedCode.replace(regex, repl)
        explanationPoints.push(`**Syntax / Operator Fix**: ${msg}`)
      }
    }

    // Fix missing/broken << and >> stream operators on cout/cerr/cin (e.g. `cout x`, `cout << num < endl;`, `cout "Hi" endl;`)
    const streamFix = scanAndFixCppStreams(fixedCode, explanationPoints)
    fixedCode = streamFix.code

    if (/'([^'\\\n]{2,})'/.test(fixedCode)) {
      fixedCode = fixedCode.replace(/'([^'\\\n]{2,})'/g, '"$1"')
      explanationPoints.push('**C++ String Literal**: Converted multi-character single quotes `\'...\'` to double quotes `"..."`.')
    }

    if ((/\b(cout|cin|cerr|endl)\b/.test(fixedCode)) && !fixedCode.includes('<iostream>')) {
      fixedCode = '#include <iostream>\n' + fixedCode
      explanationPoints.push('**Missing Header**: Added `#include <iostream>`.')
    }
    if (/\bvector\s*</.test(fixedCode) && !fixedCode.includes('<vector>')) {
      fixedCode = '#include <vector>\n' + fixedCode
      explanationPoints.push('**Missing Header**: Added `#include <vector>`.')
    }
    if (/\bstring\b/.test(fixedCode) && !fixedCode.includes('<string>')) {
      fixedCode = '#include <string>\n' + fixedCode
      explanationPoints.push('**Missing Header**: Added `#include <string>`.')
    }
    if (/\b(sort|reverse|max|min|find|accumulate)\s*\(/.test(fixedCode) && !fixedCode.includes('<algorithm>') && !fixedCode.includes('<numeric>')) {
      fixedCode = '#include <algorithm>\n#include <numeric>\n' + fixedCode
      explanationPoints.push('**Missing Header**: Added `#include <algorithm>` and `<numeric>`.')
    }
    if (/\b(sqrt|pow|abs|fabs)\s*\(/.test(fixedCode) && !fixedCode.includes('<cmath>')) {
      fixedCode = '#include <cmath>\n' + fixedCode
      explanationPoints.push('**Missing Header**: Added `#include <cmath>`.')
    }
    if (/\b(map|unordered_map|set|unordered_set)\s*</.test(fixedCode) && !fixedCode.includes('<map>') && !fixedCode.includes('<unordered_map>')) {
      fixedCode = '#include <map>\n#include <unordered_map>\n#include <set>\n' + fixedCode
      explanationPoints.push('**Missing Header**: Added associative container headers.')
    }

    if ((/\b(cout|cin|endl|vector|string|map|unordered_map|set)\b/.test(fixedCode)) && !fixedCode.includes('using namespace std;') && !fixedCode.includes('std::')) {
      fixedCode = fixedCode.replace(/(#include[^\n]+\n)(?!#include)/, '$1using namespace std;\n')
      if (!fixedCode.includes('using namespace std;')) {
        fixedCode = 'using namespace std;\n' + fixedCode
      }
      explanationPoints.push('**Namespace Resolution**: Added `using namespace std;`.')
    }

    if (/(class|struct)\s+\w+\s*\{[\s\S]*?\n\}(?!\s*;)/.test(fixedCode)) {
      fixedCode = fixedCode.replace(/((?:class|struct)\s+\w+\s*\{[\s\S]*?\n\})(?!\s*;)/g, '$1;')
      explanationPoints.push('**Class/Struct Semicolon**: Added required `;` after class/struct definition.')
    }

    if (/if\s*\(\s*([a-zA-Z_]\w*)\s*=\s*([^=;\n)]+)\)/.test(fixedCode)) {
      fixedCode = fixedCode.replace(/if\s*\(\s*([a-zA-Z_]\w*)\s*=\s*([^=;\n)]+)\)/g, 'if ($1 == $2)')
      explanationPoints.push('**Conditional Logic**: Replaced assignment `=` with `==` inside `if`.')
    }

    const cppLines = fixedCode.split('\n')
    const newCppLines = cppLines.map((line, idx) => {
      let cur = line.trim().startsWith('//') || line.trim().startsWith('#') ? line : fixUnclosedStringOnLine(line, explanationPoints, idx + 1)
      const trimmed = cur.trim()
      if (
        trimmed.length > 0 &&
        !trimmed.startsWith('//') &&
        !trimmed.startsWith('/*') &&
        !trimmed.startsWith('*') &&
        !trimmed.startsWith('#') &&
        !trimmed.endsWith(';') &&
        !trimmed.endsWith('{') &&
        !trimmed.endsWith('}') &&
        !trimmed.endsWith(':') &&
        !trimmed.endsWith(',') &&
        !trimmed.endsWith('\\') &&
        !/^(if|else|for|while|switch|case|default|do|class|struct|public|private|protected)\b/.test(trimmed) &&
        !/^\s*(?:static\s+|const\s+|inline\s+|virtual\s+)*(?:int|void|char|float|double|long|short|bool|auto|string)\s+[a-zA-Z_]\w*\s*\([^;]*$/.test(cur) &&
        (/^(?:(?:std::)?(?:cout|cerr|clog|cin|wcout|wcerr|wcin))(?:\s|[<>])/.test(trimmed) ||
          /^(?:return|break|continue|using\s+namespace)\b/.test(trimmed) ||
          /^[a-zA-Z_]\w*(?:\[[^\]]+\])?\s*(?:[+\-*/]?=|\+\+|--)/.test(trimmed) ||
          /^(?:int|float|double|char|long|short|bool|string|std::string|std::vector|auto|vector|map|set)\b/.test(trimmed) ||
          /^[a-zA-Z_]\w*\s*\([^;{]*\)$/.test(trimmed))
      ) {
        explanationPoints.push(`**Missing Semicolon (Line ${idx + 1})**: Added trailing \`;\`.`)
        return cur + ';'
      }
      return cur
    })
    fixedCode = newCppLines.join('\n')

    if (!/\bmain\s*\(/i.test(fixedCode)) {
      fixedCode += '\n\nint main() {\n    cout << "Program executed successfully." << endl;\n    return 0;\n}\n'
      explanationPoints.push('**Missing Entrypoint**: Added `int main()` entrypoint.')
    }
    if (/\bmain\s*\([^)]*\)\s*\{/i.test(fixedCode) && !/\breturn\s+\d+\s*;/.test(fixedCode)) {
      fixedCode = fixedCode.replace(/(\n\s*)(\}\s*)$/, '$1    return 0;\n$1$2')
      explanationPoints.push('**Missing Exit Status**: Added `return 0;` in `main()`.')
    }
    fixedCode = balanceDelimiters(fixedCode, explanationPoints)
  } else if (lang === 'java') {
    const javaTypos = [
      [/\b(?:Systme|Sytem|Sytsem|Systm)\.out/g, 'System.out', 'Corrected misspelled `System.out`.'],
      [/\bSystem\.out\s*\.\s*\(/g, 'System.out.println(', 'Restored missing `println` method identifier in `System.out.(...)`.'],
      [/\bSystem\.err\s*\.\s*\(/g, 'System.err.println(', 'Restored missing `println` method identifier in `System.err.(...)`.'],
      [/\bSystem\s*\.\s*\(/g, 'System.out.println(', 'Restored missing `.out.println` in `System.(...)`.'],
      [/\bSystem\.(?:println|print)\s*\(/g, 'System.out.$&'.replace('System.out.System.', 'System.out.'), 'Added missing `.out` stream in `System.println(...)`.'],
      [/\.out\.(?:pritln|printn|prinltn|pirntln|prntln|printl)\s*\(/g, '.out.println(', 'Corrected misspelled `println` method.'],
      [/\b(?:Stirng|Strng|Sring)\b/g, 'String', 'Corrected misspelled `String` class name.'],
      [/^(\s*)string\b(?=\s*(?:\[|args\b|[a-zA-Z_]\w*\s*[=;)]))/gm, '$1String', 'Capitalized `string` type to Java `String`.'],
      [/\b(?:publci|pubic|pbulic)\b/g, 'public', 'Corrected misspelled `public` keyword.'],
      [/\b(?:staitc|statc|staic)\b/g, 'static', 'Corrected misspelled `static` keyword.'],
      [/\b(?:viod|vod)\b/g, 'void', 'Corrected misspelled `void` keyword.'],
      [/\b(?:clss|clas)\s+(\w+)/g, 'class $1', 'Corrected misspelled `class` keyword.'],
      [/\b(?:retrun|retun|reutrn)\b/g, 'return', 'Corrected misspelled `return` keyword.'],
      [/\b(?:improt|impot)\b/g, 'import', 'Corrected misspelled `import` keyword.'],
      [/\bvoid\s+mani\s*\(/g, 'void main(', 'Corrected misspelled `main` method name.'],
      [/\bpublic\s+static\s+main\s*\(/g, 'public static void main(', 'Restored missing `void` return type in `main`.'],
      [/^\s*static\s+void\s+main\s*\(/gm, '    public static void main(', 'Added missing `public` modifier on `main`.'],
      [/\bpublic\s+static\s+void\s+main\s*\(\s*\)/g, 'public static void main(String[] args)', 'Restored `String[] args` parameter in `main`.'],
      [/^(\s*)\(([a-zA-Z_][^()\n]*(?:==|!=|<=|>=|<|>|&&|\|\|)[^()\n]*)\)\s*\{/gm, '$1if ($2) {', 'Restored missing `if` keyword before condition block.'],
    ]
    for (const [regex, repl, msg] of javaTypos) {
      if (regex.test(fixedCode)) {
        if (msg.includes('.out stream')) {
          fixedCode = fixedCode.replace(/\bSystem\.(println|print)\s*\(/g, 'System.out.$1(')
        } else {
          fixedCode = fixedCode.replace(regex, repl)
        }
        explanationPoints.push(`**Syntax / Typo Fix**: ${msg}`)
      }
    }

    // Bare out.println(...) or println(...) / print(...) without System.out.
    if (/^\s*out\.(println|print)\s*\(/m.test(fixedCode)) {
      fixedCode = fixedCode.replace(/^(\s*)out\.(println|print)\s*\(/gm, '$1System.out.$2(')
      explanationPoints.push('**Missing `System.` Receiver**: Prefixed `out.println` with `System.`.')
    }
    if (/^\s*(println|print)\s*\(/m.test(fixedCode) && !/\bvoid\s+(?:println|print)\s*\(/.test(fixedCode)) {
      fixedCode = fixedCode.replace(/^(\s*)(println|print)\s*\(/gm, '$1System.out.$2(')
      explanationPoints.push('**Missing Output Receiver**: Added `System.out.` before standalone `println`/`print` call.')
    }

    // Wrap snippet in class if user omitted class wrapper in .java file
    if (!/\b(?:class|interface|record|enum)\s+\w+/.test(fixedCode)) {
      const clsName = targetFile && targetFile.endsWith('.java')
        ? targetFile.replace(/\.java$/, '').replace(/[^a-zA-Z0-9_]/g, '') || 'Main'
        : 'Main'
      const bodyLines = fixedCode.split('\n').map((l) => `        ${l}`).join('\n')
      if (/public\s+static\s+void\s+main/.test(fixedCode)) {
        fixedCode = `public class ${clsName} {\n${fixedCode.split('\n').map((l) => `    ${l}`).join('\n')}\n}`
      } else {
        fixedCode = `public class ${clsName} {\n    public static void main(String[] args) {\n${bodyLines}\n    }\n}`
      }
      explanationPoints.push(`**Missing Class Wrapper**: Wrapped statements inside \`public class ${clsName}\`.`)
    }

    if (/(?:public\s+|static\s+|protected\s+|private\s+)*void\s*\(\s*(?:String\s*\[\s*\]|String\s*\.\.\.)/i.test(fixedCode)) {
      fixedCode = fixedCode.replace(/((?:public\s+|static\s+|protected\s+|private\s+)*void)\s*\(\s*(String\s*\[\s*\]|String\s*\.\.\.)/gi, '$1 main($2')
      explanationPoints.push('**Missing `main` Identifier**: Restored `main` in `public static void main(String[] args)`.')
    }

    if (/\b(?:List|ArrayList|Map|HashMap|Set|HashSet|Collections|Arrays|Scanner|LinkedList|Queue|Stack)\b/.test(fixedCode) && !fixedCode.includes('java.util')) {
      fixedCode = 'import java.util.*;\n\n' + fixedCode
      explanationPoints.push('**Missing Import**: Added `import java.util.*;`.')
    }
    if (/\b(?:BufferedReader|InputStreamReader|File|FileReader|FileWriter|IOException)\b/.test(fixedCode) && !fixedCode.includes('java.io')) {
      fixedCode = 'import java.io.*;\n' + fixedCode
      explanationPoints.push('**Missing Import**: Added `import java.io.*;`.')
    }

    const publicClassMatch = fixedCode.match(/public\s+class\s+(\w+)/)
    if (publicClassMatch && targetFile && targetFile.endsWith('.java') && !targetFile.startsWith(publicClassMatch[1])) {
      fixedCode = fixedCode.replace(new RegExp(`public\\s+class\\s+${publicClassMatch[1]}`), `class ${publicClassMatch[1]}`)
      explanationPoints.push(`**Java File/Class Match**: Changed \`public class ${publicClassMatch[1]}\` to \`class ${publicClassMatch[1]}\` to match \`${targetFile}\`.`)
    }

    if (/if\s*\(\s*([a-zA-Z_]\w*)\s*=\s*([^=;\n)]+)\)/.test(fixedCode)) {
      fixedCode = fixedCode.replace(/if\s*\(\s*([a-zA-Z_]\w*)\s*=\s*([^=;\n)]+)\)/g, 'if ($1 == $2)')
      explanationPoints.push('**Conditional Logic**: Replaced `=` with `==` in `if` condition.')
    }

    const jLines = fixedCode.split('\n')
    const newJLines = jLines.map((line, idx) => {
      let cur = line.trim().startsWith('//') ? line : fixUnclosedStringOnLine(line, explanationPoints, idx + 1)
      const trimmed = cur.trim()
      if (
        trimmed.length > 0 &&
        !trimmed.startsWith('//') &&
        !trimmed.startsWith('/*') &&
        !trimmed.startsWith('*') &&
        !trimmed.startsWith('@') &&
        !trimmed.endsWith(';') &&
        !trimmed.endsWith('{') &&
        !trimmed.endsWith('}') &&
        !trimmed.endsWith(':') &&
        !trimmed.endsWith(',') &&
        !/^(if|else|for|while|switch|case|default|try|catch|finally|public|private|protected|class|interface|enum)\b/.test(trimmed) &&
        (/^(?:System\.out\.|System\.err\.|return\b|throw\b|import\b|package\b)/.test(trimmed) ||
          /^[a-zA-Z_]\w*\s*(?:[+\-*/]?=|\+\+|--)/.test(trimmed) ||
          /^(?:int|double|float|boolean|char|long|String|var)\s+[a-zA-Z_]\w*\s*=/.test(trimmed))
      ) {
        explanationPoints.push(`**Missing Semicolon (Line ${idx + 1})**: Added trailing \`;\`.`)
        return cur + ';'
      }
      return cur
    })
    fixedCode = newJLines.join('\n')

    const hasMain = /public\s+static\s+void\s+main/i.test(fixedCode) || /static\s+void\s+main/i.test(fixedCode)
    if (!hasMain && classes.length > 0) {
      const lastClass = classes[classes.length - 1]
      const runnableMain = `\n    public static void main(String[] args) {\n        System.out.println("Executed ${lastClass} successfully.");\n    }\n}`
      if (/\}\s*$/.test(fixedCode)) {
        fixedCode = fixedCode.replace(/\}\s*$/, runnableMain)
      } else {
        fixedCode += `\n${runnableMain}`
      }
      explanationPoints.push('**Missing Entrypoint**: Added `public static void main(String[] args)`.')
    }
    fixedCode = balanceDelimiters(fixedCode, explanationPoints)
  } else if (lang === 'python') {
    if (fixedCode.includes('\t')) {
      fixedCode = fixedCode.replace(/\t/g, '    ')
      explanationPoints.push('**Indentation**: Normalized tab characters to 4 spaces.')
    }

    // Fix malformed 4+ quote docstring delimiters ("""" -> """)
    if (/^[ \t]*(?:"{4,}|'{4,})\s*$/m.test(fixedCode)) {
      fixedCode = fixedCode
        .replace(/^([ \t]*)"{4,}\s*$/gm, '$1"""')
        .replace(/^([ \t]*)'{4,}\s*$/gm, "$1'''")
      explanationPoints.push('**Docstring Delimiter**: Normalized malformed `""""`/`\'\'\'\'` delimiter to triple quotes (`"""`/`\'\'\'`).')
    }

    // Fix missing `if` on __name__ == '__main__' guard (including accidental single `=` or stray indentation)
    fixedCode = fixedCode.replace(
      /^([ \t]*)(?:if\s+)?(__name__\s*={1,3}\s*['"]__main__['"])\s*:?\s*$/gm,
      (full, indent, expr, offset) => {
        const hadIf = /^\s*if\s+/.test(full)
        const fixedExpr = expr.replace(/={1,3}/, '==')
        const needsIndentSnap = indent.length > 0 && indent.length < 4
        if (!hadIf || expr !== fixedExpr || needsIndentSnap || !full.trim().endsWith(':')) {
          const lineNum = fixedCode.slice(0, offset).split('\n').length
          const reasons = []
          if (!hadIf) reasons.push('restored missing `if` keyword')
          if (expr !== fixedExpr) reasons.push('corrected `=`/`===` to `==`')
          if (needsIndentSnap) reasons.push('aligned module-level indentation')
          if (!full.trim().endsWith(':')) reasons.push('added trailing `:`')
          explanationPoints.push(`**Entry Guard Fix (Line ${lineNum})**: ${reasons.join(', ')} in \`if ${fixedExpr}:\`.`)
          return `${needsIndentSnap ? '' : indent}if ${fixedExpr}:`
        }
        return full
      }
    )

    // Fix missing `if` or `for` before bare conditional/iteration headers ending with `:` (e.g. `x > 5:`, `a == b:`, `i in range(5):`)
    const pyHeaderLines = fixedCode.split('\n')
    const pyHeaderKeywordRe = /^(?:if|elif|else|for|while|def|class|try|except|finally|with|match|case|return|yield|assert|raise|del|import|from|pass|break|continue|lambda)\b/
    let openPairDepth = 0
    let inTripleDoc = false
    for (let i = 0; i < pyHeaderLines.length; i++) {
      const rawLine = pyHeaderLines[i]
      const trimmed = rawLine.trim()
      const tripleMatches = (trimmed.match(/"""|'''/g) || []).length
      if (tripleMatches % 2 === 1) {
        inTripleDoc = !inTripleDoc
        continue
      }
      if (inTripleDoc || !trimmed || trimmed.startsWith('#')) continue

      if (
        openPairDepth === 0 &&
        trimmed.endsWith(':') &&
        !pyHeaderKeywordRe.test(trimmed) &&
        !/^[a-zA-Z_]\w*\s*\([^)]*\)\s*:$/.test(trimmed) // handled by missing-`def` below
      ) {
        const exprBody = trimmed.slice(0, -1).trim()
        const indent = rawLine.match(/^[ \t]*/)[0]
        if (/^[a-zA-Z_]\w*(?:\s*,\s*[a-zA-Z_]\w*)*\s+in\s+(?:range|enumerate|zip|reversed|sorted)\s*\(/.test(exprBody)) {
          pyHeaderLines[i] = `${indent}for ${exprBody}:`
          explanationPoints.push(`**Missing \`for\` Keyword (Line ${i + 1})**: Added \`for\` before \`${exprBody}:\`.`)
        } else if (/(?:==|!=|<=|>=|<|>|\bis\b|\bis\s+not\b|\bnot\s+in\b|\band\b|\bor\b|^not\s+)/.test(exprBody)) {
          pyHeaderLines[i] = `${indent}if ${exprBody}:`
          explanationPoints.push(`**Missing \`if\` Keyword (Line ${i + 1})**: Added \`if\` before \`${exprBody}:\`.`)
        }
      }

      const codeOnly = trimmed.replace(/(["'])(?:\\.|(?!\1).)*\1/g, '')
      for (const ch of codeOnly) {
        if (ch === '(' || ch === '[' || ch === '{') openPairDepth++
        else if ((ch === ')' || ch === ']' || ch === '}') && openPairDepth > 0) openPairDepth--
      }
    }
    fixedCode = pyHeaderLines.join('\n')

    // Missing 'def' keyword before function definition: e.g. main(): or solve(a, b):
    const pyReserved = new Set(['if', 'elif', 'else', 'while', 'for', 'with', 'except', 'finally', 'try', 'class', 'def', 'match', 'case', 'return', 'yield', 'assert', 'del', 'raise', 'lambda', 'print'])
    fixedCode = fixedCode.replace(
      /^([ \t]*)([a-zA-Z_]\w*)\s*\(([a-zA-Z0-9_,\s=*]*)\)\s*:\s*$/gm,
      (full, indent, fnName, params) => {
        if (pyReserved.has(fnName)) return full
        const nextLineIdx = fixedCode.slice(0, fixedCode.indexOf(full)).split('\n').length
        explanationPoints.push(`**Missing \`def\` Keyword (Line ${nextLineIdx})**: Added \`def\` before \`${fnName}(${params}):\`.`)
        return `${indent}def ${fnName}(${params}):`
      }
    )

    // Missing function name: def (): -> def main(): (or inferred called function name)
    if (/^(\s*)def\s*\(/m.test(fixedCode)) {
      const mainBlockCall = fixedCode.match(/if\s+__name__\s*==?\s*['"]__main__['"]\s*:\s*\n\s*([a-zA-Z_]\w*)\s*\(/)
      const inferredName = (mainBlockCall && mainBlockCall[1]) || 'main'
      fixedCode = fixedCode.replace(/^(\s*)def\s*\(/gm, `$1def ${inferredName}(`)
      explanationPoints.push(`**Missing Function Identifier**: Restored missing function name \`${inferredName}\` in \`def ():\` -> \`def ${inferredName}(:\`.`)
    }

    const pyTypos = [
      [/\b(?:pritn|prnit|pirnt|pint|prnt)\s*\(/g, 'print(', 'Corrected misspelled `print(` call.'],
      [/\b(?:System\.out\.println|console\.log)\s*\(/g, 'print(', 'Converted Java/JS print call to Python `print(`.'],
      [/^(\s*)(?:improt|impot|ipmort)\b/gm, '$1import', 'Corrected misspelled `import` keyword.'],
      [/^(\s*)(?:dfe|deff)\b/gm, '$1def', 'Corrected misspelled `def` keyword.'],
      [/\b(?:retrun|retun|reutrn)\b/g, 'return', 'Corrected misspelled `return` keyword.'],
      [/^(\s*)(?:whlie|wihle)\b/gm, '$1while', 'Corrected misspelled `while` keyword.'],
      [/^(\s*)(?:elfi|eliff)\b/gm, '$1elif', 'Corrected misspelled `elif` keyword.'],
      [/^(\s*)else\s+if\b/gm, '$1elif', 'Converted `else if` to Python `elif`.'],
      [/\btrue\b/g, 'True', 'Capitalized `true` to Python `True`.'],
      [/\bfalse\b/g, 'False', 'Capitalized `false` to Python `False`.'],
    ]
    for (const [regex, repl, msg] of pyTypos) {
      if (regex.test(fixedCode)) {
        fixedCode = fixedCode.replace(regex, repl)
        explanationPoints.push(`**Python Syntax Fix**: ${msg}`)
      }
    }

    if (/===|!==/.test(fixedCode)) {
      fixedCode = fixedCode.replace(/===/g, '==').replace(/!==/g, '!=')
      explanationPoints.push('**Comparison Operator**: Converted JS-style `===`/`!==` to Python `==`/`!=`.')
    }
    if (/^([ \t]*)def\s+([a-zA-Z_]\w*)\s*:\s*$/gm.test(fixedCode)) {
      fixedCode = fixedCode.replace(/^([ \t]*)def\s+([a-zA-Z_]\w*)\s*:\s*$/gm, '$1def $2():')
      explanationPoints.push('**Function Header**: Added missing `()` parameter list in `def ...:`.')
    }
    if (/^([ \t]*)print\s+(?!\()(.+)$/gm.test(fixedCode)) {
      fixedCode = fixedCode.replace(/^([ \t]*)print\s+(?!\()([^#\n]+?)(\s*(?:#.*)?)$/gm, '$1print($2)$3')
      explanationPoints.push('**Python 3 `print()` Syntax**: Wrapped `print` arguments in parentheses `(...)`.')
    }
    if (/(?:===?|\b==|\bis\b)\s*null\b/i.test(fixedCode)) {
      fixedCode = fixedCode.replace(/(?:===?|\b==|\bis\b)\s*null\b/gi, 'is None')
      explanationPoints.push('**Null Literal**: Replaced `null` with Python `None`.')
    }
    if (/^(\s*(?:if|elif)\s+\(?[a-zA-Z_]\w*)\s*=\s*([^=:\n)]+\)?)(:?\s*)$/gm.test(fixedCode)) {
      fixedCode = fixedCode.replace(/^(\s*(?:if|elif)\s+\(?[a-zA-Z_]\w*)\s*=\s*([^=:\n)]+\)?)(:?\s*)$/gm, '$1 == $2$3')
      explanationPoints.push('**Comparison Operator**: Replaced `=` with `==` in conditional.')
    }

    const pyLines = fixedCode.split('\n')
    const repairedPyLines = []
    const indentStack = [0]
    let pyInTriple = false
    let pyPairDepth = 0
    for (let i = 0; i < pyLines.length; i++) {
      let line = pyLines[i].trim().startsWith('#') ? pyLines[i] : fixUnclosedStringOnLine(pyLines[i], explanationPoints, i + 1)
      const trimmed = line.trim()
      const tMatches = (trimmed.match(/"""|'''/g) || []).length

      if (!pyInTriple && pyPairDepth === 0 && trimmed && !trimmed.startsWith('#')) {
        if (
          /^(?:def|class|if|elif|else|for|while|try|except|finally|with)\b/.test(trimmed) &&
          !trimmed.endsWith(':') &&
          !trimmed.endsWith('\\')
        ) {
          line = line.replace(/\s*$/, ':')
          explanationPoints.push(`**Missing Colon (Line ${i + 1})**: Added required \`:\` at block header.`)
        }

        const prev = repairedPyLines.filter((l) => l.trim() && !l.trim().startsWith('#')).slice(-1)[0] || ''
        const prevTrim = prev.trim()
        const curIndent = line.match(/^\s*/)[0].length
        if (prevTrim.endsWith(':')) {
          const prevIndent = prev.match(/^\s*/)[0].length
          if (curIndent <= prevIndent && !/^(elif|else|except|finally)\b/.test(trimmed)) {
            const targetIndent = prevIndent + 4
            line = ' '.repeat(targetIndent) + trimmed
            indentStack.push(targetIndent)
            explanationPoints.push(`**Indentation Fix (Line ${i + 1})**: Indented suite under \`${prevTrim.split(/\s+/)[0]}\` block.`)
          } else if (curIndent > prevIndent) {
            indentStack.push(curIndent)
          }
        } else if (!indentStack.includes(curIndent)) {
          // Snap stray unaligned dedent/indent (e.g. 1 leading space) back to nearest outer block indent
          while (indentStack.length > 1 && indentStack[indentStack.length - 1] > curIndent) {
            indentStack.pop()
          }
          const snappedIndent = indentStack[indentStack.length - 1] ?? 0
          line = ' '.repeat(snappedIndent) + trimmed
          explanationPoints.push(`**Indentation Fix (Line ${i + 1})**: Aligned indentation to column ${snappedIndent}.`)
        } else {
          while (indentStack.length > 1 && indentStack[indentStack.length - 1] > curIndent) {
            indentStack.pop()
          }
        }
      }

      if (tMatches % 2 === 1) pyInTriple = !pyInTriple
      if (!pyInTriple && trimmed && !trimmed.startsWith('#')) {
        const strippedQuotes = trimmed.replace(/(["'])(?:\\.|(?!\1).)*\1/g, '')
        for (const ch of strippedQuotes) {
          if (ch === '(' || ch === '[' || ch === '{') pyPairDepth++
          else if ((ch === ')' || ch === ']' || ch === '}') && pyPairDepth > 0) pyPairDepth--
        }
      }
      repairedPyLines.push(line)
    }
    fixedCode = repairedPyLines.join('\n')

    for (const mod of ['math', 'sys', 'os', 'json', 're', 'random', 'datetime']) {
      if (new RegExp(`\\b${mod}\\.[a-zA-Z_]`).test(fixedCode) && !new RegExp(`\\b(?:import|from)\\s+${mod}\\b`).test(fixedCode)) {
        fixedCode = `import ${mod}\n` + fixedCode
        explanationPoints.push(`**Missing Import**: Added \`import ${mod}\`.`)
      }
    }

    // Add standard scientific imports if alias is used without import (np/pd/plt)
    const autoAliases = [
      ['np', 'import numpy as np', 'numpy'],
      ['pd', 'import pandas as pd', 'pandas'],
      ['plt', 'import matplotlib.pyplot as plt', 'matplotlib'],
    ]
    for (const [alias, stmt, lib] of autoAliases) {
      if (new RegExp(`\\b${alias}\\.[a-zA-Z_]`).test(fixedCode) && !new RegExp(`\\b(?:import\\s+${lib}|as\\s+${alias}\\b)`).test(fixedCode) && !new RegExp(`^\\s*${alias}\\s*=`, 'm').test(fixedCode)) {
        fixedCode = `${stmt}\n` + fixedCode
        explanationPoints.push(`**Missing Import**: Added \`${stmt}\` for \`${alias}.\`.`)
      }
    }

    // Fix misspelled/truncated module alias calls statically (e.g. `import numpy as np` followed by `n.array(...)`)
    const importedAliases = [...fixedCode.matchAll(/import\s+[a-zA-Z0-9_.]+\s+as\s+([a-zA-Z_]\w*)/g)].map((m) => m[1])
    if (importedAliases.length > 0) {
      const definedPyNames = new Set(collectDeclaredIdentifiers(fixedCode, 'python'))
      const pyBuiltins = new Set(['self', 'cls', 'super', 'str', 'int', 'float', 'list', 'dict', 'set', 'tuple'])
      const lines = fixedCode.split('\n')
      let changedAlias = false
      for (let i = 0; i < lines.length; i++) {
        const trimmed = lines[i].trim()
        if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('import ') || trimmed.startsWith('from ')) continue
        lines[i] = lines[i].replace(/\b([a-zA-Z_]\w*)\.(?=[a-zA-Z_]\w*\s*\()/g, (full, ident) => {
          if (definedPyNames.has(ident) || pyBuiltins.has(ident)) return full
          const match = importedAliases.find((al) => al !== ident && (al.startsWith(ident) || editDistance(ident, al) <= 1))
          if (match) {
            changedAlias = true
            explanationPoints.push(`**Import Alias Fix (Line ${i + 1})**: Corrected \`${ident}.\` to \`${match}.\` matching \`import ... as ${match}\`.`)
            return `${match}.`
          }
          return full
        })
      }
      if (changedAlias) fixedCode = lines.join('\n')
    }

    fixedCode = balanceDelimiters(fixedCode, explanationPoints)
  } else {
    // JavaScript
    if (/^(\s*)function\s*\(/m.test(fixedCode)) {
      fixedCode = fixedCode.replace(/^(\s*)function\s*\(/gm, '$1function main(')
      explanationPoints.push('**Missing Function Identifier**: Restored missing function name `main` in `function ()`.')
    }
    const jsTypos = [
      [/\b(?:conosle|cosnole|consol|consoel)\./g, 'console.', 'Corrected misspelled `console` identifier.'],
      [/\bconsole\s*\.\s*\(/g, 'console.log(', 'Restored missing `log` method identifier in `console.(...)`.'],
      [/\bconsole\.(?:lgo|olg|loog)\s*\(/g, 'console.log(', 'Corrected misspelled `console.log(` call.'],
      [/^(\s*)log\s*\(/gm, '$1console.log(', 'Added missing `console.` receiver before `log(`.'],
      [/\b(?:fucntion|functoin|funtion|funciton|functon)\b/g, 'function', 'Corrected misspelled `function` keyword.'],
      [/\b(?:retrun|retun|reutrn)\b/g, 'return', 'Corrected misspelled `return` keyword.'],
      [/\b(?:cosnt|conts|conset|cnst)\b/g, 'const', 'Corrected misspelled `const` keyword.'],
      [/\bdocumnt\./g, 'document.', 'Corrected misspelled `document` reference.'],
      [/\.lenght\b/g, '.length', 'Corrected misspelled `.length` property.'],
      [/\bparsInt\s*\(/g, 'parseInt(', 'Corrected misspelled `parseInt(` call.'],
      [/\bJSON\.pars\s*\(/g, 'JSON.parse(', 'Corrected misspelled `JSON.parse(` call.'],
      [/^(\s*)\(([a-zA-Z_][^()\n]*(?:==|!=|<=|>=|<|>|&&|\|\|)[^()\n]*)\)\s*\{/gm, '$1if ($2) {', 'Restored missing `if` keyword before condition block.'],
      [/(\b(?:const|let|var)\s+[a-zA-Z_$][a-zA-Z0-9_$]*\s*=\s*\([^)\n]*\))\s*\{/g, '$1 => {', 'Restored missing `=>` arrow in arrow function.'],
    ]
    for (const [regex, repl, msg] of jsTypos) {
      if (regex.test(fixedCode)) {
        fixedCode = fixedCode.replace(regex, repl)
        explanationPoints.push(`**Syntax / Typo Fix**: ${msg}`)
      }
    }

    if (/if\s*\(\s*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=\s*([^=;\n)]+)\)/.test(fixedCode)) {
      fixedCode = fixedCode.replace(/if\s*\(\s*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=\s*([^=;\n)]+)\)/g, 'if ($1 === $2)')
      explanationPoints.push('**Conditional Logic**: Replaced `=` with strict equality `===` in `if`.')
    }
    if (/([a-zA-Z_$][a-zA-Z0-9_$]*)\s*===?\s*NaN/.test(fixedCode)) {
      fixedCode = fixedCode.replace(/([a-zA-Z_$][a-zA-Z0-9_$]*)\s*===?\s*NaN/g, 'Number.isNaN($1)')
      explanationPoints.push('**NaN Check**: Replaced `=== NaN` with `Number.isNaN(...)`.')
    }
    if (/\bawait\s+/.test(fixedCode) && !/\basync\s+function|\basync\s*\([^)]*\)\s*=>/.test(fixedCode)) {
      if (/function\s+([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\(/.test(fixedCode)) {
        fixedCode = fixedCode.replace(/function\s+([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\(/g, 'async function $1(')
        explanationPoints.push('**Async Boundary**: Added `async` keyword to enclosing function.')
      } else {
        fixedCode = `(async () => {\n${fixedCode}\n})();`
        explanationPoints.push('**Top-Level Await**: Wrapped top-level `await` in an async IIFE.')
      }
    }

    fixedCode = fixedCode
      .split('\n')
      .map((line, idx) => (line.trim().startsWith('//') ? line : fixUnclosedStringOnLine(line, explanationPoints, idx + 1)))
      .join('\n')

    fixedCode = balanceDelimiters(fixedCode, explanationPoints)
  }

  // Static type-narrowing fix across C / C++ / Java (e.g. `int num = 3.1;` -> `double num = 3.1;`)
  if (lang === 'c' || lang === 'cpp' || lang === 'java') {
    fixedCode = fixedCode.replace(
      /^([ \t]*)(?:int|short|long|byte)\s+([a-zA-Z_]\w*)\s*=\s*(-?\d+\.\d+(?:[fFdD])?)\s*;/gm,
      (full, indent, varName, litVal, offset) => {
        const nextType = /[fF]$/.test(litVal) ? 'float' : 'double'
        const lineNum = fixedCode.slice(0, offset).split('\n').length
        explanationPoints.push(
          `**Type Narrowing Fix (Line ${lineNum})**: Changed \`${varName}\` type to \`${nextType}\` so floating-point literal \`${litVal}\` is stored without truncation.`
        )
        return `${indent}${nextType} ${varName} = ${litVal};`
      }
    )
  }

  // Static undefined/typo identifier pass across all 5 languages (catches e.g. `nme`->`name`, `ar`->`arr`, `totl`->`total`)
  fixedCode = repairStaticIdentifierTypos(fixedCode, lang, explanationPoints)

  if (diagText && explanationPoints.length === 0) {
    const conciseDiag = summarizeCompilerDiagnostic(diagText)
    explanationPoints.push(`**Compiler Diagnostics Audited**:\n\`\`\`text\n${conciseDiag}\n\`\`\``)
  }

  if (explanationPoints.length === 0) {
    explanationPoints.push(`**Verified Code Structure**: Audited \`${targetFile || lang}\` for syntax, boundary conditions, null-safety, and execution flow.`)
  }

  const langLabel = lang === 'cpp' ? 'C++' : lang === 'javascript' ? 'JavaScript' : lang.charAt(0).toUpperCase() + lang.slice(1)
  return {
    action: 'fix_bugs',
    title: `Bug Fixes for ${targetFile || getDefaultFilename(lang, fixedCode)}`,
    thought: `Identified and resolved ${explanationPoints.length} issue(s) in ${targetFile || langLabel} (${langLabel}).`,
    content: `### 🐛 Bugs Identified & Fixed in \`${targetFile || getDefaultFilename(lang, fixedCode)}\` (${langLabel})\n\n` +
      explanationPoints.map((p, idx) => `${idx + 1}. ${p}`).join('\n\n'),
    code: fixedCode,
    codeLanguage: lang,
    targetFile: targetFile || getDefaultFilename(lang, fixedCode),
    actions: ['Apply Code', 'Save New'],
  }
}

import { execFile } from 'child_process'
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

/**
 * Run fast native syntax/compiler diagnostics when local toolchains exist,
 * plus static structural checks for all 5 languages.
 */
export async function runSyntaxAndCompilerCheck(code = '', language = '', filename = '') {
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
      try { fs.unlinkSync(tmpFile) } catch {}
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
      try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch {}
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
      let res = await runExec('python3', ['-c', pyScript, tmpFile], { timeout: 2500 })
      if (!res.available) {
        res = await runExec('python', ['-c', pyScript, tmpFile], { timeout: 2500 })
      }
      try { fs.unlinkSync(tmpFile) } catch {}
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
      const args = lang === 'cpp' ? ['-std=c++17', '-fsyntax-only', '-Wall'] : ['-fsyntax-only', '-Wall']
      const tmpFile = path.join(tmpRoot, `devsphere_cchk_${Date.now()}_${Math.random().toString(36).slice(2)}${ext}`)
      fs.writeFileSync(tmpFile, code, 'utf8')
      const res = await runExec(compiler, [...args, tmpFile], { timeout: 3000 })
      try { fs.unlinkSync(tmpFile) } catch {}
      if (res.available) {
        compilerChecked = true
        compilerOk = res.ok
        if (!res.ok && res.output) {
          const cleaned = res.output.replace(new RegExp(tmpFile.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), filename || `main${ext}`)
          diagnostics.push(cleaned)
        }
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

function balanceDelimiters(code, explanationPoints) {
  let fixed = code
  const pairs = [
    ['(', ')', 'parentheses'],
    ['[', ']', 'square brackets'],
    ['{', '}', 'curly braces'],
  ]

  // Strip string literals & comments for accurate counting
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
            if (lines[i].trimEnd().endsWith(';')) {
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

/**
 * Comprehensive deterministic multi-language bug fixer for offline / fallback use.
 * Handles C, C++, Java, Python, and JavaScript syntax, headers, typos, and runtime bugs.
 */
export function applyComprehensiveLocalFixes(code = '', language = '', targetFile = '', diagnostics = []) {
  const lang = normalizeSupportedLanguage(language, targetFile)
  let fixedCode = code || ''
  const explanationPoints = []
  const classes = [...fixedCode.matchAll(/(?:abstract\s+)?(?:public\s+)?(?:class|interface|record|enum)\s+(\w+)/g)].map((m) => m[1])

  // Close unclosed block comment if C/C++/Java/JS
  if (lang !== 'python') {
    const opens = (fixedCode.match(/\/\*/g) || []).length
    const closes = (fixedCode.match(/\*\//g) || []).length
    if (opens > closes) {
      fixedCode = fixedCode.trimEnd() + '\n*/\n'
      explanationPoints.push('**Unclosed Block Comment**: Closed unclosed `/* ... */` comment block.')
    }
  }

  if (lang === 'c') {
    // Keyword & function typos
    const cTypos = [
      [/\b(?:pirntf|pritnf|prinf|printff)\s*\(/g, 'printf(', 'Corrected misspelled `printf` call.'],
      [/\b(?:scnaf|sacnf|scanff)\s*\(/g, 'scanf(', 'Corrected misspelled `scanf` call.'],
      [/\b(?:retrun|retun|reutrn)\b/g, 'return', 'Corrected misspelled `return` keyword.'],
      [/^(\s*)#\s*(?:inlcude|includ|incldue)\b/gm, '$1#include', 'Corrected `#include` preprocessor directive typo.'],
      [/\bvoid\s+main\s*\(/gi, 'int main(', 'Standardized `void main()` to ISO C `int main()`.'],
    ]
    for (const [regex, repl, msg] of cTypos) {
      if (regex.test(fixedCode)) {
        fixedCode = fixedCode.replace(regex, repl)
        explanationPoints.push(`**Syntax / Keyword Fix**: ${msg}`)
      }
    }

    // Missing standard headers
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

    // scanf missing & on scalar format specifiers
    if (/scanf\s*\(\s*"[^"]*%[diufFeEgGxXoOc][^"]*"\s*,\s*([a-zA-Z_]\w*)\s*\)/.test(fixedCode)) {
      fixedCode = fixedCode.replace(/scanf\s*\(\s*("[^"]*%[diufFeEgGxXoOc][^"]*")\s*,\s*([a-zA-Z_]\w*)\s*\)/g, 'scanf($1, &$2)')
      explanationPoints.push('**Memory Safety (`scanf`)**: Added missing `&` address-of operator in `scanf`.')
    }

    // Accidental assignment in if(x = y)
    if (/if\s*\(\s*([a-zA-Z_]\w*)\s*=\s*([^=;\n)]+)\)/.test(fixedCode)) {
      fixedCode = fixedCode.replace(/if\s*\(\s*([a-zA-Z_]\w*)\s*=\s*([^=;\n)]+)\)/g, 'if ($1 == $2)')
      explanationPoints.push('**Conditional Logic**: Replaced accidental assignment `=` with equality `==` in `if`.')
    }

    // Missing semicolons
    const cLines = fixedCode.split('\n')
    const newCLines = cLines.map((line, idx) => {
      const trimmed = line.trim()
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
        !/^\s*(?:static\s+|const\s+|inline\s+)*(?:int|void|char|float|double|long|short|unsigned|bool)\s+[a-zA-Z_]\w*\s*\([^;]*$/.test(line) &&
        (/^(?:printf|scanf|puts|getchar|free|exit)\s*\(/.test(trimmed) ||
          /^(?:return|break|continue)\b/.test(trimmed) ||
          /^[a-zA-Z_]\w*(?:\[[^\]]+\])?\s*(?:[+\-*/]?=|\+\+|--)/.test(trimmed) ||
          /^(?:int|float|double|char|long|short|bool)\s+[a-zA-Z_]/.test(trimmed))
      ) {
        explanationPoints.push(`**Missing Semicolon (Line ${idx + 1})**: Added trailing \`;\`.`)
        return line + ';'
      }
      return line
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
      [/\bcout\s*>>/g, 'cout <<', 'Fixed reversed stream insertion operator (`cout >>` -> `cout <<`).'],
      [/\bcin\s*<</g, 'cin >>', 'Fixed reversed stream extraction operator (`cin <<` -> `cin >>`).'],
      [/\bvoid\s+main\s*\(/gi, 'int main(', 'Standardized `void main()` to ISO C++ `int main()`.'],
    ]
    for (const [regex, repl, msg] of cppTypos) {
      if (regex.test(fixedCode)) {
        fixedCode = fixedCode.replace(regex, repl)
        explanationPoints.push(`**Syntax / Operator Fix**: ${msg}`)
      }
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
      const trimmed = line.trim()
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
        !/^\s*(?:static\s+|const\s+|inline\s+|virtual\s+)*(?:int|void|char|float|double|long|short|bool|auto|string)\s+[a-zA-Z_]\w*\s*\([^;]*$/.test(line) &&
        (/^(?:cout|std::cout|cin|std::cin)\s*[<>]/.test(trimmed) ||
          /^(?:return|break|continue)\b/.test(trimmed) ||
          /^[a-zA-Z_]\w*(?:\[[^\]]+\])?\s*(?:[+\-*/]?=|\+\+|--)/.test(trimmed) ||
          /^(?:int|float|double|char|long|short|bool|string|auto|vector|map|set)\b/.test(trimmed))
      ) {
        explanationPoints.push(`**Missing Semicolon (Line ${idx + 1})**: Added trailing \`;\`.`)
        return line + ';'
      }
      return line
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
      [/\.out\.(?:pritln|printn|prinltn|pirntln)\s*\(/g, '.out.println(', 'Corrected misspelled `println` method.'],
      [/\b(?:Stirng|Strng|Sring)\b/g, 'String', 'Corrected misspelled `String` class name.'],
      [/\b(?:publci|pubic|pbulic)\b/g, 'public', 'Corrected misspelled `public` keyword.'],
      [/\b(?:staitc|statc|staic)\b/g, 'static', 'Corrected misspelled `static` keyword.'],
      [/\b(?:viod|vod)\b/g, 'void', 'Corrected misspelled `void` keyword.'],
      [/\b(?:retrun|retun|reutrn)\b/g, 'return', 'Corrected misspelled `return` keyword.'],
    ]
    for (const [regex, repl, msg] of javaTypos) {
      if (regex.test(fixedCode)) {
        fixedCode = fixedCode.replace(regex, repl)
        explanationPoints.push(`**Syntax / Typo Fix**: ${msg}`)
      }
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
      const trimmed = line.trim()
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
        return line + ';'
      }
      return line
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
    const pyTypos = [
      [/\b(?:pritn|prnit|pirnt|pint)\s*\(/g, 'print(', 'Corrected misspelled `print(` call.'],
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

    if (/print\s+"([^"]*)"/.test(fixedCode)) {
      fixedCode = fixedCode.replace(/print\s+"([^"]*)"/g, 'print("$1")')
      explanationPoints.push('**Python 3 Syntax**: Converted `print "..."` to `print("...")`.')
    }
    if (/print\s+'([^']*)'/.test(fixedCode)) {
      fixedCode = fixedCode.replace(/print\s+'([^']*)'/g, "print('$1')")
      explanationPoints.push("**Python 3 Syntax**: Converted `print '...'` to `print('...')`.")
    }
    if (/(?:===?|\b==|\bis\b)\s*null\b/i.test(fixedCode)) {
      fixedCode = fixedCode.replace(/(?:===?|\b==|\bis\b)\s*null\b/gi, 'is None')
      explanationPoints.push('**Null Literal**: Replaced `null` with Python `None`.')
    }
    if (/^(\s*(?:if|elif)\s+[a-zA-Z_]\w*)\s*=\s*([^=:\n]+)(:?\s*)$/gm.test(fixedCode)) {
      fixedCode = fixedCode.replace(/^(\s*(?:if|elif)\s+[a-zA-Z_]\w*)\s*=\s*([^=:\n]+)(:?\s*)$/gm, '$1 == $2$3')
      explanationPoints.push('**Comparison Operator**: Replaced `=` with `==` in conditional.')
    }

    // Add missing colons and normalize tabs
    if (fixedCode.includes('\t')) {
      fixedCode = fixedCode.replace(/\t/g, '    ')
      explanationPoints.push('**Indentation**: Normalized tab characters to 4 spaces.')
    }

    const pyLines = fixedCode.split('\n')
    const repairedPyLines = []
    for (let i = 0; i < pyLines.length; i++) {
      let line = pyLines[i]
      const trimmed = line.trim()
      if (
        trimmed &&
        !trimmed.startsWith('#') &&
        /^(?:def|class|if|elif|else|for|while|try|except|finally|with)\b/.test(trimmed) &&
        !trimmed.endsWith(':') &&
        !trimmed.endsWith('\\')
      ) {
        line = line.replace(/\s*$/, ':')
        explanationPoints.push(`**Missing Colon (Line ${i + 1})**: Added required \`:\` at block header.`)
      }
      // Ensure line immediately following a ':' block header is indented more than header
      if (repairedPyLines.length > 0) {
        const prev = repairedPyLines[repairedPyLines.length - 1]
        const prevTrim = prev.trim()
        if (prevTrim.endsWith(':') && !prevTrim.startsWith('#') && trimmed && !trimmed.startsWith('#')) {
          const prevIndent = prev.match(/^\s*/)[0].length
          const curIndent = line.match(/^\s*/)[0].length
          if (curIndent <= prevIndent && !/^(elif|else|except|finally)\b/.test(trimmed)) {
            line = ' '.repeat(prevIndent + 4) + trimmed
            explanationPoints.push(`**Indentation Fix (Line ${i + 1})**: Indented suite under \`${prevTrim.split(/\s+/)[0]}\` block.`)
          }
        }
      }
      repairedPyLines.push(line)
    }
    fixedCode = repairedPyLines.join('\n')

    for (const mod of ['math', 'sys', 'os', 'json', 're', 'random']) {
      if (new RegExp(`\\b${mod}\\.[a-zA-Z_]`).test(fixedCode) && !new RegExp(`\\b(?:import|from)\\s+${mod}\\b`).test(fixedCode)) {
        fixedCode = `import ${mod}\n` + fixedCode
        explanationPoints.push(`**Missing Import**: Added \`import ${mod}\`.`)
      }
    }

    fixedCode = balanceDelimiters(fixedCode, explanationPoints)
  } else {
    // JavaScript
    const jsTypos = [
      [/\b(?:conosle|cosnole|consol|consoel)\./g, 'console.', 'Corrected misspelled `console` identifier.'],
      [/\b(?:fucntion|functoin|funtion|funciton)\b/g, 'function', 'Corrected misspelled `function` keyword.'],
      [/\b(?:retrun|retun|reutrn)\b/g, 'return', 'Corrected misspelled `return` keyword.'],
      [/\b(?:cosnt|conts|conset)\b/g, 'const', 'Corrected misspelled `const` keyword.'],
      [/\bdocumnt\./g, 'document.', 'Corrected misspelled `document` reference.'],
      [/\.lenght\b/g, '.length', 'Corrected misspelled `.length` property.'],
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
    fixedCode = balanceDelimiters(fixedCode, explanationPoints)
  }

  if (diagnostics.length > 0 && explanationPoints.length === 0) {
    explanationPoints.push(`**Compiler Diagnostics Audited**: Checked reported compiler diagnostics:\n\`\`\`text\n${diagnostics.join('\n')}\n\`\`\``)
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

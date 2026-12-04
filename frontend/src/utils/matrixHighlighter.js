/**
 * Cyberpunk Matrix Live Syntax Highlighter
 * High-performance regex tokenizer for C, C++, Java, Python, and JavaScript.
 */

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

const TOKEN_REGEX = /(\/\*[\s\S]*?\*\/|\/\/.*$|#.*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b(?:const|let|var|function|return|if|else|for|while|do|class|import|export|from|as|default|async|await|switch|case|break|continue|try|catch|finally|throw|new|this|typeof|instanceof|void|yield|public|private|protected|static|final|abstract|extends|implements|interface|package|throws|int|float|double|char|boolean|byte|short|long|def|elif|lambda|pass|with|except|raise|include|define|typedef|struct|enum|auto|namespace|using|cout|cin|endl)\b)|(\b(?:console|log|warn|error|info|debug|print|println|printf|System|out|Math|JSON|Promise|Array|Object|String|Number|Boolean|Date|RegExp|Map|Set|document|window|process|require)\b)|(\b(?:true|false|null|undefined|NaN|None|True|False)\b)|(\b\d+(?:\.\d+)?\b)|([{}()[\];,:.+\-*/%&|^!<>?=~])/gm

export function highlightMatrixCode(code) {
  if (!code) return ''

  // Tokenize raw source FIRST and escape HTML only when emitting output,
  // so entities like &lt; / &gt; are never split across <span> tags.
  TOKEN_REGEX.lastIndex = 0
  let html = ''
  let lastIndex = 0
  let m

  while ((m = TOKEN_REGEX.exec(code)) !== null) {
    if (m.index > lastIndex) {
      html += escapeHtml(code.slice(lastIndex, m.index))
    }
    const [match, comment, str, keyword, builtin, bool, number, op] = m
    const safe = escapeHtml(match)
    if (comment) {
      html += `<span style="color: #4e7863; font-style: italic;">${safe}</span>`
    } else if (str) {
      html += `<span style="color: #ffb454;">${safe}</span>`
    } else if (keyword) {
      html += `<span style="color: #00ff88; font-weight: 600; text-shadow: 0 0 8px rgba(0,255,136,0.25);">${safe}</span>`
    } else if (builtin) {
      html += `<span style="color: #00f0b5; font-weight: 500;">${safe}</span>`
    } else if (bool) {
      html += `<span style="color: #ff3366; font-weight: 500;">${safe}</span>`
    } else if (number) {
      html += `<span style="color: #ff9f43;">${safe}</span>`
    } else if (op) {
      html += `<span style="color: #7fe8bc;">${safe}</span>`
    } else {
      html += safe
    }
    lastIndex = TOKEN_REGEX.lastIndex
  }

  if (lastIndex < code.length) {
    html += escapeHtml(code.slice(lastIndex))
  }
  return html
}

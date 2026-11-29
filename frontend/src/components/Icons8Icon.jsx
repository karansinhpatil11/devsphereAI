import React from 'react'

import jsIcon from '../assets/icons8/javascript.png'
import tsIcon from '../assets/icons8/typescript.png'
import reactIcon from '../assets/icons8/react.png'
import pyIcon from '../assets/icons8/python.png'
import javaIcon from '../assets/icons8/java.png'
import cIcon from '../assets/icons8/c.png'
import cppIcon from '../assets/icons8/cpp.png'
import htmlIcon from '../assets/icons8/html.png'
import cssIcon from '../assets/icons8/css.png'
import jsonIcon from '../assets/icons8/json.png'
import xmlIcon from '../assets/icons8/xml.png'
import sqlIcon from '../assets/icons8/sql.png'
import mdIcon from '../assets/icons8/markdown.png'
import yamlIcon from '../assets/icons8/yaml.png'
import bashIcon from '../assets/icons8/bash.png'
import fileDefaultIcon from '../assets/icons8/file.png'
import folderClosedIcon from '../assets/icons8/folder.png'
import folderOpenedIcon from '../assets/icons8/folder-open.png'
import gitBranchIcon from '../assets/icons8/git.png'
import githubLogoIcon from '../assets/icons8/github.png'
import taskListIcon from '../assets/icons8/task.png'
import docsBookIcon from '../assets/icons8/docs.png'
import settingsGearIcon from '../assets/icons8/settings.png'
import terminalConsoleIcon from '../assets/icons8/terminal.png'
import botAgentIcon from '../assets/icons8/bot.png'
import playRunIcon from '../assets/icons8/play.png'
import bugScannerIcon from '../assets/icons8/bug.png'

export const ICONS8_MAP = {
  javascript: jsIcon,
  js: jsIcon,
  typescript: tsIcon,
  ts: tsIcon,
  react: reactIcon,
  jsx: reactIcon,
  tsx: reactIcon,
  python: pyIcon,
  py: pyIcon,
  java: javaIcon,
  c: cIcon,
  cpp: cppIcon,
  'c++': cppIcon,
  html: htmlIcon,
  css: cssIcon,
  json: jsonIcon,
  xml: xmlIcon,
  sql: sqlIcon,
  md: mdIcon,
  markdown: mdIcon,
  yaml: yamlIcon,
  yml: yamlIcon,
  bash: bashIcon,
  sh: bashIcon,
  file: fileDefaultIcon,
  folder: folderClosedIcon,
  'folder-open': folderOpenedIcon,
  git: gitBranchIcon,
  github: githubLogoIcon,
  repositories: gitBranchIcon,
  task: taskListIcon,
  tasks: taskListIcon,
  docs: docsBookIcon,
  documentation: docsBookIcon,
  settings: settingsGearIcon,
  terminal: terminalConsoleIcon,
  bot: botAgentIcon,
  play: playRunIcon,
  bug: bugScannerIcon,
}

export function Icons8Icon({ name, size = 16, className = '', alt = '' }) {
  const src = ICONS8_MAP[name?.toLowerCase()] || fileDefaultIcon
  return (
    <img
      src={src}
      alt={alt || name || 'icon'}
      width={size}
      height={size}
      className={`inline-block object-contain shrink-0 select-none ${className}`}
      loading="lazy"
    />
  )
}

export function FileIcons8({ filename, size = 15, className = '' }) {
  const ext = filename?.split('.').pop()?.toLowerCase() || 'file'
  const iconSrc = ICONS8_MAP[ext] || fileDefaultIcon
  return (
    <img
      src={iconSrc}
      alt={ext}
      width={size}
      height={size}
      className={`inline-block object-contain shrink-0 select-none ${className}`}
      loading="lazy"
    />
  )
}

export default Icons8Icon

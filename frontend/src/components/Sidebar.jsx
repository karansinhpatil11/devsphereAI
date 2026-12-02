import React from 'react'
import useStore from '../store/useStore'
import TaskPanel from './TaskPanel'
import DocPanel from './DocPanel'
import SettingsPanel from './SettingsPanel'

export default function Sidebar() {
  const { sidebarSection } = useStore()

  // Documentation section
  if (sidebarSection === 'docs') {
    return (
      <div className="w-64 flex flex-col bg-ide-sidebar border-r border-ide-border shrink-0 overflow-hidden">
        <DocPanel />
      </div>
    )
  }

  // Settings section
  if (sidebarSection === 'settings') {
    return (
      <div className="w-64 flex flex-col bg-ide-sidebar border-r border-ide-border shrink-0 overflow-hidden">
        <SettingsPanel />
      </div>
    )
  }

  // Default / Tasks planning feature
  return (
    <div className="w-64 flex flex-col bg-ide-sidebar border-r border-ide-border shrink-0 overflow-hidden">
      <TaskPanel />
    </div>
  )
}

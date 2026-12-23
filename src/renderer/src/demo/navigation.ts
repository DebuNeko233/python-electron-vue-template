export const navigationItems = [
  { id: 'overview', icon: '◈', description: 'overviewHint' },
  { id: 'http', icon: '◇', description: 'httpHint' },
  { id: 'tasks', icon: '◎', description: 'tasksHint' },
  { id: 'ipc', icon: '▣', description: 'ipcHint' },
] as const

export type PageId = (typeof navigationItems)[number]['id']

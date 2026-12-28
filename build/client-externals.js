// Modules owned by the DSH client module table. The plugin must never bundle
// another copy: React hooks, context, portals and the unified interaction
// runtime rely on a single instance across all MeetClip chunks.
export const CLIENT_EXTERNALS = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client'
]

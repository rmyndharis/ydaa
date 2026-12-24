// What ydaa keeps with the host for the session, so that a reload of its code finds it.
declare module 'claude-code' {
  interface PluginState {
    ydaa: { on: boolean }
  }
}

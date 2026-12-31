/** Minimal extension fixture for renderer tests. */
export default function activate(app) {
  app.commands.add('hello', { title: 'Hello Extension', key: 'mod+e', run: () => {} })
  app.rowActions.add('thread', { id: 'ext-action', title: 'Ext Action', run: () => {} })
}

// Keep the generator and its read-only check on the same set of outputs.
export const typeHelpers = [
  ['asserts'],
  ['builders'],
  ['builders', 'uppercase.js'],
  ['constants'],
  ['validators'],
  ['ast-types'],
].map(([kind, filename = 'index.ts']) => ({
  kind,
  directory: `src/${kind}/generated/`,
  filename,
}))

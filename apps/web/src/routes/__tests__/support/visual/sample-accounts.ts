/** The benches and agents the visual captures create as service accounts, so the settings pages have some to show. */
export const sampleAccounts = [
  { kind: 'bench', benchId: 'studio', name: 'Studio', hue: 'violet' },
  { kind: 'bench', benchId: 'mbp', name: 'MacBook Pro', hue: 'teal' },
  { kind: 'agent', agentName: 'rook', name: 'Rook', hue: 'blue' },
  { kind: 'agent', agentName: 'juno', name: 'Juno', hue: 'amber' },
] as const;

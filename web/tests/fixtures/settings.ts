/** Settings as a server with alerts answers them. */
import type { TaprootSettings } from '@/services/api/taproot';

export const settings: TaprootSettings = {
  access: { enabled: true, version: 'v1', devices: [], addresses: [] },
  requestLogs: { maxDays: 14, maxBytes: 20 * 1024 ** 3, excludePaths: [], keepUnrouted404: false },
  backups: { dailyAt: '00:00', keep: 14 },
  ingest: { pollInterval: '15m', activePollInterval: '15m', restartRequired: false },
  alerts: {
    enabled: true,
    webhookSet: true,
    webhookHint: '…a1B2c3',
    webhookInvalid: false,
    active: true,
  },
  info: {
    configPath: '/data/config.yaml',
    dataDir: '/data',
    version: '1.0.0',
    commit: 'none',
    buildDate: 'unknown',
    timeZone: 'Etc/UTC',
    utcOffsetSeconds: 0,
    zoneAbbreviation: 'UTC',
  },
};

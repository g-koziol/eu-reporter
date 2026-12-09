import { describe, expect, it } from 'vitest';
import { createDefaultConfig } from '../config/defaults.js';
import type { AppDatabase } from '../models.js';
import { denormalizeDatabase, normalizeDatabase } from './normalized-database.js';

describe('normalized database export format', () => {
  it('round-trips separate day, action, and collaboration records', () => {
    const config = createDefaultConfig();
    const source: AppDatabase = {
      version: 1,
      config,
      months: {
        '2026-03': {
          [config.defaultProfileId]: {
            [config.defaultProjectId]: {
              days: {
                '2026-03-04': {
                  notes: 'Day note',
                  actions: [
                    { workType: 'meeting', description: 'First' },
                    { workType: 'meeting', description: 'Second' }
                  ],
                  collaborationRecords: [{ personId: 'person-1', attrs: { topic: 'Contact' } }]
                }
              }
            }
          }
        }
      }
    };

    const exported = normalizeDatabase(source);
    const imported = denormalizeDatabase(exported);
    const day = imported.months['2026-03'][config.defaultProfileId][config.defaultProjectId].days!['2026-03-04'];

    expect(exported.formatVersion).toBe(2);
    expect(exported.days).toHaveLength(1);
    expect(exported.actions.map(({ index }) => index)).toEqual([0, 1]);
    expect(exported.collaborationRecords).toHaveLength(1);
    expect(day.notes).toBe('Day note');
    expect(day.actions?.map(({ description }) => description)).toEqual(['First', 'Second']);
    expect(day.collaborationRecords?.[0].attrs['topic']).toBe('Contact');
  });

  it('rejects legacy aggregate JSON exports', () => {
    expect(() => denormalizeDatabase({ config: createDefaultConfig(), months: {} }))
      .toThrow('Nieobsługiwana wersja pliku eksportu');
  });
});

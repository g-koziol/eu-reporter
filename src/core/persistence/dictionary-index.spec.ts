import { describe, expect, it } from 'vitest';
import { buildProjectDictionaries } from './dictionary-index.js';

describe('project dictionary indexing', () => {
  it('builds trimmed, deduplicated values per project and field', () => {
    const dictionaries = buildProjectDictionaries({
      '2026-01': {
        profile: {
          'project-1': {
            days: {
              '2026-01-01': {
                area: ' School ',
                extra: { custom: ' Value ' },
                actions: [{
                  workType: 'meeting',
                  description: ' Planning ',
                  attrs: { topic: ' Review ' }
                }],
                collaborationRecords: [{ attrs: { contactPlace: ' Office ' } }]
              },
              '2026-01-02': { area: 'School' }
            }
          },
          'project-2': { days: { '2026-01-01': { area: 'School' } } }
        }
      }
    });

    expect(dictionaries).toContainEqual({ projectId: 'project-1', fieldKey: 'day.area', values: ['School'] });
    expect(dictionaries).toContainEqual({ projectId: 'project-1', fieldKey: 'day.extra:custom', values: ['Value'] });
    expect(dictionaries).toContainEqual({ projectId: 'project-1', fieldKey: 'action.description', values: ['Planning'] });
    expect(dictionaries).toContainEqual({
      projectId: 'project-1',
      fieldKey: 'action.attribute:meeting:topic',
      values: ['Review']
    });
    expect(dictionaries).toContainEqual({
      projectId: 'project-1',
      fieldKey: 'collaboration.attribute:contactPlace',
      values: ['Office']
    });
    expect(dictionaries).toContainEqual({ projectId: 'project-2', fieldKey: 'day.area', values: ['School'] });
  });
});

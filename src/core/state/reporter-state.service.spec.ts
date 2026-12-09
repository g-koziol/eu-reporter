import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { ReporterStateService } from './reporter-state.service';
import { normalizeDatabase } from '../persistence/normalized-database.js';

describe('ReporterStateService', () => {
  let state: ReporterStateService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [ReporterStateService] });
    state = TestBed.inject(ReporterStateService);
    state.currentMonth = '2026-11';
    state.selectedProfileId = state.config.defaultProfileId;
    state.selectedProjectId = state.config.defaultProjectId;
  });


  it('resolves effective settings from project, profile, and global defaults', () => {
    state.selectedProfile.config.timeResolution = '30m';
    state.selectedProject.config.timeResolution = 'hour';
    state.selectedProject.config.workFrom = '10:00';

    expect(state.effectiveConfig.timeResolution).toBe('hour');
    expect(state.effectiveConfig.workFrom).toBe('10:00');
  });

  it('creates month day records and applies batch entries to matching weekdays', () => {
    state.applyBatch({
      workType: state.effectiveConfig.workTypes[0].id,
      resolution: 'minute',
      workFrom: '09:00',
      workTo: '10:00',
      description: 'Planowanie',
      notes: '',
      weekdays: [0]
    });

    expect(state.totalActions).toBe(5);
    expect(state.allMonthDays.every(({ day }) => Array.isArray(day.actions))).toBe(true);
    expect(state.totalMinutes).toBe(300);
  });

  it('applies batch entries only to explicitly selected dates', () => {
    state.applyBatch({
      workType: state.effectiveConfig.workTypes[0].id,
      resolution: 'minute',
      workFrom: '09:00',
      workTo: '10:00',
      description: 'Wybrany dzień',
      notes: '',
      weekdays: [],
      selectedDates: ['2026-11-07']
    });

    expect(state.totalActions).toBe(1);
    expect(state.dayFor('2026-11-07').actions[0].description).toBe('Wybrany dzień');
    expect(state.dayFor('2026-11-06').actions).toEqual([]);
  });

  it('rejects prior aggregate JSON exports without replacing the current database', () => {
    const currentDatabase = state.db;

    expect(() => state.replaceDatabase({
      config: state.config,
      months: {
        [state.currentMonth]: {
          [state.selectedProfileId as string]: {
            [state.selectedProjectId as string]: { days: [] }
          }
        }
      }
    })).toThrow('Nieobsługiwana wersja pliku eksportu');
    expect(state.db).toBe(currentDatabase);
  });

  it('initializes missing days when importing an otherwise valid month bucket', () => {
    const incoming = normalizeDatabase({
      ...state.db,
      months: {
        [state.currentMonth]: {
          [state.selectedProfileId as string]: {
            [state.selectedProjectId as string]: {}
          }
        }
      }
    });

    expect(() => state.replaceDatabase(incoming)).not.toThrow();
    expect(state.dayFor(`${state.currentMonth}-01`).actions).toEqual([]);
  });

  it('normalizes partial people records during JSON database imports', () => {
    state.replaceDatabase(normalizeDatabase({
      ...state.db,
      months: {},
      people: [{ id: 'person-1', firstName: 'Anna', lastName: 'Kowalska' }]
    }));

    expect(state.db.people[0]).toMatchObject({
      id: 'person-1',
      firstName: 'Anna',
      lastName: 'Kowalska',
      nationalId: '',
      location: '',
      locationHistory: []
    });
  });

  it('updates linked contact names when a registry person is renamed', () => {
    const profileId = state.selectedProfileId as string;
    const projectId = state.selectedProjectId as string;
    state.db.months[state.currentMonth] = {
      [profileId]: {
        [projectId]: {
          days: {
            [`${state.currentMonth}-01`]: {
              collaborationRecords: [{
                personId: 'person-1',
                attrs: { participant: 'Old Name' }
              }]
            }
          }
        }
      }
    };

    state.syncPersonNames([{ id: 'person-1', firstName: 'New', lastName: 'Name' }]);

    expect(state.db.months[state.currentMonth][profileId][projectId].days[`${state.currentMonth}-01`].collaborationRecords[0].attrs.participant).toBe('New Name');
  });

  it('includes the matching collaboration attributes in each history entry', () => {
    const profileId = state.selectedProfileId as string;
    const projectId = state.selectedProjectId as string;
    const attributes = [{ id: 'topic', label: 'Temat kontaktu', type: 'textarea' }];
    state.selectedProject.config.collaborationRecords = { title: 'Kontakty', attributes };
    state.db.months[state.currentMonth] = {
      [profileId]: {
        [projectId]: {
          days: {
            [`${state.currentMonth}-01`]: {
              collaborationRecords: [{ personId: 'person-1', attrs: { topic: 'Planowanie' } }]
            }
          }
        }
      }
    };

    expect(state.allCollaborationHistory[0].attributes).toEqual(attributes);
  });
});
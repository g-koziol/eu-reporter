import type { ActionRecord, AppDatabase, DayRecord, PersonRecord, ProjectDictionary } from '../models.js';

export const DATABASE_EXPORT_FORMAT = 'eu-reporter/normalized';
export const DATABASE_EXPORT_VERSION = 2;

export interface NormalizedDayRecord {
  id: string;
  month: string;
  profileId: string;
  projectId: string;
  date: string;
  data: Omit<DayRecord, 'actions' | 'collaborationRecords'>;
}

export interface NormalizedActionRecord {
  id: string;
  dayId: string;
  index: number;
  data: ActionRecord;
}

export interface NormalizedCollaborationRecord {
  id: string;
  dayId: string;
  index: number;
  data: { personId?: string; attrs: Record<string, string> };
}

export interface NormalizedDatabase {
  format: typeof DATABASE_EXPORT_FORMAT;
  formatVersion: typeof DATABASE_EXPORT_VERSION;
  version: number;
  config: Omit<AppDatabase['config'], 'profiles' | 'projects'>;
  profiles: AppDatabase['config']['profiles'];
  projects: AppDatabase['config']['projects'];
  days: NormalizedDayRecord[];
  actions: NormalizedActionRecord[];
  collaborationRecords: NormalizedCollaborationRecord[];
  people: PersonRecord[];
  peopleConfig: NonNullable<AppDatabase['peopleConfig']>;
  dictionaries: ProjectDictionary[];
}

export function normalizedDayId(month: string, profileId: string, projectId: string, date: string): string {
  return JSON.stringify([month, profileId, projectId, date]);
}

export function normalizeDatabase(
  database: AppDatabase,
  dictionaries: ProjectDictionary[] = []
): NormalizedDatabase {
  const { profiles, projects, ...config } = database.config;
  const days: NormalizedDayRecord[] = [];
  const actions: NormalizedActionRecord[] = [];
  const collaborationRecords: NormalizedCollaborationRecord[] = [];

  for (const [month, profilesData] of Object.entries(database.months || {})) {
    for (const [profileId, projectsData] of Object.entries(profilesData || {})) {
      for (const [projectId, bucket] of Object.entries(projectsData || {})) {
        for (const [date, day] of Object.entries(bucket?.days || {})) {
          const id = normalizedDayId(month, profileId, projectId, date);
          const { actions: dayActions, collaborationRecords: dayCollaborations, ...data } = day;
          days.push({ id, month, profileId, projectId, date, data });
          (dayActions || []).forEach((action, index) => {
            actions.push({ id: JSON.stringify([id, index]), dayId: id, index, data: action });
          });
          (dayCollaborations || []).forEach((record, index) => {
            collaborationRecords.push({ id: JSON.stringify([id, index]), dayId: id, index, data: record });
          });
        }
      }
    }
  }

  return {
    format: DATABASE_EXPORT_FORMAT,
    formatVersion: DATABASE_EXPORT_VERSION,
    version: database.version,
    config,
    profiles,
    projects,
    days,
    actions,
    collaborationRecords,
    people: database.people || [],
    peopleConfig: database.peopleConfig || { listAttributes: ['lastName', 'firstName'], historySize: 10 },
    dictionaries
  };
}

export function denormalizeDatabase(value: unknown): AppDatabase & { dictionaries: ProjectDictionary[] } {
  if (!value || typeof value !== 'object' ||
      (value as NormalizedDatabase).format !== DATABASE_EXPORT_FORMAT ||
      (value as NormalizedDatabase).formatVersion !== DATABASE_EXPORT_VERSION) {
    throw new Error('Nieobsługiwana wersja pliku eksportu');
  }

  const incoming = value as NormalizedDatabase;
  if (!Array.isArray(incoming.profiles) || !Array.isArray(incoming.projects) ||
      !Array.isArray(incoming.days) || !Array.isArray(incoming.actions) ||
      !Array.isArray(incoming.collaborationRecords)) {
    throw new Error('Nieprawidłowy format pliku eksportu');
  }

  const config = {
    ...incoming.config,
    profiles: incoming.profiles,
    projects: incoming.projects
  } as AppDatabase['config'];
  const months: AppDatabase['months'] = {};
  const daysById = new Map<string, DayRecord>();

  for (const dayRecord of incoming.days) {
    if (!dayRecord || typeof dayRecord.id !== 'string' ||
        typeof dayRecord.month !== 'string' ||
        typeof dayRecord.profileId !== 'string' ||
        typeof dayRecord.projectId !== 'string' ||
        typeof dayRecord.date !== 'string' ||
        !dayRecord.data || typeof dayRecord.data !== 'object' || Array.isArray(dayRecord.data)) {
      throw new Error('Nieprawidłowy format pliku eksportu');
    }
    if (dayRecord.id !== normalizedDayId(dayRecord.month, dayRecord.profileId, dayRecord.projectId, dayRecord.date) ||
        daysById.has(dayRecord.id)) {
      throw new Error('Nieprawidłowy format pliku eksportu');
    }
    const day = { ...dayRecord.data, actions: [], collaborationRecords: [] };
    (((months[dayRecord.month] ||= {})[dayRecord.profileId] ||= {})[dayRecord.projectId] ||= { days: {} })
      .days![dayRecord.date] = day;
    daysById.set(dayRecord.id, day);
  }

  const actionIndexes = new Map<string, Set<number>>();
  for (const action of [...incoming.actions].sort((left, right) => (left?.index ?? -1) - (right?.index ?? -1))) {
    const day = daysById.get(action?.dayId);
    if (!day || !action.data || typeof action.data !== 'object' || Array.isArray(action.data) ||
        !Number.isInteger(action.index) || action.index < 0 ||
        action.id !== JSON.stringify([action.dayId, action.index])) {
      throw new Error('Nieprawidłowy format pliku eksportu');
    }
    const indexes = actionIndexes.get(action.dayId) || new Set<number>();
    if (indexes.has(action.index)) throw new Error('Nieprawidłowy format pliku eksportu');
    indexes.add(action.index);
    actionIndexes.set(action.dayId, indexes);
    day.actions!.push(action.data);
  }
  const collaborationIndexes = new Map<string, Set<number>>();
  for (const record of [...incoming.collaborationRecords].sort((left, right) => (left?.index ?? -1) - (right?.index ?? -1))) {
    const day = daysById.get(record?.dayId);
    if (!day || !record.data || typeof record.data !== 'object' || Array.isArray(record.data) ||
        !record.data.attrs || typeof record.data.attrs !== 'object' || Array.isArray(record.data.attrs) ||
        !Number.isInteger(record.index) || record.index < 0 ||
        record.id !== JSON.stringify([record.dayId, record.index])) {
      throw new Error('Nieprawidłowy format pliku eksportu');
    }
    const indexes = collaborationIndexes.get(record.dayId) || new Set<number>();
    if (indexes.has(record.index)) throw new Error('Nieprawidłowy format pliku eksportu');
    indexes.add(record.index);
    collaborationIndexes.set(record.dayId, indexes);
    day.collaborationRecords!.push(record.data);
  }

  return {
    version: incoming.version,
    config,
    months,
    people: incoming.people || [],
    peopleConfig: incoming.peopleConfig,
    dictionaries: incoming.dictionaries || []
  };
}

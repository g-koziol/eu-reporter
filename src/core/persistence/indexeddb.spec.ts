import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { createDefaultConfig, STORAGE_KEY } from '../config/defaults.js';
import { CURRENT_SCHEMA_VERSION, deleteProjectDictionary, loadAllProjectDictionaries, loadDb, loadProjectDictionaries, replaceAllProjectDictionaries, runSchemaMigrations, saveDb, saveProjectDictionary } from './indexeddb.js';

interface TestDictionaryRecord {
  id: string;
  projectId: string;
  fieldKey: string;
  values: string[];
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function createLegacyDatabase(indexedDB: IDBFactory, name: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('appData');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction('appData', 'readwrite');
      transaction.objectStore('appData').put(value, STORAGE_KEY);
      transaction.oncomplete = () => {
        database.close();
        resolve();
      };
      transaction.onerror = () => reject(transaction.error);
    };
  });
}

describe('IndexedDB persistence', () => {
  it('stores each domain entity in its own object store and reconstructs application data', async () => {
    const indexedDB = new IDBFactory();
    const databaseName = 'records-test';
    const config = createDefaultConfig();
    const source = {
      version: 1,
      config,
      months: {
        '2026-11': {
          [config.defaultProfileId]: {
            [config.defaultProjectId]: {
              days: {
                '2026-11-02': {
                  notes: 'Saved',
                  actions: [{ workType: 'meeting', description: 'Action' }],
                  collaborationRecords: [{ personId: 'person-1', attrs: { topic: 'Contact' } }]
                }
              }
            }
          }
        }
      },
      people: [{
        id: 'person-1',
        firstName: 'Anna',
        lastName: 'Kowalska',
        nationalId: '',
        phone: '',
        diseases: '',
        medications: '',
        location: '',
        locationHistory: []
      }]
    };

    await saveDb(source, { indexedDB, databaseName });
    const restored = await loadDb({ indexedDB, databaseName });
    const database = await requestResult(indexedDB.open(databaseName));
    const transaction = database.transaction([
      'settings', 'profiles', 'projects', 'days', 'actions', 'collaborationRecords', 'people', 'metadata', 'dictionaries'
    ], 'readonly');
    const settings = await requestResult(transaction.objectStore('settings').getAll());
    const profileRecords = await requestResult(transaction.objectStore('profiles').getAll());
    const projectRecords = await requestResult(transaction.objectStore('projects').getAll());
    const dayRecords = await requestResult(transaction.objectStore('days').getAll());
    const actionRecords = await requestResult(transaction.objectStore('actions').getAll());
    const collaborationRecords = await requestResult(transaction.objectStore('collaborationRecords').getAll());
    const peopleRecords = await requestResult(transaction.objectStore('people').getAll());
    const schemaVersion = await requestResult(transaction.objectStore('metadata').get('schemaVersion'));

    expect(settings).toHaveLength(1);
    expect(profileRecords).toEqual(config.profiles);
    expect(projectRecords).toEqual(config.projects);
    expect(dayRecords).toEqual([{
      id: JSON.stringify(['2026-11', config.defaultProfileId, config.defaultProjectId, '2026-11-02']),
      month: '2026-11',
      profileId: config.defaultProfileId,
      projectId: config.defaultProjectId,
      date: '2026-11-02',
      data: { notes: 'Saved' }
    }]);
    expect(actionRecords[0].data.description).toBe('Action');
    expect(collaborationRecords[0].data.attrs.topic).toBe('Contact');
    expect(peopleRecords).toEqual(source.people);
    expect(restored.months).toMatchObject(source.months);
    expect([...transaction.objectStore('days').indexNames]).toEqual(['byMonth', 'byProfileProjectDate']);
    expect([...transaction.objectStore('actions').indexNames]).toEqual(['byDayId']);
    expect([...transaction.objectStore('collaborationRecords').indexNames]).toEqual(['byDayId', 'byPersonId']);
    expect(database.objectStoreNames.contains('months')).toBe(false);
    expect(schemaVersion.value).toBe(CURRENT_SCHEMA_VERSION);
    database.close();
  });

  it('persists the shared people registry and its list configuration', async () => {
    const indexedDB = new IDBFactory();
    const databaseName = 'people-registry-test';
    const source = {
      version: 1,
      config: createDefaultConfig(),
      months: {},
      people: [{
        id: 'person-1',
        firstName: 'Anna',
        lastName: 'Kowalska',
        nationalId: '',
        phone: '',
        diseases: '',
        medications: '',
        location: 'Warszawa',
        locationHistory: [{ location: 'Warszawa', changedAt: '2026-01-01T00:00:00.000Z' }]
      }],
      peopleConfig: { listAttributes: ['lastName', 'firstName', 'phone'], historySize: 20 }
    };

    await saveDb(source, { indexedDB, databaseName });
    const restored = await loadDb({ indexedDB, databaseName });

    expect(restored.people).toEqual(source.people);
    expect(restored.peopleConfig).toEqual(source.peopleConfig);
  });

  it('maps legacy contact fields into the new participant, place, and description fields', async () => {
    const indexedDB = new IDBFactory();
    const databaseName = 'legacy-contact-fields-test';
    const config = createDefaultConfig();
    const source = {
      version: 1,
      config,
      months: {
        '2026-01': {
          [config.defaultProfileId]: {
            [config.defaultProjectId]: {
              days: {
                '2026-01-02': {
                  collaborationRecords: [{
                    attrs: { person: 'Anna Kowalska', institution: 'Biuro', topic: 'Spotkanie', notes: 'Zachować' }
                  }]
                }
              }
            }
          }
        }
      }
    };

    await saveDb(source, { indexedDB, databaseName });
    const restored = await loadDb({ indexedDB, databaseName });
    const record = (restored.months['2026-01'] as any)[config.defaultProfileId][config.defaultProjectId].days['2026-01-02'].collaborationRecords[0];

    expect(record.attrs).toMatchObject({
      person: 'Anna Kowalska',
      participant: 'Anna Kowalska',
      contactPlace: 'Biuro',
      description: 'Spotkanie',
      notes: 'Zachować'
    });
  });

  it('stores dictionary values by project and field key', async () => {
    const indexedDB = new IDBFactory();
    const databaseName = 'dictionaries-test';
    await saveDb({ version: 1, config: createDefaultConfig(), months: {} }, { indexedDB, databaseName });

    await saveProjectDictionary('project-1', 'action.description', ['Initial visit', 'Follow-up'], { indexedDB, databaseName });
    await saveProjectDictionary('project-2', 'action.description', ['Different project'], { indexedDB, databaseName });
    const projectValues = await loadProjectDictionaries('project-1', { indexedDB, databaseName });

    expect(projectValues).toEqual([{
      id: JSON.stringify(['project-1', 'action.description']),
      projectId: 'project-1',
      fieldKey: 'action.description',
      values: ['Initial visit', 'Follow-up']
    }]);
    expect(await loadAllProjectDictionaries({ indexedDB, databaseName })).toHaveLength(2);
    await replaceAllProjectDictionaries([
      { projectId: 'project-1', fieldKey: 'day.area', values: ['Imported value'] }
    ], { indexedDB, databaseName });
    expect(await loadProjectDictionaries('project-1', { indexedDB, databaseName })).toEqual([{
      id: JSON.stringify(['project-1', 'day.area']),
      projectId: 'project-1',
      fieldKey: 'day.area',
      values: ['Imported value']
    }]);
    await deleteProjectDictionary('project-1', 'day.area', { indexedDB, databaseName });
    expect(await loadProjectDictionaries('project-1', { indexedDB, databaseName })).toEqual([]);
  });

  it('migrates the v1 single-record store into the new stores', async () => {
    const indexedDB = new IDBFactory();
    const databaseName = 'migration-test';
    const config = createDefaultConfig();
    const legacy = {
      version: 1,
      config,
      months: {
        '2025-12': {
          [config.defaultProfileId]: {
            [config.defaultProjectId]: { days: { '2025-12-01': { notes: 'Migrated', area: 'School' } } }
          }
        }
      }
    };
    await createLegacyDatabase(indexedDB, databaseName, legacy);

    const restored = await loadDb({ indexedDB, databaseName });
    const database = await requestResult(indexedDB.open(databaseName));
    const transaction = database.transaction(['settings', 'days', 'metadata', 'dictionaries'], 'readonly');
    const settings = await requestResult(transaction.objectStore('settings').get('root'));
    const dayRecords = await requestResult(transaction.objectStore('days').getAll());
    const schemaVersion = await requestResult(transaction.objectStore('metadata').get('schemaVersion'));
    const migratedDictionaries = await requestResult<TestDictionaryRecord[]>(transaction.objectStore('dictionaries').index('byProjectId').getAll(legacy.config.defaultProjectId));
    const backup = await requestResult(indexedDB.open(`${databaseName}_backup_1.0.0`));
    const backupRecord = await requestResult(backup.transaction('appData').objectStore('appData').get(STORAGE_KEY));

    expect(restored.months).toMatchObject(legacy.months);
    expect(settings.config.global).toMatchObject(legacy.config.global);
    expect(dayRecords).toHaveLength(1);
    expect(dayRecords[0].data.notes).toBe('Migrated');
    expect(database.objectStoreNames.contains('appData')).toBe(false);
    expect(database.objectStoreNames.contains('months')).toBe(false);
    expect(schemaVersion.value).toBe(CURRENT_SCHEMA_VERSION);
    expect(backupRecord).toEqual(legacy);
    expect(migratedDictionaries).toContainEqual({
      id: JSON.stringify([legacy.config.defaultProjectId, 'day.notes']),
      projectId: legacy.config.defaultProjectId,
      fieldKey: 'day.notes',
      values: ['Migrated']
    });
    expect(migratedDictionaries).toContainEqual({
      id: JSON.stringify([legacy.config.defaultProjectId, 'day.area']),
      projectId: legacy.config.defaultProjectId,
      fieldKey: 'day.area',
      values: ['School']
    });
    backup.close();
    database.close();
  });

  it('migrates the existing config/month stores to separate object stores and backs up the old schema', async () => {
    const indexedDB = new IDBFactory();
    const databaseName = 'granular-schema-migration-test';
    const config = createDefaultConfig();
    const person = {
      id: 'person-1',
      firstName: 'Anna',
      lastName: 'Kowalska',
      nationalId: '',
      phone: '',
      diseases: '',
      medications: '',
      location: 'Warszawa',
      locationHistory: []
    };
    const legacyMonths = {
      '2026-03': {
        [config.defaultProfileId]: {
          [config.defaultProjectId]: {
            days: {
              '2026-03-04': {
                notes: 'Migrated day',
                actions: [{ workType: 'meeting', description: 'Migrated action' }],
                collaborationRecords: [{ personId: 'person-1', attrs: { topic: 'Migrated contact' } }]
              }
            }
          }
        }
      }
    };
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(databaseName, 4);
      request.onupgradeneeded = () => {
        const database = request.result;
        const configStore = database.createObjectStore('config', { keyPath: 'id' });
        configStore.put({
          id: 'root',
          version: 1,
          config,
          people: [person],
          peopleConfig: { listAttributes: ['lastName', 'firstName'], historySize: 10 }
        });
        const monthStore = database.createObjectStore('months', { keyPath: 'id' });
        monthStore.put({ id: '2026-03', data: legacyMonths['2026-03'] });
        const metadataStore = database.createObjectStore('metadata', { keyPath: 'key' });
        metadataStore.put({ key: 'schemaVersion', value: '1.1.0' });
        const dictionaryStore = database.createObjectStore('dictionaries', { keyPath: 'id' });
        dictionaryStore.createIndex('byProjectId', 'projectId', { unique: false });
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
    });

    const restored = await loadDb({ indexedDB, databaseName });
    const database = await requestResult(indexedDB.open(databaseName));
    const transaction = database.transaction(['settings', 'profiles', 'projects', 'days', 'actions', 'collaborationRecords', 'people'], 'readonly');
    const dayRecords = await requestResult(transaction.objectStore('days').getAll());
    const actionRecords = await requestResult(transaction.objectStore('actions').getAll());
    const collaborationRecords = await requestResult(transaction.objectStore('collaborationRecords').getAll());
    const peopleRecords = await requestResult(transaction.objectStore('people').getAll());
    const backup = await requestResult(indexedDB.open(`${databaseName}_backup_1.1.0`));
    const oldMonths = await requestResult(backup.transaction('months').objectStore('months').getAll());

    expect(restored.months['2026-03']).toMatchObject(legacyMonths['2026-03']);
    expect(dayRecords[0].data.notes).toBe('Migrated day');
    expect(actionRecords[0].data.description).toBe('Migrated action');
    expect(collaborationRecords[0].data.attrs.topic).toBe('Migrated contact');
    expect(peopleRecords).toEqual([person]);
    expect(database.objectStoreNames.contains('months')).toBe(false);
    expect(database.objectStoreNames.contains('actions')).toBe(true);
    expect(oldMonths).toEqual([{ id: '2026-03', data: legacyMonths['2026-03'] }]);
    backup.close();
    database.close();
  });

  it('runs matching semantic-version migrations in ascending order and records the target version', async () => {
    const indexedDB = new IDBFactory();
    const databaseName = 'ordered-migrations-test';
    await saveDb({ version: 1, config: createDefaultConfig(), months: {} }, { indexedDB, databaseName });
    const database = await requestResult(indexedDB.open(databaseName));
    const order: string[] = [];

    await runSchemaMigrations(database, {
      fromVersion: '1.0.0',
      toVersion: '1.2.0',
      migrations: [
        { version: '2.0.0', up: async () => { order.push('2.0.0'); } },
        { version: '1.2.0', up: async () => { order.push('1.2.0'); } },
        { version: '1.1.0', up: async () => { order.push('1.1.0'); } }
      ]
    });

    const schemaVersion = await requestResult(database.transaction('metadata').objectStore('metadata').get('schemaVersion'));
    expect(order).toEqual(['1.1.0', '1.2.0']);
    expect(schemaVersion.value).toBe('1.2.0');
    database.close();
  });
});
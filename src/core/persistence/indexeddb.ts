import { compareVersions, validateStrict } from 'compare-versions';
import { STORAGE_KEY, createDefaultConfig, DEFAULT_VERSION } from '../config/defaults.js';
import { normalizeConfig } from '../config/normalize.js';
import type { AppDatabase, PersonRecord, ProjectDictionary } from '../models.js';
import { buildProjectDictionaries } from './dictionary-index.js';
import {
  denormalizeDatabase,
  normalizeDatabase,
  type NormalizedActionRecord,
  type NormalizedCollaborationRecord,
  type NormalizedDayRecord
} from './normalized-database.js';

interface PersistenceOptions {
  indexedDB?: IDBFactory;
  storage?: Storage;
  databaseName?: string;
}

interface SchemaVersionRecord {
  key: string;
  value: string;
}

interface ConfigRecord {
  id: string;
  version: number;
  config: unknown;
  people?: unknown;
  peopleConfig?: unknown;
}

interface MonthRecord {
  id: string;
  data: unknown;
}

interface StoredSettingsRecord {
  id: string;
  version: number;
  config: unknown;
  peopleConfig: unknown;
}

interface DictionaryRecord {
  id: string;
  projectId: string;
  fieldKey: string;
  values: string[];
}

interface SchemaMigration {
  version: string;
  up: (database: IDBDatabase) => void | Promise<void>;
}

interface StoreSnapshot {
  name: string;
  keyPath: string | string[] | null;
  autoIncrement: boolean;
  indexes: Array<{ name: string; keyPath: string | string[]; unique: boolean; multiEntry: boolean }>;
  records?: Array<{ key: IDBValidKey; value: unknown }>;
}

const DATABASE_NAME = 'ewidencjaProjektowa';
const DATABASE_VERSION = 6;
const CONFIG_STORE_NAME = 'config';
const MONTH_STORE_NAME = 'months';
const SETTINGS_STORE_NAME = 'settings';
const PROFILE_STORE_NAME = 'profiles';
const PROJECT_STORE_NAME = 'projects';
const DAY_STORE_NAME = 'days';
const ACTION_STORE_NAME = 'actions';
const COLLABORATION_STORE_NAME = 'collaborationRecords';
const PEOPLE_STORE_NAME = 'people';
const DICTIONARY_STORE_NAME = 'dictionaries';
const METADATA_STORE_NAME = 'metadata';
const LEGACY_STORE_NAME = 'appData';
const CONFIG_RECORD_ID = 'root';
const SCHEMA_VERSION_KEY = 'schemaVersion';
const LEGACY_SCHEMA_VERSION = '1.0.0';
export const CURRENT_SCHEMA_VERSION = '2.0.0';
const SCHEMA_MIGRATIONS: SchemaMigration[] = [
  { version: '1.1.0', up: migrateExistingEntriesToDictionaries },
  { version: '2.0.0', up: migrateExistingRecordsToGranularStores }
];
const databasePromises = new WeakMap<IDBFactory, Map<string, Promise<IDBDatabase>>>();
let writeQueue: Promise<void> = Promise.resolve();

function createDefaultDb(): AppDatabase {
  return {
    version: DEFAULT_VERSION,
    config: createDefaultConfig(),
    months: {},
    people: [],
    peopleConfig: { listAttributes: ['lastName', 'firstName'], historySize: 10 }
  };
}

export function migrateLegacyContactParticipants(months: Record<string, any>): Record<string, any> {
  for (const profiles of Object.values(months || {})) {
    for (const projects of Object.values(profiles as Record<string, any>)) {
      for (const bucket of Object.values(projects || {})) {
        for (const day of Object.values((bucket as any)?.days || {})) {
          for (const record of (day as any)?.collaborationRecords || []) {
            const attrs = record?.attrs;
            if (!attrs || typeof attrs !== 'object') continue;
            attrs.participant ||= attrs.person || '';
            attrs.contactPlace ||= attrs.institution || '';
            attrs.description ||= attrs.topic || '';
          }
        }
      }
    }
  }
  return months;
}

export function normalizePeopleRecords(value: unknown): PersonRecord[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((person: any) =>
      person && typeof person === 'object' && !Array.isArray(person) && person.id && person.firstName && person.lastName
    )
    .map((person: any) => ({
      id: String(person.id),
      firstName: String(person.firstName),
      lastName: String(person.lastName),
      nationalId: String(person.nationalId || ''),
      phone: String(person.phone || ''),
      diseases: String(person.diseases || ''),
      medications: String(person.medications || ''),
      location: String(person.location || ''),
      locationHistory: Array.isArray(person.locationHistory)
        ? person.locationHistory
          .filter((entry: any) => entry && typeof entry === 'object')
          .map((entry: any) => ({ location: String(entry.location || ''), changedAt: String(entry.changedAt || '') }))
        : []
    }));
}

function normalizeDb(raw: any): AppDatabase {
  if (!raw) return createDefaultDb();
  const rawPeopleConfig = raw.peopleConfig && typeof raw.peopleConfig === 'object' ? raw.peopleConfig : {};
  const validAttributes = ['lastName', 'firstName', 'nationalId', 'phone', 'location'];
  const historySize = Number(rawPeopleConfig.historySize);
  const people = normalizePeopleRecords(raw.people);
  const months = raw.months && typeof raw.months === 'object' ? migrateLegacyContactParticipants(raw.months) : {};
  const migrated = {
    version: DEFAULT_VERSION,
    config: normalizeConfig(raw.config || raw),
    months,
    people,
    peopleConfig: {
      listAttributes: Array.isArray(rawPeopleConfig.listAttributes)
        ? rawPeopleConfig.listAttributes.filter((attribute: unknown) => validAttributes.includes(String(attribute)))
        : ['lastName', 'firstName'],
      historySize: Number.isFinite(historySize) ? Math.min(100, Math.max(1, Math.round(historySize))) : 10
    }
  };
  if (!migrated.config.labels) migrated.config.labels = createDefaultConfig().labels;
  migrated.config.version = DEFAULT_VERSION;
  if (!migrated.config.global) migrated.config.global = createDefaultConfig().global;
  if (!migrated.config.profiles || !migrated.config.profiles.length) migrated.config.profiles = [createDefaultConfig().profiles[0]];
  if (!migrated.config.projects || !migrated.config.projects.length) migrated.config.projects = [createDefaultConfig().projects[0]];
  return migrated;
}

function migrateLegacyRecord(transaction: IDBTransaction, configStore: IDBObjectStore, monthStore: IDBObjectStore): void {
  if (!transaction.db.objectStoreNames.contains(LEGACY_STORE_NAME)) return;
  const legacyStore = transaction.objectStore(LEGACY_STORE_NAME);
  const request = legacyStore.get(STORAGE_KEY);
  request.onsuccess = () => {
    if (!request.result) return;
    const migrated = normalizeDb(request.result);
    configStore.put({
      id: CONFIG_RECORD_ID,
      version: migrated.version,
      config: migrated.config,
      people: migrated.people,
      peopleConfig: migrated.peopleConfig
    });
    for (const [month, data] of Object.entries(migrated.months)) monthStore.put({ id: month, data });
    legacyStore.delete(STORAGE_KEY);
  };
}

function openDatabase(indexedDB: IDBFactory | undefined, databaseName: string): Promise<IDBDatabase | null> {
  if (!indexedDB) return Promise.resolve(null);
  let databases = databasePromises.get(indexedDB);
  if (!databases) {
    databases = new Map();
    databasePromises.set(indexedDB, databases);
  }
  if (!databases.has(databaseName)) {
    const promise = openAndMigrateDatabase(indexedDB, databaseName).catch((error) => {
      databases.delete(databaseName);
      throw error;
    });
    databases.set(databaseName, promise);
  }
  return databases.get(databaseName) ?? Promise.resolve(null);
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Operacja na bazie danych nie powiodła się'));
  });
}

function transactionResult(transaction: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error('Transakcja bazy danych nie powiodła się'));
    transaction.onabort = () => reject(transaction.error || new Error('Transakcja bazy danych została przerwana'));
  });
}

async function migrateExistingEntriesToDictionaries(database: IDBDatabase): Promise<void> {
  if (!database.objectStoreNames.contains(MONTH_STORE_NAME)) return;
  const readTransaction = database.transaction(MONTH_STORE_NAME, 'readonly');
  const readComplete = transactionResult(readTransaction);
  const monthsRequest = requestResult<MonthRecord[]>(readTransaction.objectStore(MONTH_STORE_NAME).getAll());
  const [months] = await Promise.all([monthsRequest, readComplete]);
  const monthData = Object.fromEntries(months.map(({ id, data }) => [id, data])) as AppDatabase['months'];
  const dictionaries = buildProjectDictionaries(monthData);
  if (!dictionaries.length) return;
  const writeTransaction = database.transaction(DICTIONARY_STORE_NAME, 'readwrite');
  const writeComplete = transactionResult(writeTransaction);
  const store = writeTransaction.objectStore(DICTIONARY_STORE_NAME);
  for (const dictionary of dictionaries) {
    store.put({ id: dictionaryId(dictionary.projectId, dictionary.fieldKey), ...dictionary });
  }
  await writeComplete;
}

async function migrateExistingRecordsToGranularStores(database: IDBDatabase): Promise<void> {
  if (!database.objectStoreNames.contains(CONFIG_STORE_NAME) || !database.objectStoreNames.contains(MONTH_STORE_NAME)) return;
  const transaction = database.transaction([CONFIG_STORE_NAME, MONTH_STORE_NAME], 'readonly');
  const complete = transactionResult(transaction);
  const configRequest = requestResult<ConfigRecord | undefined>(transaction.objectStore(CONFIG_STORE_NAME).get(CONFIG_RECORD_ID));
  const monthsRequest = requestResult<MonthRecord[]>(transaction.objectStore(MONTH_STORE_NAME).getAll());
  const [storedConfig, storedMonths] = await Promise.all([configRequest, monthsRequest, complete]);
  if (!storedConfig) return;

  const databaseSnapshot = normalizeDb({
    version: storedConfig.version,
    config: storedConfig.config,
    months: Object.fromEntries(storedMonths.map(({ id, data }) => [id, data])),
    people: storedConfig.people,
    peopleConfig: storedConfig.peopleConfig
  });
  await persistGranularDb(databaseSnapshot, database);
}

function granularStoreNames(): string[] {
  return [
    SETTINGS_STORE_NAME,
    PROFILE_STORE_NAME,
    PROJECT_STORE_NAME,
    DAY_STORE_NAME,
    ACTION_STORE_NAME,
    COLLABORATION_STORE_NAME,
    PEOPLE_STORE_NAME
  ];
}

async function persistGranularDb(snapshot: AppDatabase, database: IDBDatabase): Promise<void> {
  const normalized = normalizeDatabase(snapshot);
  const transaction = database.transaction(granularStoreNames(), 'readwrite');
  const complete = transactionResult(transaction);
  const settings = transaction.objectStore(SETTINGS_STORE_NAME);
  settings.clear();
  const { profiles, projects, ...config } = snapshot.config;
  settings.put({
    id: CONFIG_RECORD_ID,
    version: snapshot.version || DEFAULT_VERSION,
    config,
    peopleConfig: snapshot.peopleConfig || { listAttributes: ['lastName', 'firstName'], historySize: 10 }
  });

  for (const [storeName, records] of [
    [PROFILE_STORE_NAME, profiles],
    [PROJECT_STORE_NAME, projects],
    [DAY_STORE_NAME, normalized.days],
    [ACTION_STORE_NAME, normalized.actions],
    [COLLABORATION_STORE_NAME, normalized.collaborationRecords],
    [PEOPLE_STORE_NAME, snapshot.people || []]
  ] as const) {
    const store = transaction.objectStore(storeName);
    store.clear();
    for (const record of records) store.put(record);
  }
  await complete;
}

function readSchemaVersion(database: IDBDatabase): Promise<string | null> {
  if (!database.objectStoreNames.contains(METADATA_STORE_NAME)) return Promise.resolve(null);
  const transaction = database.transaction(METADATA_STORE_NAME, 'readonly');
  const complete = transactionResult(transaction);
  const result = requestResult<SchemaVersionRecord | undefined>(transaction.objectStore(METADATA_STORE_NAME).get(SCHEMA_VERSION_KEY));
  return Promise.all([result, complete]).then(([record]) => record?.value || null);
}

async function writeSchemaVersion(database: IDBDatabase, version: string): Promise<void> {
  const transaction = database.transaction(METADATA_STORE_NAME, 'readwrite');
  const complete = transactionResult(transaction);
  transaction.objectStore(METADATA_STORE_NAME).put({ key: SCHEMA_VERSION_KEY, value: version });
  await complete;
}

function pendingMigrations(fromVersion: string, toVersion: string, migrations: SchemaMigration[]): SchemaMigration[] {
  if (!validateStrict(fromVersion) || !validateStrict(toVersion)) {
    throw new Error('Nieprawidłowa wersja schematu IndexedDB');
  }
  if (compareVersions(fromVersion, toVersion) > 0) {
    throw new Error(`Nie można obniżyć wersji schematu z ${fromVersion} do ${toVersion}`);
  }

  return migrations
    .map((migration) => {
      if (!validateStrict(migration.version) || typeof migration.up !== 'function') {
        throw new Error('Nieprawidłowa definicja migracji schematu');
      }
      return migration;
    })
    .filter((migration) => compareVersions(migration.version, fromVersion) > 0 && compareVersions(migration.version, toVersion) <= 0)
    .sort((left, right) => compareVersions(left.version, right.version));
}

export async function runSchemaMigrations(database: IDBDatabase, {
  fromVersion = CURRENT_SCHEMA_VERSION,
  toVersion = CURRENT_SCHEMA_VERSION,
  migrations = SCHEMA_MIGRATIONS
}: { fromVersion?: string; toVersion?: string; migrations?: SchemaMigration[] } = {}): Promise<void> {
  const pending = pendingMigrations(fromVersion, toVersion, migrations);
  for (const migration of pending) {
    await migration.up(database);
    await writeSchemaVersion(database, migration.version);
  }
  await writeSchemaVersion(database, toVersion);
}

async function snapshotDatabase(database: IDBDatabase): Promise<StoreSnapshot[]> {
  const storeNames = [...database.objectStoreNames];
  if (!storeNames.length) return [];
  const transaction = database.transaction(storeNames, 'readonly');
  const complete = transactionResult(transaction);
  const stores = storeNames.map((name) => {
    const store = transaction.objectStore(name);
    return {
      name,
      keyPath: store.keyPath,
      autoIncrement: store.autoIncrement,
      indexes: [...store.indexNames].map((indexName) => {
        const index = store.index(indexName);
        return { name: index.name, keyPath: index.keyPath, unique: index.unique, multiEntry: index.multiEntry };
      })
    };
  });

  const records = await Promise.all(stores.map(async (definition) => {
    const store = transaction.objectStore(definition.name);
    const [keys, values] = await Promise.all([
      requestResult(store.getAllKeys()),
      requestResult(store.getAll())
    ]);
    return { ...definition, records: values.map((value, index) => ({ key: keys[index], value })) };
  }));
  await complete;
  return records;
}

function createDatabaseBackup(indexedDB: IDBFactory, databaseName: string, version: string, snapshot: StoreSnapshot[]): Promise<string> {
  const backupName = `${databaseName}_backup_${version}`;
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(backupName, 1);
    let created = false;
    request.onupgradeneeded = (event) => {
      if (event.oldVersion !== 0) return;
      created = true;
      for (const definition of snapshot) {
        const options: IDBObjectStoreParameters = { autoIncrement: definition.autoIncrement };
        if (definition.keyPath !== null) options.keyPath = definition.keyPath;
        const store = request.result.createObjectStore(definition.name, options);
        for (const index of definition.indexes) {
          store.createIndex(index.name, index.keyPath, { unique: index.unique, multiEntry: index.multiEntry });
        }
      }
    };
    request.onsuccess = () => {
      const backup = request.result;
      if (!created) {
        backup.close();
        resolve(backupName);
        return;
      }
      if (!snapshot.length) {
        backup.close();
        resolve(backupName);
        return;
      }

      const transaction = backup.transaction(snapshot.map(({ name }) => name), 'readwrite');
      const complete = transactionResult(transaction);
      for (const definition of snapshot) {
        const store = transaction.objectStore(definition.name);
        for (const record of definition.records || []) {
          if (definition.keyPath === null) store.put(record.value, record.key);
          else store.put(record.value);
        }
      }
      complete.then(() => {
        backup.close();
        resolve(backupName);
      }).catch((error) => {
        backup.close();
        reject(error);
      });
    };
    request.onerror = () => reject(request.error || new Error('Nie udało się utworzyć kopii bazy danych'));
    request.onblocked = () => reject(new Error('Utworzenie kopii bazy danych zostało zablokowane'));
  });
}

function openExistingDatabase(indexedDB: IDBFactory, databaseName: string): Promise<{ database: IDBDatabase; created: boolean }> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName);
    let created = false;
    request.onupgradeneeded = (event) => { created = event.oldVersion === 0; };
    request.onsuccess = () => resolve({ database: request.result, created });
    request.onerror = () => reject(request.error || new Error('Nie udało się otworzyć bazy danych'));
    request.onblocked = () => reject(new Error('Otwarcie bazy danych zostało zablokowane'));
  });
}

function upgradeDatabase(indexedDB: IDBFactory, databaseName: string, version: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, version);
    request.onupgradeneeded = (event) => {
      const database = request.result;
      const transaction = request.transaction!;
      if (version === 6) {
        for (const name of [CONFIG_STORE_NAME, MONTH_STORE_NAME, LEGACY_STORE_NAME]) {
          if (database.objectStoreNames.contains(name)) database.deleteObjectStore(name);
        }
        return;
      }

      const configStore = database.objectStoreNames.contains(CONFIG_STORE_NAME)
        ? transaction.objectStore(CONFIG_STORE_NAME)
        : database.createObjectStore(CONFIG_STORE_NAME, { keyPath: 'id' });
      const monthStore = database.objectStoreNames.contains(MONTH_STORE_NAME)
        ? transaction.objectStore(MONTH_STORE_NAME)
        : database.createObjectStore(MONTH_STORE_NAME, { keyPath: 'id' });
      if (!database.objectStoreNames.contains(METADATA_STORE_NAME)) {
        database.createObjectStore(METADATA_STORE_NAME, { keyPath: 'key' });
      }
      if (!database.objectStoreNames.contains(DICTIONARY_STORE_NAME)) {
        const dictionaryStore = database.createObjectStore(DICTIONARY_STORE_NAME, { keyPath: 'id' });
        dictionaryStore.createIndex('byProjectId', 'projectId', { unique: false });
      }
      if (!database.objectStoreNames.contains(SETTINGS_STORE_NAME)) {
        database.createObjectStore(SETTINGS_STORE_NAME, { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains(PROFILE_STORE_NAME)) {
        database.createObjectStore(PROFILE_STORE_NAME, { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains(PROJECT_STORE_NAME)) {
        database.createObjectStore(PROJECT_STORE_NAME, { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains(DAY_STORE_NAME)) {
        const dayStore = database.createObjectStore(DAY_STORE_NAME, { keyPath: 'id' });
        dayStore.createIndex('byMonth', 'month', { unique: false });
        dayStore.createIndex('byProfileProjectDate', ['profileId', 'projectId', 'date'], { unique: false });
      }
      if (!database.objectStoreNames.contains(ACTION_STORE_NAME)) {
        const actionStore = database.createObjectStore(ACTION_STORE_NAME, { keyPath: 'id' });
        actionStore.createIndex('byDayId', 'dayId', { unique: false });
      }
      if (!database.objectStoreNames.contains(COLLABORATION_STORE_NAME)) {
        const collaborationStore = database.createObjectStore(COLLABORATION_STORE_NAME, { keyPath: 'id' });
        collaborationStore.createIndex('byDayId', 'dayId', { unique: false });
        collaborationStore.createIndex('byPersonId', 'data.personId', { unique: false });
      }
      if (!database.objectStoreNames.contains(PEOPLE_STORE_NAME)) {
        database.createObjectStore(PEOPLE_STORE_NAME, { keyPath: 'id' });
      }
      if (event.oldVersion < 2) migrateLegacyRecord(transaction, configStore, monthStore);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Nie udało się otworzyć bazy danych'));
    request.onblocked = () => reject(new Error('Otwarcie bazy danych zostało zablokowane'));
  });
}

async function openAndMigrateDatabase(indexedDB: IDBFactory, databaseName: string): Promise<IDBDatabase> {
  const existing = await openExistingDatabase(indexedDB, databaseName);
  let database = existing.database;
  try {
    const storedVersion = await readSchemaVersion(database);
    const fromVersion = storedVersion || (existing.created ? CURRENT_SCHEMA_VERSION : LEGACY_SCHEMA_VERSION);
    if (!existing.created && (database.version < DATABASE_VERSION || pendingMigrations(fromVersion, CURRENT_SCHEMA_VERSION, SCHEMA_MIGRATIONS).length)) {
      const snapshot = await snapshotDatabase(database);
      await createDatabaseBackup(indexedDB, databaseName, fromVersion, snapshot);
    }

    if (database.version < 5) {
      database.close();
      database = await upgradeDatabase(indexedDB, databaseName, 5);
    }
    if (fromVersion !== CURRENT_SCHEMA_VERSION) {
      await runSchemaMigrations(database, { fromVersion, migrations: SCHEMA_MIGRATIONS });
    } else {
      await writeSchemaVersion(database, CURRENT_SCHEMA_VERSION);
    }
    if (database.version < DATABASE_VERSION) {
      database.close();
      database = await upgradeDatabase(indexedDB, databaseName, DATABASE_VERSION);
    }
  } catch (error) {
    database.close();
    throw error;
  }
  return database;
}

function readLegacyDb(storage: Storage | undefined): unknown | null {
  try {
    const stored = storage && storage.getItem(STORAGE_KEY);
    return stored ? JSON.parse(stored) : null;
  } catch {
    return null;
  }
}

export async function loadDb({ indexedDB = globalThis.indexedDB, storage = globalThis.localStorage, databaseName = DATABASE_NAME }: PersistenceOptions = {}): Promise<AppDatabase> {
  try {
    const database = await openDatabase(indexedDB, databaseName);
    if (database) {
      const transaction = database.transaction(granularStoreNames(), 'readonly');
      const complete = transactionResult(transaction);
      const settingsRequest = requestResult<StoredSettingsRecord | undefined>(transaction.objectStore(SETTINGS_STORE_NAME).get(CONFIG_RECORD_ID));
      const profilesRequest = requestResult<unknown[]>(transaction.objectStore(PROFILE_STORE_NAME).getAll());
      const projectsRequest = requestResult<unknown[]>(transaction.objectStore(PROJECT_STORE_NAME).getAll());
      const daysRequest = requestResult<NormalizedDayRecord[]>(transaction.objectStore(DAY_STORE_NAME).getAll());
      const actionsRequest = requestResult<NormalizedActionRecord[]>(transaction.objectStore(ACTION_STORE_NAME).getAll());
      const collaborationsRequest = requestResult<NormalizedCollaborationRecord[]>(transaction.objectStore(COLLABORATION_STORE_NAME).getAll());
      const peopleRequest = requestResult<PersonRecord[]>(transaction.objectStore(PEOPLE_STORE_NAME).getAll());
      const [settings, profiles, projects, days, actions, collaborationRecords, people] = await Promise.all([
        settingsRequest, profilesRequest, projectsRequest, daysRequest, actionsRequest, collaborationsRequest, peopleRequest
      ]);
      await complete;
      if (settings) {
        return normalizeDb(denormalizeDatabase({
          format: 'eu-reporter/normalized',
          formatVersion: 2,
          version: settings.version,
          config: settings.config,
          profiles,
          projects,
          days,
          actions,
          collaborationRecords,
          people,
          peopleConfig: settings.peopleConfig,
          dictionaries: []
        }));
      }

      const legacy = readLegacyDb(storage);
      if (!legacy) return createDefaultDb();
      const migrated = normalizeDb(legacy);
      await persistGranularDb(migrated, database);
      try {
        storage?.removeItem(STORAGE_KEY);
      } catch {
        // Keep the migrated copy in IndexedDB if localStorage is unavailable.
      }
      return migrated;
    }
  } catch {
    // Continue with the legacy store if IndexedDB is unavailable or inaccessible.
  }

  return normalizeDb(readLegacyDb(storage));
}

export function saveDb(db: AppDatabase, { indexedDB = globalThis.indexedDB, storage = globalThis.localStorage, databaseName = DATABASE_NAME }: PersistenceOptions = {}): Promise<void> {
  const snapshot = JSON.parse(JSON.stringify(db));
  const write = writeQueue.then(async () => {
    const database = await openDatabase(indexedDB, databaseName);
    if (database) {
      await persistGranularDb(snapshot, database);
      return;
    }
    if (storage) {
      storage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
      return;
    }
    throw new Error('Brak dostępnej pamięci przeglądarki');
  });
  writeQueue = write.catch(() => {});
  return write;
}

function dictionaryId(projectId: string, fieldKey: string): string {
  return JSON.stringify([projectId, fieldKey]);
}

export async function loadProjectDictionaries(
  projectId: string,
  { indexedDB = globalThis.indexedDB, storage = globalThis.localStorage, databaseName = DATABASE_NAME }: PersistenceOptions = {}
): Promise<DictionaryRecord[]> {
  const database = await openDatabase(indexedDB, databaseName);
  if (!database) {
    const records: DictionaryRecord[] = [];
    const prefix = `${STORAGE_KEY}_dictionary_`;
    for (let index = 0; storage && index < storage.length; index += 1) {
      const key = storage.key(index);
      if (!key?.startsWith(prefix)) continue;
      try {
        const record = JSON.parse(storage.getItem(key) || 'null') as DictionaryRecord | null;
        if (record?.projectId === projectId) records.push(record);
      } catch {
        continue;
      }
    }
    return records;
  }
  const transaction = database.transaction(DICTIONARY_STORE_NAME, 'readonly');
  const complete = transactionResult(transaction);
  const request = requestResult<DictionaryRecord[]>(transaction.objectStore(DICTIONARY_STORE_NAME).index('byProjectId').getAll(projectId));
  const [records] = await Promise.all([request, complete]);
  return records;
}

export async function loadAllProjectDictionaries(
  { indexedDB = globalThis.indexedDB, storage = globalThis.localStorage, databaseName = DATABASE_NAME }: PersistenceOptions = {}
): Promise<ProjectDictionary[]> {
  const database = await openDatabase(indexedDB, databaseName);
  if (database) {
    const transaction = database.transaction(DICTIONARY_STORE_NAME, 'readonly');
    const complete = transactionResult(transaction);
    const request = requestResult<ProjectDictionary[]>(transaction.objectStore(DICTIONARY_STORE_NAME).getAll());
    const [records] = await Promise.all([request, complete]);
    return records;
  }

  const records: ProjectDictionary[] = [];
  const prefix = `${STORAGE_KEY}_dictionary_`;
  for (let index = 0; storage && index < storage.length; index += 1) {
    const key = storage.key(index);
    if (!key?.startsWith(prefix)) continue;
    try {
      const record = JSON.parse(storage.getItem(key) || 'null') as ProjectDictionary | null;
      if (record?.projectId && record.fieldKey && Array.isArray(record.values)) records.push(record);
    } catch {
      continue;
    }
  }
  return records;
}

export function replaceAllProjectDictionaries(
  values: unknown,
  { indexedDB = globalThis.indexedDB, storage = globalThis.localStorage, databaseName = DATABASE_NAME }: PersistenceOptions = {}
): Promise<void> {
  const records: ProjectDictionary[] = Array.isArray(values)
    ? values.filter((value): value is ProjectDictionary => Boolean(
      value && typeof value === 'object' &&
      typeof (value as ProjectDictionary).projectId === 'string' &&
      typeof (value as ProjectDictionary).fieldKey === 'string' &&
      Array.isArray((value as ProjectDictionary).values)
    )).map((value) => ({
      id: dictionaryId(value.projectId, value.fieldKey),
      projectId: value.projectId,
      fieldKey: value.fieldKey,
      values: [...new Set(value.values.filter((entry): entry is string => typeof entry === 'string').map((entry) => entry.trim()).filter(Boolean))]
    }))
    : [];

  const write = writeQueue.then(async () => {
    const database = await openDatabase(indexedDB, databaseName);
    if (database) {
      const transaction = database.transaction(DICTIONARY_STORE_NAME, 'readwrite');
      const complete = transactionResult(transaction);
      const store = transaction.objectStore(DICTIONARY_STORE_NAME);
      store.clear();
      for (const record of records) store.put(record);
      await complete;
      return;
    }
    if (storage) {
      const keysToRemove: string[] = [];
      const prefix = `${STORAGE_KEY}_dictionary_`;
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        if (key?.startsWith(prefix)) keysToRemove.push(key);
      }
      for (const key of keysToRemove) storage.removeItem(key);
      for (const record of records) storage.setItem(`${prefix}${record.id}`, JSON.stringify(record));
      return;
    }
    throw new Error('Brak dostępnej pamięci przeglądarki');
  });
  writeQueue = write.catch(() => {});
  return write;
}

export function saveProjectDictionary(
  projectId: string,
  fieldKey: string,
  values: string[],
  { indexedDB = globalThis.indexedDB, storage = globalThis.localStorage, databaseName = DATABASE_NAME }: PersistenceOptions = {}
): Promise<void> {
  const record: DictionaryRecord = {
    id: dictionaryId(projectId, fieldKey),
    projectId,
    fieldKey,
    values: [...new Set(values.map((value) => value.trim()).filter(Boolean))]
  };
  const write = writeQueue.then(async () => {
    const database = await openDatabase(indexedDB, databaseName);
    if (database) {
      const transaction = database.transaction(DICTIONARY_STORE_NAME, 'readwrite');
      const complete = transactionResult(transaction);
      transaction.objectStore(DICTIONARY_STORE_NAME).put(record);
      await complete;
      return;
    }
    if (storage) {
      const key = `${STORAGE_KEY}_dictionary_${record.id}`;
      storage.setItem(key, JSON.stringify(record));
      return;
    }
    throw new Error('Brak dostępnej pamięci przeglądarki');
  });
  writeQueue = write.catch(() => {});
  return write;
}

export function deleteProjectDictionary(
  projectId: string,
  fieldKey: string,
  { indexedDB = globalThis.indexedDB, storage = globalThis.localStorage, databaseName = DATABASE_NAME }: PersistenceOptions = {}
): Promise<void> {
  const id = dictionaryId(projectId, fieldKey);
  const write = writeQueue.then(async () => {
    const database = await openDatabase(indexedDB, databaseName);
    if (database) {
      const transaction = database.transaction(DICTIONARY_STORE_NAME, 'readwrite');
      const complete = transactionResult(transaction);
      transaction.objectStore(DICTIONARY_STORE_NAME).delete(id);
      await complete;
      return;
    }
    storage?.removeItem(`${STORAGE_KEY}_dictionary_${id}`);
  });
  writeQueue = write.catch(() => {});
  return write;
}
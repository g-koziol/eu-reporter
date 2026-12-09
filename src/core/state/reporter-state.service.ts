import { Injectable } from '@angular/core';
import {
  DEFAULT_TARGET_HOURS,
  DEFAULT_VERSION,
  DEFAULT_WORK_FROM,
  DEFAULT_WORK_TO,
  createDefaultConfig,
  createDefaultLabels,
  defaultCollaborationRecordAttributes,
  defaultCollaborationRecordConfig,
  defaultDayFields,
  defaultPageInfo,
  defaultWorkTypes
} from '../config/defaults.js';
import { normalizeConfig } from '../config/normalize.js';
import { getDefaultDayShape } from '../../features/calendar/calendar.js';
import { loadAllProjectDictionaries, loadDb, migrateLegacyContactParticipants, normalizePeopleRecords, replaceAllProjectDictionaries, saveDb } from '../persistence/indexeddb.js';
import { denormalizeDatabase, normalizeDatabase } from '../persistence/normalized-database.js';
import { actionMinutes, iso, monthGrid, normalizeResolution, roundTime, timeToMin, ym } from '../../shared/utils/time.js';

const WEEKDAYS = ['Pon', 'Wt', 'Śr', 'Czw', 'Pt', 'Sob', 'Nd'];
const BUILTIN_DAY_FIELDS = ['area', 'nextPlan', 'risks', 'notes'];

function isRecord(value: unknown): value is Record<string, any> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateMonths(value: unknown): Record<string, any> {
  if (!isRecord(value)) throw new Error('Nieprawidłowa struktura danych miesięcznych');

  for (const month of Object.values(value)) {
    if (!isRecord(month)) throw new Error('Nieprawidłowa struktura danych miesięcznych');
    for (const profile of Object.values(month)) {
      if (!isRecord(profile)) throw new Error('Nieprawidłowa struktura danych miesięcznych');
      for (const project of Object.values(profile)) {
        if (!isRecord(project) || (project['days'] !== undefined && !isRecord(project['days']))) {
          throw new Error('Nieprawidłowa struktura danych miesięcznych');
        }
        for (const day of Object.values(project['days'] || {})) {
          if (!isRecord(day)) throw new Error('Nieprawidłowa struktura danych miesięcznych');
        }
      }
    }
  }

  return value;
}

@Injectable({ providedIn: 'root' })
export class ReporterStateService {
  db: any = createDefaultDb();
  currentMonth = ym(new Date());
  selectedProfileId: string | null = null;
  selectedProjectId: string | null = null;

  async initialize(): Promise<void> {
    this.db = await loadDb();
    this.selectedProfileId = this.config.defaultProfileId || this.config.profiles[0]?.id || null;
    this.selectedProjectId = this.config.defaultProjectId || this.config.projects[0]?.id || null;
    this.ensureMonthDays();
  }

  get config(): any {
    return this.db.config || createDefaultConfig();
  }

  get labels(): any {
    return { ...createDefaultLabels(), ...(this.config.labels || {}) };
  }

  get selectedProfile(): any {
    return this.config.profiles.find((item: any) => item.id === this.selectedProfileId) || this.config.profiles[0];
  }

  get selectedProject(): any {
    return this.config.projects.find((item: any) => item.id === this.selectedProjectId) || this.config.projects[0];
  }

  get effectiveConfig(): any {
    const global = this.config.global || createDefaultConfig().global;
    const profile = this.selectedProfile?.config || {};
    const project = this.selectedProject?.config || {};
    return {
      ...global,
      ...profile,
      ...project,
      timeResolution: normalizeResolution(project.timeResolution || profile.timeResolution || global.timeResolution),
      workFrom: project.workFrom || profile.workFrom || global.workFrom || DEFAULT_WORK_FROM,
      workTo: project.workTo || profile.workTo || global.workTo || DEFAULT_WORK_TO,
      workTypes: project.workTypes?.length ? project.workTypes : profile.workTypes?.length ? profile.workTypes : global.workTypes || defaultWorkTypes(),
      dayFields: project.dayFields?.length ? project.dayFields : profile.dayFields?.length ? profile.dayFields : global.dayFields || defaultDayFields(),
      collaborationRecords: project.collaborationRecords || profile.collaborationRecords || global.collaborationRecords || defaultCollaborationRecordConfig()
    };
  }

  get dayGrid(): any[][] {
    const dates = monthGrid(this.currentMonth).map((date) => {
      const dateKey = iso(date);
      return {
        date,
        key: dateKey,
        day: this.dayFor(dateKey),
        inMonth: ym(date) === this.currentMonth,
        weekday: WEEKDAYS[(date.getDay() + 6) % 7]
      };
    });
    const weeks: any[][] = [];
    for (let index = 0; index < dates.length; index += 7) weeks.push(dates.slice(index, index + 7));
    return weeks;
  }

  get allMonthDays(): any[] {
    return this.dayGrid.flat().filter((entry) => entry.inMonth);
  }

  get totalMinutes(): number {
    return this.allMonthDays.reduce((sum, { day }) => sum + (day.actions || []).reduce((daySum: number, action: any) => daySum + actionMinutes(action), 0), 0);
  }

  get totalActions(): number {
    return this.allMonthDays.reduce((sum, { day }) => sum + (day.actions || []).length, 0);
  }

  get targetHours(): number {
    const value = Number(this.effectiveConfig.targetHoursPerMonth ?? DEFAULT_TARGET_HOURS);
    return Number.isFinite(value) && value >= 0 ? value : DEFAULT_TARGET_HOURS;
  }

  get remainingMinutes(): number {
    return Math.max(0, this.targetHours * 60 - this.totalMinutes);
  }

  get progress(): number {
    return Math.min(100, (this.totalMinutes / Math.max(this.targetHours * 60, 1)) * 100);
  }

  get pageInfo(): any {
    return { ...defaultPageInfo(), ...(this.config.pageInfo || {}) };
  }

  collaborationHistory(personId: string): any[] {
    return this.allCollaborationHistory.filter((item) => item.record.personId === personId);
  }

  get allCollaborationHistory(): any[] {
    const history: any[] = [];
    for (const [month, profiles] of Object.entries(this.db.months || {})) {
      for (const [profileId, projects] of Object.entries(profiles as Record<string, any>)) {
        for (const [projectId, bucket] of Object.entries(projects || {})) {
          for (const [date, day] of Object.entries((bucket as any)?.days || {})) {
            for (const record of (day as any)?.collaborationRecords || []) {
              const projectName = this.config.projects.find((project: any) => project.id === projectId)?.name || projectId;
              const profile = this.config.profiles.find((item: any) => item.id === profileId);
              const project = this.config.projects.find((item: any) => item.id === projectId);
              const attributes = project?.config?.collaborationRecords?.attributes ||
                profile?.config?.collaborationRecords?.attributes ||
                this.config.global?.collaborationRecords?.attributes ||
                defaultCollaborationRecordConfig().attributes;
              history.push({ month, profileId, projectId, projectName, date, attributes, record });
            }
          }
        }
      }
    }
    return history.sort((left, right) => right.date.localeCompare(left.date));
  }

  syncPersonNames(people: any[]): void {
    const names = new Map(people.map((person) => [person.id, `${person.firstName} ${person.lastName}`]));
    for (const profiles of Object.values(this.db.months || {})) {
      for (const [profileId, projects] of Object.entries(profiles as Record<string, any>)) {
        const profile = this.config.profiles.find((item: any) => item.id === profileId);
        for (const [projectId, bucket] of Object.entries(projects || {})) {
          const project = this.config.projects.find((item: any) => item.id === projectId);
          const attributes = project?.config?.collaborationRecords?.attributes ||
            profile?.config?.collaborationRecords?.attributes ||
            this.config.global?.collaborationRecords?.attributes ||
            [];
          const personField = attributes.find((attribute: any) => attribute.type === 'participant' || attribute.type === 'person')?.id || 'participant';
          for (const day of Object.values((bucket as any)?.days || {})) {
            for (const record of (day as any)?.collaborationRecords || []) {
              const name = names.get(record.personId);
              if (!name) continue;
              record.attrs ||= {};
              record.attrs[personField] = name;
            }
          }
        }
      }
    }
  }

  dayFor(dateKey: string): any {
    if (dateKey.slice(0, 7) !== this.currentMonth) return getDefaultDayShape(this.effectiveConfig);
    const bucket = this.getMonthBucket();
    if (!bucket.days[dateKey]) bucket.days[dateKey] = getDefaultDayShape(this.effectiveConfig);
    const day = bucket.days[dateKey];
    day.extra ||= {};
    day.actions ||= [];
    day.collaborationRecords ||= [];
    day.workRangeAuto ??= true;
    day.area ??= '';
    day.nextPlan ??= '';
    day.risks ??= '';
    day.notes ??= '';
    day.workFrom ||= this.effectiveConfig.workFrom || DEFAULT_WORK_FROM;
    day.workTo ||= this.effectiveConfig.workTo || DEFAULT_WORK_TO;
    for (const field of this.effectiveConfig.dayFields || []) {
      if (!field?.id || BUILTIN_DAY_FIELDS.includes(field.id)) continue;
      day.extra[field.id] ??= field.defaultValue || '';
    }
    return day;
  }

  changeMonth(month: string): void {
    if (!month) return;
    this.currentMonth = month;
    this.ensureMonthDays();
  }

  changeProfile(id: string): void {
    this.selectedProfileId = id;
    this.config.defaultProfileId = id;
    this.refreshMonth();
  }

  changeProject(id: string): void {
    this.selectedProjectId = id;
    this.config.defaultProjectId = id;
    this.refreshMonth();
  }

  toggleDay(day: any): void {
    day.collapsed = !day.collapsed;
  }

  applyBatch(request: {
    workType: string;
    resolution: string;
    workFrom: string;
    workTo: string;
    description: string;
    notes: string;
    weekdays: number[];
    selectedDates?: string[];
  }): void {
    const selected = Array.isArray(request.selectedDates)
      ? this.allMonthDays.filter(({ key }) => request.selectedDates?.includes(key))
      : this.allMonthDays.filter(({ date }) => request.weekdays.includes((date.getDay() + 6) % 7));
    for (const { day } of selected) {
      const action = this.actionDefaults(this.effectiveConfig.workTypes.find((type: any) => type.id === request.workType));
      action.from = roundTime(request.workFrom, request.resolution);
      action.to = roundTime(request.workTo, request.resolution);
      action.description = request.description;
      action.notes = request.notes;
      day.actions.push(action);
      this.syncDayRange(day);
    }
  }

  clearMonth(): void {
    const month = this.db.months[this.currentMonth];
    if (month?.[this.selectedProfileId as string]?.[this.selectedProjectId as string]) {
      delete month[this.selectedProfileId as string][this.selectedProjectId as string];
    }
    this.ensureMonthDays();
  }

  replaceDatabase(incoming: any): void {
    const expanded = denormalizeDatabase(incoming);
    const months = migrateLegacyContactParticipants(JSON.parse(JSON.stringify(validateMonths(expanded.months))));
    const validListAttributes = ['lastName', 'firstName', 'nationalId', 'phone', 'location'];
    const people = normalizePeopleRecords(expanded.people);
    const incomingPeopleConfig: any = expanded.peopleConfig && typeof expanded.peopleConfig === 'object' ? expanded.peopleConfig : {};
    const historySize = Number(incomingPeopleConfig.historySize);
    this.db = {
      version: DEFAULT_VERSION,
      config: normalizeConfig(expanded.config),
      months,
      people,
      peopleConfig: {
        listAttributes: Array.isArray(incomingPeopleConfig.listAttributes)
          ? incomingPeopleConfig.listAttributes.filter((attribute: string) => validListAttributes.includes(attribute))
          : ['lastName', 'firstName'],
        historySize: Number.isFinite(historySize) ? Math.min(100, Math.max(1, Math.round(historySize))) : 10
      }
    };
    this.selectedProfileId = this.config.defaultProfileId || this.config.profiles[0]?.id || null;
    this.selectedProjectId = this.config.defaultProjectId || this.config.projects[0]?.id || null;
    this.refreshMonth();
  }

  save(): Promise<void> {
    return saveDb(this.db);
  }

  async exportData(): Promise<any> {
    return normalizeDatabase(this.db, await loadAllProjectDictionaries());
  }

  replaceDictionaries(dictionaries: unknown): Promise<void> {
    return replaceAllProjectDictionaries(dictionaries);
  }

  private getMonthBucket(): any {
    this.db.months ||= {};
    this.db.months[this.currentMonth] ||= {};
    this.db.months[this.currentMonth][this.selectedProfileId as string] ||= {};
    this.db.months[this.currentMonth][this.selectedProfileId as string][this.selectedProjectId as string] ||= { days: {} };
    const bucket = this.db.months[this.currentMonth][this.selectedProfileId as string][this.selectedProjectId as string];
    bucket.days ||= {};
    return bucket;
  }

  private ensureMonthDays(): void {
    if (!this.selectedProfileId || !this.selectedProjectId) return;
    for (const { key } of monthGrid(this.currentMonth).map((date) => ({ key: iso(date) })).filter(({ key }) => ym(key) === this.currentMonth)) {
      this.dayFor(key);
    }
  }

  private refreshMonth(): void {
    this.ensureMonthDays();
  }

  private actionDefaults(type: any): any {
    const defaults = type?.defaultValues || {};
    const attrs: Record<string, any> = {};
    for (const attribute of type?.attributes || []) attrs[attribute.id] = defaults.attrs?.[attribute.id] ?? attribute.defaultValue ?? '';
    return {
      workType: type?.id || '',
      from: roundTime(defaults.from || '', this.effectiveConfig.timeResolution),
      to: roundTime(defaults.to || '', this.effectiveConfig.timeResolution),
      description: defaults.description || '',
      notes: defaults.notes || '',
      attrs
    };
  }

  private syncDayRange(day: any): void {
    if (day.workRangeAuto === false) return;
    const valid = day.actions.filter((action: any) => action.from || action.to);
    const starts = valid.map((action: any) => timeToMin(action.from)).filter((value: number | null): value is number => value !== null);
    const ends = valid.map((action: any) => timeToMin(action.to)).filter((value: number | null): value is number => value !== null);
    if (starts.length && ends.length) {
      day.workFrom = roundTime(this.minutesToTime(Math.min(...starts)), this.effectiveConfig.timeResolution);
      day.workTo = roundTime(this.minutesToTime(Math.max(...ends)), this.effectiveConfig.timeResolution);
    }
  }

  private minutesToTime(minutes: number): string {
    return `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  }
}

function createDefaultDb(): any {
  const config = createDefaultConfig();
  return {
    version: DEFAULT_VERSION,
    config,
    months: {},
    people: [],
    peopleConfig: { listAttributes: ['lastName', 'firstName'], historySize: 10 }
  };
}
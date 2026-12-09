import { DEFAULT_WORK_FROM, DEFAULT_WORK_TO } from '../../core/config/defaults.js';
import type { DayRecord, SettingsConfig } from '../../core/models.js';
import { fmtMin, actionMinutes, timeToMin } from '../../shared/utils/time.js';

export function invalidCollaborationTimeRanges(day: any, config: any): Set<string> {
  const records = day.collaborationRecords || [];
  const attributes = (config.collaborationRecords?.attributes || []).filter((attribute: any) => attribute.type === 'time-range');
  const workFrom = timeToMin(day.workFrom);
  const workTo = timeToMin(day.workTo);
  const invalid = new Set<string>();

  for (const attribute of attributes) {
    const ranges: Array<{ index: number; from: number; to: number }> = [];
    records.forEach((record: any, index: number) => {
      const from = timeToMin(record.attrs?.[attribute.id + 'From']);
      const to = timeToMin(record.attrs?.[attribute.id + 'To']);
      if (from !== null && to !== null && from < to) ranges.push({ index, from, to });
    });

    for (const range of ranges) {
      if ((workFrom !== null && range.from < workFrom) || (workTo !== null && range.to > workTo)) {
        invalid.add(`${range.index}:${attribute.id}`);
      }
    }

    for (let first = 0; first < ranges.length; first++) {
      for (let second = first + 1; second < ranges.length; second++) {
        const left = ranges[first];
        const right = ranges[second];
        const identical = left.from === right.from && left.to === right.to;
        if (!identical && left.from < right.to && right.from < left.to) {
          invalid.add(`${left.index}:${attribute.id}`);
          invalid.add(`${right.index}:${attribute.id}`);
        }
      }
    }
  }

  return invalid;
}

export function isMeaningfullyEmpty(day: Partial<DayRecord> = {}): boolean {
  const values = [
    day.area,
    day.nextPlan,
    day.risks,
    day.notes,
    day.workFrom,
    day.workTo,
    ...(Object.values(day.extra || {}))
  ];
  return !(day.actions || []).length && values.every((value) => !value || !String(value).trim());
}

export function getDaySummary(day: Partial<DayRecord> = {}) {
  const total = (day.actions || []).reduce((sum, action) => sum + actionMinutes(action), 0);
  const isEmpty = isMeaningfullyEmpty(day);
  return {
    label: isEmpty ? '-' : fmtMin(total),
    totalMinutes: total,
    isEmpty
  };
}

export function getDefaultDayShape(config: Partial<SettingsConfig> = {}): DayRecord {
  return {
    workFrom: config.workFrom || DEFAULT_WORK_FROM,
    workTo: config.workTo || DEFAULT_WORK_TO,
    area: '',
    nextPlan: '',
    risks: '',
    notes: '',
    extra: {},
    actions: [],
    collaborationRecords: [],
    collapsed: Boolean(config.collapseEmptyDaysByDefault)
  };
}

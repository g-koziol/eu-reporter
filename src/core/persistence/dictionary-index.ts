import type { MonthsData } from '../models.js';

export interface ProjectDictionaryValues {
  projectId: string;
  fieldKey: string;
  values: string[];
}

function addDictionaryValue(
  dictionaries: Map<string, Map<string, Set<string>>>,
  projectId: string,
  fieldKey: string,
  value: unknown
): void {
  if (typeof value !== 'string' || !value.trim()) return;
  let projectDictionaries = dictionaries.get(projectId);
  if (!projectDictionaries) {
    projectDictionaries = new Map();
    dictionaries.set(projectId, projectDictionaries);
  }
  let values = projectDictionaries.get(fieldKey);
  if (!values) {
    values = new Set();
    projectDictionaries.set(fieldKey, values);
  }
  values.add(value.trim());
}

export function buildProjectDictionaries(months: MonthsData): ProjectDictionaryValues[] {
  const dictionaries = new Map<string, Map<string, Set<string>>>();

  for (const month of Object.values(months || {})) {
    for (const profile of Object.values(month || {})) {
      for (const [projectId, bucket] of Object.entries(profile || {})) {
        for (const day of Object.values(bucket?.days || {})) {
          for (const fieldKey of ['area', 'nextPlan', 'risks', 'notes']) {
            addDictionaryValue(dictionaries, projectId, `day.${fieldKey}`, day[fieldKey]);
          }
          for (const [fieldId, value] of Object.entries(day.extra || {})) {
            addDictionaryValue(dictionaries, projectId, `day.extra:${fieldId}`, value);
          }
          for (const action of Array.isArray(day.actions) ? day.actions : []) {
            addDictionaryValue(dictionaries, projectId, 'action.description', action.description);
            addDictionaryValue(dictionaries, projectId, 'action.notes', action.notes);
            for (const [attributeId, value] of Object.entries(action.attrs || {})) {
              addDictionaryValue(dictionaries, projectId, `action.attribute:${action.workType}:${attributeId}`, value);
            }
          }
          for (const record of Array.isArray(day.collaborationRecords) ? day.collaborationRecords : []) {
            for (const [attributeId, value] of Object.entries(record.attrs || {})) {
              addDictionaryValue(dictionaries, projectId, `collaboration.attribute:${attributeId}`, value);
            }
          }
        }
      }
    }
  }

  return [...dictionaries].flatMap(([projectId, fields]) =>
    [...fields].map(([fieldKey, values]) => ({ projectId, fieldKey, values: [...values] }))
  );
}

import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { actionMinutes, fmtMin, roundTime, stepForResolution } from '../../shared/utils/time.js';
import { ValueAutocompleteComponent } from '../../shared/components/value-autocomplete.component';
import type { PersonRecord } from '../../core/models.js';
import { PersonDetailsDialogComponent } from '../people/person-details-dialog.component';
import { RecordEditorDialogComponent } from './record-editor-dialog.component';
import { invalidCollaborationTimeRanges } from './calendar.js';

@Component({
  imports: [CommonModule, FormsModule, ValueAutocompleteComponent, PersonDetailsDialogComponent, RecordEditorDialogComponent],
  selector: 'app-day-card',
  templateUrl: './day-card.component.html'
})
export class DayCardComponent {
  @Input({ required: true }) entry: any;
  @Input({ required: true }) config: any;
  @Input() projectId: string | null = null;
  @Input() people: any[] = [];
  @Input() collaborations: any[] = [];
  @Input() historySize = 10;
  @Input() collapsed = false;
  @Output() changed = new EventEmitter<void>();
  @Output() collapsedChange = new EventEmitter<void>();

  editorType: 'action' | 'collaboration' | null = null;
  editorRecord: any = null;
  editingIndex: number | null = null;
  personInfo: PersonRecord | null = null;

  get day(): any {
    return this.entry.day;
  }

  get totalMinutes(): number {
    return (this.day.actions || []).reduce((total: number, action: any) => total + actionMinutes(action), 0);
  }

  get totalDuration(): string {
    return fmtMin(this.totalMinutes);
  }

  get dayFields(): any[] {
    return (this.config.dayFields || []).filter((field: any) => !['area', 'nextPlan', 'risks', 'notes'].includes(field.id));
  }

  get collaborationAttributes(): any[] {
    return this.config.collaborationRecords?.attributes || [];
  }

  get invalidTimeRanges(): Set<string> {
    return invalidCollaborationTimeRanges(this.day, this.config);
  }

  hasInvalidTimeRanges(index?: number): boolean {
    const invalid = this.invalidTimeRanges;
    return index === undefined ? invalid.size > 0 : [...invalid].some((key) => key.startsWith(`${index}:`));
  }

  isTimeRangeInvalid(index: number, attributeId: string): boolean {
    return this.invalidTimeRanges.has(`${index}:${attributeId}`);
  }

  actionDuration(action: any): string {
    return fmtMin(actionMinutes(action));
  }

  attributesFor(action: any): any[] {
    return this.config.workTypes.find((type: any) => type.id === action.workType)?.attributes || [];
  }

  workTypeName(action: any): string {
    return this.config.workTypes.find((type: any) => type.id === action.workType)?.name || 'Działanie';
  }

  collaborationValue(record: any, attribute: any): string {
    if (attribute.type === 'time-range') {
      return `${record.attrs?.[attribute.id + 'From'] || '—'}–${record.attrs?.[attribute.id + 'To'] || '—'}`;
    }
    if (attribute.type === 'list') {
      try {
        return (JSON.parse(record.attrs?.[attribute.id] || '[]') as string[]).join(', ') || '—';
      } catch {
        return record.attrs?.[attribute.id] || '—';
      }
    }
    return record.attrs?.[attribute.id] || '—';
  }

  participantName(record: any): string {
    const person = this.personForRecord(record);
    if (person) return `${person.firstName} ${person.lastName}`.trim();
    const attribute = this.collaborationAttributes.find((item) => item.type === 'participant' || item.type === 'person');
    return record.attrs?.[attribute?.id || 'participant'] || 'Nieznany uczestnik';
  }

  personForRecord(record: any): PersonRecord | undefined {
    return this.people.find((person) => person.id === record.personId);
  }

  showPersonInfo(record: any): void {
    this.personInfo = this.personForRecord(record) || null;
  }

  personHistory(personId: string): any[] {
    return this.collaborations.filter((item) => item.record.personId === personId);
  }

  hasCollaborationAttribute(id: string): boolean {
    return this.collaborationAttributes.some((attribute) => attribute.id === id);
  }

  newAction(): any {
    const type = this.config.workTypes[0];
    const defaults = type?.defaultValues || {};
    const attrs: Record<string, any> = {};
    for (const attribute of type?.attributes || []) {
      attrs[attribute.id] = defaults.attrs?.[attribute.id] ?? attribute.defaultValue ?? '';
    }
    return {
      workType: type?.id || '',
      from: roundTime(defaults.from || '', this.config.timeResolution),
      to: roundTime(defaults.to || '', this.config.timeResolution),
      description: defaults.description || '',
      notes: defaults.notes || '',
      attrs
    };
  }

  addAction(section: HTMLDetailsElement): void {
    section.open = true;
    this.openActionEditor();
  }

  addCollaborationRecord(section: HTMLDetailsElement): void {
    section.open = true;
    this.openCollaborationEditor();
  }

  editAction(index: number): void {
    this.openActionEditor(index);
  }

  editCollaborationRecord(index: number): void {
    this.openCollaborationEditor(index);
  }

  removeAction(index: number): void {
    this.day.actions.splice(index, 1);
    this.actionChanged();
  }

  removeCollaborationRecord(index: number): void {
    this.day.collaborationRecords.splice(index, 1);
    this.actionChanged();
  }

  closeEditor(): void {
    this.editorType = null;
    this.editorRecord = null;
    this.editingIndex = null;
  }

  saveEditor(record: any): void {
    if (this.editorType === 'action') {
      if (this.editingIndex === null) this.day.actions.push(record);
      else this.day.actions[this.editingIndex] = record;
    } else if (this.editorType === 'collaboration') {
      if (this.editingIndex === null) this.day.collaborationRecords.push(record);
      else this.day.collaborationRecords[this.editingIndex] = record;
    } else {
      return;
    }
    this.closeEditor();
    this.actionChanged();
  }

  step(): number {
    return stepForResolution(this.config.timeResolution);
  }

  workRangeChanged(field: 'workFrom' | 'workTo', value: string): void {
    this.day[field] = value;
    this.day.workRangeAuto = false;
    this.actionChanged();
  }

  actionChanged(): void {
    this.day.collapsed = false;
    this.syncDayRange();
    this.changed.emit();
  }

  updateActionAttribute(action: any, id: string, value: string): void {
    action.attrs ||= {};
    action.attrs[id] = value;
    this.actionChanged();
  }

  toggle(): void {
    this.collapsedChange.emit();
  }

  private openActionEditor(index: number | null = null): void {
    this.editorType = 'action';
    this.editingIndex = index;
    const action = index === null ? this.newAction() : this.day.actions[index];
    this.editorRecord = action;
  }

  private openCollaborationEditor(index: number | null = null): void {
    this.editorType = 'collaboration';
    this.editingIndex = index;
    this.editorRecord = index === null ? { attrs: {} } : this.day.collaborationRecords[index];
  }

  private syncDayRange(): void {
    if (this.day.workRangeAuto === false) return;
    const actions = (this.day.actions || []).filter((action: any) => action.from || action.to);
    const from = actions.map((action: any) => this.timeToMinutes(action.from)).filter((value: number | null): value is number => value !== null);
    const to = actions.map((action: any) => this.timeToMinutes(action.to)).filter((value: number | null): value is number => value !== null);
    if (!from.length || !to.length) return;
    this.day.workFrom = roundTime(this.minutesToTime(Math.min(...from)), this.config.timeResolution);
    this.day.workTo = roundTime(this.minutesToTime(Math.max(...to)), this.config.timeResolution);
  }

  private timeToMinutes(value: string): number | null {
    if (!/^\d{2}:\d{2}$/.test(value || '')) return null;
    const [hours, minutes] = value.split(':').map(Number);
    return hours * 60 + minutes;
  }

  private minutesToTime(minutes: number): string {
    return `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  }
}
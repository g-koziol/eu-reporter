import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { roundTime, stepForResolution } from '../../shared/utils/time.js';
import { ValueAutocompleteComponent } from '../../shared/components/value-autocomplete.component';
import type { PersonRecord } from '../../core/models.js';
import { ProjectDictionaryService } from '../../core/state/project-dictionary.service';
import { PersonDetailsDialogComponent } from '../people/person-details-dialog.component';

@Component({
  imports: [CommonModule, FormsModule, ValueAutocompleteComponent, PersonDetailsDialogComponent],
  selector: 'app-record-editor-dialog',
  templateUrl: './record-editor-dialog.component.html'
})
export class RecordEditorDialogComponent implements OnInit {
  @Input({ required: true }) kind!: 'action' | 'collaboration';
  @Input({ required: true }) record!: any;
  @Input({ required: true }) config!: any;
  @Input() projectId: string | null = null;
  @Input() people: PersonRecord[] = [];
  @Input() collaborations: any[] = [];
  @Input() historySize = 10;
  @Input() editing = false;
  @Output() saved = new EventEmitter<any>();
  @Output() closed = new EventEmitter<void>();

  draft: any;
  personInfo: PersonRecord | null = null;
  listOptions: Record<string, string[]> = {};
  selectedLists: Record<string, string[]> = {};

  constructor(private readonly dictionaries: ProjectDictionaryService) {}

  async ngOnInit(): Promise<void> {
    this.draft = { ...this.record, attrs: { ...(this.record.attrs || {}) } };
    for (const attribute of this.collaborationAttributes.filter((item) => item.type === 'list')) {
      this.selectedLists[attribute.id] = this.parseListValue(this.draft.attrs[attribute.id]);
    }
    if (this.projectId) {
      const dictionaries = await this.dictionaries.list(this.projectId);
      for (const attribute of this.collaborationAttributes.filter((item) => item.type === 'list')) {
        this.listOptions[attribute.id] = dictionaries
          .find((item) => item.fieldKey === `collaboration.attribute:${attribute.id}`)?.values || [];
      }
    }
  }

  get title(): string {
    if (this.kind === 'action') return `${this.editing ? 'Edytuj' : 'Dodaj'} działanie`;
    return `${this.editing ? 'Edytuj' : 'Dodaj'} rekord`;
  }

  get sectionTitle(): string {
    return this.kind === 'action'
      ? 'Działania w ciągu dnia'
      : this.config.collaborationRecords?.title || 'Wykaz Kontaktów';
  }

  get collaborationAttributes(): any[] {
    return this.config.collaborationRecords?.attributes || [];
  }

  get hasParticipantAttribute(): boolean {
    return this.collaborationAttributes.some((attribute) => attribute.type === 'participant' || attribute.type === 'person');
  }

  get actionAttributes(): any[] {
    return this.config.workTypes.find((type: any) => type.id === this.draft.workType)?.attributes || [];
  }

  step(): number {
    return stepForResolution(this.config.timeResolution);
  }

  actionTypeChanged(workType: string): void {
    this.draft.workType = workType;
    const type = this.config.workTypes.find((item: any) => item.id === workType);
    if (!type) return;
    const defaults = type.defaultValues || {};
    this.draft.description = defaults.description || '';
    this.draft.notes = defaults.notes || '';
    this.draft.attrs = {};
    for (const attribute of type.attributes || []) {
      this.draft.attrs[attribute.id] = defaults.attrs?.[attribute.id] ?? attribute.defaultValue ?? '';
    }
    this.draft.from ||= roundTime(defaults.from || '', this.config.timeResolution);
    this.draft.to ||= roundTime(defaults.to || '', this.config.timeResolution);
  }

  changeTime(field: string, value: string): void {
    if (field === 'from' || field === 'to') this.draft[field] = roundTime(value, this.config.timeResolution);
    else this.draft.attrs[field] = roundTime(value, this.config.timeResolution);
  }

  selectPerson(fieldId: string, name: string): void {
    this.draft.attrs[fieldId] = name;
    const person = this.people.find((item) => `${item.firstName} ${item.lastName}` === name || `${item.lastName} ${item.firstName}` === name);
    this.draft.personId = person?.id;
  }

  selectParticipant(fieldId: string, personId: string): void {
    const person = this.people.find((item) => item.id === personId);
    this.draft.personId = person?.id;
    this.draft.attrs[fieldId] = person ? `${person.firstName} ${person.lastName}` : '';
  }

  showPersonInfo(personId?: string): void {
    this.personInfo = this.people.find((person) => person.id === (personId || this.draft.personId)) || null;
  }

  optionsFor(attribute: any): string[] {
    return [...new Set([
      ...(Array.isArray(attribute.options) ? attribute.options : []),
      ...(this.listOptions[attribute.id] || []),
      ...(this.selectedLists[attribute.id] || [])
    ])];
  }

  updateList(attributeId: string, event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.selectedLists[attributeId] = Array.from(select.selectedOptions).map((option) => option.value);
    this.draft.attrs[attributeId] = JSON.stringify(this.selectedLists[attributeId]);
  }

  private parseListValue(value: unknown): string[] {
    if (typeof value !== 'string' || !value) return [];
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.filter((item): item is string => typeof item === 'string');
      if (typeof parsed === 'string') return [parsed];
    } catch {
      return [value];
    }
    return [];
  }

  personHistory(personId: string): any[] {
    return this.collaborations.filter((item) => item.record.personId === personId);
  }

  save(): void {
    if (this.kind === 'collaboration' && !this.draft.personId) return;
    this.saved.emit(this.draft);
  }
}

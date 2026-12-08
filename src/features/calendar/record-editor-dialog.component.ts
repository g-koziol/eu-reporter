import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { roundTime, stepForResolution } from '../../shared/utils/time.js';
import { ValueAutocompleteComponent } from '../../shared/components/value-autocomplete.component';

@Component({
  imports: [CommonModule, FormsModule, ValueAutocompleteComponent],
  selector: 'app-record-editor-dialog',
  templateUrl: './record-editor-dialog.component.html'
})
export class RecordEditorDialogComponent implements OnInit {
  @Input({ required: true }) kind!: 'action' | 'collaboration';
  @Input({ required: true }) record!: any;
  @Input({ required: true }) config!: any;
  @Input() projectId: string | null = null;
  @Input() editing = false;
  @Output() saved = new EventEmitter<any>();
  @Output() closed = new EventEmitter<void>();

  draft: any;

  ngOnInit(): void {
    this.draft = { ...this.record, attrs: { ...(this.record.attrs || {}) } };
  }

  get title(): string {
    if (this.kind === 'action') return `${this.editing ? 'Edytuj' : 'Dodaj'} działanie`;
    return `${this.editing ? 'Edytuj' : 'Dodaj'} rekord`;
  }

  get sectionTitle(): string {
    return this.kind === 'action'
      ? 'Działania w ciągu dnia'
      : this.config.collaborationRecords?.title || 'Współpraca z osobami';
  }

  get collaborationAttributes(): any[] {
    return this.config.collaborationRecords?.attributes || [];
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

  changeTime(field: 'from' | 'to', value: string): void {
    this.draft[field] = roundTime(value, this.config.timeResolution);
  }

  save(): void {
    this.saved.emit(this.draft);
  }
}

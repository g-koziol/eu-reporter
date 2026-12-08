import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { PersonRecord } from '../../core/models.js';

@Component({
  imports: [CommonModule, FormsModule],
  selector: 'app-person-details-dialog',
  templateUrl: './person-details-dialog.component.html'
})
export class PersonDetailsDialogComponent implements OnInit {
  @Input({ required: true }) person!: PersonRecord;
  @Input() collaborations: any[] = [];
  @Input() historySize = 10;
  @Input() startEditing = false;
  @Input() readOnly = false;
  @Output() saved = new EventEmitter<PersonRecord>();
  @Output() closed = new EventEmitter<void>();

  draft!: PersonRecord;
  editing = false;

  ngOnInit(): void {
    this.draft = structuredClone(this.person);
    this.editing = this.startEditing;
  }

  save(): void {
    if (!this.draft.firstName.trim() || !this.draft.lastName.trim()) return;
    this.editing = false;
    this.saved.emit(this.draft);
  }

  get hasMedicalInfo(): boolean {
    return Boolean(this.draft.diseases.trim() || this.draft.medications.trim());
  }

  historyValue(value: unknown): string {
    if (typeof value !== 'string') return String(value ?? '—');
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.join(', ') || '—';
    } catch {
      return value || '—';
    }
    return value || '—';
  }
}

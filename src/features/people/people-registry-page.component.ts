import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { PeopleRegistryConfig, PersonRecord } from '../../core/models.js';
import { uid } from '../../core/config/defaults.js';
import { PersonDetailsDialogComponent } from './person-details-dialog.component';

const LIST_FIELDS = [
  { id: 'lastName', label: 'Nazwisko' },
  { id: 'firstName', label: 'Imię' },
  { id: 'nationalId', label: 'Pesel' },
  { id: 'phone', label: 'Numer telefonu' },
  { id: 'location', label: 'Ostatnio znane miejsce przebywania' }
];

@Component({
  imports: [CommonModule, FormsModule, PersonDetailsDialogComponent],
  selector: 'app-people-registry-page',
  templateUrl: './people-registry-page.component.html'
})
export class PeopleRegistryPageComponent {
  @Input() people: PersonRecord[] = [];
  @Input() config: PeopleRegistryConfig = { listAttributes: ['lastName', 'firstName'], historySize: 10 };
  @Input() collaborations: any[] = [];
  @Output() closed = new EventEmitter<void>();
  @Output() changed = new EventEmitter<{ people: PersonRecord[]; config: PeopleRegistryConfig }>();

  query = '';
  selected: PersonRecord | null = null;
  creating = false;
  readonly listFields = LIST_FIELDS;

  get filteredPeople(): PersonRecord[] {
    const query = this.query.trim().toLocaleLowerCase();
    return this.people
      .filter((person) => !query || Object.values(person).some((value) =>
        typeof value === 'string' && value.toLocaleLowerCase().includes(query)
      ))
      .sort((left, right) => left.lastName.localeCompare(right.lastName) || left.firstName.localeCompare(right.firstName));
  }

  openPerson(person: PersonRecord): void {
    this.selected = person;
    this.creating = false;
  }

  addPerson(): void {
    this.selected = {
      id: uid('person'),
      firstName: '',
      lastName: '',
      nationalId: '',
      phone: '',
      diseases: '',
      medications: '',
      location: '',
      locationHistory: []
    };
    this.creating = true;
  }

  savePerson(person: PersonRecord): void {
    const existing = this.people.find((item) => item.id === person.id);
    const locationHistory = [...person.locationHistory];
    if ((!existing && person.location.trim()) || (existing && existing.location !== person.location)) {
      locationHistory.push({ location: person.location.trim(), changedAt: new Date().toISOString() });
    }
    const saved = { ...person, firstName: person.firstName.trim(), lastName: person.lastName.trim(), locationHistory };
    const people = existing
      ? this.people.map((item) => item.id === saved.id ? saved : item)
      : [...this.people, saved];
    this.emitChange(people, this.config);
    this.selected = saved;
    this.creating = false;
  }

  toggleListField(field: string, checked: boolean): void {
    const listAttributes = checked
      ? [...new Set([...this.config.listAttributes, field])]
      : this.config.listAttributes.filter((item) => item !== field);
    this.emitChange(this.people, { ...this.config, listAttributes });
  }

  changeHistorySize(size: number): void {
    const historySize = Math.min(100, Math.max(1, Math.round(Number(size) || 10)));
    this.emitChange(this.people, { ...this.config, historySize });
  }

  displayValue(person: PersonRecord, field: string): string {
    if (field === 'firstName' || field === 'lastName' || field === 'nationalId' || field === 'phone' || field === 'location') {
      return person[field] || '';
    }
    return '';
  }

  historyFor(person: PersonRecord): any[] {
    return this.collaborations.filter((item) => item.record.personId === person.id);
  }

  private emitChange(people: PersonRecord[], config: PeopleRegistryConfig): void {
    this.changed.emit({ people, config });
  }
}

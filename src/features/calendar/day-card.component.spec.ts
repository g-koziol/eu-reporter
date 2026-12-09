import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { DayCardComponent } from './day-card.component';

describe('DayCardComponent', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<DayCardComponent>>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [DayCardComponent] }).compileComponents();
    fixture = TestBed.createComponent(DayCardComponent);
    fixture.componentRef.setInput('entry', {
      weekday: 'Pon',
      date: new Date(2026, 10, 2),
      inMonth: true,
      day: {
        actions: [{ from: '09:00', to: '10:30', workType: 'meeting', description: 'Planowanie', attrs: { location: 'Biuro' } }],
        collaborationRecords: [],
        extra: {},
        workFrom: '09:00',
        workTo: '10:30'
      }
    });
    fixture.componentRef.setInput('config', {
      timeResolution: 'minute',
      workTypes: [{ id: 'meeting', name: 'Spotkanie', attributes: [{ id: 'location', label: 'Miejsce' }] }],
      dayFields: [],
      collaborationRecords: { attributes: [{ id: 'participant', label: 'Uczestnik', type: 'participant' }] }
    });
    fixture.componentRef.setInput('people', [{
      id: 'person-1',
      firstName: 'Anna',
      lastName: 'Kowalska',
      nationalId: '',
      phone: '',
      diseases: '',
      medications: '',
      location: '',
      locationHistory: []
    }]);
    fixture.detectChanges();
  });

  it('renders the day label and calculated duration', () => {
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('Pon 02.11');
    expect(text).toContain('1:30 h');
  });

  it('emits a change when the day is collapsed', () => {
    const changed = vi.fn();
    fixture.componentInstance.collapsedChange.subscribe(changed);
    fixture.nativeElement.querySelector('.day-toggle').click();

    expect(changed).toHaveBeenCalledOnce();
  });

  it('groups day attributes in a collapsible details section', () => {
    const section = fixture.nativeElement.querySelector('.day-details') as HTMLDetailsElement;

    expect(section.open).toBe(false);
    expect(section.querySelector('summary')?.textContent).toContain('Szczegóły dnia');
    expect(section.querySelector('input[type="time"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.day-body > .day-range-row')).toBeNull();
  });

  it('shows record attributes as previews with edit controls', () => {
    const action = fixture.nativeElement.querySelector('.section-with-add .action');

    expect(action.textContent).toContain('Planowanie');
    expect(action.textContent).toContain('Biuro');
    expect(action.querySelector('textarea')).toBeNull();
    expect(action.querySelector('button').textContent).toContain('Edytuj');
  });

  it('shows the linked participant name and opens a read-only person preview', () => {
    fixture.componentInstance.day.collaborationRecords.push({
      personId: 'person-1',
      attrs: { participant: 'Anna Kowalska' }
    });
    fixture.detectChanges();

    const contact = fixture.nativeElement.querySelectorAll('.section-with-add .action')[1] as HTMLElement;
    expect(contact.textContent).toContain('Rekord współpracy 1 · Anna Kowalska');
    (contact.querySelector('[aria-label="Pokaż szczegóły uczestnika"]') as HTMLButtonElement).click();
    fixture.detectChanges();

    const dialog = fixture.nativeElement.querySelector('.person-dialog') as HTMLElement;
    expect(dialog.textContent).toContain('Kowalska Anna');
    expect(dialog.querySelector('.primary')).toBeNull();
  });

  it('marks both collaboration records when their time ranges overlap', () => {
    fixture.componentInstance.config.collaborationRecords.attributes.push({
      id: 'meeting',
      label: 'Godzina spotkania',
      type: 'time-range'
    });
    fixture.componentInstance.day.workFrom = '09:00';
    fixture.componentInstance.day.workTo = '11:00';
    fixture.componentInstance.day.collaborationRecords.push(
      { attrs: { meetingFrom: '09:00', meetingTo: '10:00' } },
      { attrs: { meetingFrom: '09:30', meetingTo: '10:30' } },
      { attrs: { meetingFrom: '10:30', meetingTo: '11:00' } }
    );
    fixture.detectChanges();

    const collaborationSection = fixture.nativeElement.querySelectorAll('details.section-with-add')[1] as HTMLElement;
    expect(fixture.nativeElement.querySelector('.day').classList).toContain('invalid-time');
    expect(collaborationSection.classList).toContain('invalid-time');
    const timeValues = Array.from(collaborationSection.querySelectorAll('.action')).map((record: Element) =>
      record.querySelectorAll('.record-preview > div')[1].querySelector('span') as HTMLSpanElement);
    expect(timeValues[0].classList).toContain('invalid-time');
    expect(timeValues[1].classList).toContain('invalid-time');
    expect(timeValues[2].classList).not.toContain('invalid-time');
  });

  it('does not mark identical, non-overlapping, or boundary-touching ranges', () => {
    fixture.componentInstance.config.collaborationRecords.attributes.push({
      id: 'meeting',
      label: 'Godzina spotkania',
      type: 'time-range'
    });
    fixture.componentInstance.day.workFrom = '09:00';
    fixture.componentInstance.day.workTo = '11:00';
    fixture.componentInstance.day.collaborationRecords.push(
      { attrs: { meetingFrom: '09:00', meetingTo: '10:00' } },
      { attrs: { meetingFrom: '09:00', meetingTo: '10:00' } },
      { attrs: { meetingFrom: '10:00', meetingTo: '11:00' } }
    );
    fixture.detectChanges();

    const collaborationSection = fixture.nativeElement.querySelectorAll('details.section-with-add')[1] as HTMLElement;
    expect(fixture.nativeElement.querySelector('.day').classList).not.toContain('invalid-time');
    expect(collaborationSection.classList).not.toContain('invalid-time');
    expect(collaborationSection.querySelectorAll('.record-preview span.invalid-time')).toHaveLength(0);
  });

  it('marks a collaboration range extending beyond the day work range', () => {
    fixture.componentInstance.config.collaborationRecords.attributes.push({
      id: 'meeting',
      label: 'Godzina spotkania',
      type: 'time-range'
    });
    fixture.componentInstance.day.collaborationRecords.push({
      attrs: { meetingFrom: '08:30', meetingTo: '09:30' }
    });
    fixture.detectChanges();

    const collaborationSection = fixture.nativeElement.querySelectorAll('details.section-with-add')[1] as HTMLElement;
    expect(fixture.nativeElement.querySelector('.day').classList).toContain('invalid-time');
    expect(collaborationSection.classList).toContain('invalid-time');
    expect(collaborationSection.querySelector('.record-preview span.invalid-time')).not.toBeNull();
  });

  it('opens add dialogs from section headers and saves new records', () => {
    const [actions, collaboration] = fixture.nativeElement.querySelectorAll('.section-with-add') as NodeListOf<HTMLDetailsElement>;

    actions.open = false;
    collaboration.open = false;
    fixture.detectChanges();

    const actionButton = actions.querySelector('.section-add') as HTMLButtonElement;
    expect(actionButton.parentElement).toBe(actions);
    actionButton.click();
    fixture.detectChanges();
    expect(actions.open).toBe(true);
    expect(fixture.nativeElement.querySelector('[role="dialog"] h3')?.textContent).toContain('Dodaj działanie');
    const description = fixture.nativeElement.querySelector('[role="dialog"] textarea[placeholder="Co zostało wykonane?"]') as HTMLTextAreaElement;
    description.value = 'Spotkanie z zespołem';
    description.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[role="dialog"] .primary').click();
    fixture.detectChanges();
    expect(fixture.componentInstance.day.actions).toHaveLength(2);
    expect(fixture.componentInstance.day.actions[1].description).toBe('Spotkanie z zespołem');

    const collaborationButton = collaboration.querySelector('.section-add') as HTMLButtonElement;
    expect(collaborationButton.parentElement).toBe(collaboration);
    collaborationButton.click();
    fixture.detectChanges();
    expect(collaboration.open).toBe(true);
    expect(fixture.nativeElement.querySelector('[role="dialog"] h3')?.textContent).toContain('Dodaj rekord');
    const participant = fixture.nativeElement.querySelector('[role="dialog"] select') as HTMLSelectElement;
    participant.value = 'person-1';
    participant.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[role="dialog"] .primary').click();
    fixture.detectChanges();
    expect(fixture.componentInstance.day.collaborationRecords).toHaveLength(1);
    expect(fixture.componentInstance.day.collaborationRecords[0]).toMatchObject({
      personId: 'person-1',
      attrs: { participant: 'Anna Kowalska' }
    });
  });

  it('edits existing records in a dialog and discards changes on cancel', () => {
    const edit = fixture.nativeElement.querySelector('.section-with-add .action button') as HTMLButtonElement;
    edit.click();
    fixture.detectChanges();

    const dialog = fixture.nativeElement.querySelector('[role="dialog"]') as HTMLElement;
    const description = dialog.querySelector('textarea[placeholder="Co zostało wykonane?"]') as HTMLTextAreaElement;
    description.value = 'Unsaved change';
    description.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    (dialog.querySelector('button:not(.primary)') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.componentInstance.day.actions[0].description).toBe('Planowanie');

    (fixture.nativeElement.querySelector('.section-with-add .action button') as HTMLButtonElement).click();
    fixture.detectChanges();
    const editDialog = fixture.nativeElement.querySelector('[role="dialog"]') as HTMLElement;
    (editDialog.querySelector('textarea[placeholder="Co zostało wykonane?"]') as HTMLTextAreaElement).value = 'Zapisana zmiana';
    (editDialog.querySelector('textarea[placeholder="Co zostało wykonane?"]') as HTMLTextAreaElement).dispatchEvent(new Event('input'));
    fixture.detectChanges();
    (editDialog.querySelector('.primary') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.componentInstance.day.actions[0].description).toBe('Zapisana zmiana');
  });
});
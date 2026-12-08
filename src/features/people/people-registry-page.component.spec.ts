import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { PeopleRegistryPageComponent } from './people-registry-page.component';
import { PersonDetailsDialogComponent } from './person-details-dialog.component';

describe('PeopleRegistryPageComponent', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<PeopleRegistryPageComponent>>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [PeopleRegistryPageComponent] }).compileComponents();
    fixture = TestBed.createComponent(PeopleRegistryPageComponent);
    fixture.componentRef.setInput('people', []);
    fixture.componentRef.setInput('config', { listAttributes: ['lastName', 'firstName'], historySize: 10 });
    fixture.detectChanges();
  });

  it('records an initial location when a person is added', () => {
    const changed = vi.fn();
    fixture.componentInstance.changed.subscribe(changed);
    fixture.componentInstance.addPerson();
    fixture.componentInstance.savePerson({
      ...fixture.componentInstance.selected!,
      firstName: 'Anna',
      lastName: 'Kowalska',
      location: 'Warszawa',
      locationHistory: []
    });

    expect(changed).toHaveBeenCalledOnce();
    expect(changed.mock.calls[0][0].people[0].locationHistory).toEqual([
      expect.objectContaining({ location: 'Warszawa' })
    ]);
  });

  it('records location removals and filters people by full-text values', () => {
    const person = {
      id: 'person-1',
      firstName: 'Anna',
      lastName: 'Kowalska',
      nationalId: '',
      phone: '555123',
      diseases: '',
      medications: '',
      location: 'Warszawa',
      locationHistory: [{ location: 'Warszawa', changedAt: '2026-01-01T00:00:00.000Z' }]
    };
    fixture.componentRef.setInput('people', [person]);
    fixture.detectChanges();
    fixture.componentInstance.query = '555123';
    expect(fixture.componentInstance.filteredPeople).toEqual([person]);

    const changed = vi.fn();
    fixture.componentInstance.changed.subscribe(changed);
    fixture.componentInstance.savePerson({ ...person, location: '' });
    expect(changed.mock.calls[0][0].people[0].locationHistory).toHaveLength(2);
    expect(changed.mock.calls[0][0].people[0].locationHistory[1].location).toBe('');
  });

  it('expands collaboration history to show the full contact record', () => {
    const person = {
      id: 'person-1',
      firstName: 'Anna',
      lastName: 'Kowalska',
      nationalId: '',
      phone: '',
      diseases: '',
      medications: '',
      location: '',
      locationHistory: []
    };
    fixture.componentRef.setInput('people', [person]);
    fixture.componentRef.setInput('collaborations', [{
      date: '2026-11-02',
      projectId: 'project-1',
      projectName: 'Projekt A',
      attributes: [
        { id: 'participant', label: 'Uczestnik', type: 'participant' },
        { id: 'topic', label: 'Temat kontaktu', type: 'textarea' },
        { id: 'support', label: 'Forma wsparcia', type: 'list' },
        { id: 'meetingTime', label: 'Godzina spotkania', type: 'time-range' }
      ],
      record: {
        personId: 'person-1',
        attrs: {
          participant: 'Anna Kowalska',
          topic: 'Planowanie',
          support: '["Zespół A"]',
          meetingTimeFrom: '10:00',
          meetingTimeTo: '11:00'
        }
      }
    }]);
    fixture.componentInstance.selected = person;
    fixture.detectChanges();

    const history = [...fixture.nativeElement.querySelectorAll('app-person-details-dialog details')]
      .find((section: HTMLDetailsElement) => section.querySelector('summary')?.textContent?.includes('Historia współpracy')) as HTMLDetailsElement;
    history.open = true;
    fixture.detectChanges();
    const record = history.querySelector('.person-history-entry') as HTMLDetailsElement;
    record.open = true;
    fixture.detectChanges();

    expect(record.textContent).toContain('Projekt A');
    expect(record.textContent).toContain('Temat kontaktu');
    expect(record.textContent).toContain('Planowanie');
    expect(record.textContent).not.toContain('topic');
    expect(record.textContent).toContain('Zespół A');
    expect(record.textContent).toContain('Godzina spotkania (od)');
    expect(record.textContent).toContain('Godzina spotkania (do)');
  });
});

describe('PersonDetailsDialogComponent', () => {
  it('renders all detail sections collapsed by default', async () => {
    await TestBed.configureTestingModule({ imports: [PersonDetailsDialogComponent] }).compileComponents();
    const fixture = TestBed.createComponent(PersonDetailsDialogComponent);
    fixture.componentRef.setInput('person', {
      id: 'person-1',
      firstName: 'Anna',
      lastName: 'Kowalska',
      nationalId: '',
      phone: '',
      diseases: '',
      medications: '',
      location: '',
      locationHistory: []
    });
    fixture.detectChanges();

    expect([...fixture.nativeElement.querySelectorAll('details')].every((section: HTMLDetailsElement) => !section.open)).toBe(true);
  });

  it('shows all contact records in a scrollable collaboration history', async () => {
    await TestBed.configureTestingModule({ imports: [PersonDetailsDialogComponent] }).compileComponents();
    const fixture = TestBed.createComponent(PersonDetailsDialogComponent);
    fixture.componentRef.setInput('person', {
      id: 'person-1',
      firstName: 'Anna',
      lastName: 'Kowalska',
      nationalId: '',
      phone: '',
      diseases: '',
      medications: '',
      location: '',
      locationHistory: []
    });
    fixture.componentRef.setInput('historySize', 2);
    fixture.componentRef.setInput('collaborations', Array.from({ length: 15 }, (_, index) => ({
      date: `2026-11-${String(index + 1).padStart(2, '0')}`,
      projectName: `Projekt ${index + 1}`,
      attributes: [],
      record: { attrs: { topic: `Kontakt ${index + 1}` } }
    })));
    fixture.detectChanges();

    const history = [...fixture.nativeElement.querySelectorAll('details')]
      .find((section: HTMLDetailsElement) => section.querySelector('summary')?.textContent?.includes('Historia współpracy')) as HTMLDetailsElement;
    history.open = true;
    fixture.detectChanges();

    expect(history.classList.contains('person-collaboration-history')).toBe(true);
    expect(history.querySelectorAll('.person-history-entry')).toHaveLength(15);
    expect(history.textContent).toContain('Projekt 15');
  });

  it('returns to read-only details after saving a valid person', async () => {
    await TestBed.configureTestingModule({ imports: [PersonDetailsDialogComponent] }).compileComponents();
    const fixture = TestBed.createComponent(PersonDetailsDialogComponent);
    fixture.componentRef.setInput('person', {
      id: 'person-1',
      firstName: 'Anna',
      lastName: 'Kowalska',
      nationalId: '',
      phone: '',
      diseases: '',
      medications: '',
      location: '',
      locationHistory: []
    });
    fixture.detectChanges();
    const saved = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    fixture.componentInstance.editing = true;
    fixture.componentInstance.save();

    expect(saved).toHaveBeenCalledOnce();
    expect(fixture.componentInstance.editing).toBe(false);
  });
});

import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { RecordEditorDialogComponent } from './record-editor-dialog.component';

describe('RecordEditorDialogComponent', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<RecordEditorDialogComponent>>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [RecordEditorDialogComponent] }).compileComponents();
    fixture = TestBed.createComponent(RecordEditorDialogComponent);
    fixture.componentRef.setInput('kind', 'action');
    fixture.componentRef.setInput('record', {
      workType: 'meeting',
      from: '09:00',
      to: '10:00',
      description: 'Existing',
      attrs: { location: 'Biuro' }
    });
    fixture.componentRef.setInput('config', {
      timeResolution: 'minute',
      workTypes: [
        { id: 'meeting', name: 'Spotkanie', attributes: [{ id: 'location', label: 'Miejsce' }] },
        { id: 'call', name: 'Rozmowa', attributes: [{ id: 'topic', label: 'Temat' }], defaultValues: { from: '11:00', to: '11:30', description: 'Telefonicznie', attrs: { topic: 'Aktualizacja' } } }
      ],
      collaborationRecords: { title: 'Współpraca', attributes: [{ id: 'person', label: 'Osoba' }] }
    });
    fixture.detectChanges();
  });

  it('edits a draft without mutating the source record until save', () => {
    const source = fixture.componentInstance.record;
    const saved = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    const description = fixture.nativeElement.querySelector('textarea[placeholder="Co zostało wykonane?"]') as HTMLTextAreaElement;

    description.value = 'Changed';
    description.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(source.description).toBe('Existing');
    expect(fixture.nativeElement.querySelector('h3')?.textContent).toContain('Dodaj działanie');
    fixture.componentInstance.save();
    expect(saved).toHaveBeenCalledWith(expect.objectContaining({ description: 'Changed' }));
  });

  it('reinitializes action attributes and defaults when work type changes', () => {
    fixture.componentInstance.actionTypeChanged('call');

    expect(fixture.componentInstance.draft).toMatchObject({
      workType: 'call',
      from: '09:00',
      to: '10:00',
      description: 'Telefonicznie',
      attrs: { topic: 'Aktualizacja' }
    });
  });

  it('links a collaboration entry to a selected registry person and stores its time range', () => {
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
    fixture.componentInstance.people = [person];
    fixture.componentInstance.selectPerson('participant', 'Anna Kowalska');
    fixture.componentInstance.changeTime('timeFrom', '10:15');
    fixture.componentInstance.changeTime('timeTo', '10:45');

    expect(fixture.componentInstance.draft).toMatchObject({
      personId: 'person-1',
      attrs: { participant: 'Anna Kowalska', timeFrom: '10:15', timeTo: '10:45' }
    });
  });
});

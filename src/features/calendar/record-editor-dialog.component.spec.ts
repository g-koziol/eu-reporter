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
      collaborationRecords: { title: 'Współpraca', attributes: [{ id: 'participant', label: 'Uczestnik', type: 'participant' }] }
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

  it('links a collaboration entry to a selected registry participant and stores its time range', () => {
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
    fixture.componentInstance.selectParticipant('participant', 'person-1');
    fixture.componentInstance.changeTime('timeFrom', '10:15');
    fixture.componentInstance.changeTime('timeTo', '10:45');

    expect(fixture.componentInstance.draft).toMatchObject({
      personId: 'person-1',
      attrs: { participant: 'Anna Kowalska', timeFrom: '10:15', timeTo: '10:45' }
    });
  });

  it('renders participants as a registry-backed selector', () => {
    fixture.componentRef.setInput('kind', 'collaboration');
    fixture.componentRef.setInput('record', { attrs: {} });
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

    const selector = fixture.nativeElement.querySelector('select') as HTMLSelectElement;
    expect(selector).not.toBeNull();
    expect([...selector.options].map((option) => option.textContent?.trim())).toEqual(['Wybierz uczestnika', 'Anna Kowalska']);
    expect(fixture.nativeElement.querySelector('input[list^="people-"]')).toBeNull();
  });

  it('shows configured support options and preserves the selected option', async () => {
    const configured = TestBed.createComponent(RecordEditorDialogComponent);
    configured.componentRef.setInput('kind', 'collaboration');
    configured.componentRef.setInput('record', { personId: 'person-1', attrs: { support: '["Rozmowa"]' } });
    configured.componentRef.setInput('config', {
      timeResolution: 'minute',
      workTypes: [],
      collaborationRecords: {
        attributes: [{ id: 'support', label: 'Forma wsparcia', type: 'list', options: ['Rozmowa', 'Wydano leki'] }]
      }
    });
    configured.detectChanges();
    await configured.whenStable();
    configured.detectChanges();

    const selector = configured.nativeElement.querySelector('select[multiple]') as HTMLSelectElement;
    expect([...selector.options].map((option) => option.value)).toEqual(['Rozmowa', 'Wydano leki']);
    expect(selector.options[0].selected).toBe(true);

    selector.options[0].selected = false;
    selector.options[1].selected = true;
    selector.dispatchEvent(new Event('change'));
    expect(JSON.parse(configured.componentInstance.draft.attrs.support)).toEqual(['Wydano leki']);
  });

  it('requires a linked participant before saving a collaboration record', () => {
    fixture.componentRef.setInput('kind', 'collaboration');
    fixture.componentRef.setInput('record', { attrs: {} });
    fixture.componentRef.setInput('config', { collaborationRecords: { attributes: [] } });
    const saved = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('select')?.textContent).toContain('Wybierz uczestnika');
    expect(fixture.nativeElement.querySelector('button.primary').disabled).toBe(true);
    fixture.componentInstance.save();
    expect(saved).not.toHaveBeenCalled();
  });
});

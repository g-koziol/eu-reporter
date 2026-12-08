import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SUPPORT_OPTIONS, createDefaultLabels, createProfile } from '../../core/config/defaults.js';
import { normalizeConfig } from '../../core/config/normalize.js';
import { OwnerSettingsComponent } from './owner-settings.component';

describe('OwnerSettingsComponent', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<OwnerSettingsComponent>>;
  const owner = createProfile();

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [OwnerSettingsComponent] }).compileComponents();
    fixture = TestBed.createComponent(OwnerSettingsComponent);
    fixture.componentRef.setInput('owner', owner);
    fixture.componentRef.setInput('labels', createDefaultLabels());
    fixture.componentRef.setInput('kind', 'profile');
    fixture.detectChanges();
  });

  it('adds a work type and emits a change', () => {
    const changed = vi.fn();
    fixture.componentInstance.changed.subscribe(changed);
    const initialCount = owner.config.workTypes.length;

    const addWorkTypeButton = [...fixture.nativeElement.querySelectorAll('button')]
      .find((button: HTMLButtonElement) => button.textContent?.includes('Dodaj typ wpisu'));
    addWorkTypeButton?.click();

    expect(owner.config.workTypes).toHaveLength(initialCount + 1);
    expect(changed).toHaveBeenCalledOnce();
  });

  it('keeps built-in day fields non-removable', () => {
    expect(fixture.componentInstance.builtinField('area')).toBe(true);
    expect(fixture.componentInstance.builtinField('custom')).toBe(false);
  });

  it('allows collaboration attributes to use the participant selector type', () => {
    const participantType = [...fixture.nativeElement.querySelectorAll('select')]
      .find((select: HTMLSelectElement) => [...select.options].some((option) => option.value === 'participant')) as HTMLSelectElement;

    expect(participantType).toBeDefined();
    expect([...participantType.options].some((option) => option.value === 'participant' && option.textContent?.trim() === 'Uczestnik')).toBe(true);
  });

  it('configures collaboration list options and defaults the support list', () => {
    const support = owner.config.collaborationRecords.attributes.find((attribute: any) => attribute.id === 'support');
    if (!support) throw new Error('Default support list is missing.');
    expect(support.options).toEqual(DEFAULT_SUPPORT_OPTIONS);

    const changed = vi.fn();
    fixture.componentInstance.changed.subscribe(changed);
    const optionsField = [...fixture.nativeElement.querySelectorAll('label')]
      .find((label: HTMLLabelElement) => label.textContent?.includes('Opcje listy'))?.querySelector('textarea') as HTMLTextAreaElement;
    optionsField.value = 'Rozmowa\nPomoc transportowa\n';
    optionsField.dispatchEvent(new Event('input'));

    expect(support.options).toEqual(['Rozmowa', 'Pomoc transportowa']);
    expect(changed).toHaveBeenCalledOnce();
  });

  it('normalizes configured support list options and fills in defaults when omitted', () => {
    const custom = normalizeConfig({
      global: { collaborationRecords: { attributes: [{ id: 'support', type: 'list', options: ['Rozmowa', ' Pomoc '] }] } }
    }).global.collaborationRecords.attributes[0];
    const legacy = normalizeConfig({
      global: { collaborationRecords: { attributes: [{ id: 'support', type: 'list' }] } }
    }).global.collaborationRecords.attributes[0];

    expect(custom.options).toEqual(['Rozmowa', 'Pomoc']);
    expect(legacy.options).toEqual(DEFAULT_SUPPORT_OPTIONS);
  });
});
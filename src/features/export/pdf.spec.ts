import { describe, expect, it } from 'vitest';
import { buildPdfDocumentTitle, buildPdfReportHtml } from './pdf.js';

function reportContext(days: Record<string, any>, people: any[] = [], dates = [new Date(2026, 1, 1), new Date(2026, 1, 2)]): any {
  return {
    currentMonth: '2026-02',
    getEffectiveConfig: () => ({
      dayFields: [],
      workTypes: [],
      collaborationRecords: {
        attributes: [
          { id: 'participant', label: 'Uczestnik', type: 'participant' },
          { id: 'support', label: 'Forma wsparcia', type: 'list' },
          { id: 'description', label: 'Opis działań', type: 'textarea' }
        ]
      }
    }),
    getSelectedProfile: () => ({ name: 'Profil' }),
    getSelectedProject: () => ({ name: 'Projekt' }),
    getLabels: () => ({}),
    ensureDay: (date: string) => days[date] || { actions: [], collaborationRecords: [] },
    getMonthTargetHours: () => 100,
    people,
    monthGridFn: () => dates,
    isoFn: (date: Date) => `2026-02-${String(date.getDate()).padStart(2, '0')}`,
    formatPdfDate: (date: string) => `${date.slice(8)}.${date.slice(5, 7)}.${date.slice(0, 4)}`
  };
}

describe('buildPdfDocumentTitle', () => {
  it('combines project, profile, month, and ISO timestamp with safe separators', () => {
    const context = {
      currentMonth: '2026-11',
      getSelectedProject: () => ({ name: 'Żółć / Projekt & Co.' }),
      getSelectedProfile: () => ({ name: 'Anna Maria (główny)' })
    };

    const title = buildPdfDocumentTitle(context, new Date('2026-11-14T12:34:56.789Z'));

    expect(title).toBe('Żółć_Projekt_Co_Anna_Maria_główny_Raport_2026_11_2026_11_14T12_34_56_789Z');
    expect(title).not.toMatch(/[\s\-/.&()]/);
  });


  it('uses fallback labels when profile or project names are missing', () => {
    const context = {
      currentMonth: '2026-11',
      getSelectedProject: () => null,
      getSelectedProfile: () => null
    };

    expect(buildPdfDocumentTitle(context, new Date('2026-11-14T12:34:56.789Z')))
      .toBe('Projekt_Profil_Raport_2026_11_2026_11_14T12_34_56_789Z');
  });
});

describe('buildPdfReportHtml', () => {
  it('shows assisted people by day and appends contact histories sorted by name and date', () => {
    const days = {
      '2026-02-01': {
        actions: [],
        collaborationRecords: [
          { personId: 'anna', attrs: { participant: 'Anna Kowalska', support: '["Rozmowa","Porada"]', description: '<pomoc>' } },
          { personId: 'beata', attrs: { participant: 'Beata Adamska', support: '["Konsultacja"]', description: 'Plan' } }
        ]
      },
      '2026-02-02': {
        actions: [],
        collaborationRecords: [
          { personId: 'anna', attrs: { participant: 'Anna Kowalska', support: '["Porada"]', description: 'Kontynuacja' } }
        ]
      }
    };
    const people = [
      { id: 'anna', firstName: 'Anna', lastName: 'Kowalska' },
      { id: 'beata', firstName: 'Beata', lastName: 'Adamska' }
    ];

    const html = buildPdfReportHtml(reportContext(days, people, [new Date(2026, 1, 2), new Date(2026, 1, 1)]));
    const contactsHtml = html.slice(html.indexOf('<h2>Wykaz kontaktów</h2>'));

    expect(html).toContain('<div>Anna Kowalska, Beata Adamska</div>');
    expect(contactsHtml.indexOf('<h3>Beata Adamska</h3>')).toBeLessThan(contactsHtml.indexOf('<h3>Anna Kowalska</h3>'));
    const annaHistory = contactsHtml.slice(contactsHtml.indexOf('<h3>Anna Kowalska</h3>'));
    expect(annaHistory.indexOf('01.02.2026')).toBeLessThan(annaHistory.indexOf('02.02.2026'));
    expect(annaHistory).toContain('Rozmowa, Porada');
    expect(annaHistory).toContain('&lt;pomoc&gt;');
  });

  it('keeps unlinked contact names and reports when there are no contacts', () => {
    const html = buildPdfReportHtml(reportContext({
      '2026-02-01': {
        actions: [],
        collaborationRecords: [{ attrs: { participant: 'Ola Nowak', description: 'Spotkanie' } }]
      }
    }));

    expect(html).toContain('Ola Nowak');
    expect(html).toContain('<h3>Ola Nowak</h3>');
    expect(buildPdfReportHtml(reportContext({}))).toContain('Brak wpisów w wykazie kontaktów.');
  });
});
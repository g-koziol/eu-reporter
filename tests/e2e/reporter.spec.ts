import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('creates an activity and restores it after reload', async ({ page }) => {
  await page.goto('/');

  const day = page.locator('app-day-card article.day:not(.off)').first();
  await expect(day).toBeVisible();
  const actionSection = day.locator('.section-with-add').first();
  await actionSection.locator('summary').click();
  await actionSection.getByRole('button', { name: '+ Dodaj działanie' }).click();
  const editor = page.getByRole('dialog');
  await expect(editor.getByRole('heading', { name: 'Dodaj działanie' })).toBeVisible();
  await editor.getByPlaceholder('Co zostało wykonane?').fill('Playwright: przygotowanie raportu');
  await editor.getByRole('button', { name: 'Zapisz' }).click();

  await expect(day.locator('details summary').filter({ hasText: 'Działania w ciągu dnia' })).toContainText('Działania w ciągu dnia (1)');
  await expect(page.locator('.stat').filter({ hasText: 'Liczba działań' })).toContainText('1');
  await expect(page.locator('.toast-host')).toContainText('Zapisano zmiany');

  await page.reload();

  const restoredDay = page.locator('app-day-card article.day:not(.off)').first();
  const restoredActions = restoredDay.locator('.section-with-add').first();
  await restoredActions.locator('summary').click();
  const action = restoredDay.locator('.section-with-add .action').first();
  await expect(action).toContainText('Playwright: przygotowanie raportu');
  await action.getByRole('button', { name: 'Edytuj' }).click();
  await expect(page.getByRole('dialog').getByPlaceholder('Co zostało wykonane?')).toHaveValue('Playwright: przygotowanie raportu');
  await expect(restoredDay.locator('details summary').filter({ hasText: 'Działania w ciągu dnia' })).toContainText('Działania w ciągu dnia (1)');
  await page.getByRole('dialog').getByRole('button', { name: 'Anuluj' }).click();
});


test('adds a profile from the configuration page', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '⋯' }).click();
  await page.getByRole('button', { name: 'Konfiguracja' }).click();

  await page.getByText('Profile', { exact: true }).click();
  await page.getByRole('button', { name: /Dodaj profil/ }).click();

  const profileSelect = page.locator('app-reporter-toolbar select').first();
  await expect(profileSelect).toContainText('Nowy profil');
  await expect(profileSelect).toHaveValue(/^profile-/);
});

test('submits batch entries for selected weekdays', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Masowe dodawanie wpisów' }).click();

  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: /Dodaj wpisy dla/ })).toBeVisible();
  await dialog.getByLabel('Opis działania').fill('Playwright: wpis zbiorczy');
  const estimate = await dialog.getByText(/^Dni do uzupełnienia:/).innerText();
  const expectedEntries = Number(estimate.match(/\d+/)?.[0]);
  expect(expectedEntries).toBeGreaterThan(0);

  await dialog.getByRole('button', { name: 'Dodaj wpisy' }).click();

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.stat').filter({ hasText: 'Liczba działań' })).toContainText(String(expectedEntries));
  await expect(page.locator('app-day-card article.day:not(.off) .section-with-add .action')).toHaveCount(expectedEntries);
});

test('submits a batch entry for an individually selected month date', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Masowe dodawanie wpisów' }).click();

  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: 'Wybrane dni miesiąca' }).check();
  await dialog.locator('.month-day-grid button').first().click();
  await expect(dialog.getByText('Dni do uzupełnienia: 1')).toBeVisible();
  await dialog.getByLabel('Opis działania').fill('Playwright: wybrany dzień');
  await dialog.getByRole('button', { name: 'Dodaj wpisy' }).click();

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.stat').filter({ hasText: 'Liczba działań' })).toContainText('1');
  await expect(page.locator('app-day-card article.day:not(.off) .section-with-add .action')).toHaveCount(1);
});

test('stores a project dictionary value and selects it from a day field', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: '⋯' }).click();
  await page.getByRole('button', { name: 'Słowniki' }).click();
  await expect(page.locator('app-dictionaries-page select')).toHaveValue(/^project-/);

  await page.getByLabel('Klucz pola').fill('day.area');
  await page.getByRole('button', { name: 'Dodaj słownik' }).click();
  await page.getByPlaceholder('Nowa wartość').fill('Placówka szkolna');
  await page.getByRole('button', { name: 'Dodaj wartość' }).click();
  const savedValueRow = page.locator('.dictionary-value-row').filter({
    has: page.getByRole('button', { name: 'Zapisz' })
  });
  const savedValue = savedValueRow.locator('input');
  await expect(savedValue).toHaveValue('Placówka szkolna');
  await savedValue.fill('Wsparcie w szkole');
  await expect(savedValue).toHaveValue('Wsparcie w szkole');
  await savedValueRow.getByRole('button', { name: 'Zapisz' }).click();
  await expect(savedValueRow.locator('input')).toHaveValue('Wsparcie w szkole');

  await page.getByRole('button', { name: 'Powrót do kalendarza' }).click();
  const day = page.locator('app-day-card article.day:not(.off)').first();
  await day.locator('.day-details summary').click();
  await day.getByRole('button', { name: 'Otwórz słownik dla pola day.area' }).click();
  await page.getByRole('searchbox', { name: 'Szukaj zapisanych wartości' }).fill('szkol');
  await page.getByRole('button', { name: 'Wsparcie w szkole' }).click();

  await expect(day.getByPlaceholder('Opisz miejsce lub obszar wykonanej pracy')).toHaveValue('Wsparcie w szkole');
  page.on('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('button', { name: '⋯' }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Eksport JSON' }).click();
  const download = await downloadPromise;
  const exported = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(exported.data.formatVersion).toBe(2);
  expect(exported.data.profiles).toBeDefined();
  expect(exported.data.projects).toBeDefined();
  expect(exported.data.days).toBeDefined();
  expect(exported.data.actions).toBeDefined();
  expect(exported.data.collaborationRecords).toBeDefined();
  expect(exported.data.dictionaries).toContainEqual({
    id: JSON.stringify([await page.locator('app-reporter-toolbar select').nth(1).inputValue(), 'day.area']),
    projectId: await page.locator('app-reporter-toolbar select').nth(1).inputValue(),
    fieldKey: 'day.area',
    values: ['Wsparcie w szkole']
  });
  expect(pageErrors).toEqual([]);
});

test('links a contact entry to the shared people registry and shows its history', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '⋯' }).click();
  await page.getByRole('button', { name: 'Ewidencja osób' }).click();
  await page.getByRole('button', { name: '+ Dodaj osobę' }).click();
  const personDialog = page.getByRole('dialog');
  await personDialog.getByText('Szczegóły', { exact: true }).click();
  await personDialog.getByLabel('Imię *').fill('Anna');
  await personDialog.getByLabel('Nazwisko *').fill('Kowalska');
  await personDialog.getByRole('button', { name: 'Zapisz' }).click();
  await personDialog.locator('.modal-head button').click();
  await page.getByRole('button', { name: 'Powrót do kalendarza' }).click();

  const day = page.locator('app-day-card article.day:not(.off)').first();
  const contactSection = day.locator('.section-with-add').nth(1);
  await contactSection.locator('summary').click();
  await contactSection.getByRole('button', { name: '+ Dodaj rekord' }).click();
  const contactDialog = page.getByRole('dialog');
  await contactDialog.getByRole('combobox', { name: 'Imię i nazwisko Uczestnika/czki' }).selectOption({ label: 'Anna Kowalska' });
  await contactDialog.getByRole('button', { name: 'Zapisz' }).click();
  await expect(contactSection).toContainText('Anna Kowalska');

  await page.getByRole('button', { name: '⋯' }).click();
  await page.getByRole('button', { name: 'Ewidencja osób' }).click();
  await page.getByRole('button', { name: 'Kowalska Anna' }).click();
  await page.getByText('Historia współpracy (1)', { exact: true }).click();
  await page.locator('.person-history-entry summary').click();
  await expect(page.locator('.person-history-entry .person-detail-grid')).toContainText('Anna Kowalska');
});

test('rejects prior aggregate JSON imports without crashing the calendar', async ({ page }) => {
  const pageErrors: string[] = [];
  const dialogs: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('dialog', async (dialog) => {
    dialogs.push(dialog.message());
    await dialog.accept();
  });

  await page.goto('/');
  const month = await page.locator('input[type="month"]').inputValue();
  const profileId = await page.locator('app-reporter-toolbar select').nth(0).inputValue();
  const projectId = await page.locator('app-reporter-toolbar select').nth(1).inputValue();
  const malformedImport = {
    config: {},
    months: {
      [month]: {
        [profileId]: {
          [projectId]: { days: [] }
        }
      }
    }
  };
  await page.getByRole('button', { name: '⋯' }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'malformed.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(malformedImport))
  });

  await expect.poll(() => dialogs).toContain('Import zastąpi bieżącą konfigurację i wszystkie lokalnie zapisane dane. Czy kontynuować?');
  await expect.poll(() => dialogs.length).toBe(2);
  await expect.poll(() => dialogs[1]).toContain('Nieobsługiwana wersja pliku eksportu');
  await expect(page.locator('app-calendar-view')).toBeVisible();
  expect(pageErrors).toEqual([]);
});
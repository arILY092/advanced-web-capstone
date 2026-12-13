import { expect, test, type Page } from '@playwright/test';

async function login(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Пароль').fill(password);
  await page.getByRole('button', { name: 'Войти' }).click();
}

test('неаутентифицированный пользователь перенаправляется на /login', async ({ page }) => {
  await page.goto('/appointments');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Вход' })).toBeVisible();
});

test('неверный пароль показывает понятную ошибку', async ({ page }) => {
  await login(page, 'patient@clinic.local', 'wrong-password');
  await expect(page.getByRole('alert')).toHaveText('Неверный email или пароль');
});

test('пациент ищет слот, записывается и видит запись в «Мои записи»', async ({ page }) => {
  await login(page, 'patient2@clinic.local', 'Patient123!');
  await expect(page.getByRole('heading', { name: 'Запись на приём' })).toBeVisible();
  await page.getByLabel('Специальность').selectOption('Кардиолог');
  const first = page.locator('li.slot').first();
  await expect(first).toContainText('Кардиолог');
  const doctorName = (await first.locator('div').nth(1).textContent())!;
  await first.getByRole('button').click();
  await page.getByLabel('Причина обращения').fill('Контроль давления');
  await page.getByRole('button', { name: 'Записаться' }).click();
  await expect(page.locator('.alert.success')).toContainText('Вы записаны');
  await page.getByRole('link', { name: 'Мои записи' }).click();
  await expect(page.getByRole('cell', { name: doctorName })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Контроль давления' })).toBeVisible();
});

test('врач получает уведомление о новой записи в реальном времени (SSE)', async ({ browser }) => {
  const doctorCtx = await browser.newContext();
  const doctor = await doctorCtx.newPage();
  await login(doctor, 'doctor@clinic.local', 'Doctor123!');
  await expect(doctor.getByRole('heading', { name: 'Записи пациентов' })).toBeVisible();
  await expect(doctor.locator('.dot.on')).toBeVisible(); // SSE подключён

  const patientCtx = await browser.newContext();
  const patient = await patientCtx.newPage();
  await login(patient, 'patient3@clinic.local', 'Patient123!');
  await patient.getByLabel('Специальность').selectOption('Терапевт');
  await patient.locator('li.slot').first().getByRole('button').click();
  await patient.getByLabel('Причина обращения').fill('Кашель');
  await patient.getByRole('button', { name: 'Записаться' }).click();
  await expect(patient.locator('.alert.success')).toContainText('Вы записаны');

  // Без перезагрузки страницы у врача появляется тост и счётчик непрочитанных
  await expect(doctor.locator('.toast')).toContainText('Новая запись: Пациент 3');
  await expect(doctor.getByRole('cell', { name: 'Кашель' })).toBeVisible();
  await doctorCtx.close();
  await patientCtx.close();
});

test('RBAC в интерфейсе: пациенту недоступна админ-страница, админ видит журнал аудита', async ({ page }) => {
  await login(page, 'patient@clinic.local', 'Patient123!');
  await expect(page.getByRole('heading', { name: 'Запись на приём' })).toBeVisible();
  await page.goto('/admin');
  await expect(page.getByText('Недостаточно прав для этой страницы.')).toBeVisible();
  await page.getByRole('button', { name: 'Выйти' }).click();
  await login(page, 'admin@clinic.local', 'Admin123!');
  await page.getByRole('link', { name: 'Администрирование' }).click();
  await expect(page.getByRole('heading', { name: 'Журнал аудита' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'auth.login' }).first()).toBeVisible();
});

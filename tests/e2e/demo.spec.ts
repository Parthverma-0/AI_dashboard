// The classroom demonstration (spec §15) in real browsers: administrator, teacher and students.
import { expect, test, type Browser, type Page } from '@playwright/test';

const PASSWORD = 'local-demo-password';
const SHOTS = process.env.E2E_SHOTS;
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };

const problems: string[] = [];

async function signIn(browser: Browser, email: string, viewport?: { width: number; height: number }, password = PASSWORD) {
  const context = await browser.newContext(viewport ? { viewport } : {});
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`${email}: ${e.message}`));
  page.on('dialog', (d) => void d.accept());
  await page.goto('/login');
  await page.getByLabel('College email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/login/);
  return page;
}

/** Headless tabs stay "visible", so simulate what the Page Visibility API reports on a tab switch. */
const setHidden = (page: Page, hidden: boolean) => page.evaluate((h) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);

test('full classroom demonstration', async ({ browser }) => {
  // 1. Administrator creates a department, class, subject, teacher and student.
  const admin = await signIn(browser, 'admin@demo.example.com');
  await expect(admin.getByRole('heading', { name: 'College overview' })).toBeVisible();
  await shot(admin, '01-admin-overview');

  await admin.getByRole('link', { name: 'Academic structure' }).click();
  await admin.getByRole('button', { name: 'Add' }).click();
  await admin.getByLabel('Code').fill('ECE');
  await admin.getByLabel('Name').fill('Electronics and Communication');
  await admin.getByRole('button', { name: 'Save' }).click();
  await expect(admin.getByRole('cell', { name: 'ECE' })).toBeVisible();

  await admin.getByRole('link', { name: 'Teachers' }).click();
  await admin.getByRole('button', { name: 'Add teacher' }).click();
  await admin.getByLabel('Full name').fill('Prof. Demo Added');
  await admin.getByLabel('College email').fill('added.teacher@demo.example.com');
  await admin.getByLabel('Employee ID').fill('EMP900');
  await admin.getByRole('dialog').getByLabel('Department').selectOption({ label: 'Electronics and Communication' });
  await admin.getByRole('button', { name: 'Create account' }).click();
  await expect(admin.getByRole('dialog', { name: undefined }).getByText('Shown once')).toBeVisible();
  const tempPassword = await admin.locator('dialog code').first().innerText();
  await admin.getByRole('button', { name: 'Close' }).click();

  await admin.getByRole('link', { name: 'Students' }).click();
  await admin.getByRole('button', { name: 'Import CSV' }).click();
  await admin.getByLabel('CSV file').setInputFiles({
    name: 's.csv', mimeType: 'text/csv',
    buffer: Buffer.from('full_name,email,student_id,department,semester,section\nImported One,imported.one@demo.example.com,IMP1,CSE,3,CSE-B\nBad Row,not-an-email,IMP2,CSE,3,CSE-B\n'),
  });
  await expect(admin.getByText('1 row(s) ready, 1 with problems.')).toBeVisible();
  await admin.getByRole('button', { name: 'Import 1 student(s)' }).click();
  await expect(admin.getByText('Temporary passwords')).toBeVisible();
  await admin.getByRole('button', { name: 'Close' }).last().click();
  await expect(admin.getByText('1 account(s) created.')).toBeVisible();
  await admin.getByRole('button', { name: 'Close' }).click();
  await shot(admin, '02-admin-students');

  // A temporary password forces a change at first sign-in.
  const added = await signIn(browser, 'added.teacher@demo.example.com', undefined, tempPassword);
  await expect(added.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
  await added.getByLabel('New password', { exact: false }).first().fill('a-new-strong-password');
  await added.getByLabel('Repeat new password').fill('a-new-strong-password');
  await added.getByRole('button', { name: 'Save password' }).click();
  await expect(added).toHaveURL(/\/teacher/);
  await added.context().close();

  // The teacher lands on the modules of their class. There is nothing to select.
  const teacher = await signIn(browser, 'teacher1@demo.example.com');
  const student = await signIn(browser, 'cse-a-01@demo.example.com');
  const phone = await signIn(browser, 'cse-a-02@demo.example.com', { width: 390, height: 844 });
  const outsider = await signIn(browser, 'cse-b-01@demo.example.com');
  await expect(teacher.getByRole('article', { name: 'Classes and Objects' })).toBeVisible();
  await expect(teacher.getByRole('article', { name: 'Polymorphism' })).toBeVisible();
  await expect(teacher.getByRole('combobox')).toHaveCount(0);
  await shot(teacher, '03-teacher-modules');
  await shot(student, '04-student-lessons');

  await teacher.getByRole('article', { name: 'Classes and Objects' }).getByRole('button', { name: 'Start teaching' }).click();
  await expect(teacher).toHaveURL(/\/teacher\/present\//);
  const presentUrl = teacher.url();

  // A second teacher window keeps the observation screen open, away from the projector.
  const watch = await teacher.context().newPage();
  watch.on('dialog', (d) => void d.accept());
  await watch.goto(presentUrl.replace('/present/', '/live/'));
  await expect(watch.getByRole('heading', { name: 'Observing CSE-A' })).toBeVisible();

  await student.getByRole('link', { name: 'Join class' }).click();
  await phone.getByRole('link', { name: 'Join class' }).click();
  await expect(outsider.getByRole('link', { name: 'Join class' })).toHaveCount(0);
  await expect(student.getByText('Your teacher can see which slide or question you are on')).toBeVisible();

  // The assignment is locked and there is nothing for a student to mark complete.
  await student.getByRole('tab', { name: /Class assignment/ }).click();
  await expect(student.getByText('opens when your teacher allows it')).toBeVisible();
  await expect(student.getByRole('button', { name: /complete|reviewed/i })).toHaveCount(0);
  await student.getByRole('tab', { name: 'Lesson' }).click();

  // Every slide renders with its diagram, and students follow the teacher.
  const walk = async (name: string) => {
    const slides = teacher.getByRole('navigation', { name: 'Slides' }).getByRole('button');
    const total = await slides.count();
    for (let i = 0; i < total; i++) {
      await slides.nth(i).click();
      const images = teacher.locator('.prose-doc img');
      for (let k = 0; k < await images.count(); k++) {
        await expect.poll(() => images.nth(k).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
      }
      await shot(teacher, `${name}-slide-${i + 1}`);
    }
    return total;
  };
  expect(await walk('05-classes')).toBeGreaterThanOrEqual(7);
  const slides = teacher.getByRole('navigation', { name: 'Slides' }).getByRole('button');
  await slides.nth(1).click();
  await expect(student.getByRole('heading', { name: 'Fields and methods' })).toBeVisible();
  const row = (id: string) => watch.getByRole('row').filter({ hasText: id });
  await expect(row('CSEA01')).toContainText('Slide 2. Anatomy of a class');
  await shot(student, '06-student-live-slide');

  // The teacher opens the assignment; each student gets their own paper.
  await watch.getByRole('button', { name: 'Open assignment for students' }).click();
  await expect(student.getByRole('navigation', { name: 'Questions' })).toBeVisible();
  await expect(phone.getByRole('navigation', { name: 'Questions' })).toBeVisible();
  const paperOf = (page: Page) => page.locator('fieldset').allTextContents();
  const first = await paperOf(student);
  expect(first).toHaveLength(5);
  expect(first).not.toEqual(await paperOf(phone));

  // The teacher sees which question each student is on.
  await student.getByRole('button', { name: 'Go to question 3' }).click();
  await expect(row('CSEA01')).toContainText('Question 3 of 5');
  await expect(row('CSEA02')).toContainText('Question 1 of 5');

  const answerVisible = async (page: Page) => {
    const field = page.locator('fieldset:visible');
    const text = field.locator('input.input');
    if (await text.count()) await text.fill('1');
    else await field.locator('input[type=radio], input[type=checkbox]').first().check();
  };
  for (let n = 1; n <= 5; n++) {
    await student.getByRole('button', { name: new RegExp(`^Go to question ${n}`) }).click();
    await answerVisible(student);
  }
  await expect(student.getByText('5 of 5 answered · saved')).toBeVisible();
  await expect(row('CSEA01').getByTitle('Question 5: answered, viewing now')).toBeVisible();
  await shot(student, '07-student-assignment');
  await shot(watch, '08-teacher-observe');

  // Locking hides the questions; unlocking brings them back with answers intact.
  await watch.getByRole('button', { name: 'Lock', exact: true }).click();
  await expect(phone.getByText('Your teacher has locked the assignment.')).toBeVisible();
  await expect(phone.locator('fieldset')).toHaveCount(0);
  await watch.getByRole('button', { name: 'Unlock' }).click();
  await phone.getByRole('tab', { name: /Class assignment/ }).click();
  await expect(phone.getByRole('navigation', { name: 'Questions' })).toBeVisible();

  await student.getByRole('button', { name: 'Submit answers' }).click();
  await expect(row('CSEA01')).toContainText('Submitted');

  await setHidden(phone, true);
  await expect(row('CSEA02')).toContainText('Away');
  await setHidden(phone, false);
  await expect(row('CSEA02')).not.toContainText('Away');

  // Offline answers are kept and sent on reconnect.
  await phone.context().setOffline(true);
  await expect(phone.getByText('You are offline.')).toBeVisible();
  await answerVisible(phone);
  await phone.context().setOffline(false);
  await expect(row('CSEA02').getByTitle(/^Question 1: answered/)).toBeVisible();
  await shot(phone, '09-phone-assignment');

  await watch.getByRole('button', { name: 'Close and grade' }).click();
  await expect(student.getByText(/^Score /)).toBeVisible();
  await watch.getByRole('tab', { name: 'Question results' }).click();
  await expect(watch.getByRole('alert')).toHaveCount(0);

  // Only the teacher completes a module; then the class moves to polymorphism.
  await teacher.getByRole('button', { name: 'Mark module complete' }).click();
  await expect(teacher.getByText('Completed for CSE-A')).toBeVisible();
  await teacher.getByRole('button', { name: 'Next module' }).click();
  await expect(teacher.getByRole('heading', { name: 'Polymorphism' }).first()).toBeVisible();
  await expect(student.getByRole('heading', { name: 'Polymorphism' }).first()).toBeVisible();
  expect(await walk('10-poly')).toBeGreaterThanOrEqual(7);

  await admin.getByRole('link', { name: 'College overview' }).click();
  await expect(admin.getByRole('row').filter({ hasText: 'Polymorphism' })).toContainText('Prof. Ananya Rao');

  // The other section has its own, untouched progress.
  const second = await signIn(browser, 'teacher2@demo.example.com');
  await expect(second.getByRole('article', { name: 'Classes and Objects' })).toContainText('Pending');
  await teacher.getByRole('link', { name: 'Modules' }).first().click();
  await expect(teacher.getByRole('article', { name: 'Classes and Objects' })).toContainText('Completed');
  await student.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Lessons' }).click();
  await expect(student.locator('a[href^="/student/modules/"]').filter({ hasText: 'Classes and Objects' })).toContainText('Completed in class');
  await shot(student, '11-student-lessons-after');

  // Code runs in a sandbox that cannot reach the session, and endless loops are stopped.
  await student.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Coding practice' }).click();
  await student.getByRole('link', { name: 'FizzBuzz' }).click();
  const code = async (source: string) => {
    await student.locator('.cm-content').click();
    await student.keyboard.press('Control+A');
    await student.keyboard.press('Delete');
    await student.keyboard.insertText(source);
  };
  await code("for i in range(1, int(input()) + 1):\n    print('Fizz' * (i % 3 == 0) + 'Buzz' * (i % 5 == 0) or i)");
  await student.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(student.getByText(/2 of 2 tests passed/)).toBeVisible({ timeout: 90_000 });
  await student.getByLabel('Language', { exact: true }).selectOption('javascript');
  await code('while (true) {}');
  await student.getByRole('button', { name: 'Run examples' }).click();
  await expect(student.getByText('Time limit exceeded').first()).toBeVisible({ timeout: 40_000 });
  await code('console.log(typeof localStorage, typeof fetch, typeof document)');
  await student.getByRole('button', { name: 'Run examples' }).click();
  await expect(student.getByText('undefined undefined undefined').first()).toBeVisible();

  // Remaining screens render without errors.
  const visit = async (page: Page, link: string, heading: string | RegExp, name: string) => {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: link }).click();
    await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Loading' })).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await shot(page, name);
  };
  await visit(teacher, 'Analytics', 'Analytics', '12-teacher-analytics');
  await visit(teacher, 'Session history', 'Session history', '13-teacher-sessions');
  await visit(student, 'Placement prep', 'Placement preparation', '14-placement');
  await student.getByRole('button', { name: 'Practise 5 questions' }).first().click();
  await expect(student.getByRole('group', { name: 'Question 5' })).toBeVisible();
  for (const link of ['Curriculum', 'Question banks', 'Coding problems', 'Placement tracks', 'Audit log']) {
    await visit(admin, link, link, `15-admin-${link.replace(/ /g, '-')}`);
  }

  await student.goto('/admin');
  await expect(student.getByRole('heading', { name: 'Not permitted' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('administrator edits records and authors a question', async ({ browser }) => {
  const admin = await signIn(browser, 'admin@demo.example.com');
  await admin.getByRole('link', { name: 'Students' }).click();
  await admin.getByLabel('Search students').fill('CSEB05');
  await expect(admin.getByRole('row')).toHaveCount(2);
  await admin.getByRole('button', { name: 'Edit' }).click();
  await admin.getByLabel('Full name').fill('Renamed Student');
  await admin.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(admin.getByRole('row').filter({ hasText: 'Renamed Student' })).toBeVisible();
  await admin.getByRole('button', { name: 'Deactivate' }).click();
  await expect(admin.getByRole('row').filter({ hasText: 'Inactive' })).toBeVisible();

  await admin.getByRole('link', { name: 'Question banks' }).click();
  await admin.getByLabel(/^Subject/).selectOption({ label: 'CS302 Object Oriented Programming in Java' });
  await admin.getByLabel(/^Unit/).selectOption({ label: '1. Core concepts' });
  await admin.getByLabel(/^Module/).selectOption({ label: '2. Polymorphism' });
  const questions = admin.locator('section').filter({ has: admin.getByRole('heading', { name: /^Questions in/ }) });
  await questions.getByRole('button', { name: 'Add' }).click();
  await admin.getByLabel(/^Type/).selectOption('mcq');
  await admin.getByLabel(/^Difficulty/).selectOption('hard');
  await admin.getByLabel('Topic').fill('Authored in test');
  await admin.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await questions.getByRole('row').filter({ hasText: 'Authored in test' }).getByRole('button', { name: 'Variants' }).click();
  await admin.getByRole('button', { name: 'Add variant' }).click();
  await admin.getByLabel('Question text').fill('Which structure serves requests in arrival order?');
  await admin.getByLabel('Options, one per line').fill('Stack\nQueue');
  await admin.getByLabel('Number of the correct option').fill('2');
  await admin.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(admin.getByText('Which structure serves requests in arrival order?')).toBeVisible();

  await admin.getByRole('link', { name: 'Curriculum' }).click();
  await expect(admin.getByRole('heading', { name: 'Curriculum' })).toBeVisible();
  await admin.getByLabel(/^Subject/).selectOption({ label: 'CS302 Object Oriented Programming in Java' });
  const units = admin.locator('section').filter({ has: admin.getByRole('heading', { name: 'Units' }) });
  await units.getByRole('button', { name: 'Add' }).click();
  await admin.getByLabel('Order').fill('2');
  await admin.getByLabel('Title').fill('Interfaces');
  await admin.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(units.getByRole('cell', { name: 'Interfaces' })).toBeVisible();
  await expect(admin.getByRole('alert')).toHaveCount(0);
  expect(problems).toEqual([]);
});

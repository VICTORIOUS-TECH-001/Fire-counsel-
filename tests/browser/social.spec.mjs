import { test, expect, expectNoHorizontalOverflow, stubAuth, student, admin, json } from './fixtures.mjs';
import { demoCommunity } from '../../social-demo.mjs';

function socialData() {
  const demo = demoCommunity();
  return { ...demo, meId: student.uid, me: { id: student.uid, username: 'synthetic_student', displayName: student.displayName, avatarUrl: '', institution: 'University of Lagos', headline: 'Law student', hue: 24, role: 'student', isDemo: false }, profiles: [...demo.profiles, { id: student.uid, username: 'synthetic_student', displayName: student.displayName, institution: 'University of Lagos', headline: 'Law student', hue: 24, role: 'student', isDemo: false }], follows: [], bookmarks: [], conversations: [], messages: [], notifications: [] };
}

test('public social renders the dark orange reference and works on mobile without sign-in', async ({ page }) => {
  await stubAuth(page);
  await page.goto('/social.html');
  await expect(page.getByRole('heading', { name: 'Home feed.' })).toBeVisible();
  await expect(page.locator('.fc-welcome')).toContainText('Fire Counsel Social');
  await expect(page.locator('.fc-post')).toHaveCount(4);
  await expect(page.locator('.fc-notification-card')).toContainText('All (68)');
  await expect(page.locator('.fc-post-media').first()).toHaveJSProperty('complete', true);
  await expect.poll(() => page.locator('.fc-post-media').first().evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator('.fc-main')).not.toContainText('Learn in public. Argue well. Grow together.');
  await page.screenshot({ path: 'test-results/social-desktop.png', fullPage: true });
  await page.getByRole('button', { name: 'Articles', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Articles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Continue reading' }).click();
  await expect(page.getByRole('dialog')).toContainText('The future of legal research is collaborative');
  await expect(page.getByRole('dialog')).toContainText('References & authorities');
  await page.getByRole('button', { name: 'AI TLDR summary' }).click();
  await expect(page.locator('.fc-reader-summary')).toBeVisible();
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.fc-bottom')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await page.getByRole('button', { name: 'Get Started', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Connect · Learn · Share · Grow');
  await expect(page.getByRole('dialog').locator('.fc-welcome-art img')).toHaveJSProperty('complete', true);
  await page.getByRole('button', { name: 'Explore the public feed' }).click();
  await expect(page.getByRole('heading', { name: 'Home feed.' })).toBeVisible();
  await page.screenshot({ path: 'test-results/social-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Explore people.' })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search students' }).fill('Chioma');
  await expect(page.locator('.fc-explore')).toContainText('Chioma Okafor');
});

test('a student publishes an article immediately, can save a draft and can chat', async ({ page }) => {
  await stubAuth(page, { user: student });
  const data = socialData();
  data.comments.push({ id: 'article-comment', postId: 'demo-article-research', authorId: 'demo-victor', authorName: 'Victor Adewale', body: 'A useful reminder to compare authorities.', reactionsByUser: {}, likes: [], likeCount: 0, createdAt: new Date().toISOString() });
  let published = null;
  let message = null;
  let reply = null;
  await page.route('**/api/v1/social/**', async (route) => {
    const req = route.request(); const path = new URL(req.url()).pathname;
    if (path.endsWith('/public')) return json(route, { data });
    if (path.endsWith('/bootstrap')) return json(route, { data });
    if (path.endsWith('/posts') && req.method() === 'POST') {
      published = req.postDataJSON();
      const post = { id: `post-${data.posts.length}`, authorId: student.uid, authorName: student.displayName, authorUsername: 'synthetic_student', ...published, reactionsByUser: {}, repostUserIds: [], views: 0, createdAt: new Date().toISOString() };
      data.posts.unshift(post);
      return json(route, { data: post }, 201);
    }
    if (path.endsWith('/comments') && req.method() === 'POST') {
      reply = req.postDataJSON();
      const comment = { id: 'article-reply', postId: 'demo-article-research', authorId: student.uid, authorName: student.displayName, ...reply, reactionsByUser: {}, likes: [], likeCount: 0, createdAt: new Date().toISOString() };
      data.comments.push(comment);
      return json(route, { data: comment }, 201);
    }
    if (path.endsWith('/conversations') && req.method() === 'POST') {
      const conversation = { id: 'conversation-test', participantIds: [student.uid, 'demo-chioma'], updatedAt: new Date().toISOString() };
      data.conversations = [conversation];
      return json(route, { data: conversation }, 201);
    }
    if (path.endsWith('/messages') && req.method() === 'POST') {
      message = req.postDataJSON();
      data.messages.push({ id: 'message-test', conversationId: 'conversation-test', senderId: student.uid, body: message.body, readBy: [student.uid], createdAt: new Date().toISOString() });
      return json(route, { data: data.messages.at(-1) }, 201);
    }
    return json(route, { data: {} });
  });
  await page.goto('/social.html');
  await expect(page.locator('.fc-account .fc-avatar')).toBeVisible();
  await page.getByRole('button', { name: 'Articles', exact: true }).click();
  await page.getByRole('button', { name: 'Continue reading' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reply', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('textbox', { name: 'Write a comment' })).toBeFocused();
  await page.getByRole('dialog').getByRole('textbox', { name: 'Write a comment' }).fill('I agree; compare the original judgment.');
  await page.getByRole('dialog').getByRole('button', { name: 'Send comment' }).click();
  await expect.poll(() => reply?.parentId).toBe('article-comment');
  await expect(page.getByRole('dialog')).toContainText('I agree; compare the original judgment.');
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByRole('button', { name: 'Write article', exact: true }).click();
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Public legal writing');
  await page.getByRole('textbox', { name: 'Article body' }).fill('A clear argument starts with a verified authority.');
  await page.getByRole('button', { name: 'Publish article' }).click();
  await expect.poll(() => published?.title).toBe('Public legal writing');
  expect(published.status).toBe('published');
  expect(published.audience).toBe('public');
  await expect(page.locator('.fc-main')).toContainText('Public legal writing');
  await page.getByRole('button', { name: 'Write article', exact: true }).click();
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Private working draft');
  await page.getByRole('textbox', { name: 'Article body' }).fill('Still working on this argument.');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect.poll(() => published?.title).toBe('Private working draft');
  expect(published.status).toBe('draft');
  await expect(page.locator('.fc-main')).toContainText('Private working draft');
  await page.locator('.fc-side-nav').getByRole('button', { name: 'Explore people', exact: true }).click();
  await page.locator('.fc-explore .fc-person-open').filter({ hasText: 'Chioma Okafor' }).click();
  await page.getByRole('button', { name: 'Message', exact: true }).click();
  await page.getByRole('textbox', { name: 'Write a message' }).fill('Ready to compare notes?');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect.poll(() => message?.body).toBe('Ready to compare notes?');
  await expect(page.locator('.fc-chat')).toContainText('Ready to compare notes?');
});

test('SMAS does not expose management data to signed-out or non-admin users', async ({ page }) => {
  await stubAuth(page);
  let overview = 0;
  await page.route('**/api/v1/**', async (route) => {
    if (new URL(route.request().url()).pathname === '/api/v1/social/admin/overview') overview++;
    return json(route, { error: 'Administrator permission required.' }, 403);
  });
  await page.goto('/smas.html');
  await expect(page.getByText('SIGN IN AS ADMIN', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in as administrator' })).toBeVisible();
  expect(overview).toBe(0);
  await page.evaluate((user) => window.__auth.setUser(user), student);
  await expect(page.getByText('ACCESS DENIED', { exact: true })).toBeVisible();
  await expect(page.getByText('This account is not a verified Fire Counsel administrator.')).toBeVisible();
  expect(overview).toBe(0);
});

test('SMAS is linked from Admin Studio, is server-protected and lets admins remove demo accounts', async ({ page }) => {
  const html = await (await page.request.get('/admin.html')).text();
  expect(html).toContain('id="smas-suite-link" href="./smas.html"');
  await stubAuth(page, { user: admin });
  let deleted = false;
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/admin/me') return json(route, { user: { uid: admin.uid, role: 'admin' } });
    if (path === '/api/v1/social/admin/demo-people' && route.request().method() === 'DELETE') { deleted = true; return json(route, { data: { deleted: 2 } }); }
    if (path === '/api/v1/social/admin/overview') return json(route, { data: { settings: {}, counts: { profiles: 3, demoProfiles: deleted ? 0 : 2, posts: 1, openReports: 0 }, profiles: [{ id: 'student-1', displayName: 'Real Student', username: 'real', isDemo: false }, ...(deleted ? [] : [{ id: 'demo-one', displayName: 'Demo One', username: 'demo1', isDemo: true }, { id: 'demo-two', displayName: 'Demo Two', username: 'demo2', isDemo: true }])], posts: [], circles: [], reports: [], auditLogs: [] } });
    return json(route, { data: {} });
  });
  await page.goto('/smas.html');
  await expect(page.getByText('VERIFIED ADMIN', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Community overview.' })).toBeVisible();
  await page.getByRole('button', { name: 'People & demos' }).click();
  await expect(page.locator('.smas-row')).toHaveCount(3);
  await expect(page.locator('.smas-row').filter({ hasText: 'Demo One' })).toContainText('Demo');
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Delete all demo accounts' }).click();
  await expect.poll(() => deleted).toBe(true);
  await expect(page.locator('.smas-row')).toHaveCount(1);
  await expect(page.locator('.smas-row')).toContainText('Real Student');
  await page.screenshot({ path: 'test-results/smas-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoHorizontalOverflow(page);
});

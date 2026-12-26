// Public, explicitly fictional Fire Counsel Social demo community. Real student
// accounts are never created here. The server seeds this once; an admin can
// delete it permanently. The browser also uses it when the API is unavailable.
const asset = (name) => `/assets/images/social/${name}.png`;
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();

const people = [
  ['mmaka', 'MMAKA HILLARY', 'mmaka_hillary', 'University of Nigeria, Nsukka', '400 Level', 'Law student · Moot advocate · UNN', true],
  ['unn-law', 'Unn_Law', 'unn_law', 'University of Nigeria, Nsukka', '300 Level', 'Law, learning and life at UNN.'],
  ['lawhub', 'LawHub', 'lawhub', 'University of Lagos', '400 Level', 'Making the law easier to understand.'],
  ['victor', 'Victor Adewale', 'victoradewale', 'University of Nigeria, Nsukka', '300 Level', 'Legal tech, writing and better study tools.'],
  ['chioma', 'Chioma Okafor', 'chiomaokafor', 'University of Nigeria, Nsukka', '400 Level', 'Constitutional law · Moot oralist · UNN'],
  ['law-genius', 'Law_Genius', 'law_genius', 'University of Nigeria, Nsukka', '300 Level', 'Contract law made easy.'],
  ['jenny', 'Jenny Wilson', 'jennywilson', 'University of Lagos', '200 Level', 'Learning out loud, one case at a time.'],
  ['cody', 'Cody', 'cody', 'University of Ibadan', '400 Level', 'Always up for a good legal debate.'],
  ['carla', 'Carla Fisher', 'carlafisher', 'University of Benin', '300 Level', 'Legal writing and student advocacy.'],
  ['kelechi', 'Kelechi Don', 'kelechidon', 'University of Nigeria, Nsukka', '500 Level', 'Justice, knowledge and impact.'],
  ['annette', 'Annette_frisach', 'annette_frisach', 'Lagos State University', '200 Level', 'A little more curious every day.'],
  ['lily', 'Lily', 'lily', 'University of Calabar', '300 Level', 'Law student and lifelong learner.'],
  ['robert', 'Robert Fox', 'robertfox', 'Obafemi Awolowo University', '400 Level', 'Evidence and courtroom craft.'],
  ['kristin', 'Kristin Watson', 'kristinwatson', 'Ahmadu Bello University', '500 Level', 'Keep it up. Keep learning.']
];

export function demoProfiles() {
  return people.map(([key, displayName, username, institution, academicLevel, headline, verified], index) => ({
    id: `demo-${key}`, username, displayName, headline, bio: headline, institution, academicLevel,
    avatarUrl: asset(key), hue: [24, 210, 45, 190, 325, 210, 330, 200, 280, 160, 210, 45, 25, 195][index],
    role: 'student', isDemo: true, isPseudo: true, verified: Boolean(verified), isOnline: [0, 3, 4, 6].includes(index),
    faculty: 'Faculty of Law', roleLabel: 'Law Student', interests: ['Law', 'Legal writing'], skills: [], achievements: [], website: '',
    privacy: { profileVisibility: 'public', showInstitution: true, showOnlineStatus: true, allowMessagesFrom: 'everyone' },
    createdAt: ago(60 * 24 * 30), updatedAt: ago(60 * 24 * 30)
  }));
}

const commentTexts = [
  'Great post! Thank you for the reminder.', 'This is exactly what I needed today.', 'Keep pushing! We are in this together.',
  'A very important point for every law student.', 'Well said! The calling is bigger than the profession.', 'I really appreciate this perspective.',
  'Learning in public makes all the difference.', 'Justice starts with the way we show up every day.'
];

export function demoComments() {
  return Array.from({ length: 48 }, (_, index) => ({
    id: `demo-comment-${index + 1}`, postId: 'demo-post-mmaka', authorId: `demo-${people[(index + 6) % people.length][0]}`,
    authorName: people[(index + 6) % people.length][1], body: commentTexts[index % commentTexts.length],
    reactionsByUser: {}, likes: [], likeCount: 0, createdAt: ago(100 - index), isDemo: true
  }));
}

export function demoPosts() {
  const reactions = Object.fromEntries(Array.from({ length: 245 }, (_, index) => [`demo-reaction-${index + 1}`, 'like']));
  const reposts = Array.from({ length: 22 }, (_, index) => `demo-repost-${index + 1}`);
  const base = { mediaUrls: [], tags: [], category: 'General', audience: 'public', status: 'published', reactionsByUser: {}, repostUserIds: [], views: 0, isDemo: true };
  return [
    { ...base, id: 'demo-post-mmaka', authorId: 'demo-mmaka', authorName: 'MMAKA HILLARY', authorUsername: 'mmaka_hillary', authorRole: 'student', type: 'post', title: '',
      body: 'Law is not just a profession,\nit is a calling. Keep pushing! 💪🏽', institution: 'UNN', mediaUrls: [asset('justice-campus')],
      tags: ['LawStudent', 'KeepPushing'], category: 'Student life', reactionsByUser: reactions, repostUserIds: reposts, likes: Object.keys(reactions), likeCount: 245, commentCount: 48, views: 1204, createdAt: ago(120), updatedAt: ago(120) },
    { ...base, id: 'demo-post-lawgenius', authorId: 'demo-law-genius', authorName: 'Law_Genius', authorUsername: 'law_genius', authorRole: 'student', type: 'post', title: '',
      body: 'Contract Law made easy! 📚\nWhat is one case you always use to remember offer and acceptance?', institution: 'UNN', tags: ['ContractLaw', 'StudyTogether'], category: 'Contract Law',
      reactionsByUser: { 'demo-chioma': 'like', 'demo-victor': 'insightful', 'demo-mmaka': 'like' }, likes: ['demo-chioma', 'demo-victor', 'demo-mmaka'], likeCount: 3, commentCount: 0, views: 83, createdAt: ago(180), updatedAt: ago(180) },
    { ...base, id: 'demo-article-research', authorId: 'demo-chioma', authorName: 'Chioma Okafor', authorUsername: 'chiomaokafor', authorRole: 'student', type: 'article',
      title: 'The future of legal research is collaborative', subtitle: 'Why sharing what we learn makes every law student better.',
      body: 'For a long time, legal research felt like a solitary exercise: one student, one library, and a stack of authorities. But the best legal reasoning is rarely built alone.\n\n## Start with the authority\nA good argument starts with a verified primary source. Read the judgment, check the headnote against the reasoning, and write down the exact point of law. Sharing that process helps someone else learn how to think, not just what to memorise.\n\n## Learn across campuses\nA student in Nsukka may approach a problem differently from a student in Lagos or Zaria. When we compare our reasoning in public, we spot assumptions and learn to defend our conclusions with clarity.\n\n## Make it a habit\nPublish one short case brief this week. Cite the authority, invite a thoughtful critique and return the favour. The student who explains a doctrine usually understands it best.',
      coverImage: '/assets/images/law-bg-dark.jpg', references: '1999 Constitution of the Federal Republic of Nigeria; Carlill v Carbolic Smoke Ball Co [1893] 1 QB 256.',
      tags: ['LegalResearch', 'NigeriaLaw', 'StudyTogether'], category: 'Legal research', reactionsByUser: { 'demo-victor': 'like', 'demo-mmaka': 'like' }, likes: ['demo-victor', 'demo-mmaka'], likeCount: 2, commentCount: 0, views: 342, createdAt: ago(300), updatedAt: ago(300) },
    { ...base, id: 'demo-post-victor', authorId: 'demo-victor', authorName: 'Victor Adewale', authorUsername: 'victoradewale', authorRole: 'student', type: 'question', title: 'What helps you remember a difficult case?',
      body: 'I am building a better study routine this semester. Do you prefer IRAC, flashcards, or explaining the case to a friend? Share what works for you. #StudyTogether', tags: ['StudyTogether', 'LegalResearch'], category: 'Study tips',
      reactionsByUser: { 'demo-chioma': 'like' }, likes: ['demo-chioma'], likeCount: 1, commentCount: 0, views: 67, createdAt: ago(400), updatedAt: ago(400) },
    { ...base, id: 'demo-reel-justice', authorId: 'demo-victor', authorName: 'Victor Adewale', authorUsername: 'victoradewale', authorRole: 'student', type: 'reel', title: 'A moment for justice',
      body: 'One minute to pause, reflect and remember why we study law. #LawStudent #KeepLearning', tags: ['LawStudent', 'KeepLearning'], category: 'Student life',
      videoUrl: 'https://pub-8f421f9b11d64c18bb8a952d99a77e62.r2.dev/hipage%20(1).mp4', videoPoster: asset('justice-campus'), views: 156, createdAt: ago(450), updatedAt: ago(450) }
  ];
}

export function demoStories() {
  return ['unn-law', 'lawhub', 'victor', 'chioma'].map((key, index) => ({ id: `demo-story-${key}`, authorId: `demo-${key}`, caption: ['A new week to learn, grow and argue well. ⚖️', 'A little legal knowledge goes a long way.', 'What are you studying this week?', 'Keep going. Your future self will thank you.'][index], hue: 24 + index * 15, viewedBy: [], createdAt: ago(25 + index * 15), expiresAt: new Date(Date.now() + 20 * 3_600_000).toISOString(), isDemo: true }));
}

export function demoNotifications() {
  const list = [
    ['jenny', 'reaction', 'liked your post', 2], ['cody', 'comment', 'commented: “Great post!”', 5], ['carla', 'follow', 'started following you', 8],
    ['kelechi', 'reaction', 'liked your post', 60], ['annette', 'comment', 'commented: “Well said!”', 120], ['lily', 'follow', 'followed you', 1440],
    ['robert', 'reaction', 'liked your post', 1445], ['kristin', 'comment', 'commented: “Keep it up!”', 1450]
  ];
  return Array.from({ length: 68 }, (_, index) => {
    const [key, type, action, minutes] = list[index % list.length];
    const person = people.find((p) => p[0] === key);
    return { id: `demo-notification-${index + 1}`, userId: 'demo-preview', actorId: `demo-${key}`, actorName: person[1], type, targetId: 'demo-post-mmaka', summary: `${person[1]} ${action}`, read: index >= 2, createdAt: ago(minutes + Math.floor(index / list.length) * 1440), isDemo: true };
  });
}

export function demoCommunity() {
  return { profiles: demoProfiles(), posts: demoPosts(), comments: demoComments(), stories: demoStories(), notifications: demoNotifications(), groups: [], announcements: [], demoMode: true };
}

export function isDemoId(id) { return /^(demo|pseudo)-/i.test(String(id || '')); }

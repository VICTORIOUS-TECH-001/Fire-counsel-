// The seeded "great world" for a fresh Fire Counsel Social database.
// Every profile here is a PSEUDO user (`isPseudo: true`, id `pseudo-*`): demo
// students who make the network feel alive on day one. An admin deletes them
// (and their content) from the Social Admin page (admin.html) — the server
// cascades the deletion and records it in the audit log.
//
// Swap the ids/names for your own demo community; never seed real students.
import type { SocialProfile, SocialState } from './socialTypes.ts';

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const daysAhead = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();

function pseudo(partial: Partial<SocialProfile> & Pick<SocialProfile, 'id' | 'username' | 'displayName'>): SocialProfile {
  return {
    headline: '',
    bio: '',
    hue: 24,
    institution: '',
    faculty: 'Faculty of Law',
    academicLevel: '300 Level',
    roleLabel: 'Law Student',
    skills: [],
    interests: [],
    achievements: [],
    website: '',
    verified: false,
    isPseudo: true,
    role: 'member',
    isOnline: false,
    privacy: { profileVisibility: 'public', showInstitution: true, showOnlineStatus: true, allowMessagesFrom: 'everyone' },
    createdAt: hoursAgo(24 * 60),
    ...partial,
  };
}

export const PSEUDO_USERS: SocialProfile[] = [
  pseudo({
    id: 'pseudo-chioma', username: 'chiomaokafor', displayName: 'Chioma Okafor', hue: 18,
    headline: 'Constitutional & Contract scholar · Moot oralist · UNN',
    bio: 'Constitutional & Contract Law scholar at UNN. Exploring comparative African jurisprudence, moot advocacy, and open legal education.',
    institution: 'University of Nigeria, Nsukka', academicLevel: '400 Level', roleLabel: 'Law Student & Moot Oralist',
    skills: ['Constitutional Law', 'Legal Research', 'Moot Advocacy', 'Contract Drafting'],
    interests: ['Comparative jurisprudence', 'Fundamental rights', 'Legal education'],
    achievements: ['UNN Moot Society — Best Oralist 2025', 'Dean’s List, 2024/25'],
    verified: true, isOnline: true,
  }),
  pseudo({
    id: 'pseudo-victor', username: 'victoradewale', displayName: 'Victor Adewale', hue: 210,
    headline: 'Legal Tech Lead & Student · Building cross-university study tools',
    bio: 'Law Student, UNN, 300 Level — Justice, Knowledge, Impact. Building cross-university study tools and legal technology.',
    institution: 'University of Nigeria, Nsukka', roleLabel: 'Legal Tech Lead & Student',
    skills: ['Legal Tech', 'Corporate Governance', 'Academic Writing', 'Jurisprudence'],
    interests: ['AI governance', 'Open research', 'Fintech'],
    achievements: ['Founder, Cross-Campus Study Sprint'],
    verified: true, isOnline: true,
  }),
  pseudo({
    id: 'pseudo-elena', username: 'elenavance', displayName: 'Dr. Elena Vance', hue: 265,
    headline: 'Postdoctoral Fellow · Comparative Constitutionalism & AI Governance',
    bio: 'Postdoctoral Fellow in Comparative Constitutionalism & AI Governance at Oxford. Mentoring cross-border student research.',
    institution: 'University of Oxford', faculty: 'Faculty of Law & Ethics', academicLevel: 'Postdoctoral Fellow', roleLabel: 'Researcher & Lecturer',
    skills: ['Comparative Law', 'AI Governance', 'Peer Review'],
    interests: ['Due process', 'Automated decision-making'], verified: true,
  }),
  pseudo({
    id: 'pseudo-emmanuel', username: 'emmanuelokeke', displayName: 'Emmanuel Okeke', hue: 150,
    headline: 'Final-year LL.B · Criminal justice reform · UI',
    bio: 'Final-year LL.B candidate at University of Ibadan. Interested in criminal justice reform and appellate advocacy.',
    institution: 'University of Ibadan', academicLevel: '500 Level', roleLabel: 'Student Researcher',
    skills: ['Criminal Procedure', 'Evidence', 'Oral Advocacy'], interests: ['Criminal justice', 'Appellate practice'],
  }),
  pseudo({
    id: 'pseudo-precious', username: 'preciousdaniels', displayName: 'Precious Daniels', hue: 330,
    headline: 'Commercial Law & IP · UNILAG · Creator contracts & fintech policy',
    bio: 'Commercial Law & IP enthusiast at UNILAG. Passionate about creator contracts, trademark enforcement, and fintech policy.',
    institution: 'University of Lagos', roleLabel: 'Student & IP Analyst',
    skills: ['Intellectual Property', 'Contract Law', 'Fintech Regulation'], interests: ['Creator economy', 'Trademarks'],
    achievements: ['UNILAG IP Clinic volunteer'], isOnline: true,
  }),
  pseudo({
    id: 'pseudo-amina', username: 'aminayusuf', displayName: 'Amina Yusuf', hue: 190,
    headline: 'CS & Legal Informatics · ABU · Statute indexing & NLP',
    bio: 'Computer Science & Legal Informatics undergraduate at ABU Zaria. Bridging natural language processing with statute indexing.',
    institution: 'Ahmadu Bello University', faculty: 'Faculty of Computing', roleLabel: 'Software & Data Scholar',
    skills: ['Python', 'Information Retrieval', 'Data Ethics'], interests: ['Legal search', 'NLP for statutes'],
  }),
  pseudo({
    id: 'pseudo-kingsley', username: 'kingsleychinedu', displayName: 'Kingsley Chinedu', hue: 45,
    headline: 'Public Administration · YabaTech · Local governance & compliance',
    bio: 'Public Administration student at Yaba College of Technology. Studying local governance, regulatory compliance, and civic institutions.',
    institution: 'Yaba College of Technology', faculty: 'School of Management & Business Studies', academicLevel: 'HND II', roleLabel: 'Public Policy Student',
    skills: ['Administrative Law', 'Policy Writing', 'Compliance'], interests: ['Local governance'],
  }),
  pseudo({
    id: 'pseudo-tunde', username: 'tundebello', displayName: 'Tunde Bello', hue: 95,
    headline: 'Evidence & Advocacy · UNILORIN · Moot coach',
    bio: 'Final-year student coaching junior mooters on evidence and courtroom craft. I turn past questions into drills.',
    institution: 'University of Ilorin', academicLevel: '500 Level', roleLabel: 'Moot Coach & Student',
    skills: ['Law of Evidence', 'Cross-examination', 'Public Speaking'], interests: ['Advocacy training'],
    verified: true,
  }),
];

export function createSocialSeed(): SocialState {
  return {
    users: structuredClone(PSEUDO_USERS),
    posts: [
      {
        id: 'post-article-1', authorId: 'pseudo-victor', type: 'article',
        title: 'The Future of Cross-University Legal Research in Africa',
        subtitle: 'Why open citation networks and shared study communities accelerate scholarship across institutions',
        body: `For decades, law faculties and polytechnics operated largely inside isolated campus silos — each duplicating case summaries, moot briefs, and seminar debates. When students at UNN, UNILAG, UI, ABU and researchers elsewhere collaborate on shared statutory analyses, everyone's standard of reasoning rises.\n\n## Three shifts that make this durable\n\n1. **Open, peer-reviewed case briefs** linked directly to primary authorities — so a brief written in Nsukka can be checked in Zaria in minutes.\n2. **Cross-institution reading groups** that pair foundational undergraduates with postgraduate researchers.\n3. **Honest verification of academic roles** without excluding independent learners or non-law disciplines.\n\n## What this means for you, this semester\n\nStart small: publish one clean case brief this week, cite the primary authority, and invite a student from another university to critique it. Scholarship compounds when it is shared. The student who teaches a doctrine usually masters it — that is the quiet engine behind every strong moot team.\n\n## A closing challenge\n\nPick one doctrine you think you know. Write the IRAC answer, post it, and let the community stress-test it. You will learn more from one sharp comment than from re-reading the same notes twice.`,
        coverImage: '/src/assets/images/hero_law_library_1797122510121.jpg',
        mediaUrls: [], references: '1999 Constitution of the Federal Republic of Nigeria; Carlill v Carbolic Smoke Ball Co [1893] 1 QB 256; African Charter on Human and Peoples’ Rights.',
        tags: ['NigeriaLaw', 'LegalResearch', 'CrossUniversity'], category: 'Academic Research', audience: 'public',
        status: 'published', reactionsByUser: { 'pseudo-chioma': 'insightful', 'pseudo-elena': 'applaud', 'pseudo-amina': 'like', 'pseudo-kingsley': 'like' },
        repostUserIds: ['pseudo-chioma'], views: 842, aiAssisted: true,
        createdAt: hoursAgo(5), updatedAt: hoursAgo(5),
      },
      {
        id: 'post-1', authorId: 'pseudo-chioma', type: 'discussion',
        body: 'Constitutional Law is the living architecture of democratic accountability. Looking across recent appellate jurisprudence from Nigeria, Ghana and the UK, how can student moot courts sharpen our grasp of separation-of-powers boundaries before practice?',
        mediaUrls: ['/src/assets/images/reading_group_books_1797122510453.jpg'],
        tags: ['ConstitutionalLaw', 'MootCourt', 'LegalEducation'], category: 'Constitutional Law', audience: 'public',
        status: 'published', reactionsByUser: { 'pseudo-victor': 'insightful', 'pseudo-elena': 'like', 'pseudo-emmanuel': 'like', 'pseudo-precious': 'applaud' },
        repostUserIds: ['pseudo-victor', 'pseudo-emmanuel'], views: 517,
        createdAt: hoursAgo(2), updatedAt: hoursAgo(2),
      },
      {
        id: 'post-reel-1', authorId: 'pseudo-tunde', type: 'reel',
        title: '60-second Evidence drill',
        body: 'Burden vs standard of proof — the 60-second drill I run before every moot. Watch to the end for the trap most students fall into. #Evidence #MootCourt',
        videoPoster: '/src/assets/images/hero_law_library_1797122510121.jpg',
        mediaUrls: [], tags: ['Evidence', 'MootCourt', 'StudySkills'], category: 'Evidence', audience: 'public',
        status: 'published', reactionsByUser: { 'pseudo-emmanuel': 'applaud', 'pseudo-chioma': 'like', 'pseudo-precious': 'insightful' },
        repostUserIds: [], views: 1930,
        createdAt: hoursAgo(1), updatedAt: hoursAgo(1),
      },
      {
        id: 'post-reel-2', authorId: 'pseudo-precious', type: 'reel',
        title: 'Trademark in one minute',
        body: 'Your business name is not automatically your trademark. Here is the registration sanity-check in one minute. #IntellectualProperty',
        videoPoster: '/src/assets/images/reading_group_books_1797122510453.jpg',
        mediaUrls: [], tags: ['IntellectualProperty', 'ContractLaw'], category: 'Commercial Law', audience: 'public',
        status: 'published', reactionsByUser: { 'pseudo-victor': 'like', 'pseudo-amina': 'applaud' },
        repostUserIds: ['pseudo-victor'], views: 1104,
        createdAt: hoursAgo(3), updatedAt: hoursAgo(3),
      },
      {
        id: 'post-question-1', authorId: 'pseudo-elena', type: 'question',
        title: 'Should automated administrative scoring require a human appeal right?',
        body: 'Working with students from Computer Science and Law this semester: where should statutory due process draw the line between automated triage and binding decisions? Share citations or technical perspectives from your discipline.',
        mediaUrls: [], tags: ['AIGovernance', 'TechAndLaw', 'LegalResearch'], category: 'Legal Tech & AI', audience: 'public',
        status: 'published', reactionsByUser: { 'pseudo-amina': 'insightful', 'pseudo-victor': 'like' },
        repostUserIds: [], views: 388,
        createdAt: hoursAgo(9), updatedAt: hoursAgo(9),
      },
      {
        id: 'post-poll-1', authorId: 'pseudo-precious', type: 'poll',
        title: 'Weekend Study Sprint: which module should we break down cross-campus?',
        body: 'Vote below and drop your toughest problem questions in the comments — open to all universities and polytechnics!',
        mediaUrls: [], tags: ['LawStudents', 'StudyGroup'], category: 'Contract Law', audience: 'public',
        pollOptions: [
          { id: 'opt-1', text: 'Postal Rule & Electronic Acceptance', voterIds: ['pseudo-chioma', 'pseudo-victor'] },
          { id: 'opt-2', text: 'Consideration & Promissory Estoppel', voterIds: ['pseudo-emmanuel'] },
          { id: 'opt-3', text: 'Fundamental Rights Enforcement Procedure', voterIds: ['pseudo-kingsley'] },
        ],
        status: 'published', reactionsByUser: { 'pseudo-chioma': 'like', 'pseudo-kingsley': 'like' },
        repostUserIds: [], views: 269,
        createdAt: hoursAgo(14), updatedAt: hoursAgo(14),
      },
      {
        id: 'post-achievement-1', authorId: 'pseudo-emmanuel', type: 'achievement',
        title: 'UI chamber reaches the national moot semi-finals 🎉',
        body: 'Months of 6am drills paid off — our chamber reached the national semi-finals. Grateful to every cross-university judge who marked our practice rounds. Next stop: the final. #MootCourt',
        mediaUrls: [], tags: ['MootCourt', 'Advocacy'], category: 'Moot & Advocacy', audience: 'public',
        status: 'published', reactionsByUser: { 'pseudo-chioma': 'applaud', 'pseudo-tunde': 'applaud', 'pseudo-victor': 'like', 'pseudo-precious': 'applaud' },
        repostUserIds: [], views: 640,
        createdAt: hoursAgo(20), updatedAt: hoursAgo(20),
      },
      {
        id: 'post-2', authorId: 'pseudo-amina', type: 'post',
        body: 'Just uploaded our open statute-indexing schema notes for fellow Computer Science and Law students building legal search tools. Clean citations + transparent evaluation metrics make all the difference.',
        mediaUrls: [], tags: ['LegalTech', 'OpenResearch'], category: 'Legal Tech & AI', audience: 'group', groupId: 'grp-tech',
        status: 'published', reactionsByUser: { 'pseudo-victor': 'applaud', 'pseudo-elena': 'insightful' },
        repostUserIds: [], views: 201,
        createdAt: hoursAgo(26), updatedAt: hoursAgo(26),
      },
    ],
    comments: [
      { id: 'com-1', postId: 'post-1', authorId: 'pseudo-emmanuel', body: 'Moot courts bridge the gap between textbook doctrine and oral persuasion under pressure. Our UI chamber saw huge improvements once we introduced cross-university judging panels.', reactionsByUser: { 'pseudo-chioma': true, 'pseudo-victor': true }, createdAt: hoursAgo(1.5) },
      { id: 'com-2', postId: 'post-1', parentId: 'com-1', authorId: 'pseudo-chioma', body: 'Completely agree — external judges force much tighter authority citations.', reactionsByUser: { 'pseudo-emmanuel': true }, createdAt: hoursAgo(1) },
      { id: 'com-3', postId: 'post-question-1', authorId: 'pseudo-amina', body: 'From an ML perspective, any high-stakes administrative score without a human appeal path violates basic contestability and auditability standards.', reactionsByUser: { 'pseudo-elena': true }, createdAt: hoursAgo(7) },
      { id: 'com-4', postId: 'post-article-1', authorId: 'pseudo-tunde', body: 'The “publish one brief, invite critique” challenge is exactly what fixed our evidence drills. Sharing this with my moot team.', reactionsByUser: { 'pseudo-victor': true }, createdAt: hoursAgo(4) },
      { id: 'com-5', postId: 'post-reel-1', authorId: 'pseudo-emmanuel', body: 'That trap at the end got me in a practice round last month. Drilling this tonight.', reactionsByUser: {}, createdAt: hoursAgo(0.6) },
    ],
    follows: [
      { followerId: 'pseudo-victor', followingId: 'pseudo-chioma', createdAt: hoursAgo(400) },
      { followerId: 'pseudo-chioma', followingId: 'pseudo-victor', createdAt: hoursAgo(390) },
      { followerId: 'pseudo-emmanuel', followingId: 'pseudo-chioma', createdAt: hoursAgo(300) },
      { followerId: 'pseudo-precious', followingId: 'pseudo-victor', createdAt: hoursAgo(200) },
      { followerId: 'pseudo-amina', followingId: 'pseudo-elena', createdAt: hoursAgo(150) },
      { followerId: 'pseudo-kingsley', followingId: 'pseudo-precious', createdAt: hoursAgo(100) },
      { followerId: 'pseudo-tunde', followingId: 'pseudo-emmanuel', createdAt: hoursAgo(80) },
      { followerId: 'pseudo-chioma', followingId: 'pseudo-elena', createdAt: hoursAgo(70) },
    ],
    friendRequests: [
      { id: 'fr-1', fromUserId: 'pseudo-kingsley', toUserId: 'pseudo-victor', status: 'pending', createdAt: hoursAgo(12) },
    ],
    friendships: [
      { id: 'fs-1', userA: 'pseudo-chioma', userB: 'pseudo-victor', createdAt: hoursAgo(390) },
      { id: 'fs-2', userA: 'pseudo-emmanuel', userB: 'pseudo-tunde', createdAt: hoursAgo(300) },
    ],
    blocks: [],
    bookmarks: [
      { userId: 'pseudo-victor', postId: 'post-article-1', createdAt: hoursAgo(4) },
    ],
    groups: [
      {
        id: 'grp-unn-law', name: 'UNN Faculty of Law — Study Circle', description: 'Official-style study circle for UNN law students: case briefs, past-question drills and moot prep. All levels welcome.',
        category: 'Constitutional Law', visibility: 'public', rules: ['Cite primary authorities', 'No exam malpractice material', 'Be kind — critique ideas, not people'],
        memberIds: ['pseudo-chioma', 'pseudo-victor'], pendingIds: [], adminIds: ['pseudo-chioma'], hue: 18, createdAt: hoursAgo(24 * 40),
      },
      {
        id: 'grp-ng-network', name: 'Nigerian Law Students Network', description: 'Cross-university community for Nigerian law students: study sprints, career panels and constitutional debates.',
        category: 'General', visibility: 'public', rules: ['Respect every institution', 'Share only permitted materials'],
        memberIds: ['pseudo-chioma', 'pseudo-victor', 'pseudo-emmanuel', 'pseudo-precious', 'pseudo-amina', 'pseudo-kingsley', 'pseudo-tunde'], pendingIds: [], adminIds: ['pseudo-victor'], hue: 150, createdAt: hoursAgo(24 * 90),
      },
      {
        id: 'grp-constitutional', name: 'Constitutional Law & Moot Society', description: 'Deep dives into separation of powers, fundamental rights enforcement and moot problem design.',
        category: 'Constitutional Law', visibility: 'private', rules: ['Authorities before opinions'],
        memberIds: ['pseudo-chioma', 'pseudo-elena', 'pseudo-emmanuel'], pendingIds: ['pseudo-kingsley'], adminIds: ['pseudo-chioma'], hue: 265, createdAt: hoursAgo(24 * 60),
      },
      {
        id: 'grp-tech', name: 'Legal Tech & AI Governance Lab', description: 'Students building legal search, citation tools and AI-ethics projects. Code, datasets and policy welcome.',
        category: 'Legal Tech & AI', visibility: 'public', rules: ['No private data in demos', 'Credit sources'],
        memberIds: ['pseudo-victor', 'pseudo-amina', 'pseudo-elena'], pendingIds: [], adminIds: ['pseudo-amina'], hue: 210, createdAt: hoursAgo(24 * 30),
      },
    ],
    events: [
      {
        id: 'ev-1', title: 'Cross-Campus Moot Practice — Separation of Powers', description: 'Timed practice round with judges from three universities. Bring one authority you can defend for five minutes.',
        dateTime: daysAhead(3), format: 'Online', venueOrLink: 'Fire Counsel Groups · video link shared to attendees', organizerId: 'pseudo-chioma', groupId: 'grp-constitutional', visibility: 'group',
        attendingIds: ['pseudo-chioma', 'pseudo-emmanuel', 'pseudo-victor'], interestedIds: ['pseudo-kingsley'], cancelled: false, createdAt: hoursAgo(50),
      },
      {
        id: 'ev-2', title: 'Weekend Study Sprint: Contract Formation', description: '90-minute focused sprint on offer, acceptance and the postal rule — with a timed problem question at the end.',
        dateTime: daysAhead(6), format: 'Hybrid', venueOrLink: 'UNN Faculty of Law + online stream', organizerId: 'pseudo-precious', groupId: 'grp-ng-network', visibility: 'public',
        attendingIds: ['pseudo-precious', 'pseudo-victor'], interestedIds: ['pseudo-chioma', 'pseudo-amina'], cancelled: false, createdAt: hoursAgo(30),
      },
    ],
    stories: [
      { id: 'story-1', authorId: 'pseudo-chioma', caption: 'Moot prep, day 12 — citations before coffee ☕', hue: 18, viewedBy: [], createdAt: hoursAgo(3) },
      { id: 'story-2', authorId: 'pseudo-victor', caption: 'Shipping the cross-campus sprint board today', hue: 210, viewedBy: ['pseudo-chioma'], createdAt: hoursAgo(5) },
      { id: 'story-3', authorId: 'pseudo-precious', caption: 'IP clinic diaries: trademark backlog cleared ✅', hue: 330, viewedBy: [], createdAt: hoursAgo(8) },
      { id: 'story-4', authorId: 'pseudo-tunde', caption: 'Evidence drills before the national rounds', hue: 95, viewedBy: [], createdAt: hoursAgo(12) },
      { id: 'story-5', authorId: 'pseudo-emmanuel', caption: 'Semi-final energy. UI to the world.', hue: 150, viewedBy: ['pseudo-tunde'], createdAt: hoursAgo(20) },
    ],
    conversations: [
      { id: 'conv-1', isGroup: false, participantIds: ['pseudo-chioma', 'pseudo-victor'], mutedBy: [], updatedAt: hoursAgo(1) },
    ],
    messages: [
      { id: 'msg-1', conversationId: 'conv-1', senderId: 'pseudo-victor', body: 'Your separation-of-powers thread is excellent — would you co-judge Saturday’s practice round?', reactionsByUser: {}, readBy: ['pseudo-victor', 'pseudo-chioma'], createdAt: hoursAgo(1.2) },
      { id: 'msg-2', conversationId: 'conv-1', senderId: 'pseudo-chioma', body: 'Gladly. I will bring the Ghanaian authorities we discussed.', reactionsByUser: {}, readBy: ['pseudo-chioma'], createdAt: hoursAgo(1) },
    ],
    notifications: [
      { id: 'notif-1', userId: 'pseudo-victor', type: 'reaction', actorId: 'pseudo-chioma', targetId: 'post-article-1', summary: 'Chioma Okafor reacted to your article', read: false, createdAt: hoursAgo(4) },
    ],
    reports: [],
    auditLogs: [
      { id: 'aud-1', actorId: 'system', actorName: 'Fire Counsel Social', action: 'seed.pseudo_world', target: 'fc_social', detail: 'Seeded 8 pseudo demo profiles for a fresh Social database. An admin can delete them from Social Admin.', createdAt: hoursAgo(24 * 30) },
    ],
  };
}

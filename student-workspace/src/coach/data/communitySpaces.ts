import type { Question } from '../types';

export const COMMUNITY_IMAGES = [
  {
    id: 'library',
    label: 'Law Library Study',
    url: '/src/assets/images/law_library_contract_1798837129333.jpg',
  },
  {
    id: 'moot',
    label: 'Moot Court Argument',
    url: '/src/assets/images/moot_court_debate_1798837129189.jpg',
  },
  {
    id: 'group',
    label: 'Campus Study Group',
    url: '/src/assets/images/study_group_campus_1798837128910.jpg',
  },
  {
    id: 'tutor',
    label: 'Live Tutor Session',
    url: '/src/assets/images/tutor_video_coaching_1798837129318.jpg',
  },
  {
    id: 'notes',
    label: 'Exam Case Briefs',
    url: '/src/assets/images/exam_notes_desk_1798837131334.jpg',
  },
] as const;

export interface CommunitySpace {
  id: string;
  handle: string;
  topic: string;
  description: string;
  imageUrl: string;
  accent: string;
}

export const COMMUNITY_SPACES: CommunitySpace[] = [
  {
    id: 'contract',
    handle: 'c/ContractLaw',
    topic: 'Contract Law',
    description: 'Offers, consideration, terms, remedies, and problem-question breakdowns.',
    imageUrl: COMMUNITY_IMAGES[0].url,
    accent: '#FF8A00',
  },
  {
    id: 'moot',
    handle: 'c/MootCourt',
    topic: 'Constitutional Law',
    description: 'Oral advocacy, judicial review, public law essays, and skeleton arguments.',
    imageUrl: COMMUNITY_IMAGES[1].url,
    accent: '#E68112',
  },
  {
    id: 'campus',
    handle: 'c/StudyGroups',
    topic: 'General law knowledge',
    description: 'Daily case discussions, revision buddies, and shared study guides.',
    imageUrl: COMMUNITY_IMAGES[2].url,
    accent: '#22C55E',
  },
  {
    id: 'coaching',
    handle: 'c/LiveCoaching',
    topic: 'Tort Law',
    description: 'Live walkthroughs, negligence frameworks, and tutor Q&A clinics.',
    imageUrl: COMMUNITY_IMAGES[3].url,
    accent: '#FFB02E',
  },
  {
    id: 'exams',
    handle: 'c/ExamPrep',
    topic: 'Evidence & Procedure',
    description: 'Past questions, IRAC case briefs, and exam-day writing strategy.',
    imageUrl: COMMUNITY_IMAGES[4].url,
    accent: '#F15A00',
  },
];

export const FEATURED_STARTER_POSTS: Question[] = [
  {
    id: 'starter_contract_offer',
    authorId: 'community_guide',
    authorName: 'Amaka Okafor · Contract Tutor',
    authorPhoto: COMMUNITY_IMAGES[0].url,
    topic: 'Contract Law',
    title: 'Offer vs. invitation to treat: the Boots Cash Chemists rule explained cleanly',
    body: 'When answering a problem question on shop displays or online catalogues, always ask whether the seller intends to be bound the moment a buyer says yes. In Pharmaceutical Society v Boots Cash Chemists, displaying goods on a shelf was an invitation to treat — the customer makes the offer at the checkout desk. Contrast that with Carlill v Carbolic Smoke Ball Co., where a unilateral promise backed by a deposited reward showed clear intention to be bound without further negotiation.',
    tags: ['contract', 'offer', 'case-law'],
    imageUrl: COMMUNITY_IMAGES[0].url,
    repostCount: 24,
    voteCount: 184,
    answerCount: 19,
    acceptedAnswerId: '',
    status: 'answered',
    isFeaturedStarter: true,
  },
  {
    id: 'starter_moot_prep',
    authorId: 'community_guide',
    authorName: 'Daniel Mensah · Moot Captain',
    authorPhoto: COMMUNITY_IMAGES[1].url,
    topic: 'Constitutional Law',
    title: 'How our moot team prepares oral rebuttals in under 15 minutes before facing the bench',
    body: 'Most students lose marks not because they miss case names, but because they refuse to pause and answer the judge’s direct question first. Our rule: headline your answer in one sentence ("Yes, my Lord, because..."), give the controlling authority second, and immediately distinguish the opposing authority. Here is a shot from our weekend mock round before nationals.',
    tags: ['moot-court', 'public-law', 'advocacy'],
    imageUrl: COMMUNITY_IMAGES[1].url,
    repostCount: 41,
    voteCount: 312,
    answerCount: 27,
    acceptedAnswerId: '',
    status: 'answered',
    isFeaturedStarter: true,
  },
  {
    id: 'starter_study_circle',
    authorId: 'community_guide',
    authorName: 'Campus Study Circle',
    authorPhoto: COMMUNITY_IMAGES[2].url,
    topic: 'General law knowledge',
    title: 'Why teaching one case aloud in a 4-person study group beats re-reading highlights alone',
    body: 'Before mid-semester tests, our courtyard group assigns one landmark decision per member. You get three minutes to explain the facts, issue, ratio, and one policy critique with your laptop closed. Drop your toughest topic below if you want to pair up or invite an online tutor for a live Fire Counsel walkthrough.',
    tags: ['study-tips', 'community', 'revision'],
    imageUrl: COMMUNITY_IMAGES[2].url,
    repostCount: 18,
    voteCount: 146,
    answerCount: 14,
    acceptedAnswerId: '',
    status: 'open',
    isFeaturedStarter: true,
  },
  {
    id: 'starter_tutor_live',
    authorId: 'community_guide',
    authorName: 'Dr. Margaret Ellis · Senior Coach',
    authorPhoto: COMMUNITY_IMAGES[3].url,
    topic: 'Tort Law',
    title: 'Before booking a 1-on-1 call, send your draft IRAC outline so we spend every minute on marks',
    body: 'Students who bring a rough issue-spotting outline get far more value from a live Fire Counsel video session. Whether we are walking through Caparo v Dickman, causation tests, or remoteness in Wagon Mound, you can chat first, agree on a fair fee together, and leave with structured written feedback.',
    tags: ['tort', 'coaching', 'irac'],
    imageUrl: COMMUNITY_IMAGES[3].url,
    repostCount: 12,
    voteCount: 98,
    answerCount: 9,
    acceptedAnswerId: '',
    status: 'answered',
    isFeaturedStarter: true,
  },
  {
    id: 'starter_exam_briefs',
    authorId: 'community_guide',
    authorName: 'Chidi Eze · Evidence Lead',
    authorPhoto: COMMUNITY_IMAGES[4].url,
    topic: 'Evidence & Procedure',
    title: 'My one-page case brief layout for memorizing facts, ratio, and obiter under exam pressure',
    body: 'Keep every landmark case to five tight lines: Facts, Issue, Holding, Key Analysis, and Dissent/Critique. Color-tabbing jurisdiction, duty of care, and precedent makes rapid revision the night before exams effortless.',
    tags: ['case-briefs', 'evidence', 'exams'],
    imageUrl: COMMUNITY_IMAGES[4].url,
    repostCount: 53,
    voteCount: 421,
    answerCount: 31,
    acceptedAnswerId: '',
    status: 'answered',
    isFeaturedStarter: true,
  },
];

export function getSpaceForTopic(topic: string): CommunitySpace {
  const lower = topic.toLowerCase();
  const exact = COMMUNITY_SPACES.find((s) => s.topic.toLowerCase() === lower);
  if (exact) return exact;
  if (lower.includes('contract')) return COMMUNITY_SPACES[0];
  if (lower.includes('constitut')) return COMMUNITY_SPACES[1];
  if (lower.includes('tort')) return COMMUNITY_SPACES[3];
  if (lower.includes('evidence') || lower.includes('criminal')) return COMMUNITY_SPACES[4];
  return COMMUNITY_SPACES[2];
}

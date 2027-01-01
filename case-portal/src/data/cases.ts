export type CaseSubject =
  | 'Constitutional'
  | 'Contract'
  | 'Tort'
  | 'Criminal'
  | 'Land Law'
  | 'Other';

export interface CaseComment {
  id: string;
  author: string;
  handle: string;
  role: string;
  avatarInitials: string;
  avatarBg: string;
  text: string;
  timestamp: string;
  likes: number;
}

export interface CaseApplicationScenario {
  title: string;
  description: string;
}

export interface CaseApplication {
  examFocus: string;
  realLife: CaseApplicationScenario[];
  examSteps: string[];
  distinguishWith: string;
}

export interface LegalCase {
  id: string;
  title: string;
  shortTitle: string;
  citation: string;
  court: string;
  courtHandle: string;
  courtCode: string;
  year: number;
  subject: CaseSubject;
  jurisdiction: string;
  judges: string;
  image: string;
  imageAlt: string;
  headlinePrinciple: string;
  summaryHook: string;
  facts: string[];
  issues: string[];
  held: string[];
  ratio: string;
  statutes: string[];
  examKeywords: string[];
  views: number;
  likes: number;
  saves: number;
  shares: number;
  /** Optional public judgment links and full source text retained from the API. */
  pdfUrl?: string;
  officialUrl?: string;
  obiterDicta?: string;
  fullText?: string;
  trendingLabel: string;
  accentColor: string;
  application: CaseApplication;
  comments: CaseComment[];
}

export const SUBJECT_FILTERS: Array<'All' | CaseSubject> = [
  'All',
  'Tort',
  'Contract',
  'Constitutional',
  'Criminal',
  'Land Law',
  'Other',
];

const caseImage = (fileName: string): string => `${import.meta.env.BASE_URL}src/assets/images/${fileName}`;

export const SAMPLE_CASES: LegalCase[] = [
  {
    id: 'donoghue-v-stevenson',
    title: 'Donoghue v Stevenson',
    shortTitle: 'Donoghue v Stevenson',
    citation: '[1932] AC 562',
    court: 'House of Lords',
    courtHandle: '@house_of_lords',
    courtCode: 'HL',
    year: 1932,
    subject: 'Tort',
    jurisdiction: 'United Kingdom · Common Law',
    judges: 'Lord Atkin, Lord Macmillan, Lord Thankerton (majority)',
    image: caseImage('case_donoghue_bottle_1798733452186.jpg'),
    imageAlt: 'Dark amber vintage ginger beer bottle beside a crystal drinking glass on dark oak wood',
    headlinePrinciple: 'The Neighbour Principle & Manufacturer Duty of Care',
    summaryHook: 'A decomposed snail in an opaque ginger beer bottle birthed modern negligence law.',
    facts: [
      'On 26 August 1928, Mrs. May Donoghue visited the Wellmeadow Café in Paisley, Scotland, with a friend who purchased a bottle of ginger beer manufactured by David Stevenson. Because the bottle was made of dark opaque glass, neither the café owner nor Mrs. Donoghue could inspect its contents prior to consumption.',
      'After the café owner poured part of the ginger beer into a tumbler containing ice cream, Mrs. Donoghue drank it. When her friend poured out the remainder of the bottle, a decomposed snail floated into the glass. Mrs. Donoghue suffered severe shock and gastroenteritis.',
      'Because Mrs. Donoghue had not personally purchased the drink, she had no contract with either the café or the manufacturer under the doctrine of privity. She therefore sued the manufacturer, Stevenson, directly in negligence.',
    ],
    issues: [
      'Whether a manufacturer of products sold in a form that prevents intermediate inspection owes a direct duty of care in tort to the ultimate consumer.',
      'Whether tort liability for negligence can arise independently of any contractual relationship between the claimant and the defendant.',
    ],
    held: [
      'By a 3-2 majority, the House of Lords allowed the appeal and held that a manufacturer owes a direct duty of care to the ultimate consumer where products are intended to reach the consumer in the same form without reasonable possibility of intermediate examination.',
      'The absence of privity of contract did not bar an action in tort where careless manufacture caused foreseeable physical injury.',
    ],
    ratio:
      'You must take reasonable care to avoid acts or omissions which you can reasonably foresee would be likely to injure your neighbour, persons so closely and directly affected by your act that you ought reasonably to have them in contemplation when directing your mind to the acts or omissions called in question.',
    statutes: ['Common Law Doctrine of Negligence', 'Doctrine of Privity of Contract (distinguished)'],
    examKeywords: ['neighbour principle', 'duty of care', 'negligence', 'opaque bottle', 'privity', 'Lord Atkin', 'consumer', 'tort'],
    views: 14200,
    likes: 3280,
    saves: 1940,
    shares: 842,
    trendingLabel: 'Most Cited',
    accentColor: '#FF8A00',
    application: {
      examFocus:
        'Open every Tort Law negligence problem question with Donoghue v Stevenson to establish whether a duty of care exists in novel or defective-product scenarios. Examiners expect you to connect Lord Atkin’s neighbour principle to the modern three-stage test in Caparo Industries v Dickman [1990] 2 AC 605.',
      realLife: [
        {
          title: 'Consumer food & drug safety',
          description:
            'If a sealed beverage, canned meal, or medicine contains a contaminant that harms a buyer or guest who could not inspect it beforehand, the manufacturer owes a direct duty of care even when purchased from a supermarket.',
        },
        {
          title: 'Online retail & defective electronics',
          description:
            'Phone makers, appliance manufacturers, and third-party producers remain liable in negligence to anyone injured by faulty wiring or overheating batteries, regardless of who paid for the item.',
        },
      ],
      examSteps: [
        'Identify whether the harm occurred in a sealed or uninspectable product where intermediate examination was unlikely.',
        'State Lord Atkin’s neighbour test word-for-word, then check foreseeability of physical harm and proximity.',
        'Note that privity of contract never blocks a tort claim for personal injury or property damage.',
      ],
      distinguishWith:
        'Distinguish where a buyer had a clear opportunity and duty to inspect a product before use, or where the claimant seeks only pure economic loss (Spartan Steel v Martin).',
    },
    comments: [
      {
        id: 'c-d1',
        author: 'Chidinma Okafor',
        handle: '@chidinma_llb',
        role: '300L Law · UNILAG',
        avatarInitials: 'CO',
        avatarBg: '#B45309',
        text: 'Always pair Lord Atkin’s neighbour test with Caparo’s 3-stage test in exams.',
        timestamp: '2h ago',
        likes: 48,
      },
      {
        id: 'c-d2',
        author: 'Ibrahim Musa',
        handle: '@ibrahim_bar',
        role: 'Bar Part II',
        avatarInitials: 'IM',
        avatarBg: '#374151',
        text: 'Key distinction: opaque bottle prevented intermediate inspection!',
        timestamp: '5h ago',
        likes: 31,
      },
      {
        id: 'c-d3',
        author: 'Tolu Adeyemi',
        handle: '@tolu_briefs',
        role: '200L Law · OAU',
        avatarInitials: 'TA',
        avatarBg: '#9A3412',
        text: 'Remember she couldn’t sue in contract because her friend bought the drink.',
        timestamp: '1d ago',
        likes: 22,
      },
      {
        id: 'c-d4',
        author: 'Ngozi Eze',
        handle: '@ngozi_tort',
        role: '400L Law · UNN',
        avatarInitials: 'NE',
        avatarBg: '#44403C',
        text: 'Classic opening authority for every Tort Essay on duty of care.',
        timestamp: '2d ago',
        likes: 19,
      },
    ],
  },
  {
    id: 'abacha-v-fawehinmi',
    title: 'Abacha v Fawehinmi',
    shortTitle: 'Abacha v Fawehinmi',
    citation: '(2000) 6 NWLR (Pt. 660) 228',
    court: 'Supreme Court of Nigeria',
    courtHandle: '@supreme_court_ng',
    courtCode: 'SC',
    year: 2000,
    subject: 'Constitutional',
    jurisdiction: 'Nigeria · Supreme Court',
    judges: 'Ogundare, Belgore, Wali, Iguh, Uwaifo, Achike, Pats-Acholonu JJ.SC',
    image: caseImage('case_abacha_courthouse_1798733453190.jpg'),
    imageAlt: 'Grand neoclassical marble courthouse columns and dark mahogany entrance doors illuminated by warm amber light at night',
    headlinePrinciple: 'Supremacy of Domesticated International Treaties',
    summaryHook: 'The African Charter on Human Rights sits above ordinary domestic statutes once enacted by Parliament.',
    facts: [
      'Chief Gani Fawehinmi, a prominent Lagos legal practitioner and human rights activist, was arrested without a warrant on 30 January 1996 by operatives of the State Security Service and detained at the Bauchi Prison without being informed of the reasons for his arrest.',
      'He filed an application at the Federal High Court, Lagos, seeking enforcement of his fundamental rights to personal liberty, dignity, and freedom of movement under both the 1979 Constitution of Nigeria and the African Charter on Human and Peoples’ Rights (Ratification and Enforcement) Act.',
      'The military government argued that Decree No. 2 of 1984 (as amended) ousted the jurisdiction of the courts to inquire into his detention. The matter eventually reached a full panel of the Supreme Court of Nigeria.',
    ],
    issues: [
      'What is the legal status and hierarchy of the African Charter on Human and Peoples’ Rights after its domestication in Nigeria?',
      'Whether a domestic statute or military decree can casually override obligations contained in a domesticated international treaty.',
    ],
    held: [
      'The Supreme Court held that by virtue of section 12(1) of the Constitution, once an international treaty such as the African Charter is enacted into domestic law, it becomes binding and Nigerian courts must give effect to it like all other laws.',
      'The Court further held that the African Charter possesses an international flavour and is superior to other ordinary domestic statutes, though it remains subordinate to the Nigerian Constitution itself.',
    ],
    ratio:
      'An international treaty entered into by the government of Nigeria does not become binding until enacted into law by the National Assembly; once domesticated, it forms part of the corpus juris and stands above ordinary domestic legislation, though not above the Constitution.',
    statutes: [
      'Section 12(1), Constitution of the Federal Republic of Nigeria 1999',
      'African Charter on Human and Peoples’ Rights (Ratification & Enforcement) Act, Cap A9 LFN 2004',
    ],
    examKeywords: ['treaty domestication', 'African Charter', 'section 12', 'human rights', 'hierarchy of laws', 'Fawehinmi', 'Nigeria', 'constitutional'],
    views: 18600,
    likes: 4120,
    saves: 2680,
    shares: 1290,
    trendingLabel: 'Bar Essential',
    accentColor: '#FF8A00',
    application: {
      examFocus:
        'Frequently tested in Constitutional Law essays and Bar Part II questions on Nigeria’s dualist treaty system, Section 12(1) of the 1999 Constitution, and the hierarchy of laws when a domestic statute conflicts with the African Charter.',
      realLife: [
        {
          title: 'Challenging unlawful detention & police brutality',
          description:
            'Human rights lawyers routinely plead both Chapter IV of the Nigerian Constitution and the domesticated African Charter in fundamental rights enforcement suits at the Federal or State High Court.',
        },
        {
          title: 'Evaluating international trade & climate treaties',
          description:
            'Before any treaty signed by Nigeria’s executive branch can be enforced in local courts, counsel must check whether the National Assembly has domesticated it under Section 12(1).',
        },
      ],
      examSteps: [
        'Check first whether the international treaty has been enacted into Nigerian law under Section 12(1) of the Constitution.',
        'Rank the hierarchy clearly: Constitution > Domesticated Treaty (African Charter) > Ordinary Domestic Statutes.',
        'Conclude that courts must resolve ambiguity in favour of compliance with international obligations unless expressly overridden by the Constitution.',
      ],
      distinguishWith:
        'Contrast with undomesticated treaties (e.g., conventions merely signed or ratified without an Act of the National Assembly), which remain persuasive only and not directly enforceable.',
    },
    comments: [
      {
        id: 'c-a1',
        author: 'Amina Bello',
        handle: '@amina_const',
        role: '500L Law · ABU Zaria',
        avatarInitials: 'AB',
        avatarBg: '#92400E',
        text: 'Hierarchy: Constitution > Domesticated Treaty (African Charter) > Ordinary Acts.',
        timestamp: '1h ago',
        likes: 64,
      },
      {
        id: 'c-a2',
        author: 'David Okon',
        handle: '@david_legal',
        role: 'Bar Part II · Lagos',
        avatarInitials: 'DO',
        avatarBg: '#1F2937',
        text: 'Cite Section 12(1) right beside Ogundare JSC’s lead judgment!',
        timestamp: '4h ago',
        likes: 37,
      },
      {
        id: 'c-a3',
        author: 'Kemi Adeola',
        handle: '@kemi_lawnotes',
        role: '300L Law · UI',
        avatarInitials: 'KA',
        avatarBg: '#7C2D12',
        text: 'Also know the dissenting view on whether Decrees could suspend the Charter.',
        timestamp: '9h ago',
        likes: 25,
      },
    ],
  },
  {
    id: 'carlill-v-carbolic',
    title: 'Carlill v Carbolic Smoke Ball Co',
    shortTitle: 'Carlill v Carbolic',
    citation: '[1893] 1 QB 256',
    court: 'Court of Appeal',
    courtHandle: '@court_of_appeal_uk',
    courtCode: 'CA',
    year: 1893,
    subject: 'Contract',
    jurisdiction: 'United Kingdom · Common Law',
    judges: 'Lindley LJ, Bowen LJ, A.L. Smith LJ',
    image: caseImage('case_carlill_scales_1798733452352.jpg'),
    imageAlt: 'Antique brass apothecary balance scales, rolled parchment tied with twine, and amber medicine bottle on dark slate',
    headlinePrinciple: 'Unilateral Offers Made to the Whole World',
    summaryHook: 'A £100 reward promise backed by a £1,000 bank deposit turned an advert into a binding contract.',
    facts: [
      'During the 1891-1892 influenza epidemic, the Carbolic Smoke Ball Company advertised a £100 reward to anyone who contracted influenza after using their smoke ball three times daily for two weeks according to printed directions. To demonstrate sincerity, the advert stated that £1,000 had been deposited with the Alliance Bank.',
      'Relying on the advertisement, Mrs. Louisa Elizabeth Carlill purchased a smoke ball, used it strictly as directed from November 1891 to January 1892, and subsequently caught the flu.',
      'When she claimed the £100 reward, the company refused to pay, contending that the advert was merely a sales puff, too vague to form a contract, made to no specific person, and lacked communicated acceptance or consideration.',
    ],
    issues: [
      'Whether a public advertisement offering a reward upon performance of specified conditions constitutes a binding unilateral offer or merely an invitation to treat.',
      'Whether acceptance of a unilateral offer requires prior formal notification to the offeror before performance.',
    ],
    held: [
      'The Court of Appeal unanimously held in favour of Mrs. Carlill. The statement that £1,000 had been deposited in the bank proved serious intention to be legally bound, removing the advert from mere puffery.',
      'An offer can validly be made to the whole world, maturing into a binding contract with anyone who comes forward and performs the stipulated conditions. Performance itself constituted both acceptance and valid consideration.',
    ],
    ratio:
      'In a unilateral contract offered to the public at large, clear evidence of intention to be bound turns an advertisement into an offer; notification of acceptance is waived by implication, and completing the requested act constitutes valid acceptance and consideration.',
    statutes: ['Common Law of Contract · Offer & Acceptance', 'Consideration & Intention to Create Legal Relations'],
    examKeywords: ['unilateral contract', 'offer', 'invitation to treat', 'mere puff', 'consideration', 'communication of acceptance', 'Carlill', 'Lindley'],
    views: 11900,
    likes: 2740,
    saves: 1580,
    shares: 710,
    trendingLabel: 'Classic Authority',
    accentColor: '#FF8A00',
    application: {
      examFocus:
        'A staple in Contract Law Week 1 problem questions testing whether a public advert, contest, or reward poster is a binding unilateral offer rather than a non-binding invitation to treat or mere sales puff.',
      realLife: [
        {
          title: 'Missing-pet rewards & police tip bounties',
          description:
            'Anyone who locates a lost pet or provides qualifying information in response to a clear reward notice accepts the unilateral offer through performance without sending a prior acceptance email.',
        },
        {
          title: 'Bank cashback & money-back guarantees',
          description:
            'Specific promotional promises backed by clear eligibility rules (e.g., “Spend ₦50,000 this month and receive ₦5,000 guaranteed”) can become legally enforceable once the customer performs the condition.',
        },
      ],
      examSteps: [
        'Look for concrete proof of intention to be bound (like depositing money, fixed conditions, or objective guarantee terms).',
        'Explain that communication of acceptance is waived in unilateral offers, performing the act itself is acceptance and consideration.',
        'Note that once performance begins, revocation rules tighten (Errington v Errington).',
      ],
      distinguishWith:
        'Contrast with ordinary shop displays (Pharmaceutical Society v Boots) and general ads lacking promissory certainty (Partridge v Crittenden).',
    },
    comments: [
      {
        id: 'c-c1',
        author: 'Seyi Balogun',
        handle: '@seyi_contracts',
        role: '200L Law · LASU',
        avatarInitials: 'SB',
        avatarBg: '#78350F',
        text: 'The £1,000 bank deposit is the killer fact showing intent to be bound.',
        timestamp: '3h ago',
        likes: 41,
      },
      {
        id: 'c-c2',
        author: 'Grace Nwosu',
        handle: '@grace_llb',
        role: '100L Law · Baze',
        avatarInitials: 'GN',
        avatarBg: '#3F3F46',
        text: 'Contrast directly with Partridge v Crittenden and Pharmaceutical Society v Boots.',
        timestamp: '7h ago',
        likes: 29,
      },
      {
        id: 'c-c3',
        author: 'Yusuf Danjuma',
        handle: '@yusuf_notes',
        role: '300L Law · BUK',
        avatarInitials: 'YD',
        avatarBg: '#9A3412',
        text: 'Remember Bowen LJ’s point: you can contract with the world even if only one accepts.',
        timestamp: '1d ago',
        likes: 18,
      },
    ],
  },
  {
    id: 'r-v-dudley-and-stephens',
    title: 'R v Dudley and Stephens',
    shortTitle: 'R v Dudley & Stephens',
    citation: '(1884) 14 QBD 273',
    court: 'Queen’s Bench Division',
    courtHandle: '@queens_bench',
    courtCode: 'QB',
    year: 1884,
    subject: 'Criminal',
    jurisdiction: 'United Kingdom · Criminal Law',
    judges: 'Lord Coleridge CJ, Grove J, Denman J, Pollock B, Huddleston B',
    image: caseImage('case_dudley_ocean_1798733451951.jpg'),
    imageAlt: 'Lone weathered wooden rowboat adrift on dark turbulent ocean waves beneath storm clouds at twilight',
    headlinePrinciple: 'Necessity Is Never a Defence to Murder',
    summaryHook: 'Shipwrecked sailors adrift at sea killed a cabin boy to survive, the court drew an absolute moral line.',
    facts: [
      'Following the wreck of the yacht Mignonette in the South Atlantic in July 1884, four crew members - Thomas Dudley, Edwin Stephens, Edmund Brooks, and 17-year-old cabin boy Richard Parker, escaped in an open lifeboat with almost no food or fresh water.',
      'After eighteen days adrift, Parker fell gravely ill from drinking seawater. Dudley and Stephens proposed drawing lots to sacrifice one person to save the others; Brooks refused. On the twentieth day, Dudley killed Parker with a penknife, and the remaining three survived on his flesh and blood until rescued four days later.',
      'Upon returning to England, Dudley and Stephens were indicted for murder. A jury returned a special verdict finding the facts true and leaving it to the court to decide whether the killing constituted murder.',
    ],
    issues: [
      'Whether extreme necessity and imminent danger of starvation can justify or excuse the intentional killing of an innocent, unoffending person.',
    ],
    held: [
      'A five-judge panel of the Queen’s Bench Division rejected the defence of necessity and convicted both defendants of murder. Though sentenced to death, the Crown later commuted their sentences to six months’ imprisonment.',
      'Lord Coleridge CJ reasoned that permitting necessity as a defence to murder would divorce law from morality and leave the weakest to the mercy of the strongest.',
    ],
    ratio:
      'There is no absolute or unqualified necessity to preserve one’s own life that justifies the intentional taking of an innocent human life; self-preservation is not a legal defence to a charge of murder.',
    statutes: ['Common Law Murder · Defence of Necessity', 'Section 32, Criminal Code Act (Nigeria comparison)'],
    examKeywords: ['necessity', 'murder', 'Mignonette', 'self-preservation', 'Richard Parker', 'criminal law', 'Lord Coleridge', 'duress'],
    views: 15800,
    likes: 3890,
    saves: 2150,
    shares: 1030,
    trendingLabel: 'High Engagement',
    accentColor: '#FF8A00',
    application: {
      examFocus:
        'Tested in Criminal Law essays and hypothetical scenarios involving extreme danger, triage, hostage coercion, or life-threatening emergencies where an accused pleads necessity or compulsion to excuse killing an innocent person.',
      realLife: [
        {
          title: 'Emergency rationing & disaster response',
          description:
            'Even in severe crises such as shipwrecks, famines, or collapsed buildings, individuals cannot lawfully take an innocent person’s life solely to prolong their own survival.',
        },
        {
          title: 'Coercion & duress in criminal prosecutions',
          description:
            'Courts cite Dudley and Stephens when refusing to allow defendants threatened with violence to claim duress or necessity as a complete defence to intentional murder (see R v Howe).',
        },
      ],
      examSteps: [
        'Distinguish clearly between self-defence (against an unlawful aggressor) and necessity (harming an innocent victim).',
        'State the bright-line rule from Lord Coleridge CJ: necessity is never a general defence to murder.',
        'Discuss mitigation or executive clemency separately from criminal guilt, conviction still stands even when sentence is reduced.',
      ],
      distinguishWith:
        'Compare with the rare, strictly confined medical exception in Re A (Conjoined Twins) [2001] Fam 147, where surgery preserved the only life capable of surviving.',
    },
    comments: [
      {
        id: 'c-r1',
        author: 'Daniel Osei',
        handle: '@daniel_crim',
        role: '300L Law · Legon',
        avatarInitials: 'DO',
        avatarBg: '#27272A',
        text: 'Compare with Re A (Conjoined Twins) [2000] where necessity succeeded in a narrow exception.',
        timestamp: '2h ago',
        likes: 53,
      },
      {
        id: 'c-r2',
        author: 'Fatima Lawal',
        handle: '@fatima_counsel',
        role: '200L Law · UNILORIN',
        avatarInitials: 'FL',
        avatarBg: '#92400E',
        text: 'Ask yourself the court’s question: who is the judge of whose life is worth more?',
        timestamp: '6h ago',
        likes: 44,
      },
      {
        id: 'c-r3',
        author: 'Uche Nnadi',
        handle: '@uche_law',
        role: 'Bar Part II · Enugu',
        avatarInitials: 'UN',
        avatarBg: '#57534E',
        text: 'Great contrast with self-defence, where the victim is the unlawful aggressor.',
        timestamp: '1d ago',
        likes: 27,
      },
    ],
  },
  {
    id: 'savannah-bank-v-ajilo',
    title: 'Savannah Bank of Nigeria Ltd v Ajilo',
    shortTitle: 'Savannah Bank v Ajilo',
    citation: '(1989) 1 NWLR (Pt. 97) 305',
    court: 'Supreme Court of Nigeria',
    courtHandle: '@supreme_court_ng',
    courtCode: 'SC',
    year: 1989,
    subject: 'Land Law',
    jurisdiction: 'Nigeria · Supreme Court',
    judges: 'Obaseki, Eso, Nnamani, Uwais, Karibi-Whyte, Belgore, Craig JJ.SC',
    image: caseImage('case_ajilo_deeds_1798733454212.jpg'),
    imageAlt: 'Thick leather-bound law report volumes, brass fountain pen, and rolled land survey deed tied with amber ribbon under warm lamp light',
    headlinePrinciple: 'Mandatory Governor’s Consent Under the Land Use Act',
    summaryHook: 'Even deemed grantees of land must obtain Governor’s consent before executing a valid mortgage.',
    facts: [
      'Mr. Amusa O. Ajilo acquired land in Lagos before the Land Use Act of 1978 came into force, making him a deemed holder of a statutory right of occupancy under section 34(2). He mortgaged the property to Savannah Bank of Nigeria Ltd without obtaining the consent of the Governor of Lagos State.',
      'When Ajilo defaulted on the loan and the bank moved to exercise its power of sale over the mortgaged property, Ajilo sued to stop the sale, arguing that the mortgage deed was null and void under section 22 of the Land Use Act for lack of Governor’s consent.',
      'The bank argued that section 22 applied only to expressly granted statutory rights of occupancy and not to deemed grants created prior to 1978.',
    ],
    issues: [
      'Whether the requirement of Governor’s consent under section 22 of the Land Use Act applies equally to a deemed grant of a statutory right of occupancy under section 34(2).',
      'What is the legal consequence of alienating or mortgaging land without obtaining the prior consent of the Governor?',
    ],
    held: [
      'The Supreme Court dismissed the bank’s appeal and held that a deemed holder of a statutory right of occupancy is subject to the exact same consent requirement under section 22 as an actual grantee.',
      'Consequently, any mortgage or alienation executed without the Governor’s prior consent is rendered null and void by virtue of section 26 of the Act.',
    ],
    ratio:
      'Every holder of a statutory right of occupancy, whether actually granted or deemed granted under section 34(2) of the Land Use Act, must obtain the prior consent of the Governor before alienating any interest by assignment, mortgage, or sublease; failure renders the transaction null and void under section 26.',
    statutes: [
      'Section 22, Land Use Act 1978 (Cap L5 LFN 2004)',
      'Section 26 & Section 34(2), Land Use Act 1978',
    ],
    examKeywords: ['Governor consent', 'Land Use Act', 'section 22', 'section 26', 'deemed grant', 'mortgage', 'Ajilo', 'Savannah Bank'],
    views: 13400,
    likes: 3120,
    saves: 2290,
    shares: 960,
    trendingLabel: 'Property Law Key',
    accentColor: '#FF8A00',
    application: {
      examFocus:
        'Essential for Land Law and Nigerian Law School Property Law Practice exams whenever a borrower, vendor, or lessee assigns, subleases, or mortgages land without prior Governor’s consent under Section 22 of the Land Use Act.',
      realLife: [
        {
          title: 'Bank mortgage due diligence',
          description:
            'Before disbursing commercial loans secured by real property in Nigeria, solicitors ensure a Deed of Legal Mortgage is submitted to the Governor’s office for consent so the bank’s security cannot be declared void on default.',
        },
        {
          title: 'Buying pre-1978 titled land',
          description:
            'Even properties originally acquired before the Land Use Act 1978 require consent for any subsequent sale, gift, or long lease, because deemed grants carry the exact same statutory restriction.',
        },
      ],
      examSteps: [
        'Classify the land title: determine whether the holder holds an actual or deemed statutory right of occupancy.',
        'Apply Section 22 (mandatory prior consent) together with Section 26 (voidness for non-compliance).',
        'Add the modern equitable nuance: Nigerian courts increasingly stop a borrower from relying on their own failure to obtain consent solely to evade repayment (UBA v Tejumola; Solanke v Abed).',
      ],
      distinguishWith:
        'Distinguish agreements to sell or assign (executory contracts subject to obtaining consent) from completed legal transfers purporting to pass interest immediately without consent.',
    },
    comments: [
      {
        id: 'c-s1',
        author: 'Boluwatife Ade',
        handle: '@bolu_property',
        role: 'Bar Part II · Abuja',
        avatarInitials: 'BA',
        avatarBg: '#B45309',
        text: 'Watch the equity twist: later cases like UBA v Tejumola softened letting borrowers profit from their own default.',
        timestamp: '45m ago',
        likes: 59,
      },
      {
        id: 'c-s2',
        author: 'Hauwa Sani',
        handle: '@hauwa_landlaw',
        role: '400L Law · BUK',
        avatarInitials: 'HS',
        avatarBg: '#44403C',
        text: 'Always memorize Sections 22, 26, and 34(2) together for Land Law papers.',
        timestamp: '4h ago',
        likes: 33,
      },
      {
        id: 'c-s3',
        author: 'Emeka Obi',
        handle: '@emeka_brief',
        role: '500L Law · NAU',
        avatarInitials: 'EO',
        avatarBg: '#7C2D12',
        text: 'This case still dominates Nigerian mortgage practice today.',
        timestamp: '12h ago',
        likes: 21,
      },
    ],
  },
  {
    id: 'hadley-v-baxendale',
    title: 'Hadley v Baxendale',
    shortTitle: 'Hadley v Baxendale',
    citation: '(1854) 9 Exch 341',
    court: 'Court of Exchequer',
    courtHandle: '@exchequer_court',
    courtCode: 'EX',
    year: 1854,
    subject: 'Contract',
    jurisdiction: 'United Kingdom · Common Law',
    judges: 'Alderson B, Parke B, Platt B, Martin B',
    image: caseImage('case_hadley_mill_1798733452961.jpg'),
    imageAlt: 'Heavy antique iron mill crankshaft gear and brass calipers illuminated by warm sunbeam inside a dark historic workshop',
    headlinePrinciple: 'Two-Limb Test for Remoteness of Damages',
    summaryHook: 'A delayed mill crankshaft set the global boundary between foreseeable loss and remote profits.',
    facts: [
      'The plaintiffs operated a flour mill in Gloucester. When the mill’s iron crankshaft broke, operations ground to a complete halt. They hired Pickford & Co., a firm of carriers owned by Baxendale, to transport the broken shaft to engineers in Greenwich to serve as a pattern for a replacement.',
      'Although the carrier’s clerk was told the mill was stopped and the shaft must be sent immediately, he was not informed that the plaintiffs possessed no spare shaft and would lose profits for every day of delay.',
      'Due to the carrier’s negligence, delivery was delayed by five days. The mill owners sued for the lost operating profits incurred during that period.',
    ],
    issues: [
      'What losses resulting from a breach of contract are recoverable as damages, and when are special consequential losses too remote?',
    ],
    held: [
      'The Court of Exchequer ordered a new trial and held that the carrier was not liable for the lost mill profits, as it had not been specifically communicated that a delay would halt the entire mill without a spare shaft.',
    ],
    ratio:
      'Damages recoverable for breach of contract are limited to losses that either (1) arise naturally, in the usual course of things, from the breach itself, or (2) may reasonably be supposed to have been in the contemplation of both parties at the time the contract was made as the probable result of a breach.',
    statutes: ['Two-Limb Rule of Remoteness', 'Imputed vs. Actual Knowledge of Special Circumstances'],
    examKeywords: ['remoteness of damages', 'two limbs', 'breach of contract', 'contemplation', 'crankshaft', 'Alderson', 'special circumstances', 'Hadley'],
    views: 10300,
    likes: 2340,
    saves: 1410,
    shares: 615,
    trendingLabel: 'Exam Favourite',
    accentColor: '#FF8A00',
    application: {
      examFocus:
        'Always deployed in Contract Law remedies questions asking how much money a claimant can recover after a breach, especially lost profits, missed deadlines, or ruined business events.',
      realLife: [
        {
          title: 'Delayed logistics & courier shipments',
          description:
            'If a courier delays a standard parcel, they normally pay ordinary replacement or delay costs, not a hidden million-naira contract bonus, unless you clearly informed them of that special risk before shipping.',
        },
        {
          title: 'Software vendors & vendor SLA contracts',
          description:
            'Businesses negotiate express notice clauses and liquidated damages in service contracts specifically to bring critical revenue losses within Limb 2 of Hadley v Baxendale.',
        },
      ],
      examSteps: [
        'Apply Limb 1 (Ordinary Loss): ask whether any reasonable person would expect this loss to follow naturally from the breach.',
        'Apply Limb 2 (Special Loss): check whether the defendant actually knew the unusual risk when entering the contract.',
        'Refuse recovery for extraordinary windfall profits that were never communicated upfront.',
      ],
      distinguishWith:
        'Pair with Victoria Laundry v Newman Industries [1949] 2 KB 528 (ordinary vs. exceptionally lucrative government contracts) and The Heron II [1969] 1 AC 350.',
    },
    comments: [
      {
        id: 'c-h1',
        author: 'Zainab Garba',
        handle: '@zainab_llb',
        role: '200L Law · Nile Univ',
        avatarInitials: 'ZG',
        avatarBg: '#9A3412',
        text: 'Limb 1 = ordinary/imputed knowledge. Limb 2 = special/communicated knowledge.',
        timestamp: '2h ago',
        likes: 39,
      },
      {
        id: 'c-h2',
        author: 'Olamide Cole',
        handle: '@olamide_law',
        role: '300L Law · Covenant',
        avatarInitials: 'OC',
        avatarBg: '#27272A',
        text: 'Always follow up with Victoria Laundry v Newman Industries for the refinement.',
        timestamp: '8h ago',
        likes: 26,
      },
    ],
  },
];

export function formatCount(value: number): string {
  if (value >= 1000) {
    return `${(value / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  }
  return String(value);
}

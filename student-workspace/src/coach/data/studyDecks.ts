export interface FlashcardItem {
  id: string;
  topic: string;
  prompt: string;
  authority: string;
  answer: string;
  examTip: string;
  isCustom?: boolean;
}

export interface CuratedStudyGuide {
  id: string;
  topic: string;
  title: string;
  authorLabel: string;
  readMinutes: number;
  summary: string;
  sections: { heading: string; body: string }[];
}

export const STARTER_FLASHCARDS: FlashcardItem[] = [
  {
    id: 'fc_contract_carlill',
    topic: 'Contract Law',
    prompt: 'When does an advertisement constitute a binding unilateral offer rather than an invitation to treat?',
    authority: 'Carlill v Carbolic Smoke Ball Co [1893] 1 QB 256',
    answer:
      'When the wording shows an objective intention to be legally bound without further negotiation—for example, backing a promise with a deposited sum (£1,000 in the bank) and specifying clear performance conditions.',
    examTip:
      'Always contrast Boots Cash Chemists (bilateral display = invitation to treat) with Carlill (unilateral reward = offer accepted by performance).',
  },
  {
    id: 'fc_contract_consideration',
    topic: 'Contract Law',
    prompt: 'Can practical benefit satisfy consideration for a promise to pay more for an existing contractual duty?',
    authority: 'Williams v Roffey Bros & Nicholls (Contractors) Ltd [1991] 1 QB 1',
    answer:
      'Yes, for promises to pay more for goods or services: if the promisor obtains a practical benefit (such as avoiding late-completion penalties) and there is no economic duress or fraud, fresh consideration is found.',
    examTip:
      'Distinguish Foakes v Beer / Re Selectmove: practical benefit does NOT apply cleanly to part-payment of an existing debt.',
  },
  {
    id: 'fc_tort_caparo',
    topic: 'Tort Law',
    prompt: 'What are the three stages of the Caparo test for establishing a novel duty of care in negligence?',
    authority: 'Caparo Industries plc v Dickman [1990] 2 AC 605',
    answer:
      '1. Reasonable foreseeability of harm to the claimant.\n2. Sufficient proximity of relationship between claimant and defendant.\n3. Whether it is fair, just, and reasonable to impose a duty of care.',
    examTip:
      'Remember Robinson v Chief Constable of West Yorkshire Police: apply established precedent first; only turn to Caparo for genuinely novel duty scenarios.',
  },
  {
    id: 'fc_tort_wagonmound',
    topic: 'Tort Law',
    prompt: 'What is the modern test for remoteness of damage in negligence, and what does the eggshell skull rule do?',
    authority: 'The Wagon Mound (No 1) [1961] AC 388 · Smith v Leech Brain [1962] 2 QB 405',
    answer:
      'Damage is only recoverable if the KIND or TYPE of damage was reasonably foreseeable (not its exact extent or precise manner). Under the eggshell skull rule, the defendant takes the claimant as found once the type of harm is foreseeable.',
    examTip:
      'Watch Hughes v Lord Advocate: if burns from a lamp are foreseeable, an unexpected explosion still falls within the foreseeable type of harm (fire/burns).',
  },
  {
    id: 'fc_const_wednesbury',
    topic: 'Constitutional Law',
    prompt: 'Define Wednesbury unreasonableness vs. proportionality in judicial review.',
    authority: 'Associated Provincial Picture Houses v Wednesbury Corp [1948] 1 KB 223',
    answer:
      'Wednesbury irrationality asks whether a public authority decision is so outrageous in its defiance of logic or accepted moral standards that no sensible person could have arrived at it. Proportionality (used in rights review) asks whether the measure pursues a legitimate aim by suitable, necessary, and balanced means.',
    examTip:
      'Flag Bank Mellat v HM Treasury (No 2) for the four-limb structured proportionality test in constitutional/human rights essays.',
  },
  {
    id: 'fc_criminal_mensrea',
    topic: 'Criminal Law',
    prompt: 'What is the test for oblique (indirect) intention in homicide and serious offences?',
    authority: 'R v Woollin [1999] 1 AC 82',
    answer:
      'Where the defendant’s aim was not death or GBH, the jury may find intention only if death or serious bodily harm was a virtual certainty (barring some unforeseen intervention) AND the defendant appreciated that it was virtually certain.',
    examTip:
      'Quote Lord Steyn accurately: virtual certainty is an evidential threshold entitling—not forcing—a jury to find intention.',
  },
  {
    id: 'fc_evidence_hearsay',
    topic: 'Evidence & Procedure',
    prompt: 'Why is an out-of-court statement offered merely to prove that the words were spoken NOT hearsay?',
    authority: 'Subramaniam v Public Prosecutor [1956] 1 WLR 965',
    answer:
      'A statement is only hearsay when tendered to prove the truth of its contents. When offered simply to show the statement was made—for example, its effect on the listener’s state of mind (duress or provocation)—it is original, admissible evidence.',
    examTip:
      'State the purpose for which the party tenders the statement in your very first IRAC sentence.',
  },
  {
    id: 'fc_equity_trusts',
    topic: 'Equity & Trusts',
    prompt: 'What are the Three Certainties required to create a valid express private trust?',
    authority: 'Knight v Knight (1840) 3 Beav 148',
    answer:
      '1. Certainty of Intention (imperative words imposing an equitable obligation, not merely a moral wish).\n2. Certainty of Subject Matter (identifiable property and beneficial shares).\n3. Certainty of Objects (clear beneficiaries passing the relevant fixed or discretionary test).',
    examTip:
      'Tie certainty of objects to IRC v Broadway Cottages (complete list test for fixed trusts) vs McPhail v Doulton (is/is not test for discretionary trusts).',
  },
];

export const CURATED_STUDY_GUIDES: CuratedStudyGuide[] = [
  {
    id: 'guide_irac_mastery',
    topic: 'General law knowledge',
    title: 'The IRAC Exam Architecture: Scoring First-Class Problem Answers Under Time Pressure',
    authorLabel: 'Fire Counsel Editorial Curriculum',
    readMinutes: 5,
    summary:
      'A repeatable structure for spotting hidden sub-issues, sequencing authorities cleanly, and writing decisive application paragraphs.',
    sections: [
      {
        heading: '1. Issue Spotting Without Wasting Words',
        body: 'Begin each distinct legal question with a single concrete sentence naming the parties, legal claim, and core threshold dispute (e.g., "The central issue is whether Tariq’s email constituted a valid acceptance under the postal rule or a counter-offer rejecting the original terms."). Avoid long factual recaps; examiners award zero marks for repeating the prompt.',
      },
      {
        heading: '2. Rule Synthesis Before Case Dropping',
        body: 'State the controlling legal test cleanly before listing authorities. When comparing conflicting cases, synthesize the principle in one sentence and cite the leading case plus the distinguishing authority.',
      },
      {
        heading: '3. Deep Application ("Because" Sentences)',
        body: 'Every high-mark paragraph connects specific facts from the problem question to each element of the legal test using "because", "on these facts", and "by contrast". Address plausible counter-arguments explicitly.',
      },
      {
        heading: '4. Crisp Tentative Conclusion',
        body: 'Resolve each sub-issue before moving on, noting any evidentiary uncertainty ("On balance, a court is likely to hold..., unless...").',
      },
    ],
  },
  {
    id: 'guide_contract_remedies',
    topic: 'Contract Law',
    title: 'Contract Remedies & Remoteness Checklist: Expectation, Reliance, and Mitigation',
    authorLabel: 'Fire Counsel Core Library',
    readMinutes: 6,
    summary:
      'How to walk examiners through Hadley v Baxendale, The Achilleas, Ruxley cost-of-cure vs. difference in value, and mitigation.',
    sections: [
      {
        heading: '1. Measure of Damages',
        body: 'Start with Robinson v Harman: place the innocent party in the position they would have been in had the contract been performed (expectation loss). Where speculative profits cannot be proved, consider reliance loss (Anglia Television v Reed), subject to avoiding recovery for a bad bargain (C & P Haulage v Middleton).',
      },
      {
        heading: '2. Remoteness (Hadley v Baxendale)',
        body: 'Limb 1 covers losses arising naturally in the ordinary course of things. Limb 2 covers abnormal losses within the reasonable contemplation of both parties at contract formation due to communicated special knowledge (Victoria Laundry). Check whether The Achilleas assumption-of-responsibility qualification narrows recovery.',
      },
      {
        heading: '3. Cost of Cure vs. Loss of Amenity',
        body: 'In defective building or performance disputes, compare cost of reinstatement against diminution in value. Under Ruxley Electronics v Forsyth, full cost of cure is refused if wholly disproportionate to the benefit, leaving an award for loss of amenity.',
      },
    ],
  },
  {
    id: 'guide_tort_negligence',
    topic: 'Tort Law',
    title: 'Negligence Problem Roadmap: Duty, Breach, Factual Causation & Remoteness',
    authorLabel: 'Fire Counsel Core Library',
    readMinutes: 5,
    summary:
      'Step-by-step checklist covering Bolam/Bolitho professional breach, "but for" vs. material contribution, and novus actus interveniens.',
    sections: [
      {
        heading: '1. Duty of Care',
        body: 'Check established categories first (Robinson). For omissions, third-party acts, or pure psychiatric/economic harm, examine special control/assumption exceptions and Caparo v Dickman.',
      },
      {
        heading: '2. Standard & Breach',
        body: 'Measure conduct against the reasonable person (Blyth v Birmingham Waterworks), weighing magnitude of risk, seriousness of potential harm (Paris v Stepney), cost of precautions (Latimer), and social utility (Watt).',
      },
      {
        heading: '3. Causation & Intervening Acts',
        body: 'Apply Barnett v Chelsea Hospital ("but for" test), then examine Bonnington Castings (material contribution) or Fairchild (mesothelioma exception) where science cannot isolate a single trigger. Test third-party or claimant interventions for novus actus breaks.',
      },
    ],
  },
];

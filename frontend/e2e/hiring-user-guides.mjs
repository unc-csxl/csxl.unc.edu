import assert from 'node:assert/strict';

// The source is a named capture in a real browser journey. Captions describe
// what the reader should find in that specific screenshot.
const shot = (journey, heading, caption, persona) => ({
  journey,
  heading,
  caption,
  persona
});
const page = (title, instructions, ...screens) => ({
  title,
  instructions,
  screens
});
const section = (title, ...pages) => ({ title, pages });
const group = (subsection, ...pages) =>
  pages.map((p) => ({ ...p, subsection }));

const statuses = [
  [
    'Draft',
    'A coordinator has reserved a placement. The student and instructor see it after release.'
  ],
  [
    'Offer Open',
    'The student can accept or decline through the displayed Eastern deadline.'
  ],
  [
    'Student Accepted',
    'The student accepted. Paid hiring or COMP 227 enrollment confirmation is pending. A verified I-9 can appear with this status while HR finishes the appointment.'
  ],
  [
    'Awaiting I-9 (Section 1)',
    'HR recorded the invitation. The employee’s Section 1 signature is outstanding.'
  ],
  [
    'Awaiting I-9 (Section 2)',
    'Section 1 is signed. Employer certification of Section 2 is outstanding.'
  ],
  [
    'Hiring Completed',
    'HR confirmed this paid appointment, or the coordinator recorded confirmed COMP 227 enrollment.'
  ],
  [
    'Student Declined',
    'The student declined this offer. The coordinator can select another candidate.'
  ],
  [
    'Offer Expired',
    'The response window closed without acceptance. A coordinator can reopen an available placement with a new deadline.'
  ],
  [
    'Offer Withdrawn',
    'The coordinator closed the outstanding offer. The student can see the withdrawal.'
  ],
  [
    'Ended',
    'The recorded effective end date has arrived. The appointment appears in history.'
  ]
];
const statusPage = () => ({
  ...page('What each hiring status means', []),
  table: statuses,
  columns: ['Status in CSXL', 'Meaning']
});
const responsibilities = [
  [
    'Instructor',
    'Review applications, rank preferences and choose desired levels. Once an offer opens, email the student. Verify Hiring Completed on the course roster before assigning TA duties. Forward agreed changes and written resignations to the coordinator.'
  ],
  [
    'Coordinator',
    'Review commitments and staffing, reserve drafts, release individual offers, set deadlines and maintain appointment terms. Record COMP 227 enrollment confirmations, payroll handoffs and corrected resignation dates.'
  ],
  [
    'Student',
    'Apply where required. Review each offer, email the assigned instructor about changes, then accept or decline by its deadline. Follow UNC paperwork instructions and track each appointment in My TA offers.'
  ],
  [
    'HR / payroll',
    'Verify milestones in the UNC I-9 system, record them in CSXL, maintain each paid appointment’s position number and ePAR, and confirm hiring. Process payroll changes in the university system and record the outcome in CSXL.'
  ]
];
const rolesPage = () => ({
  ...page('Who does what', []),
  table: responsibilities,
  columns: ['Role', 'Responsibility']
});
const totals = [
  '**Projected staffing** counts each active appointment, including COMP 227 placements. Active statuses are Draft, Offer Open, Student Accepted, Awaiting I-9 and Hiring Completed. One person can hold multiple appointments.',
  '**Projected cost** adds the semester compensation for those appointments. A credit placement contributes zero pay. A scheduled resignation counts through the inclusive last working day.',
  '**Student Declined, Offer Expired, Offer Withdrawn and Ended** are excluded from both totals. Filtering the course pane changes the displayed rows. The course-row cost still covers the whole active team.'
];

const coordinator = {
  key: 'coordinator',
  persona: 'coordinator',
  title: 'Coordinator Guide',
  limit: 40,
  summary:
    'Turn instructor preferences into offers, monitor responses and staffing, and hand paid appointment changes to payroll.',
  sections: [
    section(
      'Getting started',
      page(
        'Open Hiring Administration and choose a semester',
        [
          'From the home page, select **Administration → Hiring** and choose the semester in **Select Term**. Check the term in the heading before drafting or releasing an offer.',
          'Read across each course row for instructors, enrollment, active hires, projected cost and coverage. Sort by **Course**, **Coverage (Asc)** or **Coverage (Desc)** to review staffing across the term.',
          'Select a course row or its chevron to open the course pane. Expand another course to switch teams.'
        ],
        shot(
          1,
          'Choose the term on Hiring Administration',
          'Cece locates COMP 211 in the semester dashboard.'
        )
      ),
      page(
        'Find a student and check course progress',
        [
          'In the expanded course, use **Status** to narrow the assignments. Read the **Cleared to Work**, **Pending** and **Inactive** groups, then check the individual status, level and deadline.',
          'Find the student under **Instructor Preferences** or in the assignments table. **View Applicants** opens the course’s review board. **+ Assign TA** can find a student by name or PID across the term.',
          'Select a student’s name on an assignment for its history. A check beside a preferred name identifies an active placement in this course.'
        ],
        shot(
          8,
          'Review assignments and instructor selections for COMP 211',
          'Assignments and instructor selections share the expanded course pane.'
        )
      )
    ),
    section(
      'Standard hiring workflow',
      page(
        '1. Review instructor preferences and other commitments',
        [
          'Expand the course and select the candidate under **Instructor Preferences**. The hiring level can already reflect the instructor’s request.',
          'In **Assign TA**, read **Active assignments this term** for other course names, levels and statuses. A **Draft** there is a real reservation. If the workloads conflict, choose **Cancel** and coordinate with the other course before saving.',
          'For a preferred name already checked in this course, select it to locate its existing assignment.'
        ],
        shot(
          1,
          'Read the preferred list before drafting',
          'Maya is preferred for COMP 211.'
        ),
        shot(
          29,
          'Check for a draft in another course',
          'Dana’s COMP 426 dialog lists a private COMP 211 draft.'
        )
      ),
      page(
        '2. Reserve the paid position',
        [
          'For Maya in COMP 211, select **10h UTA** in **Hiring level** and choose **Save Draft**. Hours and compensation come from the selected level. A five-hour preference, for example, can preselect **5h UTA**.',
          'Check the saved row for **Draft**, the intended level and semester compensation. Maya’s example shows 10h UTA and $2,000. A draft is private and has no running response window.',
          'Plan the response date before release. The term default is under **Actions → Edit Term Deadlines**. Review the individual deadline in the next step.'
        ],
        shot(
          1,
          'Assign the preferred applicant',
          'Choose the level in Assign TA.'
        ),
        shot(
          1,
          'Verify the reserved level and pay',
          'Check the saved draft terms.'
        )
      ),
      page(
        '3. Review and release the individual offer',
        [
          'Open the **⋮ Actions** menu on Maya’s draft and choose **Send offer**.',
          'Review **Respond through (Eastern)** and enter the individual deadline if it differs from the term default. Select **Confirm Send offer** to open the response window immediately.'
        ],
        shot(
          1,
          'Open the draft’s actions',
          'The draft’s menu has Send offer highlighted.'
        ),
        shot(
          1,
          'Release the individual offer',
          'Check the deadline before publishing.'
        )
      ),
      page(
        'Verify release and hand notification to the instructor',
        [
          'Return to the course pane. Verify **Offer Open** and the response deadline for the correct student and course. The released assignment also appears on the instructor’s roster.',
          'Let the assigned instructor know the offer is ready. The instructor emails the student. The student can select **Review offer** on the home page or open **Profile → My TA offers**. CSXL does not automatically email the student.'
        ],
        shot(
          1,
          'Verify that the offer is open',
          'Cece verifies release in the course pane.'
        ),
        shot(
          1,
          'Open the offer from the home page',
          'Maya sees the released offer on her own home page.',
          'student'
        )
      ),
      page(
        '4. Monitor the student’s response',
        [
          'Reopen the course and locate the student’s row. **Student Accepted** means the student has personally confirmed the offer. Open the student’s name to review the acceptance record.',
          'A paid acceptance enters HR Onboarding. For a decline or an expired response window, use the replacement or reopening instructions in the exceptions section.'
        ],
        shot(
          1,
          'Find the accepted offer in the course pane',
          'Maya’s response is visible to Cece in COMP 211.'
        )
      ),
      page(
        '5. Follow HR onboarding through completion',
        [
          'After HR records an invitation, follow **Awaiting I-9 (Section 1)** and then **Awaiting I-9 (Section 2)**. After verification the row may read **Student Accepted** until HR confirms this appointment.',
          'HR verifies or initiates the I-9, saves payroll identifiers and records the paid hire. Use the course row or its history to monitor those steps. For COMP 211, confirm that Maya’s individual row reaches **Hiring Completed**.'
        ],
        shot(
          27,
          'Read the coordinator’s grouped assignments',
          'A team can have several I-9 stages at once.'
        ),
        shot(
          1,
          'Verify HR completion from the course',
          'Maya’s individual COMP 211 appointment is complete.'
        )
      )
    ),
    section(
      'Exceptions and additional hiring scenarios',
      page(
        'Backfill drafts from instructor preferences',
        [
          'In the selected term, choose **Actions → Automatic Assignment**. Review the proposed student, course and hiring level for each draft. Students already assigned in the term are skipped. Each course stops when the next unassigned selection exceeds its remaining coverage.',
          'Choose **Create drafts** to save the placements. The results list shows the drafts created. Choose **Close** to return to the course table. Release offers when ready.'
        ],
        shot(
          40,
          'Preview preferred applicants within coverage',
          'Review the proposed courses and levels.'
        ),
        shot(
          40,
          'Read the saved automatic assignments',
          'Check the assignments that were created.'
        )
      ),
      ...group(
        'COMP 227 credit',
        page(
          'Release all drafts for a term',
          [
            'In Hiring, select the semester and choose **Actions → Release all Drafts to Open**. Check the term and the number of draft assignments across its courses.',
            'Review or enter the shared **Respond through (Eastern)** deadline. Choose **Release offers** to open the offers immediately, then contact the students. Cancel returns to Hiring with the drafts still private.'
          ],
          shot(
            39,
            'Open the term-wide release action',
            'Choose the release action for the selected term.'
          ),
          shot(
            39,
            'Confirm the term and response deadline',
            'Review the count and deadline before releasing the offers.'
          )
        ),
        page(
          'Create an appointment for COMP 227 credit',
          [
            'Check the application and instructor preference for course credit. In the teaching course, select the student and the appropriate **via COMP 227** hiring level. Check the level before saving the draft.',
            'Release the offer and set the deadline as in the standard workflow. The student sees course credit as the compensation and must accept this appointment.'
          ],
          shot(
            10,
            'Assign and release the credit placement',
            'The selected hiring level specifies COMP 227 credit.'
          )
        ),
        page(
          'Record confirmed COMP 227 enrollment',
          [
            'After student acceptance, obtain enrollment confirmation from the credit coordinator. On the credit appointment choose **⋮ → Finalize credit**.',
            'Enter the confirmation reference, check the enrollment statement and confirm. The credit appointment moves to **Hiring Completed**. This creates no paid I-9 or payroll case.'
          ],
          shot(
            10,
            'Choose Finalize credit for Maya Student in COMP 211',
            'Open the accepted credit appointment’s menu.'
          ),
          shot(
            10,
            'Record confirmed enrollment',
            'Record the enrollment evidence.'
          )
        )
      ),
      ...group(
        'Creating and managing offers',
        page(
          'Draft a student outside instructor preferences',
          [
            'Expand the teaching course and select **+ Assign TA**. Search for an existing student, or enter their nine-digit **PID** and select **Look up PID**. Verify name and email.',
            'If no account matches, enter first name, last name and email for that PID. Choose the hiring level and **Save Draft**. A direct appointment can be made without a TA application.',
            'Check the reserved student and course before release. A newly created user signs in with the matching campus identity to respond.'
          ],
          shot(
            6,
            'Look up Sam’s existing account',
            'Verify the existing identity.'
          ),
          shot(
            7,
            'Create an account when the PID has no match',
            'The no-match form accepts a new identity.'
          )
        ),
        page(
          'Edit an unissued draft',
          [
            'On the **Draft** row choose **⋮ → Edit assignment**. Select the corrected level and confirm.',
            'Verify the level and compensation on the same draft. Return to the release step when the terms are ready.'
          ],
          shot(
            11,
            'Choose Edit assignment for Maya Student in COMP 211',
            'Choose Edit assignment.'
          ),
          shot(
            11,
            'Correct an unissued draft',
            'The reservation now shows the five-hour level.'
          )
        ),
        page(
          'Remove a draft that will not be offered',
          [
            'Check that the placement still reads **Draft**. Choose **⋮ → Delete draft**, review the student and course, then confirm the deletion.',
            'Verify that the draft disappears from this course. An offer already released has a separate **Withdraw offer** action.'
          ],
          shot(
            11,
            'Choose Delete draft for Maya Student in COMP 211',
            'Choose Delete draft on the reserved placement.'
          ),
          shot(
            11,
            'Remove the draft',
            'Confirm the student and course before deletion.'
          )
        ),
        page(
          'Extend the deadline on an open offer',
          [
            'Find the **Offer Open** row. Select **⋮ → Extend deadline**, set the later Eastern response date and time, then confirm.',
            'Verify the new deadline on the row. Ask the assigned instructor to communicate it to the student, who can respond to the existing offer.'
          ],
          shot(
            14,
            'Choose Extend deadline for Maya Student in COMP 211',
            'Choose Extend deadline.'
          ),
          shot(
            14,
            'Extend the current offer',
            'Set the later response date and time.'
          )
        ),
        page(
          'Withdraw an outstanding offer',
          [
            'When an unanswered placement is no longer available, open its **⋮** menu and select **Withdraw offer**. Verify the student and course, then confirm.',
            'The row becomes **Offer Withdrawn** under **Inactive**. The response window closes. Coordinate with the instructor so the student hears about the change.'
          ],
          shot(
            16,
            'Choose Withdraw offer for Maya Student in COMP 211',
            'Choose Withdraw offer.'
          ),
          shot(
            16,
            'Withdraw the published offer',
            'Confirm withdrawal of the outstanding offer.'
          )
        ),
        page(
          'Handle an expired offer',
          [
            'Use the status filter or **Inactive** to find **Offer Expired**. Check whether the original placement is still available and whether the student should get another response window.',
            'If so, choose **⋮ → Reopen offer**, confirm availability, enter a new Eastern deadline and confirm. Have the instructor notify the student. To offer the opening to someone else, move to the backup procedure.'
          ],
          shot(
            32,
            'Choose Reopen offer for Maya Student in COMP 211',
            'Select Reopen offer on the expired row.'
          ),
          shot(
            32,
            'Reopen an expired offer',
            'Confirm availability and supply a new response deadline.'
          )
        ),
        page(
          'Select a replacement after a decline',
          [
            'Check the original student’s **Student Declined** row and the instructor’s ranked preferences. Select the next available candidate and verify their existing commitments.',
            'Reserve a new draft for the replacement. Preserve the first student’s decision on their own record. The same replacement procedure applies if an offer expired and you choose the backup.'
          ],
          shot(
            8,
            'Select the next preferred applicant',
            'Cece locates Blair after Maya declines.'
          )
        ),
        page(
          'Release the backup offer with a new deadline',
          [
            'On the backup candidate’s draft, select **⋮ → Send offer**. Enter a deadline that gives this student a response window and confirm.',
            'Verify **Offer Open** for the replacement and ask the assigned instructor to email them. The original candidate’s deadline and decision stay with the original offer.'
          ],
          shot(
            8,
            'Choose Send offer for Blair Backup in COMP 211',
            'Select Send offer for Blair’s draft.'
          ),
          shot(
            8,
            'Release Blair’s offer with a new deadline',
            'Blair receives the December 18 deadline.'
          )
        )
      ),
      ...group(
        'Changes to an offer or appointment',
        page(
          'Reassign an offer or appointment to another course',
          [
            'In **Hiring Administration**, expand the current course. On the student’s row, choose **⋮ → Reassign Course**. Select the **Destination course** for this semester and choose **Reassign course**.',
            'For an open offer, the student reviews the new course and instructor contacts by the existing deadline. After acceptance, the original receipt carries over. The hiring level, pay and I-9 progress stay with the appointment.'
          ],
          shot(
            41,
            'Choose Reassign Course for Maya Student in COMP 211',
            'Open the Actions menu on the assignment you want to move.'
          ),
          shot(
            41,
            'Select the destination course',
            'Check the destination course and section before saving.'
          )
        ),
        page(
          'Verify a course reassignment',
          [
            'Expand the destination course, find the student and open **View assignment history**. Each **Course reassigned** entry shows the previous and new courses, who made the move and when.',
            'A paid course move appears in **Payroll changes** once HR has worked on that appointment. HR claims the case and acknowledges the move. An earlier course move updates the offer or appointment directly.'
          ],
          shot(
            41,
            'Verify the course changes in assignment history',
            'Maya’s history records the move before acceptance and the later move during onboarding.'
          )
        ),
        page(
          'Change hours before the student accepts',
          [
            'After the student and instructor agree to revised hours, locate the **Offer Open** row. Choose **⋮ → Change Hiring Level**, select the agreed level, and choose **Save Change**.',
            'Verify the revised terms. The same open offer keeps its deadline and still requires a student response. Tell the instructor the updated offer is ready. HR has no payroll change to process at this stage.'
          ],
          shot(
            3,
            'Open Change Hiring Level',
            'Select Change Hiring Level on the open offer.'
          ),
          shot(
            3,
            'Save the five-hour offer',
            'Change the level from ten hours to five.'
          )
        ),
        page(
          'Change a paid level after acceptance',
          [
            'After agreement with the instructor and student, open the accepted appointment’s **⋮ → Change Hiring Level**, select the level, and **Save Change**. This also applies while the I-9 is underway and after hiring completion.',
            'Check the updated level and **Needs HR processing** on the course row. The existing acceptance and I-9 continue. HR receives a payroll change, and the student can see the current terms.'
          ],
          shot(
            20,
            'Choose Change Hiring Level for Maya Student in COMP 211',
            'Use the existing paid appointment.'
          ),
          shot(
            20,
            'Check the change during onboarding',
            'The adjusted row retains its I-9 stage.'
          )
        ),
        page(
          'Check whether HR processed the hours change',
          [
            'On the course row, **Needs HR processing** means the payroll handoff is open. HR compares the previous and updated level, pay and effective date and updates university payroll.',
            'Reopen the course to check for **HR change processed**, the staff member and the processing date. A credit-level adjustment follows the credit workflow.'
          ],
          shot(
            4,
            'Verify the HR handoff',
            'The change is waiting for payroll.'
          ),
          shot(
            4,
            'Check who processed the change',
            'The course row shows Tatyana’s processing confirmation.'
          )
        )
      ),
      ...group(
        'Special appointment scenarios',
        page(
          'Assign two paid courses to one student',
          [
            'Create one appointment in each teaching course. Review **Active assignments this term** before saving the second draft and check the intended combined load, for example two 0.5 PhD TA appointments.',
            'Release each offer with its own deadline. The student accepts each course individually. HR shares the term I-9 across accepted paid appointments and confirms hiring for each appointment.'
          ],
          shot(
            9,
            'Assign a 0.5 PhD TA to COMP 301',
            'Sam’s second draft displays the existing COMP 210 commitment.'
          )
        ),
        page(
          'Add a paid appointment later in the semester',
          [
            'Open the additional course, locate the returning TA, and review their existing appointment. Draft the new course and level, then release its own offer with a future deadline.',
            'After acceptance, HR inherits any in-progress or verified term I-9 and completes the additional appointment independently. Check its individual status on the new course.'
          ],
          shot(
            19,
            'Add a course to a returning TA’s term',
            'Montek adds a February offer alongside Sam’s completed COMP 210 hire.'
          )
        ),
        page(
          'Manage a paid and a credit appointment together',
          [
            'Create the credit placement in its own teaching course with a **via COMP 227** level. Verify the existing paid course under active assignments.',
            'Release and monitor each appointment separately. HR completes paid onboarding for the paid course. For the credit course, record **Finalize credit** after enrollment is confirmed.'
          ],
          shot(
            31,
            'Add credit alongside a paid appointment',
            'Maya’s existing paid placement and proposed credit level appear together.'
          )
        )
      ),
      ...group(
        'Student resignations',
        page(
          'Record a student’s resignation',
          [
            'Obtain the written notice and confirm the **inclusive last working day** with the instructor. On that course appointment choose **⋮ → Report resignation**.',
            'Enter the notice-received date, inclusive last working day and evidence reference. Confirm and check the end effective date. The appointment remains active through the last working day and ends the following day.'
          ],
          shot(
            5,
            'Report the resignation on the hired appointment',
            'Select Report resignation.'
          ),
          shot(
            5,
            'Record the notice and last working day',
            'Record the dates and the source of the notice.'
          )
        ),
        page(
          'Monitor payroll and correct a reported date',
          [
            'In Hiring Administration, find the resignation under **Needs HR action**. Read the case owner, dates and outcome. Use **Include resolved cases** to find a completed instruction.',
            'If corrected evidence changes the last working day, select **Correct case**, enter the corrected inclusive date and reason, and confirm. A previously resolved correction reopens for HR to claim, update payroll and resolve again.'
          ],
          shot(
            24,
            'Monitor the payroll outcome on a resignation',
            'Check the case that HR resolved.'
          ),
          shot(
            24,
            'Correct the inclusive last day',
            'Document the corrected date and supporting evidence.'
          )
        )
      )
    ),
    section(
      'Quick reference and additional features',
      statusPage(),
      rolesPage(),
      page(
        'Read staffing and cost totals',
        totals,
        shot(
          27,
          'Filter to expired offers and read the course budget',
          'The course-row cost still includes every active assignment when the pane is filtered.'
        )
      ),
      page(
        'Review appointment and offer history',
        [
          'Expand the teaching course and select the student’s **name** on the appointment. Read the current terms and dated events to identify who drafted, released, accepted or changed this appointment.',
          'Expand **Offer versions** to compare published terms, response deadlines and recorded decisions. Open payroll cases for their separate processing evidence and outcome.'
        ],
        shot(
          1,
          'Read the appointment and its offer history',
          'Cece expands Offer versions on Maya’s completed appointment to see the terms she accepted.'
        )
      )
    )
  ]
};

const instructor = {
  key: 'instructor',
  persona: 'instructor',
  title: 'Instructor Guide',
  limit: 6,
  summary:
    'Rank TA applicants, notify students when their offers open, and verify each course appointment before assigning work.',
  sections: [
    section(
      'Submitting TA preferences',
      page(
        'Open your course and review applications',
        [
          'From **My Courses**, choose **Hiring**. Before any assignments are released, **Preferences** opens first. The **Assignments** tab explains why the roster may be empty and shows typical staffing when enrollment is available. Once an assignment is released, **Assignments** opens first.',
          'Open an applicant’s card to review their application, ranked courses, and **Desired hiring level**. The default is the standard level for their classification. Choose an available alternate load when appropriate, then close the details.'
        ],
        shot(
          1,
          'Open Hiring from My Courses',
          'Open COMP 211 from its course card.'
        ),
        shot(
          2,
          'Choose five hours in the applicant details',
          'Select the desired hiring level in the application.'
        )
      ),
      page(
        'Submit your ranked preferences',
        [
          'Drag candidates from **Not Processed** into **Preferred** or **Not Preferred**. In **Preferred**, put your first choice at the top, followed by alternates in the order you would hire them.',
          'Dropping a card or changing its order saves the preference to the coordinator. Reopen the board to check the ranking and any non-default load. Ranking a student is a preference. The coordinator still has to draft and release an offer.'
        ],
        shot(
          8,
          'Rank the first choice and the backup',
          'Ina puts Maya first and Blair next for COMP 211.'
        )
      )
    ),
    section('Notifying students of offers', {
      ...page(
        'Email the student when the offer opens',
        [
          'Open **Hiring → Assignments** for your course. Once the row reads **Offer Open**, email the student at the address in the **Email** column. Include the course and its **Offer Deadline**. The offer appears in the student’s CSXL profile. CSXL does not send an automatic offer email.'
        ],
        shot(
          1,
          'See the released assignment',
          'The released row gives Ina the deadline for Maya’s offer.'
        )
      ),
      letter: [
        'Congratulations! You have been offered a teaching assistant position for COMP [XXX] for the upcoming semester.',
        'Please log in to the CSXL and navigate to your profile to review and accept your offer by **[DEADLINE]**. If you do not accept your offer by this deadline, it will automatically expire.',
        'Please note that accepting your offer does not complete the hiring process. You may not begin working until you have been cleared to do so by HR. You can find additional information about the hiring process and track your hiring status through the CSXL.',
        'I look forward to working with you next semester!'
      ]
    }),
    section(
      'Monitoring hiring progress',
      {
        ...page(
          'Verify the individual appointment before work begins',
          [
            'From **My Courses → Hiring → Assignments**, find the student by name. Read the **Status** cell on the correct course row. Select the name or row to review the dated assignment history.',
            'The **Cleared to Work** group can already contain someone awaiting Section 2. Check the individual **Hiring Completed** status before assigning duties. On this roster, Jules has reached that status and Robin is awaiting Section 2.'
          ],
          shot(
            27,
            'Read hiring progress across the team',
            'Compare the individual status badges on Ina’s COMP 590 team.'
          )
        ),
        warning:
          "IMPORTANT: Students may not begin working until their individual hiring status in the CSXL is “Hiring Completed.” It is the instructor's responsibility to verify this status before allowing a student to begin any TA-related duties."
      },
      statusPage()
    )
  ]
};

export function userGuides(reports) {
  const journeys = new Map(
    reports.map((r) => [Number(r.slug.split('-')[0]), r])
  );
  return [payroll, coordinator, instructor].map((guide) => {
    let number = 1; // The cover also contains the linked contents.
    const sections = guide.sections.map((part) => ({
      ...part,
      pages: part.pages.map((p) => {
        const screens = p.screens.map((ref) => {
          const matches = journeys
            .get(ref.journey)
            ?.steps.filter(
              (s) =>
                s.heading === ref.heading &&
                s.persona === (ref.persona ?? guide.persona)
            );
          assert.equal(
            matches?.length,
            1,
            guide.title + ' / ' + p.title + ' / ' + ref.heading
          );
          const step = matches[0];
          return { ...step, caption: ref.caption };
        });
        if (guide.persona === 'coordinator') {
          for (const [i, screen] of screens.entries()) {
            if (screen.dialogAction) {
              assert.equal(
                screens[i - 1]?.menuItem,
                screen.dialogAction,
                'Show the Actions menu before ' + screen.heading
              );
            }
          }
        }
        return { ...p, screens, number: ++number };
      })
    }));
    assert.ok(
      guide.limit === undefined || number <= guide.limit,
      guide.title + ' exceeds ' + guide.limit + ' pages'
    );
    return { ...guide, sections, pageCount: number };
  });
}

const payroll = {
  key: 'payroll',
  persona: 'hr',
  title: 'Payroll Guide',
  summary:
    'Process accepted paid TA appointments, record I-9 milestones and complete payroll changes for the selected semester.',
  sections: [
    section(
      'Getting started',
      page(
        'Access HR Onboarding',
        [
          'Sign in to CSXL at **csxl.unc.edu**. On the home page, find **Administration** in the left navigation menu and click **Hiring**.',
          'On the Hiring Administration page, use **Select Term** to choose the semester you are processing. Click **HR Onboarding**.'
        ],
        shot(
          1,
          'Open Hiring from the home page',
          'Click **Hiring** under **Administration** in the left menu.'
        ),
        shot(
          1,
          'Open HR Onboarding for Spring 2027',
          'Choose **Spring 2027**, then click **HR Onboarding**.'
        )
      ),
      page(
        'Understand the HR Onboarding page',
        [],
        shot(
          1,
          'Tour the HR Onboarding page',
          'Use the numbered controls to work with appointments in the selected semester.'
        )
      ),
      {
        ...page(
          'Understand the appointment table',
          [
            'Each row represents one appointment. Match the student, course and hiring level before updating a row.'
          ],
          shot(
            1,
            'Find the accepted appointment',
            'Read across Maya’s **COMP 211** row to see her progress and the actions available to HR.'
          )
        ),
        columns: ['Column', 'What you can do or see'],
        table: [
          [
            'Student / PID',
            'Identify the student. Click the student’s name to open the appointment history.'
          ],
          [
            'Course / level',
            'Check the course and hiring level for this appointment.'
          ],
          [
            'Hiring status',
            'See how far the appointment has progressed through hiring.'
          ],
          [
            'I-9 stage',
            'Check the student’s I-9 progress and open the stage menu to record the next milestone.'
          ],
          [
            'Position number',
            'Enter the UNC position number assigned to this appointment.'
          ],
          ['ePAR', 'Enter the ePAR for this appointment.'],
          [
            'Mark Complete',
            'Click Hired when HR is ready to confirm hiring for this appointment.'
          ]
        ]
      },
      page(
        'Search and filter the appointment queue',
        [
          'The tab badges cover the whole term. **Appointments** counts paid appointments awaiting hire. **Payroll changes** counts unresolved cases. A white check in a green circle means the queue is clear.',
          'Use **Search** for a name, PID or payroll ID. For a student with several rows, match the course and hiring level.',
          'Open **Filters**. Set **Hiring status** or **I-9 stage**, then narrow by **Assigned instructor** or **Course**. **Appointment type** controls paid and COMP 227 visibility. **Missing position number or ePAR** finds rows missing either value.',
          'Select **Apply filters** and read the chips above the table. Remove an individual chip to widen the queue. Clear a status filter before advancing an appointment you want to keep in view.'
        ],
        shot(
          1,
          'Narrow the appointment queue',
          'Select the course, instructor and hiring status, then click **Apply filters**.'
        ),
        shot(
          1,
          'Find the accepted appointment',
          'Match the filtered result to Maya’s PID and her **COMP 211** appointment.'
        )
      )
    ),
    section(
      'Standard hiring workflow',
      {
        ...page('Meet Maya', [
          '**Maya accepts** her TA offer in CSXL.',
          '**HR** sends the I-9 invitation through UNC and records it in CSXL.',
          '**Maya** signs Section 1. **HR** records her signature.',
          '**An authorized preparer** certifies Section 2. **HR** records the certification.',
          '**HR** enters the position number and ePAR for COMP 211.',
          '**HR** confirms that hiring is complete for this appointment.'
        ]),
        intro:
          'Maya is an undergraduate who has accepted a **10-hour-per-week TA position for COMP 211** through CSXL. She needs a new I-9 for this employment. Follow her accepted appointment through HR onboarding to **Hiring Completed**.'
      },
      page(
        '1A. Locate the accepted appointment',
        [
          'Once the student accepts, open **Appointments** in HR Onboarding. Enter the student’s name or PID in **Search**. In this example, enter **Maya Student**.',
          'Find **COMP 211 · 10h UTA** on Maya’s row. Verify that **Hiring status** reads **Student Accepted** and **I-9 stage** reads **Needs review**.'
        ],
        shot(
          1,
          'Locate Maya by name on Appointments',
          'Find Maya’s name and COMP 211 in the search results, then check the two status columns.'
        )
      ),
      page(
        '1B. Review the appointment history',
        [
          'To see when the offer was released and when Maya accepted it, click **Maya Student** in the **Student / PID** column.',
          'Read the dated events in **Assignment history**. Click **Close history** to return to Appointments.'
        ],
        shot(
          1,
          'Open history from the student name',
          'Click **Maya Student** on the COMP 211 row.'
        ),
        shot(
          1,
          'Review the appointment before processing',
          'Find **Offer opened** and **Student accepted** in the history, then click **Close history**.'
        )
      ),
      page(
        '2A. Send the I-9 invitation through UNC',
        [
          'Review Maya’s employment records. She needs a new I-9, so send her the invitation through **UNC’s electronic I-9 system**.',
          'Return to **Appointments** in CSXL. On Maya’s COMP 211 row, click **Needs review** in the **I-9 stage** column and select **Record invitation sent**. CSXL only records the invitation. Maya receives the invitation email from UNC.'
        ],
        shot(
          1,
          'Choose Record invitation sent',
          'Click **Needs review**, then select **Record invitation sent** on Maya’s row.'
        )
      ),
      page(
        '2B. Confirm the invitation and check the dates',
        [
          'Enter Maya’s **First paid workday**. CSXL suggests a **Section 2 deadline** three weekdays later. Review the date and adjust it if the applicable UNC deadline differs.',
          'Click **Confirm Record invitation sent**. Check for **Awaiting I-9 (Section 1)** and **Invitation sent**. HR is now waiting for Maya to complete Section 1.'
        ],
        shot(
          1,
          'Record the invitation sent through UNC',
          'Enter January 11 as the first paid workday and review the suggested January 14 deadline.'
        ),
        shot(
          1,
          'Verify the invitation on the appointment',
          'Check that the row shows **Invitation sent** and Maya’s Section 1 due date.'
        )
      ),
      page(
        '3A. Record Maya’s Section 1 signature',
        [
          'After Maya completes and signs Section 1, verify her signature in **UNC’s electronic I-9 system**.',
          'Return to **Appointments** in CSXL and find Maya’s row. In the **I-9 stage** column, click **Invitation sent** and select **Record Section 1 signed**.'
        ],
        shot(
          1,
          'Choose Record Section 1 signed',
          'Open **Invitation sent** on Maya’s row and select **Record Section 1 signed**.'
        )
      ),
      page(
        '3B. Confirm completion of Section 1',
        [
          'Review the first paid workday and Section 2 deadline. Adjust the dates if needed. HR updates the deadline to **January 15** in this example.',
          'Make sure the box confirming Maya signed Section 1 in UNC’s system is checked, then click **Confirm Record Section 1 signed**. Verify **Awaiting I-9 (Section 2)**, **Section 1 signed** and the deadline on her row.',
          'Maya and her instructor can now see that she is cleared to begin work on her authorized appointment start date. Section 2 and the remaining hiring paperwork are still due.'
        ],
        shot(
          1,
          'Record Maya’s Section 1 signature',
          'Check the signature confirmation and click **Confirm Record Section 1 signed**.'
        ),
        shot(
          1,
          'Check work clearance after Section 1',
          'Find **Section 1 signed** and the January 15 Section 2 deadline on Maya’s row.'
        )
      ),
      page(
        '4A. Record Section 2 certification',
        [
          'Once an authorized preparer completes and certifies Section 2 in UNC’s electronic I-9 system, verify that certification.',
          'In **Appointments**, locate Maya’s COMP 211 row. Click **Section 1 signed** in the **I-9 stage** column and choose **Record Section 2 certified**.'
        ],
        shot(
          1,
          'Choose Record Section 2 certified',
          'Open **Section 1 signed** and select **Record Section 2 certified**.'
        )
      ),
      page(
        '4B. Confirm Section 2 certification',
        [
          'Review the confirmation window. Make sure the box confirming that an authorized preparer certified Section 2 in UNC’s system is checked. Click **Confirm Record Section 2 certified**.',
          'Verify **Section 2 certified** on the row. The hiring status returns to **Student Accepted** because Maya’s I-9 is complete and her accepted COMP 211 appointment is waiting for HR’s final hiring confirmation.'
        ],
        shot(
          1,
          'Record Section 2 certification',
          'Confirm the employer’s certification, then click **Confirm Record Section 2 certified**.'
        ),
        shot(
          1,
          'Verify Section 2 on the appointment',
          'Read **Student Accepted** alongside **Section 2 certified** on the same appointment.'
        )
      ),
      page(
        '5. Enter and save position number and ePAR',
        [
          'Enter payroll information as it becomes available, including while the I-9 is in progress. Each appointment has its own identifiers, even when a student holds several jobs.',
          'Find Maya’s COMP 211 appointment. Enter **000731** in **Position number** and **EP-211** in **ePAR**. Preserve leading zeros.',
          'Click **Save 1 appointment** and check the saved count. You can edit several rows before saving them together.'
        ],
        shot(
          1,
          'Save Maya’s position number and ePAR',
          'Enter both identifiers on Maya’s row, then click **Save 1 appointment**.'
        ),
        shot(
          1,
          'Check the payroll save confirmation',
          'Look for **Saved 1 of 1 appointments** above the table.'
        )
      ),
      page(
        '6A. Mark Maya as hired',
        [
          'Once HR has completed the hiring requirements for Maya’s COMP 211 appointment, find her on **Appointments**. In the **Mark Complete** column, click **Hired**.',
          'Review **Section 2 certified**, position number **000731** and ePAR **EP-211** in the confirmation window. Click **Confirm Student Hired**.'
        ],
        shot(
          1,
          'Find Hired in the Mark Complete column',
          'Click **Hired** at the right of Maya’s appointment row.'
        ),
        shot(
          1,
          'Confirm hiring for COMP 211',
          'Check the saved details for COMP 211, then click **Confirm Student Hired**.'
        )
      ),
      page(
        '6B. Verify hiring completion',
        [
          'Find the green **Hiring Completed** badge on Maya’s COMP 211 row. Her I-9 stage remains **Section 2 certified**, and her saved position number and ePAR are visible.',
          'Maya can see the completed hire in **My TA Offers**. Her instructor can see it on the course roster, and the coordinator can see it in Hiring Administration.'
        ],
        shot(
          1,
          'Verify the completed hire',
          'Verify **Hiring Completed** beside **Section 2 certified**, **000731** and **EP-211**.'
        )
      )
    ),
    section(
      'Exceptions and additional hiring scenarios',
      ...group(
        'Variations on the standard workflow',
        page(
          'When the hiring confirmation flags missing information',
          [
            'Click **Hired** to review what is on file. If the I-9 still needs verification, **Confirm Student Hired** is disabled. Click **Cancel**, verify the milestone in UNC’s I-9 system, then record Section 2 certification or confirm an existing I-9 in CSXL.',
            'A missing position number or ePAR appears in red. Return to the table to enter and save available identifiers. With a verified I-9, you can confirm hiring and enter an outstanding payroll identifier later.'
          ],
          shot(
            1,
            'Review an appointment before I-9 verification',
            'The I-9 still reads **Section 1 signed**. Click **Cancel** to return to the row and record the remaining milestone once UNC has certified it.'
          )
        ),
        page(
          'An existing UNC I-9 covers the student',
          [
            'Check continuity of employment and any applicable reverification in the UNC system. From **Needs review**, choose **Confirm existing I-9**, verify the statement and confirm.',
            'Check for **Existing I-9 confirmed** on the row. Use **Hired** to finish the appointment. In this example only ePAR is missing and the confirmation is available.'
          ],
          shot(
            35,
            'Confirm that the appointment needs no new I-9',
            'Confirm the existing record.'
          ),
          shot(
            35,
            'Review a hire with a missing ePAR',
            'The red ePAR warning identifies the outstanding identifier.'
          )
        ),
        page(
          'Confirm existing I-9 records in bulk',
          [
            'Select the paid appointments and choose **Confirm existing I-9**. Check the names and PIDs of the returning students against their current UNC records, including continuity of employment and any applicable reverification.',
            'Review how many appointments are covered, including those outside the current filters. Students whose I-9 is already in progress or verified are skipped. Confirm, then check for **Existing I-9 confirmed**. Use **Hired** separately when each appointment is ready.'
          ],
          shot(
            38,
            'Select the returning students’ appointments',
            'The bulk actions appear above the selected course rows.'
          ),
          shot(
            38,
            'Review the existing I-9 records in bulk',
            'The preview identifies the students, covered appointments and skipped selections.'
          )
        ),
        page(
          'One student has multiple paid appointments',
          [
            'Check the student and courses in the queue. Use the row checkboxes or the page checkbox, then **Record invitations** to preview unique students and covered appointments. Confirm invitations already sent through UNC.',
            'I-9 milestones apply to the student’s accepted paid appointments in this term, including rows outside the current filters. Save payroll identifiers and confirm hiring separately for each course.'
          ],
          shot(
            9,
            'Select the appointments and open Record invitations',
            'Two Sam Scholar rows are selected.'
          ),
          shot(
            9,
            'Record one invitation for both appointments',
            'The preview lists one student and two appointments.'
          )
        ),
        page(
          'A student accepts an additional paid appointment later',
          [
            'Locate the new course row after acceptance. An I-9 already underway carries its current section to the additional paid appointment.',
            'When the term I-9 is verified, the new appointment shows **Student Accepted** with its verified stage. Review the new course’s payroll information and choose **Hired** for this appointment.'
          ],
          shot(
            19,
            'Approve the later job individually',
            'Sam’s February COMP 301 hire uses his verified term I-9.'
          )
        ),
        page(
          'A student serves for COMP 227 credit',
          [
            'Credit-only appointments are outside the default paid queue. To look one up, open **Filters → Appointment type** and include COMP 227 credit.',
            'The row shows **Course credit**. The coordinator records confirmed enrollment. Credit-only work creates no I-9, payroll ID or hiring-confirmation task for HR.'
          ],
          shot(
            10,
            'Verify that credit needs no paid onboarding',
            'Maya’s credit appointment is visible for reference.'
          )
        ),
        page(
          'A student holds both paid and credit appointments',
          [
            'Include both appointment types in **Filters** and locate the same student on both course rows.',
            'Record the I-9 and payroll identifiers on the paid appointment. The credit appointment follows enrollment confirmation separately. Switching back to paid-only returns you to the payroll queue.'
          ],
          shot(
            31,
            'Check the credit placement alongside a paid I-9',
            'One of Maya’s rows awaits an I-9 and the other is for course credit.'
          )
        )
      ),
      ...group(
        'Course reassignments and changes to hours',
        page(
          'Claim and acknowledge a course reassignment',
          [
            'In **HR Onboarding → Payroll changes**, find the **Course reassignment** for the student. It appears when a paid appointment moves after HR work has begun. Select **Claim**, then **Confirm Claim**.',
            'Compare **Previous course** and **New course**, then select **Acknowledge course change**. The student’s acceptance and hiring level carry over. Use **Include resolved cases** to see who acknowledged the move and when.'
          ],
          shot(
            41,
            'Claim the course reassignment',
            'The unclaimed case identifies the previous and new courses.'
          ),
          shot(
            41,
            'Acknowledge the course reassignment',
            'The case owner can acknowledge the move.'
          )
        ),
        page(
          'Process a change in paid hours',
          [
            'In **Payroll changes → Needs HR action**, find the **Hiring level change** for the student and course. Compare the previous and updated levels, hours, semester compensation and effective date.',
            'Select **Claim** and confirm. Update the university payroll record for that date, then select **Mark as Processed**. Process earlier hiring level changes for the same appointment first. The processed record identifies who completed it and when.'
          ],
          shot(
            4,
            'Process the February 4 payroll change',
            'Maya’s record compares the ten-hour and five-hour terms.'
          )
        )
      ),
      ...group(
        'Student resignations',
        page(
          'Claim the resignation and resolve payroll',
          [
            'Open **Payroll changes**. Find the student’s resignation, check the instruction, last working day and effective date, then choose **Claim** and confirm. An optional follow-up date keeps the case on your list.',
            'Process the authorized end in university payroll. In CSXL, choose **Resolve**, enter the payroll outcome or reference with the inclusive last paid day, and select **Confirm Resolve**.'
          ],
          shot(
            5,
            'Claim the resignation for payroll',
            'Review the instruction before claiming.'
          ),
          shot(
            5,
            'Record the payroll outcome',
            'Document what was completed in university payroll.'
          )
        )
      ),
      ...group(
        'Additional payroll scenarios',
        page(
          'Set a follow-up or take over a case',
          [
            'On a case you own, select **Set follow-up**, enter the **Next follow-up date**, then confirm. The case stays unresolved.',
            'To take over a colleague’s claimed case, select **Take over**, enter the handoff reason and confirm. Verify the updated case owner and follow-up date before processing.'
          ],
          shot(
            23,
            'Set a follow-up on an unresolved case',
            'Set the next date on Tatyana’s case.'
          ),
          shot(
            23,
            'Take over a claimed case',
            'Ashleigh documents why she is taking ownership.'
          )
        ),
        page(
          'Process a corrected resignation date',
          [
            'A coordinator’s correction reopens the case. In **Payroll changes**, check the revised last working day, effective date and supporting evidence.',
            'Claim the reopened instruction, correct the university payroll record, then **Resolve** with a new payroll outcome. The earlier outcome alone does not close the correction.'
          ],
          shot(
            24,
            'Process the reopened correction',
            'The corrected instruction is Open and can be claimed again.'
          )
        ),
        page(
          'Find previously resolved cases',
          [
            'Open **Payroll changes** in the appropriate term and check **Include resolved cases**.',
            'Locate the student and course. Read the payroll outcome and open **Case details and evidence** for the supporting record. Clear the checkbox to return to outstanding work.'
          ],
          shot(
            23,
            'Find a previously resolved payroll case',
            'The resolved case shows its owner and payroll outcome.'
          )
        )
      )
    ),
    section(
      'Quick reference and additional features',
      statusPage(),
      rolesPage(),
      page('Which appointments count toward staffing and cost?', totals),
      page(
        'Review the appointment and offer history',
        [
          'In **Appointments**, select the student’s name on the relevant course row. Read the current status, I-9 stage and dated activity from release through acceptance, hiring and subsequent changes.',
          'Expand **Offer versions** to check what the student accepted and when. For a payroll outcome or correction reference, open the case under **Payroll changes**.'
        ],
        shot(
          1,
          'Read Maya’s accepted offer version',
          'Tatyana checks Maya’s signed hiring level, semester pay and recorded response.'
        )
      )
    )
  ]
};

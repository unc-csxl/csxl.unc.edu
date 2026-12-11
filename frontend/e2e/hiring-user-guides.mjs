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
          shot(41, 'Choose Reassign Course for Maya Student in COMP 211', 'Open the Actions menu on the assignment you want to move.'),
          shot(41, 'Select the destination course', 'Check the destination course and section before saving.')
        ),
        page(
          'Verify a course reassignment',
          [
            'Expand the destination course, find the student and open **View assignment history**. Each **Course reassigned** entry shows the previous and new courses, who made the move and when.',
            'A paid course move appears in **Payroll changes** once HR has worked on that appointment. HR claims the case and acknowledges the move. An earlier course move updates the offer or appointment directly.'
          ],
          shot(41, 'Verify the course changes in assignment history', 'Maya’s history records the move before acceptance and the later move during onboarding.')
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
      number <= guide.limit,
      guide.title + ' exceeds ' + guide.limit + ' pages'
    );
    return { ...guide, sections, pageCount: number };
  });
}

const payroll = {
  key: 'payroll',
  persona: 'hr',
  title: 'Payroll Guide',
  limit: 30,
  summary:
    'Process accepted paid TA appointments, record I-9 milestones and complete payroll changes for the selected semester.',
  sections: [
    section(
      'Getting started',
      page(
        'Open HR Onboarding for the semester',
        [
          'From the CSXL home page, choose **Administration → Hiring**. In **Select Term**, choose the semester, then select **HR Onboarding**.',
          'Check the term in the onboarding header. Use **Appointments** for hiring, I-9 stages and payroll IDs. Use **Payroll changes** for changes to hours, resignations and follow-ups.'
        ],
        shot(
          1,
          'Open HR Onboarding for Spring 2027',
          'Select the term, then open HR Onboarding.'
        )
      ),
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
          'Choose criteria in the filter dialog.'
        ),
        shot(
          1,
          'Find the accepted appointment',
          'The applied filters identify Maya’s COMP 211 row.'
        )
      )
    ),
    section(
      'Standard hiring workflow',
      page(
        '1. Locate the accepted appointment',
        [
          'In **Appointments**, find Maya Student by PID. Check **COMP 211**, **10h UTA** and **Student Accepted**. The I-9 stage is **Needs review**.',
          'Select the student’s name to review the release and dated acceptance. Close the history to return to the appointment.'
        ],
        shot(
          1,
          'Review the appointment before processing',
          'Maya’s appointment history records her acceptance.'
        )
      ),
      page(
        '2. Send and record the I-9 invitation',
        [
          'Send the invitation through UNC’s electronic I-9 system. In CSXL, open **Needs review** in the I-9 stage column and choose **Record invitation sent**.',
          'Enter the **First paid workday**. **Section 2 deadline** fills in three weekdays later. Keep it or enter the applicable date. Choose **Confirm Record invitation sent**.',
          'Verify **Awaiting I-9 (Section 1)** in Hiring status and **Invitation sent** in I-9 stage.'
        ],
        shot(1, 'Choose Record invitation sent', 'Open the stage menu.'),
        shot(
          1,
          'Record the invitation sent through UNC',
          'A January 11 start fills in a January 14 deadline.'
        )
      ),
      page(
        '3. Record the Section 1 signature',
        [
          'Verify the employee’s signature in the UNC I-9 system. In CSXL, open the **Invitation sent** menu and select **Record Section 1 signed**.',
          'Review the confirmation and the Section 2 deadline. In this example HR changes the deadline to January 15. Confirm the signature.',
          'On Maya’s row, verify **Awaiting I-9 (Section 2)**, **Section 1 signed** and the deadline. The student can also see the outstanding deadline in My TA offers.'
        ],
        shot(
          1,
          'Record Maya’s Section 1 signature',
          'Review the deadline before confirming.'
        ),
        shot(
          1,
          'Check work clearance after Section 1',
          'The appointment now awaits Section 2.'
        )
      ),
      page(
        '4. Record Section 2 certification',
        [
          'Verify that an authorized preparer certified Section 2 in the UNC I-9 system. Open **Section 1 signed** on Maya’s row and choose **Record Section 2 certified**.',
          'Check the certification statement, confirm, and return to the row. The I-9 stage reads **Section 2 certified**. The hiring status returns to **Student Accepted** until HR confirms this appointment.'
        ],
        shot(
          1,
          'Record Section 2 certification',
          'Record the employer certification.'
        )
      ),
      page(
        '5. Enter and save position number and ePAR',
        [
          'Enter the **Position number** and **ePAR** for this student and course as each becomes available. Preserve leading zeros. You may edit several appointments before saving.',
          'Choose **Save 1 appointment** or the corresponding multi-row save button. Check the saved count and reopen the queue to verify the values. Maya’s saved identifiers are **000731** and **EP-211**.'
        ],
        shot(
          1,
          'Save Maya’s position number and ePAR',
          'Maya’s two identifiers are entered on the certified COMP 211 row.'
        )
      ),
      page(
        '6. Confirm that the student is hired',
        [
          'Choose **Hired** in the **Mark Complete** column. Review the saved I-9 status, position number and ePAR for this appointment. Save pending payroll edits in the table first if they should appear here.',
          'A missing field appears in red. An unverified I-9 blocks confirmation. Section 2 certification or confirmation of an existing I-9 enables it. A missing payroll ID is flagged and can be entered later.',
          'Select **Confirm Student Hired**. Verify **Hiring Completed** on the same appointment.'
        ],
        shot(
          1,
          'Confirm hiring for COMP 211',
          'Review the saved record and confirm.'
        ),
        shot(
          1,
          'Verify the completed hire',
          'The COMP 211 row now reads Hiring Completed.'
        )
      )
    ),
    section(
      'Exceptions and additional hiring scenarios',
      ...group(
        'Variations on the standard workflow',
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
          shot(41, 'Claim the course reassignment', 'The unclaimed case identifies the previous and new courses.'),
          shot(41, 'Acknowledge the course reassignment', 'The case owner can acknowledge the move.')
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

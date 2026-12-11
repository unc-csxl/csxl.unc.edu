import assert from 'node:assert/strict';

// A number uses all of that persona's screens in one Playwright journey.
// Use named steps when a journey teaches several chapters.
function from(journey, ...headings) {
  return { journey, headings };
}

function chapter(title, context, ...sources) {
  return { title, context, sources };
}

const books = [
  {
    key: 'student',
    title: 'Student Stories',
    summary:
      'Apply for a TA position, decide how to respond to an offer, and follow your appointment through hiring and changes during the semester.',
    main: [
      chapter(
        'From application to hired with a new I-9',
        'Maya applies for paid work in COMP 211. Ina selects her and Cece releases a ten-hour offer. Follow Maya from the application and home-page notification through her response, university paperwork, and final confirmation.',
        1
      ),
      chapter(
        'Decline a TA offer',
        'Maya applies and receives the first COMP 211 offer. She reviews the terms and records her final decision.',
        from(
          8,
          'Apply for the COMP 211 appointment',
          'Open the offer before declining',
          'Decline the first offer',
          'Check the decline receipt'
        )
      ),
      chapter(
        'Ask for a change before accepting',
        'Maya wants five hours instead of ten. She emails Ina using the contact on the open offer. Ina agrees and emails Cece, who updates the offer in CSXL. Maya returns to the same offer to respond.',
        3
      ),
      chapter(
        'When an offer expires',
        'Maya leaves her offer unanswered. After the response window closes, she uses her profile to find the expired appointment and instructor contact.',
        37
      ),
      chapter(
        'Return with an I-9 already on file',
        'Maya accepts a paid appointment. HR checks her existing UNC employment record and confirms that it covers the term, then completes hiring for COMP 211.',
        35
      ),
      chapter(
        'Change hiring level during the semester',
        'Several weeks into her ten-hour appointment, Maya asks Ina to reduce her hours. See where she finds Ina’s email and how the updated level, pay, and original acceptance appear together.',
        4
      ),
      chapter(
        'Resign during the semester',
        'Maya emails her instructor her last working day. Cece records the resignation and HR updates payroll. Maya follows the appointment from her final working day into her hiring history.',
        5
      )
    ],
    extra: [
      chapter(
        'Find My TA offers through your profile',
        'Maya uses her profile to return to her offers from the home page.',
        34
      ),
      chapter(
        'Accept a five-hour offer from the outset',
        'Ina requested a half-load appointment. Maya checks the five-hour level and semester pay on her offer and on the completed hire.',
        2
      ),
      chapter(
        'Receive a direct PhD offer',
        'Sam already has a CSXL account. Montek assigns him to COMP 301 without a TA application. Sam makes his own decision.',
        6
      ),
      chapter(
        'Find a direct offer on your first sign-in',
        'Montek creates Riley’s profile while drafting a direct MS appointment. Riley signs in with the matching campus identity and finds the offer.',
        7
      ),
      chapter(
        'Receive a backup offer with a new deadline',
        'After another student declines, Blair receives a separate COMP 211 offer and its own response deadline.',
        from(
          8,
          'Review the backup offer after the first deadline',
          'Check the backup appointment after acceptance'
        )
      ),
      chapter(
        'Accept two paid half-load appointments',
        'Sam receives two separate PhD offers. Each requires a response. One term I-9 covers both paid appointments.',
        9
      ),
      chapter(
        'Serve for COMP 227 credit',
        'Maya applies for course credit and waits for the department to confirm enrollment.',
        10
      ),
      chapter(
        'Submit a decision at the exact cutoff',
        'Maya opens the confirmation before the deadline and submits at midnight Eastern. She reloads the offer to see the result.',
        15
      ),
      chapter(
        'Respond after a deadline extension',
        'Cece extends the deadline on Maya’s open offer. Maya can respond within the new window.',
        14
      ),
      chapter(
        'Refresh an offer that changed in another tab',
        'Maya has an old decision dialog open when Cece changes her terms. CSXL prompts her to reload.',
        13
      ),
      chapter(
        'See a withdrawn offer',
        'The department withdraws Maya’s open offer before she responds.',
        16
      ),
      chapter(
        'Find the receipts for a reopened offer',
        'Reese initially declines. Cece reopens the placement with a new response deadline, and Reese accepts the new offer.',
        17
      ),
      chapter(
        'Accept another job while an I-9 is underway',
        'Sam accepts a second paid appointment after HR has initiated his term I-9.',
        18
      ),
      chapter(
        'Accept another job after I-9 verification',
        'Sam accepts another paid position after his I-9 has been verified. The new appointment still requires its own hiring confirmation.',
        19
      ),
      chapter(
        'Continue onboarding after a level change',
        'Cece changes Maya’s level after acceptance while her I-9 is underway.',
        20
      ),
      chapter(
        'Check an increase in hours after hiring',
        'Maya’s paid appointment increases from five to ten hours. She can compare the change with her signed acceptance.',
        21
      ),
      chapter(
        'See the end of a credit placement',
        'The coordinator records the end of a COMP 227 placement. Maya sees the change in her appointment history.',
        22
      ),
      chapter(
        'End one of two paid appointments',
        'One of Sam’s two jobs ends. He checks that his other course appointment is still active.',
        25
      )
    ]
  },
  {
    key: 'instructor',
    title: 'Instructor Stories',
    summary:
      'Review applicants, record the hiring levels you want, and follow the progress of the teaching assistants assigned to your courses.',
    main: [
      chapter(
        'Review applicants and rank your Preferred column',
        'Ina opens Hiring from My Courses, reviews an application, and places Maya in Preferred. With two applicants she ranks the first choice and the backup.',
        from(
          1,
          'Open Hiring from My Courses',
          'Review Maya’s application',
          'Select Maya for COMP 211'
        ),
        from(8, 'Rank the first choice and the backup')
      ),
      chapter(
        'Request a specific hiring level',
        'Ina selects a five-hour undergraduate appointment in the application details. A second example shows how the same control offers a 1.5 load for a PhD (ABD) applicant.',
        2,
        29
      ),
      chapter(
        'Read the team roster after offers are released',
        'Ina opens COMP 590 from My Courses. Nine released placements show different stages on the same roster. Blair’s badge shows Section 1 is pending. Robin’s shows Section 2 is pending, and the group heading confirms Robin can start work.',
        27
      ),
      chapter(
        'Open an assignment’s hiring history',
        'Selecting a student on the roster opens that assignment’s dated milestones. Compare a newly released offer with a paid appointment that has reached Section 1.',
        from(
          1,
          'See the released assignment',
          'Open Maya’s assignment history'
        ),
        9
      )
    ],
    extra: [
      chapter(
        'Follow an individual hire through completion',
        'Ina checks the COMP 211 roster after Maya accepts and after HR confirms her hiring.',
        from(1, 'See that Maya accepted', 'See that Maya is ready to work')
      ),
      chapter(
        'Check the outcome of a backup offer',
        'Ina sees the original decline and the backup student’s completed hiring together in the course roster.',
        from(8, 'Verify who will work on the course')
      ),
      chapter(
        'Find the instructor of a higher-ranked course',
        'Dana ranked another course first. Her application details identify that section and its instructor’s email.',
        28
      ),
      chapter(
        'Request a COMP 227 credit placement',
        'Ina selects the course-credit hiring level for an undergraduate who requested credit.',
        10
      ),
      chapter(
        'See an appointment’s effective end date',
        'Maya has resigned. The roster records when her COMP 211 appointment ended.',
        5
      ),
      chapter(
        'Look up a prior-term roster',
        'Ina opens the previous fall term to review historical assignments.',
        12
      ),
      chapter(
        'Export a co-instructor’s filtered roster',
        'Cole teaches a section of COMP 211 and downloads the course roster using its current filter.',
        30
      )
    ]
  },
  {
    key: 'coordinator',
    title: 'Coordinator Stories',
    summary:
      'Turn instructor preferences into draft appointments, release individual offers, manage deadlines, and record changes to current hires.',
    main: [
      chapter(
        'Draft from instructor preferences, including a half load',
        'Cece opens COMP 211 and selects a preferred applicant. Compare the standard ten-hour placement with a five-hour level requested by the instructor and carried into the draft.',
        from(1, 'Assign the preferred applicant'),
        2,
        from(27, 'Read the coordinator’s grouped assignments')
      ),
      chapter(
        'Preview and create automatic assignments',
        'Cece checks which preferred applicants fit the remaining course coverage and confirms the private drafts.',
        40
      ),
      chapter(
        'Draft a direct assignment for an existing user',
        'Sam has a CSXL account and did not apply. Montek starts from COMP 301, looks up the PID, and reserves a PhD appointment.',
        from(
          6,
          'Start a direct assignment for COMP 301',
          'Look up Sam’s existing account',
          'Reserve a 1.0 PhD TA appointment',
          'Verify Sam’s draft appointment'
        )
      ),
      chapter(
        'Draft a direct assignment and create the account',
        'Riley has neither an application nor a CSXL account. Montek uses the PID, name, and email to create the profile while saving a direct MS assignment.',
        from(
          7,
          'Look up Riley’s PID',
          'Create an account when the PID has no match',
          'Create the direct MS assignment',
          'Verify the new account’s draft'
        )
      ),
      chapter(
        'Release a decision to the student',
        'Cece opens the actions on a reserved draft, verifies the response deadline, sends the individual offer, and checks its status in the course pane.',
        from(
          1,
          'Open the draft’s actions',
          'Release the individual offer',
          'Verify that the offer is open'
        )
      ),
      chapter(
        'Release all drafts for a term',
        'Cece confirms the semester, draft count and shared deadline before opening offers across courses.',
        39
      ),
      chapter(
        'Extend an open offer’s deadline',
        'Maya needs more time to respond. Cece extends the deadline and verifies the date on the existing offer.',
        14
      ),
      chapter(
        'Change the hiring level on an open offer',
        'Maya and Ina agree by email on a reduction from ten hours to five. Cece updates the open offer at its original deadline so Maya can review and accept the new terms.',
        3
      ),
      chapter(
        'Reassign an offer or appointment to another course',
        'Cece moves Maya’s offer to COMP 210 before she accepts. After HR starts work, Cece moves the appointment to COMP 301 and checks both changes in its history.',
        41
      ),
      chapter(
        'Make a backup offer after a decline',
        'Maya was Ina’s first choice and Blair was next. Cece checks the course pane, gives Blair a new response deadline, and verifies the replacement offer.',
        8
      ),
      chapter(
        'Record the resignation of a hired student',
        'Ina forwards Maya’s written notice to Cece. Cece records the notice date and inclusive last working day on the active appointment and checks the handoff to payroll.',
        5
      )
    ],
    extra: [
      chapter(
        'Reduce hours after hiring is complete',
        'Several weeks into the term, Maya and Ina agree to reduce an active appointment. Cece changes its level, verifies the payroll handoff, and checks who processed it.',
        4
      ),
      chapter(
        'Correct or remove an unissued draft',
        'When a placement changes before release, Cece can edit or delete the private reservation.',
        11
      ),
      chapter(
        'Assign two paid half-load graduate jobs',
        'Montek assigns Sam half-load PhD positions in two different courses, each with its own offer.',
        9
      ),
      chapter(
        'Carry a 1.5 PhD (ABD) preference into a draft',
        'Montek opens the preferred applicant and checks the higher graduate level requested by the instructor.',
        29
      ),
      chapter(
        'Release a direct graduate offer',
        'After saving a direct draft, Montek confirms the deadline for an existing PhD student and for a new MS student awaiting first sign-in.',
        from(
          6,
          'Choose Send offer for Sam Scholar in COMP 301',
          'Release Sam’s PhD offer'
        ),
        from(
          7,
          'Choose Send offer for Riley Graduate in COMP 455',
          'Send the offer before Riley’s first login'
        )
      ),
      chapter(
        'Assign a COMP 227 credit placement and confirm enrollment',
        'Cece reserves the credit appointment, releases it, and records the enrollment confirmation for Maya.',
        10
      ),
      chapter(
        'Withdraw an open offer',
        'The course no longer needs the placement. Cece withdraws the unanswered offer.',
        16
      ),
      chapter(
        'Reopen an offer after a decline',
        'Cece offers Reese the available placement again with a new deadline and preserves the earlier decision.',
        17
      ),
      chapter(
        'Reopen an expired offer',
        'An unanswered offer has reached its deadline. Cece sets a new response window.',
        32
      ),
      chapter(
        'Reopen a withdrawn offer',
        'A previously withdrawn placement becomes available again. Cece reopens it for a response.',
        33
      ),
      chapter(
        'Change a level during I-9 processing',
        'An accepted paid student requests a level change while onboarding is underway.',
        20
      ),
      chapter(
        'Record an adjustment to a credit placement',
        'A COMP 227 placement ends and the coordinator records the enrollment adjustment.',
        22
      ),
      chapter(
        'Correct a resignation date',
        'The inclusive last working day changes after payroll processed the resignation. Cece records a correction for HR.',
        24
      ),
      chapter(
        'Check team cost while filtering a course',
        'Cece reads the cost badge on the COMP 590 course row while filtering assignments, then checks how a decline changes that total.',
        from(
          27,
          'Filter to expired offers and read the course budget',
          'Check the budget after a decline'
        )
      )
    ]
  },
  {
    key: 'hr',
    title: 'HR Stories',
    summary:
      'Find accepted appointments, record the term I-9 stages, maintain position numbers and ePARs, and manage payroll changes.',
    main: [
      chapter(
        'Initiate the I-9 process',
        'Tatyana goes from the home page through Hiring to HR Onboarding for Spring 2027. After sending Maya the university invitation, she records that step on the accepted appointment.',
        from(
          1,
          'Open Hiring from the home page',
          'Open HR Onboarding for Spring 2027',
          'Review the appointment before processing',
          'Choose Record invitation sent',
          'Record the invitation sent through UNC',
          'Verify the invitation on the appointment'
        )
      ),
      chapter(
        'Confirm an existing I-9 on file',
        'Tatyana checks the existing UNC record, opens the I-9 stage menu on Maya’s row, confirms coverage, and completes the individual appointment.',
        35
      ),
      chapter(
        'Record the student and employer I-9 stages',
        'Maya signs Section 1 in the university process. Tatyana records the signature and later the Section 2 certification in CSXL, then confirms hiring for COMP 211.',
        from(
          1,
          'Record Maya’s Section 1 signature',
          'Check work clearance after Section 1',
          'Review an appointment before I-9 verification',
          'Record Section 2 certification',
          'Confirm hiring for COMP 211',
          'Verify the completed hire'
        )
      ),
      chapter(
        'Enter position numbers and ePARs',
        'Sam has two paid appointments. Tatyana edits both rows, saves them together, and reopens the queue to verify each course kept the correct identifiers.',
        from(
          9,
          'Enter the two payroll records',
          'Verify the saved position numbers and ePARs'
        )
      ),
      chapter(
        'Filter by instructor, course, or hiring status',
        'Tatyana tries each filter independently on three appointments. She then combines filters with a PID search to find an accepted hire missing a position number or ePAR.',
        36,
        from(1, 'Narrow the appointment queue', 'Find the accepted appointment')
      )
    ],
    extra: [
      chapter(
        'Confirm existing I-9 records in bulk',
        'Tatyana verifies returning students in UNC’s I-9 system, reviews which students and appointments are covered, and records the confirmations together.',
        38
      ),
      chapter(
        'Record one I-9 for two paid appointments',
        'Two half-load appointments belong to Sam. Tatyana records one invitation and one set of Section 1 and Section 2 milestones for both.',
        from(
          9,
          'Find the appointments to select',
          'Select the appointments and open Record invitations',
          'Record one invitation for both appointments',
          'Verify both appointments after confirmation',
          'Record the student’s Section 1 signature',
          'Record the employer certification'
        )
      ),
      chapter(
        'Complete a later hire after term verification',
        'Sam accepts another paid appointment after his I-9 is complete. Tatyana confirms hiring for the new appointment individually.',
        19
      ),
      chapter(
        'Check how COMP 227 bypasses paid onboarding',
        'Tatyana checks the credit appointment and the payroll queue while the coordinator handles enrollment.',
        10
      ),
      chapter(
        'Distinguish credit from a paid appointment for the same student',
        'Maya has a paid position and a credit assignment. Only the paid appointment participates in the I-9 workflow.',
        31
      ),
      chapter(
        'Process a reduction in a hired student’s hours',
        'Cece reduces Maya’s appointment to five hours. Tatyana checks the old and new terms and records that payroll was updated.',
        4
      ),
      chapter(
        'Acknowledge a course reassignment',
        'Tatyana claims Maya’s course change, checks the previous and new courses, and acknowledges the move.',
        41
      ),
      chapter(
        'Process an increase in a hired student’s hours',
        'A five-hour appointment increases to ten hours. Tatyana processes the updated compensation.',
        21
      ),
      chapter(
        'Process a resignation in payroll',
        'After Cece records the notice, Tatyana claims the payroll case and records the outcome through the last working day.',
        5
      ),
      chapter(
        'Take over a payroll case',
        'Ashleigh takes ownership of an existing case and checks the recorded handoff.',
        23
      ),
      chapter(
        'Process a corrected resignation date',
        'A correction reopens the payroll case. Tatyana checks the revised end date.',
        24
      ),
      chapter(
        'Read hiring progress with summary-only access',
        'Reese has appointment summary access. The read-only view shows hiring progress and supports staff exports.',
        26
      )
    ]
  }
];

export function personaBooks(reports) {
  const journeys = new Map(
    reports.map((r) => [Number(r.slug.split('-')[0]), r])
  );
  const used = new Set();
  const result = books.map((book) => {
    const chapters = [...book.main, ...book.extra].map(
      ({ title, context, sources }, i) => {
        const steps = sources.flatMap((source) => {
          const { journey, headings } =
            typeof source === 'number' ? from(source) : source;
          const report = journeys.get(journey);
          assert.ok(report, 'Missing Playwright journey ' + journey);
          const screens = report.steps.filter((s) => s.persona === book.key);
          assert.ok(
            screens.length,
            book.title + ' has no screens in journey ' + journey
          );
          used.add(journey);
          return headings.length
            ? headings.map((heading) => {
                const matches = screens.filter(
                  (step) => step.heading === heading
                );
                assert.equal(
                  matches.length,
                  1,
                  book.title + ' / ' + title + ' / ' + heading
                );
                return matches[0];
              })
            : screens;
        });
        assert.equal(new Set(steps).size, steps.length, title);
        if (book.key === 'coordinator') {
          for (const [index, step] of steps.entries()) {
            if (step.dialogAction) {
              assert.equal(
                steps[index - 1]?.menuItem,
                step.dialogAction,
                title +
                  ' must show the open Actions menu before ' +
                  step.heading
              );
            }
          }
        }
        return {
          slug: String(i + 1).padStart(2, '0'),
          title,
          context,
          steps,
          extra: i >= book.main.length
        };
      }
    );
    return {
      key: book.key,
      title: book.title,
      summary: book.summary,
      chapters
    };
  });
  assert.deepEqual(
    used,
    new Set(journeys.keys()),
    'Every journey must appear in a persona book'
  );
  return result;
}

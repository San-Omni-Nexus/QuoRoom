// ---------------------------------------------------------------------------
// QuoRoom sample data.
// Everything here is placeholder content so the app works before San uploads
// the real credit-hour sheets, slides, past questions and calendar.
// The KNUST college/programme list is a draft and still needs confirming.
// ---------------------------------------------------------------------------

export const SAMPLE_COURSE_ID = 'Computer Engineering|2|1';

export const COLLEGES = [
  { id: 'canr', name: 'Agriculture and Natural Resources (CANR)', progs: ['Agriculture', 'Agribusiness Management', 'Aquaculture and Water Resources Mgt', 'Dairy and Meat Science', 'Forest Resources Technology', 'Landscape Design and Management', 'Natural Resources Management', 'Packaging Technology'] },
  { id: 'cabe', name: 'Art and Built Environment (CABE)', progs: ['Architecture', 'Communication Design', 'Construction Technology and Mgt', 'Development Planning', 'Fashion Design', 'Industrial Art', 'Land Economy', 'Publishing Studies', 'Quantity Surveying', 'Real Estate'] },
  { id: 'coe', name: 'Engineering (CoE)', progs: ['Aerospace Engineering', 'Agricultural Engineering', 'Biomedical Engineering', 'Chemical Engineering', 'Civil Engineering', 'Computer Engineering', 'Electrical and Electronic Engineering', 'Geological Engineering', 'Geomatic Engineering', 'Materials Engineering', 'Mechanical Engineering', 'Petroleum Engineering', 'Telecommunication Engineering'] },
  { id: 'chs', name: 'Health Sciences (CHS)', progs: ['Dental Surgery', 'Human Biology', 'Medical Laboratory Science', 'Medicine', 'Midwifery', 'Nursing', 'Pharmacy', 'Physician Assistantship', 'Sports and Exercise Science'] },
  { id: 'cohss', name: 'Humanities and Social Sciences (CoHSS)', progs: ['Accounting', 'Business Administration', 'Economics', 'English', 'French', 'Geography and Rural Development', 'History', 'Law', 'Media and Communication', 'Political Studies', 'Religious Studies', 'Social Work', 'Sociology'] },
  { id: 'cos', name: 'Science (CoS)', progs: ['Actuarial Science', 'Biochemistry', 'Biological Science', 'Chemistry', 'Computer Science', 'Environmental Science', 'Food Science and Technology', 'Mathematics', 'Meteorology and Climate Science', 'Physics', 'Statistics'] }
];

// Assumption until San confirms: these run 6 years, everything else 4.
export const SIX_YEAR_PROGRAMMES = ['Medicine', 'Dental Surgery', 'Pharmacy'];

// Placeholder courses for a programme/year that has no uploaded credit-hour sheet yet.
export function defaultCourses(prog, year) {
  return [4, 3, 3, 3, 2, 2].map((cr, i) => ({
    id: prog + '|' + year + '|' + (i + 1),
    name: prog === 'Computer Engineering' && year === 2 && i === 0 ? 'Circuit Theory (sample)' : 'Year ' + year + ' · Course ' + (i + 1),
    cr,
    sem: i < 3 ? 1 : 2
  }));
}

export function defaultTopics() {
  return [1, 2, 3, 4, 5, 6].map((n) => 'Topic ' + n);
}

let n = 0;
const Q = (topic, q, opts, ans, why, src, extra) => Object.assign({
  id: 'seed' + (++n), courseId: SAMPLE_COURSE_ID, kind: 'mcq', topic, q, opts, ans, why, src,
  state: 'approved', live: false, reports: 0, openReports: 0, reasons: {}, reportOpen: false,
  createdAt: Date.parse('2026-12-01T09:00:00Z'), correctedAt: null, removedAt: null
}, extra || {});

const F = (topic, q, blanks, why, src) => Q(topic, q, ['(typed answer)', '(typed answer)'], 0, why, src, { kind: 'fill', blanks });
const C = (topic, scenario, parts, src) => Q(topic, scenario, ['(typed answer)', '(typed answer)'], 0, '', src, { kind: 'case', parts });

export function seedQuestions() {
  n = 0;
  return [
    // Approved sample pool (a few per topic so quizzes have real questions to start with)
    Q(0, 'What is the unit of electrical resistance?', ['Volt', 'Ampere', 'Ohm', 'Watt'], 2, 'Resistance is measured in ohms (Ω).', 'Weeks 1-3 slides.pdf, slide 4'),
    Q(0, 'A 10 Ω resistor carries 2 A. What is the voltage across it?', ['5 V', '12 V', '20 V', '0.2 V'], 2, 'V = IR = 2 × 10 = 20 V.', 'Weeks 1-3 slides.pdf, slide 9'),
    Q(0, 'Power dissipated in a resistor can be written as:', ['P = V/I', 'P = I²R', 'P = R/I', 'P = V²I'], 1, 'P = VI and V = IR, so P = I²R.', 'Textbook chapters 2-4 (scanned).pdf, p. 38'),
    Q(1, 'Kirchhoff’s voltage law states that around any closed loop:', ['Currents sum to zero', 'Voltages sum to zero', 'Resistance is constant', 'Power is conserved only in resistors'], 1, 'KVL: the algebraic sum of voltages around a closed loop is zero.', 'Weeks 1-3 slides.pdf, slide 21'),
    Q(1, 'Currents of 3 A and 2 A enter a node. One other branch leaves it. What current leaves?', ['1 A', '5 A', '6 A', '0 A'], 1, 'KCL: current in equals current out, 3 + 2 = 5 A.', 'End of semester past questions.pdf, Q2'),
    Q(2, 'Three 4 Ω resistors in series have an equivalent resistance of:', ['12 Ω', '4 Ω', '1.33 Ω', '8 Ω'], 0, 'Series resistances add: 4 + 4 + 4 = 12 Ω.', 'Weeks 1-3 slides.pdf, slide 30'),
    Q(2, 'In a parallel circuit, which quantity is the same across every branch?', ['Current', 'Resistance', 'Voltage', 'Power'], 2, 'Parallel branches share the same two nodes, so the same voltage.', 'Weeks 1-3 slides.pdf, slide 33'),
    Q(3, 'Nodal analysis is based mainly on which law?', ['KVL', 'KCL', 'Lenz’s law', 'Faraday’s law'], 1, 'Nodal analysis writes KCL at each non-reference node.', 'Weeks 4-6 slides.pptx, slide 5'),
    Q(3, 'A circuit has 4 nodes. How many nodal equations are needed?', ['4', '3', '2', '5'], 1, 'One node is the reference, so n − 1 = 3 equations.', 'Weeks 4-6 slides.pptx, slide 7'),
    Q(4, 'Mesh analysis can be applied directly only to circuits that are:', ['Planar', 'Non-linear', 'AC only', 'Purely capacitive'], 0, 'Meshes are defined for planar circuits (no crossing branches).', 'Weeks 4-6 slides.pptx, slide 12'),
    Q(4, 'In mesh analysis the unknowns you solve for are:', ['Node voltages', 'Mesh currents', 'Branch resistances', 'Source powers'], 1, 'Each mesh is given a current, and KVL equations solve for them.', 'Weeks 4-6 slides.pptx, slide 13'),
    Q(5, 'To find the Thévenin resistance, independent voltage sources are:', ['Left in place', 'Replaced with short circuits', 'Replaced with open circuits', 'Doubled'], 1, 'Independent voltage sources are set to zero, which is a short circuit.', 'Weeks 4-6 slides.pptx, slide 24'),
    Q(5, 'A Norton equivalent has I_N = 2 A and R_N = 5 Ω. What is V_th?', ['2.5 V', '7 V', '10 V', '0.4 V'], 2, 'V_th = I_N × R_N = 2 × 5 = 10 V.', 'End of semester past questions.pdf, Q9'),

    // Fill-in and case study samples (typed answers, marked tolerantly)
    F(0, 'Ohm’s law says the current through a conductor is directly proportional to the ___ across it, provided its ___ stays constant.', ['voltage|potential difference|p.d.', 'temperature'], 'Resistance only stays constant if temperature does.', 'Weeks 1-3 slides.pdf, slide 7'),
    F(0, 'A 12 V battery drives a 4 Ω resistor. The current is ___ A.', ['=3'], 'I = V / R = 12 / 4 = 3 A.', 'End of semester past questions.pdf, Q1'),
    F(2, 'Two resistors of 6 Ω and 3 Ω in parallel have an equivalent resistance of ___ Ω.', ['=2'], '6 × 3 / (6 + 3) = 2 Ω.', 'Weeks 1-3 slides.pdf, slide 34'),
    F(3, 'Nodal analysis writes Kirchhoff’s ___ law at every non-reference node.', ['current|KCL'], 'Nodal analysis uses KCL.', 'Weeks 4-6 slides.pptx, slide 5'),
    C(1, 'A 2 Ω and a 4 Ω resistor are connected in series across a 12 V supply.', [
      { kind: 'fill', q: 'What is the total resistance, in ohms?', blanks: ['=6'], why: 'Series resistances add: 2 + 4 = 6 Ω.' },
      { kind: 'fill', q: 'The current drawn from the supply is ___ A.', blanks: ['=2'], why: 'I = V / R = 12 / 6 = 2 A.' },
      { kind: 'mcq', q: 'A third resistor is added in series. What happens to the current?', opts: ['It rises', 'It falls', 'It stays the same', 'It doubles'], ans: 1, why: 'More resistance means less current.' }
    ], 'End of semester past questions.pdf, Q5'),

    // Waiting in the review queue (from the admin prototype)
    Q(1, 'The algebraic sum of the currents entering a node is zero. Which law is this?', ['Kirchhoff’s voltage law', 'Kirchhoff’s current law', 'Ohm’s law', 'Norton’s theorem'], 1, 'Charge is conserved at a node, which is Kirchhoff’s current law.', 'Weeks 1-3 slides.pdf, slide 18', { state: 'pending' }),
    Q(0, 'A 12 V source drives 3 mA through a resistor. What is the resistance?', ['36 Ω', '0.25 kΩ', '4 kΩ', '4 Ω'], 2, 'R = V / I = 12 / 0.003 = 4000 Ω.', 'Textbook chapters 2-4 (scanned).pdf, p. 41', { state: 'pending' }),
    Q(2, 'What is the equivalent resistance of two 6 Ω resistors in parallel?', ['12 Ω', '6 Ω', '1.5 Ω', '3 Ω'], 3, 'Equal resistors in parallel: R / n = 6 / 2 = 3 Ω.', 'End of semester past questions.pdf, Q4', { state: 'pending' }),
    Q(5, 'A Thévenin equivalent circuit is made of:', ['A voltage source in series with a resistance', 'A current source in parallel with a resistance', 'A voltage source in parallel with a resistance', 'Two resistors in series'], 0, 'Thévenin uses V_th in series with R_th; Norton is the parallel current-source form.', 'Weeks 4-6 slides.pptx, slide 22', { state: 'pending' }),

    // Reported by students (from the admin prototype). The first one's marked answer really is wrong.
    Q(3, 'In nodal analysis, the reference node is usually given a voltage of:', ['0 V', '1 V', 'The source voltage', 'Any value'], 2, 'The reference (ground) node is taken as 0 V.', 'Live question, from Weeks 4-6 slides.pptx, slide 9', { state: 'live', live: true, reports: 4, openReports: 4, reportOpen: true, reasons: { 'Answer looks wrong': 3, 'Unclear wording': 1 } }),
    Q(4, 'Mesh analysis applies Kirchhoff’s voltage law around each:', ['Node', 'Independent loop', 'Branch', 'Source'], 1, 'Each mesh equation is KVL around an independent loop.', 'Weeks 4-6 slides.pptx, slide 14', { reports: 1, openReports: 1, reportOpen: true, reasons: { 'Not in our lectures': 1 } })
  ];
}

export function seedDb() {
  return {
    version: 1,
    colleges: JSON.parse(JSON.stringify(COLLEGES)),
    progLen: {},          // programme -> years (overrides the 4/6 default)
    courses: {},          // 'Programme|year' -> [{id,name,cr,sem}]
    topics: {             // courseId -> [topic names in teaching order]
      [SAMPLE_COURSE_ID]: ['Basic quantities and Ohm’s law', 'Kirchhoff’s laws', 'Series and parallel circuits', 'Nodal analysis', 'Mesh analysis', 'Thévenin and Norton']
    },
    uploads: [
      { id: 'u1', courseId: SAMPLE_COURSE_ID, kind: 'Slides', name: 'Weeks 1-3 slides.pdf', topics: [0, 1, 2], status: 'ready', hasFile: false },
      { id: 'u2', courseId: SAMPLE_COURSE_ID, kind: 'Slides', name: 'Weeks 4-6 slides.pptx', topics: [3, 4, 5], status: 'ready', hasFile: false },
      { id: 'u3', courseId: SAMPLE_COURSE_ID, kind: 'Reference material', name: 'Textbook chapters 2-4 (scanned).pdf', topics: [0, 1, 2, 3], status: 'check', hasFile: false },
      { id: 'u4', courseId: SAMPLE_COURSE_ID, kind: 'Past questions', name: 'End of semester past questions.pdf', topics: [0, 1, 2, 3, 4, 5], status: 'ocr', hasFile: false }
    ],
    questions: seedQuestions(),
    settings: { autoTopUp: true, autoHide: true, hideAfterReports: 3, poolTarget: 60 },
    // Sample dates. Replace with the real KNUST academic calendar.
    events: [
      { id: 'e0', date: '2026-10-19', title: 'First semester lectures begin', type: 'Semester', aud: 'All students' },
      { id: 'e0b', date: '2026-12-14', title: 'Mid-semester exams week', type: 'Exams', aud: 'All students' },
      { id: 'e0c', date: '2026-12-25', title: 'Christmas Day (no lectures)', type: 'Holiday', aud: 'All students' },
      { id: 'e1', date: '2027-01-11', title: 'Second semester lectures begin', type: 'Semester', aud: 'All students' },
      { id: 'e2', date: '2027-02-22', title: 'Mid-semester exams week', type: 'Exams', aud: 'All students' },
      { id: 'e3', date: '2027-03-06', title: 'Independence Day (no lectures)', type: 'Holiday', aud: 'All students' },
      { id: 'e4', date: '2027-04-16', title: 'Lectures end', type: 'Semester', aud: 'All students' },
      { id: 'e5', date: '2027-04-26', title: 'End of semester exams begin', type: 'Exams', aud: 'All students' }
    ],
    timetable: {},        // 'Programme|year' -> [{day,time,course,room}]
    announcements: [
      { id: 'a1', title: 'Welcome to QuoRoom', body: 'Slides and practice quizzes for your programme are now live. Pick your year to get started.', aud: 'All students', push: true, at: Date.parse('2026-12-01T09:00:00Z') }
    ],
    team: [{ name: 'San', email: '', role: 'Owner', scope: 'Everything' }]
  };
}

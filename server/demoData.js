import {
  calculateBunkMetrics,
  OFFICIAL_SAFE_PERCENT,
  UNOFFICIAL_SAFE_PERCENT,
} from './attendanceParser.js';

const DEMO_SEMESTERS = [
  {
    key: '2026-27-sem5',
    finYear: '2026-27',
    semester: '5',
    label: '2026-27 • Semester 5 (Current)',
    subjects: [
      { code: 'CSCC301', name: 'Design & Analysis of Algorithms', professor: 'Dr. Rajeev Kumar', attended: 28, total: 32 },
      { code: 'CSCC302', name: 'Operating Systems', professor: 'Prof. Meenakshi Sharma', attended: 24, total: 30 },
      { code: 'CSCC303', name: 'Database Management Systems', professor: 'Dr. Ankur Gupta', attended: 20, total: 29 },
      { code: 'CSDC304', name: 'Computer Networks', professor: 'Dr. Shalini Verma', attended: 27, total: 31 },
      { code: 'HUCC305', name: 'Engineering Economics & Management', professor: 'Prof. Vivek Anand', attended: 15, total: 22 },
      { code: 'CSPC306', name: 'Software Engineering Lab', professor: 'Dr. Nidhi Bansal', attended: 13, total: 14 },
      { code: 'CSDC307', name: 'Compiler Design', professor: 'Dr. Saurabh Mittal', attended: 14, total: 24 },
    ],
    dailyLog: [
      { date: 'Dec-24 (2026-27)', entries: { CSCC301: ['P'], CSCC302: ['P'], CSCC303: ['A'], CSDC304: ['P'] } },
      { date: 'Dec-23 (2026-27)', entries: { CSCC301: ['P', 'P'], CSCC302: ['A'], HUCC305: ['P'], CSPC306: ['P'] } },
      { date: 'Dec-22 (2026-27)', entries: { CSCC303: ['P'], CSDC304: ['P'], HUCC305: ['A'], CSDC307: ['A'] } },
      { date: 'Dec-21 (2026-27)', entries: { CSCC301: ['P'], CSCC302: ['P'], CSCC303: ['A'], CSDC304: ['A'] } },
      { date: 'Dec-19 (2026-27)', entries: { CSCC302: ['P'], CSCC303: ['P'], HUCC305: ['P'], CSPC306: ['P'] } },
    ],
  },
  {
    key: '2025-26-sem4',
    finYear: '2025-26',
    semester: '4',
    label: '2025-26 • Semester 4 (Previous)',
    subjects: [
      { code: 'CSCC201', name: 'Computer Organization & Architecture', professor: 'Dr. Rakesh Malhotra', attended: 34, total: 42 },
      { code: 'CSCC202', name: 'Discrete Structures', professor: 'Prof. Kavita Singh', attended: 31, total: 40 },
      { code: 'CSCC203', name: 'Theory of Computation', professor: 'Dr. Manish Tiwari', attended: 28, total: 39 },
      { code: 'MTH204', name: 'Probability & Statistics', professor: 'Dr. Pooja Mehta', attended: 30, total: 36 },
      { code: 'CSPC205', name: 'Microprocessors Lab', professor: 'Prof. Deepak Jain', attended: 16, total: 18 },
    ],
    dailyLog: [
      { date: 'Apr-28 (2025-26)', entries: { CSCC201: ['P'], CSCC202: ['P'], CSCC203: ['P'] } },
      { date: 'Apr-25 (2025-26)', entries: { CSCC201: ['A'], MTH204: ['P'], CSPC205: ['P'] } },
    ],
  },
  {
    key: '2025-26-sem3',
    finYear: '2025-26',
    semester: '3',
    label: '2025-26 • Semester 3 (Previous)',
    subjects: [
      { code: 'CSCC151', name: 'Data Structures', professor: 'Dr. Tarun Arora', attended: 38, total: 44 },
      { code: 'CSCC152', name: 'Digital Logic Design', professor: 'Prof. Neha Saxena', attended: 29, total: 40 },
      { code: 'CSCC153', name: 'Object Oriented Programming', professor: 'Dr. Amitabh Roy', attended: 35, total: 40 },
      { code: 'ECC154', name: 'Signals & Systems', professor: 'Dr. Sunita Joshi', attended: 25, total: 36 },
    ],
    dailyLog: [
      { date: 'Nov-18 (2025-26)', entries: { CSCC151: ['P'], CSCC152: ['P'], CSCC153: ['P'] } },
    ],
  },
  {
    key: '2024-25-sem2',
    finYear: '2024-25',
    semester: '2',
    label: '2024-25 • Semester 2 (Year 1)',
    subjects: [
      { code: 'FCC102', name: 'Engineering Mathematics II', attended: 36, total: 42 },
      { code: 'FCP104', name: 'Engineering Physics', attended: 28, total: 38 },
      { code: 'FCCS106', name: 'Data Structures & C++', attended: 34, total: 40 },
      { code: 'FCEE108', name: 'Basic Electrical Engineering', attended: 27, total: 38 },
    ],
    dailyLog: [],
  },
  {
    key: '2024-25-sem1',
    finYear: '2024-25',
    semester: '1',
    label: '2024-25 • Semester 1 (Year 1)',
    subjects: [
      { code: 'FCC101', name: 'Engineering Mathematics I', attended: 39, total: 44 },
      { code: 'FCC103', name: 'Engineering Chemistry', attended: 32, total: 40 },
      { code: 'FCCS105', name: 'Computer Programming', attended: 40, total: 44 },
      { code: 'FCME107', name: 'Engineering Graphics', attended: 26, total: 34 },
    ],
    dailyLog: [],
  },
];

function summarizeSemester(entry, targetPercent, unofficialPercent) {
  const subjects = entry.subjects.map((s) => ({
    code: s.code,
    name: s.name,
    professor: s.professor || '',
    ...calculateBunkMetrics(s.attended, s.total, targetPercent, unofficialPercent),
  }));

  const totals = subjects.reduce(
    (acc, s) => {
      acc.attended += s.attended;
      acc.total += s.total;
      return acc;
    },
    { attended: 0, total: 0 }
  );

  return {
    key: entry.key,
    label: entry.label,
    finYear: entry.finYear,
    semester: entry.semester,
    subjectCount: subjects.length,
    overall: calculateBunkMetrics(totals.attended, totals.total, targetPercent, unofficialPercent),
    subjects,
  };
}

export function buildDemoTimetable(subjects = []) {
  const codeMap = Object.fromEntries(subjects.map((s) => [s.code, s.name]));
  const c0 = subjects[0]?.code || 'COCSC501';
  const c1 = subjects[1]?.code || 'COCSC502';
  const c2 = subjects[2]?.code || 'COCSC503';
  const c3 = subjects[3]?.code || 'COEDC504';
  const c4 = subjects[4]?.code || 'HUCC505';
  const c5 = subjects[5]?.code || 'COCSP506';

  const nameOf = (code, fallback) => codeMap[code] || fallback;
  const slots = [
    '09:00-10:00',
    '10:00-11:00',
    '11:00-12:00',
    '12:00-13:00',
    '14:00-15:00',
    '15:00-16:00',
    '16:00-17:00',
  ];
  const entry = (code, fallbackName, type = 'Lecture', room = 'APJ-04') => [
    { code, name: nameOf(code, fallbackName), type, room },
  ];

  return {
    days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    slots,
    grid: {
      Monday: [
        { slot: slots[0], entries: entry(c0, 'Operating Systems', 'Lecture', 'APJ-04') },
        { slot: slots[1], entries: entry(c1, 'Computer Networks', 'Lecture', 'APJ-04') },
        { slot: slots[2], entries: [] },
        { slot: slots[3], entries: entry(c2, 'Database Management Systems', 'Tutorial', 'Block-VI 202') },
        { slot: slots[4], entries: entry(c3, 'Theory of Computation', 'Lecture', 'LT-2') },
        { slot: slots[5], entries: entry(c5, 'Software Engineering Lab', 'Lab', 'CSE Lab-2') },
        { slot: slots[6], entries: entry(c5, 'Software Engineering Lab', 'Lab', 'CSE Lab-2') },
      ],
      Tuesday: [
        { slot: slots[0], entries: entry(c2, 'Database Management Systems', 'Lecture', 'LT-3') },
        { slot: slots[1], entries: entry(c3, 'Theory of Computation', 'Lecture', 'LT-3') },
        { slot: slots[2], entries: entry(c4, 'Engineering Economics', 'Lecture', 'APJ-08') },
        { slot: slots[3], entries: [] },
        { slot: slots[4], entries: entry(c0, 'Operating Systems', 'Tutorial', 'Block-VI 104') },
        { slot: slots[5], entries: entry(c1, 'Computer Networks', 'Lab', 'Networks Lab') },
        { slot: slots[6], entries: entry(c1, 'Computer Networks', 'Lab', 'Networks Lab') },
      ],
      Wednesday: [
        { slot: slots[0], entries: entry(c1, 'Computer Networks', 'Lecture', 'APJ-04') },
        { slot: slots[1], entries: entry(c0, 'Operating Systems', 'Lecture', 'APJ-04') },
        { slot: slots[2], entries: entry(c2, 'Database Management Systems', 'Lab', 'DBMS Lab') },
        { slot: slots[3], entries: entry(c2, 'Database Management Systems', 'Lab', 'DBMS Lab') },
        { slot: slots[4], entries: entry(c4, 'Engineering Economics', 'Lecture', 'APJ-08') },
        { slot: slots[5], entries: [] },
        { slot: slots[6], entries: entry(c3, 'Theory of Computation', 'Tutorial', 'Block-VI 201') },
      ],
      Thursday: [
        { slot: slots[0], entries: entry(c3, 'Theory of Computation', 'Lecture', 'LT-2') },
        { slot: slots[1], entries: entry(c4, 'Engineering Economics', 'Tutorial', 'Block-VI 101') },
        { slot: slots[2], entries: entry(c0, 'Operating Systems', 'Lecture', 'APJ-04') },
        { slot: slots[3], entries: entry(c1, 'Computer Networks', 'Lecture', 'APJ-04') },
        { slot: slots[4], entries: [] },
        { slot: slots[5], entries: entry(c2, 'Database Management Systems', 'Lecture', 'LT-3') },
        { slot: slots[6], entries: [] },
      ],
      Friday: [
        { slot: slots[0], entries: entry(c2, 'Database Management Systems', 'Lecture', 'LT-3') },
        { slot: slots[1], entries: entry(c3, 'Theory of Computation', 'Lecture', 'LT-3') },
        { slot: slots[2], entries: entry(c0, 'Operating Systems', 'Lab', 'OS Lab') },
        { slot: slots[3], entries: entry(c0, 'Operating Systems', 'Lab', 'OS Lab') },
        { slot: slots[4], entries: entry(c4, 'Engineering Economics', 'Lecture', 'APJ-08') },
        { slot: slots[5], entries: [] },
        { slot: slots[6], entries: [] },
      ],
    },
  };
}

export function getDemoAttendancePayload(
  semesterKey = '2026-27-sem5',
  targetPercent = OFFICIAL_SAFE_PERCENT
) {
  const selected =
    DEMO_SEMESTERS.find((s) => s.key === semesterKey) || DEMO_SEMESTERS[0];

  const summarized = summarizeSemester(selected, targetPercent, UNOFFICIAL_SAFE_PERCENT);
  const semesterHistory = DEMO_SEMESTERS.map((entry) => {
    const s = summarizeSemester(entry, targetPercent, UNOFFICIAL_SAFE_PERCENT);
    return {
      key: s.key,
      label: s.label,
      finYear: s.finYear,
      semester: s.semester,
      filters: { year: entry.finYear, semester: entry.semester },
      subjectCount: s.subjectCount,
      overall: s.overall,
    };
  });

  const yearOptions = [...new Set(DEMO_SEMESTERS.map((s) => s.finYear))].map((y) => ({
    value: y,
    label: y,
  }));
  const semOptionsForYear = DEMO_SEMESTERS.filter((s) => s.finYear === selected.finYear).map((s) => ({
    value: s.semester,
    label: `Semester ${s.semester}`,
  }));

  const timetable = buildDemoTimetable(summarized.subjects);

  return {
    demo: true,
    meta: {
      name: 'Aarav Sharma (Demo Student)',
      rollNumber: '2024UCS1042',
      branch: 'Computer Science & Engineering',
      degree: 'B.Tech',
      gradYear: '2028',
      semester: selected.semester,
      finYear: selected.finYear,
      photoDataUrl: null,
    },
    filters: [
      {
        name: 'year',
        label: 'Academic Year',
        options: yearOptions,
        selectedValue: selected.finYear,
      },
      {
        name: 'semester',
        label: 'Semester',
        options: semOptionsForYear,
        selectedValue: selected.semester,
      },
    ],
    selectedFilters: { year: selected.finYear, semester: selected.semester },
    semesters: semOptionsForYear,
    selectedSemester: selected.key,
    subjects: summarized.subjects,
    dailyLog: selected.dailyLog,
    overall: summarized.overall,
    semesterHistory,
    timetable,
    timetableDemo: true,
    hasTimetableLink: true,
    fetchedAt: new Date().toISOString(),
  };
}

export function resolveDemoByYearAndSem(year, semester) {
  if (year && semester) {
    const exact = DEMO_SEMESTERS.find((s) => s.finYear === year && s.semester === semester);
    if (exact) return getDemoAttendancePayload(exact.key);
  }
  if (year) {
    const byYear = DEMO_SEMESTERS.find((s) => s.finYear === year);
    if (byYear) return getDemoAttendancePayload(byYear.key);
  }
  return getDemoAttendancePayload(semester);
}

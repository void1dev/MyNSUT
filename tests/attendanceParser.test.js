import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateBunkMetrics,
  detectLoginFailure,
  extractCourseDirectoryFromHtml,
  extractProfessorsFromTimetableHtml,
  extractSemesterForm,
  extractStudentPhotoUrl,
  filterSelectsForBatch,
  getBatchSchedule,
  inferGradYear,
  parseAttendancePage,
  parseLoginForm,
  parseRefreshCaptcha,
  parseTimetableHtml,
} from '../server/attendanceParser.js';
import { getDemoAttendancePayload, resolveDemoByYearAndSem } from '../server/demoData.js';
import { buildDayTimeline, parseSlotTimeRange } from '../src/utils/timetable.js';
import { decodeSessionToken, exportSessionToken, getSession } from '../server/imsClient.js';

describe('calculateBunkMetrics (NSUT 60% unofficial, 75% official, 50-100% slider)', () => {
  it('computes safe bunks accurately at 75% official and 60% unofficial', () => {
    const res = calculateBunkMetrics(9, 10, 75, 60);
    assert.equal(res.percentage, 90);
    assert.equal(res.nsutTier, 'official');
    assert.equal(res.canBunk, 2);
    assert.equal(res.canBunkUnofficial, 5); // 9/15 = 60%
    assert.equal(res.classesNeeded, 0);
    assert.equal(res.status, 'safe');
  });

  it('computes unofficial orange tier at exactly 75% and 60%, and official green >75%', () => {
    const at75 = calculateBunkMetrics(3, 4, 75, 60);
    assert.equal(at75.percentage, 75);
    assert.equal(at75.nsutTier, 'unofficial'); // 60 <= 75 <= 75
    assert.equal(at75.status, 'unofficial');

    const at60 = calculateBunkMetrics(3, 5, 75, 60);
    assert.equal(at60.percentage, 60);
    assert.equal(at60.nsutTier, 'unofficial');
    assert.equal(at60.status, 'unofficial');
  });

  it('identifies unofficially safe tier when between 60% and 75%', () => {
    const res = calculateBunkMetrics(7, 10, 75, 60);
    assert.equal(res.percentage, 70);
    assert.equal(res.nsutTier, 'unofficial');
    assert.equal(res.status, 'unofficial');
    assert.equal(res.canBunk, 0);
    assert.equal(res.canBunkUnofficial, 1); // 7/11 = 63.6% >= 60%
    assert.equal(res.classesNeeded, 2);
    assert.equal(res.classesNeededUnofficial, 0);
  });

  it('identifies short tier below 60% with recovery counts for both 60% and 75%', () => {
    const res = calculateBunkMetrics(11, 20, 75, 60);
    assert.equal(res.percentage, 55);
    assert.equal(res.nsutTier, 'short');
    assert.equal(res.status, 'short');
    assert.equal(res.classesNeededUnofficial, 3); // (11+3)/(20+3) = 14/23 = 60.87%
    assert.equal(res.classesNeeded, 16); // (11+16)/(20+16) = 27/36 = 75%
  });

  it('handles 50% and 100% slider boundaries safely', () => {
    const low = calculateBunkMetrics(12, 20, 50, 60);
    assert.equal(low.canBunk, 4); // 12 / 24 = 50%

    const hundred = calculateBunkMetrics(19, 20, 100, 60);
    assert.equal(hundred.canBunk, 0);
    assert.equal(hundred.classesNeeded, null);
  });
});

describe('IMS login form, profile & photo parsing', () => {
  it('parses hidden tokens and captcha src from student_login.php HTML', () => {
    const html = `
      <form name="f1" method="post" action="student_login.php">
        <input type="text" name="uid" id="uid">
        <input type="password" name="pwd" id="pwd">
        <input type="hidden" name="HRAND_NUM" id="HRAND_NUM" value="12029">
        <input type="hidden" name="fy" id="fy" value="2026-27">
        <input name="comp" id="comp" type="hidden" value="NETAJI SUBHAS UNIVERSITY OF TECHNOLOGY">
        <img src="images/captcha/captcha_1798440030.jpg" id="captchaimg">
        <input type="text" name="cap" id="cap">
        <input type="hidden" name="logintype" id="logintype" value="student">
      </form>
    `;
    const parsed = parseLoginForm(html);
    assert.equal(parsed.hasLoginForm, true);
    assert.equal(parsed.hrandNum, '12029');
    assert.equal(parsed.fy, '2026-27');
    assert.equal(parsed.captchaSrc, 'images/captcha/captcha_1798440030.jpg');
  });

  it('parses refreshed captcha path and login errors', () => {
    const js = `<script>parent.document.getElementById('captchaimg').src='images/captcha/captcha_99999.jpg';</script>`;
    assert.equal(parseRefreshCaptcha(js), 'images/captcha/captcha_99999.jpg');

    const failHtml = `<script>alert('Invalid security Number...');</script>`;
    assert.deepEqual(detectLoginFailure(failHtml), {
      failed: true,
      reason: 'Invalid security Number...',
    });
  });

  it('infers graduation year and extracts student photo URL', () => {
    assert.equal(inferGradYear('2024UCS1502', 'B.Tech'), '2028');
    assert.equal(inferGradYear('2025MCS101', 'M.Tech'), '2027');

    const html = `
      <img src="images/mlogo.png">
      <img src="images/captcha/captcha_123.jpg">
      <img src="plum5_fw_imageview.php?file=stud123.jpg" class="round" width="90" height="110">
    `;
    assert.equal(
      extractStudentPhotoUrl(html, 'https://www.imsnsit.org/imsnsit/student_menu.php'),
      'https://www.imsnsit.org/imsnsit/plum5_fw_imageview.php?file=stud123.jpg'
    );
  });
});

describe('Real NSUT IMS Attendance HTML & Demo multi-semester support', () => {
  it('parses real NSUT IMS Days matrix with Overall Class/Present and student meta', () => {
    const html = `
      <form method="post" action="student_att.php">
        <input type="hidden" name="recentitycode" value="2024UCS1502">
        <input type="hidden" name="dept" value="Computer Science & Engineering">
        <input type="hidden" name="degree" value="B.Tech">
        <select name="year">
          <option value="2026-27" selected>2026-27</option>
          <option value="2025-26">2025-26</option>
        </select>
        <select name="sem">
          <option value="4">4</option>
          <option value="5" selected>5</option>
        </select>
        <input type="submit" value="Submit">
      </form>
      <div>Name: Rohan Verma (2024UCS1502), Semester: 5</div>
      <div>
        CSCC301 - Design & Analysis of Algorithms
        CSCC302 - Operating Systems
      </div>
      <table>
        <tr><th>Days</th><th>CSCC301</th><th>CSCC302</th></tr>
        <tr><td>Dec-21</td><td>1+1</td><td>0</td></tr>
        <tr><td>Dec-22</td><td>1</td><td>1</td></tr>
        <tr><td>Overall Class</td><td>10</td><td>10</td></tr>
        <tr><td>Overall Present</td><td>9</td><td>7</td></tr>
        <tr><td>Overall Absent</td><td>1</td><td>3</td></tr>
      </table>
    `;
    const result = parseAttendancePage(html);
    assert.equal(result.meta.name, 'Rohan Verma');
    assert.equal(result.meta.rollNumber, '2024UCS1502');
    assert.equal(result.meta.branch, 'Computer Science & Engineering');
    assert.equal(result.meta.gradYear, '2028');
    assert.equal(result.subjects.length, 2);
    assert.equal(result.subjects[0].name, 'Design & Analysis of Algorithms');
    assert.equal(result.subjects[0].attended, 9);
    assert.equal(result.subjects[0].total, 10);
    assert.equal(result.subjects[1].attended, 7);
    assert.equal(result.subjects[1].nsutTier, 'unofficial');
    assert.equal(result.dailyLog.length, 2);
  });

  it('extracts multiple year and semester dropdowns and resolves demo semesters', () => {
    const html = `
      <form method="post" action="student_att.php">
        <select name="year">
          <option value="2025-26">2025-26</option>
          <option value="2026-27" selected>2026-27</option>
        </select>
        <select name="sem">
          <option value="4">Sem IV</option>
          <option value="5" selected>Sem V</option>
        </select>
        <input type="submit" value="Show">
      </form>
    `;
    const semForm = extractSemesterForm(html, 'https://www.imsnsit.org/imsnsit/student_att.php');
    assert.ok(semForm);
    assert.equal(semForm.selectOptions.length, 2);
    assert.equal(semForm.selectOptions[0].label, 'Academic Year');
    assert.equal(semForm.selectOptions[1].label, 'Semester');

    const prev = resolveDemoByYearAndSem('2025-26', '4');
    assert.equal(prev.meta.semester, '4');
    assert.equal(prev.meta.finYear, '2025-26');
    assert.equal(prev.meta.gradYear, '2028');
    assert.equal(getDemoAttendancePayload().semesterHistory.length, 5);
  });

  it('filters academic years and semesters strictly to the student batch', () => {
    const schedule = getBatchSchedule('2024UCS1500', 'B.Tech', '2028');
    assert.deepEqual(schedule.validYearStarts, [2026, 2025, 2024]);
    assert.deepEqual(schedule.semestersForYear('2024-25'), [1, 2]);
    assert.deepEqual(schedule.semestersForYear('2025-26'), [3, 4]);
    assert.deepEqual(schedule.semestersForYear('2026-27'), [5, 6]);

    const rawFilters = [
      {
        name: 'year',
        label: 'Academic Year',
        selectedValue: '2024-25',
        options: [
          { value: '2029-30', label: '2029-30' },
          { value: '2026-27', label: '2026-27' },
          { value: '2025-26', label: '2025-26' },
          { value: '2024-25', label: '2024-25' },
          { value: '2019-20', label: '2019-20' },
        ],
      },
      {
        name: 'sem',
        label: 'Semester',
        selectedValue: '5',
        options: ['1', '2', '3', '4', '5', '6', '7', '8'].map((v) => ({ value: v, label: v })),
      },
    ];

    const filtered = filterSelectsForBatch(rawFilters, '2024UCS1500', 'B.Tech', '2028');
    assert.deepEqual(
      filtered[0].options.map((o) => o.value),
      ['2026-27', '2025-26', '2024-25']
    );
    assert.deepEqual(
      filtered[1].options.map((o) => o.value),
      ['1', '2', '3', '4', '5', '6', '7', '8']
    );
    assert.equal(filtered[1].selectedValue, '5');
  });

  it('extracts subject and professor names from inline legends and timetable directory', () => {
    const timetableHtml = `
      <table>
        <tr><th>Code</th><th>Subject Name</th><th>Faculty</th></tr>
        <tr><td>CSCC302</td><td>Operating Systems</td><td>Prof. Meenakshi Sharma</td></tr>
      </table>
    `;
    const extraDir = extractCourseDirectoryFromHtml(timetableHtml);

    const attHtml = `
      <div>
        CSCC301 - Design & Analysis of Algorithms (Dr. Rajeev Kumar)
      </div>
      <table>
        <tr><th>Days</th><th>CSCC301</th><th>CSCC302</th></tr>
        <tr><td>Overall Class</td><td>10</td><td>10</td></tr>
        <tr><td>Overall Present</td><td>9</td><td>8</td></tr>
      </table>
    `;
    const result = parseAttendancePage(attHtml, extraDir);
    assert.equal(result.subjects[0].name, 'Design & Analysis of Algorithms');
    assert.equal(result.subjects[0].professor, 'Dr. Rajeev Kumar');
    assert.equal(result.subjects[1].name, 'Operating Systems');
    assert.equal(result.subjects[1].professor, 'Prof. Meenakshi Sharma');
  });

  it('extracts <br>-separated subject legends and timetable grid cells with prof names', () => {
    const timetableHtml = `
      <table>
        <tr><th>Day</th><th>09:00-10:00</th><th>10:00-11:00</th></tr>
        <tr>
          <td>Mon</td>
          <td>COCSC201<br>Database Management Systems<br>Dr. Ankur Gupta<br>APJ-11</td>
          <td>COCSC202<br>Operating Systems<br>Prof. Meenakshi Sharma<br>LT-2</td>
        </tr>
      </table>
    `;
    const ttDir = extractCourseDirectoryFromHtml(timetableHtml);

    const attHtml = `
      <div><span>COCSC201 - Database Management Systems</span><br><span>COCSC202 - Operating Systems</span></div>
      <table>
        <tr><th>Days</th><th>COCSC201</th><th>COCSC202</th></tr>
        <tr><td>Overall Class</td><td>52</td><td>30</td></tr>
        <tr><td>Overall Present</td><td>47</td><td>24</td></tr>
      </table>
    `;
    const result = parseAttendancePage(attHtml, ttDir);
    assert.equal(result.subjects[0].code, 'COCSC201');
    assert.equal(result.subjects[0].name, 'Database Management Systems');
    assert.equal(result.subjects[0].professor, 'Dr. Ankur Gupta');
    assert.equal(result.subjects[1].name, 'Operating Systems');
    assert.equal(result.subjects[1].professor, 'Prof. Meenakshi Sharma');
  });

  it('extracts full course names from Transcript CBCS multi-semester tables without mistaking grades/credits for faculty', () => {
    const transcriptHtml = `
      <table>
        <tr><th colspan="5">Semester III</th></tr>
        <tr><th>S.No</th><th>Course Code</th><th>Course Title</th><th>Credits</th><th>Grade</th></tr>
        <tr><td>1</td><td>COCSC201</td><td>Data Structures & Algorithms</td><td>4</td><td>A+</td></tr>
        <tr><th colspan="5">Semester IV</th></tr>
        <tr><th>S.No</th><th>Course Code</th><th>Course Title</th><th>Credits</th><th>Grade</th></tr>
        <tr><td>1</td><td>COCSC205</td><td>Database Management Systems</td><td>4</td><td>O</td></tr>
      </table>
    `;
    const cbcsDir = extractCourseDirectoryFromHtml(transcriptHtml);
    assert.equal(cbcsDir.get('COCSC201')?.name, 'Data Structures & Algorithms');
    assert.equal(cbcsDir.get('COCSC201')?.professor, '');
    assert.equal(cbcsDir.get('COCSC205')?.name, 'Database Management Systems');
    assert.equal(cbcsDir.get('COCSC205')?.professor, '');
  });

  it('parses weekly IMS timetable grid including colspan labs and CBCS course names', () => {
    const dir = new Map([
      ['COCSC501', { name: 'Operating Systems', professor: '' }],
      ['COCSC502', { name: 'Compiler Design', professor: '' }],
    ]);
    const ttHtml = `
      <table>
        <tr>
          <th>Day</th>
          <th>09:00-10:00</th>
          <th>10:00-11:00</th>
          <th>11:00-12:00</th>
        </tr>
        <tr>
          <td>Mon</td>
          <td>COCSC501 (L)<br>APJ-04</td>
          <td colspan="2">COCSC502 (P)<br>CSE Lab-2</td>
        </tr>
        <tr>
          <td>Tue</td>
          <td>-</td>
          <td>COCSC502 (L)<br>LT-1</td>
          <td>Free</td>
        </tr>
        <tr>
          <td>Wed</td>
          <td>COCSC501 (T)<br>Block-VI 101</td>
          <td>-</td>
          <td>-</td>
        </tr>
      </table>
    `;
    const tt = parseTimetableHtml(ttHtml, dir);
    assert.deepEqual(tt.days, ['Monday', 'Tuesday', 'Wednesday']);
    assert.equal(tt.slots.length, 3);
    assert.equal(tt.grid.Monday[0].entries[0].name, 'Operating Systems');
    assert.equal(tt.grid.Monday[0].entries[0].room, 'APJ-04');
    assert.equal(tt.grid.Monday[1].entries[0].type, 'Lab');
    assert.equal(tt.grid.Monday[2].entries[0].code, 'COCSC502');
    assert.equal(tt.grid.Tuesday[2].entries.length, 0);
    assert.equal(tt.grid.Wednesday[0].entries[0].type, 'Tutorial');
  });

  it('computes live timeline status for completed, ongoing, and upcoming classes/labs', () => {
    const r = parseSlotTimeRange('2:00-3:00');
    assert.deepEqual(r, { startMinutes: 14 * 60, endMinutes: 15 * 60 });

    const slots = [
      { slot: '09:00-10:00', entries: [{ code: 'COCSC501', name: 'OS', type: 'Lecture', room: 'APJ-04' }] },
      { slot: '15:00-16:00', entries: [{ code: 'COCSP506', name: 'SE Lab', type: 'Lab', room: 'CSE Lab-2' }] },
      { slot: '16:00-17:00', entries: [{ code: 'COCSP506', name: 'SE Lab', type: 'Lab', room: 'CSE Lab-2' }] },
    ];
    const tl1 = buildDayTimeline(slots, 15 * 60 + 30, true);
    assert.equal(tl1.length, 2);
    assert.equal(tl1[0].status, 'completed');
    assert.equal(tl1[1].status, 'ongoing');
    assert.equal(tl1[1].slot, '15:00-17:00');
    assert.equal(tl1[1].spanHours, 2);
    assert.equal(tl1[1].progressPct, 25);

    const tl2 = buildDayTimeline(slots, 8 * 60 + 30, true);
    assert.equal(tl2[0].status, 'upcoming');
    assert.equal(tl2[0].isNextUp, true);
    assert.equal(tl2[1].isNextUp, false);
  });

  it('ignores school/department columns in Transcript CBCS and extracts professors only from My Timetable', () => {
    const transcriptHtml = `
      <table>
        <tr><th>Course Code</th><th>Course Title</th><th>Faculty</th><th>Credits</th></tr>
        <tr><td>COCSC501</td><td>Computer Networks</td><td>Sciences and Engineering</td><td>4</td></tr>
      </table>
    `;
    const cbcsDir = extractCourseDirectoryFromHtml(transcriptHtml, { includeProfessors: false });
    assert.equal(cbcsDir.get('COCSC501')?.name, 'Computer Networks');
    assert.equal(cbcsDir.get('COCSC501')?.professor, '');

    const ttHtml = `
      <table>
        <tr><th>Day</th><th>09:00-10:00</th></tr>
        <tr><td>Mon</td><td>COCSC501<br>Computer Networks<br>Dr. Shalini Verma<br>APJ-04</td></tr>
      </table>
    `;
    const profs = extractProfessorsFromTimetableHtml(ttHtml);
    assert.equal(profs.get('COCSC501'), 'Dr. Shalini Verma');
  });

  it('round-trips encrypted stateless session tokens for serverless cold starts', () => {
    const fakeSession = {
      id: 'test-uuid-123',
      jar: {
        entries: () => [['PHPSESSID', 'abc123xyz']],
      },
      formTokens: {
        hrandNum: '9988',
        fy: '2026-27',
        comp: 'NSUT',
        logintype: 'student',
        captchaSrc: 'cap.php',
      },
      loggedIn: true,
      uid: '2024UCS9876',
      meta: { name: 'Aarav', rollNumber: '2024UCS9876', photoDataUrl: 'data:image/png;base64,huge' },
      courseDirectory: new Map([['COCSC501', { name: 'Computer Networks', professor: 'Dr. Verma' }]]),
      attendanceUrl: 'https://www.imsnsit.org/imsnsit/att.php',
      attendanceReferer: 'https://www.imsnsit.org/imsnsit/student.htm',
      timetableUrl: 'https://www.imsnsit.org/imsnsit/tt.php',
      timetableReferer: 'https://www.imsnsit.org/imsnsit/student.htm',
    };

    const token = exportSessionToken(fakeSession);
    assert.ok(token.startsWith('st1.'));

    const restored = getSession(token);
    assert.equal(restored.id, 'test-uuid-123');
    assert.equal(restored.loggedIn, true);
    assert.equal(restored.uid, '2024UCS9876');
    assert.equal(restored.jar.header(), 'PHPSESSID=abc123xyz');
    assert.equal(restored.courseDirectory.get('COCSC501')?.name, 'Computer Networks');
    assert.equal(restored.meta.photoDataUrl, undefined);
    assert.equal(decodeSessionToken('st1.tampered.token.data'), null);
  });
});

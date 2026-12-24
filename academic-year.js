/* ════════════════════════════════════════════════════════════════════════
   AcademicYear — v2.13.0 · the session label follows the calendar on its own.
   The session ends on its end day (default 26 July, Lagos time); the next day the
   next session starts, so "2026/2027" becomes "2027/2028" without anyone editing it.
   The server's self-serve functions use the same rule (rollCalendar), so codes and
   screens always agree. The end day comes from meta/settings.sessionEndMD ("MM-DD"),
   which the admin's purchase settings keep in step with "Session ends".
   ════════════════════════════════════════════════════════════════════════ */
const AcademicYear = {
  DEFAULT_END: '07-26',
  _lagosToday(now) {
    try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now); }
    catch (e) { return now.toISOString().slice(0, 10); }
  },
  /* "MM-DD" from a stored value ("2027-07-26" or "07-26"), else the default */
  endMD(v) {
    const s = String(v || '');
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s.slice(5);
    if (/^\d{2}-\d{2}$/.test(s)) return s;
    return this.DEFAULT_END;
  },
  current(endMD, now = new Date()) {
    const md = this.endMD(endMD), today = this._lagosToday(now), y = Number(today.slice(0, 4));
    const endYear = today <= `${y}-${md}` ? y : y + 1;
    return `${endYear - 1}/${endYear}`;
  },
};

/* ════════════════════════════════════════════════════════════════════════
   AcademicYear — v2.14.0 · the session label follows the school calendar on its own.
   OOU runs First semester October–February and Second semester April–June, so a new
   session starts on 1 October (Lagos time): "2026/2027" runs from 1 Oct 2026 to
   30 Sep 2027 and only then becomes "2027/2028". It does NOT change in June or July.
   Code expiry ("Session ends") is separate: codes still end on the admin's end day, and
   self-serve sales stay closed from that day until the new session opens on 1 October.
   The server's self-serve functions use the same rule (rollCalendar), so codes and
   screens always agree.
   ════════════════════════════════════════════════════════════════════════ */
const AcademicYear = {
  START_MD: '10-01',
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
  /* the year the current session ends in (2027 for 2026/2027) */
  endYear(now = new Date()) {
    const today = this._lagosToday(now), y = Number(today.slice(0, 4));
    return today.slice(5) >= this.START_MD ? y + 1 : y;
  },
  /* the argument is accepted for older callers but no longer moves the label */
  current(_unused, now = new Date()) {
    const e = this.endYear(now);
    return `${e - 1}/${e}`;
  },
};

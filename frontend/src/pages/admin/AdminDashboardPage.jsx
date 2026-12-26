import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CalendarCheck, CalendarDays, ChevronLeft, ChevronRight, CircleCheck, GraduationCap, KeyRound, Megaphone, NotebookPen, Presentation, RefreshCw, TriangleAlert, UserPlus, Wallet } from "lucide-react";
import apiClient from "../../services/apiClient";
import { Badge, Card, IconTile, PageHeader, StatCard, quietButton } from "../../components/admin/ui";
import { attendanceDay, calculateDashboardFinance, currentSchoolTerm, disciplineByType, localDay, presentPupils, pupilsByClass, schoolWeek, shiftDay, wholePercent } from "../../utils/adminDashboardMetrics";

const ADMIN = "/dashboard/admin";
const ROLLOVER_ENABLED = import.meta.env.VITE_ACADEMIC_ROLLOVER_ENABLED === "true";
const SOURCES = { students: "/students", users: "/admin/users", classes: "/admin/classes", fees: "/fees", terms: "/terms", discipline: "/discipline" };
const NOT_AVAILABLE = "Not available";

const showDay = (day, options) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...options });
const shortDay = (day) => showDay(day, { day: "numeric", month: "short" });
const longDay = (day) => showDay(day, { weekday: "long", day: "numeric", month: "long" });
const count = (number) => number.toLocaleString("en-GB");
const plural = (number, one, many = `${one}s`) => `${count(number)} ${number === 1 ? one : many}`;

function Waiting({ failed, children = "Loading…" }) {
  return <p className="py-8 text-center text-sm text-slate-500">{failed ? `${NOT_AVAILABLE} right now. Use Try again at the top.` : children}</p>;
}

function Bar({ label, value, most }) {
  return (
    <li className="grid grid-cols-[7rem_1fr] items-center gap-3 text-sm">
      <span className="break-words leading-tight text-slate-600">{label}</span>
      <span className="flex items-center gap-2">
        <span className="h-3 rounded-r bg-blue-600" style={{ width: `calc((100% - 2.5rem) * ${most ? value / most : 0})` }} />
        <span className="tabular-nums font-medium text-slate-900">{count(value)}</span>
      </span>
    </li>
  );
}

function TermCard({ term }) {
  const words = {
    ahead: `Starts on ${shortDay(term.start)}`,
    running: term.daysLeft === 0 ? "Last day today" : `${plural(term.daysLeft, "day")} left`,
    ended: `Ended on ${shortDay(term.end)}`,
  }[term.state];
  return (
    <div className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm sm:w-80">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-sm font-semibold text-slate-900"><CalendarDays size={16} aria-hidden="true" className="text-blue-600" />{term.name} {term.academicYear}</span>
        <Badge tone={term.state === "running" ? "emerald" : term.state === "ended" ? "amber" : "slate"}>{words}</Badge>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Part of the term that has passed" aria-valuemin={0} aria-valuemax={100} aria-valuenow={term.percent}>
        <div className="h-full rounded-full bg-blue-600" style={{ width: `${term.percent}%` }} />
      </div>
      <div className="mt-1.5 flex justify-between text-xs text-slate-500"><span>{shortDay(term.start)}</span><span>{shortDay(term.end)}</span></div>
    </div>
  );
}

const SERIES = [
  { key: "present", label: "Present", color: "bg-blue-600" },
  { key: "absent", label: "Absent", color: "bg-rose-600" },
  { key: "unfinished", label: "Not fully marked", color: "bg-slate-300" },
];

function AttendanceChart({ days }) {
  const most = Math.max(...days.map((day) => day.marked + day.unfinished), 1);
  return (
    <>
      <ul className="mb-4 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-600">
        {SERIES.map((series) => <li key={series.key} className="flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-sm ${series.color}`} />{series.label}</li>)}
      </ul>
      <div className="grid grid-cols-5 border-b border-slate-200">
        {days.map((day, index) => {
          const words = day.marked ? `${longDay(day.date)}: ${day.present} present, ${day.absent} absent, ${day.unfinished} not fully marked` : `${longDay(day.date)}: no full register`;
          return (
            <div key={day.date} tabIndex={0} role="img" aria-label={words} className="group relative flex h-48 flex-col items-center justify-end rounded-t-lg hover:bg-slate-50 focus:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-blue-500">
              {day.marked ? (
                <>
                  <span className="mb-1 text-sm font-medium tabular-nums text-slate-900">{day.rate}%</span>
                  <span className="flex w-6 flex-col justify-end gap-0.5 overflow-hidden rounded-t" style={{ height: `${((day.marked + day.unfinished) / most) * 80}%` }}>
                    {[...SERIES].reverse().map((series) => day[series.key] > 0 && <span key={series.key} className={`${series.color} min-h-[2px]`} style={{ flexGrow: day[series.key], flexBasis: 0 }} />)}
                  </span>
                </>
              ) : <span className="mb-3 px-1 text-center text-xs text-slate-500">No full register</span>}
              <span className={`pointer-events-none absolute bottom-full ${index === 0 ? "left-0" : index === 4 ? "right-0" : "left-1/2 -translate-x-1/2"} z-10 hidden w-44 translate-y-8 rounded-lg border border-slate-200 bg-white p-3 text-left text-xs shadow-lg group-hover:block group-focus:block`}>
                <span className="mb-1 block text-slate-500">{longDay(day.date)}</span>
                {SERIES.map((series) => <span key={series.key} className="flex items-center gap-2 py-0.5 text-slate-600"><span className={`h-0.5 w-3 ${series.color}`} /><b className="tabular-nums text-slate-900">{day[series.key]}</b>{series.label}</span>)}
              </span>
            </div>
          );
        })}
      </div>
      <div className="grid grid-cols-5 pt-2 text-center text-xs text-slate-500">
        {days.map((day) => <span key={day.date}><b className="block font-medium text-slate-700">{showDay(day.date, { weekday: "short" })}</b>{shortDay(day.date)}</span>)}
      </div>
      <p className="mt-4 text-xs text-slate-500">The percentage is the pupils present out of those fully marked. Registers that are not submitted yet are included.</p>
    </>
  );
}

function Alert({ tone, title, detail, to, action }) {
  return (
    <li>
      <Link to={to} className="group flex items-start gap-3 rounded-xl p-2 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500">
        <IconTile icon={TriangleAlert} tone={tone} />
        <span className="min-w-0 text-sm">
          <span className="block font-medium text-slate-900">{title}</span>
          <span className="block text-slate-500">{detail}</span>
          <span className="mt-0.5 inline-flex items-center gap-1 font-medium text-blue-700 group-hover:underline">{action}<ArrowRight size={14} aria-hidden="true" /></span>
        </span>
      </Link>
    </li>
  );
}

function QuickAction({ label, page, icon }) {
  const Icon = icon;
  return (
    <Link to={`${ADMIN}/${page}`} className="flex flex-col items-center gap-2 rounded-xl border border-slate-200 p-4 text-center text-sm font-medium text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-500">
      <Icon size={20} aria-hidden="true" className="text-blue-600" />{label}
    </Link>
  );
}

export default function AdminDashboard() {
  const today = localDay(new Date());
  const [data, setData] = useState({});
  const [failed, setFailed] = useState({});
  const [weekDay, setWeekDay] = useState("");
  const [week, setWeek] = useState(null);
  const [weekFailed, setWeekFailed] = useState(false);
  const [weekLoading, setWeekLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Each source loads on its own, so one failure never empties the whole page.
  const fetchGlobalData = useCallback(async () => {
    const names = Object.keys(SOURCES);
    const results = await Promise.allSettled(names.map((name) => apiClient.get(SOURCES[name], { silent: true })));
    const loaded = {}, errors = {};
    results.forEach((result, index) => {
      if (result.status === "fulfilled" && Array.isArray(result.value.data)) loaded[names[index]] = result.value.data;
      else errors[names[index]] = true;
    });
    setData((previous) => ({ ...previous, ...loaded }));
    setFailed(errors);
  }, []);
  useEffect(() => { fetchGlobalData(); }, [fetchGlobalData, attempt]);

  const { students, users, classes, fees, terms, discipline } = data;
  const term = useMemo(() => (terms ? currentSchoolTerm(terms, today) : null), [terms, today]);
  const termsSettled = Boolean(terms) || Boolean(failed.terms);
  // In the holidays the newest registers are in the last week of the term.
  const latestDay = term?.state === "ended" ? term.end : today;
  const shownDay = weekDay || latestDay;

  useEffect(() => {
    if (!termsSettled) return undefined;
    let cancelled = false;
    setWeekLoading(true);
    setWeekFailed(false);
    const loadWeek = (day) => Promise.all(schoolWeek(day).filter((date) => date <= today).map(async (date) =>
      attendanceDay(date, (await apiClient.get("/admin/attendance/summary", { params: { date }, silent: true })).data)));
    (async () => {
      let days = await loadWeek(shownDay);
      // Early in a week nothing may be marked yet. Show the week before instead, once, unless the administrator chose the week.
      if (!weekDay && !days.some((day) => day.marked)) {
        const before = await loadWeek(shiftDay(shownDay, -7));
        if (before.some((day) => day.marked)) days = before;
      }
      if (!cancelled) setWeek(days);
    })()
      .catch(() => { if (!cancelled) { setWeekFailed(true); setWeek(null); } })
      .finally(() => { if (!cancelled) setWeekLoading(false); });
    return () => { cancelled = true; };
  }, [termsSettled, shownDay, weekDay, today, attempt]);

  const pupils = useMemo(() => (students ? presentPupils(students) : null), [students]);
  const rooms = useMemo(() => (classes && students ? pupilsByClass(classes, students) : null), [classes, students]);
  const finance = useMemo(() => (fees ? calculateDashboardFinance(fees) : null), [fees]);
  const conduct = useMemo(() => (discipline ? disciplineByType(discipline, term) : null), [discipline, term]);
  const teachers = users?.filter((user) => user.role === "TEACHER" && user.isActive !== false && !user.isArchived);
  const lastMarked = week?.findLast((day) => day.marked);
  const paidPercent = finance?.totalFees > 0 ? wholePercent(finance.totalPaid, finance.totalFees) : null;
  const value = (source, ready, words) => (ready ? words() : failed[source] ? NOT_AVAILABLE : "…");

  const alerts = [];
  if (term?.state === "ended" && term.openClasses > 0) alerts.push({ tone: "amber", title: `${term.name} ${term.academicYear} is over but still open`, detail: `It ended on ${shortDay(term.end)} and is open in ${plural(term.openClasses, "class", "classes")}.`, ...(ROLLOVER_ENABLED ? { to: `${ADMIN}/academic-rollover`, action: "Go to the year rollover" } : { to: `${ADMIN}/terms`, action: "Go to terms" }) });
  const withoutClass = pupils?.filter((pupil) => !pupil.classId).length;
  if (withoutClass) alerts.push({ tone: "rose", title: `${plural(withoutClass, "pupil has", "pupils have")} no class`, detail: "They are missing from registers and gradebooks.", to: `${ADMIN}/students`, action: "See pupils" });
  const withoutLogin = pupils?.filter((pupil) => !pupil.userId).length;
  if (withoutLogin) alerts.push({ tone: "blue", title: `${plural(withoutLogin, "pupil has", "pupils have")} no login yet`, detail: "They cannot see their own results.", to: `${ADMIN}/student-access`, action: "Make pupil accounts" });
  const alertsReady = (students || failed.students) && termsSettled;
  const anyFailed = Object.keys(failed).length > 0 || weekFailed;

  const actions = [
    ["Add pupil", "students", UserPlus], ["Attendance", "attendance", CalendarCheck], ["Publish results", "publish-results", Megaphone],
    ["Report cards", "reports", NotebookPen], ["Pupil accounts", "student-access", KeyRound], ["Add teacher", "teachers", Presentation],
  ];

  const step = (amount) => setWeekDay(shiftDay(week?.[0]?.date ?? shownDay, amount));
  const nextWeekStarts = week?.[0] ? shiftDay(week[0].date, 7) : null;

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="School overview" subtitle={longDay(today)}>
        {anyFailed && <button type="button" className={quietButton} onClick={() => setAttempt((number) => number + 1)}><RefreshCw size={16} aria-hidden="true" />Try again</button>}
        {term && <TermCard term={term} />}
      </PageHeader>

      <div className="mb-6 grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
        <StatCard label="Pupils" icon={GraduationCap} to={`${ADMIN}/students`} value={value("students", pupils, () => count(pupils.length))} note={rooms ? `In ${plural(rooms.filter((room) => room.count).length, "class", "classes")}` : null} />
        <StatCard label="Teachers" icon={Presentation} to={`${ADMIN}/teachers`} value={value("users", teachers, () => count(teachers.length))} note={teachers ? "With an active account" : null} />
        <StatCard label="Attendance" icon={CalendarCheck} tone="emerald" to={`${ADMIN}/attendance`}
          value={lastMarked ? `${lastMarked.rate}%` : weekFailed ? NOT_AVAILABLE : week ? "No register" : "…"}
          note={lastMarked ? `Present on ${showDay(lastMarked.date, { weekday: "short", day: "numeric", month: "short" })}` : week ? "In the week shown" : null} />
        <StatCard label="Fees paid" icon={Wallet} tone="amber" to={`${ADMIN}/fees`} value={value("fees", finance, () => (paidPercent === null ? "None yet" : `${paidPercent}%`))} note={finance ? (paidPercent === null ? "No fees recorded" : `${count(finance.totalOutstanding)} still to pay`) : null} />
      </div>

      <div className="mb-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Attendance by day" subtitle={week?.length ? `Week of ${shortDay(week[0].date)} to ${shortDay(shiftDay(week[0].date, 4))}` : null}
          action={(
            <div className="flex gap-2">
              <button type="button" className={`${quietButton} !px-2`} aria-label="Week before" disabled={weekLoading} onClick={() => step(-7)}><ChevronLeft size={16} /></button>
              <button type="button" className={`${quietButton} !px-2`} aria-label="Week after" disabled={weekLoading || !nextWeekStarts || nextWeekStarts > today} onClick={() => step(7)}><ChevronRight size={16} /></button>
            </div>
          )}>
          <div className={weekLoading && week ? "opacity-50" : ""}>
            {week ? <AttendanceChart days={week} /> : <Waiting failed={weekFailed} />}
          </div>
        </Card>
        <Card title="Needs your attention">
          {alerts.length > 0 ? <ul className="-mx-2 space-y-1">{alerts.map((alert) => <Alert key={alert.title} {...alert} />)}</ul>
            : !alertsReady ? <Waiting />
              : failed.students || failed.terms ? <Waiting failed />
                : <p className="flex items-center gap-3 text-sm text-slate-600"><IconTile icon={CircleCheck} tone="emerald" />Nothing is waiting for you.</p>}
        </Card>
      </div>

      <div className="mb-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Pupils in each class" action={<Link to={`${ADMIN}/classes`} className="text-sm font-medium text-blue-700 hover:underline">See classes</Link>}>
          {rooms ? <ul className="space-y-2.5">{rooms.map((room) => <Bar key={room.id} label={room.name} value={room.count} most={Math.max(...rooms.map((entry) => entry.count))} />)}</ul>
            : <Waiting failed={failed.classes || failed.students} />}
        </Card>
        <div className="flex flex-col gap-6">
          <Card title="School fees" subtitle="All fees recorded">
            {!finance ? <Waiting failed={failed.fees} /> : paidPercent === null ? <p className="text-sm text-slate-500">No fees are recorded yet, so there is nothing to show.</p> : (
              <>
                <div className="h-3 overflow-hidden rounded-full bg-blue-100" role="img" aria-label={`${paidPercent}% of fees are paid`}><div className="h-full bg-blue-600" style={{ width: `${Math.min(paidPercent, 100)}%` }} /></div>
                <dl className="mt-4 space-y-2 text-sm">
                  {[["Paid", finance.totalPaid], ["Still to pay", finance.totalOutstanding], ["All fees", finance.totalFees]].map(([label, amount]) => <div key={label} className="flex justify-between gap-3"><dt className="text-slate-500">{label}</dt><dd className="tabular-nums font-medium text-slate-900">{count(amount)}</dd></div>)}
                </dl>
              </>
            )}
          </Card>
          <Card className="flex-1" title="Discipline" subtitle={term ? `${term.name} ${term.academicYear}` : null} action={<Link to={`${ADMIN}/discipline`} className="text-sm font-medium text-blue-700 hover:underline">See records</Link>}>
            {!conduct || !termsSettled ? <Waiting failed={failed.discipline} /> : failed.terms ? <Waiting failed /> : conduct.total === 0 ? <p className="text-sm text-slate-500">No records this term.</p> : (
              <>
                <p className="mb-3 text-sm text-slate-500"><b className="text-2xl font-semibold text-slate-900">{count(conduct.total)}</b> {conduct.total === 1 ? "record" : "records"}</p>
                <ul className="space-y-2.5">{conduct.types.slice(0, 4).map((type) => <Bar key={type.label} label={type.label} value={type.count} most={conduct.types[0].count} />)}</ul>
                {conduct.types.length > 4 && <p className="mt-3 text-xs text-slate-500">And {plural(conduct.types.length - 4, "other type")}.</p>}
              </>
            )}
          </Card>
        </div>
      </div>

      <Card title="Quick actions">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {actions.map(([label, page, icon]) => <QuickAction key={page} label={label} page={page} icon={icon} />)}
        </div>
      </Card>
    </div>
  );
}

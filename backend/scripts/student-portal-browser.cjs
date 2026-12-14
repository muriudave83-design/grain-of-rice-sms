// Browser check of the pupil portal and the administrator pages, at phone and computer size.
// Made-up people in a disposable local database only. Needs a frontend build made with
// VITE_API_URL=http://127.0.0.1:55500/api.
// Usage: DATABASE_URL=... FRONTEND_DIST=<build folder> SHOTS=<output folder> node --experimental-websocket scripts/student-portal-browser.cjs
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), http = require("node:http");
const { spawn, execFileSync } = require("node:child_process"), { randomBytes } = require("node:crypto");
assert.match(process.env.DATABASE_URL ?? "", /^postgresql:\/\/portal_test@127\.0\.0\.1:55496\/grain_portal_build_20261214_browser\w*$/);
const dist = path.resolve(process.env.FRONTEND_DIST), shots = path.resolve(process.env.SHOTS);
fs.mkdirSync(shots, { recursive: true });
process.env.JWT_SECRET = randomBytes(40).toString("hex");
require("ts-node/register/transpile-only");
const { prisma } = require("../src/prisma/client"), { app } = require("../src/server"), { hashPassword } = require("../src/utils/password");

const SITE = "http://localhost:5173";
const SIZES = { phone: { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, computer: { width: 1366, height: 800, deviceScaleFactor: 1, mobile: false } };
const pending = new Map(), problems = [], passed = [], pages = [], wide = [];
let sequence = 0, ws, chrome, api, site, where = "start", size = "phone";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++sequence, timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timed out: ${method}`)); }, 30000);
  pending.set(id, { resolve: (value) => { clearTimeout(timer); resolve(value); }, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
async function run(expression) {
  const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(`Page script failed: ${result.exceptionDetails.exception?.description ?? expression}`);
  return result.result?.value;
}
async function until(expression, note = expression) {
  for (let tries = 0; tries < 120; tries++) { if (await run(expression).catch(() => false)) return; await sleep(100); }
  throw new Error(`Not reached at ${where} (${size}): ${note}`);
}
const text = () => run("document.body.innerText");
const shows = (words) => until(`document.body.innerText.includes(${JSON.stringify(words)})`, `"${words}" on screen`);
const setSize = async (name) => { size = name; await send("Emulation.setDeviceMetricsOverride", SIZES[name]); };
async function shot(name, full = true) {
  const height = full ? Math.min(await run("Math.max(document.documentElement.scrollHeight, innerHeight)"), 4000) : SIZES[size].height;
  const { data } = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: SIZES[size].width, height, scale: 1 } });
  fs.writeFileSync(path.join(shots, `${name}-${size}.png`), Buffer.from(data, "base64"));
}
async function open(address) {
  where = address;
  await send("Page.navigate", { url: SITE + address });
  await until('document.readyState === "complete" && document.querySelector("#root")?.childElementCount > 0');
  await sleep(700);
}
const fill = (selector, value) => run(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});const proto=el.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,${JSON.stringify(String(value))});el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`);
const click = (label, within = "document") => run(`(()=>{const el=[...${within}.querySelectorAll('button,a')].find(b=>b.textContent.trim().startsWith(${JSON.stringify(label)}));if(!el)throw new Error('No button: '+${JSON.stringify(label)});el.click();})()`);
async function login(identifier, password, home) {
  await open("/login");
  await run("localStorage.clear();sessionStorage.clear()");
  await open("/login");
  await fill("#identifier", identifier);
  await fill("input[type=password]", password);
  await run('document.querySelector("form").requestSubmit()');
  if (home) await until(`location.pathname.startsWith(${JSON.stringify(home)})`);
}
async function checkWidth(strict) {
  const over = (await run("document.documentElement.scrollWidth")) - SIZES[size].width;
  if (over > 1) (strict ? problems : wide).push(`${where} (${size}) is ${over}px wider than the screen`);
}

async function seed() {
  const password = randomBytes(18).toString("base64url"), hash = await hashPassword(password);
  const person = (name, role) => prisma.user.create({ data: { name, email: `${role.toLowerCase()}@example.invalid`, password: hash, role, mustChangePassword: false } });
  const [admin, teacher, parent] = [await person("Sample Administrator", "ADMIN"), await person("Sample Teacher", "TEACHER"), await person("Sample Parent", "PARENT")];
  const room = await prisma.class.create({ data: { name: "Sample Grade 5" } });
  const term = await prisma.term.create({ data: { classId: room.id, name: "Term 3", academicYear: "2026", startDate: new Date("2026-08-31"), endDate: new Date("2026-12-18") } });
  await prisma.term.create({ data: { classId: room.id, name: "Term 2", academicYear: "2026", startDate: new Date("2026-05-04"), endDate: new Date("2026-08-07"), isActive: false, isLocked: true } });
  const work = [];
  for (const name of ["English", "Kiswahili", "Mathematics", "Science"]) {
    const subject = await prisma.subject.create({ data: { name } });
    await prisma.classSubject.create({ data: { classId: room.id, subjectId: subject.id } });
    const grant = await prisma.teacherSubject.create({ data: { classId: room.id, subjectId: subject.id, teacherId: teacher.id } });
    for (const [title, maxPoints] of [["Opening test", 20], ["Midterm exam", 50], ["End of term exam", 80]]) work.push(await prisma.assignment.create({ data: { title: `${title}`, teacherSubjectId: grant.id, termId: term.id, maxPoints } }));
  }
  const pupils = [];
  for (const [index, name] of ["Amani", "Baraka", "Chebet", "Dalila", "Ekai", "Faraja"].entries()) {
    const pupil = await prisma.student.create({ data: { firstName: name, lastName: "Sample", admissionNo: `TEST/${String(index + 1).padStart(3, "0")}`, classId: room.id } });
    await prisma.studentClassEnrollment.create({ data: { studentId: pupil.id, classId: room.id, classNameSnapshot: room.name, status: "CURRENT", startedAt: new Date("2026-01-05"), source: "SYNTHETIC" } });
    // The last pupil has no mark in the last exam, so that pupil must be left out of publishing.
    for (const [item, entry] of work.entries()) if (!(index === 5 && item === 11)) await prisma.score.create({ data: { studentId: pupil.id, assignmentId: entry.id, score: Math.round(entry.maxPoints * (0.62 + ((index * 7 + item * 5) % 35) / 100)), maxPoints: entry.maxPoints } });
    pupils.push(pupil);
  }
  await prisma.parent.create({ data: { name: "Sample Parent", userId: parent.id, students: { create: { studentId: pupils[0].id } } } });
  const register = (date, status, morning, afternoon) => prisma.attendanceSession.create({ data: { classId: room.id, teacherId: teacher.id, termId: term.id, date: new Date(date), status, entries: { create: pupils.flatMap((pupil) => [{ studentId: pupil.id, period: "MORNING", status: morning }, { studentId: pupil.id, period: "AFTERNOON", status: afternoon }]) } } });
  return { admin, teacher, parent, password, room, term, pupils, register };
}

async function main() {
  const [identity] = await prisma.$queryRawUnsafe("SELECT system_identifier::text AS cluster FROM pg_control_system()");
  assert.equal(identity.cluster, "7717883036705926092");
  assert.equal(await prisma.user.count(), 0, "Use a fresh disposable database");
  for (let round = 0; round < 3; round++) await Promise.allSettled(Array.from({ length: 40 }, () => prisma.user.count()));
  const data = await seed();
  api = await new Promise((resolve) => { const server = app.listen(55500, "127.0.0.1", () => resolve(server)); });
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon" };
  site = http.createServer((req, res) => {
    const wanted = path.join(dist, decodeURIComponent(new URL(req.url, SITE).pathname));
    const file = wanted.startsWith(dist) && fs.existsSync(wanted) && fs.statSync(wanted).isFile() ? wanted : path.join(dist, "index.html");
    res.setHeader("Content-Type", types[path.extname(file)] ?? "application/octet-stream");
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((resolve, reject) => site.once("error", reject).listen(5173, "localhost", resolve));
  const profile = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "portal-browser-"));
  chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", "--remote-debugging-port=55502", "--remote-debugging-address=127.0.0.1", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-background-networking", "--disable-sync", "--disable-extensions", "--disable-component-update", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1", "about:blank"], { stdio: "ignore", windowsHide: true });
  let tab;
  for (let tries = 0; tries < 100 && !tab; tries++) tab = await fetch("http://127.0.0.1:55502/json/new?about:blank", { method: "PUT" }).then((res) => res.json()).catch(() => sleep(100));
  ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener("open", resolve, { once: true }); ws.addEventListener("error", reject, { once: true }); });
  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id) { const entry = pending.get(message.id); pending.delete(message.id); if (entry) message.error ? entry.reject(new Error(message.error.message)) : entry.resolve(message.result); }
    if (message.method === "Page.javascriptDialogOpening") void send("Page.handleJavaScriptDialog", { accept: true });
    if (message.method === "Runtime.exceptionThrown") problems.push(`${where} (${size}) script error: ${message.params.exceptionDetails.exception?.description?.split("\n")[0]}`);
    if (message.method === "Network.responseReceived") { const { url, status } = message.params.response; if (url.includes(":55500/") && status >= 400) problems.push(`${where} (${size}) ${status} from ${new URL(url).pathname}`); }
  });
  for (const area of ["Page", "Network", "Runtime"]) await send(`${area}.enable`);
  const both = async (address, name, check, strict = true) => {
    for (const each of Object.keys(SIZES)) {
      await setSize(each); await open(address);
      if (check) await check();
      assert.ok((await text()).trim().length > 20, `${address} is blank`);
      await checkWidth(strict); if (name) await shot(name);
    }
    pages.push(address);
  };

  const printedCards = async (address, name, words) => {
    await setSize("computer"); await open(address);
    await until(`document.querySelectorAll('select')[0]?.options.length>1`);
    await fill("select", data.room.id);
    await until(`[...document.querySelectorAll('select')[1].options].some(o=>o.value===${JSON.stringify(String(data.term.id))})`);
    await run(`(()=>{const el=document.querySelectorAll('select')[1];Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(el,${JSON.stringify(String(data.term.id))});el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await sleep(300); await click("Generate Class Reports"); await shows(words);
    assert.equal(await run(`[...document.querySelectorAll('.report-attendance')].filter(e=>e.innerText.includes(${JSON.stringify(words)})).length`), 6);
    await shot(name);
    fs.writeFileSync(path.join(shots, `${name}-printed.pdf`), Buffer.from((await send("Page.printToPDF", { printBackground: true, preferCSSPageSize: true })).data, "base64"));
  };

  await both("/login", "01-sign-in", () => shows("Email or admission number"));
  await setSize("computer");
  await login(data.admin.email, data.password, "/dashboard/admin");
  passed.push("Administrator signs in by email");

  // Pupil accounts, through the real buttons.
  await open("/dashboard/admin/student-access");
  await shows("Sample Grade 5 (0 of 6");
  await fill("main select, select", data.room.id);
  await shows("Create accounts for the 6 pupils without one");
  await shot("02-accounts-before");
  await click("Create accounts for the 6");
  await shows("6 sign-in slips");
  await shows("Every pupil has an account");
  await shot("03-slips");
  await setSize("phone"); await sleep(300); await checkWidth(false); await shot("03-slips"); await setSize("computer");
  const slips = await run(`[...document.querySelectorAll('article')].map(a=>[...a.querySelectorAll('strong')].map(s=>s.textContent))`);
  assert.equal(slips.length, 6); assert.equal(new Set(slips.map((entry) => entry[1])).size, 6);
  fs.writeFileSync(path.join(shots, "slips-printed.pdf"), Buffer.from((await send("Page.printToPDF", { printBackground: true, preferCSSPageSize: true })).data, "base64"));
  const sheets = async () => (Buffer.from((await send("Page.printToPDF", { preferCSSPageSize: true })).data, "base64").toString("latin1").match(/\/Type\s*\/Page\b/g) ?? []).length;
  assert.equal(await sheets(), 1, "six slips print on one sheet, with no blank one");
  await run("(()=>{const sheet=document.querySelector('.slip-sheet');const six=[...sheet.children];for(let i=0;i<4;i++)for(const slip of six){const copy=slip.cloneNode(true);copy.dataset.copy='1';sheet.append(copy);}})()");
  const thirty = await sheets();
  assert.ok(thirty >= 2 && thirty <= 4, `thirty slips print on ${thirty} sheets`);
  await run("document.querySelectorAll('[data-copy]').forEach(e=>e.remove())");
  passed.push(`A whole class gets six different slips; thirty slips print on ${thirty} sheets`);
  await click("New password", `[...document.querySelectorAll('tr')].find(r=>r.textContent.includes('TEST/002'))`);
  await shows("New password made for Baraka Sample");
  const second = await run("document.querySelectorAll('article strong')[1].textContent");
  assert.notEqual(second, slips[1][1]);
  await click("Switch off", `[...document.querySelectorAll('tr')].find(r=>r.textContent.includes('TEST/003'))`);
  await shows("Chebet Sample's account is switched off");
  await shot("04-accounts-after");
  passed.push("Password reset and switch off work from the page");
  await open("/dashboard/admin/student-access");
  assert.ok(!(await text()).includes(second), "A reload must not bring a password back");
  passed.push("Passwords are gone after a reload");

  // Before publishing: no attendance confirmed, nothing published.
  const [amani] = data.pupils;
  await login(slips[0][0].toLowerCase(), slips[0][1], "/student/dashboard");
  passed.push("Pupil signs in with the admission number");
  await both("/student/dashboard", "05-pupil-home-before", () => shows("Report card: not yet published"));
  await both("/student/grades", "06-marks-provisional", async () => { await shows("Provisional"); await shows("Not yet published"); });
  await both("/student/attendance", "07-attendance-empty", () => shows("No attendance has been recorded"));
  await both("/student/report-cards", null, () => shows("Not yet published"));
  await both("/student/profile", "08-pupil-profile", () => shows("TEST/001"));
  await both("/change-password", "09-change-password");
  const missing = data.pupils[5].id;
  assert.ok(missing);
  await login(slips[5][0], slips[5][1], "/student/dashboard");
  await open("/student/grades"); await shows("Missing"); await shot("10-marks-missing");
  const refused = problems.length;
  await open("/dashboard/admin/student-access"); await shows("Access restricted");
  assert.equal(problems.length, refused);
  passed.push("A pupil cannot open the administrator pages");

  // Publish.
  await data.register("2026-09-07", "DRAFT", "PRESENT", "ABSENT");
  await setSize("computer");
  await login(data.admin.email, data.password, "/dashboard/admin");
  await open("/dashboard/admin/publish-results");
  await fill("select", data.room.id);
  await shows("5 ready, 1 left out"); await shows("Science: No mark for End of term exam");
  await shot("11-publish-preview");
  await setSize("phone"); await sleep(300); await checkWidth(false); await shot("11-publish-preview"); await setSize("computer");
  await click("Publish results for 5");
  await shows("Results published for 5 pupils. 1 left out"); await shows("5 already published");
  await shot("12-published");
  passed.push("Publishing releases five pupils and names the sixth with the reason");

  // Attendance wording before any register is submitted, in every place it shows.
  await login(slips[0][0], slips[0][1], "/student/dashboard");
  await both(`/student/report-cards/${data.term.id}`, "13-report-card", () => shows("Attendance not yet finalized"));
  await login(data.parent.email, data.password, "/parent");
  await both(`/parent/report-cards/${amani.id}/${data.term.id}`, "14-parent-card", () => shows("Attendance not yet finalized"), false);
  await login(data.teacher.email, data.password, "/teacher");
  await setSize("computer");
  await printedCards("/teacher/reports", "15-teacher-cards", "Attendance not yet finalized");
  await login(data.admin.email, data.password, "/dashboard/admin");
  await printedCards("/dashboard/admin/reports", "15-admin-cards", "Attendance not yet finalized");
  passed.push("Report cards say attendance is not yet finalized for pupil, parent, teacher and administrator, on screen and in print");

  await data.register("2026-09-08", "SUBMITTED", "PRESENT", "PRESENT");
  await data.register("2026-09-09", "SUBMITTED", "LATE", "PRESENT");
  await data.register("2026-09-10", "SUBMITTED", "ABSENT", "ABSENT");
  await login(slips[0][0], slips[0][1], "/student/dashboard");
  await both("/student/dashboard", "16-pupil-home-after", () => shows("Report card"));
  await both("/student/grades", "17-marks-published", () => shows("Published"));
  await both("/student/attendance", "18-attendance", async () => { await shows("Not yet confirmed"); await shows("Confirmed"); await until(`/Mon,? 7 Sept? 2026, Afternoon/.test(document.body.innerText)`); });
  await both("/student/report-cards", "19-report-cards", () => shows("View report card"));
  await both(`/student/report-cards/${data.term.id}`, "20-report-card-attendance", () => shows("Present: "));
  passed.push("Pupil sees published marks, sessions one by one and the report card");

  // Every administrator page opens without an error.
  await setSize("computer");
  await login(data.admin.email, data.password, "/dashboard/admin");
  await printedCards("/dashboard/admin/reports", "21-admin-cards-attendance", "Present: 1");
  const admin = ["", "students", `students/${amani.id}`, `students/${amani.id}/edit`, "teachers", "parents", "parents/new", "classes", `classes/${data.room.id}/students`, "grades", "exams", "fees", "payments", "sponsorship", "discipline", "users", "subjects", "categories", "teacher-subjects", "class-subjects", "attendance", "attendance-analytics", `attendance/${data.room.id}`, "audit-logs", "archived", "reports", `reports/${amani.id}`, "terms", "teaching-groups", "attendance-reports", "student-access", "publish-results"];
  for (const [index, address] of admin.entries()) await both(`/dashboard/admin${address ? `/${address}` : ""}`, `admin-${String(index + 1).padStart(2, "0")}-${(address || "home").replace(/\W+/g, "-")}`, null, false);
  await setSize("computer"); await open("/dashboard/admin");
  assert.ok(!/Rollover/i.test(await text()), "The rollover must stay out of the menu");
  passed.push(`${admin.length} administrator pages open at both sizes; the rollover is not in the menu`);
}

main().then(() => null, (error) => error).then(async (error) => {
  if (error) { problems.push(`${where}: ${error.message}`); await shot("failure").catch(() => {}); process.exitCode = 1; }
  console.log(JSON.stringify({ result: error ? "FAIL" : "PASS", passed, pagesOpened: pages.length, problems: [...new Set(problems)], widerThanScreen: [...new Set(wide)] }, null, 2));
  ws?.close();
  if (chrome) try { execFileSync("taskkill", ["/PID", String(chrome.pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* already closed */ }
  for (const server of [api, site]) if (server) { server.closeAllConnections?.(); server.close(); }
  await prisma.$disconnect();
});

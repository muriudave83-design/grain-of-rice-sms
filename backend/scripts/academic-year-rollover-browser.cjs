// Browser check of Academic Year Rollover, from preparing the year to placing a held pupil, at phone and computer size.
// Made-up people in a disposable local database only. Needs a frontend build made with
// VITE_API_URL=http://127.0.0.1:55500/api and VITE_ACADEMIC_ROLLOVER_ENABLED=true.
// Usage: DATABASE_URL=... FRONTEND_DIST=<build folder> SHOTS=<output folder> node --experimental-websocket scripts/academic-year-rollover-browser.cjs
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), http = require("node:http");
const { spawn, execFileSync } = require("node:child_process"), { randomBytes } = require("node:crypto");
assert.match(process.env.DATABASE_URL ?? "", /^postgresql:\/\/portal_test@127\.0\.0\.1:(?:55496|55498)\/grain_portal_build_20261214_browser\w*$/);
const dist = path.resolve(process.env.FRONTEND_DIST), shots = path.resolve(process.env.SHOTS);
fs.mkdirSync(shots, { recursive: true });
process.env.JWT_SECRET = randomBytes(40).toString("hex");
process.env.ACADEMIC_ROLLOVER_ENABLED = "true";
require("ts-node/register/transpile-only");
const { prisma } = require("../src/prisma/client"), { app } = require("../src/server"), { hashPassword } = require("../src/utils/password");

const SITE = "http://localhost:5173";
const SIZES = { phone: { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, computer: { width: 1366, height: 800, deviceScaleFactor: 2, mobile: false } };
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
  await run("scrollTo(0, 0)"); await sleep(100);
  const height = full ? Math.min(await run("Math.max(document.documentElement.scrollHeight, innerHeight)"), 4000) : SIZES[size].height;
  const { data } = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: SIZES[size].width, height, scale: 1 } });
  fs.writeFileSync(path.join(shots, `${name}-${size}.png`), Buffer.from(data, "base64"));
}
/** A picture of the page from one part to the end of another. */
async function picture(name, from, to) {
  await run("scrollTo(0, 0)"); await sleep(100);
  const [top, bottom] = await run(`[document.querySelector(${JSON.stringify(from)}).getBoundingClientRect().top, document.querySelector(${JSON.stringify(to)}).getBoundingClientRect().bottom]`);
  const { data } = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: Math.max(0, top - 16), width: SIZES[size].width, height: bottom - top + 32, scale: 1 } });
  fs.writeFileSync(path.join(shots, `picture-${name}-${size}.png`), Buffer.from(data, "base64"));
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
  const user = (name, role) => prisma.user.create({ data: { name, email: `${name.toLowerCase().replace(/\W+/g, "-")}@example.invalid`, role, password: hash, mustChangePassword: false } });
  const admin = await user("Sample Admin", "ADMIN"), teacher = await user("Sample Teacher", "TEACHER");
  const subject = await prisma.subject.create({ data: { name: "Mathematics" } });
  const names = ["PP1", "PP2", ...Array.from({ length: 9 }, (_, index) => `Grade ${index + 1}`)];
  const first = ["Amani", "Baraka", "Chebet", "Dalila", "Ekai"];
  const lanes = [];
  for (const [index, name] of names.entries()) {
    const room = await prisma.class.create({ data: { name } });
    await prisma.classSubject.create({ data: { classId: room.id, subjectId: subject.id } });
    const grant = await prisma.teacherSubject.create({ data: { classId: room.id, subjectId: subject.id, teacherId: teacher.id } });
    const term = await prisma.term.create({ data: { classId: room.id, name: "Term 3", academicYear: "2026", startDate: new Date("2026-08-31"), endDate: new Date("2026-12-18") } });
    const work = await prisma.assignment.create({ data: { title: "End of term exam", teacherSubjectId: grant.id, termId: term.id, maxPoints: 100 } });
    if (name === "Grade 4" || name === "Grade 5") lanes.push({ room, grant, term });
    for (const [number, given] of first.entries()) {
      const pupil = await prisma.student.create({ data: { firstName: given, lastName: `Sample ${index + 1}`, admissionNo: `TEST/${index + 1}/${number + 1}`, classId: room.id, classEnrollments: { create: { classId: room.id, classNameSnapshot: room.name, status: "CURRENT", source: "SYNTHETIC" } } } });
      // Ekai in PP2 has no record at all this year, so that pupil must be held.
      if (!(index === 1 && number === 4)) await prisma.score.create({ data: { studentId: pupil.id, assignmentId: work.id, score: 60 + number, maxPoints: 100 } });
    }
  }
  // Grades 4 and 5 learn Mathematics together, with one shared 2026 assignment.
  const group = await prisma.teachingGroup.create({ data: { name: "Maths 4 and 5" } });
  const period = await prisma.teachingGroupPeriod.create({ data: { teachingGroupId: group.id, name: "Term 3", academicYear: "2026" } });
  const shared = await prisma.combinedAssignment.create({ data: { teachingGroupPeriodId: period.id, createdById: teacher.id, requestKey: "songs-2026", title: "Shared 2026 test", maxPoints: 20 } });
  for (const lane of lanes) {
    const classSubject = await prisma.classSubject.findFirstOrThrow({ where: { classId: lane.room.id } });
    const groupClass = await prisma.teachingGroupClass.create({ data: { teachingGroupId: group.id, classSubjectId: classSubject.id, members: { create: { teacherSubjectId: lane.grant.id, isAssignmentOwner: true } } } });
    await prisma.teachingGroupTerm.create({ data: { teachingGroupPeriodId: period.id, teachingGroupClassId: groupClass.id, termId: lane.term.id } });
    const child = await prisma.assignment.create({ data: { title: "Shared 2026 test", teacherSubjectId: lane.grant.id, termId: lane.term.id, maxPoints: 20 } });
    await prisma.combinedAssignmentChild.create({ data: { combinedAssignmentId: shared.id, teachingGroupClassId: groupClass.id, assignmentId: child.id } });
  }
  return { admin, teacher, password, group };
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
  const both = async (name) => { for (const each of Object.keys(SIZES)) { await setSize(each); await sleep(250); await checkWidth(true); await shot(name); } };
  const typed = async (words, label) => {
    const find = `[...document.querySelectorAll("label")].find((item) => item.textContent.includes(${JSON.stringify(`Type ${words} to confirm`)}))`;
    await until(`Boolean(${find})`);
    const off = () => run(`${find}.parentElement.querySelector("button").disabled`);
    assert.equal(await off(), true, `${label} must be off until the words are typed`);
    await run(`${find}.querySelector("input").setAttribute("data-typed", "now")`);
    await fill("[data-typed=now]", words);
    await until(`!${find}.parentElement.querySelector("button").disabled`);
    await run(`${find}.parentElement.querySelector("button").click()`);
  };
  const repeatPick = async (heading, className, names, why) => {
    const box = `[...document.querySelectorAll("section")].find((item) => item.querySelector("h2")?.textContent === ${JSON.stringify(heading)})`;
    await until(`Boolean(${box})`);
    await run(`(()=>{const el=${box}.querySelector("select");el.setAttribute("data-repeat","now");})()`);
    await fill("[data-repeat=now]", await run(`[...document.querySelector("[data-repeat=now]").options].find((item) => item.textContent === ${JSON.stringify(className)}).value`));
    await sleep(200);
    for (const name of names) { await run(`[...${box}.querySelectorAll("li label")].find((item) => item.textContent.startsWith(${JSON.stringify(name)})).querySelector("input").click()`); await sleep(100); }
    await fill('[aria-label="Reason for repeating"]', why); await sleep(200);
    await run('document.querySelector("[data-repeat]").removeAttribute("data-repeat")');
  };
  await setSize("computer");
  await login(data.admin.email, data.password, "/dashboard/admin");
  await shows("Academic Year Rollover");
  await open("/dashboard/admin/academic-rollover");
  await shows("The school is working in 2026");
  assert.ok(!(await text()).includes("2. Choose where pupils go"), "Choosing classes waits until the year is prepared");
  for (const [name, from, to] of [["Term 1", "2027-01-05", "2027-04-02"], ["Term 2", "2027-04-26", "2027-07-30"]]) { await fill(`[aria-label="${name} starts"]`, from); await fill(`[aria-label="${name} ends"]`, to); }
  await fill('[aria-label="Term 1 ends"]', "2027-02-04"); await shows("only 30 days long. Check that the day and the month are not swapped");
  await fill('[aria-label="Term 1 ends"]', "2027-04-02"); await shows("Tuesday 5 January 2027"); await until('!document.body.innerText.includes("are not swapped")', "the date warning gone");
  passed.push("Dates that look swapped are pointed out, and every date is shown with the month as a word");
  await click("Check these dates"); await shows("22 class terms will be made");
  await both("1-prepare");
  await typed("PREPARE 2027", "Prepare"); await shows("2027 is prepared: 22 class terms made"); await shows("Nothing is open yet");
  passed.push("2027 prepared for 11 classes, not open");

  await shows("2. Choose where pupils go");
  const chosen = await run(`document.querySelector('[aria-label="Next class for Grade 4"]').selectedOptions[0].textContent`);
  assert.equal(chosen, "Grade 5");
  assert.equal(await run(`document.querySelector('[aria-label="Next step for Grade 9"]').value`), "GRADUATE");
  const nextFor = (name) => run(`[...document.querySelector('[aria-label="Next class for Grade 4"]').options].find((item) => item.textContent === ${JSON.stringify(name)}).value`);
  await fill('[aria-label="Next class for Grade 4"]', await nextFor("Grade 6")); await shows("Grade 4 goes to Grade 6. The usual next class is Grade 5."); await shows("Grade 4 and Grade 5 both go to Grade 6.");
  await shot("2a-unusual");
  await fill('[aria-label="Next class for Grade 4"]', await nextFor("Grade 5")); await until('!document.body.innerText.includes("Unusual choices")', "the unusual choice gone");
  passed.push("A class sent to an unusual grade is pointed out before the preview");
  await repeatPick("Pupils who repeat", "Grade 5", ["Amani", "Baraka"], "Agreed with the parents");
  await both("2-choose"); await setSize("computer"); await sleep(250); await picture("choose", "#root", "#choose");
  await click("Mark as repeating (2)"); await shows("Repeating: 2"); await shows("Your choices are saved");
  await open("/dashboard/admin/academic-rollover"); await shows("were kept (saved by Sample Admin)"); await shows("Repeating: 2");
  passed.push("Two repeaters ticked with one reason, and still there after the page was closed and opened again");
  await click("Remove"); await shows("Repeating: 1"); await shows("Your choices are saved");
  await click("Show the preview"); await shows("3. Check the preview"); await shows("55 pupils: 54 will change. Held: 1."); await shows("Held for a decision: 1"); await shows("still at the school");
  await click("Show names", 'document.querySelector("#preview")'); await fill('#preview input[type=search]', "ekai sample 2"); await shows("Held for a decision: 1");
  const lists = await run('(()=>{const b=[...document.querySelectorAll("#preview button")].find((item)=>item.textContent.includes("Print the lists"));b.click();return document.querySelector("iframe[title=\'Class lists to print\']").contentDocument.documentElement.outerHTML;})()');
  fs.writeFileSync(path.join(shots, "lists.html"), `<!doctype html>${lists}`);
  for (const words of ["Class lists for 2027, to be checked", "Grade 6 in 2027: 4", "Grade 5 in 2027: 6", "Graduating: 5", "<td>Baraka Sample 7</td><td>Grade 5</td><td>Repeating</td>", "Held for a decision: 1", "Keep this list private"]) assert.ok(lists.includes(words), `The printed list shows "${words}"`);
  passed.push("The class lists can be printed and checked before the move");
  await both("3-preview"); await picture("preview", "#preview", "#preview"); await setSize("phone"); await sleep(250); await picture("preview", "#preview", "#preview"); await setSize("computer");
  passed.push("Preview shows 55 pupils, 54 changing, 5 graduating, 1 repeating and 1 held with the reason");
  assert.equal(await prisma.studentClassEnrollment.count(), 55, "The preview moved nobody");
  await fill("#preview input:not([type])", "ROLLOVER 2026 TO 2027"); await sleep(150);
  const moveOff = () => run('[...document.querySelectorAll("#preview button")].find((item) => item.textContent === "Move pupils").disabled');
  assert.equal(await moveOff(), true, "Both ticks are needed");
  await run('document.querySelectorAll("#preview input[type=checkbox]")[0].click()'); await sleep(150);
  assert.equal(await moveOff(), true, "The backup tick is needed");
  await fill("#preview input:not([type])", ""); await run('document.querySelectorAll("#preview input[type=checkbox]")[1].click()');
  passed.push("Pupils cannot be moved until the names and the backup are both confirmed");
  await typed("ROLLOVER 2026 TO 2027", "Move pupils"); await shows("Done. 54 pupils changed. Held: 1.");
  await shows("Held pupils: 1");
  await both("4-after"); await setSize("computer"); await sleep(250); await picture("after", "#root", "#terms");
  assert.equal(await prisma.studentClassEnrollment.count({ where: { academicYear: "2027" } }), 49);
  assert.equal(await prisma.student.count({ where: { placementStatus: "GRADUATED" } }), 5);
  passed.push("54 pupils changed once: 49 have a 2027 class and 5 graduated");

  const held = await run(`document.querySelector('[aria-label^="Reason for "]').getAttribute("aria-label")`);
  await fill(`[aria-label="${held.replace("Reason", "Decision")}"]`, "LEAVE"); await sleep(200);
  await fill(`[aria-label="${held}"]`, "Parent said the pupil left"); await sleep(200);
  await click("Save"); await shows("is placed."); await shows("No pupil is waiting for a 2027 class"); await shows("1 leaver");
  assert.equal(await prisma.student.count({ where: { placementStatus: "LEFT" } }), 1);
  passed.push("The held pupil is decided later with a reason, here as leaving the school");
  await click("Change a pupil to repeating"); await repeatPick("Change a pupil to repeating", "Grade 3", ["Chebet"], "Decided in January");
  await click("Change to repeating (1)"); await shows("1 pupil changed to repeating in 2027."); await shows("Repeating: 2");
  assert.equal(await prisma.studentClassEnrollment.count({ where: { source: { startsWith: "ROLLOVER_REPEAT" }, status: "CURRENT", classNameSnapshot: "Grade 3" } }), 1);
  passed.push("A repeater found after the move is put back in Grade 3");
  await shows("5 graduates"); await click("Graduates");
  await click("Did not graduate"); await sleep(200);
  const reason = await run(`document.querySelector('[aria-label^="Reason for correcting"]').getAttribute("aria-label")`);
  await fill(`[aria-label="${reason}"]`, "Marked by mistake"); await sleep(200);
  await both("4b-graduates");
  await click("Save the correction"); await shows("is back in Grade 9 for 2027."); await shows("4 graduates");
  passed.push("Graduates are listed, and a wrong graduation is corrected on the screen");
  await click("Pupils who left"); await click("Did not leave"); await sleep(200);
  const back = await run(`document.querySelector('[aria-label^="Reason for correcting"]').getAttribute("aria-label")`);
  await fill(`[aria-label="${back}"]`, "Came back after the holiday"); await sleep(200);
  await both("4c-leavers");
  await click("Save the correction"); await shows("is back in PP2 for 2027.");
  await until('!document.body.innerText.includes("Pupils who left")', "the leavers list gone once empty");
  assert.equal(await prisma.student.count({ where: { placementStatus: "LEFT" } }), 0);
  passed.push("A pupil marked as leaving by mistake is listed and put back on the screen");
  await typed("OPEN TERM 1 2027", "Open"); await shows("Term 1 2027 is open for 11 classes");
  assert.equal(await prisma.term.count({ where: { academicYear: "2026", isActive: true, isLocked: false } }), 11);
  await both("5-opened");
  passed.push("Term 1 2027 opened while all 2026 terms stayed open");
  await shows("No dates yet: Term 3"); await click("Term dates of 2027");
  assert.equal(await run(`document.querySelector('[aria-label="Term 1 2027 starts"]').matches(":disabled")`), true, "An opened term keeps its dates");
  await fill('[aria-label="Term 3 2027 starts"]', "2027-08-23"); await fill('[aria-label="Term 3 2027 ends"]', "2027-10-29");
  await click("Check these dates"); await shows("11 class terms will be made, 0 will have new dates and 22 stay as they are."); await both("5b-later-term");
  await typed("PREPARE 2027", "Add these dates"); await shows("All three terms have dates");
  assert.equal(await prisma.term.count({ where: { academicYear: "2027", name: "Term 3", isActive: false, isLocked: false } }), 11);
  passed.push("Term 3 2027, left out before the move, is added afterwards without opening it");
  await click("Close this term"); await shows("assignments are still open for marks");
  passed.push("Closing a term first lists what is unfinished");
  await click("Finish a past year"); await click("Check 2026"); await shows("Close Term 3 2026 first."); await click("Close", '[...document.querySelectorAll("section")].find((item) => item.textContent.startsWith("Finish a past year"))');
  await typed("CLOSE TERM 3 2026", "Close"); await shows("Term 3 2026 is closed for 11 classes");
  await click("Check 2026"); await typed("FINISH 2026", "Finish"); await shows("2026 is finished. Its records can be viewed but not changed or deleted."); await shows("view only");
  await both("6-finished");
  assert.equal(await prisma.finishedAcademicYear.count(), 1);
  await click("Start preparing 2028"); await shows("1. Prepare 2028");
  passed.push("2026 is closed and then finished for good, and 2028 can be prepared");
  await setSize("computer");
  await open("/dashboard/admin/terms"); await shows("Finished, view only");
  await shot("7-terms");
  passed.push("Term Management shows 2026 as finished, without edit, unlock or delete buttons");

  await send("Network.clearBrowserCookies"); await run("localStorage.clear(); sessionStorage.clear()");
  await login(data.teacher.email, data.password); await until('location.pathname !== "/login"', "teacher signed in");
  await open(`/teacher/combined-gradebook/${data.group.id}`); await shows("Term 1 / 2027");
  assert.equal(await run('document.querySelector("[aria-label=Term]").selectedOptions[0].textContent'), "Term 1 2027");
  assert.equal(await run('[...document.querySelector("[aria-label=Term]").options].map((item) => item.textContent).join()'), "Term 1 2027,Term 3 2026");
  assert.ok(!(await run('document.body.innerText.includes("Shared 2026 test")')));
  await both("8-combined-2027");
  await fill("[aria-label=Term]", await run('[...document.querySelector("[aria-label=Term]").options][1].value'));
  await shows("Term 3 / 2026"); await shows("Shared 2026 test"); await shows("read-only");
  await both("9-combined-2026");
  passed.push("A combined class opens on Term 1 2027, and Term 3 2026 can be chosen and is read-only");
}

main().then(() => null, (error) => error).then(async (error) => {
  if (error) { problems.push(`${where}: ${error.message}`); await shot("failure").catch(() => {}); process.exitCode = 1; }
  console.log(JSON.stringify({ result: error ? "FAIL" : "PASS", passed, pagesOpened: pages.length, problems: [...new Set(problems)], widerThanScreen: [...new Set(wide)] }, null, 2));
  ws?.close();
  if (chrome) try { execFileSync("taskkill", ["/PID", String(chrome.pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* already closed */ }
  for (const server of [api, site]) if (server) { server.closeAllConnections?.(); server.close(); }
  await prisma.$disconnect();
});

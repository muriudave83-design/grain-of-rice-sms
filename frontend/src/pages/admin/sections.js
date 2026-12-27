/** Admin pages that belong to one job share one menu item and one row of tabs. Every page keeps its own address. */
export const SECTIONS = {
  people: { title: "People", tabs: [["students", "Pupils"], ["parents", "Parents"], ["teachers", "Teachers"], ["administrators", "Administrators"]] },
  teaching: { title: "Subjects and teaching", tabs: [["subjects", "Subjects"], ["class-subjects", "Class subjects"], ["teacher-subjects", "Subject teachers"], ["teaching-groups", "Teaching groups"], ["categories", "Categories"]] },
  attendance: { title: "Attendance", tabs: [["attendance", "Today"], ["attendance-reports", "Reports"]] },
  fees: { title: "Fees", tabs: [["fees", "Fees"], ["sponsorship", "Sponsors"]] },
  results: { title: "Results", tabs: [["grades", "1. Approve marks"], ["reports", "2. Check report cards"], ["publish-results", "3. Publish"]] },
};

export const pageOf = (pathname) => pathname.split("/")[3] || "";
export const inSection = (section, pathname) => SECTIONS[section].tabs.some(([page]) => page === pageOf(pathname));

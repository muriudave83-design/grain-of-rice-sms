/** Prints class lists on plain paper, or saves them as a PDF from the print window. Names are written as text only. */
export function printLists({ title, note, groups }) {
  const frame = document.createElement("iframe");
  frame.title = "Class lists to print";
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;right:0;bottom:0";
  document.body.append(frame);
  const page = frame.contentDocument;
  const add = (parent, tag, text) => { const item = page.createElement(tag); if (text !== undefined) item.textContent = text; parent.append(item); return item; };
  page.title = title;
  add(page.head, "style", "@page{size:A4;margin:14mm}body{font:11pt system-ui,sans-serif;color:#111}h1{font-size:16pt;margin:0 0 4px}h2{font-size:12pt;margin:18px 0 6px;break-after:avoid}p{margin:0;color:#444}table{border-collapse:collapse;width:100%}td,th{border:1px solid #bbb;padding:4px 6px;text-align:left}th{background:#f1f5f9}tr{break-inside:avoid}td:first-child,th:first-child{width:2.5em}");
  add(page.body, "h1", title);
  add(page.body, "p", note);
  for (const group of groups) {
    add(page.body, "h2", `${group.name}: ${group.rows.length}`);
    const table = add(page.body, "table");
    const head = add(add(table, "thead"), "tr");
    for (const text of ["No.", "Pupil", ...group.columns]) add(head, "th", text);
    const body = add(table, "tbody");
    group.rows.forEach((row, index) => { const line = add(body, "tr"); for (const text of [index + 1, ...row]) add(line, "td", String(text ?? "")); });
  }
  const remove = () => setTimeout(() => frame.remove(), 500);
  frame.contentWindow.addEventListener("afterprint", remove, { once: true });
  frame.contentWindow.focus();
  frame.contentWindow.print();
}

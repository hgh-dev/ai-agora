import { marked } from "marked";
import DOMPurify from "dompurify";
import Turndown from "turndown";
// @ts-ignore The GFM plugin has no bundled declarations
import { gfm } from "turndown-plugin-gfm";
const converter = new Turndown({
  headingStyle: "atx",
  codeBlockStyle: "fenced",
  bulletListMarker: "-",
  br: "",
  hr: "---",
});
converter.use(gfm);
const escapeText = converter.escape.bind(converter);
converter.escape = (value: string) =>
  value
    .split(/(@[가-힣a-zA-Z0-9_]+)/g)
    .map((s, i) => (i % 2 ? s : escapeText(s)))
    .join("");
converter.addRule("decorations", {
  filter: ["u", "mark", "span", "s", "del"],
  replacement: (content, node) => {
    const tag = node.nodeName.toLowerCase();
    if (tag === "s" || tag === "del") return "~~" + content + "~~";
    if (tag === "span" || tag === "mark") {
      const color =
        tag === "span" ? node.style.color : node.style.backgroundColor;
      if (!color)
        return tag === "span" ? content : "<mark>" + content + "</mark>";
      return (
        "<" +
        tag +
        ' style="' +
        (tag === "span" ? "color" : "background-color") +
        ":" +
        color +
        '">' +
        content +
        "</" +
        tag +
        ">"
      );
    }
    return "<u>" + content + "</u>";
  },
});
converter.addRule("cells", {
  filter: ["td", "th"],
  replacement: (content, node) =>
    (node.previousElementSibling ? " " : "| ") +
    content.trim().replace(/\n+/g, "<br>").replaceAll("|", "\\|") +
    " |",
});
export function markdown(html: string) {
  const root = document.createElement("div");
  root.innerHTML = html;
  root.querySelectorAll("colgroup").forEach((n) => n.remove());
  root.querySelectorAll("li[data-type=taskItem]").forEach((li) => {
    const box = document.createElement("input");
    box.type = "checkbox";
    if (li.getAttribute("data-checked") === "true")
      box.setAttribute("checked", "");
    li.querySelector("label")?.remove();
    const div = li.querySelector("div");
    if (div) div.replaceWith(...div.childNodes);
    const para = li.querySelector("p");
    if (para) para.replaceWith(...para.childNodes);
    li.insertBefore(box, li.firstChild);
  });
  return converter.turndown(root);
}
export function safeHtml(value: string, editing = false, rich = false) {
  const root = document.createElement("template");
  root.innerHTML = DOMPurify.sanitize(
    rich ? value : marked.parse(value, { async: false, breaks: true }),
    {
      ALLOWED_TAGS:
        "a p h1 h2 h3 strong b em i ul ol li code pre table thead tr th td tbody blockquote br del s hr img u mark span input".split(
          " ",
        ),
      ALLOWED_ATTR: ["href", "src", "alt", "style", "type", "checked"],
      ALLOW_DATA_ATTR: false,
    },
  );
  const dom = root.content;
  dom.querySelectorAll<HTMLElement>("[style]").forEach((n) => {
    const prop = n.tagName === "MARK" ? "backgroundColor" : "color";
    const color = n.style[prop];
    n.removeAttribute("style");
    if (
      ["MARK", "SPAN"].includes(n.tagName) &&
      /^(#[a-f0-9]{3,8}|rgb\([\d, ]+\))$/i.test(color)
    )
      n.style[prop] = color;
  });
  dom.querySelectorAll("img").forEach((i) => {
    if (!/^https?:\/\//i.test(i.getAttribute("src") || "")) i.remove();
  });
  dom.querySelectorAll("input").forEach((i) => {
    const li = i.closest("li");
    if (i.type !== "checkbox" || !li || li.parentElement?.tagName !== "UL") {
      i.remove();
      return;
    }
    if (editing) {
      li.parentElement.dataset.type = "taskList";
      li.dataset.type = "taskItem";
      li.dataset.checked = String(i.checked);
      if (i.nextSibling?.nodeType === 3)
        i.nextSibling.textContent =
          i.nextSibling.textContent?.trimStart() || "";
      i.remove();
    } else i.disabled = true;
  });
  return root.innerHTML;
}

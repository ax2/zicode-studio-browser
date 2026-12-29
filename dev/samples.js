import { bindSampleSelection } from "./sample-selection.js";
import { workspaceChinese } from "./workspace-language.js";

// The rendered page and the isolated host read the same fixed examples, never the shell DOM.
export function sampleLinks(zh) {
  return [
    { label: "Studio", url: "https://studio.example/" },
    { label: zh ? "开发文档" : "Docs", url: "https://docs.example/" },
    { label: zh ? "阅读清单" : "Reading", url: "https://reading.example/" },
  ];
}

export function sampleText(url, zh) {
  switch (url) {
    case "https://studio.example/":
      return zh
        ? "离线资料库收录了开发文档与阅读清单。分别打开两份示例，再点工具栏的「读取网页」比较内容。"
        : "This offline library contains Docs and Reading. Open both samples and choose Read page in the toolbar to compare them.";
    case "https://docs.example/":
    case "https://docs.example/guide":
      return zh
        ? "开发手册初稿收录了 12 篇指南，涵盖安装、配置与调试。所有示例都能离线运行。"
        : "The draft manual includes 12 guides covering installation, configuration and debugging. All examples run offline.";
    case "https://reading.example/":
      return zh
        ? "新版阅读清单收录了 18 篇指南，新增了测试与性能分析两类。所有示例都能离线运行。"
        : "The updated reading list includes 18 guides and adds testing and performance analysis. All examples run offline.";
  }
}

export function selectableSample(text, range, documentChinese) {
  let zh = documentChinese;
  const section = document.createElement("section");
  section.className = "demo-sample";
  const field = document.createElement("textarea");
  field.readOnly = true;
  field.rows = 4;
  field.lang = documentChinese ? "zh-CN" : "en";
  field.value = text;
  field.setSelectionRange(range.start, range.end, range.direction);
  const countCharacters = bindSampleSelection(field, remember);
  const controls = document.createElement("div");
  const status = document.createElement("output");
  const toggle = document.createElement("button");
  toggle.type = "button";
  function update() {
    const length = countCharacters(range.start, range.end);
    status.textContent = length
      ? (zh ? `已选 ${length} 个字符，读取网页后可查看` : `${length} ${length === 1 ? "character" : "characters"} selected. Choose Read page to review.`)
      : (zh ? "拖动或按 Shift + ← / → 选择文字" : "Drag or use Shift + ← / → to select text.");
    toggle.textContent = length ? (zh ? "清除选区" : "Clear selection") : (zh ? "选取首句" : "Select first sentence");
  }
  function remember() {
    if (!section.isConnected || (range.start === field.selectionStart && range.end === field.selectionEnd &&
      range.direction === field.selectionDirection)) return;
    range.start = field.selectionStart;
    range.end = field.selectionEnd;
    range.direction = field.selectionDirection;
    update();
  }
  for (const type of ["select", "selectionchange", "keyup", "pointerup"]) field.addEventListener(type, remember);
  toggle.onclick = () => {
    const clear = range.start !== range.end;
    field.focus();
    field.setSelectionRange(0, clear ? 0 : text.indexOf(documentChinese ? "。" : ".") + 1);
    remember();
  };
  section.setInterfaceLanguage = chinese => {
    zh = chinese;
    field.setAttribute("aria-label", zh ? "示例正文" : "Sample text");
    update();
  };
  section.setInterfaceLanguage(zh);
  controls.append(status, toggle);
  section.append(field, controls);
  return section;
}

export function offlineDrafts(fixedLanguage) {
  // No workspace, Notes access, model gateway or Chat connection in either development mode.
  const target = { sessionId: "offline-preview" };
  return {
    getTarget: () => target,
    onPrepareDraft({ prompt, isCurrent }) {
      const zh = fixedLanguage ?? workspaceChinese();
      if (!isCurrent()) throw Error(zh ? "网页已变化，请重新读取。" : "Page changed. Read it again.");
      const dialog = document.createElement("dialog");
      dialog.className = "demo-draft";
      const heading = document.createElement("h2");
      heading.id = "demo-draft-heading";
      heading.textContent = zh ? "离线草稿预览" : "Offline draft preview";
      dialog.setAttribute("aria-labelledby", heading.id);
      const note = document.createElement("p");
      note.textContent = zh ? "草稿仅在本机显示，不会发送。关闭即清除。" : "This local preview is never sent. Closing it clears the draft.";
      const draft = document.createElement("textarea");
      draft.setAttribute("aria-label", zh ? "草稿内容" : "Draft content");
      draft.readOnly = true;
      draft.value = prompt;
      draft.setSelectionRange(0, 0);
      const close = document.createElement("button");
      close.textContent = zh ? "关闭" : "Close";
      close.onclick = () => dialog.close();
      dialog.onclose = () => {
        draft.value = "";
        dialog.remove();
        document.querySelector(".browser-read")?.focus();
      };
      dialog.append(heading, note, draft, close);
      document.body.append(dialog);
      dialog.showModal();
    },
  };
}

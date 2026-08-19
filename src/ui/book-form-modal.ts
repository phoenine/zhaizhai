import { App, Modal, Notice, Setting } from "obsidian";
import { BOOK_STATUS_OPTIONS } from "../constants";
import type ZhaiZhaiPlugin from "../main";
import type { Book, BookInput } from "../types";
import { todaySlash } from "../utils/date";

/** 新建 / 编辑书籍的表单。 */
export class BookFormModal extends Modal {
  private nameEl: HTMLInputElement = document.createElement("input");
  private authorEl: HTMLInputElement = document.createElement("input");
  private descEl: HTMLTextAreaElement = document.createElement("textarea");
  private scoreEl: HTMLInputElement = document.createElement("input");
  private categoryEl: HTMLInputElement = document.createElement("input");
  private sourceEl: HTMLInputElement = document.createElement("input");
  private statusEl: HTMLSelectElement = document.createElement("select");
  private startEl: HTMLInputElement = document.createElement("input");
  private coverEl: HTMLInputElement = document.createElement("input");
  private keyEl: HTMLInputElement = document.createElement("input");

  constructor(
    private plugin: ZhaiZhaiPlugin,
    private existing: Book | null = null
  ) {
    super(plugin.app);
    this.titleEl.setText(existing ? "编辑书籍" : "新建书籍");
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    this.modalEl.addClass("zhaizhai-modal");
    contentEl.addClass("zz-book-form");
    const existing = this.existing;

    const basicSection = formSection(contentEl, "基本信息", "记录书名、作者与内容简介");

    new Setting(basicSection)
      .setName("书名")
      .setDesc(existing ? "修改书名不会重命名笔记文件。" : "必填，自动包裹《》。")
      .addText((text) => {
        this.nameEl = text.inputEl;
        text.setValue(existing?.name ?? "").setPlaceholder("如：认知觉醒");
      });

    new Setting(basicSection)
      .setName("作者")
      .setDesc("多位作者用逗号分隔。")
      .addText((text) => {
        this.authorEl = text.inputEl;
        text.setValue(existing?.author.join(",") ?? "").setPlaceholder("如：周岭, 张三");
      });

    new Setting(basicSection)
      .setName("简介")
      .addTextArea((text) => {
        this.descEl = text.inputEl;
        text.setValue(existing?.description ?? "");
        text.inputEl.rows = 3;
        text.inputEl.placeholder = "一句话介绍这本书";
      });

    new Setting(basicSection)
      .setName("分类")
      .addText((text) => {
        this.categoryEl = text.inputEl;
        text.setValue(existing?.category ?? "").setPlaceholder("如：自我管理");
      });

    const readingSection = formSection(contentEl, "阅读信息", "管理阅读状态、评分与来源");

    new Setting(readingSection)
      .setName("评分")
      .setDesc("0 – 5，可带一位小数。")
      .addText((text) => {
        this.scoreEl = text.inputEl;
        this.scoreEl.type = "number";
        this.scoreEl.min = "0";
        this.scoreEl.max = "5";
        this.scoreEl.step = "0.1";
        text.setValue(existing?.score !== undefined ? String(existing.score) : "");
      });

    new Setting(readingSection)
      .setName("来源")
      .setDesc("多个来源用逗号分隔。")
      .addText((text) => {
        this.sourceEl = text.inputEl;
        text.setValue(existing?.source.join(",") ?? "").setPlaceholder("如：IPAD, Kindle");
      });

    new Setting(readingSection)
      .setName("状态")
      .addDropdown((dropdown) => {
        this.statusEl = dropdown.selectEl;
        for (const option of BOOK_STATUS_OPTIONS) {
          dropdown.addOption(option, option);
        }
        dropdown.setValue(existing?.status ?? this.plugin.settings.defaultStatus);
      });

    new Setting(readingSection)
      .setName("开始阅读")
      .setDesc("格式 YYYY/MM/DD，默认今天。")
      .addText((text) => {
        this.startEl = text.inputEl;
        text.setValue(existing?.start ?? todaySlash()).setPlaceholder("2026/05/21");
      });

    const fileSection = formSection(contentEl, "关联信息", "可选的封面与摘抄关联键");

    new Setting(fileSection)
      .setName("封面")
      .setDesc("封面图片 URL（可选），会展示在侧边栏书籍详情中。")
      .addText((text) => {
        this.coverEl = text.inputEl;
        text.setValue(existing?.cover ?? "").setPlaceholder("https://…");
      });

    new Setting(fileSection)
      .setName("book_key")
      .setDesc("用于关联摘抄卡片，留空自动生成 32 位唯一键。")
      .addText((text) => {
        this.keyEl = text.inputEl;
        text.setValue(existing?.bookKey ?? "").setPlaceholder("留空自动生成");
      });

    const actions = contentEl.createDiv({ cls: "zz-modal-actions" });

    const cancel = actions.createEl("button", { text: "取消", cls: "zz-modal-btn zz-modal-btn-secondary" });
    cancel.addEventListener("click", () => this.close());

    const save = actions.createEl("button", {
      text: this.existing ? "保存修改" : "创建书籍",
      cls: "zz-modal-btn zz-modal-btn-primary"
    });
    save.addEventListener("click", () => void this.save());
  }

  private async save(): Promise<void> {
    const input: BookInput = {
      name: this.nameEl.value,
      author: splitList(this.authorEl.value),
      description: this.descEl.value,
      score: this.scoreEl.value,
      category: this.categoryEl.value,
      source: splitList(this.sourceEl.value),
      status: this.statusEl.value,
      start: this.startEl.value,
      cover: this.coverEl.value,
      bookKey: this.keyEl.value
    };
    if (!input.name.trim()) {
      new Notice("请输入书名");
      return;
    }

    if (this.existing) {
      await this.plugin.books.updateBook(this.existing.file, input);
      new Notice("书籍已更新");
    } else {
      const file = await this.plugin.books.createBook(input);
      if (!file) return;
      new Notice("书籍已创建");
      const leaf = this.app.workspace.getMostRecentLeaf(this.app.workspace.rootSplit)
        ?? this.app.workspace.getLeaf(false);
      await leaf.openFile(file);
    }
    this.plugin.refreshViews();
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

function splitList(value: string): string[] {
  return value.split(/[,，]/).map((item) => item.trim()).filter(Boolean);
}

function formSection(parent: HTMLElement, title: string, description: string): HTMLElement {
  const section = parent.createDiv({ cls: "zz-form-section" });
  const header = section.createDiv({ cls: "zz-form-section-header" });
  header.createDiv({ text: title, cls: "zz-form-section-title" });
  header.createDiv({ text: description, cls: "zz-form-section-desc" });
  return section;
}

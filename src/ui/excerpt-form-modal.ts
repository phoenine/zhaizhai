import { Modal, Notice, Setting } from "obsidian";
import type ZhaiZhaiPlugin from "../main";
import type { Book, ExcerptInput } from "../types";

/** 新建摘抄的表单：摘抄 + 元数据（思考卡片留待摘抄详情里再填）。 */
export class ExcerptFormModal extends Modal {
  private bookSelect: HTMLSelectElement = document.createElement("select");
  private quoteEl: HTMLTextAreaElement = document.createElement("textarea");
  private chapterEl: HTMLInputElement = document.createElement("input");
  private pageEl: HTMLInputElement = document.createElement("input");
  private insightEl: HTMLTextAreaElement = document.createElement("textarea");
  private tagsEl: HTMLInputElement = document.createElement("input");
  private moodEl: HTMLSelectElement = document.createElement("select");

  constructor(
    private plugin: ZhaiZhaiPlugin,
    private presetBook: Book | null = null
  ) {
    super(plugin.app);
    this.titleEl.setText("新建摘抄");
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    this.modalEl.addClass("zhaizhai-modal");
    contentEl.addClass("zz-excerpt-form");
    const books = this.plugin.books.listBooks();

    const sourceSection = formSection(contentEl, "摘抄来源", "选择书籍并记录原文");

    new Setting(sourceSection)
      .setName("书籍")
      .setDesc("摘抄所属的书籍，必选。")
      .addDropdown((dropdown) => {
        this.bookSelect = dropdown.selectEl;
        if (books.length === 0) {
          dropdown.addOption("", "（请先在侧边栏新建书籍）");
        } else {
          for (const book of books) {
            dropdown.addOption(book.bookKey, book.name);
          }
          const initial = this.presetBook?.bookKey ?? books[0].bookKey;
          dropdown.setValue(initial);
        }
      });

    new Setting(sourceSection)
      .setName("摘抄内容")
      .setDesc("书中的原文摘抄，必填。")
      .addTextArea((text) => {
        this.quoteEl = text.inputEl;
        text.inputEl.rows = 4;
        text.inputEl.placeholder = "把书中最打动你的那句话摘抄到这里…";
      });

    const detailsSection = formSection(contentEl, "补充信息", "为摘抄添加位置、感悟与标签");

    new Setting(detailsSection)
      .setName("章节")
      .addText((text) => {
        this.chapterEl = text.inputEl;
        this.chapterEl.type = "number";
        this.chapterEl.min = "0";
        text.inputEl.placeholder = "可选，如 4";
      });

    new Setting(detailsSection)
      .setName("页码")
      .addText((text) => {
        this.pageEl = text.inputEl;
        this.pageEl.type = "number";
        this.pageEl.min = "0";
        text.inputEl.placeholder = "可选，如 23";
      });

    new Setting(detailsSection)
      .setName("个人感悟")
      .setDesc("一句话感悟，会显示在摘抄卡片底部。")
      .addTextArea((text) => {
        this.insightEl = text.inputEl;
        text.inputEl.rows = 2;
        text.inputEl.placeholder = "可选，写下你的第一反应";
      });

    new Setting(detailsSection)
      .setName("标签")
      .setDesc("多个标签用逗号分隔。")
      .addText((text) => {
        this.tagsEl = text.inputEl;
        text.inputEl.placeholder = "如：ADHD, 育儿";
      });

    new Setting(detailsSection)
      .setName("心情")
      .addDropdown((dropdown) => {
        this.moodEl = dropdown.selectEl;
        dropdown.addOption("", "（无）");
        for (const mood of this.plugin.settings.moods) {
          dropdown.addOption(mood, mood);
        }
        dropdown.setValue("");
      });

    const actions = contentEl.createDiv({ cls: "zz-modal-actions" });

    const cancel = actions.createEl("button", { text: "取消", cls: "zz-modal-btn zz-modal-btn-secondary" });
    cancel.addEventListener("click", () => this.close());

    const save = actions.createEl("button", { text: "保存摘抄", cls: "zz-modal-btn zz-modal-btn-primary" });
    save.addEventListener("click", () => void this.save());
  }

  private async save(): Promise<void> {
    const book = this.plugin.books.getBookByKey(this.bookSelect.value);
    if (!book) {
      new Notice("请先新建书籍，再添加摘抄");
      return;
    }
    const quote = this.quoteEl.value.trim();
    if (!quote) {
      new Notice("摘抄内容不能为空");
      return;
    }
    const input: ExcerptInput = {
      book,
      quote,
      chapter: this.chapterEl.value,
      page: this.pageEl.value,
      insight: this.insightEl.value,
      tags: splitList(this.tagsEl.value),
      mood: this.moodEl.value
    };
    const file = await this.plugin.excerpts.createExcerpt(input);
    new Notice("摘抄已保存");
    const leaf = this.app.workspace.getMostRecentLeaf(this.app.workspace.rootSplit)
      ?? this.app.workspace.getLeaf(false);
    await leaf.openFile(file);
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

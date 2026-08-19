import { ItemView, Notice, TFile, WorkspaceLeaf, setIcon } from "obsidian";
import type ZhaiZhaiPlugin from "../main";
import { ZHAIZHAI_VIEW_TYPE, type Book, type Excerpt, type ZhaiZhaiViewMode } from "../types";
import { applyActionLayout, button, iconButton, iconSpan, row, section, text } from "../utils/dom";
import { EMPTY_THINKING_CARD, THINKING_FIELDS, type ThinkingCard } from "../utils/thinking-card";
import { BookFormModal } from "./book-form-modal";
import { ExcerptFormModal } from "./excerpt-form-modal";

interface FilterFocusTarget {
  selector: string;
  value: string;
  caret: number;
}

/** 摘摘侧边栏：书单 → 书籍详情 / 全部摘抄 / 摘抄详情（思考卡片在详情里编辑）。 */
export class ZhaiZhaiSidebarView extends ItemView {
  private mode: ZhaiZhaiViewMode = "books";
  private selectedBookKey: string | null = null;
  private bookFilter = "";
  private excerptFilter = "";
  private excerptBookFilter = "all";
  private filterFocus: FilterFocusTarget | null = null;
  /** 上次跟随的活动文件路径：切换文件时才重新路由。 */
  private lastFollowedPath: string | null = null;

  /** 列表里展开「编辑摘抄」（quote / insight）的路径。 */
  private expandedExcerptPath: string | null = null;
  /** 正在「编辑态」展示思考卡片的摘抄路径（其余为展示态）。 */
  private editingThinkingPath: string | null = null;
  /** 思考面板的草稿（保存前不落盘）。 */
  private thinkingDrafts = new Map<string, ThinkingCard>();
  /** 已发起加载的摘抄（避免重复读文件）。 */
  private thinkingLoading = new Set<string>();
  /** 摘抄编辑（quote / insight）的草稿。 */
  private excerptDrafts = new Map<string, { quote: string; insight: string }>();
  /** AI 教练建议的状态（关联到具体摘抄路径，类比与点评独立）。 */
  private ai = {
    excerptPath: null as string | null,
    analogyBusy: false,
    analogies: null as string[] | null,
    analogyError: null as string | null,
    reviewBusy: false,
    review: null as string | null,
    reviewError: null as string | null
  };

  constructor(
    leaf: WorkspaceLeaf,
    private plugin: ZhaiZhaiPlugin
  ) {
    super(leaf);
  }

  getViewType(): string {
    return ZHAIZHAI_VIEW_TYPE;
  }

  getDisplayText(): string {
    return "摘摘";
  }

  getIcon(): string {
    return "book-open";
  }

  async onOpen(): Promise<void> {
    this.render();
  }

  render(): void {
    const root = this.containerEl.children[1] as HTMLElement;
    this.captureFilterFocus(root);
    root.empty();
    root.addClass("zhaizhai-view");
    root.removeClass("zz-home-view");

    // —— 跟随当前打开的笔记路由 ——
    // 切换活动文件时自动进入对应视图：书籍 → 该书书摘；摘抄 → 该卡片的
    // 摘抄信息 + 思考卡片；其余（藏书阁、普通笔记…）→ 摘摘主页。
    const activeFile = this.app.workspace.getActiveFile();
    const activePath = activeFile?.path ?? null;
    if (activePath !== this.lastFollowedPath) {
      this.lastFollowedPath = activePath;
      if (activeFile && this.plugin.books.isBookPath(activeFile.path)) {
        const book = this.plugin.books.getBookByPath(activeFile.path);
        this.selectedBookKey = book?.bookKey ?? null;
        this.mode = book ? "book-detail" : "books";
      } else if (activeFile && this.plugin.excerpts.isExcerptPath(activeFile.path)) {
        this.mode = "excerpt-detail";
      } else {
        this.mode = "books";
      }
    }

    if (this.mode === "excerpt-detail") {
      const excerpt = activeFile ? this.plugin.excerpts.getExcerptByFile(activeFile) : null;
      if (excerpt) {
        this.renderExcerptDetail(root, excerpt);
        this.restoreFilterFocus(root);
        return;
      }
      this.mode = "books";
    }

    if (this.mode === "book-detail") {
      const book = this.selectedBookKey ? this.plugin.books.getBookByKey(this.selectedBookKey) : null;
      if (book) {
        this.renderBookDetail(root, book);
        this.restoreFilterFocus(root);
        return;
      }
      this.mode = "books";
    }

    if (this.mode === "excerpts") {
      this.renderAllExcerpts(root);
      this.restoreFilterFocus(root);
      return;
    }

    this.renderBookList(root);
    this.restoreFilterFocus(root);
  }

  /** 手动导航：锚定当前活动文件，避免下次渲染被路由覆盖。 */
  private navigateManually(mode: ZhaiZhaiViewMode): void {
    this.lastFollowedPath = this.app.workspace.getActiveFile()?.path ?? null;
    this.mode = mode;
    if (mode === "books") {
      this.openHome();
    }
    this.render();
  }

  /** 打开摘摘主页文件（默认藏书阁）。 */
  private openHome(): void {
    const homePath = this.plugin.settings.homeFile;
    if (!homePath) return;
    const file = this.app.vault.getAbstractFileByPath(homePath);
    if (file instanceof TFile) {
      this.openNote(file);
    }
  }

  /** 在主编辑区打开笔记（避免占用侧边栏 leaf）。 */
  private openNote(file: TFile): void {
    const leaf = this.app.workspace.getMostRecentLeaf(this.app.workspace.rootSplit)
      ?? this.app.workspace.getLeaf(false);
    leaf.openFile(file, { active: true }).catch(() => {
      // 打开失败（如未知文件类型）时静默降级
    });
  }

  /** 记录输入框 / 思考卡片 textarea 的焦点与光标，供重建 DOM 后恢复。 */
  private captureFilterFocus(root: HTMLElement): void {
    const active = document.activeElement;
    if (!active || !(active instanceof HTMLElement) || !root.contains(active)) return;
    const input = active as HTMLInputElement | HTMLTextAreaElement;
    if (input.tagName !== "INPUT" && input.tagName !== "TEXTAREA") return;
    let selector: string | null = null;
    if (input.classList.contains("zz-book-filter")) {
      selector = ".zz-book-filter";
    } else if (input.classList.contains("zz-excerpt-filter")) {
      selector = ".zz-excerpt-filter";
    } else if (input.closest(".zz-thinking-field")) {
      const field = (input as HTMLTextAreaElement).dataset.field;
      selector = field ? `textarea[data-field="${field}"]` : ".zz-thinking-field textarea";
    }
    if (selector) {
      const value = input.tagName === "INPUT" ? (input as HTMLInputElement).value : "";
      this.filterFocus = { selector, value, caret: input.selectionStart ?? value.length };
    }
  }

  private restoreFilterFocus(root: HTMLElement): void {
    const target = this.filterFocus;
    if (!target) return;
    const el = root.querySelector<HTMLInputElement | HTMLTextAreaElement>(target.selector);
    if (el) {
      // textarea 的 value 由思考草稿恢复；input 的 value 需要显式写回。
      if (el.tagName === "INPUT") {
        el.value = target.value;
      }
      el.focus();
      el.setSelectionRange(target.caret, target.caret);
    }
    this.filterFocus = null;
  }

  // ============ 书单 ============

  private renderBookList(root: HTMLElement): void {
    const books = this.plugin.books.listBooks();
    const excerpts = this.plugin.excerpts.listExcerpts();

    root.addClass("zz-home-view");

    const header = row(root, "zz-header zz-header-divider");
    this.renderBrand(header, "book-open", "摘摘", "阅读 · 摘抄 · 思考");
    iconButton(header, "刷新", "refresh-cw", () => this.render());

    const content = root.createDiv({ cls: "zz-home-content" });

    const statsCard = section(content, "zz-stats-card");
    const statsRow = statsCard.createDiv({ cls: "zz-stats-row" });
    this.renderStat(statsRow, "library", "藏书", String(books.length), false);
    this.renderStat(statsRow, "book-open", "在读", String(books.filter((book) => book.status === "在读").length), true);
    this.renderStat(statsRow, "quote", "摘抄", String(excerpts.length), true);

    const actions = row(content, "zz-actions");
    button(actions, "＋ 新建书籍", () => new BookFormModal(this.plugin).open(), true);
    button(actions, "全部摘抄", () => this.navigateManually("excerpts"));

    const filterRow = row(content, "zz-filter-row");
    iconSpan(filterRow, "search");
    const filterInput = this.filterInput(filterRow, "zz-book-filter", "搜索书名 / 作者 / 分类…", this.bookFilter);
    this.bindFilterInput(filterInput, (value) => {
      this.bookFilter = value;
      this.render();
    });

    const filtered = books.filter((book) => {
      const query = this.bookFilter.trim().toLowerCase();
      if (!query) return true;
      return book.name.toLowerCase().includes(query)
        || book.author.join(" ").toLowerCase().includes(query)
        || (book.category ?? "").toLowerCase().includes(query);
    });

    const libraryCard = section(content, "zz-library-card");
    const libraryHeader = row(libraryCard, "zz-library-header");
    iconSpan(libraryHeader, "library");
    text(libraryHeader, `我的书架 · ${filtered.length}`, "zz-card-title");
    const list = libraryCard.createDiv({ cls: "zz-list zz-home-list" });

    if (filtered.length === 0) {
      this.renderEmpty(list, books.length === 0
        ? "还没有书籍。\n点击「新建书籍」录入最近在读的书。"
        : "没有匹配的书籍。",
      books.length === 0 ? () => new BookFormModal(this.plugin).open() : null);
      return;
    }

    for (const book of filtered) {
      this.renderBookCard(list, book);
    }
  }

  private renderBookCard(parent: HTMLElement, book: Book): void {
    const card = parent.createDiv({ cls: "zz-book-card zz-card-hover" });
    card.addEventListener("click", () => {
      this.selectedBookKey = book.bookKey;
      this.mode = "book-detail";
      this.openNote(book.file);
      this.render();
    });

    const thumb = card.createDiv({ cls: "zz-book-thumb" });
    if (book.cover) {
      const img = thumb.createEl("img");
      img.src = book.cover;
      img.addClass("zz-book-thumb-img");
    } else {
      setIcon(thumb, "book");
    }

    const mid = card.createDiv({ cls: "zz-book-mid" });
    text(mid, book.name, "zz-book-name");
    text(mid, book.author.length > 0 ? book.author.join("、") : "—", "zz-book-author");

    const right = card.createDiv({ cls: "zz-book-right" });
    if (book.score !== undefined) {
      text(right, `★ ${book.score}`, "zz-score");
    }
    statusPill(right, book.status);
    text(right, `${book.excerptCount} 摘抄`, "zz-meta");
  }

  // ============ 书籍详情 ============

  private renderBookDetail(root: HTMLElement, book: Book): void {
    const excerpts = this.plugin.excerpts.listExcerptsForBook(book.bookKey);

    const header = row(root, "zz-header");
    iconButton(header, "返回书单", "arrow-left", () => this.navigateManually("books"));
    const titleWrap = header.createDiv({ cls: "zz-header-title-wrap" });
    text(titleWrap, book.name, "zz-header-title");
    if (book.status) {
      statusPill(titleWrap, book.status);
    }
    iconButton(header, "刷新", "refresh-cw", () => this.render());

    const content = root.createDiv({ cls: "zz-content" });

    const metaCard = section(content, "zz-meta-card");
    const body = row(metaCard, "zz-book-info-body");
    if (book.cover) {
      const coverWrap = body.createDiv({ cls: "zz-book-cover" });
      const img = coverWrap.createEl("img");
      img.src = book.cover;
      body.createDiv({ cls: "zz-book-divider" });
    }
    const infoCol = body.createDiv({ cls: "zz-book-info-col" });
    metaRow(infoCol, "作者", book.author.join("、") || "—");
    metaRow(infoCol, "分类", book.category || "—");
    metaRow(infoCol, "来源", book.source.join("、") || "—");
    metaRow(infoCol, "开始阅读", book.start || "—");
    metaRow(infoCol, "评分", book.score !== undefined ? `${book.score} / 5` : "—");
    if (book.description) {
      metaCard.createDiv({ cls: "zz-book-desc-divider" });
      const descWrap = metaCard.createDiv({ cls: "zz-book-desc-wrap" });
      text(descWrap, "简介：", "zz-meta");
      text(descWrap, book.description, "zz-book-desc-value");
    }

    const actions = row(content, "zz-actions");
    applyActionLayout(actions);
    button(actions, "＋ 新建摘抄", () => new ExcerptFormModal(this.plugin, book).open(), true);
    button(actions, "编辑书籍", () => new BookFormModal(this.plugin, book).open());

    const excerptSection = section(content);
    const excerptHeader = row(excerptSection, "zz-card-header");
    iconSpan(excerptHeader, "quote");
    text(excerptHeader, `摘抄（${excerpts.length}）`, "zz-card-title");
    if (excerpts.length === 0) {
      text(excerptSection, "这本书还没有摘抄，点击「新建摘抄」开始记录。", "zz-muted");
    } else {
      for (const excerpt of excerpts) {
        this.renderExcerptCard(excerptSection, excerpt, null);
      }
    }
  }

  // ============ 全部摘抄 ============

  private renderAllExcerpts(root: HTMLElement): void {
    const excerpts = this.plugin.excerpts.listExcerpts();
    const books = this.plugin.books.listBooks();
    const bookByKey = new Map(books.map((book) => [book.bookKey, book]));

    const header = row(root, "zz-header");
    iconButton(header, "返回书单", "arrow-left", () => this.navigateManually("books"));
    const titleWrap = header.createDiv({ cls: "zz-header-title-wrap" });
    text(titleWrap, "全部摘抄", "zz-header-title");
    text(titleWrap, `${excerpts.length} 张卡片`, "zz-muted");
    iconButton(header, "刷新", "refresh-cw", () => this.render());

    const filterRow = row(root, "zz-filter-row zz-actions-pad");
    iconSpan(filterRow, "search");
    const filterInput = this.filterInput(filterRow, "zz-excerpt-filter", "搜索摘抄内容…", this.excerptFilter);
    this.bindFilterInput(filterInput, (value) => {
      this.excerptFilter = value;
      this.render();
    });
    const select = filterRow.createEl("select", { cls: "zz-filter-select" });
    select.add(new Option("全部书籍", "all"));
    for (const book of books) {
      select.add(new Option(book.name, book.bookKey));
    }
    select.value = this.excerptBookFilter;
    select.addEventListener("change", () => {
      this.excerptBookFilter = select.value;
      this.render();
    });

    const list = root.createDiv({ cls: "zz-list" });
    const query = this.excerptFilter.trim().toLowerCase();
    const filtered = excerpts.filter((excerpt) => {
      if (this.excerptBookFilter !== "all" && excerpt.bookKey !== this.excerptBookFilter) return false;
      if (!query) return true;
      return (excerpt.quote ?? "").toLowerCase().includes(query)
        || (excerpt.insight ?? "").toLowerCase().includes(query);
    });

    if (filtered.length === 0) {
      this.renderEmpty(list, excerpts.length === 0
        ? "还没有摘抄卡片。\n先在书单里选一本书，点击「新建摘抄」。"
        : "没有匹配的摘抄。",
      excerpts.length === 0 ? () => new ExcerptFormModal(this.plugin).open() : null);
      return;
    }

    for (const excerpt of filtered) {
      const sourceBook = excerpt.bookKey ? bookByKey.get(excerpt.bookKey) : undefined;
      this.renderExcerptCard(list, excerpt, sourceBook ?? null);
    }
  }

  // ============ 摘抄详情（跟随当前打开的摘抄笔记） ============

  private renderExcerptDetail(root: HTMLElement, excerpt: Excerpt): void {
    const sourceBook = excerpt.bookKey ? this.plugin.books.getBookByKey(excerpt.bookKey) : null;

    const header = row(root, "zz-header");
    iconButton(header, "返回", "arrow-left", () => {
      if (sourceBook) {
        this.selectedBookKey = sourceBook.bookKey;
        this.mode = "book-detail";
        this.openNote(sourceBook.file);
        this.render();
      } else {
        this.navigateManually("books");
      }
    });
    const titleWrap = header.createDiv({ cls: "zz-header-title-wrap" });
    text(titleWrap, sourceBook?.name ?? "摘抄详情", "zz-header-title");
    iconButton(header, "刷新", "refresh-cw", () => this.render());

    const content = root.createDiv({ cls: "zz-content" });

    // —— 摘抄信息卡 ——
    const infoCard = section(content);
    if (excerpt.mood) {
      infoCard.addClass(`zz-mood-${excerpt.mood}`);
    }

    // 头部：左上来源书链接，右上标签
    const infoHead = row(infoCard, "zz-excerpt-head");
    if (sourceBook) {
      const bookRow = row(infoHead, "zz-book-link-row");
      iconSpan(bookRow, "book-open");
      const link = bookRow.createEl("button", { text: sourceBook.name, cls: "zz-book-link" });
      link.addEventListener("click", () => {
        this.selectedBookKey = sourceBook.bookKey;
        this.mode = "book-detail";
        this.openNote(sourceBook.file);
        this.render();
      });
    } else {
      infoHead.createDiv({ cls: "zz-excerpt-head-spacer" });
    }
    const tagWrap = row(infoHead, "zz-excerpt-head-right");
    for (const tag of excerpt.tags ?? []) {
      text(tagWrap, `# ${tag}`, "zz-tag");
    }

    // 原文（完整显示，不截断）
    if (excerpt.quote) {
      text(infoCard, excerpt.quote, "zz-quote");
    }

    // 元信息：左下章节页码，右下创建日期
    const chapter = excerpt.chapter !== undefined && excerpt.chapter !== null ? `第${excerpt.chapter}章` : "";
    const page = excerpt.page !== undefined && excerpt.page !== null ? `第${excerpt.page}页` : "";
    const meta = [chapter, page].filter(Boolean).join("，");
    const date = excerpt.created ?? "";
    if (meta || date) {
      const foot = row(infoCard, "zz-excerpt-foot");
      text(foot, meta, "zz-meta");
      text(foot, date, "zz-meta");
    }

    // 感悟放在卡片最下方，分割线隔开
    if (excerpt.insight) {
      infoCard.createDiv({ cls: "zz-insight-divider" });
      text(infoCard, `✦ ${excerpt.insight}`, "zz-insight");
    }

    // —— 思考卡片 ——
    const thinkingCard = section(content);
    const thinkingHead = row(thinkingCard, "zz-thinking-head zz-thinking-head-space");
    const titleGroup = row(thinkingHead, "zz-thinking-title-group");
    iconSpan(titleGroup, "brain");
    text(titleGroup, "思考卡片", "zz-thinking-title");
    const editing = this.editingThinkingPath === excerpt.path;
    const editBtn = thinkingHead.createEl("button", { cls: "zz-edit-btn" });
    setIcon(editBtn, editing ? "x" : "pencil");
    editBtn.appendText(editing ? "取消" : "编辑");
    editBtn.addEventListener("click", () => {
      this.editingThinkingPath = editing ? null : excerpt.path;
      this.render();
    });

    const draft = this.thinkingDrafts.get(excerpt.path);
    if (!draft) {
      text(thinkingCard, "加载中…", "zz-muted");
      this.loadThinkingDraft(excerpt);
      return;
    }

    if (editing) {
      this.renderThinkingFields(thinkingCard, excerpt, draft);
      const thinkingActions = row(thinkingCard, "zz-actions");
      applyActionLayout(thinkingActions);
      button(thinkingActions, "保存思考", () => void this.saveThinking(excerpt), true);
    } else {
      this.renderThinkingDisplay(thinkingCard, draft);
    }

    // —— 教练点评（独立于思考卡片，展示态与编辑态均可见） ——
    this.renderCoachReview(content, excerpt);
  }

  /** 展示态：结论置顶 + 一句话主题 + 思考路径。 */
  private renderThinkingDisplay(parent: HTMLElement, draft: ThinkingCard): void {
    const final = draft.final.trim();
    const topic = draft.topic.trim();
    const steps = THINKING_FIELDS
      .filter((field) => field.key !== "topic" && field.key !== "final")
      .map((field) => ({ label: field.label, value: draft[field.key].trim() }))
      .filter((step) => step.value !== "");

    const hasContent = final !== "" || topic !== "" || steps.length > 0;

    if (!hasContent) {
      text(parent, "这张卡片还没有思考内容，点右上角「编辑」开始写。", "zz-muted");
      return;
    }

    // 最终解释卡
    const finalCard = parent.createDiv({ cls: "zz-final-card" });
    if (final !== "") {
      const labelRow = row(finalCard, "zz-final-label");
      iconSpan(labelRow, "circle-check");
      text(labelRow, "最终解释", "zz-final-label-text");
      text(finalCard, final, "zz-final-content");
    } else {
      text(finalCard, "还没写下最终解释，点「编辑」补充。", "zz-muted");
    }

    // 主题行
    if (topic !== "") {
      const topicRow = row(parent, "zz-topic-row");
      iconSpan(topicRow, "lightbulb");
      text(topicRow, `主题：${topic}`, "zz-topic-text");
    }

    // 思考路径
    if (steps.length > 0) {
      const pathTitle = row(parent, "zz-path-title");
      text(pathTitle, "思考路径", "zz-path-title-text");
      parent.createDiv({ cls: "zz-path-divider" });
      for (const step of steps) {
        const node = row(parent, "zz-path-node");
        node.createDiv({ cls: "zz-path-dot" });
        const body = node.createDiv({ cls: "zz-path-body" });
        text(body, step.label, "zz-path-label");
        text(body, step.value, "zz-path-content");
      }
    }
  }

  // ============ 摘抄卡片 ============

  private renderExcerptCard(parent: HTMLElement, excerpt: Excerpt, sourceBook: Book | null): void {
    const card = parent.createDiv({ cls: "zz-excerpt-card zz-card-hover" });
    card.addEventListener("click", () => this.openNote(excerpt.file));
    if (excerpt.mood) {
      card.addClass(`zz-mood-${excerpt.mood}`);
    }

    const head = row(card, "zz-excerpt-head");
    if (sourceBook) {
      text(head, sourceBook.name, "zz-source-name");
    } else {
      const tags = excerpt.tags ?? [];
      text(head, tags.length > 0 ? `# ${tags.join("  #")}` : "摘抄", "zz-meta");
    }
    const headRight = row(head, "zz-excerpt-head-right");
    const expandBtn = headRight.createEl("button", { cls: "zz-ai-icon-btn", attr: { "aria-label": "编辑摘抄", title: "编辑摘抄" } });
    setIcon(expandBtn, "pencil");
    expandBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      this.toggleExcerptEditor(excerpt);
    });
    if (this.expandedExcerptPath === excerpt.path) {
      expandBtn.addClass("is-active");
    }

    if (excerpt.quote) {
      text(card, excerpt.quote, "zz-quote zz-quote-clamp");
    }

    if (excerpt.insight) {
      card.createDiv({ cls: "zz-insight-divider" });
      text(card, `✦ ${excerpt.insight}`, "zz-insight");
    }

    const chapter = excerpt.chapter !== undefined && excerpt.chapter !== null ? `第${excerpt.chapter}章` : "";
    const page = excerpt.page !== undefined && excerpt.page !== null ? `第${excerpt.page}页` : "";
    const meta = [chapter, page].filter(Boolean).join("，");
    if (meta) {
      const foot = row(card, "zz-excerpt-foot");
      text(foot, meta, "zz-meta");
    }

    if (this.expandedExcerptPath === excerpt.path) {
      this.renderExcerptEditor(card, excerpt);
    }
  }

  // ============ 摘抄卡片展开编辑（quote / insight） ============

  private toggleExcerptEditor(excerpt: Excerpt): void {
    if (this.expandedExcerptPath === excerpt.path) {
      this.expandedExcerptPath = null;
      this.excerptDrafts.delete(excerpt.path);
      this.render();
      return;
    }
    this.expandedExcerptPath = excerpt.path;
    if (!this.excerptDrafts.has(excerpt.path)) {
      this.excerptDrafts.set(excerpt.path, { quote: excerpt.quote ?? "", insight: excerpt.insight ?? "" });
    }
    this.render();
  }

  /** 异步加载摘抄的思考卡片到草稿。失败时提示并落入空卡，避免一直停在加载中。 */
  private loadThinkingDraft(excerpt: Excerpt): void {
    if (this.thinkingLoading.has(excerpt.path)) return;
    this.thinkingLoading.add(excerpt.path);
    void this.plugin.excerpts.readThinkingCard(excerpt.file).then((card) => {
      if (!this.thinkingDrafts.has(excerpt.path)) {
        this.thinkingDrafts.set(excerpt.path, card);
      }
    }).catch((error) => {
      new Notice(`思考卡片加载失败：${error instanceof Error ? error.message : String(error)}`);
      if (!this.thinkingDrafts.has(excerpt.path)) {
        this.thinkingDrafts.set(excerpt.path, { ...EMPTY_THINKING_CARD });
      }
    }).finally(() => {
      this.thinkingLoading.delete(excerpt.path);
      this.render();
    });
  }

  /** 摘抄卡片展开：编辑 quote 与 insight（不编辑思考卡片）。 */
  private renderExcerptEditor(card: HTMLElement, excerpt: Excerpt): void {
    const panel = card.createDiv({ cls: "zz-thinking-panel" });
    // 阻止点击冒泡到卡片，避免触发票卡「打开笔记」而跳转
    panel.addEventListener("click", (event) => event.stopPropagation());

    const head = row(panel, "zz-thinking-head");
    iconSpan(head, "pencil");
    text(head, "编辑摘抄", "zz-thinking-title");

    const draft = this.excerptDrafts.get(excerpt.path)
      ?? { quote: excerpt.quote ?? "", insight: excerpt.insight ?? "" };

    const quoteField = panel.createDiv({ cls: "zz-thinking-field" });
    quoteField.createEl("label", { text: "摘抄内容", cls: "zz-thinking-label" });
    const quoteArea = quoteField.createEl("textarea");
    quoteArea.rows = 3;
    quoteArea.value = draft.quote;
    quoteArea.addEventListener("input", () => {
      const current = this.excerptDrafts.get(excerpt.path) ?? { quote: excerpt.quote ?? "", insight: excerpt.insight ?? "" };
      current.quote = quoteArea.value;
      this.excerptDrafts.set(excerpt.path, current);
    });

    const insightField = panel.createDiv({ cls: "zz-thinking-field" });
    insightField.createEl("label", { text: "个人感悟", cls: "zz-thinking-label" });
    const insightArea = insightField.createEl("textarea");
    insightArea.rows = 2;
    insightArea.value = draft.insight;
    insightArea.addEventListener("input", () => {
      const current = this.excerptDrafts.get(excerpt.path) ?? { quote: excerpt.quote ?? "", insight: excerpt.insight ?? "" };
      current.insight = insightArea.value;
      this.excerptDrafts.set(excerpt.path, current);
    });

    const actions = row(panel, "zz-actions");
    applyActionLayout(actions);
    button(actions, "取消", (event) => {
      event.stopPropagation();
      this.excerptDrafts.delete(excerpt.path);
      this.expandedExcerptPath = null;
      this.render();
    });
    button(actions, "保存", (event) => {
      event.stopPropagation();
      void this.saveExcerptEdit(excerpt);
    }, true);
  }

  private async saveExcerptEdit(excerpt: Excerpt): Promise<void> {
    const draft = this.excerptDrafts.get(excerpt.path);
    if (!draft) return;
    await this.plugin.excerpts.updateExcerptFields(excerpt.file, draft);
    this.excerptDrafts.delete(excerpt.path);
    this.expandedExcerptPath = null;
    new Notice("摘抄已保存");
    this.render();
  }

  /** 渲染六个思考字段（编辑态），类比字段带 AI「推荐类比」，候选类比插在类比输入框上方。 */
  private renderThinkingFields(parent: HTMLElement, excerpt: Excerpt, draft: ThinkingCard): void {
    for (const field of THINKING_FIELDS) {
      const fieldRow = parent.createDiv({ cls: "zz-thinking-field" });
      const fieldHead = fieldRow.createDiv({ cls: "zz-thinking-field-head" });
      fieldHead.createEl("label", { text: `${field.label} · ${field.title}`, cls: "zz-thinking-label" });
      if (field.key === "analogy") {
        const aiBtn = fieldHead.createEl("button", { cls: "zz-ai-icon-btn", attr: { "aria-label": "推荐类比", title: "推荐类比" } });
        setIcon(aiBtn, "sparkles");
        aiBtn.addEventListener("click", () => void this.requestAnalogies(excerpt, draft));
        this.renderAiSuggestion(fieldRow, excerpt);
      }
      const textarea = fieldRow.createEl("textarea");
      textarea.rows = 2;
      textarea.placeholder = field.hint;
      textarea.value = draft[field.key];
      textarea.dataset.field = field.key;
      textarea.addEventListener("input", () => {
        const current = this.thinkingDrafts.get(excerpt.path) ?? { ...EMPTY_THINKING_CARD };
        current[field.key] = textarea.value;
        this.thinkingDrafts.set(excerpt.path, current);
      });
    }
  }

  /** 渲染类比候选建议区（编辑态，类比字段下方）。 */
  private renderAiSuggestion(parent: HTMLElement, excerpt: Excerpt): void {
    const active = this.ai.excerptPath === excerpt.path;
    if (!active) return;

    if (this.ai.analogyBusy) {
      const loading = parent.createDiv({ cls: "zz-ai-panel" });
      text(loading, "AI 思考中…", "zz-muted");
      return;
    }
    if (this.ai.analogyError) {
      const err = parent.createDiv({ cls: "zz-ai-panel zz-ai-error" });
      text(err, this.ai.analogyError, "zz-ai-error-text");
      return;
    }
    if (this.ai.analogies) {
      const panel = parent.createDiv({ cls: "zz-ai-panel" });
      text(panel, "候选类比 · 点击填入", "zz-ai-panel-label");
      for (const analogy of this.ai.analogies) {
        const item = panel.createEl("button", { cls: "zz-ai-analogy" });
        item.textContent = analogy;
        item.addEventListener("click", () => {
          const current = this.thinkingDrafts.get(excerpt.path) ?? { ...EMPTY_THINKING_CARD };
          current.analogy = analogy;
          this.thinkingDrafts.set(excerpt.path, current);
          this.ai.analogies = null;
          this.render();
        });
      }
    }
  }

  /** 独立的「教练点评」区块（思考卡片下方，展示态与编辑态均可见）。 */
  private renderCoachReview(parent: HTMLElement, excerpt: Excerpt): void {
    const card = section(parent);
    const head = row(card, "zz-coach-head");
    iconSpan(head, "sparkles");
    text(head, "教练点评", "zz-thinking-title");
    const btn = head.createEl("button", { cls: "zz-ai-icon-btn", attr: { "aria-label": "AI 点评", title: "AI 点评" } });
    setIcon(btn, "wand-sparkles");
    btn.disabled = this.ai.reviewBusy;
    btn.addEventListener("click", () => {
      const draft = this.thinkingDrafts.get(excerpt.path) ?? { ...EMPTY_THINKING_CARD };
      void this.requestReview(excerpt, draft);
    });

    const active = this.ai.excerptPath === excerpt.path;
    if (active && this.ai.reviewBusy) {
      text(card, "AI 思考中…", "zz-muted");
    } else if (active && this.ai.reviewError) {
      text(card, this.ai.reviewError, "zz-ai-error-text");
    } else if (active && this.ai.review) {
      text(card, this.ai.review, "zz-ai-review-text");
    } else {
      text(card, "让 AI 读一遍你的思考，指出盲区和可以再深挖的地方。", "zz-muted");
    }
  }

  private async requestAnalogies(excerpt: Excerpt, draft: ThinkingCard): Promise<void> {
    const bookName = this.plugin.books.getBookByKey(excerpt.bookKey ?? "")?.name ?? "";
    this.ai.excerptPath = excerpt.path;
    this.ai.analogyBusy = true;
    this.ai.analogies = null;
    this.ai.analogyError = null;
    this.render();
    try {
      const analogies = await this.plugin.thinkingAi.recommendAnalogies(
        this.plugin.settings.aiModel, bookName, excerpt.quote ?? "", draft
      );
      if (this.ai.excerptPath === excerpt.path) {
        this.ai.analogies = analogies;
      }
    } catch (error) {
      if (this.ai.excerptPath === excerpt.path) {
        this.ai.analogyError = error instanceof Error ? error.message : String(error);
      }
    } finally {
      if (this.ai.excerptPath === excerpt.path) {
        this.ai.analogyBusy = false;
      }
      this.render();
    }
  }

  private async requestReview(excerpt: Excerpt, draft: ThinkingCard): Promise<void> {
    const bookName = this.plugin.books.getBookByKey(excerpt.bookKey ?? "")?.name ?? "";
    this.ai.excerptPath = excerpt.path;
    this.ai.reviewBusy = true;
    this.ai.review = null;
    this.ai.reviewError = null;
    this.render();
    try {
      const review = await this.plugin.thinkingAi.review(
        this.plugin.settings.aiModel, bookName, excerpt.quote ?? "", draft
      );
      if (this.ai.excerptPath === excerpt.path) {
        this.ai.review = review;
      }
    } catch (error) {
      if (this.ai.excerptPath === excerpt.path) {
        this.ai.reviewError = error instanceof Error ? error.message : String(error);
      }
    } finally {
      if (this.ai.excerptPath === excerpt.path) {
        this.ai.reviewBusy = false;
      }
      this.render();
    }
  }

  private async saveThinking(excerpt: Excerpt): Promise<void> {
    const draft = this.thinkingDrafts.get(excerpt.path);
    if (!draft) {
      new Notice("没有可保存的内容");
      return;
    }
    await this.plugin.excerpts.writeThinkingCard(excerpt.file, draft);
    this.thinkingDrafts.set(excerpt.path, { ...draft });
    this.editingThinkingPath = null;
    new Notice("思考卡片已保存");
    this.render();
  }

  // ============ 通用 ============

  private renderBrand(parent: HTMLElement, icon: string, title: string, subtitle: string): void {
    const brand = parent.createDiv({ cls: "zz-brand" });
    const logo = brand.createSpan({ cls: "zz-brand-logo" });
    setIcon(logo, icon);
    const copy = brand.createDiv({ cls: "zz-brand-text" });
    text(copy, title, "zz-brand-title");
    text(copy, subtitle, "zz-brand-sub");
  }

  /** 主页统计项：icon + label 同行，value 下方带分割线。 */
  private renderStat(parent: HTMLElement, icon: string, label: string, value: string, separated: boolean): void {
    const item = parent.createDiv({ cls: separated ? "zz-stat zz-stat-separated" : "zz-stat" });
    const head = item.createDiv({ cls: "zz-stat-head" });
    const iconEl = head.createSpan({ cls: "zz-stat-icon" });
    setIcon(iconEl, icon);
    head.createDiv({ text: label, cls: "zz-stat-label" });
    item.createDiv({ text: value, cls: "zz-stat-value" });
  }

  private renderEmpty(parent: HTMLElement, message: string, cta: (() => void) | null): void {
    const empty = section(parent, "zz-empty");
    text(empty, message, "zz-muted");
    if (cta) {
      button(empty, "新建", cta, true);
    }
  }

  /** 搜索输入框（统一样式）。 */
  private filterInput(parent: HTMLElement, className: string, placeholder: string, value: string): HTMLInputElement {
    const input = parent.createEl("input", { cls: `zz-filter-input ${className}`.trim() });
    input.placeholder = placeholder;
    input.value = value;
    return input;
  }

  /**
   * 绑定过滤输入。输入法（IME）组合期间只更新输入框、不触发重渲染，
   * 否则每次 input 都会 `root.empty()` 重建 DOM，把正在组合的中文输入打断。
   * 组合结束（或普通英文输入）时再提交并刷新列表。
   */
  private bindFilterInput(input: HTMLInputElement, onCommit: (value: string) => void): void {
    let composing = false;
    input.addEventListener("compositionstart", () => {
      composing = true;
    });
    input.addEventListener("compositionend", () => {
      composing = false;
      onCommit(input.value);
    });
    input.addEventListener("input", () => {
      if (!composing) {
        onCommit(input.value);
      }
    });
  }
}

function statusPill(parent: HTMLElement, status: string | undefined): void {
  const pill = parent.createDiv({ text: status ?? "—", cls: "zz-pill zz-pill-status" });
  if (status) {
    pill.addClass(`zz-status-${status}`);
  }
}

function metaRow(parent: HTMLElement, label: string, value: string, valueLeft = false, underline = true): void {
  const r = row(parent, "zz-meta-row");
  text(r, `${label}：`, underline ? "zz-meta zz-meta-label" : "zz-meta");
  text(r, value, valueLeft ? "zz-meta-value zz-meta-value-left" : "zz-meta-value");
}

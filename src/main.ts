import { Plugin, TFile, WorkspaceLeaf, normalizePath } from "obsidian";
import { ExcerptService } from "./services/excerpt-service";
import { BookService } from "./services/book-service";
import { ThinkingAi } from "./services/ai/thinking-ai";
import { ZhaiZhaiSettingTab, normalizeSettings } from "./settings";
import { ZHAIZHAI_VIEW_TYPE, type Book, type ZhaiZhaiSettings } from "./types";
import { BookFormModal } from "./ui/book-form-modal";
import { ExcerptFormModal } from "./ui/excerpt-form-modal";
import { ZhaiZhaiSidebarView } from "./ui/sidebar-view";

export default class ZhaiZhaiPlugin extends Plugin {
  settings: ZhaiZhaiSettings;
  books: BookService;
  excerpts: ExcerptService;
  thinkingAi: ThinkingAi;

  async onload(): Promise<void> {
    await this.loadSettings();

    this.books = new BookService(this.app, () => this.settings);
    this.excerpts = new ExcerptService(this.app, () => this.settings);
    this.thinkingAi = new ThinkingAi();

    this.registerView(ZHAIZHAI_VIEW_TYPE, (leaf) => new ZhaiZhaiSidebarView(leaf, this));

    this.addRibbonIcon("book-open", "打开摘摘", () => void this.activateView());

    this.addCommand({
      id: "open-sidebar",
      name: "打开摘摘侧边栏",
      callback: () => void this.activateView()
    });

    this.addCommand({
      id: "new-book",
      name: "新建书籍",
      callback: () => new BookFormModal(this).open()
    });

    this.addCommand({
      id: "new-excerpt",
      name: "新建摘抄",
      callback: () => new ExcerptFormModal(this, this.getActiveBook()).open()
    });

    this.addSettingTab(new ZhaiZhaiSettingTab(this.app, this));

    this.registerEvent(this.app.workspace.on("active-leaf-change", (leaf) => {
      if (leaf?.view instanceof ZhaiZhaiSidebarView) return;
      this.refreshViews();
    }));
    this.registerEvent(this.app.workspace.on("file-open", () => this.refreshViews()));
    this.registerEvent(this.app.vault.on("create", (file) => this.refreshViews(file.path)));
    this.registerEvent(this.app.vault.on("delete", (file) => this.refreshViews(file.path)));
    this.registerEvent(this.app.vault.on("rename", (file) => this.refreshViews(file.path)));
    this.registerEvent(this.app.metadataCache.on("changed", (file) => this.refreshViews(file.path)));
  }

  onunload(): void {
    this.app.workspace.detachLeavesOfType(ZHAIZHAI_VIEW_TYPE);
  }

  /** 当前活动文件若是书籍笔记则返回该书。 */
  getActiveBook(): Book | null {
    const file = this.app.workspace.getActiveFile();
    if (!file) return null;
    return this.books.getBookByPath(file.path);
  }

  async activateView(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(ZHAIZHAI_VIEW_TYPE)[0];
    if (existing) {
      this.app.workspace.revealLeaf(existing);
      this.refreshViews();
      return;
    }

    const leaf = this.app.workspace.getRightLeaf(false) as WorkspaceLeaf;
    await leaf.setViewState({ type: ZHAIZHAI_VIEW_TYPE, active: true });
    this.app.workspace.revealLeaf(leaf);
  }

  refreshViews(path?: string): void {
    if (path !== undefined && !this.isRelevantPath(path)) return;
    for (const leaf of this.app.workspace.getLeavesOfType(ZHAIZHAI_VIEW_TYPE)) {
      const view = leaf.view;
      if (view instanceof ZhaiZhaiSidebarView) {
        view.render();
      }
    }
  }

  private isRelevantPath(path: string): boolean {
    const booksFolder = normalizePath(this.settings.booksFolder);
    const excerptsFolder = normalizePath(this.settings.excerptsFolder);
    return path.startsWith(`${booksFolder}/`) || path.startsWith(`${excerptsFolder}/`);
  }

  async loadSettings(): Promise<void> {
    this.settings = normalizeSettings(await this.loadData());
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    this.refreshViews();
  }
}

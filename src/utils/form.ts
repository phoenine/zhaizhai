/** 表单共用：分区标题、逗号分隔列表。 */

export function splitList(value: string): string[] {
  return value.split(/[,，]/).map((item) => item.trim()).filter(Boolean);
}

export function formSection(parent: HTMLElement, title: string, description: string): HTMLElement {
  const section = parent.createDiv({ cls: "zz-form-section" });
  const header = section.createDiv({ cls: "zz-form-section-header" });
  header.createDiv({ text: title, cls: "zz-form-section-title" });
  header.createDiv({ text: description, cls: "zz-form-section-desc" });
  return section;
}

/**
 * Frontmatter 序列化/替换测试（node scripts/test-frontmatter.ts 直接运行，
 * Node 24 原生支持 TS 类型剥离）。
 */
import { replaceFrontmatter, serializeFrontmatter, stripFrontmatter } from "../src/utils/frontmatter.ts";

let failures = 0;

function check(name: string, actual: string, expected: string): void {
  if (actual === expected) {
    console.log(`  ok  ${name}`);
  } else {
    failures += 1;
    console.error(`FAIL  ${name}`);
    console.error(`  expected:\n${expected}`);
    console.error(`  actual:\n${actual}`);
  }
}

console.log("frontmatter: 书籍字段序列化");
check(
  "book record",
  serializeFrontmatter({
    start: "2026/05/21",
    book_key: "ABC123",
    cover: "",
    name: "菜根谭",
    author: ["洪自诚"],
    description: "",
    score: 4.8,
    category: "自我管理",
    source: ["IPAD"],
    status: "在读"
  }),
  [
    "---",
    "start: 2026/05/21",
    "book_key: ABC123",
    "cover:",
    "name: 菜根谭",
    "author:",
    "  - 洪自诚",
    "description:",
    "score: 4.8",
    "category: 自我管理",
    "source:",
    "  - IPAD",
    "status: 在读",
    "---"
  ].join("\n")
);

console.log("frontmatter: 摘抄字段序列化");
check(
  "excerpt record",
  serializeFrontmatter({
    created: "2026/04/11",
    book_key: "super-parenting",
    quote: "优势取向可以带来希望、热情和正向能量，而缺陷取向则会消灭希望、浇熄热情，并让正向能量消失。",
    book: "[[《分心的孩子这样教》]]",
    insight: "",
    chapter: 4,
    page: 23,
    tags: ["ADHD"],
    mood: "冷静"
  }),
  [
    "---",
    "created: 2026/04/11",
    "book_key: super-parenting",
    "quote: 优势取向可以带来希望、热情和正向能量，而缺陷取向则会消灭希望、浇熄热情，并让正向能量消失。",
    'book: "[[《分心的孩子这样教》]]"',
    "insight:",
    "chapter: 4",
    "page: 23",
    "tags:",
    "  - ADHD",
    "mood: 冷静",
    "---"
  ].join("\n")
);

console.log("frontmatter: 需要引号的标量");
check(
  "YAML 关键字字符串",
  serializeFrontmatter({ status: "true", flag: true }),
  ["---", 'status: "true"', "flag: true", "---"].join("\n")
);
check(
  "带冒号空格的字符串",
  serializeFrontmatter({ quote: "注意: 这里是重点" }),
  ["---", 'quote: "注意: 这里是重点"', "---"].join("\n")
);
check(
  "多行字符串",
  serializeFrontmatter({ quote: "第一行\n第二行" }),
  ["---", 'quote: "第一行\\n第二行"', "---"].join("\n")
);
check(
  "以特殊符号开头",
  serializeFrontmatter({ tags: ["#读书"] }),
  ["---", "tags:", '  - "#读书"', "---"].join("\n")
);
check(
  "空数组",
  serializeFrontmatter({ tags: [] }),
  ["---", "tags:", "---"].join("\n")
);

console.log("frontmatter: 替换与剥离");
const original = "---\nold: 1\n---\n\n## 读书卡片\n\n```dataviewjs\nconsole.log(1)\n```\n";
check("stripFrontmatter 保留正文", stripFrontmatter(original), "## 读书卡片\n\n```dataviewjs\nconsole.log(1)\n```\n");
check(
  "replaceFrontmatter 仅换头部",
  replaceFrontmatter(original, "---\nnew: 2\n---"),
  "---\nnew: 2\n---\n## 读书卡片\n\n```dataviewjs\nconsole.log(1)\n```\n"
);
check("无 frontmatter 原样返回", stripFrontmatter("plain body"), "plain body");

console.log("");
if (failures > 0) {
  console.error(`${failures} test(s) failed`);
  process.exit(1);
}
console.log("all frontmatter tests passed");

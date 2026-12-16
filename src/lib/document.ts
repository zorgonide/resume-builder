import { BorderStyle, Document, ExternalHyperlink, HeadingLevel, Packer, Paragraph, TextRun, type IRunOptions, type ParagraphChild } from "docx";
import { fromMarkdown } from "mdast-util-from-markdown";
import type { PhrasingContent, RootContent } from "mdast";
import { safeCvUrl } from "./markdown";

function markdownParagraphs(text: string): Paragraph[] {
  const root = fromMarkdown(text);
  const definitions = new Map(root.children.filter((node) => node.type === "definition").map((node) => [node.identifier, node.url]));

  function runs(nodes: PhrasingContent[], style: IRunOptions = {}): ParagraphChild[] {
    return nodes.flatMap((node): ParagraphChild[] => {
      switch (node.type) {
        case "text": return [new TextRun({ ...style, text: node.value.replace(/\n/g, " ") })];
        case "strong": return runs(node.children, { ...style, bold: true });
        case "emphasis": return runs(node.children, { ...style, italics: true });
        case "inlineCode": return [new TextRun({ ...style, text: node.value, font: "Consolas" })];
        case "break": return [new TextRun({ break: 1 })];
        case "link":
        case "linkReference": {
          const url = safeCvUrl(node.type === "link" ? node.url : definitions.get(node.identifier) ?? "");
          const children = runs(node.children, style);
          return url ? [new ExternalHyperlink({ link: url, children })] : children;
        }
        case "image":
        case "imageReference": return [new TextRun({ ...style, text: node.alt ?? "" })];
        case "html": return [];
        default: throw new Error(`Unsupported Markdown inline element: ${node.type}`);
      }
    });
  }

  function blocks(nodes: RootContent[], level = 0, list?: { ordered: boolean; index: number }): Paragraph[] {
    return nodes.flatMap((node, index): Paragraph[] => {
      const indent = level ? { left: level * 360, hanging: 180 } : undefined;
      const spacing = { after: 140 };
      switch (node.type) {
        case "heading": {
          const headings = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];
          return [new Paragraph({
            heading: headings[node.depth - 1],
            spacing: { before: 200, after: 120 },
            children: runs(node.children, { bold: true, size: node.depth === 1 ? 34 : node.depth === 2 ? 26 : 23, color: "222222" }),
          })];
        }
        case "paragraph":
          return [new Paragraph({
            spacing, indent,
            bullet: list && index === 0 && !list.ordered ? { level: Math.min(level - 1, 8) } : undefined,
            children: [
              ...(list?.ordered && index === 0 ? [new TextRun(`${list.index}. `)] : []),
              ...runs(node.children),
            ],
          })];
        case "list":
          return node.children.flatMap((item, itemIndex) => blocks(item.children, level + 1, {
            ordered: Boolean(node.ordered), index: (node.start ?? 1) + itemIndex,
          }));
        case "blockquote": return blocks(node.children, level + 1);
        case "code": return [new Paragraph({
          spacing, indent,
          children: node.value.split("\n").map((line, lineIndex) => new TextRun({ text: line, font: "Consolas", break: lineIndex ? 1 : undefined })),
        })];
        case "thematicBreak": return [new Paragraph({ border: { bottom: { color: "BBBBBB", style: BorderStyle.SINGLE, size: 4 } } })];
        case "definition":
        case "html": return [];
        default: throw new Error(`Unsupported Markdown block: ${node.type}`);
      }
    });
  }

  return blocks(root.children);
}

export function createCvDocument(text: string, format: "plain" | "markdown" = "plain"): Promise<Blob> {
  const lines = text.split("\n");
  const firstLine = lines.findIndex((line) => line.trim().length > 0);
  const children = format === "markdown" ? markdownParagraphs(text) : lines.map((line, index) => new Paragraph({
    spacing: { after: 100 },
    children: [new TextRun({ text: line, size: index === firstLine ? 32 : 22, bold: index === firstLine })],
  }));
  const document = new Document({
    styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
    sections: [{
      properties: { page: { margin: { top: 900, bottom: 900, left: 1000, right: 1000 } } },
      children,
    }],
  });
  return Packer.toBlob(document);
}

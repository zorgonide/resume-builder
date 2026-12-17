import pdfMake from 'pdfmake/build/pdfmake';
import fonts from 'pdfmake/build/vfs_fonts';
import { fromMarkdown } from 'mdast-util-from-markdown';
import type { PhrasingContent, RootContent } from 'mdast';
import type { Content, ContentText } from 'pdfmake/interfaces';
import { safeCvUrl } from './markdown';

pdfMake.addVirtualFileSystem(fonts);

export function createCvPdf(markdown: string): Promise<Blob> {
  const root = fromMarkdown(markdown);
  const definitions = new Map(root.children.filter((node) => node.type === 'definition').map((node) => [node.identifier, node.url]));

  function runs(nodes: PhrasingContent[], style: Omit<ContentText, 'text'> = {}): ContentText[] {
    return nodes.flatMap((node): ContentText[] => {
      switch (node.type) {
        case 'text':
          return [{ ...style, text: node.value.replace(/\n/g, ' ') }];
        case 'inlineCode':
          return [{ ...style, text: node.value }];
        case 'strong':
          return runs(node.children, { ...style, bold: true });
        case 'emphasis':
          return runs(node.children, { ...style, italics: true });
        case 'break':
          return [{ text: '\n' }];
        case 'image':
        case 'imageReference':
          return [{ ...style, text: node.alt ?? '' }];
        case 'link':
        case 'linkReference': {
          const link = safeCvUrl(node.type === 'link' ? node.url : (definitions.get(node.identifier) ?? ''));
          return runs(node.children, link ? { ...style, link, color: '#34475f', decoration: 'underline' } : style);
        }
        default:
          return [];
      }
    });
  }

  function blocks(nodes: RootContent[]): Content[] {
    return nodes.flatMap((node): Content[] => {
      switch (node.type) {
        case 'heading':
          return [
            {
              text: runs(node.children),
              bold: true,
              fontSize: node.depth === 1 ? 20 : node.depth === 2 ? 14 : 11,
              margin: [0, 7, 0, 4],
              headlineLevel: node.depth,
            },
          ];
        case 'paragraph':
          return [{ text: runs(node.children), margin: [0, 0, 0, 4] }];
        case 'list': {
          const items = node.children.map((item) => ({ stack: blocks(item.children) }));
          return node.ordered ? [{ ol: items, start: node.start ?? 1 }] : [{ ul: items }];
        }
        case 'blockquote':
          return [{ stack: blocks(node.children), margin: [12, 0, 0, 4] }];
        case 'code':
          return [{ text: node.value, margin: [0, 0, 0, 4] }];
        case 'thematicBreak':
          return [{ text: '', margin: [0, 0, 0, 8] }];
        default:
          return [];
      }
    });
  }

  return pdfMake
    .createPdf({
      info: { title: 'AmmarKhurshidResume' },
      pageSize: 'A4',
      pageMargins: [50, 42, 50, 42],
      defaultStyle: { fontSize: 10, lineHeight: 1.15, color: '#222222' },
      content: blocks(root.children),
      pageBreakBefore: (currentNode, container) => Boolean(currentNode.headlineLevel && !container.getFollowingNodesOnPage().length),
    })
    .getBlob();
}

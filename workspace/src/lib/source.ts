import { posix } from 'node:path';
import { llms, loader } from 'fumadocs-core/source';
import { docsRoute } from './shared';
import { defineDocs } from 'fumadocs-mdx/macro';
import { metaSchema, pageSchema } from 'fumadocs-core/source/schema';

const docs = defineDocs({
  dir: '.',
  docs: {
    files: ['01-项目总体设计.md', '02-项目工程说明.md', 'content/**/*.md', 'content/**/*.mdx'],
    schema: pageSchema.extend({
      moduleIndex: pageSchema.shape.full,
    }),
    postprocess: {
      includeProcessedMarkdown: true,
    },
  },
  meta: {
    files: ['meta.json', 'content/**/meta.json'],
    schema: metaSchema,
  },
});

// See https://fumadocs.dev/docs/headless/source-api for more info
export const source = loader({
  baseUrl: docsRoute,
  source: docs.toFumadocsSource(),
  slugs(file, next) {
    if (file.path === '01-项目总体设计.md') return ['architecture'];
    if (file.path === '02-项目工程说明.md') return ['project'];
    if (file.path === 'content/00-文档导航.md') return [];
    const slugs = next().slice(1);
    // Numbered documents retain their public URLs. Navigation is module-specific.
    if (slugs[0] === 'modules' && !file.path.split('/').at(-1)?.startsWith('00-')) {
      return slugs.slice(-2);
    }
    return slugs;
  },
});

type DocPage = ReturnType<typeof source.getPages>[number];
type ModuleEntry = { page: DocPage; title: string };

export function getDocModules() {
  const modules = new Map<string, ModuleEntry[]>();
  for (const node of source.getPageTree().children) {
    if (node.type !== 'folder') continue;
    const meta = source.getNodeMeta(node);
    if (!meta?.path.startsWith('content/modules/') || !meta.data.title) continue;

    const pages: ModuleEntry[] = [];
    for (const stage of node.children) {
      if (stage.type !== 'folder') continue;
      const items = stage.children.length ? stage.children : [stage.index];
      for (const item of items) {
        if (item?.type !== 'page') continue;
        const page = source.getNodePage(item);
        if (!page) continue;
        const title = item === stage.index ? '· 导航' : page.data.title;
        pages.push({ page, title: `${stage.name} ${title}` });
      }
    }
    if (pages.length) modules.set(meta.data.title, pages);
  }
  return modules;
}

function moduleMarkdown() {
  return Array.from(getDocModules(), ([name, pages]) => {
    const links = pages.map(({ page, title }) =>
      `- [${title}](/llms.mdx${page.url}.md)`
    );
    return [`## ${name}`, ...links].join('\n');
  }).join('\n\n');
}

// Source paths and exported Markdown URLs differ for module and project pages.
async function exportedMarkdown(page: DocPage) {
  let text = await page.data.getText('processed');
  const dir = posix.dirname(page.path);
  for (const target of source.getPages()) {
    const path = posix.relative(dir, target.path);
    const href = path.startsWith('.') ? path : `./${path}`;
    if (!text.includes(href)) continue;
    const url = `/llms.mdx${target.url}.md`;
    text = text.replaceAll(`](${href}`, `](${url}`).replaceAll(`](<${href}`, `](<${url}`);
  }
  return text;
}

export const docsLlms = llms(source, {
  renderPage: async (page) => `# ${page.data.title} (${page.url})

${page.data.moduleIndex ? moduleMarkdown() : ''}

${await exportedMarkdown(page)}`,
  // link to the files under `/llms.mdx`
  renderUrl: (item) => (/^\/.*\.(md|txt)$/.test(item.url) ? `/llms.mdx${item.url}` : item.url),
});

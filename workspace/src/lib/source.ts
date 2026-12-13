import { llms, loader } from 'fumadocs-core/source';
import { docsRoute } from './shared';
import { defineDocs } from 'fumadocs-mdx/macro';
import { metaSchema, pageSchema } from 'fumadocs-core/source/schema';

const docs = defineDocs({
  dir: '.',
  docs: {
    files: ['01-项目总体设计.md', '02-项目工程说明.md', 'content/**/*.md', 'content/**/*.mdx'],
    schema: pageSchema.extend({
      moduleName: pageSchema.shape.title.trim().min(1).optional(),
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
    return next().slice(1);
  },
});

type DocPage = ReturnType<typeof source.getPages>[number];

const stages = new Map([
  ['requirement', '需求'],
  ['design', '设计'],
  ['prd', 'PRD'],
  ['plan', '计划'],
  ['research', '调研'],
]);

export function modulePageTitle(page: DocPage) {
  const stage = stages.get(page.path.split('/')[1]);
  return stage ? `${stage} ${page.data.title}` : page.data.title;
}

export function getDocModules() {
  const modules = new Map<string, DocPage[]>();
  const pages = source.getPages().filter((page) => page.data.moduleName);
  const order = Array.from(stages.keys());
  const stage = (page: DocPage) => order.indexOf(page.path.split('/')[1]);
  pages.sort((a, b) => stage(a) - stage(b) || a.path.localeCompare(b.path));
  for (const page of pages) {
    const name = page.data.moduleName;
    if (!name) continue;
    const group = modules.get(name) ?? [];
    group.push(page);
    modules.set(name, group);
  }
  return modules;
}

function moduleMarkdown() {
  return Array.from(getDocModules(), ([name, pages]) => {
    const links = pages.map((page) =>
      `- [${modulePageTitle(page)}](/llms.mdx${page.url}.md)`
    );
    return [`## ${name}`, ...links].join('\n');
  }).join('\n\n');
}

export const docsLlms = llms(source, {
  renderPage: async (page) => `# ${page.data.title} (${page.url})

${page.data.moduleIndex ? moduleMarkdown() : ''}

${await page.data.getText('processed')}`,
  // link to the files under `/llms.mdx`
  renderUrl: (item) => (/^\/.*\.(md|txt)$/.test(item.url) ? `/llms.mdx${item.url}` : item.url),
});

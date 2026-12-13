import { Link } from 'fumadocs-core/link';
import { Card, Cards } from 'fumadocs-ui/components/card';
import { getDocModules } from '@/lib/source';

export function ModuleIndex() {
  return (
    <nav aria-label="按模块查阅" className="mt-6">
      <Cards>
        {Array.from(getDocModules(), ([name, pages]) => (
          <Card key={name} title={name} description={pages[0].page.data.description}>
            <ul className="mt-3 flex flex-col gap-2">
              {pages.map(({ page, title }) => (
                <li key={page.path}>
                  <Link
                    href={page.url}
                    className="text-fd-foreground underline decoration-fd-border underline-offset-4 hover:decoration-current"
                  >
                    {title}
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </Cards>
    </nav>
  );
}

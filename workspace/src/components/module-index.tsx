import { Link } from 'fumadocs-core/link';
import { Card, Cards } from 'fumadocs-ui/components/card';
import { getDocModules, modulePageTitle } from '@/lib/source';

export function ModuleIndex() {
  return (
    <nav aria-label="按模块查阅" className="mt-6">
      <Cards>
        {Array.from(getDocModules(), ([name, pages]) => (
          <Card key={name} title={name} description={pages[0].data.description}>
            <ul className="mt-3 flex flex-col gap-2">
              {pages.map((page) => (
                <li key={page.path}>
                  <Link
                    href={page.url}
                    className="text-fd-foreground underline decoration-fd-border underline-offset-4 hover:decoration-current"
                  >
                    {modulePageTitle(page)}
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

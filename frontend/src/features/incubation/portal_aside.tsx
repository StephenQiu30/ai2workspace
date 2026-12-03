import type {ReactNode} from 'react';
import {Layout} from '@/components/layout/layout';
import {Card, CardContent, CardHeader, CardTitle} from '@/components/ui/card';

export function PortalAside({
  title,
  children,
  id,
}: {
  title: string;
  children: ReactNode;
  id?: string;
}) {
  return (
    <Layout as="aside" id={id} tabIndex={id ? -1 : undefined}>
      <Card className="border border-border">
        <CardHeader>
          <CardTitle as="h2" size="section">
            {title}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">{children}</CardContent>
      </Card>
    </Layout>
  );
}

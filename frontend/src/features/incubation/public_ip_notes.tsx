import {Layout} from '@/components/layout/layout';
import {Heading, Text} from '@/components/layout/typography';

export function PublicIPNotes({
  characters,
  world,
}: {
  characters?: string;
  world?: string;
}) {
  return (
    <>
      {characters && (
        <Layout as="section">
          <Heading level={3}>角色</Heading>
          <Text as="p" className="whitespace-pre-wrap">
            {characters}
          </Text>
        </Layout>
      )}
      {world && (
        <Layout as="section">
          <Heading level={3}>世界观</Heading>
          <Text as="p" className="whitespace-pre-wrap">
            {world}
          </Text>
        </Layout>
      )}
    </>
  );
}
